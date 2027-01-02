import type { AsaKeyPair } from '../pki/AsaPki';
import type { LearnedMac } from '../bridge/AsaBridging';
import type { WebSessionReplica } from '../webvpn/WebSessionReplica';
import {
  createIPv4Packet, createIPv6Packet, ETHERTYPE_IPV4, ETHERTYPE_IPV6, IPAddress, IPv6Address, MACAddress, type EthernetFrame, type IPv4Packet, type IPv6Packet,
} from '../../../../../core/types';
import { exportKernelRoutes, HaRouteSync, importKernelRoutes } from '../../../ha/HaRouteSync';
import { exportSessions, importSessions, withdrawSessions } from '../../../ha/HaSessionSync';
import type { HaSyncedSession } from '../../../ha/HaTypes';
import type { AsaFirewall } from '../AsaFirewall';
import { AsaFailoverSettings, type FailoverAddress } from './AsaFailoverSettings';
import { FailoverBfd, type WatchedLink } from './FailoverBfd';
import { FailoverInterfaces } from './FailoverInterfaces';
import {
  failoverMessageIn, IP_PROTO_SCPS, proofOf,
  type FailoverBody, type FailoverMessage, type FailoverState, type FailureCause, type InterfaceBody, type ReplicatedNeighbour, type UnitReport,
} from './FailoverMessages';
import { replicaSignature } from '../../../../../ipsec/TunnelReplica';
import type { IpsecTunnelReplica } from '../../../../../ipsec/IPSecEngine';
import { ReplicatedTable, ReplicationPace } from './ReplicatedTable';

const HTTP_PORT = 80;
const REFRESH_SHARE_MS = 500;
const RECENT_POLLS = 2;
const BY_COMMAND = 'Set by the CI config cmd';
const MOST_TRANSITIONS = 60;
const MESSAGE_BYTES = 64;
const NO_ADDRESS = '0.0.0.0';
const ROUTE_TIMERS = Object.freeze({ ttlSec: 10, waitSec: 0, holdSec: 0 });
const TAKING_OVER: readonly FailoverState[] = ['Just Active', 'Active Drain', 'Active Applying Config', 'Active Config Applied', 'Active'];
const SYNCHRONISING: readonly FailoverState[] = ['Sync File System', 'Bulk Sync', 'Standby Ready'];

export interface FailoverTransition { readonly at: number; readonly from: FailoverState; readonly to: FailoverState; readonly reason: string }

export interface StatefulCount { sent: number; received: number }

export type StatefulObject =
  | 'sys cmd' | 'TCP conn' | 'UDP conn' | 'Xlate_Timeout' | 'Route Session' | 'ARP tbl' | 'IPv6 ND tbl' | 'VPN IKEv1 SA' | 'VPN IKEv1 P2' | 'VPN IKEv2 SA' | 'VPN IKEv2 P2';

type StateBody = Extract<FailoverBody, { kind: 'connections' | 'translations' | 'routes' | 'neighbours' | 'tunnels' | 'web-sessions' | 'bridged-macs' }>;

const STATE_KINDS: readonly FailoverBody['kind'][] = ['connections', 'translations', 'routes', 'neighbours', 'tunnels', 'web-sessions', 'bridged-macs'];
const ACTIVITY_STEP_MS = 60_000;
const MATE_WAIT_MS = 3000;

const isState = (body: FailoverBody): body is StateBody => STATE_KINDS.includes(body.kind);

const neighbourTable = (): ReplicatedTable<ReplicatedNeighbour & { readonly learnedAt: number }> => (
  new ReplicatedTable(({ port, address }) => `${port}|${address}`, ({ mac, learnedAt }) => `${mac}|${learnedAt}`));

export interface FailureRecord { readonly cause: FailureCause; readonly at?: number }

const NO_FAILURE: FailureRecord = Object.freeze({ cause: 'None' });

