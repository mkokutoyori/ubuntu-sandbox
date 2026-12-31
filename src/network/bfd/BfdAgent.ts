import { simulationNowMs } from '@/network/core/SystemClock';

import type { IEventBus } from '@/events/EventBus';
import { getDefaultScheduler, type IScheduler, type TimerHandle } from '@/events/Scheduler';
import {
  type BfdConfig, type BfdSessionRuntime, type BfdPacket, type BfdState, type BfdDiagnostic, type BfdTimers, applyTimers,
  bfdNextState, createDefaultBfdConfig, defaultSession, makeKey, notePacket, silentRhythm,
  announcedMinRxUs, announcedMinTxUs, detectionTimeMs, echoDetectionTimeMs, echoIntervalMs, echoIsActive, negotiatedTxIntervalMs,
  DEFAULT_BFD_SLOW_TIMERS_MS, UDP_PORT_BFD_CONTROL, UDP_PORT_BFD_ECHO, UDP_PORT_BFD_MULTIHOP,
  type BfdAuthenticationKey, type BfdEchoPacket,
} from './types';
import { sequenceAfter, signBfdPacket, verifyBfdPacket } from './BfdAuthentication';
import { BfdDropCounters, concernedBy, type BfdCounterScope, type BfdDropReason } from './BfdDropCounters';
import { BFD_ECHO_BYTES, bfdControlLength } from './BfdWire';
import {
  IPAddress, IPv6Address, IP_PROTO_UDP, createIPv6Packet,
  type EthernetFrame, type IPv4Packet, type IPv6Packet, type UDPPacket,
} from '../core/types';
import { Logger } from '../core/Logger';
import { buildUdpOverIpv4, type UdpSendRequest } from '../layers/transport/UdpEgress';
import { decrementForForwarding } from '../layers/internet/InternetLayer';
import { stampUdpChecksum } from '../layers/transport/UdpChecksum';
import { selectIpv6SourceAddress } from '../layers/internet/Ipv6Egress';

export interface BfdHost {
  readonly id: string;
  readonly name: string;
  getHostname(): string;
  getPort(name: string): import('../hardware/Port').Port | undefined;
  getPorts(): import('../hardware/Port').Port[];
  sourceAddress?(iface: string): IPAddress | IPv6Address;
  sendFrame(portName: string, frame: EthernetFrame): void;
  sendIpv4FrameArpAware(outPortName: string, ipPkt: IPv4Packet, nextHopIP: IPAddress): void;
  sendIpv6FrameNdpAware?(outPortName: string, packet: IPv6Packet, nextHop: IPv6Address): void;
  sendUdpDatagram?(request: UdpSendRequest): boolean;
  sendUdpDatagram6?(destination: IPv6Address, destinationPort: number, sourcePort: number, payload: unknown, payloadBytes?: number): boolean;
}

export interface BfdAgentOptions {
  readonly echoByDefault?: boolean;
}

export interface BfdMultihopProfile extends BfdTimers {
  readonly authentication?: BfdAuthenticationKey;
}

interface BfdArrival {
  readonly iface: string;
  readonly senderIp: string;
  readonly hopLimit: number | undefined;
  readonly multihop: boolean;
}

export const BFD_MULTIHOP_IFACE = '';
const UDP_HEADER_BYTES = 8;
const BFD_HOP_LIMIT = 255;
const BFD_TOS = 0xc0;
const EPHEMERAL_BASE = 49152;
const SILENCE_BEFORE_SEQUENCE_IS_FORGOTTEN = 2;

export class BfdAgent {
  private config: BfdConfig = createDefaultBfdConfig();
  private readonly interfaceTimers = new Map<string, BfdTimers>();
  private readonly interfaceEcho = new Map<string, boolean>();
  private readonly interfaceAuthentication = new Map<string, BfdAuthenticationKey>();
  private slowTimersMs = DEFAULT_BFD_SLOW_TIMERS_MS;
  readonly drops = new BfdDropCounters();
  private txTimer: TimerHandle | null = null;
  private expiryTimer: TimerHandle | null = null;
  private scheduler: IScheduler | null = null;
  private unsubscribers: Array<() => void> = [];
  private running = false;

