import { parsePortSpec } from '../nmap/PortSpec';
import type { ScanProbeFlags } from '../nmap/StatelessScans';
import { NPING_USAGE } from './NpingUsage';

export const NPING_VERSION = '7.94';
export const NPING_URL = 'https://nmap.org/nping';

export type NpingMode = 'tcp-connect' | 'tcp' | 'udp' | 'udp-unprivileged' | 'icmp';

export const VERBOSITY = { quiet4: -4, quiet3: -3, quiet2: -2, quiet1: -1, normal: 0 } as const;

export const DEFAULT_PACKET_COUNT = 5;
export const DEFAULT_DELAY_MS = 1000;
export const DEFAULT_TCP_TARGET_PORT = 80;
export const DEFAULT_UDP_TARGET_PORT = 40125;
export const DEFAULT_UDP_SOURCE_PORT = 53;
export const DEFAULT_TCP_WINDOW_SIZE = 1480;
const ICMP_ECHO_REQUEST = 8;

export interface NpingOptions {
  mode: NpingMode | null;
  targets: string[];
  destinationPorts: number[] | null;
  sourcePort: number | null;
  sequence: number | null;
  acknowledgement: number | null;
  window: number | null;
  flags: ScanProbeFlags | null;
  badChecksum: boolean;
  icmpType: number | null;
  icmpCode: number | null;
  icmpIdentifier: number | null;
  icmpSequence: number | null;
  sourceAddress: string | null;
  tos: number | null;
  identification: number | null;
  dontFragment: boolean;
  ttl: number | null;
  payload: Uint8Array | null;
  count: number | null;
  delayMs: number | null;
  interfaceName: string | null;
  hideSent: boolean;
  noCapture: boolean;
  privileged: boolean | null;
  verbosity: number;
}

export type NpingParseResult =
  | { readonly options: NpingOptions }
  | { readonly stdout: string; readonly stderr: string; readonly exitCode: number };

type Argument = 'none' | 'required' | 'optional';

interface OptionSpec {
  readonly name: string;
  readonly argument: Argument;
  readonly short?: string;
}

const SUPPORTED: readonly OptionSpec[] = [
  { name: 'tcp-connect', argument: 'none' }, { name: 'tcp', argument: 'none' },
  { name: 'udp', argument: 'none' }, { name: 'icmp', argument: 'none' },
  { name: 'dest-port', argument: 'required', short: 'p' }, { name: 'source-port', argument: 'required', short: 'g' },
  { name: 'seq', argument: 'required' }, { name: 'flags', argument: 'required' },
  { name: 'ack', argument: 'required' }, { name: 'win', argument: 'required' },
  { name: 'badsum', argument: 'none' }, { name: 'icmp-type', argument: 'required' },
  { name: 'icmp-code', argument: 'required' }, { name: 'icmp-id', argument: 'required' },
  { name: 'icmp-seq', argument: 'required' }, { name: 'source-ip', argument: 'required', short: 'S' },
  { name: 'tos', argument: 'required' }, { name: 'id', argument: 'required' },
  { name: 'df', argument: 'none' }, { name: 'ttl', argument: 'required' },
  { name: 'data', argument: 'required' }, { name: 'data-length', argument: 'required' },
  { name: 'data-string', argument: 'required' }, { name: 'delay', argument: 'required' },
  { name: 'rate', argument: 'required' }, { name: 'help', argument: 'none', short: 'h' },
  { name: 'version', argument: 'none', short: 'V' }, { name: 'count', argument: 'required', short: 'c' },
  { name: 'interface', argument: 'required', short: 'e' }, { name: 'hide-sent', argument: 'none', short: 'H' },
  { name: 'no-capture', argument: 'none', short: 'N' }, { name: 'privileged', argument: 'none' },
  { name: 'unprivileged', argument: 'none' }, { name: 'verbose', argument: 'optional', short: 'v' },
  { name: 'reduce-verbosity', argument: 'optional', short: 'q' }, { name: 'quiet', argument: 'none' },
  { name: 'dest-ip', argument: 'required' }, { name: 'IPv4', argument: 'none', short: '4' },
];

