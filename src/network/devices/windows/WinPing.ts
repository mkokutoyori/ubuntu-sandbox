
import type { StreamJobPlan } from '@/terminal/streams/LinuxStreamPlans';
import { readIcmpUnreachable } from '@/network/core/icmpUnreachable';
import type { WinCommandContext, PingResult } from './WinCommandExecutor';
import { IPAddress, IPv6Address, IP_OPTION_RECORD_ROUTE, IP_OPTION_TIMESTAMP, type IPv4Option } from '../../core/types';
import {
  buildRecordRouteOption, buildTimestampOption, readTimestamp, routeAddressesOf, TIMESTAMP_FLAG_WITH_ADDRESS,
} from '../../layers/internet/Ipv4Options';
import { requireWindowsService } from './WinFeatureGate';
import { isValidIPv4 } from '@/network/core/ip';
import { unquote } from '@/lib/format';
import type { Echo6Options, EndHost } from '../EndHost';
import type { WindowsPC } from '../WindowsPC';

const WINDOWS_PING_INTERVAL_MS = 1000;

const PING_HELP = `
Usage: ping [-t] [-a] [-n count] [-l size] [-f] [-i TTL] [-v TOS]
            [-r count] [-s count] [[-j host-list] | [-k host-list]]
            [-w timeout] [-R] [-S srcaddr] [-c compartment] [-p]
            [-4] [-6] target_name

Options:
    -t             Ping the specified host until stopped.
                   To see statistics and continue - type Control-Break;
                   To stop - type Control-C.
    -a             Resolve addresses to hostnames.
    -n count       Number of echo requests to send.
    -l size        Send buffer size.
    -f             Set Don't Fragment flag in packet (IPv4-only).
    -i TTL         Time To Live.
    -v TOS         Type Of Service (IPv4-only. This setting has been deprecated
                   and has no effect on the type of service field in the IP
                   Header).
    -r count       Record route for count hops (IPv4-only).
    -s count       Timestamp for count hops (IPv4-only).
    -j host-list   Loose source route along host-list (IPv4-only).
    -k host-list   Strict source route along host-list (IPv4-only).
    -w timeout     Timeout in milliseconds to wait for each reply.
    -R             Use routing header to test reverse route also (IPv6-only).
                   Per RFC 5095 the use of this routing header has been
                   deprecated. Some systems may drop echo requests if
                   this header is used.
    -S srcaddr     Source address to use.
    -c compartment Routing compartment identifier.
    -p             Ping a Hyper-V Network Virtualization provider address.
    -4             Force using IPv4.
    -6             Force using IPv6.`.trim();

export interface ParsedWinPing {
  count: number;
  size: number;
  ttl?: number;
  tos?: number;
  timeoutMs: number;
  targetStr: string;
  continuous: boolean;
  resolveNames: boolean;
  dontFragment: boolean;
  srcAddr?: string;
  recordRoute?: number;
  timestamp?: number;
  looseSourceRoute?: string;
  strictSourceRoute?: string;
  forceV4: boolean;
  forceV6: boolean;
  showHelp: boolean;
  parseError?: string;
  extraTargets: string[];
}

function isIntStrict(s: string, allowNeg = false): boolean {
  if (allowNeg) return /^-?\d+$/.test(s);
  return /^\d+$/.test(s);
}