  constructor(
    private readonly host: BfdHost,
    private readonly getBus: () => IEventBus,
    private readonly getScheduler: () => IScheduler = () => getDefaultScheduler(),
    private readonly options: BfdAgentOptions = {},
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.installSubscribers();
    if (this.config.enabled) this.startTimers();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    for (const u of this.unsubscribers) u();
    this.unsubscribers = [];
    this.stopTimers();
  }

  getConfig(): Readonly<BfdConfig> { return this.config; }

  getSession(iface: string, neighborIp: string): BfdSessionRuntime | undefined {
    return this.config.sessions.get(makeKey(iface, neighborIp));
  }

  listSessions(): BfdSessionRuntime[] {
    return Array.from(this.config.sessions.values())
      .sort((a, b) => a.iface === b.iface ? a.neighborIp.localeCompare(b.neighborIp) : a.iface.localeCompare(b.iface));
  }

  ensureSession(iface: string, neighborIp: string): BfdSessionRuntime {
    const k = makeKey(iface, neighborIp);
    let s = this.config.sessions.get(k);
    if (!s) {
      s = defaultSession(iface, neighborIp);
      const timers = this.interfaceTimers.get(iface);
      if (timers) applyTimers(s, timers);
      this.applyInterfaceSettings(s);
      this.config.sessions.set(k, s);
      this.kickOnce(s);
    }
    return s;
  }

  ensureMultihopSession(neighborIp: string, source: string, profile: BfdMultihopProfile): BfdSessionRuntime {
    const key = makeKey(BFD_MULTIHOP_IFACE, neighborIp);
    const session = this.config.sessions.get(key) ?? defaultSession(BFD_MULTIHOP_IFACE, neighborIp);
    applyTimers(session, profile);
    session.slowTimersUs = this.slowTimersMs * 1000;
    session.multihopSource = source;
    this.changeAuthentication(session, profile.authentication);
    this.config.sessions.set(key, session);
    this.announceChange(session);
    return session;
  }

  setSlowTimers(milliseconds: number): void {
    this.slowTimersMs = milliseconds;
    for (const session of this.config.sessions.values()) {
      session.slowTimersUs = milliseconds * 1000;
      this.announceChange(session);
    }
  }

  setInterfaceEcho(iface: string, enabled: boolean): void {
    this.interfaceEcho.set(iface, enabled);
    this.reapply(iface);
  }

  setInterfaceAuthentication(iface: string, key: BfdAuthenticationKey | undefined): void {
    if (key === undefined) this.interfaceAuthentication.delete(iface); else this.interfaceAuthentication.set(iface, key);
    this.reapply(iface);
  }

  forgetInterface(iface: string): void {
    this.interfaceTimers.delete(iface);
    this.interfaceEcho.delete(iface);
    this.interfaceAuthentication.delete(iface);
    for (const session of this.listSessions()) if (session.iface === iface) this.removeSession(iface, session.neighborIp);
  }

  clearCounters(scope: BfdCounterScope = {}): void {
    this.drops.clear(scope);
    for (const session of this.config.sessions.values()) {
      if (!concernedBy(scope, session)) continue;
      session.received = silentRhythm();
      session.sent = silentRhythm();
    }
  }

  echoIsRefused(iface: string): boolean { return this.interfaceEcho.get(iface) === false; }

  private echoWanted(iface: string): boolean {
    return this.interfaceTimers.has(iface) && (this.interfaceEcho.get(iface) ?? this.options.echoByDefault ?? false);
  }

  private applyInterfaceSettings(session: BfdSessionRuntime): void {
    session.slowTimersUs = this.slowTimersMs * 1000;
    session.echoEnabled = IPv6Address.tryParse(session.neighborIp) === null && this.echoWanted(session.iface);
    this.changeAuthentication(session, this.interfaceAuthentication.get(session.iface));
  }

  private changeAuthentication(session: BfdSessionRuntime, key: BfdAuthenticationKey | undefined): void {
    const held = session.authentication;
    if (held?.type === key?.type && held?.keyId === key?.keyId && held?.secret === key?.secret) return;
    session.authentication = key;
    session.receivedSequence = null;
  }

  private reapply(iface: string): void {
    for (const session of this.config.sessions.values()) {
      if (session.iface !== iface) continue;
      this.applyInterfaceSettings(session);
      this.announceChange(session);
    }
  }

  private announceChange(session: BfdSessionRuntime): void {
    if (session.state === 'up' && this.announcementOf(session) !== session.announced) session.polling = true;
    this.kickOnce(session);
  }

