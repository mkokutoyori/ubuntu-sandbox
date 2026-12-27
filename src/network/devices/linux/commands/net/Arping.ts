import { inetAton } from '@/network/core/InetAton';
import { IPAddress, MACAddress, type ARPPacket } from '@/network/core/types';
import { PathClock } from '@/network/core/time/PathClock';
import { SIGNAL_NUMBERS, type Signal } from '../../LinuxProcessManager';
import { getoptDiagnostic, shortOptions } from '../Getopt';
import type { ArpSocketPacket, RawArpSocket } from '../../../EndHost';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { INT_MAX, IPUTILS_VERSION_LINE, strtolOrErr } from './IputilsCommon';
import type { PingTiming } from './Ping';

const VERSION = `arping ${IPUTILS_VERSION_LINE}`;
const USAGE = [
  '', 'Usage:', '  arping [options] <destination>', '', 'Options:',
  '  -f            quit on first reply', '  -q            be quiet', '  -b            keep on broadcasting, do not unicast',
  '  -D            duplicate address detection mode', '  -U            unsolicited ARP mode, update your neighbours',
  '  -A            ARP answer mode, update your neighbours', '  -V            print version and exit',
  '  -c <count>    how many packets to send', '  -w <timeout>  how long to wait for a reply',
  '  -i <interval> set interval between packets (default: 1 second)', '  -I <device>   which ethernet device to use',
  '  -s <source>   source ip address', '  <destination> dns name or ip address', '', 'For more details see arping(8).', '',
].join('\n');

const EXIT_FAILURE = 1;
const EXIT_SETUP = 2;
const FINISHING_SIGNALS: ReadonlySet<Signal> = new Set<Signal>(['SIGINT', 'SIGQUIT', 'SIGTERM']);

interface ArpingOptions {
  broadcastOnly: boolean;
  duplicateDetection: boolean;
  quitOnReply: boolean;
  unsolicited: boolean;
  answers: boolean;
  quiet: boolean;
  count: number | null;
  timeoutSeconds: number;
  intervalSeconds: number;
  device: string | null;
  source: string | null;
  target: string;
}

type ParsedArping = { readonly options: ArpingOptions } | { readonly exitCode: number; readonly stdout?: string; readonly stderr?: string };

export interface ArpingPort { readonly name: string; readonly isUp: boolean; readonly speaksArp: boolean; readonly mac: MACAddress; readonly address: IPAddress | null }

export interface ArpingHost {
  readonly rawSocketsPermitted: boolean;
  port(name: string): ArpingPort | null;
  deviceTowards(target: IPAddress): string | null;
  sourceTowards(target: IPAddress, device: string): IPAddress | null;
  mayBindAddress(address: IPAddress): boolean;
  resolveHostname(name: string): Promise<IPAddress | null>;
  lookupFailure(name: string): string;
  openArpSocket(device: string, receive: (packet: ArpSocketPacket) => void): RawArpSocket;
  sleep(ms: number): Promise<void>;
}

export interface ArpingOutput { stdout(line: string): void; stderr(line: string): void }

export interface ArpingRun { run(shouldStop: () => boolean): Promise<number>; interrupt(): void }

export function parseArping(args: readonly string[]): ParsedArping {
  const options: ArpingOptions = {
    broadcastOnly: false, duplicateDetection: false, quitOnReply: false, unsolicited: false, answers: false, quiet: false,
    count: null, timeoutSeconds: 0, intervalSeconds: 1, device: null, source: null, target: '',
  };
  const operands: string[] = [];
  const usage = (diagnostic = ''): ParsedArping => ({ exitCode: EXIT_SETUP, stderr: `${diagnostic}${USAGE}` });
  for (const option of shortOptions(args, 'h?bfDUAqc:w:i:s:I:V')) {
    if (option.kind === 'operand') { operands.push(option.value); continue; }
    if (option.kind !== 'option') return usage(`${getoptDiagnostic('arping', option)}\n`);
    const argument = option.argument ?? '';
    switch (option.letter) {
      case 'b': options.broadcastOnly = true; break;
      case 'D': options.duplicateDetection = true; options.quitOnReply = true; break;
      case 'U': options.unsolicited = true; break;
      case 'A': options.answers = true; options.unsolicited = true; break;
      case 'q': options.quiet = true; break;
      case 'f': options.quitOnReply = true; break;
      case 'I': options.device = argument === '' ? null : argument; break;
      case 's': options.source = argument; break;
      case 'V': return { exitCode: 0, stdout: VERSION };
      case 'c': case 'w': case 'i': {
        const number = strtolOrErr('arping', argument, 'invalid argument', option.letter === 'c' ? 1n : 0n, BigInt(INT_MAX));
        if ('error' in number) return { exitCode: EXIT_FAILURE, stderr: number.error };
        if (option.letter === 'c') options.count = number.value;
        else if (option.letter === 'w') options.timeoutSeconds = number.value;
        else options.intervalSeconds = number.value;
        break;
      }
      default: return usage();
    }
  }
  if (operands.length !== 1) return usage();
  options.target = operands[0];
  return { options };
}

