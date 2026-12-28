import { MACAddress, type EthernetFrame } from '../../../core/types';
import {
  HA_DEFAULTS, electPrimary,
  type HaCandidate, type HaCommandKind, type HaCommandReply,
  type HaCommandRequest, type HaConfiguration, type HaElection, type HaElectionRecord,
  type HaHeartbeat, type HaInterfaceStats, type HaMemberUsage,
  type HaPeer, type HaRole, type HaRouteUpdate, type HaSyncedRoutes, type HaSyncedSession,
} from './HaTypes';
import { HaRouteSync } from './HaRouteSync';

export const ETHERTYPE_FGCP = 0x8890;

const ELECTIONS_KEPT = 4;

export interface HaAgentDeps {
  readonly serial: () => string;
  readonly hostname: () => string;
  readonly now: () => number;
  readonly sendFrame: (iface: string, frame: EthernetFrame) => void;
  readonly interfaceMac: (iface: string) => MACAddress | undefined;
  readonly interfaceUp: (iface: string) => boolean;
  readonly configurationText: () => string;
  readonly applyConfiguration: (text: string) => void;
  readonly exportSessions: () => readonly HaSyncedSession[];
  readonly sessionCount: () => number;
  readonly cpuStates: () => {
    user: number; nice: number; system: number; idle: number;
  };
  readonly memoryPercent: () => number;
  readonly interfaceStats: (iface: string) => HaInterfaceStats | undefined;
  readonly importSessions: (sessions: readonly HaSyncedSession[]) => void;
  readonly exportRoutes: () => HaSyncedRoutes;
  readonly importRoutes: (routes: HaSyncedRoutes) => void;
  readonly authenticateAdmin: (admin: string, secret: string) => boolean;
  readonly runCommand: (admin: string, line: string) => string;
  readonly leaveCluster: (iface: string, ip: string, mask: string) => string;
  readonly setDevicePriority: (priority: number) => string;
}

export interface HaCommandOutcome {
  readonly answered: boolean;
  readonly accepted: boolean;
  readonly token: string;
  readonly output: string;
}

const NO_ANSWER: HaCommandOutcome = Object.freeze({
  answered: false, accepted: false, token: '', output: '',
});

export type HaTransition =
  | { readonly kind: 'takeover' }
  | { readonly kind: 'elected' }
  | { readonly kind: 'demoted' }
  | { readonly kind: 'member-joined'; readonly serial: string }
  | { readonly kind: 'member-lost'; readonly serial: string };

export class HaAgent {
  private config: HaConfiguration = HA_DEFAULTS;
  private currentRole: HaRole = 'standalone';
  private readonly peers = new Map<string, HaPeer>();
  private readonly electionRecords: HaElectionRecord[] = [];
  private startedAt: number;
  private uptimeBonusMs = 0;
  private lastMonitoredUp: number | null = null;
  private forcedFailover = false;
  private inHelloState = false;
  private exchangeCounter = 0;
  private grantCounter = 0;
  private readonly pending = new Map<number, HaCommandOutcome>();
  private readonly granted = new Map<string, string>();
  private readonly transitionListeners: Array<(transition: HaTransition) => void> = [];
  private readonly heldTransitions: HaTransition[] = [];
  private holdingTransitions = false;
  private knownPrimary: string | null = null;

  private readonly routes: HaRouteSync;

  constructor(private readonly deps: HaAgentDeps) {
    this.startedAt = deps.now();
    this.routes = new HaRouteSync({
      now: () => deps.now(),
      exportRoutes: () => deps.exportRoutes(),
      importRoutes: (routes) => { deps.importRoutes(routes); },
      send: (routes) => { this.broadcast(this.routeUpdate(routes)); },
    });
  }

  configure(config: HaConfiguration): void {
    this.config = config;
    if (config.mode === 'standalone') {
      this.currentRole = 'standalone';
      this.peers.clear();
      this.knownPrimary = null;
      this.routes.left();
      return;
    }
    if (this.currentRole === 'standalone') this.currentRole = 'slave';
  }