  private announcementOf(session: BfdSessionRuntime): string {
    return `${session.state}|${announcedMinTxUs(session)}|${announcedMinRxUs(session)}|${session.echoEnabled}|${session.detectMultiplier}`;
  }

  removeSession(iface: string, neighborIp: string): void {
    const k = makeKey(iface, neighborIp);
    const s = this.config.sessions.get(k);
    if (s) this.transition(s, 'admin-down', 'admin-down', 'admin');
    this.config.sessions.delete(k);
  }

  setTimers(iface: string, neighborIp: string, txMs: number, rxMs: number, multiplier: number): void {
    const s = this.ensureSession(iface, neighborIp);
    applyTimers(s, { txMs, rxMs, multiplier });
    this.announceChange(s);
  }

  getInterfaceTimers(iface: string): BfdTimers | undefined {
    return this.interfaceTimers.get(iface);
  }

  setInterfaceTimers(iface: string, txMs: number, rxMs: number, multiplier: number): void {
    const timers = { txMs, rxMs, multiplier };
    this.interfaceTimers.set(iface, timers);
    for (const s of this.config.sessions.values()) {
      if (s.iface !== iface) continue;
      applyTimers(s, timers);
      this.applyInterfaceSettings(s);
      this.announceChange(s);
    }
  }

  setAdmin(iface: string, neighborIp: string, up: boolean): void {
    const s = this.ensureSession(iface, neighborIp);
    s.adminUp = up;
    if (!up) this.transition(s, 'admin-down', 'admin-down', 'admin');
    else this.transition(s, 'down', 'none', 'admin');
    this.kickOnce(s);
  }

  handleUdp(inPort: string, srcIp: { toString(): string }, udp: UDPPacket, hopLimit?: number): void {
    if (!this.config.enabled) return;
    const multihop = udp.destinationPort === UDP_PORT_BFD_MULTIHOP;
    if (!multihop && udp.destinationPort !== UDP_PORT_BFD_CONTROL) return;
    const payload = udp.payload as BfdPacket | undefined;
    if (!payload || payload.type !== 'bfd') return;
    this.receive(payload, { iface: inPort, senderIp: srcIp.toString(), hopLimit, multihop });
  }

  handleEcho(inPort: string, packet: IPv4Packet): boolean {
    const udp = packet.payload as UDPPacket | undefined;
    if (packet.protocol !== IP_PROTO_UDP || udp?.type !== 'udp' || udp.destinationPort !== UDP_PORT_BFD_ECHO) return false;
    const payload = udp.payload as BfdEchoPacket | undefined;
    if (payload?.type !== 'bfd-echo') return false;
    const own = this.host.sourceAddress?.(inPort) ?? this.host.getPort(inPort)?.getIPAddress();
    if (own?.toString() === packet.destinationIP.toString()) {
      const session = this.bySessionDiscriminator(payload.discriminator);
      if (session?.iface === inPort) session.echoHeardMs = simulationNowMs();
      return true;
    }
    const neighbour = this.config.sessions.get(makeKey(inPort, packet.sourceIP.toString()));
    if (neighbour === undefined || !neighbour.echoEnabled) return true;
    const decision = decrementForForwarding(packet);
    if (decision.kind === 'forward') this.host.sendIpv4FrameArpAware(inPort, decision.packet, packet.destinationIP);
    return true;
  }

  private bySessionDiscriminator(discriminator: number): BfdSessionRuntime | undefined {
    for (const session of this.config.sessions.values()) if (session.localDiscriminator === discriminator) return session;
    return undefined;
  }

  private runsOn(iface: string): boolean {
    if (this.interfaceTimers.has(iface)) return true;
    for (const session of this.config.sessions.values()) if (session.iface === iface) return true;
    return false;
  }

  private sessionFor(payload: BfdPacket, { iface, senderIp, multihop }: BfdArrival): BfdSessionRuntime | BfdDropReason {
    if (payload.version !== 1 || payload.detectMultiplier === 0 || payload.multipoint || payload.myDiscriminator === 0) return 'invalid-header';
    const where = multihop ? BFD_MULTIHOP_IFACE : iface;
    if (payload.yourDiscriminator !== 0) {
      const named = this.bySessionDiscriminator(payload.yourDiscriminator);
      if (named !== undefined && named.iface === where && named.neighborIp === senderIp) return named;
      return this.runsOn(where) ? 'invalid-discriminator' : 'not-configured';
    }
    if (!this.runsOn(where)) return 'not-configured';
    if (payload.state !== 'down' && payload.state !== 'admin-down') return 'invalid-discriminator';
    return this.config.sessions.get(makeKey(where, senderIp)) ?? 'no-adjacency';
  }