export function parseWinPingArgs(args: string[]): ParsedWinPing {
  const result: ParsedWinPing = {
    count: 4,
    size: 32,
    timeoutMs: 4000,
    targetStr: '',
    continuous: false,
    resolveNames: false,
    dontFragment: false,
    forceV4: false,
    forceV6: false,
    showHelp: false,
    extraTargets: [],
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const aLower = a.toLowerCase();
    const next = args[i + 1];

    if (a === '/?' || a === '/help' || aLower === '-h' || aLower === '--help') {
      result.showHelp = true; continue;
    }
    if (aLower === '-t') { result.continuous = true; result.count = Math.min(result.count, 10); continue; }
    if (aLower === '-a') { result.resolveNames = true; continue; }
    if (aLower === '-f') { result.dontFragment = true; continue; }
    if (aLower === '-4') { result.forceV4 = true; continue; }
    if (aLower === '-6') { result.forceV6 = true; continue; }
    if (aLower === '-r' || aLower === '-p') {
      if (aLower === '-p') continue;
      if (!next || !isIntStrict(next, true)) {
        result.parseError = `Invalid value for option ${a}, valid range is from 1 to 9.`; return result;
      }
      const v = parseInt(next, 10);
      if (v < 1 || v > 9) {
        result.parseError = `Invalid value for option ${a}, valid range is from 1 to 9.`; return result;
      }
      result.recordRoute = v; i++; continue;
    }

    if (aLower === '-n') {
      if (!next || !isIntStrict(next, true)) {
        result.parseError = `Invalid value for option ${a}, valid range is from 1 to 4294967295.`; return result;
      }
      const v = parseInt(next, 10);
      if (v <= 0) {
        result.parseError = `Invalid value for option ${a}, valid range is from 1 to 4294967295.`; return result;
      }
      result.count = v;
      i++; continue;
    }

    if (aLower === '-l') {
      if (!next || !isIntStrict(next, true)) {
        result.parseError = `Invalid value for option ${a}, valid range is from 0 to 65500.`; return result;
      }
      const v = parseInt(next, 10);
      if (v < 0 || v > 65500) {
        result.parseError = `Invalid value for option ${a}, valid range is from 0 to 65500.`; return result;
      }
      result.size = v; i++; continue;
    }

    if (aLower === '-i') {
      if (!next || !isIntStrict(next, true)) {
        result.parseError = `Invalid value for option ${a}, valid range is from 1 to 255.`; return result;
      }
      const v = parseInt(next, 10);
      if (v < 1 || v > 255) {
        result.parseError = `Invalid value for option ${a}, valid range is from 1 to 255.`; return result;
      }
      result.ttl = v; i++; continue;
    }

    if (aLower === '-v') {
      if (!next || !isIntStrict(next, true)) {
        result.parseError = `Invalid value for option ${a}, valid range is from 0 to 255.`; return result;
      }
      const v = parseInt(next, 10);
      if (v < 0 || v > 255) {
        result.parseError = `Invalid value for option ${a}, valid range is from 0 to 255.`; return result;
      }
      result.tos = v; i++; continue;
    }

    if (aLower === '-w') {
      if (!next || !isIntStrict(next, true)) {
        result.parseError = `Invalid value for option ${a}.`; return result;
      }
      const v = parseInt(next, 10);
      if (v < 0) {
        result.parseError = `Invalid value for option ${a}.`; return result;
      }
      result.timeoutMs = v; i++; continue;
    }

    if (a === '-s') {
      if (!next || !isIntStrict(next, true)) {
        result.parseError = `Invalid value for option ${a}, valid range is from 1 to 4.`; return result;
      }
      const v = parseInt(next, 10);
      if (v < 1 || v > 4) {
        result.parseError = `Invalid value for option ${a}, valid range is from 1 to 4.`; return result;
      }
      result.timestamp = v; i++; continue;
    }

    if (a === '-S') {
      if (!next) { result.parseError = `Missing argument for option ${a}.`; return result; }
      if ((next.startsWith('"') && !next.endsWith('"')) ||
          (next.startsWith("'") && !next.endsWith("'"))) {
        result.parseError = `Invalid syntax — unclosed quote in source address '${next}'.`; return result;
      }
      const cleaned = unquote(next);
      if (!isValidIPv4(cleaned)) {
        result.parseError = `Invalid IPv4 address (-S argument): ${next}.`; return result;
      }
      result.srcAddr = cleaned; i++; continue;
    }

    if (aLower === '-j') {
      if (!next) { result.parseError = `Missing argument for option ${a}.`; return result; }
      const list = unquote(next).split(/[,\s]+/).filter(Boolean);
      for (const h of list) {
        if (!isValidIPv4(h)) {
          result.parseError = `Invalid host-list (-j) — invalid IP: ${h}.`; return result;
        }
      }
      result.looseSourceRoute = list.join(','); i++; continue;
    }

    if (aLower === '-k') {
      if (!next) { result.parseError = `Missing argument for option ${a}.`; return result; }
      const list = unquote(next).split(/[,\s]+/).filter(Boolean);
      for (const h of list) {
        if (!isValidIPv4(h)) {
          result.parseError = `Invalid host-list (-k) — invalid IP: ${h}.`; return result;
        }
      }
      result.strictSourceRoute = list.join(','); i++; continue;
    }

    if (aLower === '-c') {
      if (next) { i++; }
      continue;
    }

    if (a.startsWith('-') && a.length > 1) {
      result.parseError = `Bad option ${a}.\n${PING_HELP}`; return result;
    }
    const cleaned = unquote(a);
    if (!cleaned) continue;
    if (result.targetStr === '') {
      result.targetStr = cleaned;
    } else {
      result.extraTargets.push(cleaned);
    }
  }

  return result;
}