  powerLost(): void {
    this.peers.clear();
    this.granted.clear();
    this.knownPrimary = null;
    this.forcedFailover = false;
    this.lastMonitoredUp = null;
    this.routes.left();
    if (this.config.mode !== 'standalone') this.currentRole = 'slave';
  }

  boot(): void {
    this.resetUptime();
    this.inHelloState = this.config.mode !== 'standalone';
  }

  private stillInHelloState(): boolean {
    if (this.inHelloState && (this.peers.size > 0 || this.uptimeMs() >= this.config.helloHolddownSec * 1000)) this.inHelloState = false;
    return this.inHelloState;
  }

  getConfiguration(): HaConfiguration { return this.config; }

  onTransition(listener: (transition: HaTransition) => void): void {
    this.transitionListeners.push(listener);
  }

  private announce(transition: HaTransition): void {
    if (this.holdingTransitions) {
      this.heldTransitions.push(transition);
      return;
    }
    for (const listener of this.transitionListeners) listener(transition);
  }

  private releaseTransitions(): void {
    this.holdingTransitions = false;
    for (const transition of this.heldTransitions.splice(0)) this.announce(transition);
  }

  role(): HaRole { return this.currentRole; }

  isClustered(): boolean { return this.config.mode !== 'standalone'; }

  serial(): string { return this.deps.serial(); }

  hostname(): string { return this.deps.hostname(); }

  resetUptime(): void {
    this.startedAt = this.deps.now();
    this.uptimeBonusMs = 0;
  }

  private noteMonitoredLoss(): void {
    const up = this.monitoredUp();
    if (this.lastMonitoredUp !== null && up < this.lastMonitoredUp) this.resetUptime();
    this.lastMonitoredUp = up;
  }

  requestSynchronisation(): boolean {
    if (this.config.mode === 'standalone') return false;
    if (this.currentRole === 'master') { this.emitHeartbeat(); return true; }
    const primary = this.knownPeers().find(peer => peer.role === 'master');
    if (!primary) return false;
    return this.ask(primary.serial, 'sync-pull', '', '', '', '').answered;
  }

  askPeer(
    serial: string, kind: HaCommandKind,
    admin: string, secret: string, token: string, line: string,
  ): HaCommandOutcome {
    if (this.config.mode === 'standalone') return NO_ANSWER;
    return this.ask(serial, kind, admin, secret, token, line);
  }

  private ask(
    serial: string, kind: HaCommandKind,
    admin: string, secret: string, token: string, line: string,
  ): HaCommandOutcome {
    const exchangeId = ++this.exchangeCounter;
    this.pending.delete(exchangeId);
    const request: HaCommandRequest = {
      type: 'fgcp-command-request',
      groupId: this.config.groupId,
      groupName: this.config.groupName,
      passwordDigest: digestOf(this.config.password),
      fromSerial: this.deps.serial(),
      toSerial: serial,
      exchangeId,
      kind, admin, secret, token, line,
    };
    this.broadcast(request);
    const answer = this.pending.get(exchangeId);
    this.pending.delete(exchangeId);
    return answer ?? NO_ANSWER;
  }

  uptimeMs(): number { return this.deps.now() - this.startedAt + this.uptimeBonusMs; }

  advanceUptime(ms: number): void { this.uptimeBonusMs += ms; }

  setForcedFailover(forced: boolean): void { this.forcedFailover = forced; }

  isFailoverForced(): boolean { return this.forcedFailover; }

  knownPeers(): readonly HaPeer[] { return Object.freeze([...this.peers.values()]); }

  localUsage(): HaMemberUsage {
    const cpu = this.deps.cpuStates();
    return {
      sessions: this.deps.sessionCount(),
      cpuUser: cpu.user, cpuNice: cpu.nice,
      cpuSystem: cpu.system, cpuIdle: cpu.idle,
      memoryPercent: this.deps.memoryPercent(),
      heartbeat: this.statsOf(this.config.heartbeatDevices.map(d => d.iface)),
      monitored: this.statsOf(this.config.monitored),
    };
  }

