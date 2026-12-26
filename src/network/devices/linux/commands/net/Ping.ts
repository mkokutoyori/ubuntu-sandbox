import { GAI_WRONG_FAMILY } from '../../nss/HostLookup';
import {
  formatPingHeader, formatPing6Header, formatPingRedirectLine, formatPingReplyLine, formatPingStats,
  pingErrorCount, PING_TIMING_MIN_SIZE, type PingAddressRenderer,
} from '@/network/devices/linux/LinuxFormatHelpers';
import {
  IPv6Address, IPAddress, IP_OPTION_RECORD_ROUTE, IP_OPTION_TIMESTAMP, type IPv4Option,
} from '@/network/core/types';
import {
  buildRecordRouteOption, buildTimestampOption, readTimestamp, routeAddressesOf,
  TIMESTAMP_FLAG_ONLY, TIMESTAMP_FLAG_PRESPECIFIED, TIMESTAMP_FLAG_WITH_ADDRESS,
} from '@/network/layers/internet/Ipv4Options';
import { inetAton } from '@/network/core/InetAton';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { EchoRoute, LocalSocketError, PingResult, TraceSocketOptions } from '../../../EndHost';
import { strerror } from '@/network/core/Errno';
import { ReverseNames } from '../../network/ReverseName';
import { getoptDiagnostic, shortOptions } from '../Getopt';
import { INT_MAX, IPUTILS_VERSION_LINE, LONG_MAX, parseFlowOrErr, parseTosOrErr, strtolOrErr } from './IputilsCommon';
import { SIGNAL_NUMBERS, type Signal } from '../../LinuxProcessManager';

const DEFAULT_SIZE = 56;
const DETACHED_DEFAULT_COUNT = 4;
const DEFAULT_TIMEOUT_MS = 500;
const DEFAULT_INTERVAL_MS = 1000;
const MIN_USER_INTERVAL_MS = 2;
const MIN_USER_BROADCAST_INTERVAL_MS = 1000;
const IP_AND_ICMP_HEADERS = 28;
const MAX_PATTERN_BYTES = 16;
const MAX_PRESPECIFIED_TARGETS = 5;
const RECORD_ROUTE_SLOTS = 9;
const TIMESTAMP_ONLY_SLOTS = 9;
const TIMESTAMP_WITH_ADDRESS_SLOTS = 4;
const IP_OPTION_AREA_BYTES = 40;

const OPTSTRING = 'h?4bRT:6F:N:aABc:CdDe:fHi:I:l:Lm:M:nOp:qQ:rs:S:t:UvVw:W:';

const UNBUILDABLE: Readonly<Record<string, string>> = {
  a: 'an audible bell',
  A: 'an adaptive interval',
  e: 'a chosen ICMP identifier',
  l: 'a preload of unanswered probes',
  m: 'SO_MARK',
  r: 'SO_DONTROUTE',
  U: 'user-to-user latency',
  N: 'ICMPv6 node information queries',
};

export const PING_USAGE = [
  '',
  'Usage',
  '  ping [options] <destination>',
  '',
  'Options:',
  '  <destination>      DNS name or IP address',
  '  -a                 use audible ping',
  '  -A                 use adaptive ping',
  '  -B                 sticky source address',
  '  -c <count>         stop after <count> replies',
  '  -C                 call connect() syscall on socket creation',
  '  -D                 print timestamps',
  '  -d                 use SO_DEBUG socket option',
  '  -e <identifier>    define identifier for ping session, default is random for',
  '                     SOCK_RAW and kernel defined for SOCK_DGRAM',
  '                     Imply using SOCK_RAW (for IPv4 only for identifier 0)',
  '  -f                 flood ping',
  '  -h                 print help and exit',
  '  -H                 force reverse DNS name resolution (useful for numeric',
  '                     destinations or for -f), override -n',
  '  -I <interface>     either interface name or address',
  '  -i <interval>      seconds between sending each packet',
  '  -L                 suppress loopback of multicast packets',
  '  -l <preload>       send <preload> number of packages while waiting replies',
  '  -m <mark>          tag the packets going out',
  '  -M <pmtud opt>     define path MTU discovery, can be one of <do|dont|want|probe>',
  '  -n                 no reverse DNS name resolution, override -H',
  '  -O                 report outstanding replies',
  '  -p <pattern>       contents of padding byte',
  '  -q                 quiet output',
  '  -Q <tclass>        use quality of service <tclass> bits',
  '  -s <size>          use <size> as number of data bytes to be sent',
  '  -S <size>          use <size> as SO_SNDBUF socket option value',
  '  -t <ttl>           define time to live',
  '  -U                 print user-to-user latency',
  '  -v                 verbose output',
  '  -V                 print version and exit',
  '  -w <deadline>      reply wait <deadline> in seconds',
  '  -W <timeout>       time to wait for response',
  '',
  'IPv4 options:',
  '  -4                 use IPv4',
  '  -b                 allow pinging broadcast',
  '  -R                 record route',
  '  -T <timestamp>     define timestamp, can be one of <tsonly|tsandaddr|tsprespec>',
  '',
  'IPv6 options:',
  '  -6                 use IPv6',
  '  -F <flowlabel>     define flow label, default is random',
  '  -N <nodeinfo opt>  use IPv6 node info query, try <help> as argument',
  '',
  'For more details see ping(8).',
].join('\n');