export class AsaFailover {
  readonly settings = new AsaFailoverSettings();
  readonly interfaces: FailoverInterfaces;
  private readonly addresses = new Map<string, FailoverAddress>();
  private readonly ownMacs = new Map<string, MACAddress>();
  private peerMacs = new Map<string, MACAddress>();
  private readonly peerLinkMacs = new Map<string, MACAddress>();
  private current: FailoverState = 'Disabled';
  private carrying = true;
  private announcedRole = true;
  private carryingSince: number;
  private carriedMs = 0;
  private negotiatingSince = 0;
  private peerReport?: UnitReport;
  private peerHeardAt?: number;
  private readonly transitions: FailoverTransition[] = [];
  private readonly failureRecords: { own: FailureRecord; peer: FailureRecord } = { own: NO_FAILURE, peer: NO_FAILURE };
  private lastSwitch?: number;
  private timers: (() => void)[] = [];
  private receivingConfiguration = false;
  private holds = 0;
  private synchronised = false;
  private skipped = false;
  private exchanges = 0;
  private readonly answers = new Map<number, { readonly output: string; readonly mode: string }>();
  private readonly announced = new Map<string, { readonly at: number; readonly numbering: string }>();
  private readonly announcedSlots = new Set<string>();
  readonly counts: Readonly<Record<StatefulObject, StatefulCount>> = {
    'sys cmd': { sent: 0, received: 0 }, 'TCP conn': { sent: 0, received: 0 }, 'UDP conn': { sent: 0, received: 0 },
    Xlate_Timeout: { sent: 0, received: 0 }, 'Route Session': { sent: 0, received: 0 }, 'ARP tbl': { sent: 0, received: 0 }, 'IPv6 ND tbl': { sent: 0, received: 0 },
    'VPN IKEv1 SA': { sent: 0, received: 0 }, 'VPN IKEv1 P2': { sent: 0, received: 0 }, 'VPN IKEv2 SA': { sent: 0, received: 0 }, 'VPN IKEv2 P2': { sent: 0, received: 0 },
  };
  readonly control = { sent: 0, received: 0 };
  private readonly routes: HaRouteSync;
  private readonly neighbours = { 4: neighbourTable(), 6: neighbourTable() };
  private readonly keys = new ReplicatedTable<AsaKeyPair>(({ label, privateKey }) => `${privateKey.algorithm}|${label}`, ({ privateKey }) => privateKey.material);
  private readonly webSessions = new ReplicatedTable<WebSessionReplica>(({ cookie }) => cookie, ({ ageMs, idleMs }) => String(Math.floor((ageMs - idleMs) / ACTIVITY_STEP_MS)));
  private readonly bridged = new ReplicatedTable<LearnedMac>(({ port, mac }) => `${port}|${mac}`, ({ seenAt }) => String(Math.floor(seenAt / ACTIVITY_STEP_MS)));
  private passage?: () => void;
  private mateSilent = false;
  private readonly tunnels = new ReplicatedTable<IpsecTunnelReplica>((replica) => `${tunnelFacts(replica).version}|${replica.peer}`, replicaSignature);
  private readonly pace = new ReplicationPace();
  private readonly bfd: FailoverBfd;
  private mateAnswered = false;

  constructor(private readonly fw: AsaFirewall) {
    this.interfaces = new FailoverInterfaces(fw, this.settings);
    this.carryingSince = fw.now();
    this.bfd = new FailoverBfd(fw, (port) => this.peerLinkMacs.get(port) ?? MACAddress.broadcast(), () => { this.mateIsSilent(); });
    const tables = () => fw.vdomNames().map((vdom) => ({ vdom, table: fw.getVdom(vdom).routes }));
    this.routes = new HaRouteSync({
      now: () => fw.now(),
      exportRoutes: () => exportKernelRoutes(tables(), fw.getIpv6().dataPlane()),
      importRoutes: (routes) => { importKernelRoutes(tables(), fw.getIpv6().dataPlane(), routes); },
      send: (routes) => { this.sendState({ kind: 'routes', routes }, 'Route Session', 1); },
    });
  }

  get state(): FailoverState { return this.current; }

  get peer(): UnitReport | undefined { return this.peerReport; }

  get lastFailoverAt(): number | undefined { return this.lastSwitch; }

  get isSynchronised(): boolean { return this.synchronised; }

  isActive(): boolean { return this.carrying; }

  get skippedSynchronisation(): boolean { return this.skipped; }

  history(): readonly FailoverTransition[] { return this.transitions; }

  failures(): Readonly<{ own: FailureRecord; peer: FailureRecord }> { return this.failureRecords; }

  isLocked(): boolean { return this.settings.enabled && this.settings.standbyLocked && !this.carrying && !this.receivingConfiguration; }

  isReceiving(): boolean { return this.receivingConfiguration; }

  peerAnswers(): boolean {
    return this.peerReport !== undefined && this.peerHeardAt !== undefined && this.fw.now() - this.peerHeardAt < this.settings.unitTimers.holdMs;
  }

  linkIsUp(port: string): boolean { return this.fw.getPort(port)?.isConnected() === true && this.fw.getPort(port)?.isOperationallyUp() === true; }

  activeSeconds(): number { return Math.floor((this.carriedMs + (this.carrying ? this.fw.now() - this.carryingSince : 0)) / 1000); }

  addressOf(port: string): FailoverAddress | undefined { return this.addresses.get(port); }

  setAddress(port: string, address: FailoverAddress | undefined): void {
    if (address === undefined) this.addresses.delete(port);
    else this.addresses.set(port, address);
    this.settle(port);
  }

