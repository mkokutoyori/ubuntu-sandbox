/**
 * RIPEngine — Extracted RIPv2 protocol engine (RFC 2453)
 *
 * Fixes:
 * - 1.1: Extracted ~430 lines from Router.ts God Class
 * - 1.6: Implements IProtocolEngine interface
 * - 1.7: Uses centralized constants from constants.ts
 *
 * Features:
 * - Periodic updates (RFC 2453 §3.9.2)
 * - Triggered updates (RFC 2453 §3.9.3)
 * - Split horizon with poisoned reverse (RFC 2453 §3.5)
 * - Route timeout and garbage collection (RFC 2453 §3.8)
 */

import type { IProtocolEngine } from '../core/interfaces';
import { classfulMaskOf, majorNetworkOf } from '../core/classful';
import { linkDestinationFor } from '../layers/internet/Ipv4Egress';
import type { RIPPacket, RIPRouteEntry } from '../core/types';
import {
  IPAddress, SubnetMask, MACAddress,
  UDP_PORT_RIP, RIP_METRIC_INFINITY, RIP_MAX_ENTRIES_PER_MESSAGE,
  ETHERTYPE_IPV4,
} from '../core/types';
import {
  RIP_TIMERS, ADMINISTRATIVE_DISTANCE,
  RIP_V2_MULTICAST_IP, } from '../core/constants';
import { Logger } from '../core/Logger';
import { type IEventBus } from '@/events/EventBus';
import { BusHolder } from '@/events/BusHolder';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import { SchedulerBinding } from '@/events/SchedulerBinding';
import {
  RIPSignalStore,
  makeReadonlyRIPObservables,
  projectRipRoutes,
  projectRipStats,
  type RIPObservables,
} from './observables';
import { RIPSignalRefreshActor } from './actors';
import { md5Hex } from '@/crypto/hash';
import { buildUdpOverIpv4 } from '../layers/transport/UdpEgress';

/**
 * RFC 2453 §4.1 puts the authentication in the first entry of the
 * message. Plain text carries the key itself; the MD5 form carries a
 * digest, which is what makes a mismatched key visible on the wire.
 */
function ripAuthDigest(auth: { mode: 'md5' | 'text'; keyId: number; key: string }): string {
  return auth.mode === 'text' ? auth.key : md5Hex(`${auth.keyId}:${auth.key}`);
}

// ─── Types ──────────────────────────────────────────────────────────

/** RIP route entry in the RIB */
export interface RIPRouteEntry_RIB {
  network: IPAddress;
  mask: SubnetMask;
  nextHop: IPAddress;
  iface: string;
  type: 'rip';
  ad: number;
  metric: number;
}

/** Internal RIP route with aging metadata */
export interface RIPRouteState {
  route: RIPRouteEntry_RIB;
  lastUpdate: number;
  learnedFrom: string;
  learnedOnIface: string;
  garbageCollect: boolean;
  /** TimerSet token (Phase 4b2-RIP migration). */
  timeoutTimer: symbol | null;
  gcTimer: symbol | null;
}

export type RIPRedistSource = 'static' | 'connected' | 'ospf' | 'eigrp' | 'bgp';

export type RIPRedistributionSeed = (route: { readonly network: IPAddress; readonly mask: SubnetMask }) => number | null;

const HOST_PREFIX_LENGTH = 32;
const UNSPECIFIED_MASK = new SubnetMask('0.0.0.0');
const versionList = (versions: RIPVersions): readonly RIPVersion[] => (typeof versions === 'number' ? [versions] : versions);

/** RIP configuration */
export interface RIPConfig {
  networks: Array<{ network: IPAddress; mask: SubnetMask }>;
  updateInterval: number;
  routeTimeout: number;
  gcTimeout: number;
  splitHorizon: boolean;
  poisonedReverse: boolean;
  /**
   * Interfaces on which RIP never transmits (Cisco `passive-interface`,
   * Huawei `silent-interface`). Received Responses are still processed —
   * the interface keeps learning routes, it just stays silent.
   */
  passiveInterfaces: Set<string>;
  /**
   * Le horizon partage se regle PAR INTERFACE sur les deux constructeurs
   * (`ip split-horizon` / `rip split-horizon`), alors que `splitHorizon`
   * ci-dessus est le reglage du processus. Cette table ne porte que les
   * interfaces ou l'operateur a dit autre chose que lui ; une interface
   * absente suit le processus.
   */
  splitHorizonByInterface: Map<string, boolean>;
  redistribute: Map<RIPRedistSource, { metric?: number; routePolicy?: string; seed?: RIPRedistributionSeed }>;
  defaultMetric: number | null;
  defaultInformationOriginate: boolean;
  autoSummary: boolean;
  addsHopOnReceipt: boolean;
  preference?: number;
}

/**
 * Callbacks that the RIPEngine uses to interact with the owning Router.
 * Decouples the engine from the Router class (Dependency Inversion).
 */
