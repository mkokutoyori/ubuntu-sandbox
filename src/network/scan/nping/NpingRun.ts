import type { Equipment } from '@/network/equipment/Equipment';
import { PathClock } from '@/network/core/time/PathClock';
import { ETHERTYPE_IPV4, IPAddress, type EthernetFrame, type IPv4Packet } from '@/network/core/types';
import { strerror } from '@/network/core/Errno';
import { connectErrno, randomSequenceNumber, type TcpWireOutcome } from '@/network/tcp/types';
import type { ScanProbeShape, StatelessProbeDetail } from '@/network/tcp/TcpStack';
import { traceFrameLine, type TraceDirection } from '../nmap/PacketTrace';
import type { ScanProbeFlags } from '../nmap/StatelessScans';
import { enumerateTargets, parseTargetSpec } from '../nmap/TargetSpec';
import {
  DEFAULT_DELAY_MS, DEFAULT_PACKET_COUNT, DEFAULT_TCP_TARGET_PORT, DEFAULT_TCP_WINDOW_SIZE,
  DEFAULT_UDP_SOURCE_PORT, DEFAULT_UDP_TARGET_PORT, NPING_URL, NPING_VERSION, VERBOSITY,
  emptyFlags, parseNpingArguments, type NpingMode, type NpingOptions,
} from './NpingOptions';

const WAIT_AFTER_PROBES_MS = 1000;
const FIRST_PROBE_MS = 1;
const TCP_CONNECT_BYTES = 40;
const NO_PRIVILEGE = 'root privileges';

export interface NpingHost {
  readonly device: Equipment | null;
  readonly privileged: boolean;
  localTime(format: string, atMs: number): string;
  nowMs(): number;
  resolveName(name: string): Promise<string | null>;
  tcpConnect(ip: string, port: number, sourcePort: number | null): TcpWireOutcome;
  tcpProbe(ip: string, port: number, flags: ScanProbeFlags, shape: ScanProbeShape): StatelessProbeDetail;
  udpProbe(
    ip: string, port: number, sourcePort: number,
    options: { ttl?: number; badChecksum?: boolean; sourceIp?: IPAddress; payload?: Uint8Array },
  ): boolean;
  echo(ip: string, options: { ttl?: number; identifier: number; sequence: number; dataSize: number }): Promise<boolean>;
  pause(seconds: number): Promise<void>;
}

export interface NpingOutcome {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

interface Statistics {
  sent: number;
  received: number;
  sentBytes: number;
  receivedBytes: number;
  rtts: number[];
}

function formatByteCount(bytes: number): string {
  if (bytes < 1000) return `${bytes}B`;
  if (bytes < 1000000) return `${(bytes / 1000).toFixed(3)}KB`;
  return `${(bytes / 1000000).toFixed(3)}MB`;
}

function modeAfterDefaults(options: NpingOptions, privileged: boolean): NpingMode | string {
  if (options.mode === null) return privileged ? 'icmp' : 'tcp-connect';
  if (options.mode === 'udp' && !privileged) {
    const needsRaw = options.badChecksum || options.ttl !== null || options.tos !== null
      || options.identification !== null || options.dontFragment || options.sourceAddress !== null;
    if (!needsRaw) return 'udp-unprivileged';
  }
  if (!privileged && options.mode !== 'tcp-connect' && options.mode !== 'udp-unprivileged') {
    return `Mode ${{ tcp: 'TCP', udp: 'UDP', icmp: 'ICMP' }[options.mode as 'tcp' | 'udp' | 'icmp']} requires ${NO_PRIVILEGE}.`;
  }
  return options.mode;
}

class Printer {
  readonly lines: string[] = [];

  constructor(private readonly verbosity: number) {}