const NOT_SIMULATED: readonly string[] = [
  'arp', 'rarp', 'tr', 'traceroute', 'icmp-redirect-addr', 'icmp-param-pointer', 'icmp-advert-lifetime',
  'icmp-advert-entry', 'icmp-orig-time', 'icmp-recv-time', 'icmp-trans-time', 'arp-type', 'rarp-type',
  'arp-code', 'rarp-code', 'arp-operation', 'arp-op', 'rarp-operation', 'rarp-op', 'arp-sender-mac',
  'arp-sender-ip', 'arp-target-mac', 'arp-target-ip', 'rarp-sender-mac', 'rarp-sender-ip',
  'rarp-target-mac', 'rarp-target-ip', 'dest-mac', 'source-mac', 'spoof-mac', 'ethertype', 'ethtype',
  'ether-type', 'mf', 'evil', 'badsum-ip', 'ip-options', 'mtu', 'IPv6', 'ipv6', 'hop-limit',
  'traffic-class', 'flow', 'echo-client', 'ec', 'echo-server', 'es', 'echo-port', 'no-crypto', 'once',
  'safe-payloads', 'send-eth', 'send-ip', 'bpf-filter', 'filter', 'nsock-engine', 'debug',
  'spoof-source', 'fragment',
];

const NOT_SIMULATED_SHORT: Readonly<Record<string, string>> = {
  '6': 'IPv6', d: 'debug', f: 'fragment', K: 'echo-client', P: 'echo-client',
};

const SHORT_LETTERS = new Map(SUPPORTED.filter((spec) => spec.short !== undefined).map((spec) => [spec.short as string, spec]));

class Fatal extends Error {}

function fatal(message: string): never {
  throw new Fatal(message);
}