/**
 * `PING: transmit failed. General failure.` — la pile refuse d'émettre.
 * Windows n'imprime pas non plus le bloc des temps de trajet : il n'y a
 * eu ni aller ni retour à mesurer.
 */
export function formatWinPingTransmitFailure(target: string, count: number, size: number): string {
  const lines = Array.from({ length: count }, () => 'PING: transmit failed. General failure.');
  return `\nPinging ${target} with ${size} bytes of data:\n` +
         `${lines.join('\n')}\n\n` +
         `Ping statistics for ${target}:\n` +
         `    Packets: Sent = ${count}, Received = 0, Lost = ${count} (100% loss),`;
}

export function formatWinPingHeader(targetIP: IPAddress | IPv6Address, size: number, hostname?: string): string {
  const dest = hostname ? `${hostname} [${targetIP}]` : `${targetIP}`;
  return `\nPinging ${dest} with ${size} bytes of data:`;
}

export function winUnreachText(code: number | undefined): string {
  switch (code) {
    case 0: return 'Destination net unreachable.';
    case 4: return 'Packet needs to be fragmented but DF set.';
    default: return 'Destination host unreachable.';
  }
}

const tripTime = ({ rttMs }: PingResult): string => rttMs < 1 ? 'time<1ms' : `time=${Math.round(rttMs)}ms`;

export function formatWinPingReplyLine(r: PingResult, size: number): string {
  if (r.success) {
    return `Reply from ${r.fromIP}: bytes=${size} ${tripTime(r)} TTL=${r.ttl}`;
  }
  if (r.localError?.errno === 'EMSGSIZE') {
    return winUnreachText(4);
  }
  if (r.sendError === 'EPERM') return 'General failure.';
  if (r.error?.includes('Time to live exceeded')) {
    const match = r.error.match(/from ([\d.]+)/);
    return `Reply from ${match ? match[1] : 'unknown'}: TTL expired in transit.`;
  }
  const report = readIcmpUnreachable(r.error);
  if (report) {
    return `Reply from ${report.from || 'unknown'}: ${winUnreachText(report.code)}`;
  }
  if (r.error?.includes('unreachable')) {
    const match = r.error.match(/from ([\d.]+)/);
    return `Reply from ${match ? match[1] : 'unknown'}: Destination host unreachable.`;
  }
  return 'Request timed out.';
}

export function formatWinPing6ReplyLine(result: PingResult | null): string {
  if (result === null) return winUnreachText(undefined);
  if (result.success) return `Reply from ${result.fromIP}: ${tripTime(result)}`;
  if (result.icmp6?.type === 'time-exceeded') return `Reply from ${result.icmp6.from}: TTL expired in transit.`;
  if (result.icmp6?.type === 'destination-unreachable') return `Reply from ${result.icmp6.from}: ${winUnreachText(result.icmp6.code)}`;
  return result.error?.includes('unreachable') ? winUnreachText(undefined) : 'Request timed out.';
}

const echo6OptionsOf = (parsed: ParsedWinPing): Echo6Options => ({
  dataSize: parsed.size, ...(parsed.ttl === undefined ? {} : { hopLimit: parsed.ttl }),
});

const requestedFamily = (parsed: ParsedWinPing): 4 | 6 | null => parsed.forceV6 ? 6 : parsed.forceV4 ? 4 : null;

const calledByName = (typed: string, address: IPAddress | IPv6Address): string | undefined =>
  typed === address.toString() || IPv6Address.tryParse(typed) !== null ? undefined : typed;