  print(level: number, text: string): void {
    if (level <= this.verbosity) this.lines.push(text);
  }
}

function seconds(value: number): string {
  return value.toFixed(4);
}

export async function runNping(host: NpingHost, args: readonly string[]): Promise<NpingOutcome> {
  const parsed = parseNpingArguments(args);
  if ('exitCode' in parsed) return { output: parsed.stdout, stderr: parsed.stderr, exitCode: parsed.exitCode };
  const options = parsed.options;
  const privileged = options.privileged ?? host.privileged;
  const mode = modeAfterDefaults(options, privileged);
  if (mode.includes(' ')) return { output: '', stderr: mode, exitCode: 1 };
  if (options.targets.length === 0) {
    return { output: '', stderr: 'WARNING: No targets were specified, so 0 hosts pinged.', exitCode: 1 };
  }
  const runMode = mode as NpingMode;
  if (runMode === 'udp-unprivileged' && options.interfaceName !== null) {
    return { output: '', stderr: 'Option -e is not simulated for unprivileged UDP', exitCode: 1 };
  }
  if (options.verbosity > VERBOSITY.normal) {
    return { output: '', stderr: 'Verbosity above 0 is not simulated: the medium and high packet detail levels of ippackethdrinfo are not rendered', exitCode: 1 };
  }
  const printer = new Printer(options.verbosity);
  const startedAtMs = host.nowMs();
  printer.print(VERBOSITY.quiet1, `\nStarting Nping ${NPING_VERSION} ( ${NPING_URL} ) at ${host.localTime('%Y-%m-%d %H:%M %Z', startedAtMs)}`);
  const resolved: Array<{ ip: string; name: string | null }> = [];
  for (const target of options.targets) {
    if (parseTargetSpec(target) !== null) {
      for (const ip of enumerateTargets(target)) resolved.push({ ip, name: null });
      continue;
    }
    const ip = await host.resolveName(target);
    if (ip === null) {
      printer.print(VERBOSITY.quiet3, `Failed to resolve "${target}".`);
      continue;
    }
    resolved.push({ ip, name: target });
  }
  if (resolved.length === 0) {
    printer.print(VERBOSITY.quiet1, 'Nping done: 0 IP addresses pinged in 0.00 seconds');
    return { output: printer.lines.join('\n'), stderr: 'WARNING: No targets were specified, so 0 hosts pinged.', exitCode: 1 };
  }
  const run = new ProbeRun(host, options, runMode, printer, resolved);
  await run.execute();
  return { output: printer.lines.join('\n'), stderr: '', exitCode: 0 };
}

class ProbeRun {
  private readonly stats: Statistics = { sent: 0, received: 0, sentBytes: 0, receivedBytes: 0, rtts: [] };
  private readonly perTarget = new Map<string, Statistics>();
  private readonly startMs = PathClock.now();
  private waitedMs = 0;
  private armed: { ip: string; sentAt: number | null; replyAt: number | null; sentBytes: number } | null = null;
  private readonly targetSet: Set<string>;

  constructor(
    private readonly host: NpingHost, private readonly options: NpingOptions, private readonly mode: NpingMode,
    private readonly printer: Printer, private readonly targets: ReadonlyArray<{ ip: string; name: string | null }>,
  ) {
    this.targetSet = new Set(targets.map((target) => target.ip));
    for (const target of targets) {
      this.perTarget.set(target.ip, { sent: 0, received: 0, sentBytes: 0, receivedBytes: 0, rtts: [] });
    }
  }

  private elapsed(): number {
    return (PathClock.now() - this.startMs + this.waitedMs) / 1000;
  }

  private async wait(milliseconds: number): Promise<void> {
    this.waitedMs += milliseconds;
    await this.host.pause(milliseconds / 1000);
  }

  private observeWire(): () => void {
    const device = this.host.device;
    if (device === null) return () => {};
    const bus = device.getBus();
    const id = device.getId();
    const handle = (direction: TraceDirection, frame: EthernetFrame): void => {
      if (this.mode === 'tcp-connect' || this.mode === 'udp-unprivileged') return;
      if (frame.etherType !== ETHERTYPE_IPV4) return;
      const packet = frame.payload as IPv4Packet;
      if (packet?.type !== 'ipv4') return;
      const armed = this.armed;
      if (armed === null) return;
      if (direction === 'SENT') {
        if (armed.sentAt !== null || packet.destinationIP.toString() !== armed.ip) return;
        const line = traceFrameLine('SENT', this.elapsed(), frame, this.targetSet);
        if (line === null) return;
        armed.sentAt = this.elapsed();
        armed.sentBytes = packet.totalLength;
        if (!this.options.hideSent) this.printer.print(VERBOSITY.normal, line);
        return;
      }
      if (this.options.noCapture || armed.sentAt === null || packet.sourceIP.toString() !== armed.ip) return;
      const line = traceFrameLine('RCVD', this.elapsed(), frame, this.targetSet);
      if (line === null) return;
      this.printer.print(VERBOSITY.normal, line);
      this.stats.received++;
      this.stats.receivedBytes += packet.totalLength;
      const bucket = this.perTarget.get(armed.ip);
      if (bucket !== undefined) {
        bucket.received++;
        bucket.receivedBytes += packet.totalLength;
      }
      if (armed.replyAt === null) {
        armed.replyAt = this.elapsed();
        const rtt = (armed.replyAt - armed.sentAt) * 1000;
        this.stats.rtts.push(rtt);
        bucket?.rtts.push(rtt);
      }
    };
    const offs = [
      bus.subscribe('port.frame.tx-requested', (event) => {
        if (event.payload.deviceId === id) handle('SENT', event.payload.frame);
      }),
      bus.subscribe('port.frame.received', (event) => {
        if (event.payload.deviceId === id) handle('RCVD', event.payload.frame);
      }),
    ];
    return () => { for (const off of offs) off(); };
  }