  private effective(port: string): { ip: string; mask: string } {
    const { active, mask, standby } = this.addresses.get(port) ?? {};
    const ip = this.carrying ? active : standby;
    return ip === undefined || mask === undefined ? { ip: NO_ADDRESS, mask: NO_ADDRESS } : { ip, mask };
  }

  private settle(port: string): void {
    const wanted = this.effective(port);
    const now = this.fw.getInterfaceTable().get(port);
    if ((now?.ip ?? NO_ADDRESS) === wanted.ip && (now?.mask ?? NO_ADDRESS) === wanted.mask) return;
    this.fw.configureInterface(port, wanted);
  }

  enable(on: boolean): boolean {
    if (on === this.settings.enabled) return true;
    this.settings.enabled = on;
    if (this.holds > 0) return true;
    this.stopTimers();
    this.refreshHealthCheck();
    if (!on) {
      this.peerReport = undefined;
      this.synchronised = false;
      this.move('Disabled', BY_COMMAND);
      return true;
    }
    this.begin();
    return true;
  }

  hold(): void { this.holds++; }

  release(): void {
    this.holds--;
    if (this.holds > 0) return;
    if (this.settings.enabled && this.current === 'Disabled') this.boot();
    if (!this.settings.enabled && this.current !== 'Disabled') { this.settings.enabled = true; this.enable(false); }
  }

  restartTimers(): void {
    if (!this.settings.enabled || this.current === 'Disabled') return;
    this.stopTimers();
    const { unitTimers, interfaceTimers, linkStateMs } = this.settings;
    const every = (milliseconds: number, run: () => void): (() => void) => (
      this.fw.every(milliseconds, () => { if (this.fw.getIsPoweredOn()) run(); }));
    this.timers = [
      every(unitTimers.pollMs, () => { this.tick(); }),
      every(interfaceTimers.pollMs, () => { this.greetInterfaces(); }),
      every(linkStateMs, () => { this.judgeInterfaces(); }),
    ];
  }

  private stopTimers(): void {
    for (const stop of this.timers) stop();
    this.timers = [];
  }

  refreshHealthCheck(): void {
    const { enabled, healthTemplate, lan } = this.settings;
    const watches = enabled && this.holds === 0 && healthTemplate !== undefined;
    this.bfd.follow(watches && lan !== undefined ? this.linkEnds(lan.name, lan.port) : undefined, watches ? this.fw.bfdSettings().singleHopSession(healthTemplate) : undefined);
  }

  private begin(): void {
    this.refreshHealthCheck();
    this.negotiatingSince = this.fw.now();
    this.peerReport = undefined;
    this.peerHeardAt = undefined;
    this.synchronised = false;
    this.interfaces.forget();
    this.move('Not Detected', 'No Error');
    this.move('Negotiation', 'No Error');
    this.restartTimers();
    this.greet();
    this.greetInterfaces();
  }

  boot(): void {
    if (!this.settings.enabled) return;
    this.carriedMs = 0;
    this.carry(false);
    this.identify();
    this.begin();
  }

  powerLost(): void {
    this.stopTimers();
    this.bfd.stop();
    this.peerReport = undefined;
    this.peerHeardAt = undefined;
    this.synchronised = false;
    this.transitions.length = 0;
    this.failureRecords.own = NO_FAILURE;
    this.failureRecords.peer = NO_FAILURE;
    this.current = 'Disabled';
    this.carrying = true;
    this.announcedRole = true;
    this.addresses.clear();
  }

  forgetAddress(port: string): void { this.addresses.delete(port); }

  private move(to: FailoverState, reason: string): void {
    if (to === this.current) return;
    this.transitions.push({ at: this.fw.now(), from: this.current, to, reason });
    if (this.transitions.length > MOST_TRANSITIONS) this.transitions.shift();
    this.current = to;
  }

  carriesTraffic(): boolean { return this.carrying && this.passage === undefined; }

  private openPassage(): void {
    this.passage?.();
    this.passage = undefined;
  }

  private awaitMate(): void {
    if (this.settings.waitDisabled || !this.fw.waitsForMate() || (!this.mateSilent && this.peerReport?.active === false)) return;
    this.passage = this.fw.after(MATE_WAIT_MS, () => { this.openPassage(); });
  }

  private carry(on: boolean): void {
    this.openPassage();
    if (on === this.carrying) return;
    if (on) this.carryingSince = this.fw.now();
    else this.carriedMs += this.fw.now() - this.carryingSince;
    this.carrying = on;
  }

  private becomeActive(reason: string): void {
    const switched = !this.carrying;
    const negotiating = this.current === 'Negotiation';
    if (this.current === 'Active') return;
    for (const state of TAKING_OVER) this.move(state, reason);
    this.lastSwitch = this.fw.now();
    this.carry(true);
    if (switched) this.routes.promoted();
    if (switched && !negotiating) this.awaitMate();
    this.forgetAnnounced();
    this.identify();
    this.fw.logFailover('104001', `Switching to ACTIVE - ${reason}.`);
    this.fw.snmpSettings().failoverChanged('active');
    this.greet();
    if (!switched) return;
    this.fw.announceAddresses();
    this.fw.getIpv6().dataPlane().announceNeighborAddresses();
    this.fw.announceBridgedMacs();
  }

