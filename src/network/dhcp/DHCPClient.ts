/**
 * DHCPClient - DHCP Client Engine (RFC 2131, RFC 2132)
 *
 * Manages the DHCP client state machine per-interface.
 * Used by EndHost (LinuxPC, WindowsPC) classes.
 *
 * State machine (RFC 2131 §4.4, Figure 5):
 *   INIT → SELECTING → REQUESTING → BOUND
 *   BOUND → RENEWING (at T1) → REBINDING (at T2) → INIT (expired)
 *   BOUND → INIT (via release)
 *   INIT-REBOOT → REBOOTING → BOUND (reuse lease after reboot)
 *
 * RFC compliance:
 *   - XID validation: responses must match the client's transaction ID
 *   - Option 55: Parameter Request List sent in DISCOVER/REQUEST
 *   - Option 61: Client Identifier (01 + MAC for Ethernet)
 *   - Option 50: Requested IP Address in DHCPREQUEST
 *   - Option 54: Server Identifier validation and forwarding
 *   - Options 58/59: T1/T2 read from server response (fallback 50%/87.5%)
 *   - DHCPDECLINE: ARP probe after ACK, decline if conflict (RFC 2131 §3.1.5)
 *   - INIT-REBOOT: Reuse last known lease after reboot (RFC 2131 §3.2)
 */

import { simulationNowMs } from '@/network/core/SystemClock';

import { PathClock } from '../core/time/PathClock';
import { ISC_DISCOVER_INTERVALS_SECONDS } from './DhcpClientPersonality';
import { DHCPServer } from './DHCPServer';
import { encodeNetbiosNodeType } from './DHCPPacket';
import {
  DHCPClientState, DHCPClientIfaceState, DHCPClientLease,
  DHCPOfferResult, DHCPAckResult, DHCPRequestWithNakResult,
  ackOf, createDefaultClientState,
  type DhcpClientFqdn, type DhcpClientPersonality,
} from './types';
import type { IProtocolEngine } from '../core/interfaces';
import { type IEventBus } from '@/events/EventBus';
import { BusHolder } from '@/events/BusHolder';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import {
  DHCPClientSignalStore,
  makeReadonlyDHCPClientObservables,
  projectDhcpClientIfaces,
  projectDhcpClientStats,
  type DHCPClientObservables,
} from './observables';
import { DHCPClientSignalRefreshActor } from './actors';
import {
  LinkLocalCandidates, LINK_LOCAL_ANNOUNCE_INTERVAL_MS, LINK_LOCAL_ANNOUNCE_NUM, LINK_LOCAL_DEFEND_INTERVAL_MS,
  LINK_LOCAL_MAX_CONFLICTS, LINK_LOCAL_PROBE_NUM, LINK_LOCAL_RATE_LIMIT_INTERVAL_MS,
} from './LinkLocalClaim';
import type { DhcpServerChannel } from './DhcpServerChannel';

/** In-memory channel to a DHCPServer object — fallback for uncabled topologies. */
class DirectServerChannel implements DhcpServerChannel {
  constructor(
    readonly server: DHCPServer,
    readonly serverIP: string,
  ) {}

  processDiscover(params: Parameters<DHCPServer['processDiscover']>[0]) {
    return this.server.processDiscover(params);
  }
  processRequestWithNak(params: Parameters<DHCPServer['processRequestWithNak']>[0]) {
    return this.server.processRequestWithNak(params);
  }
  processRequest(params: Parameters<DHCPServer['processRequest']>[0]) {
    return this.server.processRequest(params);
  }
  processDecline(params: Parameters<DHCPServer['processDecline']>[0]) {
    this.server.processDecline(params);
  }
  processRelease(params: Parameters<DHCPServer['processRelease']>[0]) {
    this.server.processRelease(params);
  }
}

/** Standard DHCP Option codes requested by clients (RFC 2132) */
const DEFAULT_PARAMETER_REQUEST_LIST = [
  1,   // Subnet Mask
  3,   // Router
  6,   // Domain Name Server
  15,  // Domain Name
  26,  // Interface MTU
  28,  // Broadcast Address
  51,  // IP Address Lease Time
  58,  // Renewal (T1) Time Value
  59,  // Rebinding (T2) Time Value
];

const xidText = (xid: number): string => `(xid=0x${xid.toString(16)})`;

function dhclientBanner(iface: string, mac: string): string[] {
  return [
    'Internet Systems Consortium DHCP Client 4.4.1',
    'Copyright 2004-2018 Internet Systems Consortium.',
    'All rights reserved.',
    'For info, please visit https://www.isc.org/software/dhcp/',
    '',
    `Listening on LPF/${iface}/${mac}`,
    `Sending on   LPF/${iface}/${mac}`,
    'Sending on   Socket/fallback',
  ];
}

export class DHCPClient implements IProtocolEngine {
  /** Per-interface DHCP state */
  private ifaceStates: Map<string, DHCPClientIfaceState> = new Map();

  /** Directly registered DHCP servers (legacy/unit-test path) */
  private connectedServers: DirectServerChannel[] = [];

  /** Injected by the host; when present the wire is always tried first. */
  private wireChannelFactory: ((iface: string) => DhcpServerChannel | null) | null = null;

  setWireChannelFactory(factory: (iface: string) => DhcpServerChannel | null): void {
    this.wireChannelFactory = factory;
  }

  private channelsFor(iface: string): DhcpServerChannel[] {
    const wire = this.wireChannelFactory?.(iface) ?? null;
    return wire ? [wire, ...this.connectedServers] : [...this.connectedServers];
  }

  /** MAC address resolver callback */
  private getMACForIface: (iface: string) => string;

  /** Interface IP configuration callback */
  private configureIP: (iface: string, ip: string, mask: string, gateway: string | null, origin?: 'dhcp' | 'link-local') => void;

  /** Interface IP clear callback */
  private clearIP: (iface: string) => void;

  private recordServerObservation: ((iface: string, serverIp: string, serverMac: string | null) => void) | null = null;

  setServerObservationRecorder(cb: (iface: string, serverIp: string, serverMac: string | null) => void): void {
    this.recordServerObservation = cb;
  }

  private logSink: ((iface: string, line: string) => void) | null = null;

  setLogSink(sink: ((iface: string, line: string) => void) | null): void {
    this.logSink = sink;
  }

  private logInfo(iface: string, lines: string[], verbose: boolean, ...messages: string[]): void {
    if (verbose) lines.push(...messages);
    for (const message of messages) this.logSink?.(iface, message);
  }

  private logBanner(iface: string, lines: string[], verbose: boolean, mac: string): void {
    if (verbose) this.logInfo(iface, lines, true, ...dhclientBanner(iface, mac));
  }

  /** ARP probe callback: returns true if the IP is already in use (conflict detected) */
  private checkAddressConflict: ((iface: string, ip: string) => boolean) | null = null;

  private running = false;