  private account(ip: string, bytes: number): void {
    this.stats.sent++;
    this.stats.sentBytes += bytes;
    const bucket = this.perTarget.get(ip);
    if (bucket !== undefined) {
      bucket.sent++;
      bucket.sentBytes += bytes;
    }
  }

  private sourcePort(): number {
    if (this.options.sourcePort !== null) return this.options.sourcePort;
    if (this.mode === 'udp' || this.mode === 'udp-unprivileged') return DEFAULT_UDP_SOURCE_PORT;
    return this.fixedSourcePort;
  }

  private readonly fixedSourcePort = 1024 + Math.floor(Math.random() * (65535 - 1024));

  private readonly fixedSequence = randomSequenceNumber();

  private readonly fixedIdentifier = Math.floor(Math.random() * 0x10000);

  private ports(): number[] {
    if (this.mode === 'icmp') return [0];
    if (this.options.destinationPorts !== null) return this.options.destinationPorts;
    return [this.mode === 'udp' || this.mode === 'udp-unprivileged' ? DEFAULT_UDP_TARGET_PORT : DEFAULT_TCP_TARGET_PORT];
  }

  async execute(): Promise<void> {
    const count = this.options.count ?? DEFAULT_PACKET_COUNT;
    const delay = this.options.delayMs ?? DEFAULT_DELAY_MS;
    const stop = this.observeWire();
    let first = true;
    let sequence = 1;
    try {
      for (let round = 0; round < count; round++) {
        for (const port of this.ports()) {
          for (const target of this.targets) {
            await this.wait(first ? FIRST_PROBE_MS : delay);
            first = false;
            await this.probe(target, port, sequence);
            sequence++;
          }
        }
      }
      await this.wait(WAIT_AFTER_PROBES_MS);
      this.report();
    } finally {
      stop();
    }
  }

  private async probe(target: { ip: string; name: string | null }, port: number, sequence: number): Promise<void> {
    this.armed = { ip: target.ip, sentAt: null, replyAt: null, sentBytes: 0 };
    try {
      switch (this.mode) {
        case 'tcp-connect': this.connect(target, port); break;
        case 'tcp': this.rawTcp(target, port); break;
        case 'udp': this.rawUdp(target, port); break;
        case 'udp-unprivileged': this.plainUdp(target, port); break;
        case 'icmp': await this.echo(target, sequence); break;
      }
    } finally {
      const armed = this.armed;
      if (armed !== null && armed.sentAt !== null && this.mode !== 'tcp-connect' && this.mode !== 'udp-unprivileged') {
        this.account(armed.ip, armed.sentBytes);
      }
      this.armed = null;
    }
  }

  private label(target: { ip: string; name: string | null }, port: number): string {
    return target.name === null ? `${target.ip}:${port}` : `${target.name}:${port} (${target.ip}:${port})`;
  }

  private connect(target: { ip: string; name: string | null }, port: number): void {
    const sentAt = this.elapsed();
    this.printer.print(VERBOSITY.normal, `SENT (${seconds(sentAt)}s) Starting TCP Handshake > ${this.label(target, port)}`);
    this.account(target.ip, TCP_CONNECT_BYTES);
    const started = PathClock.now();
    const outcome = this.host.tcpConnect(target.ip, port, this.options.sourcePort);
    const rtt = PathClock.now() - started;
    const repliedAt = this.elapsed() + rtt / 1000;
    if (outcome === 'open') {
      this.printer.print(VERBOSITY.normal, `RCVD (${seconds(repliedAt)}s) Handshake with ${this.label(target, port)} completed`);
      this.stats.received++;
      this.stats.receivedBytes += TCP_CONNECT_BYTES;
      this.stats.rtts.push(rtt);
      const bucket = this.perTarget.get(target.ip);
      if (bucket !== undefined) {
        bucket.received++;
        bucket.receivedBytes += TCP_CONNECT_BYTES;
        bucket.rtts.push(rtt);
      }
    } else if (outcome === 'refused') {
      this.printer.print(VERBOSITY.normal,
        `RCVD (${seconds(repliedAt)}s) Possible TCP RST received from ${target.ip}:${port} --> ${strerror(connectErrno(outcome))}`);
    }
  }

  private shape(): ScanProbeShape {
    const options = this.options;
    const flags = options.flags ?? { ...emptyFlags(), syn: true };
    return {
      sourcePort: this.sourcePort(),
      ...(options.ttl === null ? {} : { ttl: options.ttl }),
      ...(options.badChecksum ? { badChecksum: true } : {}),
      ...(options.sourceAddress === null ? {} : { sourceIp: options.sourceAddress }),
      ...(options.interfaceName === null ? {} : { iface: options.interfaceName }),
      ...(options.payload === null ? {} : { payload: options.payload }),
      window: options.window ?? DEFAULT_TCP_WINDOW_SIZE,
      sequence: options.sequence ?? this.fixedSequence,
      acknowledgement: options.acknowledgement ?? (flags.ack ? randomSequenceNumber() : 0),
      ...(options.tos === null ? {} : { tos: options.tos }),
      ...(options.identification === null ? {} : { identification: options.identification }),
      ...(options.dontFragment ? { dontFragment: true } : {}),
    };
  }