  secondsSinceSeen(serial: string): number {
    const peer = this.peers.get(serial);
    if (!peer) return 0;
    return Math.max(0, Math.floor((this.deps.now() - peer.lastSeenAt) / 1000));
  }

  private statsOf(ifaces: readonly string[]): HaInterfaceStats[] {
    const out: HaInterfaceStats[] = [];
    for (const iface of ifaces) {
      const stats = this.deps.interfaceStats(iface);
      if (stats) out.push(stats);
    }
    return out;
  }

  elections(): readonly HaElectionRecord[] {
    return Object.freeze(this.electionRecords.slice(-ELECTIONS_KEPT).reverse());
  }

  configurationDigest(): string {
    return digestOf(this.deps.configurationText());
  }

  monitoredUp(): number {
    return this.config.monitored.filter(iface => this.deps.interfaceUp(iface)).length;
  }

  tick(): void {
    if (this.config.mode === 'standalone') return;

    this.noteMonitoredLoss();

    this.holdingTransitions = true;
    this.emitHeartbeat();
    this.ageOutPeers();
    if (!this.stillInHelloState()) this.elect();
    this.releaseTransitions();
    if (this.currentRole === 'master') this.routes.primaryTick(this.config.routeTimers);
  }

  receive(frame: EthernetFrame): boolean {
    if (frame.etherType !== ETHERTYPE_FGCP) return false;

    const payload = frame.payload as
      { type?: string } | undefined;
    if (payload?.type === 'fgcp-command-request') {
      this.serveCommand(payload as HaCommandRequest);
      return true;
    }
    if (payload?.type === 'fgcp-command-reply') {
      this.collectReply(payload as HaCommandReply);
      return true;
    }
    if (payload?.type === 'fgcp-routes') {
      this.takeRoutes(payload as HaRouteUpdate);
      return true;
    }

    const beat = frame.payload as HaHeartbeat | undefined;
    if (beat?.type !== 'fgcp-heartbeat') return false;
    if (this.config.mode === 'standalone') return true;
    if (beat.groupId !== this.config.groupId) return true;
    if (beat.groupName !== this.config.groupName) return true;
    if (beat.passwordDigest !== digestOf(this.config.password)) return true;
    if (beat.serial === this.deps.serial()) return true;

    const joined = !this.peers.has(beat.serial);
    this.peers.set(beat.serial, {
      serial: beat.serial,
      hostname: beat.hostname,
      priority: beat.priority,
      override: beat.override,
      monitoredUp: beat.monitoredUp,
      uptimeMs: beat.uptimeMs,
      role: beat.role,
      steppingDown: beat.steppingDown,
      configurationDigest: beat.configurationDigest,
      usage: beat.usage,
      silentTicks: 0,
      lastSeenAt: this.deps.now(),
    });
    if (joined) {
      this.routes.resendAtOnce();
      this.announce({ kind: 'member-joined', serial: beat.serial });
    }

    if (beat.role === 'master' && this.currentRole !== 'master') {
      this.knownPrimary = beat.serial;
      if (this.config.syncConfiguration !== false && beat.configurationDigest !== this.configurationDigest()) this.deps.applyConfiguration(beat.configuration);
      if (this.config.sessionPickup && beat.sessionPickup) {
        this.deps.importSessions(beat.sessions);
      }
    }
    return true;
  }

  private takeRoutes(update: HaRouteUpdate): void {
    if (this.config.mode === 'standalone' || this.currentRole === 'master') return;
    if (update.groupId !== this.config.groupId || update.groupName !== this.config.groupName) return;
    if (update.passwordDigest !== digestOf(this.config.password)) return;
    this.routes.received(update.routes);
  }