  // ─── Reactive plumbing (Phase 4b2-DHCP) ────────────────────────────
  private readonly busHolder = new BusHolder();
  private schedulerOverride: IScheduler | null = null;
  private readonly timers = new TimerSet(() => this.getScheduler());
  private readonly signalStore = new DHCPClientSignalStore();
  /** Read-only observables (ifaces, stats). */
  readonly observables: DHCPClientObservables = makeReadonlyDHCPClientObservables(this.signalStore);
  private signalRefreshActor: DHCPClientSignalRefreshActor | null = null;
  private hostnameProvider: (() => string) | null = null;
  private forwardRegistrationPolicy: (() => boolean) | null = null;
  /** Optional device id stamped on every event. Set via setDeviceId(). */
  private deviceId: string = '';
  private hostname: string = '';

  // Counters feeding projectDhcpClientStats.
  private discoversSent = 0;
  private offersReceived = 0;
  private requestsSent = 0;
  private acksReceived = 0;
  private naksReceived = 0;
  private clock: () => number = () => simulationNowMs();
  private leasesGranted = 0;
  private leasesExpired = 0;
  private leasesReleased = 0;
  private conflicts = 0;

  setEventBus(bus: IEventBus | null): void {
    this.busHolder.set(bus);
    this.attachActors();
  }
  setScheduler(scheduler: IScheduler | null): void { this.schedulerOverride = scheduler; }
  /** Bind the client to a host device so events carry deviceId. */
  setDeviceId(id: string, hostname?: string): void {
    this.deviceId = id;
    if (hostname !== undefined) this.hostname = hostname;
  }
  getDeviceId(): string { return this.deviceId; }
  private getBus(): IEventBus { return this.busHolder.get(); }
  private getScheduler(): IScheduler { return this.schedulerOverride ?? getDefaultScheduler(); }
  private deviceRef() { return { deviceId: this.deviceId, hostname: this.hostname }; }

  setHostnameProvider(provider: () => string): void {
    this.hostnameProvider = provider;
  }

  setForwardRegistrationPolicy(policy: () => boolean): void {
    this.forwardRegistrationPolicy = policy;
  }

  private personality: DhcpClientPersonality = {
    alwaysSendsClientIdentifier: false, parameterRequestList: DEFAULT_PARAMETER_REQUEST_LIST,
    sendsFqdn: true, optionOrder: [], discoverIntervalsSeconds: ISC_DISCOVER_INTERVALS_SECONDS,
  };

  private fqdnPolicy?: (iface: string) => DhcpClientFqdn | undefined;

  setPersonality(personality: DhcpClientPersonality): void { this.personality = personality; }

  setFqdnPolicy(policy: (iface: string) => DhcpClientFqdn | undefined): void { this.fqdnPolicy = policy; }

  private clientFqdnFor(iface: string, name: string): DhcpClientFqdn | undefined {
    if (this.fqdnPolicy !== undefined) return this.fqdnPolicy(iface);
    if (!this.personality.sendsFqdn) return undefined;
    return { flags: this.forwardRegistrationPolicy?.() ?? false ? 0x00 : 0x01, name };
  }

  private clientIdentity(iface: string): {
    broadcast: boolean; hostName?: string; clientFqdn?: DhcpClientFqdn;
    parameterRequestList: readonly number[]; optionOrder: readonly number[];
    alwaysSendClientIdentifier: boolean;
  } {
    const broadcast = this.broadcastFlag;
    const { parameterRequestList, optionOrder } = this.personality;
    const alwaysSendClientIdentifier = this.personality.alwaysSendsClientIdentifier;
    const name = (this.hostnameProvider?.() ?? this.hostname).trim();
    if (!name) return { broadcast, parameterRequestList, optionOrder, alwaysSendClientIdentifier };
    const clientFqdn = this.clientFqdnFor(iface, name);
    return {
      broadcast, hostName: name, parameterRequestList, optionOrder, alwaysSendClientIdentifier,
      ...(clientFqdn === undefined ? {} : { clientFqdn }),
    };
  }

  private attachActors(): void {
    this.signalRefreshActor?.stop();
    this.signalRefreshActor = new DHCPClientSignalRefreshActor(this.getBus(), this);
    this.signalRefreshActor.start();
  }

  /** [actor-API] Refresh ifaces + stats. */
  _refreshAll(): void {
    this.signalStore.ifaces.set(projectDhcpClientIfaces(this.ifaceStates));
    this._refreshStats();
  }

  /** [actor-API] Refresh stats only. */
  _refreshStats(): void {
    this.signalStore.stats.set(projectDhcpClientStats({
      running: this.running,
      ifaceStates: this.ifaceStates,
      discoversSent: this.discoversSent,
      offersReceived: this.offersReceived,
      requestsSent: this.requestsSent,
      acksReceived: this.acksReceived,
      naksReceived: this.naksReceived,
      leasesGranted: this.leasesGranted,
      leasesExpired: this.leasesExpired,
      leasesReleased: this.leasesReleased,
      conflicts: this.conflicts,
    }));
  }

  /** Internal: emit a state-change event on the bus. */
  private recordNak(iface: string, serverIp: string, reason: string | undefined): void {
    this.naksReceived++;
    this.getBus().publish({
      topic: 'dhcp.nak.received',
      payload: { ...this.deviceRef(), iface, serverIp, reason },
    });
  }

  private emitStateChange(iface: string, oldState: string, newState: string, cause: string): void {
    if (oldState === newState) return;
    this.getBus().publish({
      topic: 'dhcp.client.state-changed',
      payload: { ...this.deviceRef(), iface, oldState, newState, cause },
    });
  }

  private linkLocalAutoconfiguration: () => boolean = () => false;
  private linkLocalProber: ((iface: string, ip: string) => boolean) | null = null;
  private linkLocalAnnouncer: ((iface: string, ip: string) => void) | null = null;
  private readonly linkLocalCandidates = new Map<string, LinkLocalCandidates>();
  private readonly linkLocalConflicts = new Map<string, number>();
  private readonly linkLocalLastConflictMs = new Map<string, number>();

  setLinkLocalProber(prober: (iface: string, ip: string) => boolean): void {
    this.linkLocalProber = prober;
  }

  setLinkLocalAnnouncer(announcer: (iface: string, ip: string) => void): void {
    this.linkLocalAnnouncer = announcer;
  }

  handleLinkLocalConflict(iface: string): void {
    const state = this.ifaceStates.get(iface);
    if (!state?.lease || state.lease.serverIdentifier !== '0.0.0.0') return;
    const now = this.clock();
    const previous = this.linkLocalLastConflictMs.get(iface);
    this.linkLocalLastConflictMs.set(iface, now);
    if (previous === undefined || now - previous >= LINK_LOCAL_DEFEND_INTERVAL_MS) {
      this.linkLocalAnnouncer?.(iface, state.lease.ipAddress);
      state.logs.push(`defending ${state.lease.ipAddress} (link-local)`);
      return;
    }
    state.logs.push(`conflict on ${state.lease.ipAddress} repeated within DEFEND_INTERVAL - abandoning`);
    this.linkLocalLastConflictMs.delete(iface);
    this.clearTimers(state);
    this.clearIP(iface);
    state.lease = null;
    state.state = 'INIT';
    this.autoAssignLease(iface, state);
  }