export interface RIPCallbacks {
  /** Get IP address configured on a port */
  getPortIP(portName: string): IPAddress | null;
  /** Get subnet mask configured on a port */
  getPortMask(portName: string): SubnetMask | null;
  /** Get MAC address of a port */
  getPortMAC(portName: string): MACAddress;
  /** Get all port names */
  getPortNames(): string[];
  /** Send a frame out of a port */
  sendFrame(portName: string, frame: import('../core/types').EthernetFrame): boolean;
  /** Get the current routing table for advertising */
  getRoutingTable(): Array<{ network: IPAddress; mask: SubnetMask; iface: string; type: string; metric: number }>;
  /** Install a RIP route into the RIB */
  installRoute(route: RIPRouteEntry_RIB): void;
  /** Remove RIP routes matching a network/mask from the RIB */
  removeRoute(network: IPAddress, mask: SubnetMask): void;
  /** Update an existing RIP route in the RIB */
  updateRoute(network: IPAddress, mask: SubnetMask, route: RIPRouteEntry_RIB): void;
  /**
   * Live protocol version (`version 1|2` CLI). v2 sends to the
   * 224.0.0.9 multicast group (RFC 2453 §4.3); v1 broadcasts
   * (RFC 1058). Defaults to 2 when absent.
   */
  getRipVersion?(): 1 | 2;
  defaultPreference?(): number;
  /**
   * Per-interface `send-version` / `receive-version`, when the platform
   * offers them. Absent means the device-wide version governs both.
   */
  getInterfaceVersions?(iface: string): RIPInterfaceVersions | null;
  /** Evaluate a `route-policy` referenced by `import-route ... route-policy <name>`. */
  evaluateRoutePolicy?(name: string, network: IPAddress, mask: SubnetMask): 'permit' | 'deny' | null;
  /** RFC 2453 §4.1 authentication configured on an interface, if any. */
  getInterfaceAuth?(iface: string): RIPInterfaceAuth | null;
  getInterfaceAcceptAuth?(iface: string, keyId: number): RIPInterfaceAuth | null;
  permitsRoute?(direction: 'in' | 'out', iface: string, network: IPAddress, mask: SubnetMask, source?: string): boolean;
  metricOffset?(direction: 'in' | 'out', iface: string, network: IPAddress, mask: SubnetMask): number;
  originatesDefault?(): boolean;
  /** Whether a route's egress interface can still carry traffic. */
  isInterfaceUsable?(iface: string): boolean;
  /** Unicast an IPv4 packet, resolving the destination's MAC by ARP. */
  sendIpv4ArpAware(iface: string, packet: import('../core/types').IPv4Packet, nextHop: IPAddress): void;
}

export type RIPVersion = 1 | 2;
export type RIPVersions = RIPVersion | readonly RIPVersion[];

export interface RIPInterfaceVersions {
  readonly send: RIPVersions;
  readonly receive: RIPVersions;
}

export interface RIPInterfaceAuth {
  mode: 'md5' | 'text';
  keyId: number;
  key: string;
}

// ─── Default Config ─────────────────────────────────────────────────

function createDefaultConfig(): RIPConfig {
  return {
    networks: [],
    updateInterval: RIP_TIMERS.UPDATE_INTERVAL_MS,
    routeTimeout: RIP_TIMERS.ROUTE_TIMEOUT_MS,
    gcTimeout: RIP_TIMERS.GARBAGE_COLLECTION_MS,
    splitHorizon: true,
    poisonedReverse: true,
    passiveInterfaces: new Set(),
    splitHorizonByInterface: new Map(),
    redistribute: new Map(),
    defaultMetric: null,
    defaultInformationOriginate: false,
    addsHopOnReceipt: false,
    autoSummary: false,
  };
}

// ─── RIP Engine ─────────────────────────────────────────────────────

/**
 * RIPv2 protocol engine (RFC 2453).
 *
 * Standalone engine that communicates with the Router via callbacks.
 * This follows the same pattern as OSPFEngine (Dependency Inversion).
 *
 * @example
 * ```ts
 * const rip = new RIPEngine('router1', 'R1', {
 *   getPortIP: (name) => port.getIPAddress(),
 *   sendFrame: (name, frame) => router.sendFrame(name, frame),
 *   // ... other callbacks
 * });
 * rip.start();
 * rip.advertiseNetwork(network, mask);
 * ```
 */
export class RIPEngine implements IProtocolEngine {
  private config: RIPConfig;
  private routes: Map<string, RIPRouteState> = new Map();
  private updateTimer: symbol | null = null;
  private running: boolean = false;

  // ── Reactive plumbing (Phase 4b2-RIP) ───────────────────────────────
  private readonly busHolder = new BusHolder();
  private schedulerOverride: IScheduler | null = null;
  private readonly clockBinding = new SchedulerBinding(
    () => this.getScheduler(), (shiftMs) => { this.rehome(shiftMs); });
  private readonly timers = new TimerSet(() => this.getScheduler());
  private readonly signalStore = new RIPSignalStore();
  /** Read-only observables (routes, stats). */
  readonly observables: RIPObservables = makeReadonlyRIPObservables(this.signalStore);
  private signalRefreshActor: RIPSignalRefreshActor | null = null;

  // Counters that feed projectRipStats.
  private readonly updateSources = new Map<string, number>();

  /** Neighbours whose Responses were accepted, and when (RFC 2453 §3.9.2). */
  getUpdateSources(): Map<string, number> {
    this.clockBinding.follow();
    const out = new Map<string, number>();
    const now = this.clock();
    for (const [ip, at] of this.updateSources) {
      out.set(ip, Math.max(0, Math.floor((now - at) / 1000)));
    }
    return out;
  }

  private updatesSent = 0;
  private updatesReceived = 0;
  private routesAddedCount = 0;
  private routesRemovedCount = 0;

  setEventBus(bus: IEventBus | null): void {
    this.busHolder.set(bus);
    this.attachActors();
  }
  setScheduler(scheduler: IScheduler | null): void {
    this.schedulerOverride = scheduler;
    this.clockBinding.follow();
  }

  private clock(): number { return this.clockBinding.now(); }

  followScheduler(): void {
    this.clockBinding.follow();
  }

  private rehome(shiftMs: number): void {
    for (const state of this.routes.values()) state.lastUpdate += shiftMs;
    for (const [source, at] of this.updateSources) this.updateSources.set(source, at + shiftMs);
    this.timers.clearAll();
    this.updateTimer = null;
    this.triggeredTimer = null;
    for (const state of this.routes.values()) {
      state.timeoutTimer = null;
      state.gcTimer = null;
    }
    if (!this.running) return;
    this.armPeriodicUpdate();
    for (const state of this.routes.values()) this.armRouteTimer(state);
    if (this.pendingTriggered.size > 0) {
      this.triggeredTimer = this.timers.setTimeout(
        () => this.flushTriggeredUpdates(), RIP_TIMERS.TRIGGERED_DELAY_MIN_MS);
    }
  }