  private routeUpdate(routes: HaSyncedRoutes): HaRouteUpdate {
    return {
      type: 'fgcp-routes', groupId: this.config.groupId, groupName: this.config.groupName,
      passwordDigest: digestOf(this.config.password), fromSerial: this.deps.serial(), routes,
    };
  }

  private serveCommand(request: HaCommandRequest): void {
    if (this.config.mode === 'standalone') return;
    if (request.groupId !== this.config.groupId) return;
    if (request.groupName !== this.config.groupName) return;
    if (request.passwordDigest !== digestOf(this.config.password)) return;
    if (request.toSerial !== this.deps.serial()) return;

    if (request.kind === 'sync-pull') {
      this.answer(request, true, '', '');
      this.emitHeartbeat();
      return;
    }

    if (request.kind === 'disconnect') {
      const [iface, ip, mask] = request.line.split(/\s+/);
      this.answer(request, true, '', this.deps.leaveCluster(iface ?? '', ip ?? '', mask ?? ''));
      return;
    }

    if (request.kind === 'set-priority') {
      const priority = Number.parseInt(request.line, 10);
      this.answer(request, true, '', this.deps.setDevicePriority(priority));
      return;
    }

    if (request.kind === 'authenticate') {
      if (!this.deps.authenticateAdmin(request.admin, request.secret)) {
        this.answer(request, false, '', 'Login incorrect');
        return;
      }
      const token = `${request.fromSerial}|${++this.grantCounter}`;
      this.granted.set(token, request.admin);
      this.answer(request, true, token, '');
      return;
    }

    const admin = this.granted.get(request.token);
    if (admin === undefined || admin !== request.admin) {
      this.answer(request, false, '', 'Login incorrect');
      return;
    }
    this.answer(request, true, request.token,
      this.deps.runCommand(request.admin, request.line));
  }

  private answer(
    request: HaCommandRequest, accepted: boolean, token: string, output: string,
  ): void {
    const reply: HaCommandReply = {
      type: 'fgcp-command-reply',
      groupId: this.config.groupId,
      groupName: this.config.groupName,
      passwordDigest: digestOf(this.config.password),
      fromSerial: this.deps.serial(),
      toSerial: request.fromSerial,
      exchangeId: request.exchangeId,
      accepted, token, output,
    };
    this.broadcast(reply);
  }

  private collectReply(reply: HaCommandReply): void {
    if (reply.toSerial !== this.deps.serial()) return;
    if (reply.groupId !== this.config.groupId) return;
    if (reply.passwordDigest !== digestOf(this.config.password)) return;
    this.pending.set(reply.exchangeId, Object.freeze({
      answered: true, accepted: reply.accepted,
      token: reply.token, output: reply.output,
    }));
  }

  private broadcast(payload: HaCommandRequest | HaCommandReply | HaRouteUpdate): void {
    for (const device of this.config.heartbeatDevices) {
      const source = this.deps.interfaceMac(device.iface);
      if (!source) continue;
      this.deps.sendFrame(device.iface, {
        srcMAC: source,
        dstMAC: MACAddress.broadcast(),
        etherType: ETHERTYPE_FGCP,
        payload,
      });
    }
  }

  private emitHeartbeat(): void {
    const beat: HaHeartbeat = {
      type: 'fgcp-heartbeat',
      groupId: this.config.groupId,
      groupName: this.config.groupName,
      passwordDigest: digestOf(this.config.password),
      serial: this.deps.serial(),
      hostname: this.deps.hostname(),
      priority: this.config.priority,
      override: this.config.override,
      monitoredUp: this.monitoredUp(),
      uptimeMs: this.uptimeMs(),
      role: this.currentRole,
      configurationDigest: this.configurationDigest(),
      configuration: this.deps.configurationText(),
      sessionPickup: this.config.sessionPickup,
      steppingDown: this.forcedFailover,
      sessions: this.config.sessionPickup ? this.deps.exportSessions() : [],
      usage: this.localUsage(),
    };

    for (const device of this.config.heartbeatDevices) {
      const source = this.deps.interfaceMac(device.iface);
      if (!source) continue;
      this.deps.sendFrame(device.iface, {
        srcMAC: source,
        dstMAC: MACAddress.broadcast(),
        etherType: ETHERTYPE_FGCP,
        payload: beat,
      });
    }
  }