const elapsedText = (elapsedMs: number): string => {
  const microseconds = Math.round(elapsedMs * 1000);
  const milliseconds = Math.floor((microseconds + 500) / 1000);
  return `${milliseconds}.${String(microseconds - (milliseconds * 1000 - 500)).padStart(3, '0')}ms`;
};

const hexOf = (mac: MACAddress): string => mac.toString().toUpperCase();

interface Journey { readonly device: ArpingPort; readonly target: IPAddress; readonly source: IPAddress }

class ArpingExchange {
  private sent = 0;
  private broadcastsSent = 0;
  private received = 0;
  private broadcastsReceived = 0;
  private requestsReceived = 0;
  private unicastTo: MACAddress | null = null;
  private lastSentAt = 0;
  done = false;

  constructor(private readonly options: ArpingOptions, private readonly journey: Journey, private readonly output: ArpingOutput) {}

  send(socket: RawArpSocket): void {
    const { device, source, target } = this.journey;
    const destination = this.unicastTo ?? MACAddress.broadcast();
    this.lastSentAt = PathClock.now();
    this.sent += 1;
    if (this.unicastTo === null) this.broadcastsSent += 1;
    socket.send({
      type: 'arp', operation: this.options.answers ? 'reply' : 'request', senderMAC: device.mac, senderIP: source,
      targetMAC: this.options.answers ? device.mac : destination, targetIP: target,
    }, destination);
  }

  receive({ packet, unicast }: ArpSocketPacket): void {
    if (this.done || !this.concerns(packet)) return;
    if (!this.options.quiet) this.output.stdout(this.lineOf(packet, unicast));
    this.received += 1;
    if (this.options.timeoutSeconds > 0 && this.received === this.options.count) { this.done = true; return; }
    if (!unicast) this.broadcastsReceived += 1;
    if (packet.operation === 'request') this.requestsReceived += 1;
    if (this.options.quitOnReply) { this.done = true; return; }
    if (!this.options.broadcastOnly) this.unicastTo = packet.senderMAC;
  }

  private concerns(packet: ARPPacket): boolean {
    const { device, source, target } = this.journey;
    if (!packet.senderIP.equals(target)) return false;
    if (!this.options.duplicateDetection) return packet.targetIP.equals(source) && packet.targetMAC.equals(device.mac);
    return !packet.senderMAC.equals(device.mac) && (source.isUnspecified() || source.equals(packet.targetIP));
  }

  private lineOf(packet: ARPPacket, unicast: boolean): string {
    const { device, source } = this.journey;
    const otherAddress = !packet.targetIP.equals(source);
    const otherMac = !packet.targetMAC.equals(device.mac);
    const forWhom = `${otherAddress ? `for ${packet.targetIP} ` : ''}${otherMac ? `${otherAddress ? '' : 'for '}[${hexOf(packet.targetMAC)}]` : ''}`;
    return `${unicast ? 'Unicast' : 'Broadcast'} ${packet.operation} from ${packet.senderIP} [${hexOf(packet.senderMAC)}] ${forWhom} ${elapsedText(PathClock.now() - this.lastSentAt)}`;
  }

  finish(): number {
    if (!this.options.quiet) {
      const kinds = [
        ...(this.requestsReceived > 0 ? [`${this.requestsReceived} request(s)`] : []),
        ...(this.broadcastsReceived > 0 ? [`${this.broadcastsReceived} broadcast(s)`] : []),
      ];
      this.output.stdout(`Sent ${this.sent} probes (${this.broadcastsSent} broadcast(s))`);
      this.output.stdout(`Received ${this.received} response(s)${kinds.length === 0 ? '' : ` (${kinds.join(', ')})`}`);
    }
    if (this.options.duplicateDetection) return this.received > 0 || this.broadcastsSent === this.received ? 1 : 0;
    if (this.options.unsolicited) return 0;
    return this.received === 0 || this.sent !== this.received ? 1 : 0;
  }
}