  private armPeriodicUpdate(): void {
    this.updateTimer = this.timers.setInterval(() => {
      this.sendPeriodicUpdate();
    }, this.config.updateInterval);
  }

  private armRouteTimer(state: RIPRouteState): void {
    const budget = state.garbageCollect ? this.config.gcTimeout : this.config.routeTimeout;
    const remaining = Math.max(0, budget - (this.clock() - state.lastUpdate));
    const timer = this.timers.setTimeout(() => this.fireDueTimers(), remaining);
    if (state.garbageCollect) state.gcTimer = timer;
    else state.timeoutTimer = timer;
  }

  private fireDueTimers(): void {
    const now = this.clock();
    for (const [key, state] of [...this.routes]) {
      const age = now - state.lastUpdate;
      if (state.garbageCollect) {
        if (age >= this.config.gcTimeout) this.garbageCollect(key);
      } else if (age >= this.config.routeTimeout) {
        this.invalidateRoute(key, state);
      }
    }
  }
  private getBus(): IEventBus { return this.busHolder.get(); }
  private getScheduler(): IScheduler { return this.schedulerOverride ?? getDefaultScheduler(); }
  /** Public — used by `RIPSignalRefreshActor` to filter events. */
  getDeviceId(): string { return this.equipmentId; }

  private deviceRef() {
    return { deviceId: this.equipmentId, hostname: this.hostname };
  }

  private attachActors(): void {
    this.signalRefreshActor?.stop();
    this.signalRefreshActor = new RIPSignalRefreshActor(this.getBus(), this);
    this.signalRefreshActor.start();
  }

  // ── Actor-API: signal refresh helpers ──────────────────────────────

  /** [actor-API] Refresh routes + stats. */
  _refreshAllSignals(): void {
    this.signalStore.routes.set(projectRipRoutes(this.routes));
    this._refreshStatsSignal();
  }

  /** [actor-API] Refresh stats only. */
  _refreshStatsSignal(): void {
    this.signalStore.stats.set(projectRipStats({
      running: this.running,
      routes: this.routes,
      updatesSent: this.updatesSent,
      updatesReceived: this.updatesReceived,
      routesAdded: this.routesAddedCount,
      routesRemoved: this.routesRemovedCount,
    }));
  }

  constructor(
    private readonly equipmentId: string,
    private readonly hostname: string,
    private readonly callbacks: RIPCallbacks,
    config?: Partial<RIPConfig>,
  ) {
    this.config = createDefaultConfig();
    if (config) {
      Object.assign(this.config, config);
    }
    this.attachActors();
  }

  // ─── IProtocolEngine ──────────────────────────────────────────────

  start(): void {
    this.clockBinding.follow();
    this.running = true;
    this.armPeriodicUpdate();

    this.signalRefreshActor?.start();
    this.sendRequest();

    Logger.info(this.equipmentId, 'rip:enabled',
      `${this.hostname}: RIPv2 enabled, update interval ${this.config.updateInterval}ms`);

    this.getBus().publish({
      topic: 'rip.engine.started',
      payload: { ...this.deviceRef(), updateIntervalMs: this.config.updateInterval },
    });
    this._refreshAllSignals();
  }

  stop(): void {
    this.running = false;

    // TimerSet.clearAll() releases every per-route timer in one call.
    this.timers.clearAll();
    this.updateTimer = null;
    this.triggeredTimer = null;
    this.pendingTriggered.clear();
    for (const [, state] of this.routes) {
      state.timeoutTimer = null;
      state.gcTimer = null;
    }
    this.routes.clear();
    this.updateSources.clear();
    this.signalRefreshActor?.stop();

    Logger.info(this.equipmentId, 'rip:disabled', `${this.hostname}: RIPv2 disabled`);

    this.getBus().publish({
      topic: 'rip.engine.stopped',
      payload: this.deviceRef(),
    });
    this._refreshAllSignals();
  }

  isRunning(): boolean {
    return this.running;
  }

  // ─── Configuration ────────────────────────────────────────────────

  getConfig(): RIPConfig {
    return {
      ...this.config,
      networks: [...this.config.networks],
      passiveInterfaces: new Set(this.config.passiveInterfaces),
      redistribute: new Map(this.config.redistribute),
    };
  }

  /** Merge a partial config (used by `router rip` re-entry). */
  configure(config: Partial<RIPConfig>): void {
    Object.assign(this.config, config);
  }

  advertiseNetwork(network: IPAddress, mask: SubnetMask): void {
    this.clockBinding.follow();
    const already = this.config.networks.some((n) =>
      n.network.toString() === network.toString() && n.mask.toString() === mask.toString());
    if (already) return;
    const before = this.callbacks.getPortNames().filter((p) => this.isRIPInterface(p));
    this.config.networks.push({ network, mask });
    if (!this.running) return;
    // RFC 2453 §3.9.1 — an interface that joins the process asks the link
    // for a complete table instead of waiting for the next periodic update.
    for (const portName of this.callbacks.getPortNames()) {
      if (before.includes(portName)) continue;
      if (!this.isRIPInterface(portName)) continue;
      if (this.isPassiveInterface(portName)) continue;
      this.sendPacket(portName, this.wholeTableRequest());
    }
  }

  withdrawNetwork(network: IPAddress): void {
    this.config.networks = this.config.networks.filter((n) =>
      n.network.toString() !== network.toString());
  }

  // ── Passive interfaces (IOS `passive-interface` / VRP `silent-interface`) ──
  //
  // RFC 2453 has no passive concept; this models real router behaviour:
  // the interface sends NO RIP traffic (no Request at startup, no periodic
  // or triggered Responses, no answer to received Requests) but received
  // Responses are still processed, so routes keep being learned on it.