  private refusal(payload: BfdPacket, arrival: BfdArrival, session: BfdSessionRuntime): BfdDropReason | null {
    if (!arrival.multihop && session.authentication === undefined && arrival.hopLimit !== undefined && arrival.hopLimit !== BFD_HOP_LIMIT) return 'invalid-ttl';
    if (!session.adminUp) return 'admin-down';
    const verdict = verifyBfdPacket(payload, session.authentication, session.receivedSequence);
    return verdict === 'accepted' ? null : verdict;
  }

  private drop(reason: BfdDropReason, { iface, senderIp, multihop }: BfdArrival, session?: BfdSessionRuntime): void {
    const family = IPv6Address.tryParse(senderIp) === null ? 'ipv4' : 'ipv6';
    this.drops.note(reason, { family: multihop ? `${family}-multihop` : family, iface, neighborIp: senderIp, localDiscriminator: session?.localDiscriminator });
  }

  private receive(payload: BfdPacket, arrival: BfdArrival): void {
    const s = this.sessionFor(payload, arrival);
    if (typeof s === 'string') { this.drop(s, arrival); return; }
    const refused = this.refusal(payload, arrival, s);
    if (refused !== null) { this.drop(refused, arrival, s); return; }

    this.getBus().publish({
      topic: 'bfd.packet.received',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        iface: s.iface, neighborIp: s.neighborIp,
        remoteState: payload.state,
        myDiscriminator: payload.myDiscriminator,
        yourDiscriminator: payload.yourDiscriminator,
      },
    });

    const before = this.announcementOf(s);
    s.remoteDiscriminator = payload.myDiscriminator;
    s.remoteState = payload.state;
    s.remoteDiag = payload.diagnostic;
    s.remoteMinTxUs = payload.desiredMinTxIntervalUs;
    s.remoteMinRxUs = payload.requiredMinRxIntervalUs;
    s.remoteMinEchoRxUs = payload.requiredMinEchoRxIntervalUs;
    s.remoteDetectMultiplier = payload.detectMultiplier;
    s.receivedSequence = payload.authentication?.sequence ?? null;
    s.lastHeardMs = simulationNowMs();
    s.lastPacket = payload;
    notePacket(s.received, s.lastHeardMs);
    if (payload.final) s.polling = false;