class SetupFailure extends Error {
  constructor(readonly exitCode: number, readonly report: (output: ArpingOutput) => void = () => undefined) { super(); }
}

const refused = (exitCode: number, message: string): SetupFailure => new SetupFailure(exitCode, (output) => output.stderr(`arping: ${message}`));

async function targetOf(options: ArpingOptions, host: ArpingHost): Promise<IPAddress> {
  const numeric = inetAton(options.target);
  if (numeric !== null) return numeric;
  const resolved = await host.resolveHostname(options.target);
  if (resolved === null) throw refused(EXIT_SETUP, `${options.target}: ${host.lookupFailure(options.target)}`);
  return resolved;
}

function deviceOf(options: ArpingOptions, target: IPAddress, host: ArpingHost): ArpingPort {
  const name = options.device ?? host.deviceTowards(target);
  if (name === null) throw refused(EXIT_FAILURE, 'NETLINK_ROUTE unexpected iov element');
  const device = host.port(name);
  if (device === null) throw refused(EXIT_SETUP, `Device ${name} not available.`);
  const unusable = (exitCode: number, state: string): SetupFailure =>
    new SetupFailure(exitCode, (output) => { if (!options.quiet) output.stdout(`Interface "${name}" is ${state}`); });
  if (!device.isUp) throw unusable(EXIT_SETUP, 'down');
  if (!device.speaksArp) throw unusable(options.duplicateDetection ? 0 : EXIT_SETUP, 'not ARPable');
  return device;
}

function sourceOf(options: ArpingOptions, target: IPAddress, device: string, host: ArpingHost): IPAddress {
  const given = options.source === null ? null : inetAton(options.source);
  if (options.source !== null && given === null) throw refused(EXIT_SETUP, `invalid source ${options.source}`);
  const unspecified = new IPAddress('0.0.0.0');
  if (options.duplicateDetection && given === null) return unspecified;
  const announced = given ?? (options.unsolicited && !options.duplicateDetection ? target : null);
  if (announced === null) return host.sourceTowards(target, device) ?? unspecified;
  if (!announced.isUnspecified() && !host.mayBindAddress(announced)) throw refused(EXIT_SETUP, 'bind: Cannot assign requested address');
  return announced;
}

async function journeyOf(options: ArpingOptions, host: ArpingHost): Promise<Journey> {
  const target = await targetOf(options, host);
  const device = deviceOf(options, target, host);
  return { device, target, source: sourceOf(options, target, device.name, host) };
}

export function createArping(args: readonly string[], host: ArpingHost, output: ArpingOutput, limit: { readonly defaultCount?: number } = {}): ArpingRun {
  let exchange: ArpingExchange | null = null;
  let interrupted: number | null = null;

  const probe = async (options: ArpingOptions, journey: Journey, shouldStop: () => boolean): Promise<number> => {
    const running = new ArpingExchange(options, journey, output);
    exchange = running;
    const socket = host.openArpSocket(journey.device.name, (packet) => running.receive(packet));
    const ended = (): boolean => running.done || interrupted !== null || shouldStop();
    const intervalMs = options.intervalSeconds * 1000;
    const deadlineMs = options.timeoutSeconds > 0 ? options.timeoutSeconds * 1000 : Number.POSITIVE_INFINITY;
    const count = options.count ?? (options.timeoutSeconds > 0 ? undefined : limit.defaultCount) ?? Number.POSITIVE_INFINITY;
    try {
      running.send(socket);
      let elapsedMs = 0;
      let expirations = 1;
      while (!ended()) {
        const pauseMs = Math.min(intervalMs > 0 ? intervalMs : 1000, deadlineMs - elapsedMs);
        await host.sleep(pauseMs);
        elapsedMs += pauseMs;
        if (ended() || elapsedMs >= deadlineMs) break;
        if (intervalMs === 0) continue;
        expirations += 1;
        if (count < expirations) break;
        running.send(socket);
      }
    } finally {
      socket.close();
    }
    return interrupted ?? running.finish();
  };

  return {
    run: async (shouldStop) => {
      const parsed = parseArping(args);
      if (!('options' in parsed)) {
        if (parsed.stdout !== undefined) output.stdout(parsed.stdout);
        if (parsed.stderr !== undefined) output.stderr(parsed.stderr.replace(/\n$/, ''));
        return parsed.exitCode;
      }
      const { options } = parsed;
      if (!host.rawSocketsPermitted) {
        output.stderr('arping: socket: Operation not permitted');
        return EXIT_SETUP;
      }
      try {
        const journey = await journeyOf(options, host);
        if (!options.quiet) output.stdout(`ARPING ${journey.target} from ${journey.source} ${journey.device.name}`);
        if (options.source === null && journey.source.isUnspecified() && !options.duplicateDetection) throw refused(EXIT_SETUP, 'no source address in not-DAD mode');
        return await probe(options, journey, shouldStop);
      } catch (failure) {
        if (!(failure instanceof SetupFailure)) throw failure;
        failure.report(output);
        return failure.exitCode;
      }
    },
    interrupt: () => {
      interrupted ??= exchange?.finish() ?? EXIT_FAILURE;
    },
  };
}