  setPassiveInterface(iface: string): void {
    this.config.passiveInterfaces.add(iface);
  }

  removePassiveInterface(iface: string): void {
    this.config.passiveInterfaces.delete(iface);
  }

  isPassiveInterface(iface: string): boolean {
    return this.config.passiveInterfaces.has(iface);
  }

  setPreference(preference: number | undefined): void {
    this.config.preference = preference;
    for (const { route } of this.routes.values()) {
      route.ad = this.preference();
      this.callbacks.updateRoute(route.network, route.mask, route);
    }
  }

  private preference(): number {
    return this.config.preference ?? this.callbacks.defaultPreference?.() ?? ADMINISTRATIVE_DISTANCE.RIP;
  }

  setRedistribution(source: RIPRedistSource, metric?: number, routePolicy?: string): void {
    this.config.redistribute.set(source, { metric, routePolicy });
  }

  removeRedistribution(source: RIPRedistSource): void {
    this.config.redistribute.delete(source);
  }

  setRedistributionSeed(source: RIPRedistSource, seed: RIPRedistributionSeed): void {
    this.config.redistribute.set(source, { seed });
  }

  setAutoSummary(on: boolean): void {
    this.config.autoSummary = on;
  }

  setDefaultMetric(metric: number | null): void {
    this.config.defaultMetric = metric;
  }

  setDefaultInformationOriginate(on: boolean): void {
    this.config.defaultInformationOriginate = on;
  }

  /** Get route states for debugging/display */
  getRoutes(): Map<string, { metric: number; learnedFrom: string; iface: string; age: number; garbageCollect: boolean }> {
    this.clockBinding.follow();
    const result = new Map<string, { metric: number; learnedFrom: string; iface: string; age: number; garbageCollect: boolean }>();
    for (const [key, state] of this.routes) {
      result.set(key, {
        metric: state.route.metric,
        learnedFrom: state.learnedFrom,
        iface: state.learnedOnIface,
        age: Math.floor((this.clock() - state.lastUpdate) / 1000),
        garbageCollect: state.garbageCollect,
      });
    }
    return result;
  }

  // ─── Packet Processing ────────────────────────────────────────────

  /** Handle an incoming RIP packet */
  processPacket(inPort: string, srcIP: IPAddress, ripPkt: RIPPacket): void {
    this.clockBinding.follow();
    if (!this.running) return;
    if (!this.isRIPInterface(inPort)) return;

    if (ripPkt.command === 1) {
      // A passive interface never transmits — not even Request replies.
      if (this.isPassiveInterface(inPort)) return;
      if (this.isWholeTableRequest(ripPkt)) {
        // RFC 2453 §3.9.1 — la table entière passe par la sortie
        // ordinaire, horizon partagé compris.
        this.sendUpdate(inPort, srcIP);
      } else {
        this.answerSpecificEntries(inPort, srcIP, ripPkt);
      }
      return;
    }

    if (ripPkt.command === 2) {
      if (!versionList(this.receiveVersionsFor(inPort)).some((version) => version === ripPkt.version)) {
        Logger.warn(this.equipmentId, 'rip:version-mismatch',
          `${this.hostname}: RIPv${ripPkt.version} update from ${srcIP} on ${inPort} `
          + `ignored (receive-version ${versionList(this.receiveVersionsFor(inPort)).join(' ')})`);
        return;
      }
      if (!this.authenticated(inPort, ripPkt)) {
        Logger.warn(this.equipmentId, 'rip:auth-failed',
          `${this.hostname}: RIP update from ${srcIP} on ${inPort} rejected (authentication)`);
        return;
      }
      this.updatesReceived++;
      this.updateSources.set(srcIP.toString(), this.clock());
      this.getBus().publish({
        topic: 'rip.update.received',
        payload: {
          ...this.deviceRef(),
          iface: inPort,
          fromIp: srcIP.toString(),
          routeCount: ripPkt.entries.length,
        },
      });
      for (const entry of ripPkt.entries) {
        this.processRouteEntry(inPort, srcIP, ripPkt.version === 1 ? this.withInferredMask(inPort, entry) : entry);
      }
    }
  }

  // ─── Private Methods ──────────────────────────────────────────────

  private authenticated(inPort: string, ripPkt: RIPPacket): boolean {
    const sending = this.callbacks.getInterfaceAuth?.(inPort) ?? null;
    if (!sending) return !ripPkt.auth;
    if (!ripPkt.auth) return false;
    const auth = this.callbacks.getInterfaceAcceptAuth?.(inPort, ripPkt.auth.keyId) ?? sending;
    if (!auth || !auth.key) return false;
    return ripPkt.auth.digest === ripAuthDigest(auth);
  }

  private isRIPInterface(portName: string): boolean {
    const ip = this.callbacks.getPortIP(portName);
    const mask = this.callbacks.getPortMask(portName);
    if (!ip || !mask) return false;

    const portNetInt = ip.toUint32() & mask.toUint32();

    for (const net of this.config.networks) {
      const cfgNetInt = net.network.toUint32() & net.mask.toUint32();
      const cfgMaskInt = net.mask.toUint32();
      if ((portNetInt & cfgMaskInt) === cfgNetInt) return true;
    }
    return false;
  }

  /** Live version: the CLI override, or RIPv2 by default. */
  private ripVersion(): 1 | 2 {
    return this.callbacks.getRipVersion?.() ?? 2;
  }

  private sendVersionsFor(iface: string): RIPVersions {
    return this.callbacks.getInterfaceVersions?.(iface)?.send ?? this.ripVersion();
  }

  private receiveVersionsFor(iface: string): RIPVersions {
    return this.callbacks.getInterfaceVersions?.(iface)?.receive ?? this.ripVersion();
  }