  private claimLinkLocal(iface: string): string | null {
    let candidates = this.linkLocalCandidates.get(iface);
    if (!candidates) {
      candidates = new LinkLocalCandidates(this.getMACForIface(iface));
      this.linkLocalCandidates.set(iface, candidates);
    }
    for (;;) {
      const candidate = candidates.next().toString();
      const conflicts = this.linkLocalConflicts.get(iface) ?? 0;
      if (conflicts >= LINK_LOCAL_MAX_CONFLICTS) return null;
      if (!this.linkLocalProber) return candidate;
      let inUse = false;
      for (let probe = 0; probe < LINK_LOCAL_PROBE_NUM && !inUse; probe++) {
        inUse = this.linkLocalProber(iface, candidate);
      }
      if (!inUse) {
        this.linkLocalConflicts.delete(iface);
        return candidate;
      }
      this.linkLocalConflicts.set(iface, conflicts + 1);
      this.conflicts++;
    }
  }

  private announceLinkLocal(iface: string, ip: string): void {
    if (!this.linkLocalAnnouncer) return;
    this.linkLocalAnnouncer(iface, ip);
    for (let n = 1; n < LINK_LOCAL_ANNOUNCE_NUM; n++) {
      this.timers.setTimeout(() => {
        if (this.ifaceStates.get(iface)?.lease?.ipAddress === ip) this.linkLocalAnnouncer?.(iface, ip);
      }, n * LINK_LOCAL_ANNOUNCE_INTERVAL_MS);
    }
  }

  setLinkLocalAutoconfiguration(decide: () => boolean): void {
    this.linkLocalAutoconfiguration = decide;
  }

  constructor(
    getMACForIface: (iface: string) => string,
    configureIP: (iface: string, ip: string, mask: string, gateway: string | null, origin?: 'dhcp' | 'link-local') => void,
    clearIP: (iface: string) => void,
  ) {
    this.getMACForIface = getMACForIface;
    this.configureIP = configureIP;
    this.clearIP = clearIP;
    this.attachActors();
  }

  // ─── IProtocolEngine ────────────────────────────────────────────────

  start(): void {
    this.running = true;
    this.signalRefreshActor?.start();
    this.getBus().publish({
      topic: 'dhcp.engine.started',
      payload: { ...this.deviceRef(), role: 'client' },
    });
    this._refreshAll();
  }

  stop(): void {
    this.running = false;
    this.timers.clearAll();
    for (const [, st] of this.ifaceStates) {
      st.renewalTimer = null;
      st.rebindingTimer = null;
      st.expirationTimer = null;
    }
    this.ifaceStates.clear();
    this.connectedServers = [];
    this.signalRefreshActor?.stop();
    this.getBus().publish({
      topic: 'dhcp.engine.stopped',
      payload: { ...this.deviceRef(), role: 'client' },
    });
    this._refreshAll();
  }

  isRunning(): boolean { return this.running; }

  // ─── ARP Probe Registration ────────────────────────────────────────

  /**
   * Register an ARP probe callback for address conflict detection.
   * RFC 2131 §4.4.1: Client SHOULD perform ARP check after receiving ACK.
   */
  setClock(clock: () => number): void {
    this.clock = clock;
  }

  setAddressConflictChecker(checker: (iface: string, ip: string) => boolean): void {
    this.checkAddressConflict = checker;
  }

  // ─── Server Registration ──────────────────────────────────────────

  registerServer(server: DHCPServer, serverIP: string): void {
    // Avoid duplicates
    if (!this.connectedServers.find(s => s.server === server)) {
      this.connectedServers.push(new DirectServerChannel(server, serverIP));
    }
  }

  clearServers(): void {
    this.connectedServers = [];
  }

  // ─── State Access ─────────────────────────────────────────────────

  getState(iface: string): DHCPClientIfaceState {
    let state = this.ifaceStates.get(iface);
    if (!state) {
      state = createDefaultClientState();
      this.ifaceStates.set(iface, state);
    }
    return state;
  }

  getLogs(iface: string): string {
    const state = this.ifaceStates.get(iface);
    return state ? state.logs.join('\n') : '';
  }

  // ─── Client Identifier Helper ─────────────────────────────────────

  /** Build Option 61 Client Identifier: 01 (hw type Ethernet) + MAC */
  private vendorClass: string | null = null;

  setVendorClass(value: string | null): void { this.vendorClass = value; }

  private broadcastFlag = true;
  private broadcastFlagToggles = false;

  setBroadcastFlag(value: boolean): void {
    this.broadcastFlag = value;
    this.broadcastFlagToggles = false;
  }

  setBroadcastFlagToggling(initial: boolean): void {
    this.broadcastFlag = initial;
    this.broadcastFlagToggles = true;
  }

  private readonly identifierOverrides = new Map<string, string>();
  private readonly renewTimeOverrides = new Map<string, number>();

  setClientIdentifier(iface: string, identifier: string | null): void {
    if (identifier === null || identifier.length === 0) this.identifierOverrides.delete(iface);
    else this.identifierOverrides.set(iface, identifier);
  }

  setRenewTime(iface: string, seconds: number | null): void {
    if (seconds === null || seconds === 0) this.renewTimeOverrides.delete(iface);
    else this.renewTimeOverrides.set(iface, seconds);
  }

  private buildClientIdentifier(mac: string, iface?: string): string {
    return (iface === undefined ? undefined : this.identifierOverrides.get(iface))
      ?? '01' + mac.replace(/:/g, '').toLowerCase();
  }

  restoreLease(iface: string, saved: DHCPClientLease): void {
    const state = this.getState(iface);
    const now = this.clock();
    const lease: DHCPClientLease = {
      ...saved,
      iface,
      leaseStart: now,
      expiration: now + saved.leaseDuration * 1000,
      netbiosServers: [...saved.netbiosServers],
      ntpServers: [...saved.ntpServers],
      dnsServers: [...saved.dnsServers],
      vendorOptions: { ...saved.vendorOptions },
    };
    this.clearTimers(state);
    const previous = state.state as string;
    state.state = 'BOUND';
    state.lease = lease;
    state.lastKnownLease = { ...lease };
    state.processRunning = true;
    state.logs.push(`bound to ${lease.ipAddress} (lease database restored)`);
    this.emitStateChange(iface, previous, 'BOUND', 'restored');
    this.configureIP(iface, lease.ipAddress, lease.subnetMask, lease.defaultGateway);
    this.setupLeaseTimers(iface, state);
  }

  // ─── DHCP Discover → Offer → Request → Ack (DORA) ────────────────