    const next = bfdNextState(s.state, payload.state, s.adminUp);
    const changed = next !== s.state;
    if (changed) this.transition(s, next, next === 'down' && s.state !== 'admin-down' ? 'neighbor-signaled-session-down' : 'none', 'peer');
    if (payload.poll && this.shouldEmit(s)) this.transmit(s, true);
    if (changed) this.kickOnce(s);
    else if (this.announcementOf(s) !== before) this.announceChange(s);
  }

  private transition(s: BfdSessionRuntime, newState: BfdState, diag: BfdDiagnostic,
                     reason: 'config' | 'peer' | 'timeout' | 'admin' | 'link'): void {
    if (s.state === newState) return;
    const oldState = s.state;
    s.state = newState;
    if (newState !== 'up') s.polling = false;
    s.localDiag = diag;
    s.lastTransitionMs = simulationNowMs();
    this.getBus().publish({
      topic: 'bfd.session.changed',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        iface: s.iface, neighborIp: s.neighborIp,
        oldState, newState, diagnostic: diag, reason,
      },
    });
    Logger.info(this.host.id, 'bfd:state',
      `${this.host.name}: ${s.iface}→${s.neighborIp} ${oldState} → ${newState}`);
  }

  private kickOnce(s: BfdSessionRuntime): void {
    if (!this.shouldEmit(s)) return;
    this.transmit(s);
  }

  private shouldEmit(s: BfdSessionRuntime): boolean {
    if (!this.config.enabled) return false;
    if (!s.adminUp) return false;
    if (s.multihopSource !== null) return (IPv6Address.tryParse(s.neighborIp) === null ? this.host.sendUdpDatagram : this.host.sendUdpDatagram6) !== undefined;
    const port = this.host.getPort(s.iface);
    if (!port || !port.getIsUp() || !port.isConnected()) return false;
    return this.sourceFor(s) !== null;
  }

  private sourceFor(s: BfdSessionRuntime): IPAddress | IPv6Address | null {
    if (this.host.sourceAddress !== undefined) return this.host.sourceAddress(s.iface);
    const port = this.host.getPort(s.iface);
    const neighbour = IPv6Address.tryParse(s.neighborIp);
    if (neighbour === null) return port?.getIPAddress() ?? null;
    return port !== undefined && this.host.sendIpv6FrameNdpAware ? selectIpv6SourceAddress(port, neighbour)?.withScopeId(null) ?? null : null;
  }

  private emit(s: BfdSessionRuntime, source: IPAddress | IPv6Address, payload: BfdPacket): void {
    const sourcePort = this.sourcePortOf(s);
    if (source instanceof IPv6Address) {
      const destination = new IPv6Address(s.neighborIp);
      const length = UDP_HEADER_BYTES + bfdControlLength(payload);
      const datagram: UDPPacket = {
        type: 'udp', sourcePort, destinationPort: UDP_PORT_BFD_CONTROL, length, checksum: 0, payload,
      };
      this.host.sendIpv6FrameNdpAware?.(s.iface, createIPv6Packet(source, destination, IP_PROTO_UDP, BFD_HOP_LIMIT,
        stampUdpChecksum(datagram, source.toString(), destination.toString()), length, { trafficClass: BFD_TOS }), destination);
      return;
    }
    const destination = new IPAddress(s.neighborIp);
    this.host.sendIpv4FrameArpAware(s.iface, buildUdpOverIpv4(source, {
      destination,
      destinationPort: UDP_PORT_BFD_CONTROL,
      sourcePort,
      payload, payloadBytes: bfdControlLength(payload), source,
      ttl: BFD_HOP_LIMIT, tos: BFD_TOS,
    }), destination);
  }

  private sourcePortOf(s: BfdSessionRuntime): number {
    return EPHEMERAL_BASE + (s.localDiscriminator & 0x3fff);
  }

  private controlPacket(s: BfdSessionRuntime, final: boolean): BfdPacket {
    const packet: BfdPacket = {
      type: 'bfd', version: 1,
      diagnostic: s.localDiag, state: s.state,
      poll: s.polling && !final, final,
      controlPlaneIndependent: false, authPresent: false,
      demand: false, multipoint: false,
      detectMultiplier: s.detectMultiplier,
      myDiscriminator: s.localDiscriminator,
      yourDiscriminator: s.remoteDiscriminator,
      desiredMinTxIntervalUs: announcedMinTxUs(s),
      requiredMinRxIntervalUs: announcedMinRxUs(s),
      requiredMinEchoRxIntervalUs: s.echoEnabled ? s.requiredMinRxUs : 0,
    };
    const announcement = this.announcementOf(s);
    if (s.authentication !== undefined) s.sentSequence = sequenceAfter(s.sentSequence, s.authentication, announcement !== s.announced);
    s.announced = announcement;
    return s.authentication === undefined ? packet : signBfdPacket(packet, s.authentication, s.sentSequence);
  }

  private transmitEcho(s: BfdSessionRuntime): void {
    const source = this.sourceFor(s);
    if (!(source instanceof IPAddress)) return;
    const now = simulationNowMs();
    if (s.echoHeardMs === 0) s.echoHeardMs = now;
    s.echoSentMs = now;
    s.echoSequence++;
    const payload: BfdEchoPacket = { type: 'bfd-echo', discriminator: s.localDiscriminator, sequence: s.echoSequence };
    this.host.sendIpv4FrameArpAware(s.iface, buildUdpOverIpv4(source, {
      destination: source, destinationPort: UDP_PORT_BFD_ECHO, sourcePort: this.sourcePortOf(s),
      payload, payloadBytes: BFD_ECHO_BYTES, source, ttl: BFD_HOP_LIMIT, tos: BFD_TOS,
    }), new IPAddress(s.neighborIp));
  }

  private transmit(s: BfdSessionRuntime, final = false): void {
    if (s.multihopSource === null) {
      const source = this.sourceFor(s);
      if (!source) return;
      this.countAsSent(s);
      this.emit(s, source, this.controlPacket(s, final));
    } else {
      const payload = this.controlPacket(s, final);
      this.countAsSent(s);
      this.sendAcrossHops(s, s.multihopSource, payload);
    }
    this.getBus().publish({
      topic: 'bfd.packet.sent',
      payload: {
        deviceId: this.host.id, hostname: this.host.getHostname(),
        iface: s.iface, neighborIp: s.neighborIp,
        state: s.state,
        myDiscriminator: s.localDiscriminator,
        yourDiscriminator: s.remoteDiscriminator,
      },
    });
  }

  private sendAcrossHops(s: BfdSessionRuntime, source: string, payload: BfdPacket): void {
    const sourcePort = this.sourcePortOf(s);
    const payloadBytes = bfdControlLength(payload);
    const neighbour = IPv6Address.tryParse(s.neighborIp);
    if (neighbour !== null) this.host.sendUdpDatagram6?.(neighbour, UDP_PORT_BFD_MULTIHOP, sourcePort, payload, payloadBytes);
    else {
      this.host.sendUdpDatagram?.({
        destination: new IPAddress(s.neighborIp), source: new IPAddress(source), destinationPort: UDP_PORT_BFD_MULTIHOP, sourcePort, payload, payloadBytes, ttl: BFD_HOP_LIMIT, tos: BFD_TOS,
      });
    }
  }

  private countAsSent(s: BfdSessionRuntime): void {
    s.lastTxMs = simulationNowMs();
    notePacket(s.sent, s.lastTxMs);
  }

  private startTimers(): void {
    const s = this.getScheduler();
    this.scheduler = s;
    if (this.txTimer === null) {
      this.txTimer = s.setInterval(() => {
        const now = simulationNowMs();
        for (const sess of this.config.sessions.values()) {
          if (!this.shouldEmit(sess)) continue;
          const interval = negotiatedTxIntervalMs(sess);
          if (now - sess.lastTxMs >= interval) this.transmit(sess);
          if (!echoIsActive(sess)) sess.echoHeardMs = 0;
          else if (now - sess.echoSentMs >= echoIntervalMs(sess)) this.transmitEcho(sess);
        }
      }, 100);
    }
    if (this.expiryTimer === null) {
      this.expiryTimer = s.setInterval(() => this.expireDue(), 100);
    }
  }

  private stopTimers(): void {
    const s = this.scheduler ?? this.getScheduler();
    if (this.txTimer !== null) { s.clear(this.txTimer); this.txTimer = null; }
    if (this.expiryTimer !== null) { s.clear(this.expiryTimer); this.expiryTimer = null; }
  }

  private expireDue(): void {
    const now = simulationNowMs();
    for (const s of this.config.sessions.values()) {
      if (s.receivedSequence !== null && now - s.lastHeardMs > SILENCE_BEFORE_SEQUENCE_IS_FORGOTTEN * detectionTimeMs(s)) s.receivedSequence = null;
      if (s.state !== 'up' && s.state !== 'init') continue;
      if (s.lastHeardMs === 0) continue;
      const detect = detectionTimeMs(s);
      if (now - s.lastHeardMs > detect) {
        this.transition(s, 'down', 'control-detection-time-expired', 'timeout');
        s.remoteDiscriminator = 0;
      } else if (echoIsActive(s) && s.echoHeardMs !== 0 && now - s.echoHeardMs > echoDetectionTimeMs(s)) {
        this.transition(s, 'down', 'echo-function-failed', 'timeout');
        s.echoHeardMs = 0;
        this.kickOnce(s);
      }
    }
  }

  private installSubscribers(): void {
    const bus = this.getBus();
    this.unsubscribers.push(bus.subscribeWhere(
      'port.link.up',
      (p) => p.deviceId === this.host.id,
      (e) => this.onLinkUp(e.payload.portName),
    ));
    this.unsubscribers.push(bus.subscribeWhere(
      'port.link.down',
      (p) => p.deviceId === this.host.id,
      (e) => this.onLinkDown(e.payload.portName),
    ));
  }

  private onLinkUp(portName: string): void {
    for (const s of this.config.sessions.values()) {
      if (s.iface !== portName) continue;
      this.kickOnce(s);
    }
  }

  private onLinkDown(portName: string): void {
    for (const s of this.config.sessions.values()) {
      if (s.iface !== portName) continue;
      this.transition(s, 'down', 'path-down', 'link');
      s.remoteDiscriminator = 0;
    }
  }
}