  /** RFC 2453 §3.9.1 — a request for the full table is a single entry
   *  with AFI 0 and metric 16. */
  private wholeTableRequest(): RIPPacket {
    return {
      type: 'rip',
      command: 1,
      version: this.ripVersion(),
      entries: [{
        afi: 0, routeTag: 0,
        ipAddress: new IPAddress('0.0.0.0'),
        subnetMask: new SubnetMask('0.0.0.0'),
        nextHop: new IPAddress('0.0.0.0'),
        metric: RIP_METRIC_INFINITY,
      }],
    };
  }

  private sendRequest(): void {
    const request = this.wholeTableRequest();

    for (const portName of this.callbacks.getPortNames()) {
      if (!this.isRIPInterface(portName)) continue;
      if (this.isPassiveInterface(portName)) continue;
      this.sendPacket(portName, request);
    }
  }

  /**
   * RFC 2453 §3.10.1 — a link that goes down changes the metric of every
   * route that used it, so the router poisons them at once instead of
   * waiting for its neighbours to time them out.
   */
  onInterfaceDown(iface: string, network?: IPAddress, mask?: SubnetMask): void {
    this.clockBinding.follow();
    if (!this.running) return;
    for (const [key, state] of [...this.routes]) {
      if (state.learnedOnIface === iface && !state.garbageCollect) {
        this.invalidateRoute(key, state);
      }
    }
    if (network && mask) {
      this.pendingTriggered.set(`${network}/${mask.toCIDR()}`, {
        network, mask, nextHop: new IPAddress('0.0.0.0'), iface,
        type: 'rip', ad: this.preference(), metric: RIP_METRIC_INFINITY,
      });
    }
    this.flushTriggeredUpdates();
  }

  private sendPeriodicUpdate(): void {
    if (!this.running) return;

    for (const portName of this.callbacks.getPortNames()) {
      if (!this.isRIPInterface(portName)) continue;
      if (this.isPassiveInterface(portName)) continue;
      this.sendUpdate(portName);
    }
  }

  private coveredByNetworkStatement(network: IPAddress): boolean {
    const netInt = network.toUint32();
    for (const stmt of this.config.networks) {
      const cfgNetInt = stmt.network.toUint32() & stmt.mask.toUint32();
      if ((netInt & stmt.mask.toUint32()) === cfgNetInt) return true;
    }
    return false;
  }

  private originatesDefault(): boolean { return this.config.defaultInformationOriginate && this.callbacks.originatesDefault?.() !== false; }

  private withheld(outIface: string, route: { readonly network: IPAddress; readonly mask: SubnetMask; readonly type?: string }): boolean {
    return this.callbacks.permitsRoute?.('out', outIface, route.network, route.mask, route.type ?? 'rip') === false;
  }

  private withOffset(direction: 'in' | 'out', iface: string, { network, mask }: { readonly network: IPAddress; readonly mask: SubnetMask }, metric: number): number {
    return Math.min(metric + (this.callbacks.metricOffset?.(direction, iface, network, mask) ?? 0), RIP_METRIC_INFINITY);
  }

  private advertisableMetric(
    route: { network: IPAddress; mask: SubnetMask; type: string; metric: number },
  ): number | null {
    const isDefaultPrefix = route.network.toUint32() === 0;
    if (isDefaultPrefix) {
      return this.originatesDefault() ? 1 : null;
    }
    switch (route.type) {
      case 'rip':
        return route.metric >= RIP_METRIC_INFINITY
          ? null : this.advertisedLearnedMetric(route.metric);
      case 'connected': {
        if (this.coveredByNetworkStatement(route.network)) return 1;
        const redist = this.config.redistribute.get('connected');
        if (redist?.seed !== undefined) return redist.seed(route);
        if (!redist || this.redistributionDenied(redist.routePolicy, route)) return null;
        return Math.min(redist.metric ?? 1, RIP_METRIC_INFINITY);
      }
      case 'static': {
        const redist = this.config.redistribute.get('static');
        if (redist?.seed !== undefined) return redist.seed(route);
        if (!redist || this.redistributionDenied(redist.routePolicy, route)) return null;
        return Math.min(redist.metric ?? 1, RIP_METRIC_INFINITY);
      }
      case 'ospf':
      case 'eigrp':
      case 'bgp': {
        const redist = this.config.redistribute.get(route.type);
        if (redist?.seed !== undefined) return redist.seed(route);
        if (!redist || this.redistributionDenied(redist.routePolicy, route)) return null;
        const metric = redist.metric ?? this.config.defaultMetric;
        return metric === null || metric === undefined
          ? null : Math.min(metric, RIP_METRIC_INFINITY);
      }
      default:
        return null;
    }
  }

  private advertisedLearnedMetric(metric: number): number {
    return Math.min(metric + (this.config.addsHopOnReceipt ? 0 : 1), RIP_METRIC_INFINITY);
  }

  private redistributionDenied(
    routePolicy: string | undefined,
    route: { network: IPAddress; mask: SubnetMask },
  ): boolean {
    if (!routePolicy || !this.callbacks.evaluateRoutePolicy) return false;
    return this.callbacks.evaluateRoutePolicy(routePolicy, route.network, route.mask) === 'deny';
  }

  /** Le reglage de l'interface s'il existe, celui du processus sinon. */
  splitHorizonOn(iface: string): boolean {
    return this.config.splitHorizonByInterface.get(iface) ?? this.config.splitHorizon;
  }

  setInterfaceSplitHorizon(iface: string, on: boolean | null): void {
    if (on === null) this.config.splitHorizonByInterface.delete(iface);
    else this.config.splitHorizonByInterface.set(iface, on);
  }

  private isWholeTableRequest(ripPkt: RIPPacket): boolean {
    return ripPkt.entries.length === 1
      && ripPkt.entries[0].afi === 0
      && ripPkt.entries[0].metric === RIP_METRIC_INFINITY;
  }