  private becomeStandby(reason: string, ready: boolean): void {
    const wasCarrying = this.carrying;
    if (wasCarrying && ready && this.peerReport?.state === 'Standby Ready') this.replicateState();
    this.lastSwitch = this.fw.now();
    this.carry(false);
    this.routes.demoted();
    if (ready) this.move('Standby Ready', reason);
    else this.move('Cold Standby', reason);
    this.identify();
    if (wasCarrying) this.fw.logFailover('104002', `Switching to STANDBY - ${reason}.`);
    this.fw.snmpSettings().failoverChanged('standby');
    if (!ready) this.synchronise();
    this.greet();
  }

  private synchronise(): void {
    this.move('Sync Config', 'Detected an Active mate');
    this.send({ kind: 'configuration-request' });
  }

  private fail(reason: string): void {
    this.failureRecords.own = { cause: 'Interface Failure', at: this.fw.now() };
    const wasCarrying = this.carrying;
    this.carry(false);
    this.move('Failed', reason);
    this.fw.logFailover('104003', 'Switching to FAILED.');
    this.fw.snmpSettings().failoverChanged('unknown');
    if (wasCarrying) {
      this.lastSwitch = this.fw.now();
      this.routes.demoted();
      this.identify();
    }
    this.greet();
  }

  private identify(): void {
    const switches = this.announcedRole !== this.carrying;
    const moved: string[] = [];
    for (const port of this.fw.getPorts()) {
      const name = port.getName();
      if (this.settings.reserves(name)) continue;
      const own = this.ownMac(name);
      const wanted = this.macFor(name, this.carrying) ?? own;
      if (port.getMAC().equals(wanted)) continue;
      port.setMAC(wanted);
      moved.push(name);
    }
    for (const name of [...this.addresses.keys()]) this.settle(name);
    for (const name of this.fw.ipv6Settings().interfaces.keys()) if (switches || moved.includes(name)) this.fw.ipv6Settings().apply(name);
    if (!switches) return;
    this.announcedRole = this.carrying;
    this.fw.roleChanged(this.carrying);
  }

  private macFor(port: string, active: boolean): MACAddress | undefined {
    const virtual = this.settings.virtualMacs.get(port);
    if (virtual !== undefined) return active ? virtual.active : virtual.standby;
    return active === this.settings.isPrimary() ? this.ownMac(port) : this.peerMacs.get(port);
  }

  ownsMac(port: string, mac: MACAddress): boolean { return this.settings.enabled && [true, false].some((active) => this.macFor(port, active)?.equals(mac) === true); }

  refreshIdentity(): void { if (this.settings.enabled) this.identify(); }

  private ownMac(port: string): MACAddress {
    const known = this.ownMacs.get(port) ?? this.fw.getPort(port)!.getMAC();
    this.ownMacs.set(port, known);
    return known;
  }

  private tick(): void {
    this.greet();
    const now = this.fw.now();
    if (this.current === 'Negotiation') {
      if (now - this.negotiatingSince >= this.settings.unitTimers.holdMs) this.becomeActive('No Active unit found');
      return;
    }
    if (this.peerReport !== undefined && this.peerHeardAt !== undefined && now - this.peerHeardAt >= this.settings.unitTimers.holdMs) this.mateIsSilent();
    if (this.carrying && this.peerReport?.state === 'Standby Ready') this.replicateState();
  }

  private mateIsSilent(): void {
    if (this.peerReport === undefined || (!this.carrying && this.mateResponds())) return;
    this.mateSilent = true;
    this.peerReport = { ...this.peerReport, state: 'Failed', active: false };
    this.failureRecords.peer = this.failureRecords.peer.cause === 'Comm Failure' ? this.failureRecords.peer : { cause: 'Comm Failure', at: this.fw.now() };
    this.synchronised = false;
    if (!this.carrying && this.current !== 'Failed') this.becomeActive('HELLO not heard from mate');
  }

  private mateResponds(): boolean {
    this.mateAnswered = false;
    this.send({ kind: 'interface-test' });
    if (!this.mateAnswered) this.greetInterfaces('interface-test');
    return this.mateAnswered;
  }

  private judgeInterfaces(): void {
    const mate = this.freshReport();
    this.interfaces.examine(mate?.interfaces ?? []);
    const failures = this.interfaces.failures();
    const overThreshold = failures > 0 && failures >= this.settings.threshold(this.interfaces.monitoredCount());
    const worse = overThreshold && mate !== undefined && failures > mate.failures;
    if (worse && ((this.current === 'Active' && mate.state === 'Standby Ready') || this.current === 'Standby Ready')) this.fail('Interface check');
    else if (this.current === 'Failed' && !overThreshold) this.recover('Interface check');
  }