async function pingIpv6(ctx: WinCommandContext, parsed: ParsedWinPing, target: IPv6Address): Promise<string> {
  if (ctx.executePing6Sequence === undefined || ctx.canReach6?.(target) !== true) {
    return formatWinPingTransmitFailure(target.toString(), parsed.count, parsed.size);
  }
  const results = await ctx.executePing6Sequence(target, parsed.count, parsed.timeoutMs, {
    ...echo6OptionsOf(parsed), pauseAfterErrorReplyMs: WINDOWS_PING_INTERVAL_MS,
  });
  const replies = Array.from({ length: parsed.count }, (_, index) => formatWinPing6ReplyLine(results[index] ?? null));
  return [
    formatWinPingHeader(target, parsed.size, calledByName(parsed.targetStr, target)),
    ...replies,
    ...formatWinPingStats(target.toString(), parsed.count, results, replies),
  ].join('\n');
}

const REPLY_LINE = 'Reply from ';

export function formatWinPingStats(targetIP: string, count: number, results: readonly PingResult[], replyLines: readonly string[]): string[] {
  const received = results.filter(r => r.success);
  const answered = replyLines.filter((line) => line.startsWith(REPLY_LINE)).length;
  const lost = count - answered;
  const lossPct = count === 0 ? 0 : Math.round((lost / count) * 100);
  const lines = [
    '',
    `Ping statistics for ${targetIP}:`,
    `    Packets: Sent = ${count}, Received = ${answered}, Lost = ${lost} (${lossPct}% loss),`,
  ];
  if (received.length > 0) {
    const rtts = received.map(r => Math.round(r.rttMs));
    const min = Math.min(...rtts);
    const max = Math.max(...rtts);
    const avg = Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length);
    lines.push('Approximate round trip times in milli-seconds:');
    lines.push(`    Minimum = ${min}ms, Maximum = ${max}ms, Average = ${avg}ms`);
  }
  return lines;
}

export async function cmdPing(ctx: WinCommandContext, args: string[]): Promise<string> {
  if (args.length === 0) {
    return PING_HELP;
  }

  const parsed = parseWinPingArgs(args);

  if (parsed.showHelp) return PING_HELP;
  if (parsed.parseError) return parsed.parseError;

  if (parsed.continuous && args.some(a => a.toLowerCase() === '-n') &&
      args.findIndex(a => a.toLowerCase() === '-n') !== -1) {
    const tIdx = args.findIndex(a => a.toLowerCase() === '-t');
    const nIdx = args.findIndex(a => a.toLowerCase() === '-n');
    if (nIdx < tIdx) {
      return `Invalid combination: -n and -t cannot be combined in that order.`;
    }
  }

  if (parsed.extraTargets.length > 0) {
    return `Invalid parameter: ${parsed.extraTargets[0]}.`;
  }

  if (!parsed.targetStr) {
    return PING_HELP;
  }

  if (/^\d+\.\d+\.\d+\.\d+$/.test(parsed.targetStr) && !isValidIPv4(parsed.targetStr)) {
    return `Ping request could not find host ${parsed.targetStr}. Invalid address format.`;
  }

  {
    // "General failure" only when NO interface can transmit at all. Which
    // interface actually carries the packet is the egress decision of the
    // network layer — checking eth0 alone broke multi-homed hosts.
    const anyUsable = [...ctx.ports.values()].some(
      (p) => p.getIsUp() && !p.isAdminDown(),
    );
    if (!anyUsable) return formatWinPingTransmitFailure(parsed.targetStr, parsed.count, parsed.size);
  }

  const isNumericIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.targetStr);
  if (!isNumericIp && IPv6Address.tryParse(parsed.targetStr) === null) {
    const gate = requireWindowsService(ctx, 'Dnscache');
    if (!gate.ok) {
      return `Ping request could not find host ${parsed.targetStr}. ${gate.error}`;
    }
  }
  const targetIP = await (ctx.resolvePingTarget?.(parsed.targetStr, requestedFamily(parsed)) ?? ctx.resolveHostname(parsed.targetStr));
  if (!targetIP) {
    return `Ping request could not find host ${parsed.targetStr}. Please check the name and try again.`;
  }

  if (targetIP instanceof IPv6Address) return pingIpv6(ctx, parsed, targetIP);

  // What the stack decides before anything reaches the wire. A send it
  // refuses is `transmit failed`, and no amount of waiting turns it into
  // a timeout: no route at all, or an egress interface that cannot drive
  // its wire — shut down, or with nothing on the far end.
  const egress = ctx.resolvePingEgress?.(targetIP);
  const selfAddressed = targetIP.isLoopback()
    || [...ctx.ports.values()].some(p => p.getIPAddress()?.toString() === targetIP.toString());
  if (!selfAddressed && ctx.resolvePingEgress) {
    if (!egress || !egress.port.getIsUp() || egress.port.isAdminDown() || !egress.port.hasCarrier()) {
      return formatWinPingTransmitFailure(parsed.targetStr, parsed.count, parsed.size);
    }
  }

  const results = await ctx.executePingSequence(targetIP, parsed.count, parsed.timeoutMs, parsed.ttl,
    {
      dataSize: parsed.size, df: parsed.dontFragment, pauseAfterErrorReplyMs: WINDOWS_PING_INTERVAL_MS,
      ...(optionsRequested(parsed).length === 0 ? {} : { ipOptions: optionsRequested(parsed) }),
    });
  const hostname = parsed.targetStr !== targetIP.toString() ? parsed.targetStr : undefined;

  const selfSourceIP = egress?.onLink ? egress.port.getIPAddress()?.toString() : undefined;
  return formatPingOutput(
    targetIP, parsed.count, parsed.size, results, hostname, { ...parsed, selfSourceIP },
  );
}