  /**
   * RFC 2453 §3.9.1 — une demande portant des entrées précises est
   * servie telle quelle, SANS horizon partagé : elle sert au diagnostic
   * et doit dire ce que la table contient vraiment.
   */
  private answerSpecificEntries(inPort: string, srcIP: IPAddress, request: RIPPacket): void {
    const table = this.callbacks.getRoutingTable();
    const entries: RIPRouteEntry[] = request.entries.map((asked) => {
      const found = table.find((r) =>
        r.network.toString() === asked.ipAddress.toString()
        && r.mask.toCIDR() === asked.subnetMask.toCIDR());
      const metric = found ? this.advertisableMetric(found) : null;
      return { ...asked, metric: metric ?? RIP_METRIC_INFINITY };
    });
    this.sendPacket(inPort, {
      type: 'rip', command: 2, version: this.ripVersion(), entries,
    }, srcIP);
  }

  private tableEntries(outIface: string): RIPRouteEntry[] {
    const entries: RIPRouteEntry[] = [];
    const routingTable = this.callbacks.getRoutingTable();

    for (const route of routingTable) {
      if (route.iface && this.callbacks.isInterfaceUsable?.(route.iface) === false) continue;
      const metric = this.advertisableMetric(route);
      if (metric === null || this.withheld(outIface, route)) continue;

      if (this.splitHorizonOn(outIface) && route.iface === outIface) {
        if (this.config.poisonedReverse && route.type === 'rip') {
          entries.push(this.routeToRIPEntry(route, RIP_METRIC_INFINITY));
        }
        continue;
      }

      entries.push(this.routeToRIPEntry(route, this.withOffset('out', outIface, route, metric)));
    }

    // IOS `default-information originate` generates 0.0.0.0/0 by itself:
    // it does not require a default route to already sit in the RIB.
    if (this.originatesDefault()
      && !entries.some((e) => e.ipAddress.toUint32() === 0)) {
      entries.push({
        afi: 2,
        routeTag: 0,
        ipAddress: new IPAddress('0.0.0.0'),
        subnetMask: new SubnetMask('0.0.0.0'),
        nextHop: new IPAddress('0.0.0.0'),
        metric: 1,
      });
    }

    return entries;
  }

  private sendResponses(outIface: string, entries: readonly RIPRouteEntry[], destIP?: IPAddress): void {
    for (const version of versionList(this.sendVersionsFor(outIface))) {
      const outgoing = this.entriesInVersion(version, outIface, entries);
      for (let i = 0; i < outgoing.length; i += RIP_MAX_ENTRIES_PER_MESSAGE) {
        this.sendPacketInVersion(version, outIface, {
          type: 'rip', command: 2, version, entries: outgoing.slice(i, i + RIP_MAX_ENTRIES_PER_MESSAGE),
        }, destIP);
      }
    }
  }

  private entriesInVersion(version: RIPVersion, outIface: string, entries: readonly RIPRouteEntry[]): RIPRouteEntry[] {
    const summarizes = version === 1 || this.config.autoSummary;
    const local = this.callbacks.getPortIP(outIface);
    if (!summarizes || local === null) return [...entries];
    const localMajor = majorNetworkOf(local);
    const localLength = this.callbacks.getPortMask(outIface)?.toCIDR();
    const kept: RIPRouteEntry[] = [];
    const majors = new Map<string, IPAddress>();
    for (const entry of entries) {
      const length = entry.subnetMask.toCIDR();
      const classful = classfulMaskOf(entry.ipAddress).toCIDR();
      const major = majorNetworkOf(entry.ipAddress);
      if (entry.ipAddress.toUint32() === 0 || length === classful) kept.push(entry);
      else if (length < classful) { if (version === 2) kept.push(entry); }
      else if (!major.equals(localMajor)) majors.set(major.toString(), major);
      else if (version === 2 || length === localLength || length === HOST_PREFIX_LENGTH) kept.push(entry);
    }
    const table = majors.size === 0 ? [] : this.tableEntries(outIface);
    for (const major of majors.values()) {
      if (kept.some((entry) => entry.ipAddress.equals(major))) continue;
      const metricsIn = (listed: readonly RIPRouteEntry[]): number[] =>
        listed.filter((entry) => majorNetworkOf(entry.ipAddress).equals(major)).map((entry) => entry.metric);
      const standing = metricsIn(table);
      kept.push(this.routeToRIPEntry({ network: major, mask: classfulMaskOf(major) }, Math.min(...(standing.length > 0 ? standing : metricsIn(entries)))));
    }
    return version === 1 ? kept.map((entry) => ({ ...entry, subnetMask: UNSPECIFIED_MASK })) : kept;
  }

  private withInferredMask(inPort: string, entry: RIPRouteEntry): RIPRouteEntry {
    const local = this.callbacks.getPortIP(inPort);
    const localMask = this.callbacks.getPortMask(inPort);
    const { ipAddress } = entry;
    const classful = classfulMaskOf(ipAddress);
    const covers = (mask: SubnetMask): boolean => ipAddress.networkAddress(mask).equals(ipAddress);
    if (ipAddress.toUint32() === 0) return { ...entry, subnetMask: UNSPECIFIED_MASK };
    if (covers(classful)) return { ...entry, subnetMask: classful };
    const shared = local !== null && localMask !== null && majorNetworkOf(local).equals(majorNetworkOf(ipAddress)) && covers(localMask);
    return { ...entry, subnetMask: shared ? localMask : SubnetMask.fromCIDR(HOST_PREFIX_LENGTH) };
  }

  private sendUpdate(outIface: string, destIP?: IPAddress): void {
    const entries = this.tableEntries(outIface);
    this.sendResponses(outIface, entries, destIP);
    this.updatesSent++;
    this.getBus().publish({
      topic: 'rip.update.sent',
      payload: {
        ...this.deviceRef(),
        iface: outIface,
        routeCount: entries.length,
        destIp: this.destinationIp(outIface).toString(),
        triggered: false,
      },
    });
  }