  private freshReport(): UnitReport | undefined {
    const heardAt = this.peerHeardAt;
    return heardAt !== undefined && this.fw.now() - heardAt <= RECENT_POLLS * this.settings.unitTimers.pollMs ? this.peerReport : undefined;
  }

  private recover(reason: string): void {
    this.move('Standby Ready', reason);
    this.fw.logFailover('104004', 'Switching to OK.');
    this.greet();
  }

  requestRole(want: 'active' | 'standby'): boolean {
    if (!this.settings.enabled) return false;
    if (want === 'active') {
      if (this.carrying) return true;
      if (this.current !== 'Standby Ready' && this.current !== 'Failed') return false;
      this.send({ kind: 'switch', want: 'standby' });
      this.becomeActive(BY_COMMAND);
      return true;
    }
    if (!this.carrying) return true;
    if (this.peerReport?.state !== 'Standby Ready') return false;
    this.becomeStandby(BY_COMMAND, true);
    this.send({ kind: 'switch', want: 'active' });
    return true;
  }

  clearFailure(): void {
    if (!this.settings.enabled) return;
    if (this.current === 'Failed') this.recover(BY_COMMAND);
    this.send({ kind: 'reset' });
  }

  reloadStandby(): boolean {
    if (!this.settings.enabled || !this.carrying || !this.peerAnswers()) return false;
    this.send({ kind: 'reload' });
    return true;
  }

  executeOnMate(line: string): string | undefined { return this.askMate(line)?.output; }

  modeOnMate(): string | undefined { return this.askMate('')?.mode; }

  private askMate(line: string): { readonly output: string; readonly mode: string } | undefined {
    if (!this.peerAnswers()) return undefined;
    const exchange = ++this.exchanges;
    this.send({ kind: 'execute', exchange, line });
    const answer = this.answers.get(exchange);
    this.answers.delete(exchange);
    return answer;
  }

  report(): UnitReport {
    return {
      unit: this.settings.unit, state: this.current, active: this.carrying, activeSeconds: this.activeSeconds(), serial: this.fw.serialNumber(),
      version: this.fw.getProfile().defaultVersion, macs: this.fw.getPorts().map((port) => [port.getName(), this.ownMac(port.getName()).toString()] as const),
      interfaces: this.interfaces.report(), failures: this.interfaces.failures(),
    };
  }

  private greet(): void { this.send({ kind: 'hello', report: this.report() }); }

  private greetInterfaces(kind: InterfaceBody = 'interface-hello'): void {
    if (this.peerReport === undefined && this.current !== 'Active') return;
    for (const { port } of this.interfaces.named()) this.speakOn(port, kind);
  }

  private speakOn(port: string, kind: InterfaceBody): void {
    const { active, standby } = this.addresses.get(port) ?? this.fw.ipv6Settings().linkLocalPair(port, (role) => this.macFor(port, role)) ?? {};
    if (active === undefined || standby === undefined) return;
    const [from, to] = this.carrying ? [active, standby] : [standby, active];
    this.emit(port, from, to, { kind }, this.macFor(port, !this.carrying));
  }

  private send(body: FailoverBody): boolean {
    const { lan } = this.settings;
    if (lan === undefined) return false;
    const sent = this.sendOver(lan.name, lan.port, body);
    if (sent) this.control.sent++;
    return sent;
  }

  private sendState(body: FailoverBody, object: StatefulObject, count: number): void {
    const { link } = this.settings;
    if (link !== undefined && count > 0 && this.sendOver(link.name, link.port, body)) this.counts[object].sent += count;
  }

  private sendOver(name: string, port: string, body: FailoverBody): boolean {
    const ends = this.linkEnds(name, port);
    return ends !== undefined && this.emit(port, ends.own, ends.mate, body, this.peerLinkMacs.get(port));
  }

  private linkEnds(name: string, port: string): WatchedLink | undefined {
    const addresses = this.settings.linkAddresses.get(name) ?? this.settings.linkAddresses.get(this.settings.lan?.name ?? '');
    if (addresses === undefined) return undefined;
    return this.settings.isPrimary() ? { port, own: addresses.active, mate: addresses.standby } : { port, own: addresses.standby, mate: addresses.active };
  }

