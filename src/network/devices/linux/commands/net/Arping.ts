import { IPAddress } from '@/network/core/types';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';

const ARPING_USAGE = 'Usage: arping [-fqbDUAV] [-c count] [-w timeout] [-I device] destination';

interface ParsedArpingArgs {
  count: number;
  iface?: string;
  target: string;
  quiet: boolean;
  source?: string;
  /** -A: gratuitous ARP REPLY. -U: gratuitous ARP REQUEST. Neither: unicast probe (existing behaviour). */
  gratuitous: 'reply' | 'request' | null;
}

function parseArpingArgs(args: string[]): ParsedArpingArgs {
  const result: ParsedArpingArgs = { count: 0, target: '', quiet: false, gratuitous: null };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-c') { result.count = parseInt(args[++i], 10) || 0; continue; }
    if (a === '-I' || a === '-i') { result.iface = args[++i]; continue; }
    if (a === '-s') { result.source = args[++i] ?? ''; continue; }
    if (a === '-w') { i++; continue; }
    if (a === '-q') { result.quiet = true; continue; }
    if (a === '-A') { result.gratuitous = 'reply'; continue; }
    if (a === '-U') { result.gratuitous = 'request'; continue; }
    if (!a.startsWith('-')) result.target = a;
  }
  return result;
}

async function resolvedTarget(ctx: LinuxCommandContext, target: string): Promise<string | null> {
  if (IPAddress.isValid(target)) return target;
  const address = await ctx.net.resolveHostname(target);
  return address === null ? null : address.toString();
}

function sourceProblem(ctx: LinuxCommandContext, source: string | undefined): string | null {
  if (source === undefined) return null;
  const address = IPAddress.tryParse(source);
  if (address === null) return `arping: invalid source ${source}`;
  const local = [...ctx.net.getPorts().values()].some((port) => port.ownsIPv4(address));
  return local ? null : 'arping: bind: Cannot assign requested address';
}

/** RFC 5227 gratuitous ARP announcement — real `arping -A`/`-U`, distinct from the default unicast-probe mode. */
async function runGratuitous(ctx: LinuxCommandContext, parsed: ParsedArpingArgs): Promise<{ output: string; exitCode: number }> {
  const resolved = await resolvedTarget(ctx, parsed.target);
  if (resolved === null) {
    return { output: `arping: unknown host ${parsed.target}`, exitCode: 2 };
  }
  const ports = ctx.net.getPorts();
  const iface = parsed.iface ?? [...ports.keys()].find((n) => n !== 'lo');
  if (!iface || !ports.has(iface)) {
    return { output: `arping: ${parsed.iface ?? iface}: invalid argument — device not found`, exitCode: 2 };
  }
  const probes = parsed.count > 0 ? parsed.count : 1;
  const targetIP = new IPAddress(resolved);
  const senderIP = parsed.source === undefined ? targetIP : new IPAddress(parsed.source);
  let sent = 0;
  for (let i = 0; i < probes; i++) {
    if (ctx.net.sendGratuitousArp(iface, senderIP, parsed.gratuitous!, targetIP)) sent++;
  }
  const lines = [`ARPING ${resolved} from ${senderIP} ${iface}`, `Sent ${sent} probes (${sent} broadcast(s))`, 'Received 0 response(s)'];
  return { output: lines.join('\n'), exitCode: sent > 0 ? 0 : 1 };
}

async function runArping(ctx: LinuxCommandContext, args: string[]): Promise<{ output: string; exitCode: number }> {
  const parsed = parseArpingArgs(args);
  if (!parsed.target) return { output: ARPING_USAGE, exitCode: 2 };

  const refusal = sourceProblem(ctx, parsed.source);
  if (refusal !== null) return { output: refusal, exitCode: 2 };

  const result = await (parsed.gratuitous ? runGratuitous(ctx, parsed) : runProbe(ctx, parsed));
  return parsed.quiet && result.exitCode < 2 ? { ...result, output: '' } : result;
}

const PROBE_INTERVAL_MS = 1000;

async function runProbe(ctx: LinuxCommandContext, parsed: ParsedArpingArgs): Promise<{ output: string; exitCode: number }> {
  const resolved = await resolvedTarget(ctx, parsed.target);
  if (resolved === null) {
    return { output: `arping: unknown host ${parsed.target}`, exitCode: 2 };
  }
  const targetIP = new IPAddress(resolved);
  const ports = ctx.net.getPorts();
  const iface = parsed.iface ?? ctx.net.resolveRouteFromTable(targetIP, null)?.iface;
  if (!iface || !ports.has(iface)) {
    return { output: `arping: ${parsed.iface ?? 'no suitable device found'}: invalid argument`, exitCode: 2 };
  }
  const source = parsed.source === undefined ? ports.get(iface)!.getIPAddress() : new IPAddress(parsed.source);
  const probes = parsed.count > 0 ? parsed.count : 1;
  const scheduler = ctx.net.getScheduler();
  const lines = [`ARPING ${resolved} from ${source?.toString() ?? '0.0.0.0'} ${iface}`];
  let received = 0;
  for (let i = 0; i < probes; i++) {
    const sentAt = scheduler.now();
    const mac = await ctx.net.probeArp(iface, targetIP, PROBE_INTERVAL_MS);
    if (mac) {
      received++;
      const rtt = (scheduler.now() - sentAt).toFixed(3);
      lines.push(`Unicast reply from ${resolved} [${mac.toString().toUpperCase()}]  ${rtt}ms`);
    }
  }
  lines.push(`Sent ${probes} probes (${probes} broadcast(s))`);
  lines.push(`Received ${received} response(s)`);
  return { output: lines.join('\n'), exitCode: received > 0 ? 0 : 1 };
}

export const arpingCommand: LinuxCommand = {
  name: 'arping',
  needsNetworkContext: true,
  foregroundClient: true,
  manSection: 8,
  usage: 'arping [-fqbDUAV] [-c count] [-w timeout] [-I device] destination',
  help: 'Send ARP requests/announcements to a neighbor on the local network.',
  options: [
    { flag: '-c', description: 'Stop after sending count packets.', takesArg: true, argName: 'count' },
    { flag: '-q', description: 'Quiet output.' },
    { flag: '-I', description: 'Bind to a specific interface.', takesArg: true, argName: 'device' },
    { flag: '-s', description: 'Source IP address.', takesArg: true, argName: 'source' },
    { flag: '-A', description: 'Send gratuitous ARP REPLY (unsolicited announcement).' },
    { flag: '-U', description: 'Send gratuitous ARP REQUEST (unsolicited announcement).' },
  ],

  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
    const result = await runArping(ctx, args);
    return result.output;
  },

  runWithStatus(ctx: LinuxCommandContext, args: string[]): Promise<{ output: string; exitCode: number }> {
    return runArping(ctx, args);
  },
};