function parseUnsigned(text: string, max: number): number | null {
  const trimmed = text.trim();
  if (!/^(0x[0-9a-f]+|[0-9]+)$/i.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

function meansRandom(text: string): boolean {
  return /^rand(om)?$/i.test(text);
}

function randomBelow(limit: number): number {
  return Math.floor(Math.random() * limit);
}

const FLAG_BITS: ReadonlyArray<[keyof ScanProbeFlags, number]> = [
  ['cwr', 0x80], ['ece', 0x40], ['urg', 0x20], ['ack', 0x10], ['psh', 0x08], ['rst', 0x04], ['syn', 0x02], ['fin', 0x01],
];

const FLAG_WORDS: Readonly<Record<string, keyof ScanProbeFlags | 'all' | 'nil'>> = {
  cwr: 'cwr', ecn: 'ece', ece: 'ece', urg: 'urg', ack: 'ack', psh: 'psh', rst: 'rst', syn: 'syn', fin: 'fin',
  all: 'all', nil: 'nil',
};

const FLAG_LETTERS: Readonly<Record<string, keyof ScanProbeFlags>> = {
  c: 'cwr', e: 'ece', u: 'urg', a: 'ack', p: 'psh', r: 'rst', s: 'syn', f: 'fin',
};

export function emptyFlags(): ScanProbeFlags {
  return { fin: false, syn: false, rst: false, psh: false, ack: false, urg: false, ece: false, cwr: false };
}

function applyFlagWord(flags: ScanProbeFlags, word: keyof ScanProbeFlags | 'all' | 'nil'): void {
  if (word === 'nil') Object.assign(flags, emptyFlags());
  else if (word === 'all') for (const [name] of FLAG_BITS) flags[name] = true;
  else flags[word] = true;
}

export function parseFlags(text: string): ScanProbeFlags {
  const flags = emptyFlags();
  const numeric = parseUnsigned(text, 0xffffffff);
  if (numeric !== null) {
    let bits: number;
    if (meansRandom(text)) bits = randomBelow(256);
    else if (numeric > 255) return fatal('Invalid TCP flag specification. Numerical values must be in the range [0,255].');
    else bits = numeric;
    for (const [name, mask] of FLAG_BITS) if ((bits & mask) !== 0) flags[name] = true;
    return flags;
  }
  if (text.includes(',')) {
    if ((text.length + 1) % 4 !== 0) {
      return fatal('Invalid format in --flag. Make sure you specify a comma-separated list that contains 3-character flag names (e.g: --flags syn,ack,psh)');
    }
    for (let at = 0; at < text.length; at += 4) {
      const word = text.slice(at, at + 3);
      const flag = FLAG_WORDS[word.toLowerCase()];
      if (flag === undefined) return fatal(`Invalid TCP flag specification: "${word}"`);
      applyFlagWord(flags, flag);
    }
    return flags;
  }
  const whole = FLAG_WORDS[text.toLowerCase()];
  if (text.length === 3 && whole !== undefined) {
    applyFlagWord(flags, whole);
    return flags;
  }
  if (text.length === 0 || text.toLowerCase() === 'none') return flags;
  for (const letter of text) {
    const flag = FLAG_LETTERS[letter.toLowerCase()];
    if (flag === undefined) {
      return fatal(/[0-9]/.test(letter)
        ? `Invalid TCP flag supplied (${letter}). If you want to specify flags using a number you must add prefix "0x"`
        : `Invalid TCP flag supplied: ${letter}`);
    }
    flags[flag] = true;
  }
  return flags;
}

function parseHex(text: string): Uint8Array | null {
  const digits = text.replace(/\\x/gi, '').replace(/^0x/i, '');
  if (!/^[0-9a-f]*$/i.test(digits) || digits.length === 0 || digits.length % 2 !== 0) return null;
  const bytes = new Uint8Array(digits.length / 2);
  for (let at = 0; at < bytes.length; at++) bytes[at] = Number.parseInt(digits.slice(at * 2, at * 2 + 2), 16);
  return bytes;
}

const TIME_UNITS: Readonly<Record<string, number>> = { ms: 1, s: 1000, m: 60000, h: 3600000 };

function parseTimeMs(text: string): { ms: number; unit: string | null } | null {
  const match = /^(-?[0-9]*\.?[0-9]+)(ms|s|m|h)?$/.exec(text);
  if (match === null) return null;
  const unit = match[2] ?? null;
  return { ms: Math.round(Number(match[1]) * (unit === null ? 1000 : TIME_UNITS[unit])), unit };
}

const ICMP_TYPE_NAMES: Readonly<Record<string, number>> = {
  echo: 8, 'echo-request': 8, 'echo-reply': 0, ping: 8, pong: 0,
};

function newOptions(): NpingOptions {
  return {
    mode: null, targets: [], destinationPorts: null, sourcePort: null, sequence: null, acknowledgement: null,
    window: null, flags: null, badChecksum: false, icmpType: null, icmpCode: null, icmpIdentifier: null,
    icmpSequence: null, sourceAddress: null, tos: null, identification: null, dontFragment: false, ttl: null,
    payload: null, count: null, delayMs: null, interfaceName: null, hideSent: false, noCapture: false,
    privileged: null, verbosity: VERBOSITY.normal,
  };
}

function modeLabel(mode: NpingMode): string {
  return { 'tcp-connect': 'TCP-Connect', tcp: 'TCP', udp: 'UDP', 'udp-unprivileged': 'UDP-Unprivileged', icmp: 'ICMP' }[mode];
}

function setMode(options: NpingOptions, mode: NpingMode): void {
  options.mode = mode;
}

function applyOption(options: NpingOptions, spec: OptionSpec, value: string | undefined): 'help' | 'version' | null {
  const text = value ?? '';
  const number = (limit: number, message: string): number => parseUnsigned(text, limit) ?? fatal(message);
  switch (spec.name) {
    case 'tcp-connect': setMode(options, 'tcp-connect'); break;
    case 'tcp': setMode(options, 'tcp'); break;
    case 'udp': setMode(options, 'udp'); break;
    case 'icmp': setMode(options, 'icmp'); break;
    case 'dest-port': {
      const ports = parsePortSpec(text);
      if (ports.length === 0) fatal('Invalid target ports specification.');
      options.destinationPorts = ports;
      break;
    }
    case 'source-port':
      if (options.sourcePort !== null) fatal('Cannot specify source port twice.');
      options.sourcePort = number(65535, 'Source port must be a number between 0 and 65535 (inclusive)');
      break;
    case 'seq': options.sequence = number(0xffffffff, 'Invalid TCP Sequence number. Value must be 0<=N<2^32.'); break;
    case 'ack': options.acknowledgement = number(0xffffffff, 'Invalid TCP ACK number. Value must be 0<=N<2^32.'); break;
    case 'win': options.window = number(0xffff, 'Invalid TCP Window size. Value must be 0<=N<65535.'); break;
    case 'flags': options.flags = parseFlags(text); break;
    case 'badsum': options.badChecksum = true; break;
    case 'icmp-type': {
      if (options.mode !== null && options.mode !== 'icmp') {
        fatal(`You cannot specify mode ${modeLabel(options.mode)} if you want to send ICMP messages.`);
      }
      const type = parseUnsigned(text, 255) ?? ICMP_TYPE_NAMES[text.toLowerCase()] ?? fatal('Invalid ICMP Type. Value must be 0<=N<=255.');
      if (type !== ICMP_ECHO_REQUEST) fatal(`ICMP type ${type} is not simulated: only echo request (8) can be sent`);
      options.icmpType = type;
      break;
    }
    case 'icmp-code': {
      if (options.mode !== null && options.mode !== 'icmp') {
        fatal(`You cannot specify mode ${modeLabel(options.mode)} if you want to send ICMP messages.`);
      }
      const code = number(255, 'Invalid ICMP Code. Value must be 0<=N<=255.');
      if (code !== 0) fatal(`ICMP code ${code} is not simulated: an echo request carries code 0`);
      options.icmpCode = code;
      break;
    }
    case 'icmp-id': options.icmpIdentifier = number(0xffff, 'Invalid ICMP identifier. Value must be 0<=N<=65535.'); break;
    case 'icmp-seq': options.icmpSequence = number(0xffff, 'Invalid ICMP sequence number. Value must be 0<=N<=65535.'); break;
    case 'source-ip': options.sourceAddress = text; break;
    case 'tos': options.tos = number(255, 'TOS option must be a number between 0 and 255 (inclusive)'); break;
    case 'id': options.identification = number(0xffff, 'Identification must be a number between 0 and 65535 (inclusive)'); break;
    case 'df': options.dontFragment = true; break;
    case 'ttl': options.ttl = number(255, 'TTL option must be a number between 0 and 255 (inclusive)'); break;
    case 'data': {
      const bytes = parseHex(text);
      if (bytes === null) fatal('Invalid hex string specification\n');
      options.payload = bytes;
      break;
    }
    case 'data-length': {
      if (options.payload !== null) fatal('Only one type of payload may be selected.');
      const length = meansRandom(text) ? 1 + randomBelow(1400) : parseUnsigned(text, 0xffffffff) ?? fatal('Invalid payload length specification');
      if (length > 65400) fatal('data-length must be a value between 0 and 65400.');
      options.payload = Uint8Array.from({ length }, () => randomBelow(256));
      break;
    }
    case 'data-string': options.payload = new TextEncoder().encode(text); break;
    case 'delay': {
      const parsed = parseTimeMs(text);
      if (parsed === null) fatal('Invalid delay supplied. Delay must be a valid, positive integer or floating point number.');
      if (parsed.ms < 0) fatal('Invalid delay supplied. Delays can never be negative.');
      if (parsed.ms >= 10000 && parsed.unit === null) {
        fatal(`Since April 2010, the default unit for --delay is seconds, so your time of "${text}" is ${parsed.ms / 1000} seconds. Use "${text}ms" for ${parsed.ms / 1000} milliseconds.`);
      }
      options.delayMs = parsed.ms;
      break;
    }
    case 'rate': {
      const rate = parseUnsigned(text, 0xffffffff);
      if (rate === null) fatal('Invalid rate supplied. Rate must be a valid, positive integer');
      if (rate === 0) fatal('Invalid rate supplied. Rate can never be zero.');
      if (rate > 1000) fatal('Rate must not exceed 1000. Use --delay 0 for unlimited rate.');
      options.delayMs = Math.floor(1000 / rate);
      break;
    }
    case 'count': {
      options.count = meansRandom(text) ? randomBelow(1024)
        : parseUnsigned(text, 0xffffffff) ?? fatal('Packet count must be an integer greater than or equal to 0.');
      break;
    }
    case 'interface': options.interfaceName = text; break;
    case 'hide-sent': options.hideSent = true; break;
    case 'no-capture': options.noCapture = true; break;
    case 'privileged': options.privileged = true; break;
    case 'unprivileged': options.privileged = false; break;
    case 'dest-ip': options.targets.push(text); break;
    case 'IPv4': break;
    case 'help': return 'help';
    case 'version': return 'version';
    case 'quiet': options.verbosity = VERBOSITY.quiet4; break;
    case 'verbose': applyVerbosity(options, value); break;
    case 'reduce-verbosity': applyReduction(options, value); break;
    default: fatal(`Option --${spec.name} is not handled`);
  }
  return null;
}

function applyVerbosity(options: NpingOptions, value: string | undefined): void {
  if (value === undefined) {
    options.verbosity = Math.min(4, options.verbosity + 1);
    return;
  }
  if (/^[0-9-]/.test(value)) {
    const level = Number.parseInt(value, 10);
    if (Number.isNaN(level) || level < -4 || level > 4) fatal('Verbosity level must be an integer between -4 and +4.');
    options.verbosity = level;
    return;
  }
  options.verbosity = Math.min(4, options.verbosity + 1);
  const extra = /^v*/.exec(value)?.[0] ?? '';
  options.verbosity = Math.min(4, options.verbosity + extra.length);
  if (extra.length !== value.length) fatal(`Invalid argument to -v: "${value}".`);
}

function applyReduction(options: NpingOptions, value: string | undefined): void {
  if (value === undefined) {
    options.verbosity = Math.max(-4, options.verbosity - 1);
    return;
  }
  if (/^[0-9]/.test(value)) {
    const level = Number.parseInt(value, 10);
    if (Number.isNaN(level) || level < 0 || level > 4) fatal('You can only reduce verbosity from level 0 to level -4.');
    options.verbosity = -level;
    return;
  }
  options.verbosity = Math.max(-4, options.verbosity - 1);
  const extra = /^q*/.exec(value)?.[0] ?? '';
  options.verbosity = Math.max(-4, options.verbosity - extra.length);
  if (extra.length !== value.length) fatal(`Invalid argument to -q: "${value}".`);
}

function usageResult(exitCode: number, stderr = ''): NpingParseResult {
  return { stdout: NPING_USAGE.join('\n'), stderr, exitCode };
}

function longMatch(name: string): { spec: OptionSpec | null; ambiguous: boolean; unsupported: boolean } {
  const exact = SUPPORTED.find((spec) => spec.name === name);
  if (exact !== undefined) return { spec: exact, ambiguous: false, unsupported: false };
  if (NOT_SIMULATED.includes(name)) return { spec: null, ambiguous: false, unsupported: true };
  const pool = [...SUPPORTED.map((spec) => spec.name), ...NOT_SIMULATED];
  const matches = pool.filter((candidate) => candidate.startsWith(name));
  if (matches.length === 1) {
    const only = SUPPORTED.find((spec) => spec.name === matches[0]);
    return only === undefined ? { spec: null, ambiguous: false, unsupported: true } : { spec: only, ambiguous: false, unsupported: false };
  }
  return { spec: null, ambiguous: matches.length > 1, unsupported: false };
}

export function parseNpingArguments(args: readonly string[]): NpingParseResult {
  if (args.length === 0) return usageResult(1);
  const options = newOptions();
  const pending: Array<{ spec: OptionSpec; value: string | undefined }> = [];
  try {
    for (let index = 0; index < args.length; index++) {
      const word = args[index];
      if (word === '--') {
        options.targets.push(...args.slice(index + 1));
        break;
      }
      if (!word.startsWith('-') || word === '-') {
        options.targets.push(word);
        continue;
      }
      const double = word.startsWith('--');
      const body = word.slice(double ? 2 : 1);
      const [rawName, inline] = splitInline(body);
      const single = !double && rawName.length === 1;
      if (double || (!single && longMatch(rawName).spec !== null) || (!single && longMatch(rawName).unsupported)) {
        const { spec, ambiguous, unsupported } = longMatch(rawName);
        if (unsupported) fatal(`Option --${rawName} is not simulated by this Nping`);
        if (spec === null) return usageResult(1, `nping: ${ambiguous ? 'option' : 'unrecognized option'} '${word}'${ambiguous ? ' is ambiguous' : ''}`);
        const value = takeValue(spec, inline, args, () => ++index, index);
        pending.push({ spec, value });
        continue;
      }
      let at = 0;
      while (at < body.length) {
        const letter = body[at];
        const spec = SHORT_LETTERS.get(letter);
        const unsupported = NOT_SIMULATED_SHORT[letter];
        if (unsupported !== undefined) fatal(`Option -${letter} (--${unsupported}) is not simulated by this Nping`);
        if (spec === undefined) return usageResult(1, `nping: invalid option -- '${letter}'`);
        if (spec.argument === 'none') {
          pending.push({ spec, value: undefined });
          at++;
          continue;
        }
        const rest = body.slice(at + 1);
        if (spec.argument === 'optional') {
          pending.push({ spec, value: rest === '' ? undefined : rest });
        } else if (rest !== '') {
          pending.push({ spec, value: rest });
        } else {
          if (index + 1 >= args.length) return usageResult(1, `nping: option requires an argument -- '${letter}'`);
          pending.push({ spec, value: args[++index] });
        }
        break;
      }
    }
    for (const { spec, value } of pending) {
      const stop = applyOption(options, spec, value);
      if (stop === 'help') return usageResult(0);
      if (stop === 'version') return { stdout: `\nNping version ${NPING_VERSION} ( ${NPING_URL} )`, stderr: '', exitCode: 0 };
    }
  } catch (error) {
    if (error instanceof Fatal) return { stdout: '', stderr: error.message, exitCode: 1 };
    throw error;
  }
  return { options };
}

function splitInline(body: string): [string, string | undefined] {
  const equals = body.indexOf('=');
  return equals < 0 ? [body, undefined] : [body.slice(0, equals), body.slice(equals + 1)];
}

function takeValue(
  spec: OptionSpec, inline: string | undefined, args: readonly string[], advance: () => number, index: number,
): string | undefined {
  if (spec.argument === 'none') return undefined;
  if (inline !== undefined) return inline;
  if (spec.argument === 'optional') return undefined;
  if (index + 1 >= args.length) {
    throw new Fatal(`nping: option '--${spec.name}' requires an argument`);
  }
  return args[advance()];
}
