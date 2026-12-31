import { isValidIPv4, isValidIPv6 } from '@/network/core/ip';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { PathClock } from '@/network/core/time/PathClock';
import { CISCO_ECHO_DATAGRAM_BYTES, echoDataBytesForDatagram } from '@/network/icmp/IcmpEcho';
import { formatCiscoPingSummary, type CiscoPingRow } from '@/network/devices/shells/cisco/ciscoPing';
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

interface PingRequest {
  readonly target: string;
  readonly nameif?: string;
  repeat: number;
  timeout: number;
  pattern: number;
  size: number;
  validate: boolean;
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
  readonly withAddress: (target: string, run: (address: string | null) => string) => string;
}

function within(low: number, high: number): (word: string) => number | undefined {
  return (word) => (/^\d+$/.test(word) && Number(word) >= low && Number(word) <= high ? Number(word) : undefined);
}

function patternBytes(pattern: number, length: number): readonly number[] {
  return Array.from({ length }, (_, at) => (at % 2 === 0 ? pattern >> 8 : pattern & 0xff));
}

export class AsaPingCommands {
  constructor(private readonly fw: AsaFirewall, private readonly shell: AsaPingShell) {}

  ping(typed: readonly string[]): string {
    if (typed.length === 0) return INCOMPLETE;
    const words = WordCursor.of(typed.join(' '));
    const tcp = words.accept('tcp');
    const nameif = words.after(1) !== undefined && this.fw.portNamed(words.peek()!) !== undefined ? words.take() : undefined;
    const target = words.take();
    if (tcp) return this.typedTcpPing(words, target, nameif);
    const request: PingRequest = { target, nameif, repeat: DEFAULT_REPEAT, timeout: DEFAULT_TIMEOUT, pattern: DEFAULT_PATTERN, size: CISCO_ECHO_DATAGRAM_BYTES, validate: false };
    while (!words.done()) {
      if (words.accept('repeat')) request.repeat = words.require(within(1, LARGEST_COUNT));
      else if (words.accept('timeout')) request.timeout = words.require(within(1, LARGEST_COUNT));
      else if (words.accept('data')) request.pattern = words.require((word) => (/^(?:0x)?[0-9a-f]{1,4}$/i.test(word) ? parseInt(word.replace(/^0x/i, ''), 16) : undefined));
      else if (words.accept('size')) { request.size = words.require(within(1, LARGEST_DATAGRAM)); request.validate = words.accept('validate'); }
      else words.finish();
    }
    return this.shell.withAddress(target, (address) => (address === null ? UNKNOWN_HOST_MESSAGE : this.echoes(request, address)));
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
    return Array.from({ length: count }, (_, sequence) => {
      const startedAt = PathClock.now();
      const answered = attempt(sequence);
      const rttMs = Math.max(0, PathClock.now() - startedAt);
      return { success: answered && rttMs <= timeoutSeconds * 1000, rttMs, ttl: 0, seq: sequence, fromIP: from };
    });
  }

  private echoes({ target, nameif, repeat, timeout, pattern, size, validate }: PingRequest, address: string): string {
    const v6 = isValidIPv6(address);
    const port = nameif === undefined ? undefined : this.fw.portNamed(nameif)!;
    const source = port === undefined ? undefined : v6 ? this.fw.getPort(port)?.getGlobalIPv6()?.toString() : this.fw.getInterfaceTable().get(port)?.ip;
    if (port !== undefined && !source) return UNKNOWN_HOST_MESSAGE;
    const dataSize = echoDataBytesForDatagram(size);
    const settings = { source: source ?? undefined, dataSize, data: patternBytes(pattern, dataSize), validate };
    const run = v6 ? this.fw.getPing6().begin(address, settings) : this.fw.beginPing(address, settings);
    if ('refusal' in run) return UNKNOWN_HOST_MESSAGE;
    return this.report([`Sending ${repeat}, ${size}-byte ICMP Echos to ${target}, timeout is ${timeout} seconds:`],
      this.rows(repeat, timeout, address, (sequence) => run.step(sequence) !== null), repeat);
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
    const asked = (prompt: string, storeAs: string, accepts: RegExp): InteractionStep => ({
      kind: 'text', prompt, storeAs, allowEmpty: true,
      validate: (answer) => (accepts.test(answer.trim()) ? { valid: true } : { valid: false, errorMessage: ASA_INVALID_INPUT }),
    });
    const NUMBER = /^\d*$/;
    const YES_OR_NO = /^(?:y|yes|n|no)?$/i;
    const NO = /^(?:n|no)?$/i;
    const chosen = (values: ReadonlyMap<string, string>, key: string): string => (values.get(key) ?? '').trim();
    const yes = (values: ReadonlyMap<string, string>, key: string): boolean => /^y/i.test(chosen(values, key));
    const option = (values: ReadonlyMap<string, string>, keyword: string, key: string): string => (chosen(values, key) === '' ? '' : ` ${keyword} ${chosen(values, key)}`);
    return {
      steps: [
        asked('TCP [n]: ', 'tcp', YES_OR_NO),
        asked('Interface: ', 'interface', /^\S*$/),
        asked('Target IP address: ', 'target', /^\S+$/),
        { kind: 'branch', to: (values) => (yes(values, 'tcp') ? null : 'icmp') },
        asked('Target IP port: ', 'port', /^\d+$/),
        asked('Specify source? [n]: ', 'sourced', YES_OR_NO),
        { kind: 'branch', to: (values) => (yes(values, 'sourced') ? null : 'counted') },
        asked('Source IP address: ', 'source', /^\S+$/),
        asked('Source IP port: [0] ', 'sourcePort', NUMBER),
        { kind: 'label', name: 'counted' },
        asked(`Repeat count: [${DEFAULT_REPEAT}] `, 'repeat', NUMBER),
        asked(`Timeout in seconds: [${DEFAULT_TIMEOUT}] `, 'timeout', NUMBER),
        { kind: 'branch', to: () => 'sent' },
        { kind: 'label', name: 'icmp' },
        asked(`Repeat count: [${DEFAULT_REPEAT}] `, 'repeat', NUMBER),
        asked(`Datagram size: [${CISCO_ECHO_DATAGRAM_BYTES}] `, 'size', NUMBER),
        asked(`Timeout in seconds: [${DEFAULT_TIMEOUT}] `, 'timeout', NUMBER),
        asked('Extended commands [n]: ', 'extended', NO),
        asked('Sweep range of sizes [n]: ', 'sweep', NO),
        { kind: 'label', name: 'sent' },
        { kind: 'run', run: async ({ values, exec, output }) => {
          const through = chosen(values, 'interface') === '' ? '' : `${chosen(values, 'interface')} `;
          const counted = `${option(values, 'repeat', 'repeat')}${option(values, 'timeout', 'timeout')}`;
          const sourced = yes(values, 'sourced') ? ` source ${chosen(values, 'source')} ${chosen(values, 'sourcePort') || '0'}` : '';
          output(await exec(yes(values, 'tcp')
            ? `ping tcp ${through}${chosen(values, 'target')} ${chosen(values, 'port')}${counted}${sourced}`
            : `ping ${through}${chosen(values, 'target')}${counted}${option(values, 'size', 'size')}`));
        } },
      ],
    };
  }
}