  private ageOutPeers(): void {
    for (const [serial, peer] of [...this.peers]) {
      peer.silentTicks += 1;
      if (peer.silentTicks <= this.config.lostThreshold) continue;
      this.peers.delete(serial);
      this.announce({ kind: 'member-lost', serial });
    }
  }

  private elect(): void {
    const mine: HaCandidate = {
      serial: this.deps.serial(),
      priority: this.config.priority,
      monitoredUp: this.monitoredUp(),
      uptimeMs: this.uptimeMs(),
    };
    const candidates: HaCandidate[] = [mine];
    for (const peer of this.peers.values()) {
      candidates.push({
        serial: peer.serial,
        priority: peer.priority,
        monitoredUp: peer.monitoredUp,
        uptimeMs: peer.uptimeMs,
      });
    }

    const steppingDown = new Set<string>();
    if (this.forcedFailover) steppingDown.add(mine.serial);
    for (const peer of this.peers.values()) {
      if (peer.steppingDown) steppingDown.add(peer.serial);
    }

    const standing = candidates.filter(c => !steppingDown.has(c.serial));
    const eligible = standing.length > 0 ? standing : candidates;

    const outcome = this.incumbentKeepsRole(eligible)
      ?? electPrimary(eligible, this.config.override);
    const failures = (serial: string): number =>
      this.config.monitored.length - (candidates.find(candidate => candidate.serial === serial)?.monitoredUp ?? 0);
    const forcedPeer = [...steppingDown].find(serial => serial !== outcome.winner);

    if (forcedPeer !== undefined && !steppingDown.has(outcome.winner)) {
      this.settleRole({ winner: outcome.winner, reason: 'forced-failover', runnerUp: forcedPeer }, failures(outcome.winner));
      return;
    }
    this.settleRole(outcome, failures(outcome.winner));
  }

  private incumbentKeepsRole(
    candidates: readonly HaCandidate[],
  ): HaElection | null {
    if (this.config.override || candidates.length < 2) return null;

    const claiming = candidates.filter(candidate => this.claimsMaster(candidate.serial));
    if (claiming.length !== 1) return null;

    const incumbent = claiming[0];
    const contest = electPrimary(candidates, false);
    if (contest.winner === incumbent.serial) {
      return contest;
    }
    if (contest.reason === 'monitored-interfaces' || contest.reason === 'uptime') {
      return null;
    }
    return { winner: incumbent.serial, reason: 'uptime', runnerUp: contest.winner };
  }

  private claimsMaster(serial: string): boolean {
    if (serial === this.deps.serial()) return this.currentRole === 'master';
    return this.peers.get(serial)?.role === 'master';
  }

  private settleRole({ winner, reason, runnerUp }: HaElection, linkFailures: number): void {
    const nextRole: HaRole = winner === this.deps.serial() ? 'master' : 'slave';
    const previous = this.currentRole;
    this.currentRole = nextRole;
    if (previous === 'master' && nextRole === 'slave') {
      this.routes.demoted();
      this.announce({ kind: 'demoted' });
    }
    if (previous === 'slave' && nextRole === 'master') {
      this.routes.promoted();
      this.announce({ kind: this.knownPrimary !== null ? 'takeover' : 'elected' });
    }
    if (nextRole === 'master') this.knownPrimary = null;
    if (nextRole !== 'master') return;

    const last = this.electionRecords[this.electionRecords.length - 1];
    if (last && last.serial === winner && last.reason === reason) return;

    this.electionRecords.push({ at: this.deps.now(), serial: winner, reason, peer: runnerUp, linkFailures });
  }
}

export function digestOf(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