  /**
   * Run full DORA process. Returns verbose output if requested.
   */
  requestLease(iface: string, options: {
    verbose?: boolean;
    timeout?: number;
    daemon?: boolean;
    fromInitReboot?: boolean;
  } = {}): string {
    const mac = this.getMACForIface(iface);
    const state = this.getState(iface);
    const lines: string[] = [];
    const { verbose = false } = options;
    const clientIdentifier = this.buildClientIdentifier(mac, iface);

    // INIT-REBOOT (RFC 2131 §3.2): a client that already knows an address —
    // whether it is currently bound to it or read it back from the lease
    // database — asks for that address again instead of starting over at
    // DISCOVER. Only an expired record sends us back to INIT.
    if (!options.fromInitReboot) {
      const recorded = state.lease ?? state.lastKnownLease;
      if (recorded && recorded.expiration > this.clock()) {
        return this.initReboot(iface, state, recorded, mac, clientIdentifier, verbose);
      }
      if (state.lastKnownLease) state.lastKnownLease = null;
    }

    // Reset state
    state.state = 'INIT';
    state.xid = Math.floor(Math.random() * 0xFFFFFFFF);
    state.processRunning = true;

    // Log INIT
    state.logs.push(`INIT state - starting DHCP on ${iface}`);
    if (!options.fromInitReboot) this.logBanner(iface, lines, verbose, mac);
    this.logInfo(iface, lines, verbose, `DHCPDISCOVER on ${iface} to 255.255.255.255 port 67 interval ${this.personality.discoverIntervalsSeconds[0]} ${xidText(state.xid)}`);

    const channels = this.channelsFor(iface);

    if (channels.length === 0) {
      this.noOffersFallback(iface, state, lines, verbose);
      if (!state.lease) this.autoconfigureLinkLocal(iface, state);
      return lines.join('\n');
    }

    // SELECTING: broadcast DISCOVER (wire channel first), pick first OFFER
    this.emitStateChange(iface, 'INIT', 'SELECTING', 'DISCOVER');
    state.state = 'SELECTING';
    let offer: (DHCPOfferResult & { channel: DhcpServerChannel }) | null = null;

    this.discoversSent++;
    this.getBus().publish({
      topic: 'dhcp.discover.sent',
      payload: { ...this.deviceRef(), iface, xid: state.xid },
    });

    const discoverRound = (secs: number): (DHCPOfferResult & { channel: DhcpServerChannel }) | null => {
      for (const channel of channels) {
        const result = channel.processDiscover({
          clientMAC: mac,
          xid: state.xid,
          clientIdentifier,
          secs,
          vendorClass: this.vendorClass ?? undefined,
          ...this.clientIdentity(iface),
        });
        if (!result) continue;
        if (result.xid !== state.xid) {
          state.logs.push(`DHCPOFFER XID mismatch (expected ${state.xid}, got ${result.xid}) - ignoring`);
          continue;
        }
        this.offersReceived++;
        this.getBus().publish({
          topic: 'dhcp.offer.received',
          payload: {
            ...this.deviceRef(),
            iface,
            serverIp: result.serverIdentifier,
            offeredIp: result.ip,
            leaseTimeSec: result.pool.leaseDuration,
          },
        });
        return { ...result, channel };
      }
      return null;
    };

    const intervals = this.personality.discoverIntervalsSeconds;
    const budgetMs = (options.timeout ?? intervals.reduce((total, seconds) => total + seconds, 0)) * 1000;
    const initialFlag = this.broadcastFlag;
    let elapsedMs = 0;
    for (let round = 0; ; round++) {
      offer = discoverRound(Math.floor(elapsedMs / 1000));
      if (offer !== null) break;
      const waitMs = Math.min((intervals[Math.min(round, intervals.length - 1)] ?? 0) * 1000, budgetMs - elapsedMs);
      PathClock.wait(waitMs);
      elapsedMs += waitMs;
      if (round + 1 >= intervals.length || elapsedMs >= budgetMs) break;
      if (round === 0 && this.broadcastFlagToggles) this.broadcastFlag = !initialFlag;
      this.discoversSent++;
      this.getBus().publish({
        topic: 'dhcp.discover.sent',
        payload: { ...this.deviceRef(), iface, xid: state.xid },
      });
      this.logInfo(iface, lines, verbose, `DHCPDISCOVER on ${iface} to 255.255.255.255 port 67 interval ${intervals[round + 1]} ${xidText(state.xid)}`);
    }
    if (offer === null && this.broadcastFlagToggles) this.broadcastFlag = initialFlag;

    if (!offer) {
      this.noOffersFallback(iface, state, lines, verbose);
      if (!state.lease) this.autoconfigureLinkLocal(iface, state);
      return lines.join('\n');
    }

    this.logInfo(iface, lines, verbose, `DHCPOFFER of ${offer.ip} from ${offer.serverIdentifier}`);
    state.logs.push(`DHCPOFFER of ${offer.ip} from ${offer.serverIdentifier}`);

    // REQUESTING: Send REQUEST with Option 50 (Requested IP) and Option 54 (Server Identifier)
    this.emitStateChange(iface, 'SELECTING', 'REQUESTING', 'OFFER');
    state.state = 'REQUESTING';
    this.requestsSent++;
    this.getBus().publish({
      topic: 'dhcp.request.sent',
      payload: {
        ...this.deviceRef(),
        iface,
        serverIp: offer.serverIdentifier,
        requestedIp: offer.ip,
        xid: state.xid,
      },
    });
    const replyResult = offer.channel.processRequestWithNak({
      clientMAC: mac,
      xid: state.xid,
      requestedIP: offer.ip,
      serverIdentifier: offer.serverIdentifier,
      clientIdentifier,
      vendorClass: this.vendorClass ?? undefined,
      ...this.clientIdentity(iface),
    });
    const ackResult = ackOf(replyResult);

    if (replyResult?.type === 'NAK') {
      this.recordNak(iface, offer.serverIdentifier, replyResult.message);
      this.emitStateChange(iface, 'REQUESTING', 'INIT', 'NAK');
      state.state = 'INIT';
      const reason = replyResult.message ? ` (${replyResult.message})` : '';
      state.logs.push(`DHCPNAK from ${offer.serverIdentifier}${reason} - restarting`);
      this.logInfo(iface, lines, verbose,
        `DHCPREQUEST for ${offer.ip} on ${iface} to 255.255.255.255 port 67 ${xidText(state.xid)}`,
        `DHCPNAK from ${offer.serverIdentifier} ${xidText(state.xid)}`);
      return lines.join('\n');
    }
    if (!ackResult) {
      this.emitStateChange(iface, 'REQUESTING', 'INIT', 'TIMEOUT');
      state.state = 'INIT';
      state.logs.push(`no DHCPACK from ${offer.serverIdentifier} - restarting`);
      this.logInfo(iface, lines, verbose, `DHCPREQUEST for ${offer.ip} on ${iface} to 255.255.255.255 port 67 ${xidText(state.xid)}`);
      return lines.join('\n');
    }
    this.acksReceived++;

    // XID validation on ACK
    if (ackResult.xid !== state.xid) {
      state.state = 'INIT';
      state.logs.push(`DHCPACK XID mismatch (expected ${state.xid}, got ${ackResult.xid}) - ignoring`);
      return lines.join('\n');
    }

    // RFC 2131 §4.4.1: ARP probe to detect address conflict before using the IP
    if (this.checkAddressConflict && this.checkAddressConflict(iface, ackResult.binding.ipAddress)) {
      // Conflict detected — send DHCPDECLINE
      state.logs.push(`ARP probe conflict detected for ${ackResult.binding.ipAddress} - sending DHCPDECLINE`);
      this.conflicts++;
      this.getBus().publish({
        topic: 'dhcp.address-conflict',
        payload: { ...this.deviceRef(), iface, ip: ackResult.binding.ipAddress },
      });
      this.getBus().publish({
        topic: 'dhcp.decline.sent',
        payload: {
          ...this.deviceRef(),
          iface,
          serverIp: offer.serverIdentifier,
          ip: ackResult.binding.ipAddress,
          reason: 'arp-conflict',
        },
      });
      offer.channel.processDecline({
        clientMAC: mac,
        declinedIP: ackResult.binding.ipAddress,
        serverIdentifier: offer.serverIdentifier,
        clientIdentifier,
        ...this.clientIdentity(iface),
      });
      this.emitStateChange(iface, 'REQUESTING', 'INIT', 'DECLINE');
      state.state = 'INIT';
      this.logInfo(iface, lines, verbose,
        `DHCPREQUEST for ${ackResult.binding.ipAddress} on ${iface} to 255.255.255.255 port 67 ${xidText(state.xid)}`,
        `DHCPACK of ${ackResult.binding.ipAddress} from ${offer.serverIdentifier} ${xidText(state.xid)}`,
        `DHCPDECLINE of ${ackResult.binding.ipAddress} on ${iface} to 255.255.255.255 port 67 ${xidText(state.xid)}`);
      return lines.join('\n');
    }

    // BOUND: Got ACK — read T1/T2 from server options or use defaults
    this.emitStateChange(iface, 'REQUESTING', 'BOUND', 'ACK');
    state.state = 'BOUND';
    const pool = offer.pool;
    const leaseDuration = pool.leaseDuration;

    // T1: Option 58 from server, or 50% of lease (RFC 2131 §4.4.5)
    let renewalTime = this.renewTimeOverrides.get(iface) ?? ackResult.renewalTime ?? pool.renewalTime ?? Math.floor(leaseDuration * 0.5);
    // T2: Option 59 from server, or 87.5% of lease (RFC 2131 §4.4.5)
    let rebindingTime = ackResult.rebindingTime ?? pool.rebindingTime ?? Math.floor(leaseDuration * 0.875);

    if (renewalTime >= rebindingTime || rebindingTime >= leaseDuration || renewalTime <= 0) {
      renewalTime = Math.floor(leaseDuration * 0.5);
      rebindingTime = Math.floor(leaseDuration * 0.875);
    }

    const serverMac = ackResult.serverMac ?? offer.serverMac ?? null;
    const lease: DHCPClientLease = {
      iface,
      ipAddress: ackResult.binding.ipAddress,
      subnetMask: pool.mask!,
      defaultGateway: pool.defaultRouter,
      dnsServers: pool.dnsServers || [],
      domainName: pool.domainName,
      serverIdentifier: ackResult.serverIdentifier,
      serverMac,
      leaseStart: ackResult.binding.leaseStart,
      leaseDuration,
      renewalTime,
      rebindingTime,
      expiration: ackResult.binding.leaseExpiration,
      xid: state.xid,
      nextServer: pool.nextServer ?? null,
      bootfileName: pool.bootfile ?? null,
      netbiosServers: pool.netbiosServers ?? [],
      netbiosNodeType: pool.netbiosNodeType ? encodeNetbiosNodeType(pool.netbiosNodeType) ?? null : null,
      ntpServers: pool.ntpServers ?? [],
      vendorOptions: offer.vendorOptions ?? {},
    };

    state.lease = lease;
    state.lastKnownLease = { ...lease }; // Persist for INIT-REBOOT
    state.logs.push(`DHCPREQUEST of ${ackResult.binding.ipAddress} on ${iface}`);
    state.logs.push(`DHCPACK of ${ackResult.binding.ipAddress} from ${ackResult.serverIdentifier}`);
    state.logs.push(`bound to ${ackResult.binding.ipAddress}`);
    this.recordServerObservation?.(iface, ackResult.serverIdentifier, serverMac);

    this.logInfo(iface, lines, verbose,
      `DHCPREQUEST for ${ackResult.binding.ipAddress} on ${iface} to 255.255.255.255 port 67 ${xidText(state.xid)}`,
      `DHCPACK of ${ackResult.binding.ipAddress} from ${ackResult.serverIdentifier} ${xidText(state.xid)}`,
      `bound to ${ackResult.binding.ipAddress} -- renewal in ${lease.renewalTime} seconds.`);

    // Configure the interface
    this.configureIP(iface, ackResult.binding.ipAddress, pool.mask!, pool.defaultRouter);

    // Reactive notifications
    this.leasesGranted++;
    this.getBus().publish({
      topic: 'dhcp.ack.received',
      payload: {
        ...this.deviceRef(),
        iface,
        serverIp: ackResult.serverIdentifier,
        assignedIp: ackResult.binding.ipAddress,
        mask: String(pool.mask ?? ''),
        gateway: pool.defaultRouter,
        leaseTimeSec: leaseDuration,
        t1Sec: renewalTime,
        t2Sec: rebindingTime,
      },
    });
    this.getBus().publish({
      topic: 'dhcp.lease.granted',
      payload: {
        ...this.deviceRef(),
        iface,
        ip: ackResult.binding.ipAddress,
        mask: String(pool.mask ?? ''),
        gateway: pool.defaultRouter,
        leaseTimeSec: leaseDuration,
      },
    });

    // Set up lease timers
    this.setupLeaseTimers(iface, state);

    return lines.join('\n');
  }

