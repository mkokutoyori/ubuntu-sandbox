import { yieldToEventLoop } from '@/events/CooperativeYield';
import { isValidIPv4, isValidIPv6 } from '@/network/core/ip';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { PathClock } from '@/network/core/time/PathClock';
import { CISCO_ECHO_DATAGRAM_BYTES, echoDataBytesForDatagram } from '@/network/icmp/IcmpEcho';
import { DEFAULT_PING_SWEEP, EXTENDED_PING_PROMPTS, formatCiscoPingSummary, pingSizeLabel, sweepSizes, verbosePingLine, type CiscoPingRow, type PingSweep } from '@/network/devices/shells/cisco/ciscoPing';
import type { CommandInteractionPlan, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';

export const UNKNOWN_HOST_MESSAGE = '% Unrecognized host or address, or protocol not running.';

const LARGEST_DATAGRAM = 65535;
const LARGEST_COUNT = 2147483647;
const DEFAULT_PATTERN = 0xabcd;
const DEFAULT_REPEAT = 5;
const DEFAULT_TIMEOUT = 2;
const INCOMPLETE = '% Incomplete command.';
const FIRST_RANDOM_PORT = 1024;
const ECHOES_PER_TURN = 100;

interface PingRequest {
  readonly target: string;
  readonly nameif?: string;
  repeat: number;
  timeout: number;
  pattern: number;
  size: number;
  validate: boolean;
  verbose?: boolean;
  sweep?: PingSweep;
}

interface TcpPingRequest {
  readonly target: string;
  readonly nameif?: string;
  readonly port: PortNumber;
  repeat: number;
  timeout: number;
  source?: { readonly address: string; readonly port: number };
}

export interface AsaPingShell {
  readonly takePendingAsync: () => Promise<string> | null;
  readonly withAddress: (target: string, run: (address: string | null) => string) => string;
}

function within(low: number, high: number): (word: string) => number | undefined {
  return (word) => (/^\d+$/.test(word) && Number(word) >= low && Number(word) <= high ? Number(word) : undefined);
}

const readPattern = (word: string): number | undefined => (/^(?:0x)?[0-9a-f]{1,4}$/i.test(word) ? parseInt(word.replace(/^0x/i, ''), 16) : undefined);

function drained<Result>(steps: Generator<unknown, Result>): Result {
  let step = steps.next();
  while (step.done !== true) step = steps.next();
  return step.value;
}

function patternBytes(pattern: number, length: number): readonly number[] {
  return Array.from({ length }, (_, at) => (at % 2 === 0 ? pattern >> 8 : pattern & 0xff));
}

export class AsaPingCommands {
  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaPingShell) {}

  ping(typed: readonly string[]): string {
    if (typed.length === 0) return INCOMPLETE;
    const words = WordCursor.of(typed.join(' '));
    if (words.accept('tcp')) return this.typedTcpPing(words, ...this.destination(words));
    return this.sendEchoes(this.typedEchoes(words));
  }

  private destination(words: WordCursor): [target: string, nameif: string | undefined] {
    const nameif = words.after(1) !== undefined && this.fw.portNamed(words.peek()!) !== undefined ? words.take() : undefined;
    return [words.take(), nameif];
  }

  private typedEchoes(words: WordCursor): PingRequest {
    const [target, nameif] = this.destination(words);
    const request: PingRequest = { target, nameif, repeat: DEFAULT_REPEAT, timeout: DEFAULT_TIMEOUT, pattern: DEFAULT_PATTERN, size: CISCO_ECHO_DATAGRAM_BYTES, validate: false };
    while (!words.done()) {
      if (words.accept('repeat')) request.repeat = words.require(within(1, LARGEST_COUNT));
      else if (words.accept('timeout')) request.timeout = words.require(within(1, LARGEST_COUNT));
      else if (words.accept('data')) request.pattern = words.require(readPattern);
      else if (words.accept('size')) { request.size = words.require(within(1, LARGEST_DATAGRAM)); request.validate = words.accept('validate'); }
      else words.finish();
    }
    return request;
  }

  private sendEchoes(request: PingRequest): string {
    return this.shell.withAddress(request.target, (address) => (address === null ? UNKNOWN_HOST_MESSAGE : drained(this.echoes(request, address))));
  }

  private async sendEchoesInSteps(request: PingRequest): Promise<string> {
    let resolved: string | null = null;
    this.shell.withAddress(request.target, (address) => { resolved = address; return ''; });
    await this.shell.takePendingAsync();
    if (resolved === null) return UNKNOWN_HOST_MESSAGE;
    const echoes = this.echoes(request, resolved);
    let step = echoes.next();
    while (step.done !== true) {
      if (step.value % ECHOES_PER_TURN === 0) await yieldToEventLoop();
      step = echoes.next();
    }
    return step.value;
  }

  private typedTcpPing(words: WordCursor, target: string, nameif: string | undefined): string {
    const request: TcpPingRequest = { target, nameif, port: words.require((word) => PortNumber.tryParse(word) ?? undefined), repeat: DEFAULT_REPEAT, timeout: DEFAULT_TIMEOUT };
    while (!words.done()) {
      if (words.accept('repeat')) request.repeat = words.require(within(1, LARGEST_COUNT));
      else if (words.accept('timeout')) request.timeout = words.require(within(1, LARGEST_COUNT));
      else if (words.accept('source')) request.source = { address: words.require((word) => (isValidIPv4(this.named(word)) ? this.named(word) : undefined)), port: words.require(within(0, LARGEST_DATAGRAM)) };
      else words.finish();
    }
    return this.shell.withAddress(target, (address) => (address === null ? UNKNOWN_HOST_MESSAGE : this.connections(request, address)));
  }

  private named(word: string): string { return this.fw.runningState().addressNamed(word); }

  private report(header: readonly string[], rows: readonly CiscoPingRow[], count: number): string {
    return [...header, rows.map(({ success }) => (success ? '!' : '?')).join(''), formatCiscoPingSummary([...rows], count)].join('\n');
  }

  private rows(count: number, timeoutSeconds: number, from: string, attempt: (sequence: number) => boolean): CiscoPingRow[] {
    return Array.from({ length: count }, (_, sequence) => ({ ...this.timed(timeoutSeconds, from, () => attempt(sequence)), seq: sequence }));
  }

  private timed(timeoutSeconds: number, from: string, attempt: () => boolean): Omit<CiscoPingRow, 'seq'> {
    const startedAt = PathClock.now();
    const answered = attempt();
    const rttMs = Math.max(0, PathClock.now() - startedAt);
    return { success: answered && rttMs <= timeoutSeconds * 1000, rttMs, ttl: 0, fromIP: from };
  }

  private *echoes(request: PingRequest, address: string): Generator<number, string> {
    const { target, nameif, repeat, timeout, pattern, size, validate, verbose = false, sweep } = request;
    const v6 = isValidIPv6(address);
    const port = nameif === undefined ? undefined : this.fw.portNamed(nameif)!;
    const source = port === undefined ? undefined : v6 ? this.fw.getPort(port)?.getGlobalIPv6()?.toString() : this.fw.getInterfaceTable().get(port)?.ip;
    if (port !== undefined && !source) return UNKNOWN_HOST_MESSAGE;
    const sizes = sweep === undefined ? [size] : sweepSizes(sweep);
    const rows: CiscoPingRow[] = [];
    const told: string[] = [];
    for (const each of sizes) {
      const dataSize = echoDataBytesForDatagram(each);
      const settings = { source: source ?? undefined, dataSize, data: patternBytes(pattern, dataSize), validate };
      const run = v6 ? this.fw.getPing6().begin(address, settings) : this.fw.beginPing(address, settings);
      if ('refusal' in run) return UNKNOWN_HOST_MESSAGE;
      for (let sequence = 0; sequence < repeat; sequence++) {
        const row = { ...this.timed(timeout, address, () => run.step(sequence) !== null), seq: rows.length };
        rows.push(row);
        if (verbose) told.push(verbosePingLine(row, sweep === undefined ? undefined : each));
        yield rows.length;
      }
    }
    const count = repeat * sizes.length;
    const header = `Sending ${count}, ${pingSizeLabel(size, sweep ?? null)}-byte ICMP Echos to ${target}, timeout is ${timeout} seconds:`;
    return verbose ? [header, ...told, formatCiscoPingSummary(rows, count)].join('\n') : this.report([header], rows, count);
  }

  private connections({ nameif, port, repeat, timeout, source }: TcpPingRequest, address: string): string {
    const named = nameif === undefined ? undefined : this.fw.getInterfaceTable().get(this.fw.portNamed(nameif)!)?.ip;
    if (nameif !== undefined && !named) return UNKNOWN_HOST_MESSAGE;
    const local = source?.address ?? named ?? this.fw.localAddressToward(address) ?? '0.0.0.0';
    const stack = this.fw.getTcpStack();
    const notices: string[] = [];
    let first = source === undefined ? undefined : source.port === 0 ? FIRST_RANDOM_PORT + Math.floor(Math.random() * (LARGEST_DATAGRAM - FIRST_RANDOM_PORT - repeat)) : source.port;
    while (first !== undefined && first < LARGEST_DATAGRAM && stack.localPortTaken(PortNumber.of(first), address, port.value)) {
      notices.push(`Source port ${first} in use! Using port ${first + 1} instead.`);
      first++;
    }
    const rows = this.rows(repeat, timeout, address, (sequence) => {
      const from = first === undefined ? undefined : PortNumber.tryParse(String(first + sequence)) ?? undefined;
      return this.fw.probeTcp(address, port.value, { ...(source === undefined && named === undefined ? {} : { localIp: local }), ...(from === undefined ? {} : { localPort: from }) });
    });
    return this.report([
      'Type escape sequence to abort.',
      ...(source === undefined && nameif === undefined ? ['No source specified. Pinging from identity interface.'] : []),
      ...notices,
      `Sending ${repeat} TCP SYN requests to ${address} port ${port.value}`,
      `from ${local}${first === undefined ? '' : ` starting port ${first}`}, timeout is ${timeout} seconds:`,
    ], rows, repeat);
  }

  dialogue(): CommandInteractionPlan {
    type Answers = ReadonlyMap<string, string>;
    type Check = (answer: string, values: Answers) => boolean;
    const asked = (prompt: string, storeAs: string, accepts: Check): InteractionStep => ({
      kind: 'text', prompt, storeAs, allowEmpty: true,
      validate: (answer, values) => (accepts(answer.trim(), values) ? { valid: true } : { valid: false, errorMessage: ASA_INVALID_INPUT }),
    });
    const optional = (accepts: Check): Check => (answer, values) => answer === '' || accepts(answer, values);
    const number = (low: number, high: number): Check => (answer) => within(low, high)(answer) !== undefined;
    const oneWord: Check = (answer) => /^\S+$/.test(answer);
    const yesOrNo = optional((answer) => /^(?:y|yes|n|no)$/i.test(answer));
    const nameif = optional((answer) => this.fw.portNamed(answer) !== undefined);
    const datagram = number(1, LARGEST_DATAGRAM);
    const count = optional(number(1, LARGEST_COUNT));
    const chosen = (values: Answers, key: string): string => (values.get(key) ?? '').trim();
    const yes = (values: Answers, key: string): boolean => /^y/i.test(chosen(values, key));
    const unless = (key: string, label: string): InteractionStep => ({ kind: 'branch', to: (values) => (yes(values, key) ? null : label) });
    const option = (values: Answers, keyword: string, key: string): string => (chosen(values, key) === '' ? '' : ` ${keyword} ${chosen(values, key)}`);
    const swept = (values: Answers): PingSweep => ({
      min: Number(chosen(values, 'sweepMin') || DEFAULT_PING_SWEEP.min), max: Number(chosen(values, 'sweepMax') || DEFAULT_PING_SWEEP.max),
      interval: Number(chosen(values, 'sweepInterval') || DEFAULT_PING_SWEEP.interval),
    });
    const ascending: Check = (answer, values) => (answer === '' ? DEFAULT_PING_SWEEP.max : Number(answer)) >= swept(values).min;
    return {
      steps: [
        asked('TCP [n]: ', 'tcp', yesOrNo),
        asked('Interface: ', 'interface', nameif),
        asked('Target IP address: ', 'target', oneWord),
        unless('tcp', 'icmp'),
        asked('Target IP port: ', 'port', number(1, LARGEST_DATAGRAM)),
        asked('Specify source? [n]: ', 'sourced', yesOrNo),
        unless('sourced', 'counted'),
        asked('Source IP address: ', 'source', oneWord),
        asked('Source IP port: [0] ', 'sourcePort', optional(number(0, LARGEST_DATAGRAM))),
        { kind: 'label', name: 'counted' },
        asked(`Repeat count: [${DEFAULT_REPEAT}] `, 'repeat', count),
        asked(`Timeout in seconds: [${DEFAULT_TIMEOUT}] `, 'timeout', count),
        { kind: 'branch', to: () => 'sent' },
        { kind: 'label', name: 'icmp' },
        asked(`Repeat count: [${DEFAULT_REPEAT}] `, 'repeat', count),
        asked(`Datagram size: [${CISCO_ECHO_DATAGRAM_BYTES}] `, 'size', optional(datagram)),
        asked(`Timeout in seconds: [${DEFAULT_TIMEOUT}] `, 'timeout', count),
        asked('Extended commands [n]: ', 'extended', yesOrNo),
        unless('extended', 'sizes'),
        asked('Verbose? [no]: ', 'verbose', yesOrNo),
        asked(`${EXTENDED_PING_PROMPTS.validate} `, 'validate', yesOrNo),
        asked(`Data pattern [0x${DEFAULT_PATTERN.toString(16)}]: `, 'pattern', optional((answer) => readPattern(answer) !== undefined)),
        { kind: 'label', name: 'sizes' },
        asked('Sweep range of sizes [n]: ', 'sweep', yesOrNo),
        unless('sweep', 'sent'),
        asked(`${EXTENDED_PING_PROMPTS.sweepMin} `, 'sweepMin', optional(datagram)),
        asked(`${EXTENDED_PING_PROMPTS.sweepMax} `, 'sweepMax', (answer, values) => optional(datagram)(answer, values) && ascending(answer, values)),
        asked(`${EXTENDED_PING_PROMPTS.sweepInterval} `, 'sweepInterval', optional(datagram)),
        { kind: 'label', name: 'sent' },
        { kind: 'run', run: async ({ values, exec, output }) => {
          const through = chosen(values, 'interface') === '' ? '' : `${chosen(values, 'interface')} `;
          const counted = `${option(values, 'repeat', 'repeat')}${option(values, 'timeout', 'timeout')}`;
          if (yes(values, 'tcp')) {
            const sourced = yes(values, 'sourced') ? ` source ${chosen(values, 'source')} ${chosen(values, 'sourcePort') || '0'}` : '';
            output(await exec(`ping tcp ${through}${chosen(values, 'target')} ${chosen(values, 'port')}${counted}${sourced}`));
            return;
          }
          const sized = ` size ${chosen(values, 'size') || CISCO_ECHO_DATAGRAM_BYTES}${yes(values, 'validate') ? ' validate' : ''}`;
          const typed = `${through}${chosen(values, 'target')}${counted}${option(values, 'data', 'pattern')}${sized}`;
          const verbose = yes(values, 'verbose');
          const sweep = yes(values, 'sweep') ? swept(values) : undefined;
          if (!verbose && sweep === undefined) { output(await exec(`ping ${typed}`)); return; }
          output(await this.sendEchoesInSteps({ ...this.typedEchoes(WordCursor.of(typed)), verbose, sweep }));
        } },
      ],
    };
  }
}