function optionsRequested(parsed: ParsedWinPing): IPv4Option[] {
  if (parsed.recordRoute) return [buildRecordRouteOption(parsed.recordRoute)];
  if (parsed.timestamp) return [buildTimestampOption(TIMESTAMP_FLAG_WITH_ADDRESS, parsed.timestamp)];
  return [];
}

function formatPingOutput(
  targetIP: IPAddress,
  count: number,
  size: number,
  results: PingResult[],
  hostname: string | undefined,
  opts: ParsedWinPing & { selfSourceIP?: string },
): string {
  const replies: string[] = [];
  if (results.length === 0) {
    // The path was usable — that was checked before sending — so an empty
    // run means the probes left and drew nothing back. On the local
    // subnet that is the target failing to answer ARP, which Windows
    // reports from the sender's own address; anywhere else it is the
    // ordinary timeout.
    const line = opts.selfSourceIP
      ? `Reply from ${opts.selfSourceIP}: Destination host unreachable.`
      : 'Request timed out.';
    for (let i = 0; i < count; i++) replies.push(line);
  } else {
    for (const r of results) replies.push(formatWinPingReplyLine(r, size));
  }
  const lines: string[] = [
    formatWinPingHeader(targetIP, size, hostname), ...replies, ...formatWinPingStats(targetIP.toString(), count, results, replies),
  ];

  const answer = results.find(r => r.success && r.replyOptions !== undefined);
  const carried = (type: number): IPv4Option | undefined => answer?.replyOptions?.find(o => o.type === type);

  const route = carried(IP_OPTION_RECORD_ROUTE);
  if (opts.recordRoute && route !== undefined) {
    const hops = routeAddressesOf(route);
    if (hops.length > 0) {
      lines.push('');
      lines.push('Route:');
      for (const hop of hops) lines.push(`    ${hop}`);
    }
  }

  const stamped = carried(IP_OPTION_TIMESTAMP);
  if (opts.timestamp && stamped !== undefined) {
    const entries = readTimestamp(stamped).entries;
    if (entries.length > 0) {
      lines.push('');
      lines.push('Timestamp:');
      for (const entry of entries) lines.push(`    ${entry.address} : ${entry.msOfDay}`);
    }
  }

  return lines.join('\n');
}

export function pingExitCode(output: string): number {
  const received = /Received = (\d+)/.exec(output);
  if (received !== null) return Number(received[1]) > 0 ? 0 : 1;
  return /transmit failed|could not find host|Invalid|Bad |usage:/i.test(output) ? 1 : 0;
}