  private rawTcp(target: { ip: string; name: string | null }, port: number): void {
    const flags = this.options.flags ?? { ...emptyFlags(), syn: true };
    this.host.tcpProbe(target.ip, port, flags, this.shape());
  }

  private rawUdp(target: { ip: string; name: string | null }, port: number): void {
    const options = this.options;
    this.host.udpProbe(target.ip, port, this.sourcePort(), {
      ...(options.ttl === null ? {} : { ttl: options.ttl }),
      ...(options.badChecksum ? { badChecksum: true } : {}),
      ...(options.sourceAddress === null ? {} : { sourceIp: new IPAddress(options.sourceAddress) }),
      ...(options.payload === null ? {} : { payload: options.payload }),
    });
  }

  private plainUdp(target: { ip: string; name: string | null }, port: number): void {
    const bytes = this.options.payload?.length ?? 0;
    this.printer.print(VERBOSITY.normal,
      `SENT (${seconds(this.elapsed())}s) UDP packet with ${bytes} bytes to ${this.label(target, port)}`);
    this.account(target.ip, bytes);
    this.host.udpProbe(target.ip, port, this.sourcePort(), {
      ...(this.options.payload === null ? {} : { payload: this.options.payload }),
    });
  }

  private async echo(target: { ip: string; name: string | null }, sequence: number): Promise<void> {
    await this.host.echo(target.ip, {
      ...(this.options.ttl === null ? {} : { ttl: this.options.ttl }),
      identifier: this.options.icmpIdentifier ?? this.fixedIdentifier,
      sequence: this.options.icmpSequence ?? sequence,
      dataSize: this.options.payload?.length ?? 0,
    });
  }

  private report(): void {
    const print = (level: number, text: string): void => this.printer.print(level, text);
    print(VERBOSITY.normal, ' ');
    const rtts = (stats: Statistics): string => {
      if (stats.rtts.length === 0) return 'Max rtt: N/A | Min rtt: N/A | Avg rtt: N/A';
      const max = Math.max(...stats.rtts);
      const min = Math.min(...stats.rtts);
      const average = stats.rtts.reduce((sum, value) => sum + value, 0) / stats.rtts.length;
      return `Max rtt: ${max.toFixed(3)}ms | Min rtt: ${min.toFixed(3)}ms | Avg rtt: ${average.toFixed(3)}ms`;
    };
    if (this.targets.length > 1) {
      for (const target of this.targets) {
        const bucket = this.perTarget.get(target.ip) as Statistics;
        const lost = Math.max(0, bucket.sent - bucket.received);
        const percent = bucket.sent === 0 ? 0 : (lost / bucket.sent) * 100;
        print(VERBOSITY.normal, ` Statistics for host ${target.name === null ? target.ip : `${target.name} (${target.ip})`}:`);
        print(VERBOSITY.normal, ` |  Probes Sent: ${bucket.sent} | Rcvd: ${bucket.received} | Lost: ${lost}  (${percent.toFixed(2)}%)`);
        print(VERBOSITY.quiet1, ` |_ ${rtts(bucket)}`);
      }
    } else {
      print(VERBOSITY.quiet1, rtts(this.stats));
    }
    const lost = Math.max(0, this.stats.sent - this.stats.received);
    const percent = this.stats.sent === 0 ? 0 : (lost / this.stats.sent) * 100;
    if (this.mode === 'tcp-connect') {
      print(VERBOSITY.quiet1, `TCP connection attempts: ${this.stats.sent} | Successful connections: ${this.stats.received} | Failed: ${lost} (${percent.toFixed(2)}%)`);
    } else if (this.mode === 'udp-unprivileged') {
      print(VERBOSITY.quiet1, `UDP packets sent: ${this.stats.sent} | Rcvd: ${this.stats.received} | Lost: ${lost} (${percent.toFixed(2)}%)`);
    } else {
      print(VERBOSITY.quiet1,
        `Raw packets sent: ${this.stats.sent} (${formatByteCount(this.stats.sentBytes)}) | Rcvd: ${this.stats.received} `
        + `(${formatByteCount(this.stats.receivedBytes)}) | Lost: ${lost} (${percent.toFixed(2)}%)`);
    }
    const pinged = this.targets.length;
    print(VERBOSITY.quiet1, `Nping done: ${pinged} ${pinged === 1 ? 'IP address' : 'IP addresses'} pinged in ${this.elapsed().toFixed(2)} seconds`);
  }
}