  /**
   * Nothing answered. ISC's client then reads its lease database back: a
   * record that has not expired is put back into service ("Trying recorded
   * lease"), and only when there is none does it give up. Either way the
   * interface and the client end up telling the same story — an address the
   * client has disowned does not stay configured.
   */
  private noOffersFallback(
    iface: string,
    state: DHCPClientIfaceState,
    lines: string[],
    verbose: boolean,
  ): void {
    state.state = 'INIT';
    state.logs.push('No DHCPOFFERS received');
    this.logInfo(iface, lines, verbose, 'No DHCPOFFERS received.');

    const recorded = state.lease ?? state.lastKnownLease;
    if (recorded && recorded.expiration > this.clock()) {
      state.state = 'BOUND';
      state.lease = recorded;
      state.lastKnownLease = { ...recorded };
      state.logs.push(`Trying recorded lease ${recorded.ipAddress}`);
      state.logs.push(`bound to ${recorded.ipAddress} (recorded lease)`);
      this.logInfo(iface, lines, verbose,
        `Trying recorded lease ${recorded.ipAddress}`,
        `bound: renewal in ${recorded.renewalTime} seconds.`);
      this.configureIP(iface, recorded.ipAddress, recorded.subnetMask, recorded.defaultGateway);
      this.setupLeaseTimers(iface, state);
      return;
    }

    if (state.lease) this.clearIP(iface);
    state.lease = null;
    state.lastKnownLease = null;
    state.logs.push('No working leases in persistent database');
    this.logInfo(iface, lines, verbose, 'No working leases in persistent database - sleeping.');
  }