export interface ParsedPingArgs {
  count: number;
  countGiven: boolean;
  ttl?: number;
  size: number;
  timeoutMs: number;
  timeoutGiven: boolean;
  intervalMs: number;
  intervalGiven: boolean;
  deadlineMs?: number;
  targets: string[];
  family?: 4 | 6;
  device?: string;
  source?: IPAddress;
  pattern?: string;
  quiet: boolean;
  numeric: boolean;
  forcedLookup: boolean;
  timestamp: boolean;
  broadcast: boolean;
  outstanding: boolean;
  mtuDisc?: 'do' | 'want' | 'dont' | 'probe';
  tos?: number;
  flowLabel?: number;
  flood: boolean;
  recordRoute: boolean;
  ipTimestamp?: 'tsonly' | 'tsandaddr' | 'tsprespec';
}

type ParseOutcome =
  | { kind: 'parsed'; args: ParsedPingArgs; warnings: string[] }
  | { kind: 'exit'; lines: string[]; code: number };

function pingStrtod(
  cmd: string, text: string, message: string, warnings: string[],
): { value: number } | { error: string } {
  if (text === '') return { error: `${cmd}: ${message}: ` };
  const m = /^\s*[+-]?((\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(text);
  const value = m === null ? 0 : Number(m[0]);
  const rest = m === null ? text : text.slice(m[0].length);
  if (rest !== '') {
    warnings.push(`${cmd}: option argument contains garbage: ${rest}`);
    warnings.push(`${cmd}: this will become fatal error in the future`);
  }
  if (!Number.isFinite(value)) return { error: `${cmd}: ${message}: ${text}: Numerical result out of range` };
  return { value };
}

function usageExit(prefix: string[]): ParseOutcome {
  return { kind: 'exit', lines: [...prefix, PING_USAGE], code: 2 };
}

export function parsePingArgs(args: readonly string[], cmd: 'ping' | 'ping6' = 'ping'): ParseOutcome {
  const parsed: ParsedPingArgs = {
    count: 0, countGiven: false, size: DEFAULT_SIZE,
    timeoutMs: DEFAULT_TIMEOUT_MS, timeoutGiven: false,
    intervalMs: DEFAULT_INTERVAL_MS, intervalGiven: false,
    targets: [], family: cmd === 'ping6' ? 6 : undefined,
    quiet: false, numeric: false, forcedLookup: false, timestamp: false, broadcast: false,
    outstanding: false, flood: false, recordRoute: false,
  };
  const warnings: string[] = [];
  const fail = (line: string): ParseOutcome => ({ kind: 'exit', lines: [...warnings, line], code: line.includes(': invalid argument: ') ? 1 : 2 });

  const apply = (ch: string, arg: string | undefined): ParseOutcome | null => {
    switch (ch) {
      case '4':
        if (parsed.family === 6) return fail(`${cmd}: only one -4 or -6 option may be specified`);
        parsed.family = 4; return null;
      case '6':
        if (parsed.family === 4) return fail(`${cmd}: only one -4 or -6 option may be specified`);
        parsed.family = 6; return null;
      case 'b': parsed.broadcast = true; return null;
      case 'R':
        if (parsed.ipTimestamp !== undefined) return fail(`${cmd}: only one of -T or -R may be used`);
        parsed.recordRoute = true; return null;
      case 'T':
        if (parsed.recordRoute) return fail(`${cmd}: only one of -T or -R may be used`);
        if (arg === 'tsonly' || arg === 'tsandaddr' || arg === 'tsprespec') { parsed.ipTimestamp = arg; return null; }
        return fail(`${cmd}: invalid timestamp type: ${arg}`);
      case 'B': case 'C': case 'd': case 'L': case 'v': return null;
      case 'c': {
        const r = strtolOrErr(cmd, arg!, 'invalid argument', 1n, BigInt(LONG_MAX));
        if ('error' in r) return fail(r.error);
        parsed.count = r.value; parsed.countGiven = true; return null;
      }
      case 'D': parsed.timestamp = true; return null;
      case 'f': parsed.flood = true; parsed.numeric = true; return null;
      case 'i': {
        const r = pingStrtod(cmd, arg!, 'bad timing interval', warnings);
        if ('error' in r) return fail(r.error);
        if (r.value > INT_MAX / 1000) return fail(`${cmd}: bad timing interval: ${arg}`);
        parsed.intervalMs = Math.trunc(r.value * 1000); parsed.intervalGiven = true; return null;
      }
      case 'I': {
        if (arg!.includes(':')) {
          return fail(`${cmd}: option -I: this simulator cannot build an IPv6 source or interface binding`);
        }
        const address = inetAton(arg!);
        if (address !== null) parsed.source = address;
        else parsed.device = arg;
        return null;
      }
      case 'M':
        if (arg === 'do' || arg === 'dont' || arg === 'want' || arg === 'probe') { parsed.mtuDisc = arg; return null; }
        return fail(`${cmd}: invalid -M argument: ${arg}`);
      case 'n': parsed.numeric = true; parsed.forcedLookup = false; return null;
      case 'H': parsed.forcedLookup = true; return null;
      case 'O': parsed.outstanding = true; return null;
      case 'p': parsed.pattern = arg; return null;
      case 'q': parsed.quiet = true; return null;
      case 'Q': {
        const r = parseTosOrErr(cmd, arg!);
        if ('error' in r) return fail(r.error);
        parsed.tos = r.value; return null;
      }
      case 'F': {
        const r = parseFlowOrErr(cmd, arg!);
        if ('error' in r) return fail(r.error);
        parsed.flowLabel = r.value; return null;
      }
      case 's': {
        const r = strtolOrErr(cmd, arg!, 'invalid argument', 0n, BigInt(INT_MAX));
        if ('error' in r) return fail(r.error);
        parsed.size = r.value; return null;
      }
      case 'S': {
        const r = strtolOrErr(cmd, arg!, 'invalid argument', 1n, BigInt(INT_MAX));
        return 'error' in r ? fail(r.error) : null;
      }
      case 't': {
        const r = strtolOrErr(cmd, arg!, 'invalid argument', 0n, 255n);
        if ('error' in r) return fail(r.error);
        parsed.ttl = r.value; return null;
      }
      case 'V':
        return { kind: 'exit', lines: [...warnings, `${cmd} ${IPUTILS_VERSION_LINE}`], code: 0 };
      case 'w': {
        const r = strtolOrErr(cmd, arg!, 'invalid argument', 0n, BigInt(INT_MAX));
        if ('error' in r) return fail(r.error);
        parsed.deadlineMs = r.value * 1000; return null;
      }
      case 'W': {
        const r = pingStrtod(cmd, arg!, 'bad linger time', warnings);
        if ('error' in r) return fail(r.error);
        if (r.value < 0 || r.value > INT_MAX / 1000) return fail(`${cmd}: bad linger time: ${arg}`);
        parsed.timeoutMs = Math.trunc(r.value * 1000) || DEFAULT_TIMEOUT_MS; parsed.timeoutGiven = true; return null;
      }
      case 'h': case '?':
        return usageExit(warnings);
      default:
        return fail(`${cmd}: option -${ch}: this simulator cannot build ${UNBUILDABLE[ch]}`);
    }
  };

  for (const token of shortOptions(args, OPTSTRING)) {
    if (token.kind === 'operand') { parsed.targets.push(token.value); continue; }
    if (token.kind !== 'option') return usageExit([...warnings, getoptDiagnostic(cmd, token)]);
    const outcome = apply(token.letter, token.argument);
    if (outcome !== null) return outcome;
  }
  return { kind: 'parsed', args: parsed, warnings };
}

export interface EchoProbe {
  ident: number;
  timeoutMs: number;
  ttl?: number;
  tos?: number;
  dataSize: number;
  df: boolean;
  socket: TraceSocketOptions;
  ipOptions?: readonly IPv4Option[];
  pattern?: readonly number[];
}

export interface Echo6Probe {
  ident: number;
  timeoutMs: number;
  neverFragment: boolean;
  hopLimit?: number;
  trafficClass?: number;
  flowLabel?: number;
  dataSize: number;
  pattern?: readonly number[];
}

export interface PingHost {
  readonly uid: number;
  interfaceExists(name: string): boolean;
  mayBindAddress(ip: IPAddress): boolean;
  isBroadcast(ip: IPAddress): boolean;
  route(target: IPAddress, socket: TraceSocketOptions): EchoRoute | null;
  canReach6(target: IPv6Address): boolean;
  resolveHostname(name: string): Promise<IPAddress | null>;
  resolveHostname6(name: string): Promise<IPv6Address | null>;
  lookupFailure(name: string): string;
  reverseNames(): ReverseNames;
  allocateIdent(): number;
  echo(target: IPAddress, seq: number, probe: EchoProbe): Promise<PingResult>;
  echo6(target: IPv6Address, seq: number, probe: Echo6Probe): Promise<PingResult>;
  sleep(ms: number): Promise<void>;
  now(): number;
  wallClockMs(): number;
}

export interface PingRun {
  run(shouldStop: () => boolean): Promise<number>;
  interrupt(): void;
  terminate(): void;
}

function patternBytes(pattern: string): number[] {
  const bytes: number[] = [];
  let rest = pattern;
  while (rest.length > 0 && bytes.length < MAX_PATTERN_BYTES) {
    const m = /^[0-9a-fA-F]{1,2}/.exec(rest);
    if (m === null) break;
    bytes.push(parseInt(m[0], 16));
    rest = rest.slice(m[0].length);
  }
  return bytes;
}

function fillOf(args: ParsedPingArgs): { pattern?: readonly number[] } {
  return args.pattern === undefined ? {} : { pattern: patternBytes(args.pattern) };
}

function timestampPrefix(enabled: boolean, nowMs: number): string {
  if (!enabled) return '';
  return `[${Math.floor(nowMs / 1000)}.${String((nowMs % 1000) * 1000).padStart(6, '0')}] `;
}

interface PingPlan {
  label: string;
  header: string;
  renderAddress: PingAddressRenderer;
  learn: (addresses: Iterable<string>) => Promise<void>;
  echo: (seq: number) => Promise<PingResult>;
  localErrorText: (error: LocalSocketError) => string;
}

function renderLocalError(error: LocalSocketError, mtuSeparator: string): string {
  return error.errno === 'EMSGSIZE'
    ? `local error: message too long, mtu${mtuSeparator}${error.mtu ?? 0}`
    : `local error: ${strerror(error.errno)}`;
}

interface RenderedOptions {
  readonly suffix: string;
  readonly lines: readonly string[];
}

function renderReplyOptions(
  options: readonly IPv4Option[] | undefined, render: PingAddressRenderer, previousRoute: { value: string },
): RenderedOptions {
  let suffix = '';
  const lines: string[] = [];
  for (const option of options ?? []) {
    if (option.type === IP_OPTION_RECORD_ROUTE) {
      const hops = routeAddressesOf(option).map(a => a.toString());
      if (hops.length === 0) continue;
      const key = hops.join(',');
      if (key === previousRoute.value) { suffix += '\t(same route)'; continue; }
      previousRoute.value = key;
      hops.forEach((hop, i) => lines.push(`${i === 0 ? 'RR: ' : ''}\t${hop === '0.0.0.0' ? hop : render(hop)}`));
    } else if (option.type === IP_OPTION_TIMESTAMP) {
      const reading = readTimestamp(option);
      if (reading.entries.length === 0) continue;
      let standard = 0;
      let nonStandard = 0;
      reading.entries.forEach((entry, i) => {
        const address = entry.address === null ? '' : `\t${entry.address.toString() === '0.0.0.0' ? '0.0.0.0' : render(entry.address.toString())}`;
        let time: string;
        if (entry.nonStandard) {
          time = nonStandard === 0 ? `\t${entry.msOfDay} absolute not-standard` : `\t${entry.msOfDay - nonStandard} not-standard`;
          nonStandard = entry.msOfDay;
        } else {
          time = standard === 0 ? `\t${entry.msOfDay} absolute` : `\t${entry.msOfDay - standard}`;
          standard = entry.msOfDay;
        }
        lines.push(`${i === 0 ? 'TS: ' : ''}${address}${time}`);
      });
      if (reading.overflow > 0) lines.push(`Unrecorded hops: ${reading.overflow}`);
    }
  }
  if (lines.length > 0) lines.push('');
  return { suffix, lines };
}

export function createPing(
  argv: readonly string[], host: PingHost, emit: (line: string, stream?: 'stderr') => void,
  options: { cmd?: 'ping' | 'ping6'; detached?: boolean } = {},
): PingRun {
  const cmd = options.cmd ?? 'ping';
  const complain = (line: string): void => emit(line, 'stderr');
  const results: PingResult[] = [];
  const sendTimes: number[] = [];
  let parsed: ParsedPingArgs | null = null;
  let plan: PingPlan | null = null;
  let finished = false;
  let dots = '';
  let ewmaUs8: number | undefined;
  const previousRoute = { value: '' };
  let printing: Promise<void> = Promise.resolve();

  const summary = (interrupted = false): number => {
    if (finished || plan === null || parsed === null) return finished ? 0 : 2;
    finished = true;
    const elapsed = sendTimes.length === 0 ? 0 : sendTimes[sendTimes.length - 1] - sendTimes[0];
    const stats = formatPingStats(plan.label, sendTimes.length, results, elapsed, {
      timing: parsed.size >= PING_TIMING_MIN_SIZE,
      flood: parsed.flood,
      dots,
      ewmaMs: ewmaUs8 === undefined ? undefined : ewmaUs8 / 8 / 1000,
    });
    for (const line of interrupted && !parsed.flood ? stats.slice(1) : stats) emit(line);
    const received = results.filter((r) => r.success).length;
    return received === 0 || (parsed.deadlineMs !== undefined && parsed.countGiven && received < parsed.count) ? 1 : 0;
  };

  const prepare = async (): Promise<number | null> => {
    const outcome = parsePingArgs(argv, cmd);
    if (outcome.kind === 'exit') {
      for (const line of outcome.lines) (outcome.code === 0 ? emit : complain)(line);
      return outcome.code;
    }
    for (const line of outcome.warnings) complain(line);
    const args = outcome.args;
    parsed = args;
    if (args.targets.length === 0) { complain(`${cmd}: usage error: Destination address required`); return 1; }
    if (args.targets.length > 1) {
      const prespecified = args.ipTimestamp === 'tsprespec' && args.targets.length <= MAX_PRESPECIFIED_TARGETS;
      if (args.recordRoute || (args.ipTimestamp !== undefined && !prespecified)) { complain(PING_USAGE); return 2; }
      if (!prespecified) {
        complain(`${cmd}: ${args.targets.length} destinations: this simulator cannot build IP source routing`);
        return 2;
      }
    }
    if (!options.detached || args.countGiven || args.deadlineMs !== undefined) {
      if (!args.countGiven) args.count = 0;
    } else {
      args.count = DETACHED_DEFAULT_COUNT;
    }
    if (args.pattern !== undefined) {
      const bad = /[^0-9a-fA-F]/.exec(args.pattern);
      if (bad !== null) {
        complain(`${cmd}: patterns must be specified as hex digits: ${args.pattern.slice(bad.index)}`);
        return 2;
      }
      if (!args.quiet) {
        emit(`PATTERN: 0x${patternBytes(args.pattern).map((b) => b.toString(16).padStart(2, '0')).join('')}`);
      }
    }
    const target = args.targets[args.targets.length - 1];
    const v6 = args.family === 6 || (args.family !== 4 && target.includes(':'));
    const prepared = v6 ? await prepareV6(args, target) : await prepareV4(args, target);
    if (typeof prepared === 'number') return prepared;
    plan = prepared;
    emit(plan.header);
    const interval = args.flood && !args.intervalGiven ? 0 : args.intervalMs;
    args.intervalMs = interval;
    if (host.uid !== 0 && interval < MIN_USER_INTERVAL_MS) {
      complain(`${cmd}: cannot flood, minimal interval for user must be >= ${MIN_USER_INTERVAL_MS} ms, use -i ${MIN_USER_INTERVAL_MS / 1000} (or higher)`);
      return 2;
    }
    return null;
  };

  const buildProbeOptions = async (args: ParsedPingArgs): Promise<IPv4Option[] | null> => {
    if (args.recordRoute) return [buildRecordRouteOption(RECORD_ROUTE_SLOTS)];
    if (args.ipTimestamp === 'tsonly') return [buildTimestampOption(TIMESTAMP_FLAG_ONLY, TIMESTAMP_ONLY_SLOTS)];
    if (args.ipTimestamp === 'tsandaddr') return [buildTimestampOption(TIMESTAMP_FLAG_WITH_ADDRESS, TIMESTAMP_WITH_ADDRESS_SLOTS)];
    if (args.ipTimestamp !== 'tsprespec') return [];
    const named: IPAddress[] = [];
    for (const word of args.targets.slice(0, -1)) {
      const literal = inetAton(word);
      const address = literal ?? await host.resolveHostname(word);
      if (address === null) { complain(`${cmd}: ${word}: ${host.lookupFailure(word)}`); return null; }
      named.push(address);
    }
    return [buildTimestampOption(TIMESTAMP_FLAG_PRESPECIFIED, 0, named)];
  };

  const prepareV4 = async (args: ParsedPingArgs, target: string): Promise<PingPlan | number> => {
    const literal = inetAton(target);
    if (literal === null && IPv6Address.tryParse(target) !== null) { complain(`${cmd}: ${target}: ${GAI_WRONG_FAMILY}`); return 2; }
    const address = literal ?? await host.resolveHostname(target);
    if (address === null) { complain(`${cmd}: ${target}: ${host.lookupFailure(target)}`); return 2; }
    const numeric = !args.forcedLookup && (args.numeric || literal !== null);
    const socket: TraceSocketOptions = { iface: args.device, sourceIp: args.source };
    if (args.device !== undefined && !host.interfaceExists(args.device)) {
      complain(`${cmd}: SO_BINDTODEVICE ${args.device}: No such device`);
      return 2;
    }
    const broadcast = host.isBroadcast(address);
    if (args.source === undefined && broadcast) {
      if (!args.broadcast) {
        complain(`${cmd}: Do you want to ping broadcast? Then -b. If not, check your local firewall rules`);
        return 2;
      }
      complain('WARNING: pinging broadcast address');
    }
    const route = host.route(address, socket);
    if (args.source === undefined && (route === null || route.source === null)) {
      complain(`${cmd}: connect: Network is unreachable`);
      return 2;
    }
    if (broadcast && host.uid !== 0) {
      if (args.intervalMs < MIN_USER_BROADCAST_INTERVAL_MS) {
        complain(`${cmd}: broadcast ping with too short interval: ${args.intervalMs}`);
        return 2;
      }
      if (args.mtuDisc !== undefined && args.mtuDisc !== 'do') {
        complain(`${cmd}: broadcast ping does not fragment`);
        return 2;
      }
    }
    if (args.source !== undefined && !host.mayBindAddress(args.source)) {
      complain(`${cmd}: bind: Cannot assign requested address`);
      return 2;
    }
    if (args.ttl === 0) {
      complain(`${cmd}: cannot set unicast time-to-live: ${strerror('EINVAL')}`);
      return 2;
    }
    const ipOptions = await buildProbeOptions(args);
    if (ipOptions === null) return 2;
    const optionBytes = ipOptions.length === 0 ? 0 : IP_OPTION_AREA_BYTES;
    const mtuDisc = args.mtuDisc ?? (broadcast ? 'do' : 'want');
    const packetSize = args.size + IP_AND_ICMP_HEADERS + optionBytes;
    const ident = host.allocateIdent();
    const names = host.reverseNames();
    const renderAddress: PingAddressRenderer = numeric
      ? (ip) => ip
      : (ip) => `${names.nameOf(ip) ?? ip} (${ip})`;
    const bound = args.device !== undefined || args.source !== undefined
      ? { source: (args.source ?? route?.source)!.toString(), device: args.device }
      : undefined;
    return {
      label: target,
      header: formatPingHeader(address, args.size, target === address.toString() ? undefined : target, bound, optionBytes),
      renderAddress,
      learn: (addresses) => (numeric ? Promise.resolve() : names.learn(addresses)),
      echo: async (seq) => {
        const path = host.route(address, socket);
        const mtu = path?.mtu ?? Number.MAX_SAFE_INTEGER;
        const fits = packetSize <= mtu && !(path?.mtuLocked ?? false);
        return host.echo(address, seq, {
          ident, timeoutMs: args.timeoutMs, ttl: args.ttl, tos: args.tos, dataSize: args.size,
          df: mtuDisc === 'do' || mtuDisc === 'probe' || (mtuDisc === 'want' && fits), socket,
          ...(ipOptions.length === 0 ? {} : { ipOptions }),
          ...fillOf(args),
        });
      },
      localErrorText: (error) => renderLocalError(error, '='),
    };
  };

  const prepareV6 = async (args: ParsedPingArgs, target: string): Promise<PingPlan | number> => {
    if (args.device !== undefined || args.source !== undefined) {
      complain(`${cmd}: option -I: this simulator cannot build an IPv6 source or interface binding`);
      return 2;
    }
    if (inetAton(target) !== null) { complain(`${cmd}: ${target}: ${GAI_WRONG_FAMILY}`); return 2; }
    let address: IPv6Address | null = null;
    try { address = new IPv6Address(target); } catch { address = await host.resolveHostname6(target); }
    if (address === null) { complain(`${cmd}: ${target}: ${host.lookupFailure(target)}`); return 2; }
    if (!host.canReach6(address)) { complain(`${cmd}: connect: Network is unreachable`); return 2; }
    const resolved = address;
    const ident = host.allocateIdent();
    return {
      label: target,
      header: formatPing6Header(resolved, args.size, target === resolved.toString() ? undefined : target, args.flowLabel),
      renderAddress: (ip) => ip,
      learn: () => Promise.resolve(),
      echo: (seq) => host.echo6(resolved, seq, {
        ident, timeoutMs: args.timeoutMs, neverFragment: args.mtuDisc === 'do' || args.mtuDisc === 'probe', hopLimit: args.ttl, trafficClass: args.tos,
        flowLabel: args.flowLabel, dataSize: args.size, ...fillOf(args),
      }),
      localErrorText: (error) => renderLocalError(error, ': '),
    };
  };

  const account = (r: PingResult, args: ParsedPingArgs): void => {
    if (r.success) {
      const us = Math.round(r.rttMs * 1000);
      ewmaUs8 = ewmaUs8 === undefined ? us * 8 : ewmaUs8 + us - Math.trunc(ewmaUs8 / 8);
    }
    if (args.flood && !r.success) dots += r.localError !== undefined || (r.error !== undefined && formatPingReplyLine(r, args.size) !== null) ? 'E' : '.';
  };

  const shownAddresses = (r: PingResult, args: ParsedPingArgs): Set<string> => {
    const wanted = new Set<string>();
    const collect: PingAddressRenderer = (ip) => { wanted.add(ip); return ip; };
    for (const notice of r.redirects ?? []) formatPingRedirectLine(r.seq, notice, collect);
    formatPingReplyLine(r, args.size, collect);
    renderReplyOptions(r.replyOptions, collect, { value: '' });
    return wanted;
  };

  const print = async (r: PingResult, args: ParsedPingArgs, current: PingPlan, stamp: string): Promise<void> => {
    if (args.flood || args.quiet) return;
    await current.learn(shownAddresses(r, args));
    for (const notice of r.redirects ?? []) {
      emit(`${stamp}${formatPingRedirectLine(r.seq, notice, current.renderAddress)}`);
    }
    if (r.localError !== undefined) { complain(`${cmd}: ${current.localErrorText(r.localError)}`); return; }
    const line = formatPingReplyLine(r, args.size, current.renderAddress);
    if (line === null) return;
    const shown = renderReplyOptions(r.replyOptions, current.renderAddress, previousRoute);
    emit(`${stamp}${line}${shown.suffix}`);
    for (const optionLine of shown.lines) emit(optionLine);
    if (r.sendError !== undefined) complain(`${cmd}: sendmsg: ${strerror(r.sendError)}`);
  };

  const run = async (shouldStop: () => boolean): Promise<number> => {
    const early = await prepare();
    if (early !== null) { finished = true; return early; }
    const args = parsed!;
    const current = plan!;
    const startedAt = host.now();
    const deadlineHit = () => args.deadlineMs !== undefined && host.now() - startedAt >= args.deadlineMs;
    const inflight: Promise<void>[] = [];
    let sending = true;
    let failure: unknown = null;
    const settle = (r: PingResult): void => {
      if (finished) return;
      results.push(r);
      account(r, args);
      const stamp = timestampPrefix(args.timestamp, host.wallClockMs());
      printing = printing.then(() => (finished ? undefined : print(r, args, current, stamp)));
      const received = results.filter((x) => x.success).length;
      const errors = pingErrorCount(results);
      if (args.count > 0 && received + errors >= args.count) sending = false;
      if (args.deadlineMs === undefined && args.count > 0 && results.length >= args.count) sending = false;
      if (args.deadlineMs !== undefined && errors > 0) sending = false;
    };
    for (let seq = 1; sending; seq++) {
      if (failure !== null) throw failure;
      if (shouldStop() || finished) break;
      if (args.outstanding && seq > 1 && !results.some((x) => x.seq === seq - 1 && x.success) && !args.quiet && !args.flood) {
        emit(`${timestampPrefix(args.timestamp, host.wallClockMs())}no answer yet for icmp_seq=${seq - 1}`);
      }
      sendTimes.push(host.now());
      const pace = host.sleep(args.intervalMs);
      const settled = current.echo(seq).then((r) => settle({ ...r, seq }), (error: unknown) => { failure = error; });
      inflight.push(settled);
      const winner = await Promise.race([settled.then(() => 0), pace.then(() => 1)]);
      if (!sending || finished) break;
      if (args.deadlineMs === undefined && args.count > 0 && seq >= args.count) break;
      if (winner === 0) {
        if (deadlineHit() || shouldStop()) break;
        await pace;
      }
      if (deadlineHit()) break;
    }
    if (failure !== null) throw failure;
    if (!finished && !deadlineHit() && !shouldStop()) await Promise.all(inflight);
    await printing;
    if (failure !== null) throw failure;
    if (finished) return results.some((r) => r.success) ? 0 : 1;
    return summary();
  };

  return {
    run,
    interrupt: () => { if (plan !== null) summary(true); finished = true; },
    terminate: () => { finished = true; },
  };
}

export interface PingTiming {
  sleep(ms: number): Promise<void>;
  now(): number;
}

export function pingHostOf(
  ctx: LinuxCommandContext,
  timing: PingTiming = {
    sleep: (ms) => ctx.net.getScheduler().delay(ms),
    now: () => ctx.net.getScheduler().now(),
  },
  uid = ctx.executor.userMgr.currentUid,
): PingHost {
  return {
    uid,
    interfaceExists: (name) => ctx.net.getPorts().has(name),
    mayBindAddress: (ip) => ctx.net.mayBindAddress(ip),
    isBroadcast: (ip) => ctx.net.isBroadcastDestination(ip),
    route: (target, socket) => ctx.net.echoRouteFor(target, socket),
    canReach6: (target) => ctx.net.canReach6(target),
    resolveHostname: (name) => ctx.net.resolveHostname(name),
    resolveHostname6: (name) => ctx.net.resolveHostname6(name),
    lookupFailure: (name) => ctx.net.lookupFailure(name),
    reverseNames: () => new ReverseNames(ctx.executor.nss),
    allocateIdent: () => ctx.net.allocateEchoIdent(),
    echo: async (target, seq, probe) => {
      const [result] = await ctx.net.pingSequence(target, 1, probe.timeoutMs, probe.ttl, {
        dataSize: probe.dataSize, tos: probe.tos, df: probe.df, firstSeq: seq, ident: probe.ident, socket: probe.socket,
        ...(probe.ipOptions === undefined ? {} : { ipOptions: probe.ipOptions }), pattern: probe.pattern,
      });
      return result ?? { success: false, rttMs: 0, ttl: 0, seq, bytes: 0, fromIP: '' };
    },
    echo6: async (target, seq, probe) => {
      const [result] = await ctx.net.ping6Sequence(target, 1, probe.timeoutMs, {
        dataSize: probe.dataSize, neverFragment: probe.neverFragment, hopLimit: probe.hopLimit,
        trafficClass: probe.trafficClass, flowLabel: probe.flowLabel, firstSeq: seq, ident: probe.ident, pattern: probe.pattern,
      });
      return { ...(result ?? { success: false, rttMs: 0, ttl: 0, bytes: 0, fromIP: '' }), seq };
    },
    sleep: timing.sleep,
    now: timing.now,
    wallClockMs: () => ctx.executor.simulatedDate().getTime(),
  };
}

const PING_FINISHING_SIGNALS: ReadonlySet<Signal> = new Set<Signal>(['SIGINT', 'SIGALRM']);

interface PingOutcome {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly interleaved: string;
  readonly chunks: ReadonlyArray<{ readonly fd: 1 | 2; readonly text: string }>;
}

async function runDetached(
  ctx: LinuxCommandContext, args: string[], cmd: 'ping' | 'ping6',
): Promise<PingOutcome> {
  const chunks: { fd: 1 | 2; text: string }[] = [];
  const written = (fd: 1 | 2): string => chunks.filter((chunk) => chunk.fd === fd).map(({ text }) => text).join('').replace(/\n$/, '');
  const ping = createPing(args, pingHostOf(ctx), (line, stream) => { chunks.push({ fd: stream === 'stderr' ? 2 : 1, text: `${line}\n` }); }, { cmd, detached: !ctx.supervised });
  const received = { finishing: false, killedBy: null as Signal | null };
  const stopWatching = ctx.whenKilled?.((signal) => {
    if (PING_FINISHING_SIGNALS.has(signal)) {
      received.finishing = true;
      return;
    }
    received.killedBy = signal;
    ping.terminate();
  }) ?? (() => {});
  try {
    const exitCode = await ping.run(() => received.finishing);
    const killedBy = received.killedBy;
    const interleaved = chunks.map(({ text }) => text).join('').replace(/\n$/, '');
    return { output: written(1), stderr: written(2), interleaved, exitCode: killedBy === null ? exitCode : 128 + SIGNAL_NUMBERS[killedBy], chunks };
  } finally {
    stopWatching();
  }
}

const PING_FLAGS_LIST = [
  '-4', '-6', '-B', '-b', '-C', '-c', '-D', '-d', '-f', '-H', '-h', '-I', '-i', '-L', '-M', '-n',
  '-O', '-p', '-q', '-S', '-s', '-t', '-V', '-v', '-W', '-w',
];

function completePingFlags(_ctx: LinuxCommandContext, args: string[]): string[] {
  const partial = args[args.length - 1] ?? '';
  if (partial.startsWith('-')) {
    return PING_FLAGS_LIST.filter(f => f.startsWith(partial));
  }
  return [];
}

export const pingCommand: LinuxCommand = {
  name: 'ping',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'ping [options] <destination>',
  help: 'Send ICMP ECHO_REQUEST packets to network hosts.',
  helpText: PING_USAGE,
  options: [
    { flag: '-c', description: 'Stop after <count> replies.', takesArg: true, argName: 'count' },
    { flag: '-s', description: 'Use <size> as number of data bytes to be sent.', takesArg: true, argName: 'size' },
    { flag: '-t', description: 'Define time to live.', takesArg: true, argName: 'ttl' },
    { flag: '-w', description: 'Reply wait <deadline> in seconds.', takesArg: true, argName: 'deadline' },
    { flag: '-W', description: 'Time to wait for response.', takesArg: true, argName: 'timeout' },
    { flag: '-i', description: 'Seconds between sending each packet.', takesArg: true, argName: 'interval' },
    { flag: '-I', description: 'Either interface name or address.', takesArg: true, argName: 'interface' },
    { flag: '-p', description: 'Contents of padding byte.', takesArg: true, argName: 'pattern' },
    { flag: '-M', description: 'Define path MTU discovery, can be one of <do|dont|want|probe>.', takesArg: true, argName: 'pmtud opt' },
    { flag: '-q', description: 'Quiet output.' },
    { flag: '-D', description: 'Print timestamps.' },
    { flag: '-O', description: 'Report outstanding replies.' },
    { flag: '-b', description: 'Allow pinging broadcast.' },
    { flag: '-f', description: 'Flood ping.' },
    { flag: '-n', description: 'No reverse DNS name resolution, override -H.' },
    { flag: '-V', description: 'Print version and exit.' },
    { flag: '-4', description: 'Use IPv4.' },
    { flag: '-6', description: 'Use IPv6.' },
  ],

  complete: completePingFlags,

  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
    return (await runDetached(ctx, args, 'ping')).interleaved;
  },

  async runWithStatus(ctx: LinuxCommandContext, args: string[]): Promise<PingOutcome> {
    for (const sc of ['socket', 'connect', 'bind', 'sendto', 'recvfrom', 'close']) {
      ctx.executor.publishAuditSyscall(sc);
    }
    return runDetached(ctx, args, 'ping');
  },
};

export const ping6Command: LinuxCommand = {
  name: 'ping6',
  needsNetworkContext: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'ping6 [options] <destination>',
  help: 'Send ICMPv6 ECHO_REQUEST packets to network hosts (alias for ping -6).',
  helpText: PING_USAGE,
  options: pingCommand.options,

  complete: completePingFlags,

  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
    return (await runDetached(ctx, args, 'ping6')).interleaved;
  },

  async runWithStatus(ctx: LinuxCommandContext, args: string[]): Promise<PingOutcome> {
    return runDetached(ctx, args, 'ping6');
  },
};