  private emit(port: string, from: string, to: string, body: FailoverBody, mate: MACAddress | undefined): boolean {
    if (!this.linkIsUp(port)) return false;
    const message: FailoverMessage = { type: 'asa-failover', unit: this.settings.unit, proof: proofOf(this.settings.secret()), body };
    const source = IPv6Address.tryParse(from);
    return this.fw.sendFrame(port, {
      srcMAC: this.fw.getPort(port)!.getMAC(), dstMAC: mate ?? MACAddress.broadcast(), etherType: source === null ? ETHERTYPE_IPV4 : ETHERTYPE_IPV6,
      payload: source === null ? createIPv4Packet(new IPAddress(from), new IPAddress(to), IP_PROTO_SCPS, 255, message, MESSAGE_BYTES)
        : createIPv6Packet(source, new IPv6Address(to), IP_PROTO_SCPS, 255, message, MESSAGE_BYTES),
    });
  }

  private addressedHere(port: string, packet: IPv4Packet | IPv6Packet): boolean {
    return packet.type === 'ipv6' ? this.fw.getPort(port)?.hasIPv6Address(packet.destinationIP) === true
      : packet.destinationIP.toString() === this.fw.getInterfaceTable().get(port)?.ip;
  }

  takes(port: string, frame: EthernetFrame): boolean {
    const packet = frame.etherType === ETHERTYPE_IPV4 || frame.etherType === ETHERTYPE_IPV6 ? frame.payload as IPv4Packet | IPv6Packet : undefined;
    const protocol = packet?.type === 'ipv6' ? packet.nextHeader : packet?.protocol;
    if (packet !== undefined && this.settings.enabled && this.bfd.takes(port, packet)) return true;
    const message = protocol === IP_PROTO_SCPS ? failoverMessageIn(packet!.payload) : undefined;
    if (message === undefined || frame.dot1q !== undefined) {
      if (this.settings.enabled) this.interfaces.heardFrame(port);
      return false;
    }
    if (!this.settings.enabled || message.unit === this.settings.unit || message.proof !== proofOf(this.settings.secret())) return true;
    this.peerLinkMacs.set(port, frame.srcMAC);
    const { body } = message;
    if (this.settings.reserves(port)) this.receive(body);
    else if (this.addressedHere(port, packet!)) this.hearOn(port, body.kind);
    return true;
  }

  private hearOn(port: string, kind: FailoverBody['kind']): void {
    if (kind === 'interface-hello') this.interfaces.heardHello(port);
    else if (kind === 'interface-test') this.speakOn(port, 'interface-answer');
    else if (kind === 'interface-answer') this.mateAnswered = true;
  }

  private receive(body: FailoverBody): void {
    if (isState(body)) { this.receiveState(body); return; }
    this.control.received++;
    if (body.kind === 'hello') this.meet(body.report);
    else if (body.kind === 'keys') this.fw.pki().adoptKeys(body.pairs);
    else if (body.kind === 'switch') this.obey(body.want);
    else if (body.kind === 'reset') { if (this.current === 'Failed') this.recover(BY_COMMAND); }
    else if (body.kind === 'reload') this.fw.rebootNow();
    else if (body.kind === 'configuration-request') this.sendConfiguration();
    else if (body.kind === 'configuration') this.takeConfiguration(body.lines);
    else if (body.kind === 'bulk-request') this.replicateEverything();
    else if (body.kind === 'command') this.repeat(body.context, body.line);
    else if (body.kind === 'execute') this.answer(body.exchange, body.line);
    else if (body.kind === 'executed') this.answers.set(body.exchange, body);
    else if (body.kind === 'interface-test') this.send({ kind: 'interface-answer' });
    else if (body.kind === 'interface-answer') this.mateAnswered = true;
  }

  private answer(exchange: number, line: string): void {
    const shell = this.fw.shellForMate();
    const output = shell.execute(line);
    this.send({ kind: 'executed', exchange, output, mode: shell.modeWords() });
  }

  private obey(want: 'active' | 'standby'): void {
    if (want === 'standby' && this.carrying) this.becomeStandby('Other unit wants me Standby', true);
    if (want === 'active' && !this.carrying) this.becomeActive('Other unit wants me Active');
  }

  private meet(report: UnitReport): void {
    const before = this.peerReport;
    this.peerReport = report;
    this.peerHeardAt = this.fw.now();
    this.mateSilent = false;
    if (!report.active) this.openPassage();
    const macs = new Map(report.macs.map(([port, mac]) => [port, new MACAddress(mac)]));
    const changed = [...macs].some(([port, mac]) => this.peerMacs.get(port)?.equals(mac) !== true);
    this.peerMacs = macs;
    if (changed) this.identify();
    if (before === undefined) this.greetInterfaces();
    if (report.state === 'Failed' && before?.state !== 'Failed') this.failureRecords.peer = { cause: 'Interface Failure', at: this.fw.now() };
    if (this.current === 'Negotiation') { this.negotiate(report); return; }
    if (this.current === 'Active' && report.state === 'Active') {
      if (this.settings.isPrimary()) this.greet();
      else this.becomeStandby('Detected an Active mate', false);
      return;
    }
    if (!this.carrying && this.current === 'Standby Ready' && report.state === 'Failed') this.becomeActive('Other unit reports that it is failed');
  }