  /**
   * INIT-REBOOT: Client has a previously known lease and tries to reuse it.
   * RFC 2131 §3.2: Client sends DHCPREQUEST with previously assigned IP (Option 50),
   * without Server Identifier (Option 54), to validate the lease is still valid.
   */
  private initReboot(
    iface: string,
    state: DHCPClientIfaceState,
    lastLease: DHCPClientLease,
    mac: string,
    clientIdentifier: string,
    verbose: boolean,
  ): string {
    const lines: string[] = [];

    state.state = 'INIT-REBOOT';
    state.xid = Math.floor(Math.random() * 0xFFFFFFFF);
    state.processRunning = true;

    state.logs.push(`INIT-REBOOT state - reusing lease ${lastLease.ipAddress} on ${iface}`);
    this.logBanner(iface, lines, verbose, mac);
    this.logInfo(iface, lines, verbose, `DHCPREQUEST for ${lastLease.ipAddress} on ${iface} to 255.255.255.255 port 67 ${xidText(state.xid)}`);

    // Send broadcast REQUEST without server identifier (RFC 2131 §3.2)
    state.state = 'REBOOTING';
    let ackResult: DHCPAckResult | null = null;
    let respondingChannel: DhcpServerChannel | null = null;

    let nak: DHCPRequestWithNakResult | null = null;

    for (const channel of this.channelsFor(iface)) {
      const result = channel.processRequestWithNak({
        clientMAC: mac,
        xid: state.xid,
        requestedIP: lastLease.ipAddress,    // Option 50
        // NO serverIdentifier (RFC 2131 §3.2)
        clientIdentifier,                     // Option 61
        vendorClass: this.vendorClass ?? undefined,
        ...this.clientIdentity(iface),
      });
      if (result?.xid !== state.xid) continue;
      if (result.type === 'NAK') {
        nak = result;
        break;
      }
      const ack = ackOf(result);
      if (ack) {
        ackResult = ack;
        respondingChannel = channel;
        break;
      }
    }

    if (nak) this.recordNak(iface, nak.serverIdentifier, nak.message);
    if (!ackResult || !respondingChannel) {
      // NAK or no response — fall back to normal INIT. The record itself is
      // kept: if DISCOVER finds nothing either, an unexpired lease is still
      // the client's best answer (see noOffersFallback).
      state.state = 'INIT';
      state.logs.push('INIT-REBOOT failed - reverting to INIT');
      if (nak) this.logInfo(iface, lines, verbose, `DHCPNAK from ${nak.serverIdentifier} ${xidText(state.xid)}`);
      const retry = this.requestLease(iface, { verbose, fromInitReboot: true });
      return retry ? lines.join('\n') + '\n' + retry : lines.join('\n');
    }

    // ARP probe
    if (this.checkAddressConflict && this.checkAddressConflict(iface, ackResult.binding.ipAddress)) {
      state.logs.push(`ARP probe conflict detected for ${ackResult.binding.ipAddress} - sending DHCPDECLINE`);
      this.logInfo(iface, lines, verbose,
        `DHCPACK of ${ackResult.binding.ipAddress} from ${ackResult.serverIdentifier} ${xidText(state.xid)}`,
        `DHCPDECLINE of ${ackResult.binding.ipAddress} on ${iface} to 255.255.255.255 port 67 ${xidText(state.xid)}`);
      respondingChannel.processDecline({
        clientMAC: mac,
        declinedIP: ackResult.binding.ipAddress,
        serverIdentifier: ackResult.serverIdentifier,
        clientIdentifier,
        ...this.clientIdentity(iface),
      });
      state.state = 'INIT';
      state.lastKnownLease = null;
      const retry = this.requestLease(iface, { verbose, fromInitReboot: true });
      return retry ? lines.join('\n') + '\n' + retry : lines.join('\n');
    }

    // BOUND with reused lease
    state.state = 'BOUND';
    const renewalTime = this.renewTimeOverrides.get(iface) ?? ackResult.renewalTime ?? Math.floor(ackResult.binding.leaseExpiration - ackResult.binding.leaseStart) / 1000 * 0.5;
    const rebindingTime = ackResult.rebindingTime ?? Math.floor(ackResult.binding.leaseExpiration - ackResult.binding.leaseStart) / 1000 * 0.875;
    const leaseDuration = Math.floor((ackResult.binding.leaseExpiration - ackResult.binding.leaseStart) / 1000);

    const serverMac = ackResult.serverMac ?? null;
    const lease: DHCPClientLease = {
      iface,
      ipAddress: ackResult.binding.ipAddress,
      subnetMask: lastLease.subnetMask,
      defaultGateway: lastLease.defaultGateway,
      dnsServers: lastLease.dnsServers,
      domainName: lastLease.domainName,
      serverIdentifier: ackResult.serverIdentifier,
      serverMac,
      leaseStart: ackResult.binding.leaseStart,
      leaseDuration,
      renewalTime: Math.floor(renewalTime),
      rebindingTime: Math.floor(rebindingTime),
      expiration: ackResult.binding.leaseExpiration,
      xid: state.xid,
      nextServer: lastLease.nextServer,
      bootfileName: lastLease.bootfileName,
      netbiosServers: lastLease.netbiosServers,
      netbiosNodeType: lastLease.netbiosNodeType,
      ntpServers: lastLease.ntpServers,
      vendorOptions: lastLease.vendorOptions,
    };

    state.lease = lease;
    state.lastKnownLease = { ...lease };
    this.recordServerObservation?.(iface, ackResult.serverIdentifier, serverMac);
    state.logs.push(`DHCPACK of ${ackResult.binding.ipAddress} from ${ackResult.serverIdentifier}`);
    state.logs.push(`bound to ${ackResult.binding.ipAddress} (INIT-REBOOT)`);

    this.logInfo(iface, lines, verbose,
      `DHCPACK of ${ackResult.binding.ipAddress} from ${ackResult.serverIdentifier} ${xidText(state.xid)}`,
      `bound to ${ackResult.binding.ipAddress} -- renewal in ${lease.renewalTime} seconds.`);

    this.configureIP(iface, ackResult.binding.ipAddress, lastLease.subnetMask, lastLease.defaultGateway);
    this.setupLeaseTimers(iface, state);

    return lines.join('\n');
  }