export function arpingHostOf(
  ctx: LinuxCommandContext, timing: Pick<PingTiming, 'sleep'> = { sleep: (ms) => ctx.net.getScheduler().delay(ms) },
): ArpingHost {
  const { net } = ctx;
  return {
    rawSocketsPermitted: ctx.executor.holdsCapability('CAP_NET_RAW', '/usr/bin/arping'),
    port: (name) => {
      const port = net.getPorts().get(name);
      if (port === undefined) return null;
      return { name, isUp: port.getIsUp(), speaksArp: !port.isLoopback() && !port.isCarrierless(), mac: port.getMAC(), address: port.getIPAddress() };
    },
    deviceTowards: (target) => (net.isLocalAddress(target) ? 'lo' : net.resolveRouteFromTable(target, null)?.iface ?? null),
    sourceTowards: (target, device) => (net.isLocalAddress(target) ? target : net.echoRouteFor(target, { iface: device })?.source ?? net.getPorts().get(device)?.getIPAddress() ?? null),
    mayBindAddress: (address) => net.mayBindAddress(address),
    resolveHostname: (name) => net.resolveHostname(name),
    lookupFailure: (name) => net.lookupFailure(name),
    openArpSocket: (device, receive) => net.openArpSocket(device, receive),
    sleep: timing.sleep,
  };
}

async function runArping(ctx: LinuxCommandContext, args: string[]): Promise<{ output: string; stderr: string; exitCode: number }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const arping = createArping(args, arpingHostOf(ctx), { stdout: (line) => stdout.push(line), stderr: (line) => stderr.push(line) }, ctx.supervised ? {} : { defaultCount: 1 });
  let finishing = false;
  let killedBy: Signal | null = null;
  const stopWatching = ctx.whenKilled?.((signal) => {
    finishing = true;
    if (!FINISHING_SIGNALS.has(signal)) killedBy = signal;
  }) ?? (() => {});
  try {
    const exitCode = await arping.run(() => finishing);
    return {
      output: stdout.join('\n'), stderr: stderr.map((line) => `${line}\n`).join(''),
      exitCode: killedBy === null ? exitCode : 128 + SIGNAL_NUMBERS[killedBy as Signal],
    };
  } finally {
    stopWatching();
  }
}

export const arpingCommand: LinuxCommand = {
  name: 'arping',
  needsNetworkContext: true,
  foregroundClient: true,
  ownsHelpOption: true,
  manSection: 8,
  usage: 'arping [options] <destination>',
  help: 'Send ARP REQUEST packets to a neighbour host.',
  options: [
    { flag: '-f', description: 'quit on first reply' }, { flag: '-q', description: 'be quiet' },
    { flag: '-b', description: 'keep on broadcasting, do not unicast' }, { flag: '-D', description: 'duplicate address detection mode' },
    { flag: '-U', description: 'unsolicited ARP mode, update your neighbours' }, { flag: '-A', description: 'ARP answer mode, update your neighbours' },
    { flag: '-V', description: 'print version and exit' }, { flag: '-c', description: 'how many packets to send', takesArg: true, argName: 'count' },
    { flag: '-w', description: 'how long to wait for a reply', takesArg: true, argName: 'timeout' },
    { flag: '-i', description: 'set interval between packets (default: 1 second)', takesArg: true, argName: 'interval' },
    { flag: '-I', description: 'which ethernet device to use', takesArg: true, argName: 'device' },
    { flag: '-s', description: 'source ip address', takesArg: true, argName: 'source' },
  ],

  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
    const { output, stderr } = await runArping(ctx, args);
    return [stderr, output].filter((text) => text !== '').join('');
  },

  runWithStatus: (ctx, args) => runArping(ctx, args),
};