export interface WinPingStreamIO {
  line(text: string): void;
  error(text: string): void;
  cancelled(): boolean;
  delay(ms: number): Promise<void>;
}

export interface WinPingStream {
  run(): Promise<void>;
  emitStats(): void;
}

export function parseWinPingCommand(commandLine: string): ParsedWinPing | null {
  const tokens = commandLine.trim().split(/\s+/);
  if (tokens[0].toLowerCase() !== 'ping') return null;
  if (/[|<>&]/.test(commandLine)) return null;
  const parsed = parseWinPingArgs(tokens.slice(1));
  return parsed.targetStr ? parsed : null;
}

const NO_ANSWER: PingResult = { success: false, rttMs: 0, ttl: 0, seq: 0, bytes: 0, fromIP: '' };

export function createWinPingStream(
  device: Pick<EndHost, 'pingStreamInSession'> & Partial<Pick<WindowsPC, 'pingStream6' | 'resolvePingTarget' | 'canReach6'>>,
  parsed: ParsedWinPing,
  io: WinPingStreamIO,
): WinPingStream {
  const results: PingResult[] = [];
  const replies: string[] = [];
  const record = (result: PingResult, line: string): void => {
    results.push(result);
    replies.push(line);
    io.line(line);
  };
  let label = parsed.targetStr;
  const emitStats = (): void => {
    for (const text of formatWinPingStats(label, results.length, results, replies)) io.line(text);
  };
  const runIpv6 = async (target: IPv6Address): Promise<void> => {
    label = target.toString();
    if (device.canReach6?.(target) !== true) {
      for (const text of formatWinPingTransmitFailure(label, parsed.count, parsed.size).split('\n')) io.line(text);
      return;
    }
    io.line(formatWinPingHeader(target, parsed.size, calledByName(parsed.targetStr, target)));
    await device.pingStream6?.(target, {
      count: parsed.continuous ? 0 : parsed.count, timeoutMs: parsed.timeoutMs, intervalMs: WINDOWS_PING_INTERVAL_MS, echo: echo6OptionsOf(parsed),
      onResult: (result) => record(result ?? NO_ANSWER, formatWinPing6ReplyLine(result)),
      shouldStop: () => io.cancelled(),
      sleep: (ms) => io.delay(ms),
    });
    if (!io.cancelled()) emitStats();
  };
  const run = async (): Promise<void> => {
    const target = await device.resolvePingTarget?.(parsed.targetStr, requestedFamily(parsed));
    if (target instanceof IPv6Address) return runIpv6(target);
    const outcome = await device.pingStreamInSession(parsed.targetStr, {
      count: parsed.continuous ? 0 : parsed.count,
      ttl: parsed.ttl,
      timeoutMs: 2000,
      intervalMs: 1000,
      onResolved: (ip, hostname) => { label = ip.toString(); io.line(formatWinPingHeader(ip, parsed.size, hostname)); },
      onResult: (r) => record(r, formatWinPingReplyLine(r, parsed.size)),
      shouldStop: () => io.cancelled(),
      sleep: (ms) => io.delay(ms),
    });
    if (io.cancelled()) return;
    if (!outcome.resolved && results.length === 0) {
      io.error(outcome.reason === 'name'
        ? `Ping request could not find host ${parsed.targetStr}. Please check the name and try again.`
        : 'Request timed out.');
      return;
    }
    emitStats();
  };
  return { run, emitStats };
}

export function planWinPingStream(device: Parameters<typeof createWinPingStream>[0], line: string): StreamJobPlan | null {
  const parsed = parseWinPingCommand(line);
  if (parsed === null) return null;
  let stream: WinPingStream | null = null;
  return {
    kind: 'job',
    jobKind: 'streaming',
    lineOriented: true,
    run: async (ctx) => {
      stream = createWinPingStream(device, parsed, {
        line: (text) => ctx.sink.line(text),
        error: (text) => ctx.sink.error(text),
        cancelled: () => ctx.cancelled(),
        delay: (ms) => ctx.delay(ms),
      });
      await stream.run();
    },
    onInterrupt: () => stream?.emitStats(),
  };
}