  /**
   * Release current lease on an interface.
   * RFC 2131 §3.4: Client sends DHCPRELEASE with ciaddr and server identifier.
   */
  releaseLease(iface: string, verbose = false): string {
    const state = this.ifaceStates.get(iface);
    if (!state || !state.lease) {
      // Still valid - just go to INIT
      const s = this.getState(iface);
      s.state = 'INIT';
      s.processRunning = false;
      return '';
    }

    const mac = this.getMACForIface(iface);
    const clientIdentifier = this.buildClientIdentifier(mac, iface);
    const lease = state.lease;
    const releaseXid = Math.floor(Math.random() * 0xFFFFFFFF);

    // RFC-compliant RELEASE to the grantor (RFC 2131 §3.4).
    for (const channel of this.channelsFor(iface)) {
      if (channel.serverIP === null || channel.serverIP === lease.serverIdentifier) {
        channel.processRelease({
          clientMAC: mac,
          xid: releaseXid,
          clientIP: lease.ipAddress,
          serverIdentifier: lease.serverIdentifier,
          unicastTo: { ip: lease.serverIdentifier, mac: lease.serverMac },
          clientIdentifier,
          ...this.clientIdentity(iface),
        });
        break; // Only release to the server that gave us the lease
      }
    }

    const oldIP = lease.ipAddress;
    this.abandonLease(iface);
    state.logs.push(`released ${oldIP} on ${iface}`);

    const lines: string[] = [];
    this.logBanner(iface, lines, verbose, mac);
    this.logInfo(iface, lines, verbose, `DHCPRELEASE of ${oldIP} on ${iface} to ${lease.serverIdentifier} port 67 ${xidText(releaseXid)}`);
    return lines.join('\n');
  }

  abandonLease(iface: string): void {
    const state = this.ifaceStates.get(iface);
    if (!state) return;
    this.clearTimers(state);
    if (state.lease) this.clearIP(iface);
    state.lease = null;
    state.lastKnownLease = null;
    state.state = 'INIT';
    state.processRunning = false;
  }

  /**
   * Check if dhclient process is running for an interface.
   */
  isProcessRunning(iface: string): boolean {
    const state = this.ifaceStates.get(iface);
    return state?.processRunning ?? false;
  }

  /**
   * Kill dhclient process for an interface.
   */
  stopProcess(iface: string): void {
    const state = this.ifaceStates.get(iface);
    if (state) {
      this.clearTimers(state);
      state.processRunning = false;
    }
  }

  /**
   * Format lease file content (Linux dhclient.leases format).
   */
  formatLeaseFile(iface: string): string {
    const state = this.ifaceStates.get(iface);
    if (!state || !state.lease) return '';

    const lease = state.lease;
    const renewDate = new Date(lease.leaseStart + lease.renewalTime * 1000);
    const rebindDate = new Date(lease.leaseStart + lease.rebindingTime * 1000);
    const expireDate = new Date(lease.expiration);

    const formatDate = (d: Date) => {
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      return `${Math.floor(d.getTime() / 1000)} ${days[d.getDay()]} ${d.toISOString().replace('T', ' ').replace('Z', '')}`;
    };

    const lines = [
      `lease {`,
      `  interface "${iface}";`,
      `  fixed-address ${lease.ipAddress};`,
      `  option subnet-mask ${lease.subnetMask};`,
    ];
    if (lease.defaultGateway) {
      lines.push(`  option routers ${lease.defaultGateway};`);
    }
    if (lease.dnsServers.length > 0) {
      lines.push(`  option domain-name-servers ${lease.dnsServers.join(', ')};`);
    }
    if (lease.domainName) {
      lines.push(`  option domain-name "${lease.domainName}";`);
    }
    lines.push(`  option dhcp-server-identifier ${lease.serverIdentifier};`);
    lines.push(`  renew ${formatDate(renewDate)};`);
    lines.push(`  rebind ${formatDate(rebindDate)};`);
    lines.push(`  expire ${formatDate(expireDate)};`);
    lines.push(`}`);

    return lines.join('\n');
  }

  private autoconfigureLinkLocal(iface: string, state: DHCPClientIfaceState): void {
    if (!this.linkLocalAutoconfiguration()) return;
    this.autoAssignLease(iface, state);
  }

  private autoAssignLease(iface: string, state: DHCPClientIfaceState): string {
    const ip = this.claimLinkLocal(iface);
    if (ip === null) {
      state.logs.push(`link-local: ${LINK_LOCAL_MAX_CONFLICTS} conflicts - next attempt in ${LINK_LOCAL_RATE_LIMIT_INTERVAL_MS / 1000}s`);
      this.linkLocalConflicts.set(iface, LINK_LOCAL_MAX_CONFLICTS - 1);
      this.timers.setTimeout(() => {
        if (!this.ifaceStates.get(iface)?.lease) this.autoAssignLease(iface, state);
      }, LINK_LOCAL_RATE_LIMIT_INTERVAL_MS);
      return '';
    }
    const mask = '255.255.0.0';
    const now = this.clock();
    const leaseDuration = 86400; // APIPA doesn't have a real lease, but we set one for consistency

    const lease: DHCPClientLease = {
      iface,
      ipAddress: ip,
      subnetMask: mask,
      defaultGateway: null, // APIPA: no gateway (link-local only)
      dnsServers: [],
      domainName: null,
      serverIdentifier: '0.0.0.0',
      serverMac: null,
      leaseStart: now,
      leaseDuration,
      renewalTime: Math.floor(leaseDuration * 0.5),
      rebindingTime: Math.floor(leaseDuration * 0.875),
      expiration: now + leaseDuration * 1000,
      xid: state.xid,
      nextServer: null,
      bootfileName: null,
      netbiosServers: [],
      netbiosNodeType: null,
      ntpServers: [],
      vendorOptions: {},
    };

    state.lease = lease;
    state.lastKnownLease = null;
    state.state = 'BOUND';
    state.processRunning = true;
    state.logs.push(`No DHCP server available - using APIPA`);
    state.logs.push(`bound to ${ip} (link-local)`);

    this.configureIP(iface, ip, mask, null, 'link-local');
    this.setupLeaseTimers(iface, state);
    this.announceLinkLocal(iface, ip);

    return '';
  }

  /**
   * Cleanup all timers and state.
   */
  destroy(): void {
    for (const [, state] of this.ifaceStates) {
      this.clearTimers(state);
    }
    this.ifaceStates.clear();
    this.connectedServers = [];
  }

  // ─── Lease Timers ─────────────────────────────────────────────────

  renewLease(iface: string): void {
    const state = this.ifaceStates.get(iface);
    if (state?.lease && state.state === 'BOUND') this.renewFromServer(iface, state, 'manual');
  }