  // ── Triggered updates (RFC 2453 §3.10.1) ───────────────────────────
  //
  // Route changes are coalesced and flushed after a random 1–5 s delay
  // so a cascade of changes produces ONE batched update per interface
  // instead of an update storm.

  private readonly pendingTriggered = new Map<string, RIPRouteEntry_RIB>();
  private triggeredTimer: symbol | null = null;

  private scheduleTriggeredUpdate(changedRoute: RIPRouteEntry_RIB): void {
    if (!this.running) return;
    const key = `${changedRoute.network}/${changedRoute.mask.toCIDR()}`;
    this.pendingTriggered.set(key, changedRoute);
    if (this.triggeredTimer) return;            // window already armed
    const span = RIP_TIMERS.TRIGGERED_DELAY_MAX_MS
      - RIP_TIMERS.TRIGGERED_DELAY_MIN_MS;
    const delay = RIP_TIMERS.TRIGGERED_DELAY_MIN_MS + Math.random() * span;
    this.triggeredTimer = this.timers.setTimeout(
      () => this.flushTriggeredUpdates(), delay);
  }

  private flushTriggeredUpdates(): void {
    this.triggeredTimer = null;
    const changed = [...this.pendingTriggered.values()];
    this.pendingTriggered.clear();
    if (!this.running || changed.length === 0) return;

    let totalEntries = 0;
    for (const portName of this.callbacks.getPortNames()) {
      if (!this.isRIPInterface(portName)) continue;
      if (this.isPassiveInterface(portName)) continue;
      const entries: RIPRouteEntry[] = [];
      for (const route of changed) {
        if (this.withheld(portName, route)) continue;
        if (this.splitHorizonOn(portName) && route.iface === portName) {
          if (this.config.poisonedReverse) {
            entries.push(this.routeToRIPEntry(route, RIP_METRIC_INFINITY));
          }
          continue;
        }
        entries.push(this.routeToRIPEntry(route, this.withOffset('out', portName, route, this.advertisedLearnedMetric(route.metric))));
      }
      this.sendResponses(portName, entries);
      totalEntries += entries.length;
    }
    if (totalEntries > 0) {
      this.updatesSent++;
      this.getBus().publish({
        topic: 'rip.update.sent',
        payload: {
          ...this.deviceRef(),
          iface: '*',
          routeCount: totalEntries,
          destIp: this.destinationForVersion(this.ripVersion()).toString(),
          triggered: true,
        },
      });
    }
  }

  private routeToRIPEntry(
    route: { network: IPAddress; mask: SubnetMask },
    metric: number,
  ): RIPRouteEntry {
    return {
      afi: 2,
      routeTag: 0,
      ipAddress: route.network,
      subnetMask: route.mask,
      nextHop: new IPAddress('0.0.0.0'),
      metric,
    };
  }

  /** RIPv2 multicasts to 224.0.0.9; RIPv1 broadcasts (RFC 2453 §4.3). */
  private destinationForVersion(version: 1 | 2): IPAddress {
    return version === 2
      ? new IPAddress(RIP_V2_MULTICAST_IP)
      : new IPAddress('255.255.255.255');
  }

  private destinationIp(outIface: string): IPAddress {
    return this.destinationForVersion(versionList(this.sendVersionsFor(outIface)).at(-1)!);
  }

  private sendPacket(outIface: string, packet: RIPPacket, destIP?: IPAddress): void {
    for (const version of versionList(this.sendVersionsFor(outIface))) this.sendPacketInVersion(version, outIface, packet, destIP);
  }

  private sendPacketInVersion(version: RIPVersion, outIface: string, packet: RIPPacket, destIP?: IPAddress): void {
    const myIP = this.callbacks.getPortIP(outIface);
    if (!myIP) return;

    let ripPkt: RIPPacket = { ...packet, version };

    const auth = version === 1 ? null : this.callbacks.getInterfaceAuth?.(outIface) ?? null;
    if (auth) {
      if (!auth.key) return;
      ripPkt = { ...ripPkt, auth: { keyId: auth.keyId, digest: ripAuthDigest(auth) } };
    }

    const ripSize = 4 + ripPkt.entries.length * 20 + (ripPkt.auth ? 20 : 0);

    const destination = destIP ?? this.destinationForVersion(version);
    const ipPkt = buildUdpOverIpv4(myIP, {
      destination,
      destinationPort: UDP_PORT_RIP, sourcePort: UDP_PORT_RIP,
      payload: ripPkt, payloadBytes: ripSize,
      source: myIP, ttl: 1,
    });

    // RFC 2453 §3.9.1 — la réponse à une demande retourne à celui qui l'a
    // posée, en unicast : elle emprunte donc la résolution d'adresse
    // ordinaire au lieu du groupe.
    if (destIP) {
      this.callbacks.sendIpv4ArpAware(outIface, ipPkt, destIP);
    } else {
      const groupMac = linkDestinationFor(destination);
      if (!groupMac) return;
      this.callbacks.sendFrame(outIface, {
        srcMAC: this.callbacks.getPortMAC(outIface),
        dstMAC: groupMac,
        etherType: ETHERTYPE_IPV4,
        payload: ipPkt,
      });
    }

    Logger.debug(this.equipmentId, 'rip:send',
      `${this.hostname}: RIP ${ripPkt.command === 1 ? 'Request' : 'Response'} sent on ${outIface} `
      + `to ${destination} (${ripPkt.entries.length} entries)`);
  }