  private negotiate(report: UnitReport): void {
    if (report.state === 'Active') this.becomeStandby('Detected an Active mate', false);
    else if (this.settings.isPrimary()) this.becomeActive('No Active unit found');
    else this.greetOnce(report);
  }

  private greetOnce(report: UnitReport): void {
    if (report.state === 'Negotiation') this.greet();
  }

  private sendConfiguration(): void {
    if (!this.carrying) return;
    this.keys.forget();
    this.replicateKeys();
    this.send({ kind: 'configuration', lines: this.fw.replicatedConfiguration() });
  }

  sendWholeConfiguration(): boolean {
    if (!this.settings.enabled || !this.carrying || !this.peerAnswers()) return false;
    this.sendConfiguration();
    return true;
  }

  private takeConfiguration(lines: readonly string[]): void {
    if (this.carrying) return;
    this.skipped = lines.join('\n') === this.fw.replicatedConfiguration().join('\n');
    if (!this.skipped) this.whileReceiving(() => { this.fw.replaceConfiguration(lines); });
    this.synchronised = true;
    this.identify();
    if (this.current !== 'Sync Config') return;
    for (const state of SYNCHRONISING) this.move(state, 'Detected an Active mate');
    this.greet();
    if (this.settings.link !== undefined) this.send({ kind: 'bulk-request' });
  }

  private whileReceiving(run: () => void): void {
    this.receivingConfiguration = true;
    try { run(); } finally { this.receivingConfiguration = false; }
  }

  replicatesCommands(): boolean { return this.settings.enabled && this.carrying && this.peerReport?.state === 'Standby Ready'; }

  private replicateKeys(): void {
    const { changed } = this.keys.changes(this.fw.pki().keyReplicas());
    if (changed.length > 0) this.send({ kind: 'keys', pairs: changed });
  }

  replicateCommand(context: readonly string[], line: string): void {
    this.replicateKeys();
    this.send({ kind: 'command', context, line });
  }

  private repeat(context: readonly string[], line: string): void {
    if (this.carrying) return;
    this.whileReceiving(() => { this.fw.repeatCommands([...context, line]); });
  }

  private syncedSessions(): readonly HaSyncedSession[] {
    const http = (key: string): boolean => Number(key.split('|')[4]) === HTTP_PORT;
    return exportSessions(this.sessionTables(), { pickupConnectionless: true, pickupDelayed: false }, this.fw.now())
      .filter(({ key }) => /^(6|17)\|/.test(key) && (this.settings.replicatesHttp || !key.startsWith('6|') || !http(key)));
  }

  private sessionTables() { return this.fw.vdomNames().map((vdom) => ({ vdom, table: this.fw.getVdom(vdom).sessions })); }

  private forgetAnnounced(): void {
    this.announced.clear();
    this.announcedSlots.clear();
    this.neighbours[4].forget();
    this.neighbours[6].forget();
    this.tunnels.forget();
    this.webSessions.forget();
    this.bridged.forget();
  }

  private replicateEverything(): void {
    this.forgetAnnounced();
    this.routes.resendAtOnce();
    this.replicateState();
  }

  private replicateNeighbours(): void {
    for (const family of [4, 6] as const) {
      const { changed, gone } = this.neighbours[family].changes(this.fw.learnedNeighbours(family));
      const learned = changed.map(({ learnedAt, ...neighbour }) => ({ ...neighbour, ageMs: this.fw.now() - learnedAt }));
      this.sendState({ kind: 'neighbours', family, learned, gone }, family === 4 ? 'ARP tbl' : 'IPv6 ND tbl', learned.length + gone.length);
    }
  }

  private replicateTunnels(): void {
    const { changed, gone } = this.tunnels.changes(this.fw.getIpsecEngine().tunnelReplicas());
    for (const replica of changed) {
      const { version, children } = tunnelFacts(replica);
      this.sendState({ kind: 'tunnels', opened: [replica], closed: [] }, `VPN IKEv${version} SA`, 1);
      this.countState(`VPN IKEv${version} P2`, 'sent', children);
    }
    for (const version of [1, 2] as const) {
      const closed = gone.filter((key) => key.startsWith(`${version}|`));
      this.sendState({ kind: 'tunnels', opened: [], closed }, `VPN IKEv${version} SA`, closed.length);
    }
  }

  private replicateWebSessions(): void {
    const { changed, gone } = this.webSessions.changes(this.fw.sslSessions().replicas());
    const { link } = this.settings;
    if (link !== undefined && changed.length + gone.length > 0) this.sendOver(link.name, link.port, { kind: 'web-sessions', opened: changed, closed: gone });
  }