  private renewFromServer(iface: string, state: DHCPClientIfaceState, cause: string): void {
    const lease = state.lease;
    if (!lease) return;
    const mac = this.getMACForIface(iface);
    const clientIdentifier = this.buildClientIdentifier(mac, iface);
    const oldState = state.state as string;
    state.state = 'RENEWING';
    this.emitStateChange(iface, oldState, 'RENEWING', cause);
    this.getBus().publish({
      topic: 'dhcp.lease.renewing',
      payload: { ...this.deviceRef(), iface, ip: lease.ipAddress },
    });
    state.logs.push(`RENEWING - ${cause}, sending DHCPREQUEST to server`);
    state.logs.push(`DHCPREQUEST for ${lease.ipAddress} to ${lease.serverIdentifier}`);
    this.logInfo(iface, [], false, `DHCPREQUEST for ${lease.ipAddress} on ${iface} to ${lease.serverIdentifier} port 67 ${xidText(state.xid)}`);

    for (const channel of this.channelsFor(iface)) {
      if (channel.serverIP !== null && channel.serverIP !== lease.serverIdentifier) continue;
      const result = channel.processRequestWithNak({
        clientMAC: mac,
        xid: state.xid,
        requestedIP: lease.ipAddress,
        currentAddress: lease.ipAddress,
        unicastTo: { ip: lease.serverIdentifier, mac: lease.serverMac },
        clientIdentifier,
        vendorClass: this.vendorClass ?? undefined,
        ...this.clientIdentity(iface),
      });
      if (result?.xid !== state.xid) continue;
      if (result.type === 'NAK') {
        this.recordNak(iface, result.serverIdentifier, result.message);
        this.logInfo(iface, [], false, `DHCPNAK from ${result.serverIdentifier} ${xidText(state.xid)}`);
        this.abandonLease(iface);
        this.requestLease(iface, {});
        return;
      }
      const ackResult = ackOf(result);
      if (!ackResult) continue;
      this.adoptRenewal(iface, state, ackResult, 'RENEWING', 'ACK-renew', 'DHCPACK - lease renewed');
      return;
    }
  }

  private adoptRenewal(
    iface: string,
    state: DHCPClientIfaceState,
    ackResult: NonNullable<ReturnType<typeof ackOf>>,
    from: string,
    cause: string,
    log: string,
  ): void {
    const lease = state.lease;
    if (!lease) return;
    state.state = 'BOUND';
    this.emitStateChange(iface, from, 'BOUND', cause);
    lease.leaseStart = ackResult.binding.leaseStart;
    lease.expiration = ackResult.binding.leaseExpiration;
    lease.leaseDuration = Math.floor((ackResult.binding.leaseExpiration - ackResult.binding.leaseStart) / 1000);
    if (ackResult.renewalTime !== undefined) lease.renewalTime = ackResult.renewalTime;
    if (ackResult.rebindingTime !== undefined) lease.rebindingTime = ackResult.rebindingTime;
    lease.serverIdentifier = ackResult.serverIdentifier;
    lease.serverMac = ackResult.serverMac ?? lease.serverMac;
    state.logs.push(log);
    this.logInfo(iface, [], false,
      `DHCPACK of ${lease.ipAddress} from ${ackResult.serverIdentifier} ${xidText(state.xid)}`,
      `bound to ${lease.ipAddress} -- renewal in ${lease.renewalTime} seconds.`);
    this.recordServerObservation?.(iface, ackResult.serverIdentifier, lease.serverMac);
    this.setupLeaseTimers(iface, state);
  }

  private rebindWithAnyServer(iface: string, state: DHCPClientIfaceState): void {
    const lease = state.lease;
    if (!lease) return;
    const mac = this.getMACForIface(iface);
    const clientIdentifier = this.buildClientIdentifier(mac, iface);
    const previous = state.state as string;
    state.state = 'REBINDING';
    this.emitStateChange(iface, previous, 'REBINDING', 'T2');
    this.getBus().publish({
      topic: 'dhcp.lease.rebinding',
      payload: { ...this.deviceRef(), iface, ip: lease.ipAddress },
    });
    state.logs.push('REBINDING - T2 expired, broadcast DHCPREQUEST');
    state.logs.push(`DHCPREQUEST for ${lease.ipAddress} broadcast`);
    this.logInfo(iface, [], false, `DHCPREQUEST for ${lease.ipAddress} on ${iface} to 255.255.255.255 port 67 ${xidText(state.xid)}`);

    for (const channel of this.channelsFor(iface)) {
      const result = channel.processRequestWithNak({
        clientMAC: mac,
        xid: state.xid,
        requestedIP: lease.ipAddress,
        currentAddress: lease.ipAddress,
        clientIdentifier,
        vendorClass: this.vendorClass ?? undefined,
        ...this.clientIdentity(iface),
      });
      if (result?.xid !== state.xid) continue;
      if (result.type === 'NAK') {
        this.recordNak(iface, result.serverIdentifier, result.message);
        this.logInfo(iface, [], false, `DHCPNAK from ${result.serverIdentifier} ${xidText(state.xid)}`);
        this.abandonLease(iface);
        this.requestLease(iface, {});
        return;
      }
      const ackResult = ackOf(result);
      if (!ackResult) continue;
      this.adoptRenewal(iface, state, ackResult, 'REBINDING', 'ACK-rebind', 'DHCPACK - lease rebound');
      return;
    }
  }

  private setupLeaseTimers(iface: string, state: DHCPClientIfaceState): void {
    if (!state.lease) return;

    this.clearTimers(state);

    const lease = state.lease;

    // T1: Renewal (unicast to original server)
    state.renewalTimer = this.timers.setTimeout(() => {
      if (state.state === 'BOUND') this.renewFromServer(iface, state, 'T1');
    }, lease.renewalTime * 1000);

    // T2: Rebinding (broadcast to any server)
    state.rebindingTimer = this.timers.setTimeout(() => {
      if (state.state === 'RENEWING' || state.state === 'BOUND') this.rebindWithAnyServer(iface, state);
    }, lease.rebindingTime * 1000);

    // Expiration
    state.expirationTimer = this.timers.setTimeout(() => {
      const oldS = state.state as string;
      const expiredIp = state.lease?.ipAddress ?? '';
      state.state = 'INIT';
      state.lease = null;
      state.processRunning = false;
      state.logs.push('Lease expired - returning to INIT');
      this.clearIP(iface);
      this.leasesExpired++;
      this.emitStateChange(iface, oldS, 'INIT', 'expired');
      this.getBus().publish({
        topic: 'dhcp.lease.expired',
        payload: { ...this.deviceRef(), iface, ip: expiredIp },
      });
    }, lease.leaseDuration * 1000);
  }

  private clearTimers(state: DHCPClientIfaceState): void {
    if (state.renewalTimer) { this.timers.clear(state.renewalTimer); state.renewalTimer = null; }
    if (state.rebindingTimer) { this.timers.clear(state.rebindingTimer); state.rebindingTimer = null; }
    if (state.expirationTimer) { this.timers.clear(state.expirationTimer); state.expirationTimer = null; }
  }
}