  private processRouteEntry(inPort: string, srcIP: IPAddress, entry: RIPRouteEntry): void {
    if (entry.afi !== 2 && entry.afi !== 0) return;
    if (entry.metric < 1 || entry.metric > RIP_METRIC_INFINITY) return;

    if (this.callbacks.permitsRoute?.('in', inPort, entry.ipAddress, entry.subnetMask) === false) return;
    const newMetric = this.withOffset('in', inPort, { network: entry.ipAddress, mask: entry.subnetMask }, Math.min(entry.metric + (this.config.addsHopOnReceipt ? 1 : 0), RIP_METRIC_INFINITY));
    const key = `${entry.ipAddress}/${entry.subnetMask.toCIDR()}`;
    const existing = this.routes.get(key);

    // Don't install routes for own connected networks
    for (const route of this.callbacks.getRoutingTable()) {
      if (route.type === 'connected' &&
          route.network.equals(entry.ipAddress) &&
          route.mask.toCIDR() === entry.subnetMask.toCIDR()) {
        return;
      }
    }

    if (!existing) {
      if (newMetric < RIP_METRIC_INFINITY) {
        this.installRoute(key, entry, newMetric, srcIP, inPort);
      }
      return;
    }

    if (existing.learnedFrom === srcIP.toString()) {
      if (newMetric >= RIP_METRIC_INFINITY) {
        this.invalidateRoute(key, existing);
      } else {
        const metricChanged = existing.route.metric !== newMetric;
        existing.route.metric = newMetric;
        existing.lastUpdate = this.clock();
        existing.garbageCollect = false;
        this.resetTimeout(existing);
        this.callbacks.updateRoute(existing.route.network, existing.route.mask, existing.route);
        // RFC 2453 §3.10.1 — metric changes trigger an update.
        if (metricChanged) this.scheduleTriggeredUpdate(existing.route);
      }
    } else {
      if (newMetric < existing.route.metric) {
        if (existing.timeoutTimer) this.timers.clear(existing.timeoutTimer);
        if (existing.gcTimer) this.timers.clear(existing.gcTimer);
        this.getBus().publish({
          topic: 'rip.route.updated',
          payload: {
            ...this.deviceRef(),
            network: entry.ipAddress.toString(),
            mask: entry.subnetMask.toString(),
            oldMetric: existing.route.metric,
            newMetric,
            nextHop: srcIP.toString(),
            iface: inPort,
          },
        });
        this.callbacks.removeRoute(entry.ipAddress, entry.subnetMask);
        this.installRoute(key, entry, newMetric, srcIP, inPort);
      }
    }
  }

  private installRoute(key: string, entry: RIPRouteEntry, metric: number, srcIP: IPAddress, inPort: string): void {
    const route: RIPRouteEntry_RIB = {
      network: entry.ipAddress,
      mask: entry.subnetMask,
      nextHop: srcIP,
      iface: inPort,
      type: 'rip',
      ad: this.preference(),
      metric,
    };

    this.callbacks.installRoute(route);

    const state: RIPRouteState = {
      route,
      lastUpdate: this.clock(),
      learnedFrom: srcIP.toString(),
      learnedOnIface: inPort,
      garbageCollect: false,
      timeoutTimer: null,
      gcTimer: null,
    };
    this.routes.set(key, state);
    this.resetTimeout(state);
    this.routesAddedCount++;
    // RFC 2453 §3.10.1 — new routes trigger an update.
    this.scheduleTriggeredUpdate(route);

    Logger.info(this.equipmentId, 'rip:route-learned',
      `${this.hostname}: RIP learned ${key} via ${srcIP} metric ${metric}`);

    this.getBus().publish({
      topic: 'rip.route.added',
      payload: {
        ...this.deviceRef(),
        network: entry.ipAddress.toString(),
        mask: entry.subnetMask.toString(),
        nextHop: srcIP.toString(),
        iface: inPort,
        metric,
        learnedFrom: srcIP.toString(),
      },
    });
  }

  private invalidateRoute(key: string, state: RIPRouteState): void {
    // RFC 2453 §3.9.2 — a further metric-16 update for a route already
    // being collected must NOT restart the garbage-collection timer,
    // otherwise the neighbours' poison keeps the route alive for ever.
    if (state.garbageCollect) return;
    state.route.metric = RIP_METRIC_INFINITY;
    state.garbageCollect = true;
    state.lastUpdate = this.clock();

    if (state.timeoutTimer) {
      this.timers.clear(state.timeoutTimer);
      state.timeoutTimer = null;
    }

    this.callbacks.updateRoute(state.route.network, state.route.mask, state.route);
    this.scheduleTriggeredUpdate(state.route);

    this.armRouteTimer(state);

    Logger.info(this.equipmentId, 'rip:route-invalidated',
      `${this.hostname}: RIP route ${key} invalidated (metric=16)`);

    this.getBus().publish({
      topic: 'rip.route.timed-out',
      payload: {
        ...this.deviceRef(),
        network: state.route.network.toString(),
        mask: state.route.mask.toString(),
      },
    });
  }

  private garbageCollect(key: string): void {
    const state = this.routes.get(key);
    if (!state) return;

    if (state.timeoutTimer) this.timers.clear(state.timeoutTimer);
    if (state.gcTimer) this.timers.clear(state.gcTimer);

    this.routes.delete(key);
    this.callbacks.removeRoute(state.route.network, state.route.mask);
    this.routesRemovedCount++;

    Logger.info(this.equipmentId, 'rip:route-gc',
      `${this.hostname}: RIP route ${key} garbage-collected`);

    this.getBus().publish({
      topic: 'rip.route.removed',
      payload: {
        ...this.deviceRef(),
        network: state.route.network.toString(),
        mask: state.route.mask.toString(),
        reason: 'gc',
      },
    });
  }

  private resetTimeout(state: RIPRouteState): void {
    if (state.timeoutTimer) this.timers.clear(state.timeoutTimer);
    if (state.gcTimer) {
      this.timers.clear(state.gcTimer);
      state.gcTimer = null;
    }

    this.armRouteTimer(state);
  }
}