  private replicateBridge(): void {
    const { changed, gone } = this.bridged.changes(this.fw.bridging().learned());
    const { link } = this.settings;
    if (link === undefined || changed.length + gone.length === 0) return;
    this.sendOver(link.name, link.port, {
      kind: 'bridged-macs', learned: changed.map(({ port, mac, seenAt }) => ({ port, mac, ageMs: this.fw.now() - seenAt })),
      gone: gone.map((key) => { const [port, mac] = key.split('|'); return { port, mac, ageMs: 0 }; }),
    });
  }

  private countState(object: StatefulObject, way: keyof StatefulCount, count: number): void { this.counts[object][way] += count; }

  private replicateState(): void {
    if (this.settings.link === undefined) return;
    this.replicateNeighbours();
    this.replicateTunnels();
    this.replicateWebSessions();
    this.replicateBridge();
    const slots = this.fw.translationSlots().filter(({ key }) => !this.announcedSlots.has(key));
    for (const { key } of slots) this.announcedSlots.add(key);
    this.sendState({ kind: 'translations', slots: slots.map((slot) => ({ ...slot, holders: 0 })) }, 'Xlate_Timeout', slots.length);
    const sessions = this.syncedSessions();
    const present = new Set(sessions.map(({ key }) => key));
    const now = this.fw.now();
    const numberingOf = ({ numbering }: HaSyncedSession): string => JSON.stringify(numbering ?? {});
    const due = sessions.filter((session) => {
      const last = this.announced.get(session.key);
      return last === undefined || last.numbering !== numberingOf(session) || now - last.at >= session.timeoutSec * REFRESH_SHARE_MS;
    });
    const opened = due.slice(0, this.pace.grant(due.length, this.settings.replicationRate, now));
    const closed = [...this.announced.keys()].filter((key) => !present.has(key));
    for (const protocol of ['6', '17'] as const) {
      const mine = (key: string): boolean => key.startsWith(`${protocol}|`);
      const body = { kind: 'connections', opened: opened.filter(({ key }) => mine(key)), closed: closed.filter(mine) } as const;
      this.sendState(body, protocol === '6' ? 'TCP conn' : 'UDP conn', body.opened.length + body.closed.length);
    }
    for (const session of opened) this.announced.set(session.key, { at: now, numbering: numberingOf(session) });
    for (const key of closed) this.announced.delete(key);
    this.routes.primaryTick(ROUTE_TIMERS);
  }

  private receiveState(body: StateBody): void {
    if (this.carrying) return;
    if (body.kind === 'routes') {
      this.counts['Route Session'].received++;
      this.routes.received(body.routes);
    } else if (body.kind === 'neighbours') {
      this.countState(body.family === 4 ? 'ARP tbl' : 'IPv6 ND tbl', 'received', body.learned.length + body.gone.length);
      this.fw.adoptNeighbours(body.family, body.learned, body.gone);
    } else if (body.kind === 'tunnels') {
      this.receiveTunnels(body.opened, body.closed);
    } else if (body.kind === 'bridged-macs') {
      this.fw.bridging().adopt(body.learned, body.gone);
    } else if (body.kind === 'web-sessions') {
      for (const cookie of body.closed) this.fw.sslSessions().withdraw(cookie);
      for (const replica of body.opened) { this.fw.vpnSessions().indexTaken(replica.index); this.fw.sslSessions().adopt(replica); }
    } else if (body.kind === 'translations') {
      this.counts.Xlate_Timeout.received += body.slots.length;
      this.fw.adoptSlots(body.slots);
    } else {
      const key = body.opened[0]?.key ?? body.closed[0] ?? '';
      this.counts[key.startsWith('6|') ? 'TCP conn' : 'UDP conn'].received += body.opened.length + body.closed.length;
      for (const session of importSessions(this.sessionTables(), body.opened)) {
        if (session.translation?.slotKey !== undefined) this.fw.holdSlot(session.translation.slotKey);
        this.fw.trafficLog.onSessionOpened(session);
      }
      withdrawSessions(this.sessionTables(), body.closed);
    }
  }

  private receiveTunnels(opened: readonly IpsecTunnelReplica[], closed: readonly string[]): void {
    for (const key of closed) {
      const [version, peer] = key.split('|');
      this.countState(`VPN IKEv${version as '1' | '2'} SA`, 'received', 1);
      this.fw.loseTunnel(peer);
    }
    for (const replica of opened) {
      const { version, children } = tunnelFacts(replica);
      this.countState(`VPN IKEv${version} SA`, 'received', 1);
      this.countState(`VPN IKEv${version} P2`, 'received', children);
      this.fw.adoptTunnel(replica);
    }
  }
}

function tunnelFacts({ context, children }: IpsecTunnelReplica): { readonly version: 1 | 2; readonly children: number } {
  return { version: context?.version ?? 1, children: children.length };
}
