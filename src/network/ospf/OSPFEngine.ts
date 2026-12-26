/**
 * OSPFEngine - OSPF v2 (RFC 2328) Protocol Engine
 *
 * Implements the core OSPF protocol logic:
 *   - Neighbor discovery via Hello protocol (§9)
 *   - Neighbor state machine (§10.1)
 *   - DR/BDR election (§9.4)
 *   - Database synchronization (DD/LSR/LSU/LSAck)
 *   - LSA origination and flooding (§12, §13)
 *   - SPF calculation using Dijkstra (§16)
 *   - Route table computation
 *
 * This engine is instantiated per-router and manages all OSPF
 * interfaces, neighbors, and the LSDB for that router.
 */

import {
  OSPFConfig, OSPFInterface, OSPFNeighbor, OSPFNeighborState, OSPFNeighborEvent,
  OSPFInterfaceOptions, OSPFInterfaceState, OSPFArea, OSPFAreaRange, OSPFAreaType, OSPFNetworkType, OSPFPacketStats,
  OSPFLsuRetransmission,
  LSA, LSAHeader, LSAType, RouterLSA, NetworkLSA, SummaryLSA, ASBRSummaryLSA,
  ExternalLSA, NSSAExternalLSA,
  RouterLSALink, RouterLinkType,
  LSDB, LSDBKey, makeLSDBKey, createEmptyLSDB,
  OSPFPacket, OSPFHelloPacket, OSPFDDPacket, OSPFLSUpdatePacket, OSPFLSAckPacket,
  OSPFLSRequestPacket,
  SPFVertex, OSPFRouteEntry, OSPFRouteType,
  DD_FLAG_INIT, DD_FLAG_MORE, DD_FLAG_MASTER,
  OSPF_DEFAULT_HELLO_INTERVAL, OSPF_DEFAULT_DEAD_INTERVAL,
  OSPF_DEFAULT_RETRANSMIT_INTERVAL, OSPF_DEFAULT_TRANSMIT_DELAY,
  OSPF_MAX_AGE, OSPF_LS_REFRESH_TIME, OSPF_MIN_LS_INTERVAL, OSPF_MIN_LS_ARRIVAL,
  OSPF_INITIAL_SEQUENCE_NUMBER, OSPF_MAX_SEQUENCE_NUMBER,
  OSPF_BACKBONE_AREA, OSPF_ALL_SPF_ROUTERS, OSPF_ALL_DR_ROUTERS,
  areasEqual, isBackboneAreaId,
  OSPF_AD_INTRA_AREA, OSPF_AD_INTER_AREA, OSPF_AD_EXTERNAL,
  OSPF_INFINITY_METRIC,
  OSPF_VERSION_2,
  createDefaultOSPFConfig,
  adjacencyChangeIsLogged,
  adjacencyChangeText,
  OSPF_ROUTER_ID_ABSENT,
} from './types';
import type { IProtocolEngine } from '../core/interfaces';
import { IPAddress } from '../core/types';
import { Logger } from '../core/Logger';
import { OSPF_CONSTANTS } from '../core/constants';
import { ipToUint32, networkAddress, inSameSubnet, wildcardMatches } from '../core/ip';
import { type IEventBus } from '@/events/EventBus';
import { BusHolder } from '@/events/BusHolder';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import {
  OspfSignalStore,
  makeReadonlyObservables,
  projectNeighbors,
  projectInterfaces,
  projectLsdbSummary,
  projectRoutes,
  projectRuntime,
  lsaHeaderOf,
  type OspfObservables,
  type OspfNeighborVM,
  type OspfInterfaceVM,
  type OspfLSDBSummaryVM,
} from './observables';
import { signOspfPacket, ospfDigestMatches } from './OspfCryptographicAuth';
import {
  computeOSPFLSAChecksum as _computeOSPFLSAChecksum,
  verifyOSPFLSAChecksum as _verifyOSPFLSAChecksum,
} from './checksum';
import {
  SignalRefreshActor,
  SpfActor,
  RouterLsaActor,
  LsaRefreshActor,
  NetworkLsaActor,
  RoutingTableSyncActor,
  HelloActor,
  RetransmitActor,
} from './actors';

// Re-export so external callers (and the OSPFv3 engine) keep importing
// the checksum helpers from `OSPFEngine`.
export const computeOSPFLSAChecksum = _computeOSPFLSAChecksum;
export const verifyOSPFLSAChecksum = _verifyOSPFLSAChecksum;

// ─── LSA Checksum: Fletcher-16 (RFC 2328 Appendix C.1) ─────────────
//
// The checksum implementation lives in `./checksum.ts`. The helpers
// kept here below are private utilities used by other parts of the
// engine (none currently — kept for future use).

// ─── Callback type for sending packets ─────────────────────────────

export type OSPFSendCallback = (
  iface: string,
  packet: OSPFPacket,
  destIP: string,
) => void;

function lsaContents(lsa: LSA): string {
  const { lsAge: _age, lsSequenceNumber: _sequence, checksum: _checksum, ...contents } = lsa;
  return JSON.stringify(contents);
}

const FLOODING_STATES: ReadonlySet<OSPFNeighborState> = new Set<OSPFNeighborState>(['Exchange', 'Loading', 'Full']);

export interface RedistributedRoute {
  readonly network: string;
  readonly mask: string;
  readonly metric: number;
  readonly metricType: 1 | 2;
}

function redistributedPrefixKey(network: string, mask: string): string {
  return `${network}/${mask}`;
}

function sameLsa(a: LSAHeader, b: LSAHeader): boolean {
  return a.lsType === b.lsType && a.linkStateId === b.linkStateId && a.advertisingRouter === b.advertisingRouter;
}

// ─── OSPF Engine ────────────────────────────────────────────────────

export class OSPFEngine implements IProtocolEngine {
  private config: OSPFConfig;
  private lsdb: LSDB;
  private interfaces: Map<string, OSPFInterface> = new Map();
  private ospfRoutes: OSPFRouteEntry[] = [];
  private sendCallback: OSPFSendCallback | null = null;
  private running = false;

  private readonly lastSequence = new Map<LSDBKey, number>();
  private readonly lastOriginationAt = new Map<LSDBKey, number>();
  private readonly deferredOriginations = new Map<LSDBKey, { areaId: string; lsa: LSA; timer: symbol }>();
  private readonly redistributedPrefixes = new Map<string, { network: string; mask: string }>();

  /** LSA aging timer (fires every 1 second). TimerSet token. */
  private lsAgeTimer: symbol | null = null;

  /** MinLSArrival: last install timestamp (ms) per LSA key, for received LSAs */
  private lsArrivalTimes: Map<string, number> = new Map();

  /** Reentrancy guard: prevents recursive sendLSRequest inside processLSUpdate */
  private insideProcessLSUpdate = false;

  /**
   * Batch-reconvergence mode. When the topology integration drives a whole
   * domain to convergence in a single synchronous pass, no simulated time
   * elapses between LSA originations and receptions. The wall-clock pacing
   * rules MinLSInterval (§12.4, flood side) and MinLSArrival (§13 step 5b,
   * receive side) must therefore be relaxed so a newer LSA instance can still
   * supersede a stale copy on the wire. Set/cleared by the integration around
   * the origination + re-flood phase.
   */
  private batchConvergence = false;

  /** Toggle batch-reconvergence pacing relaxation (see {@link batchConvergence}). */
  setBatchConvergence(on: boolean): void { this.batchConvergence = on; }

  /** SPF throttle — configurable via setThrottleSPF() */
  private spfThrottleInitial: number = OSPF_CONSTANTS.SPF_THROTTLE_INITIAL_MS;
  private spfThrottleHold: number = OSPF_CONSTANTS.SPF_THROTTLE_HOLD_MS;
  private spfThrottleMax: number = OSPF_CONSTANTS.SPF_THROTTLE_MAX_MS;
  private spfCurrentHold: number = OSPF_CONSTANTS.SPF_THROTTLE_HOLD_MS;
  private spfLastRunAt = 0;            // timestamp (ms) when SPF last ran

  /** SPF scheduling — TimerSet token. */
  private spfTimer: symbol | null = null;
  private spfPending = false;

  /** Partial SPF: cached SPF trees per area (skip Dijkstra when only leaves change) */
  private spfTreeCache: Map<string, Map<string, SPFVertex>> = new Map();
  /** Whether the pending SPF must be a full Dijkstra run (true) or just a partial re-scan */
  private spfNeedsFullRun = true;
  /** Type of the last completed SPF run (used by tests) */
  private lastSPFType: 'full' | 'partial' | null = null;
  /** Guard: true while SPF/partial-SPF is executing; prevents re-entrant scheduling */
  private spfRunning = false;

  /** Total number of SPF runs performed */
  private spfRunCount = 0;
  private readonly spfRunsByArea = new Map<string, number>();
  private lastSpfAt: number | null = null;
  private lsaOriginatedCount = 0;
  private lsaReceivedCount = 0;
  private cryptoSequence = 0;

  /** Total number of neighbor state changes logged */
  private neighborChangeCount = 0;

  private packetStats: OSPFPacketStats = {
    rxHello: 0, txHello: 0,
    rxDBD: 0, txDBD: 0,
    rxLSR: 0, txLSR: 0,
    rxLSU: 0, txLSU: 0,
    rxLSAck: 0, txLSAck: 0,
    rxChecksumErrors: 0,
    lastReset: this.now(),
  };

  getPacketStats(): Readonly<OSPFPacketStats> { return { ...this.packetStats }; }

  resetPacketStats(): void {
    this.packetStats = {
      rxHello: 0, txHello: 0,
      rxDBD: 0, txDBD: 0,
      rxLSR: 0, txLSR: 0,
      rxLSU: 0, txLSU: 0,
      rxLSAck: 0, txLSAck: 0,
      rxChecksumErrors: 0,
      lastReset: this.now(),
    };
  }

  /** Whether to log adjacency changes */
  logAdjacencyChanges = false;

  /** Event log for adjacency changes */
  private eventLog: string[] = [];

  /** Virtual links: keyed by peer Router ID */
  private virtualLinks: Map<string, {
    transitAreaId: string;
    peerRouterId: string;
    iface: OSPFInterface;
  }> = new Map();

  // ─── Reactive plumbing (Phase 4b2) ──────────────────────────────────
  /** Optional bus override. Falls back to the singleton when null. */
  private readonly busHolder = new BusHolder();
  /** Optional scheduler override. Falls back to the singleton when null. */
  private schedulerOverride: IScheduler | null = null;
  /** Optional device id, populated when the engine is attached to an Equipment. */
  private deviceId: string | undefined = undefined;
  /** Owns every scheduled timer so swapping schedulers can never leak one. */
  private readonly timers: TimerSet = new TimerSet(() => this.getScheduler());
  /** Engine-private writable signal store. Read-only view exposed via `observables`. */
  private readonly signalStore = new OspfSignalStore();
  /** Read-only observables (neighbors, interfaces, LSDB summary, routes, runtime). */
  readonly observables: OspfObservables = makeReadonlyObservables(this.signalStore);
  /** Bus actors that drive the reactive side effects (signal refresh, SPF
   *  scheduling, Router-LSA re-origination). Allocated in `start()` and
   *  torn down in `shutdown()`. The engine itself only emits events; these
   *  actors react. */
  private signalRefreshActor: SignalRefreshActor | null = null;
  private spfActor: SpfActor | null = null;
  private routerLsaActor: RouterLsaActor | null = null;
  private lsaRefreshActor: LsaRefreshActor | null = null;
  private networkLsaActor: NetworkLsaActor | null = null;
  private helloActor: HelloActor | null = null;
  private retransmitActor: RetransmitActor | null = null;
  /** Public outbound integration hook. Use `routingTableSync.onRoutes(...)`
   *  to subscribe an install callback that receives every recomputed
   *  routing table. Allocated by `attachActors()`. */
  routingTableSync: RoutingTableSyncActor | null = null;

  constructor(processId: number = 1) {
    this.config = createDefaultOSPFConfig(processId);
    this.lsdb = createEmptyLSDB();
    // Wire reactive actors at construction so that even tests that
    // exercise installLSA / tickLSAge / drElection without calling
    // start() benefit from the reactive flow.
    this.attachActors();
  }

  /**
   * Allocate the actor instances (idempotent) and start their
   * subscriptions. Called automatically in the constructor and after
   * `setEventBus()` to re-bind onto the new bus.
   */
  private attachActors(): void {
    // Capture installers attached to the previous routingTableSync so
    // that swapping the bus does not lose downstream consumers.
    const oldInstallers = this.routingTableSync
      ? this.captureInstallers(this.routingTableSync)
      : [];

    if (this.signalRefreshActor) this.signalRefreshActor.stop();
    if (this.spfActor) this.spfActor.stop();
    if (this.routerLsaActor) this.routerLsaActor.stop();
    if (this.lsaRefreshActor) this.lsaRefreshActor.stop();
    if (this.networkLsaActor) this.networkLsaActor.stop();
    if (this.routingTableSync) this.routingTableSync.stop();
    if (this.helloActor) this.helloActor.stop();
    if (this.retransmitActor) this.retransmitActor.stop();

    const bus = this.getBus();
    this.signalRefreshActor = new SignalRefreshActor(bus, this);
    this.spfActor = new SpfActor(bus, this);
    this.routerLsaActor = new RouterLsaActor(bus, this);
    this.lsaRefreshActor = new LsaRefreshActor(bus, this);
    this.networkLsaActor = new NetworkLsaActor(bus, this);
    this.routingTableSync = new RoutingTableSyncActor(bus, this);
    this.helloActor = new HelloActor(bus, this);
    this.retransmitActor = new RetransmitActor(bus, this);

    this.signalRefreshActor.start();
    this.spfActor.start();
    this.routerLsaActor.start();
    this.lsaRefreshActor.start();
    this.networkLsaActor.start();
    this.routingTableSync.start();
    this.helloActor.start();
    this.retransmitActor.start();

    // Re-attach previously registered route installers.
    for (const installer of oldInstallers) {
      this.routingTableSync.onRoutes(installer);
    }
  }

  /** Best-effort extraction of registered installers, used during a
   *  bus swap so they survive the rebind. */
  private captureInstallers(actor: RoutingTableSyncActor): Array<(routes: ReadonlyArray<OSPFRouteEntry>) => void> {
    // Read from the private set via cast — limited surface, only used
    // during attachActors() which is itself private.
    const set = (actor as unknown as { installers: Set<(routes: ReadonlyArray<OSPFRouteEntry>) => void> }).installers;
    return set ? Array.from(set) : [];
  }

  // ─── Reactive injection ─────────────────────────────────────────────

  /** Inject a custom bus (test-only / multi-topology). The reactive
   *  actors are re-attached to the new bus so the engine remains
   *  fully reactive against whichever bus the caller picks. */
  setEventBus(bus: IEventBus | null): void {
    this.busHolder.set(bus);
    this.attachActors();
  }

  /** Inject a custom scheduler. Must be called before `start()` to ensure
   *  every timer is allocated on the desired scheduler. Switching after
   *  `start()` is supported but only affects timers allocated afterwards;
   *  prior timers remain owned by the previous scheduler via `TimerSet`. */
  setScheduler(scheduler: IScheduler | null): void {
    this.schedulerOverride = scheduler;
  }

  /** Bind the engine to a device id so its events carry the deviceId. */
  setDeviceId(id: string | undefined): void {
    this.deviceId = id;
  }

  private getBus(): IEventBus {
    return this.busHolder.get();
  }

  now(): number { return this.getScheduler().now(); }

  defer(action: () => void, delayMs: number): void {
    this.timers.setTimeout(action, delayMs);
  }

  private getScheduler(): IScheduler {
    return this.schedulerOverride ?? getDefaultScheduler();
  }

  /** Common identity stamped on every `ospf.*` event. */
  private routerRef() {
    return {
      routerId: this.config.routerId,
      processId: this.config.processId,
      deviceId: this.deviceId,
    };
  }

  // ─── Read-model refresh (driven by `SignalRefreshActor`) ──────────
  // The methods below are public-but-internal: they are part of the
  // contract between the engine and its bundled actors. They are
  // prefixed with `_` to signal that user code should never call them
  // directly — the reactive flow does it for you when an event is
  // published.

  /** [actor-API] Refresh the `neighbors` signal in isolation. */
  _refreshNeighborSignal(): void {
    this.rebuildNeighborSignal();
  }

  /** [actor-API] Refresh the `interfaces` signal in isolation. */
  _refreshInterfaceSignal(): void {
    this.rebuildInterfaceSignal();
  }

  /** [actor-API] Refresh both interface- and neighbor-derived signals. */
  _refreshInterfaceNeighborSignals(): void {
    this.rebuildInterfaceSignal();
    this.rebuildNeighborSignal();
  }

  /** [actor-API] Refresh neighbors + interfaces + runtime in one pass. */
  _refreshNeighborInterfaceRuntimeSignals(): void {
    this.rebuildNeighborSignal();
    this.rebuildInterfaceSignal();
    this.updateRuntimeSignal();
  }

  /** [actor-API] Refresh the `lsdbSummary` signal. */
  _refreshLSDBSignal(): void {
    this.rebuildLSDBSignal();
  }

  /** [actor-API] Refresh the `routes` signal. */
  _refreshRoutesSignal(): void {
    this.rebuildRoutesSignal();
  }

  /** [actor-API] Refresh routes + runtime stats after an SPF run. */
  _refreshRoutesAndRuntimeSignals(lastSpfDurationMs: number): void {
    this.rebuildRoutesSignal();
    this.updateRuntimeSignal({ lastSpfDurationMs });
  }

  /** [actor-API] Refresh the `runtime` signal. */
  _refreshRuntimeSignal(): void {
    this.updateRuntimeSignal();
  }

  /** Public read of the interface→area map, consumed by `RouterLsaActor`.
   *  Falls back to the virtual-link table so VL synthetic interfaces
   *  (whose `areaId` is logically the backbone) are correctly resolved. */
  getInterfaceAreaId(ifaceName: string): string | undefined {
    const phys = this.interfaces.get(ifaceName);
    if (phys) return phys.areaId;
    for (const [, vl] of this.virtualLinks) {
      if (vl.iface.name === ifaceName) return vl.iface.areaId;
    }
    return undefined;
  }

  // ─── Read-model refresh ─────────────────────────────────────────────
  // These thin wrappers delegate to the pure projection functions in
  // `observables.ts`. Keeping the engine free of projection logic
  // makes the projections trivially testable in isolation.

  private rebuildNeighborSignal(): void {
    this.signalStore.neighbors.set(projectNeighbors(this.interfaces.values()));
  }

  private rebuildInterfaceSignal(): void {
    this.signalStore.interfaces.set(projectInterfaces(this.interfaces.values()));
  }

  private rebuildLSDBSignal(): void {
    this.signalStore.lsdbSummary.set(projectLsdbSummary(this.lsdb));
  }

  private rebuildRoutesSignal(): void {
    this.signalStore.routes.set(projectRoutes(this.ospfRoutes, this.spfLastRunAt));
  }

  private updateRuntimeSignal(extra?: { lastSpfDurationMs?: number }): void {
    const lastSpfDurationMs =
      extra?.lastSpfDurationMs ?? this.signalStore.runtime.get().lastSpfDurationMs;
    this.signalStore.runtime.set(projectRuntime({
      running: this.running,
      spfRuns: this.spfRunCount,
      lastSpfKind: this.lastSPFType,
      lastSpfDurationMs,
      neighborChanges: this.neighborChangeCount,
    }));
  }

  /** Internal helper used to enrich `ospf.lsa.*` events with the LSA header. */
  private headerOf(lsa: LSA): LSAHeader {
    return lsaHeaderOf(lsa);
  }

  // ─── IProtocolEngine ─────────────────────────────────────────

  start(): void {
    if (this.running) return;
    this.running = true;

    // Actors were attached in the constructor (and re-attached on
    // setEventBus). Make sure they are subscribed in case shutdown()
    // tore them down.
    this.signalRefreshActor?.start();
    this.spfActor?.start();
    this.routerLsaActor?.start();
    this.lsaRefreshActor?.start();
    this.networkLsaActor?.start();
    this.routingTableSync?.start();
    this.helloActor?.start();
    this.retransmitActor?.start();

    this.startLSAgeTimer();
    // Announce activation of every configured area at startup. The
    // SignalRefreshActor will see these and refresh the runtime signal.
    const bus = this.getBus();
    for (const [areaId] of this.config.areas) {
      bus.publish({
        topic: 'ospf.area.activated',
        payload: { ...this.routerRef(), areaId },
      });
    }
    // Initial runtime signal — the actor only fires after the first
    // event, so we kick the read-model with a baseline value here.
    this.updateRuntimeSignal();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.shutdown();
  }

  isRunning(): boolean {
    return this.running;
  }

  // ─── Configuration API ─────────────────────────────────────────

  getConfig(): OSPFConfig {
    return this.config;
  }

  getProcessId(): number {
    return this.config.processId;
  }

  /**
   * Set the OSPF Router ID.
   * @throws Error if routerId is '0.0.0.0' (invalid per RFC 2328 §C.1)
   */
  setRouterId(routerId: string): void {
    if (routerId === OSPF_ROUTER_ID_ABSENT) {
      throw new Error('OSPF: Router ID 0.0.0.0 is invalid (RFC 2328 §C.1)');
    }
    this.config.routerId = routerId;
  }

  getRouterId(): string {
    return this.config.routerId;
  }

  setSendCallback(cb: OSPFSendCallback): void {
    this.sendCallback = cb;
  }

  /**
   * Internal egress helper. Publishes `ospf.packet.outgoing` on the bus
   * (for capture / replay / data-plane subscribers) AND invokes the
   * legacy `sendCallback` for backward compatibility. Engine code should
   * call this instead of `this.sendCallback?.(...)` directly.
   */
  private dispatchOutgoing(
    iface: string,
    packet: OSPFPacket,
    destIp: string,
  ): void {
    for (const onTheWire of this.authenticatedCopies(iface, packet)) {
      this.incrementStat(onTheWire.packetType, 'tx');
      this.getBus().publish({
        topic: 'ospf.packet.outgoing',
        payload: { ...this.routerRef(), iface, destIp, packet: onTheWire },
      });
      this.sendCallback?.(iface, onTheWire, destIp);
    }
  }

  private authenticatedCopies(iface: string, packet: OSPFPacket): OSPFPacket[] {
    const ifc = this.interfaces.get(iface);
    const authType = ifc?.authType ?? 0;
    if (!ifc || authType === 0) return [{ ...structuredClone(packet), authType: 0, authKey: undefined }];
    if (authType === 1) return [{ ...structuredClone(packet), authType: 1, authKey: ifc.authKey }];
    const keys = [...(ifc.md5Keys ?? [])].sort(([first], [second]) => second - first);
    if (keys.length === 0) return [];
    const sequence = this.nextCryptoSequence();
    const newestKeyId = keys[0][0];
    const everyNeighborUsesNewest = ifc.neighbors.size > 0
      && [...ifc.neighbors.values()].every((neighbor) => neighbor.authKeyId === newestKeyId);
    return (everyNeighborUsesNewest ? [keys[0]] : keys)
      .map(([keyId, secret]) => signOspfPacket(structuredClone(packet), keyId, secret, sequence));
  }

  private nextCryptoSequence(): number {
    this.cryptoSequence = Math.max(this.cryptoSequence + 1, Math.floor(this.now() / 1000));
    return this.cryptoSequence;
  }

  private authenticationRejection(iface: OSPFInterface, packet: OSPFPacket): string | null {
    const localType = iface.authType ?? 0;
    if (localType !== (packet.authType ?? 0)) return 'type';
    if (localType === 1) return iface.authKey === packet.authKey ? null : 'key';
    if (localType !== 2) return null;
    const secret = iface.md5Keys?.get(packet.authKeyId ?? -1);
    if (secret === undefined) return 'key id';
    if (!ospfDigestMatches(packet, secret)) return 'digest';
    const lastSequence = iface.neighbors.get(packet.routerId)?.authSequence;
    if (lastSequence !== undefined && (packet.authSequence ?? 0) < lastSequence) return 'sequence';
    return null;
  }

  private incrementStat(packetType: number, direction: 'rx' | 'tx'): void {
    const key = direction === 'rx' ? 'rx' : 'tx';
    switch (packetType) {
      case 1: (this.packetStats as unknown as Record<string, number>)[`${key}Hello`]++; break;
      case 2: (this.packetStats as unknown as Record<string, number>)[`${key}DBD`]++; break;
      case 3: (this.packetStats as unknown as Record<string, number>)[`${key}LSR`]++; break;
      case 4: (this.packetStats as unknown as Record<string, number>)[`${key}LSU`]++; break;
      case 5: (this.packetStats as unknown as Record<string, number>)[`${key}LSAck`]++; break;
    }
  }

  /**
   * Internal ingress helper. Publishes `ospf.packet.received` at the
   * top of every `process*` entry so that observers can audit exactly
   * what arrived on the wire, before any parsing or FSM transition.
   */
  private dispatchIncoming(
    iface: string,
    packet: OSPFPacket,
    srcIp: string,
  ): void {
    this.incrementStat(packet.packetType, 'rx');
    this.getBus().publish({
      topic: 'ospf.packet.received',
      payload: { ...this.routerRef(), iface, srcIp, packet },
    });
  }

  /**
   * Re-deliver the stored lastSentDD for a master ExStart neighbor.
   * Called by the Router simulation after all drElections have run, to kick
   * off DD negotiation for pairs where the remote was still in Init/TwoWay
   * when the master first fired startDDExchange (RFC 2328 §10.6 retransmit).
   */
  triggerDDRetransmit(ifaceName: string, neighborRid: string): void {
    const iface = this.interfaces.get(ifaceName);
    if (!iface) return;
    const neighbor = iface.neighbors.get(neighborRid);
    if (!neighbor) return;

    // The legacy "kick the master after DR election" entry path still
    // requires `isMaster` (it mirrors the explicit caller's intent).
    // The reactive retransmit path uses `_executeDDRetransmit` below
    // which handles both master and slave timer-driven retransmits.
    if (neighbor.state !== 'ExStart' || !neighbor.isMaster) return;
    if (!neighbor.lastSentDD) return;
    this.dispatchOutgoing(iface.name, neighbor.lastSentDD, neighbor.ipAddress);
  }

  /**
   * [actor-API] Resend the cached DD packet to a neighbor whose
   * RxmtInterval just elapsed, then re-arm the retransmit timer.
   * Called by `RetransmitActor` in response to `ospf.dd.retransmit-due`.
   */
  _executeDDRetransmit(ifaceName: string, neighborRid: string): void {
    const iface = this.interfaces.get(ifaceName);
    if (!iface) return;
    const neighbor = iface.neighbors.get(neighborRid);
    if (!neighbor) return;
    if (neighbor.state === 'ExStart' && neighbor.lastSentDD) {
      this.dispatchOutgoing(iface.name, neighbor.lastSentDD, neighbor.ipAddress);
      // Re-arm — the timer publishes the same event again at the next
      // RxmtInterval, keeping the retransmit chain reactive.
      this.startDDRetransmitTimer(iface, neighbor);
    }
  }

  /**
   * [actor-API] Resend the LS Request packet to a neighbor whose
   * LSR RxmtInterval just elapsed.
   * Called by `RetransmitActor` in response to `ospf.lsr.retransmit-due`.
   */
  triggerLSRRetransmit(ifaceName: string, neighborRid: string): void {
    const iface = this.interfaces.get(ifaceName);
    if (!iface) return;
    const neighbor = iface.neighbors.get(neighborRid);
    if (!neighbor) return;
    if (neighbor.state === 'Loading' && neighbor.lsRequestList.length > 0) {
      this.sendLSRequest(iface, neighbor);
    }
  }

  triggerLSURetransmit(ifaceName: string, neighborRid: string): void {
    const iface = this.interfaces.get(ifaceName);
    const neighbor = iface?.neighbors.get(neighborRid);
    if (!iface || !neighbor) return;
    neighbor.lsuRetransmitTimer = null;
    if (!FLOODING_STATES.has(neighbor.state) || neighbor.lsRetransmissionList.length === 0) return;
    const lsas = [...neighbor.lsRetransmissionList];
    const resent = neighbor.lsuResent ?? { packets: 0, lastLength: 0, maxLength: 0 };
    neighbor.lsuResent = {
      packets: resent.packets + 1,
      lastLength: lsas.length,
      maxLength: Math.max(resent.maxLength, lsas.length),
    };
    this.dispatchOutgoing(iface.name, {
      type: 'ospf',
      version: OSPF_VERSION_2,
      packetType: 4,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      numLSAs: lsas.length,
      lsas,
    }, neighbor.ipAddress);
    if (neighbor.lsRetransmissionList.length > 0) this.startLSURetransmitTimer(iface, neighbor);
  }

  lsuRetransmissionOf(neighbor: OSPFNeighbor): OSPFLsuRetransmission {
    return {
      packets: 0, lastLength: 0, maxLength: 0,
      ...neighbor.lsuResent,
      queue: neighbor.lsRetransmissionList,
      dueInMs: this.timers.remaining(neighbor.lsuRetransmitTimer),
    };
  }

  /**
   * Add a network statement: "network <network> <wildcard> area <areaId>"
   * This determines which interfaces participate in OSPF.
   */
  addNetwork(network: string, wildcard: string, areaId: string): void {
    const already = this.config.networks.some((n) =>
      n.network === network && n.wildcard === wildcard && areasEqual(n.areaId, areaId));
    if (!already) this.config.networks.push({ network, wildcard, areaId });
    this.ensureArea(areaId);
  }

  removeNetwork(network: string, wildcard: string, areaId: string): void {
    this.config.networks = this.config.networks.filter(
      n => !(n.network === network && n.wildcard === wildcard && areasEqual(n.areaId, areaId))
    );
  }

  setAreaType(areaId: string, type: OSPFAreaType): void {
    this.ensureArea(areaId).type = type;
  }

  setAreaDefaultCost(areaId: string, cost: number): void {
    this.ensureArea(areaId).defaultCost = cost;
  }

  setAreaAuthentication(areaId: string, mode: 'simple' | 'message-digest' | 'null'): void {
    this.ensureArea(areaId).authentication = mode;
  }

  private ensureArea(areaId: string): OSPFArea {
    let area = this.config.areas.get(areaId);
    if (!area) {
      area = {
        areaId,
        type: 'normal',
        interfaces: [],
        isBackbone: isBackboneAreaId(areaId),
      };
      this.config.areas.set(areaId, area);
    }
    if (!this.lsdb.areas.has(areaId)) this.lsdb.areas.set(areaId, new Map());
    return area;
  }

  // ─── Virtual Link Configuration (RFC 2328 §15) ─────────────────

  /**
   * Configure a virtual link through a transit area to a remote backbone endpoint.
   * Cisco: `area <transitAreaId> virtual-link <peerRouterId>`
   * RFC 2328 §15: Transit area must be a non-stub, non-NSSA area.
   */
  addVirtualLink(transitAreaId: string, peerRouterId: string): void {
    const area = this.config.areas.get(transitAreaId);
    if (!area) {
      throw new Error(`Transit area ${transitAreaId} is not configured`);
    }
    if (area.type === 'stub' || area.type === 'totally-stubby') {
      throw new Error(
        `Area ${transitAreaId} is a ${area.type} area and cannot be a virtual link transit area (RFC 2328 §15)`
      );
    }
    if (area.type === 'nssa') {
      throw new Error(
        `Area ${transitAreaId} is an NSSA area and cannot be a virtual link transit area (RFC 2328 §15)`
      );
    }

    const vlIfaceName = `vl-${transitAreaId}-${peerRouterId}`;

    const vlIface: OSPFInterface = {
      name: vlIfaceName,
      ipAddress: '0.0.0.0',       // updated to our transit IP when a transit iface is found
      mask: '255.255.255.255',
      areaId: OSPF_BACKBONE_AREA,  // VL is a backbone link (RFC 2328 §15)
      state: 'PointToPoint',
      networkType: 'point-to-point',
      helloInterval: OSPF_DEFAULT_HELLO_INTERVAL,
      deadInterval: OSPF_DEFAULT_DEAD_INTERVAL,
      retransmitInterval: OSPF_DEFAULT_RETRANSMIT_INTERVAL,
      transmitDelay: OSPF_DEFAULT_TRANSMIT_DELAY,
      priority: 0,                 // VL never participates in DR election
      dr: '0.0.0.0',
      bdr: '0.0.0.0',
      cost: 1,                     // updated from transit area SPF tree after each SPF run
      helloTimer: null,
      waitTimer: null,
      neighbors: new Map(),
      passive: false,
      authType: 0,
      authKey: '',
      mtu: 1500,
      propagationDelayMs: 0,
    };

    this.virtualLinks.set(peerRouterId, { transitAreaId, peerRouterId, iface: vlIface });

    // Ensure backbone area exists (VL is a backbone link)
    if (!this.config.areas.has(OSPF_BACKBONE_AREA)) {
      this.config.areas.set(OSPF_BACKBONE_AREA, {
        areaId: OSPF_BACKBONE_AREA,
        type: 'normal',
        interfaces: [],
        isBackbone: true,
      });
    }
    if (!this.lsdb.areas.has(OSPF_BACKBONE_AREA)) {
      this.lsdb.areas.set(OSPF_BACKBONE_AREA, new Map());
    }
  }

  /**
   * Return all configured virtual links, keyed by peer Router ID.
   */
  getVirtualLinks(): Map<string, { transitAreaId: string; peerRouterId: string; iface: OSPFInterface }> {
    return this.virtualLinks;
  }

  /**
   * Send a VL Hello for the given peer, using the transit area SPF path.
   * This is normally called automatically by the VL hello timer; exposed
   * as public for test inspection.
   */
  sendVLHelloForPeer(peerRouterId: string): void {
    this.sendVLHello(peerRouterId);
  }

  /**
   * Configure NSSA-specific options for an area.
   * Cisco equivalents: `area X nssa no-summary` / `area X nssa default-information-originate`
   * Sets area type to 'nssa' and applies the given options.
   */
  configureNSSA(
    areaId: string,
    options: { noSummary?: boolean; defaultInfoOriginate?: boolean } = {},
  ): void {
    this.setAreaType(areaId, 'nssa');
    const area = this.config.areas.get(areaId)!;
    if (options.noSummary !== undefined) area.nssaNoSummary = options.noSummary;
    if (options.defaultInfoOriginate !== undefined) area.nssaDefaultInfoOriginate = options.defaultInfoOriginate;
  }

  /**
   * Add (or replace) an area range for route summarization at this ABR.
   * Cisco: `area X range <network> <mask> [not-advertise]`
   * RFC 2328 §12.4.3.1
   */
  addAreaRange(areaId: string, network: string, mask: string, advertise = true): void {
    let area = this.config.areas.get(areaId);
    if (!area) {
      area = {
        areaId,
        type: 'normal',
        interfaces: [],
        isBackbone: isBackboneAreaId(areaId),
      };
      this.config.areas.set(areaId, area);
    }
    if (!area.ranges) area.ranges = [];
    // Replace any existing entry with the same network/mask
    area.ranges = area.ranges.filter(r => r.network !== network || r.mask !== mask);
    area.ranges.push({ network, mask, advertise });
  }

  removeAreaRange(areaId: string, network: string, mask: string): void {
    const area = this.config.areas.get(areaId);
    if (!area?.ranges) return;
    area.ranges = area.ranges.filter(r => r.network !== network || r.mask !== mask);
  }

  setPassiveInterface(ifName: string): void {
    this.config.passiveInterfaces.add(ifName);
    const iface = this.interfaces.get(ifName);
    if (iface) {
      iface.passive = true;
      this.timers.clear(iface.helloTimer);
      iface.helloTimer = null;
      for (const neighbor of [...iface.neighbors.values()]) {
        this.neighborEvent(iface, neighbor, 'KillNbr');
      }
      iface.neighbors.clear();
      this.scheduleSPF();
    }
  }

  removePassiveInterface(ifName: string): void {
    this.config.passiveInterfaces.delete(ifName);
    const iface = this.interfaces.get(ifName);
    if (iface?.passive) {
      iface.passive = false;
      if (iface.state !== 'Down') this.restartInterface(iface);
    }
  }

  private restartInterface(iface: OSPFInterface): void {
    for (const [, neighbor] of iface.neighbors) {
      this.neighborEvent(iface, neighbor, 'KillNbr');
    }
    iface.neighbors.clear();
    this.timers.clear(iface.helloTimer);
    iface.helloTimer = null;
    this.timers.clear(iface.waitTimer);
    iface.waitTimer = null;
    iface.dr = '0.0.0.0';
    iface.bdr = '0.0.0.0';
    iface.state = 'Down';
    this.interfaceUp(iface.name);
  }

  isPassiveInterface(ifName: string): boolean {
    return this.config.passiveInterfaces.has(ifName);
  }

  setReferenceBandwidth(mbps: number): void {
    this.config.autoCostReferenceBandwidth = mbps;
    this.config.referenceBandwidth = mbps * 1_000_000;
    for (const iface of this.interfaces.values()) {
      if (iface.costExplicit) continue;
      const bw = OSPFEngine.inferInterfaceBandwidthBps(iface.name);
      iface.cost = bw > 0 ? Math.max(1, Math.floor(this.config.referenceBandwidth / bw)) : 1;
    }
  }

  static inferInterfaceBandwidthBps(name: string): number {
    const lower = name.toLowerCase();
    if (lower.startsWith('hu') || lower.startsWith('hundredgig')) return 100_000_000_000;
    if (lower.startsWith('fo') || lower.startsWith('fortygig')) return 40_000_000_000;
    if (lower.startsWith('te') || lower.startsWith('tengig') || lower.startsWith('tenge')) return 10_000_000_000;
    if (lower.startsWith('gi') || lower.startsWith('ge') || lower.startsWith('gigabit')) return 1_000_000_000;
    if (lower.startsWith('fa') || lower.startsWith('fastethernet')) return 100_000_000;
    if (lower.startsWith('et') || lower.startsWith('ethernet')) return 10_000_000;
    if (lower.startsWith('se') || lower.startsWith('serial')) return 1_544_000;
    if (lower.startsWith('lo') || lower.startsWith('loopback')) return 8_000_000_000;
    if (lower.startsWith('tu') || lower.startsWith('tunnel')) return 100_000;
    return 1_000_000_000;
  }

  setDefaultInformationOriginate(enable: boolean): void {
    this.config.defaultInformationOriginate = enable;
  }

  // ─── Interface Management ──────────────────────────────────────

  /**
   * Activate an OSPF interface — called when a router interface
   * matches a configured network statement.
   */
  activateInterface(
    name: string,
    ipAddress: string,
    mask: string,
    areaId: string,
    options?: OSPFInterfaceOptions
  ): OSPFInterface {
    this.ensureArea(areaId);
    const bandwidth = options?.bandwidthBps ?? OSPFEngine.inferInterfaceBandwidthBps(name);
    const defaultCost = bandwidth > 0
      ? Math.max(1, Math.floor(this.config.referenceBandwidth / bandwidth))
      : 1;

    const already = this.interfaces.get(name);
    if (already) {
      return this.reactivateInterface(already, ipAddress, mask, areaId, defaultCost, options);
    }

    const iface: OSPFInterface = {
      name,
      ipAddress,
      mask,
      areaId,
      state: 'Down',
      // Une interface de bouclage naît `loopback` : OSPF le déduit du
      // type d'interface et non d'une commande. `ip ospf network …` la
      // fait basculer, ce qui est exactement le remède documenté quand
      // on veut voir annoncer le préfixe configuré plutôt qu'un /32.
      networkType: options?.networkType
        ?? (/^Loopback/i.test(name) ? 'loopback' : 'broadcast'),
      helloInterval: options?.helloInterval ?? OSPF_DEFAULT_HELLO_INTERVAL,
      deadInterval: options?.deadInterval ?? OSPF_DEFAULT_DEAD_INTERVAL,
      retransmitInterval: OSPF_DEFAULT_RETRANSMIT_INTERVAL,
      transmitDelay: OSPF_DEFAULT_TRANSMIT_DELAY,
      priority: options?.priority ?? 1,
      dr: '0.0.0.0',
      bdr: '0.0.0.0',
      cost: options?.cost ?? defaultCost,
      costExplicit: options?.cost !== undefined,
      helloTimer: null,
      waitTimer: null,
      neighbors: new Map(),
      passive: this.config.passiveInterfaces.has(name),
      authType: options?.authType ?? 0,
      authKey: options?.authKey ?? '',
      md5Keys: new Map(options?.md5Keys),
      mtu: options?.mtu ?? 1500,
      propagationDelayMs: options?.propagationDelayMs ?? 0,
    };

    this.interfaces.set(name, iface);

    // Track in area
    const area = this.config.areas.get(areaId);
    if (area && !area.interfaces.includes(name)) {
      area.interfaces.push(name);
    }

    // Bring interface up
    this.interfaceUp(name);

    return iface;
  }

  private reactivateInterface(
    iface: OSPFInterface,
    ipAddress: string,
    mask: string,
    areaId: string,
    defaultCost: number,
    options?: OSPFInterfaceOptions,
  ): OSPFInterface {
    const networkType = options?.networkType
      ?? (/^Loopback/i.test(iface.name) ? 'loopback' : iface.networkType);

    const invalidatesAdjacencies = !areasEqual(iface.areaId, areaId)
      || iface.ipAddress !== ipAddress
      || iface.mask !== mask
      || iface.networkType !== networkType;

    iface.ipAddress = ipAddress;
    iface.mask = mask;
    iface.areaId = areaId;
    iface.networkType = networkType;
    iface.priority = options?.priority ?? iface.priority;
    iface.helloInterval = options?.helloInterval ?? iface.helloInterval;
    iface.deadInterval = options?.deadInterval ?? iface.deadInterval;
    iface.mtu = options?.mtu ?? iface.mtu;
    iface.propagationDelayMs = options?.propagationDelayMs ?? iface.propagationDelayMs;
    iface.authType = options?.authType ?? iface.authType;
    iface.authKey = options?.authKey ?? iface.authKey;
    if (options?.md5Keys !== undefined) iface.md5Keys = new Map(options.md5Keys);
    iface.passive = this.config.passiveInterfaces.has(iface.name);
    if (options?.cost !== undefined) {
      iface.cost = options.cost;
      iface.costExplicit = true;
    } else if (!iface.costExplicit) {
      iface.cost = defaultCost;
    }

    const area = this.config.areas.get(areaId);
    if (area && !area.interfaces.includes(iface.name)) area.interfaces.push(iface.name);

    if (!invalidatesAdjacencies) return iface;

    this.restartInterface(iface);
    return iface;
  }

  /**
   * Change le type de réseau d'une interface DÉJÀ active, et relance sa
   * machine à états.
   *
   * Le type était écrit directement sur l'objet par l'appelant, ce qui
   * laissait l'état d'avant : une loopback basculée en `point-to-point`
   * continuait d'annoncer `State Loopback`, et — plus grave — gardait
   * ses minuteurs d'avant, donc n'émettait toujours pas de Hello. Sur
   * une vraie machine, `ip ospf network` réinitialise l'interface.
   */
  setInterfaceNetworkType(name: string, type: OSPFNetworkType): void {
    const iface = this.interfaces.get(name);
    if (!iface || iface.networkType === type) return;
    this.timers.clear(iface.helloTimer);
    iface.helloTimer = null;
    this.timers.clear(iface.waitTimer);
    iface.waitTimer = null;
    iface.dr = '0.0.0.0';
    iface.bdr = '0.0.0.0';
    iface.networkType = type;
    this.interfaceUp(name);
  }

  deactivateInterface(name: string): void {
    const iface = this.interfaces.get(name);
    if (!iface) return;

    const areaId = iface.areaId;
    const wasDR = iface.state === 'DR';

    // Kill all neighbors
    for (const [, neighbor] of iface.neighbors) {
      this.neighborEvent(iface, neighbor, 'KillNbr');
    }

    // Stop timers
    this.timers.clear(iface.helloTimer);
    iface.helloTimer = null;
    this.timers.clear(iface.waitTimer);
    iface.waitTimer = null;

    iface.state = 'Down';
    iface.neighbors.clear();
    iface.dr = '0.0.0.0';
    iface.bdr = '0.0.0.0';

    if (wasDR) this.flushOwnLSA(areaId, 2, iface.ipAddress);
    this.refreshRouterLSAForArea(areaId);
    this.scheduleSPF();
  }

  removeInterface(name: string): void {
    if (!this.interfaces.has(name)) return;
    this.deactivateInterface(name);
    this.interfaces.delete(name);
    this.rebuildInterfaceSignal();
    this.rebuildNeighborSignal();
  }

  private hasInterfaceInArea(areaId: string): boolean {
    for (const [, iface] of this.interfaces) {
      if (iface.state !== 'Down' && areasEqual(iface.areaId, areaId)) return true;
    }
    for (const [, vl] of this.virtualLinks) {
      if (areasEqual(vl.iface.areaId, areaId)) return true;
    }
    return false;
  }

  private refreshRouterLSAForArea(areaId: string): void {
    if (this.hasInterfaceInArea(areaId)) {
      this.originateRouterLSA(areaId);
    } else {
      this.flushOwnLSA(areaId, 1, this.config.routerId);
    }
  }

  private flushOwnLSA(areaId: string, lsType: number, linkStateId: string): void {
    const store: Map<LSDBKey, LSA> | undefined = lsType === 5 ? this.lsdb.external : this.lsdb.areas.get(areaId);
    if (!store) return;
    const key = makeLSDBKey(lsType, linkStateId, this.config.routerId);
    const lsa = store.get(key);
    if (!lsa) return;

    this.cancelDeferredOrigination(key);
    this.lastSequence.set(key, Math.max(this.lastSequence.get(key) ?? 0, lsa.lsSequenceNumber));
    const flushed = { ...lsa, lsAge: OSPF_MAX_AGE } as LSA;
    this.floodLSA(areaId, flushed, null);
    store.delete(key);

    this.getBus().publish({
      topic: 'ospf.lsa.flushed',
      payload: { ...this.routerRef(), areaId, lsa: this.headerOf(flushed), reason: 'topology-change' },
    } as never);
  }

  getInterface(name: string): OSPFInterface | undefined {
    return this.interfaces.get(name);
  }

  getInterfaces(): Map<string, OSPFInterface> {
    return this.interfaces;
  }

  setInterfaceCost(ifName: string, cost: number): void {
    const iface = this.interfaces.get(ifName);
    if (iface) {
      iface.cost = cost;
      iface.costExplicit = true;
      this.originateRouterLSA(iface.areaId);
      this.scheduleSPF();
    }
  }

  resetInterfaceCost(ifName: string): void {
    const iface = this.interfaces.get(ifName);
    if (!iface) return;
    const bw = OSPFEngine.inferInterfaceBandwidthBps(ifName);
    iface.cost = bw > 0 ? Math.max(1, Math.floor(this.config.referenceBandwidth / bw)) : 1;
    iface.costExplicit = false;
    this.originateRouterLSA(iface.areaId);
    this.scheduleSPF();
  }

  setInterfacePriority(ifName: string, priority: number): void {
    const iface = this.interfaces.get(ifName);
    if (iface) {
      iface.priority = priority;
    }
  }

  // ─── Virtual Link Helpers ──────────────────────────────────────

  /**
   * If the incoming packet is a VL packet (backbone areaId on a transit interface
   * for a configured peer), return the synthetic VL interface; otherwise null.
   */
  private resolveVLIface(
    ifaceName: string,
    peerRouterId: string,
    packetAreaId: string,
  ): OSPFInterface | null {
    if (!isBackboneAreaId(packetAreaId)) return null;
    const transitIface = this.interfaces.get(ifaceName);
    if (!transitIface || isBackboneAreaId(transitIface.areaId)) return null;
    const vl = this.virtualLinks.get(peerRouterId);
    if (!vl || !areasEqual(vl.transitAreaId, transitIface.areaId)) return null;
    // Keep the VL iface's IP in sync with our transit interface IP
    vl.iface.ipAddress = transitIface.ipAddress;
    return vl.iface;
  }

  private ifaceForReceivedPacket(
    ifaceName: string,
    packetAreaId: string,
    senderRouterId: string,
    srcIP: string,
    packetType: number,
  ): OSPFInterface | null {
    const physIface = this.interfaces.get(ifaceName);
    if (!physIface) return null;

    const vlIface = this.resolveVLIface(ifaceName, senderRouterId, packetAreaId);
    if (vlIface) return vlIface;

    if (!areasEqual(packetAreaId, physIface.areaId)) {
      const why = isBackboneAreaId(packetAreaId)
        ? 'mismatch area ID, from backbone area must be virtual-link but not found'
        : `mismatch area ID, received ${packetAreaId} but interface is in area ${physIface.areaId}`;
      Logger.warn(this.deviceId ?? 'ospf', 'ospf:area-mismatch',
        `OSPF-4-ERRRCV: Received invalid packet: ${why}, from ${srcIP}, ${ifaceName}`);
      this.getBus().publish({
        topic: 'ospf.area.mismatch',
        payload: {
          ...this.routerRef(),
          iface: ifaceName,
          from: srcIP,
          packetType,
          areaReceived: packetAreaId,
          areaConfigured: physIface.areaId,
          reason: why,
        },
      });
      return null;
    }

    return physIface;
  }

  /**
   * Send a VL Hello to the peer, routing it through the transit area.
   * The packet carries areaId = '0.0.0.0' (backbone) per RFC 2328 §15.
   * Sending is deferred until a transit path to the peer is known (SPF tree cache).
   */
  private sendVLHello(peerRouterId: string): void {
    if (!this.sendCallback) return;
    const vl = this.virtualLinks.get(peerRouterId);
    if (!vl) return;

    // Determine transit interface and destination IP
    let transitIfaceName: string | null = null;
    let destIP: string | null = null;

    // Option 1: Use the SPF tree for the transit area to find the path
    const transitTree = this.spfTreeCache.get(vl.transitAreaId);
    if (transitTree) {
      const peerVertex = transitTree.get(peerRouterId);
      if (peerVertex?.outInterface) {
        transitIfaceName = peerVertex.outInterface;
        // Update VL cost from transit area path cost
        vl.iface.cost = peerVertex.distance;
      }
    }

    // Option 2: Fall back to the VL neighbor's known IP (from a previously received Hello)
    const vlNeighbor = vl.iface.neighbors.get(peerRouterId);
    if (vlNeighbor?.ipAddress) {
      destIP = vlNeighbor.ipAddress;
      // If we don't have a transit iface from SPF, find one by area
      if (!transitIfaceName) {
        for (const [, iface] of this.interfaces) {
          if (areasEqual(iface.areaId, vl.transitAreaId)) {
            transitIfaceName = iface.name;
            vl.iface.ipAddress = iface.ipAddress;
            break;
          }
        }
      }
    }

    if (!transitIfaceName || !destIP) return; // No path available yet

    const neighborIds = Array.from(vl.iface.neighbors.keys());

    const hello: OSPFHelloPacket = {
      type: 'ospf',
      version: OSPF_VERSION_2,
      packetType: 1,
      routerId: this.config.routerId,
      areaId: OSPF_BACKBONE_AREA,     // VL packets carry backbone area ID
      networkMask: '0.0.0.0',          // RFC 2328 §A.3.2: VL hellos have mask 0.0.0.0
      helloInterval: vl.iface.helloInterval,
      options: 0x02,
      priority: 0,                      // VL never becomes DR
      deadInterval: vl.iface.deadInterval,
      designatedRouter: '0.0.0.0',
      backupDesignatedRouter: '0.0.0.0',
      neighbors: neighborIds,
    };

    this.dispatchOutgoing(transitIfaceName, hello, destIP);
  }

  // ─── Interface State Machine ───────────────────────────────────

  interfaceUp(name: string): void {
    const iface = this.interfaces.get(name);
    if (!iface) return;

    const oldState = iface.state;

    if (iface.networkType === 'loopback') {
      // RFC 2328 §9.1 : une interface de bouclage entre directement en
      // état Loopback. Elle n'élit rien et n'attend personne — la faire
      // passer par `Waiting` puis par une élection lui faisait déclarer
      // qu'elle était DR d'elle-même.
      iface.state = 'Loopback';
    } else if (iface.networkType === 'point-to-point') {
      iface.state = 'PointToPoint';
    } else {
      // Broadcast or NBMA: enter Waiting state for DR election
      iface.state = 'Waiting';
      iface.waitTimer = this.timers.setTimeout(() => {
        iface.waitTimer = null;
        this.drElection(iface);
      }, iface.deadInterval * 1000);
    }

    // Start sending hellos (unless passive). Une interface de bouclage
    // n'en émet jamais : il n'y a personne au bout, et un Hello qui
    // revient à son émetteur ferait une adjacence avec soi-même.
    if (!iface.passive && iface.networkType !== 'loopback') {
      this.startHelloTimer(iface);
    }

    // Originate Router-LSA for this area. The signal refresh is driven
    // by the `ospf.interface.state-changed` event below.
    this.originateRouterLSA(iface.areaId);

    if (oldState !== iface.state) {
      this.getBus().publish({
        topic: 'ospf.interface.state-changed',
        payload: {
          ...this.routerRef(),
          iface: iface.name,
          oldState,
          newState: iface.state,
        },
      });
    }
  }

  private startHelloTimer(iface: OSPFInterface): void {
    if (iface.helloTimer) this.timers.clear(iface.helloTimer);

    const requestSend = () => {
      this.getBus().publish({
        topic: 'ospf.hello.send-requested',
        payload: { ...this.routerRef(), iface: iface.name },
      });
    };

    // Initial hello: emit the send-requested event immediately so the
    // bundled HelloActor (or any replacement) handles it.
    requestSend();

    iface.helloTimer = this.timers.setInterval(
      requestSend,
      iface.helloInterval * 1000,
    );
  }

  /**
   * [actor-API] Send a Hello on the named interface NOW.
   * Called by `HelloActor` in response to `ospf.hello.send-requested`.
   * Public-but-internal: user code should publish the event instead.
   */
  sendHelloOnInterface(ifaceName: string): void {
    const iface = this.interfaces.get(ifaceName);
    if (iface) this.sendHello(iface);
  }

  // ─── Hello Protocol (RFC 2328 §9.5) ───────────────────────────

  private sendHello(iface: OSPFInterface): void {
    if (!this.sendCallback) return;

    const neighborIds = Array.from(iface.neighbors.keys());

    const hello: OSPFHelloPacket = {
      type: 'ospf',
      version: OSPF_VERSION_2,
      packetType: 1,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      networkMask: iface.mask,
      helloInterval: iface.helloInterval,
      options: 0x02, // E-bit (supports external routing)
      priority: iface.priority,
      deadInterval: iface.deadInterval,
      designatedRouter: iface.dr,
      backupDesignatedRouter: iface.bdr,
      neighbors: neighborIds,
    };

    const destIP = iface.networkType === 'point-to-point'
      ? OSPF_ALL_SPF_ROUTERS.toString()
      : OSPF_ALL_SPF_ROUTERS.toString();

    this.dispatchOutgoing(iface.name, hello, destIP);
  }

  /**
   * Process an incoming Hello packet (RFC 2328 §10.5)
   */
  processHello(ifaceName: string, srcIP: string, hello: OSPFHelloPacket): void {
    this.dispatchIncoming(ifaceName, hello, srcIP);
    const iface = this.ifaceForReceivedPacket(
      ifaceName, hello.areaId, hello.routerId, srcIP, 1);
    if (!iface) return;
    // passive-interface: hellos neither sent nor processed (IOS behaviour)
    if (iface.passive) return;

    // Validate hello parameters
    if (iface.networkType === 'broadcast') {
      if (hello.networkMask !== iface.mask) {
        this.publierDiscordanceHello(ifaceName, iface, hello, srcIP);
        return;
      }
    }
    if (hello.helloInterval !== iface.helloInterval || hello.deadInterval !== iface.deadInterval) {
      this.publierDiscordanceHello(ifaceName, iface, hello, srcIP);
      if (iface.neighbors.delete(hello.routerId)) this.scheduleSPF();
      return;
    }

    const neighborId = hello.routerId;
    let neighbor = iface.neighbors.get(neighborId);

    const isNewNeighbor = !neighbor;
    if (!neighbor) {
      // New neighbor discovered
      neighbor = this.createNeighbor(neighborId, srcIP, ifaceName, hello);
      iface.neighbors.set(neighborId, neighbor);
    }

    // Snapshot previous declarations for NbrChange detection
    const prevPriority = neighbor.priority;
    const prevDR = neighbor.neighborDR;
    const prevBDR = neighbor.neighborBDR;

    // Update neighbor fields
    neighbor.ipAddress = srcIP;
    neighbor.priority = hello.priority;
    neighbor.neighborDR = hello.designatedRouter;
    neighbor.neighborBDR = hello.backupDesignatedRouter;
    neighbor.lastHelloReceived = this.now();
    neighbor.options = hello.options;

    // HelloReceived event (resets dead timer)
    this.neighborEvent(iface, neighbor, 'HelloReceived');

    // Check if we are listed in the neighbor's hello (2-Way check)
    const seesUs = hello.neighbors.includes(this.config.routerId);
    let twoWayTransition = false;

    if (seesUs) {
      if (neighbor.state === 'Init') {
        this.neighborEvent(iface, neighbor, 'TwoWayReceived');
        twoWayTransition = true;
      }
    } else {
      if (neighbor.state !== 'Down' && neighbor.state !== 'Init') {
        this.neighborEvent(iface, neighbor, 'OneWay');
        twoWayTransition = true;
      }
    }

    // Check for DR/BDR changes (RFC 2328 §9.4)
    if (iface.state === 'Waiting') {
      // BackupSeen case 1: neighbor declares itself BDR
      if (hello.backupDesignatedRouter === srcIP) {
        if (iface.waitTimer) { this.timers.clear(iface.waitTimer); iface.waitTimer = null; }
        this.drElection(iface);
      }
      // BackupSeen case 2: neighbor declares itself DR with no BDR
      else if (hello.designatedRouter === srcIP && hello.backupDesignatedRouter === '0.0.0.0') {
        if (iface.waitTimer) { this.timers.clear(iface.waitTimer); iface.waitTimer = null; }
        this.drElection(iface);
      }
    } else if (iface.networkType === 'broadcast' || iface.networkType === 'nbma') {
      // NbrChange (RFC 2328 §9.2): 2-Way transition either way, new
      // neighbor, or changed priority/DR/BDR declaration → re-election
      const nbrChange = isNewNeighbor
        || twoWayTransition
        || prevPriority !== hello.priority
        || prevDR !== hello.designatedRouter
        || prevBDR !== hello.backupDesignatedRouter;
      if (nbrChange) {
        this.drElection(iface);
      }
    }
  }

  private createNeighbor(
    routerId: string,
    ipAddress: string,
    ifaceName: string,
    hello: OSPFHelloPacket,
  ): OSPFNeighbor {
    return {
      routerId,
      ipAddress,
      iface: ifaceName,
      state: 'Down',
      priority: hello.priority,
      neighborDR: hello.designatedRouter,
      neighborBDR: hello.backupDesignatedRouter,
      deadTimer: null,
      ddSeqNumber: 0,
      isMaster: false,
      lsRequestList: [],
      lsRetransmissionList: [],
      dbSummaryList: [],
      lastHelloReceived: this.now(),
      options: hello.options,
      ddRetransmitTimer: null,
      lsrRetransmitTimer: null,
      lastSentDD: null,
    };
  }

  // ─── Neighbor State Machine (RFC 2328 §10.1) ──────────────────

  neighborEvent(iface: OSPFInterface, neighbor: OSPFNeighbor, event: OSPFNeighborEvent): void {
    switch (event) {
      // RFC 2328 §10.3: Start event — used for NBMA networks (Attempt state)
      case 'Start':
        if (neighbor.state === 'Down') {
          this.setNeighborState(iface, neighbor, 'Attempt', event);
          // On NBMA, send a Hello directly to the configured neighbor
          this.sendHelloTo(iface, neighbor.ipAddress);
        }
        break;

      case 'HelloReceived':
        this.resetDeadTimer(iface, neighbor);
        if (neighbor.state === 'Down' || neighbor.state === 'Attempt') {
          this.setNeighborState(iface, neighbor, 'Init', event);
        }
        break;

      case 'TwoWayReceived':
        if (neighbor.state === 'Init') {
          if (this.shouldFormAdjacency(iface, neighbor)) {
            this.setNeighborState(iface, neighbor, 'ExStart', event);
            this.startDDExchange(iface, neighbor);
          } else {
            this.setNeighborState(iface, neighbor, 'TwoWay', event);
          }
        }
        break;

      case 'NegotiationDone':
        if (neighbor.state === 'ExStart') {
          // Cancel DD retransmission timer — negotiation complete
          this.cancelDDRetransmitTimer(neighbor);
          this.setNeighborState(iface, neighbor, 'Exchange', event);
          this.sendDDWithSummary(iface, neighbor);
        }
        break;

      case 'ExchangeDone':
        if (neighbor.state === 'Exchange') {
          if (neighbor.lsRequestList.length > 0) {
            this.setNeighborState(iface, neighbor, 'Loading', event);
            this.sendLSRequest(iface, neighbor);
          } else {
            this.setNeighborState(iface, neighbor, 'Full', event);
            this.onAdjacencyFull(iface, neighbor);
          }
        }
        break;

      case 'LoadingDone':
        if (neighbor.state === 'Loading') {
          // Cancel LSR retransmission timer — loading complete
          this.cancelLSRRetransmitTimer(neighbor);
          this.setNeighborState(iface, neighbor, 'Full', event);
          this.onAdjacencyFull(iface, neighbor);
        }
        break;

      case 'AdjOK':
        if (neighbor.state === 'TwoWay') {
          if (this.shouldFormAdjacency(iface, neighbor)) {
            this.setNeighborState(iface, neighbor, 'ExStart', event);
            this.startDDExchange(iface, neighbor);
          }
        } else if (neighbor.state === 'Full' || neighbor.state === 'Exchange' || neighbor.state === 'Loading') {
          if (!this.shouldFormAdjacency(iface, neighbor)) {
            this.cancelDDRetransmitTimer(neighbor);
            this.cancelLSRRetransmitTimer(neighbor);
            this.setNeighborState(iface, neighbor, 'TwoWay', event);
            neighbor.lsRequestList = [];
            neighbor.lsRetransmissionList = [];
            this.cancelLSURetransmitTimer(neighbor);
            neighbor.dbSummaryList = [];
          }
        }
        break;

      case 'SeqNumberMismatch':
      case 'BadLSReq':
        if (['Exchange', 'Loading', 'Full'].includes(neighbor.state)) {
          this.cancelDDRetransmitTimer(neighbor);
          this.cancelLSRRetransmitTimer(neighbor);
          this.setNeighborState(iface, neighbor, 'ExStart', event);
          neighbor.lsRequestList = [];
          neighbor.lsRetransmissionList = [];
          this.cancelLSURetransmitTimer(neighbor);
          neighbor.dbSummaryList = [];
          // Do NOT call startDDExchange here — the re-exchange will be triggered
          // by the next Hello or inactivity timer cycle (RFC 2328 §10.6).
          // Calling it immediately would cause a synchronous re-exchange in tests.
        }
        break;

      case 'OneWay':
        if (neighbor.state !== 'Down' && neighbor.state !== 'Init') {
          this.cancelDDRetransmitTimer(neighbor);
          this.cancelLSRRetransmitTimer(neighbor);
          this.setNeighborState(iface, neighbor, 'Init', event);
          neighbor.lsRequestList = [];
          neighbor.lsRetransmissionList = [];
          this.cancelLSURetransmitTimer(neighbor);
          neighbor.dbSummaryList = [];
        }
        break;

      case 'KillNbr':
      case 'LLDown':
        this.clearDeadTimer(neighbor);
        this.cancelDDRetransmitTimer(neighbor);
        this.cancelLSRRetransmitTimer(neighbor);
        this.setNeighborState(iface, neighbor, 'Down', event);
        neighbor.lsRequestList = [];
        neighbor.lsRetransmissionList = [];
        this.cancelLSURetransmitTimer(neighbor);
        neighbor.dbSummaryList = [];
        break;

      case 'InactivityTimer':
        this.clearDeadTimer(neighbor);
        this.cancelDDRetransmitTimer(neighbor);
        this.cancelLSRRetransmitTimer(neighbor);
        this.setNeighborState(iface, neighbor, 'Down', event);
        neighbor.lsRequestList = [];
        neighbor.lsRetransmissionList = [];
        this.cancelLSURetransmitTimer(neighbor);
        neighbor.dbSummaryList = [];
        // Remove from interface neighbors
        iface.neighbors.delete(neighbor.routerId);
        // Re-run DR election on broadcast/NBMA when a neighbor departs (RFC 2328 §9.4 NbrChange)
        // Must run even when last neighbor departs so we can promote ourselves to DR.
        if ((iface.networkType === 'broadcast' || iface.networkType === 'nbma') &&
            iface.state !== 'Waiting') {
          this.drElection(iface);
        }
        break;
    }

  }


  private publierDiscordanceHello(
    ifaceName: string,
    iface: OSPFInterface,
    hello: { helloInterval: number; deadInterval: number; networkMask: string },
    srcIP: string,
  ): void {
    this.getBus().publish({
      topic: 'ospf.hello.mismatch',
      payload: {
        ...this.routerRef(),
        iface: ifaceName,
        from: srcIP,
        deadReceived: hello.deadInterval,
        deadConfigured: iface.deadInterval,
        helloReceived: hello.helloInterval,
        helloConfigured: iface.helloInterval,
        maskReceived: hello.networkMask,
        maskConfigured: iface.mask,
      },
    });
  }

  private setNeighborState(
    iface: OSPFInterface,
    neighbor: OSPFNeighbor,
    next: OSPFNeighbor['state'],
    event: OSPFNeighborEvent,
  ): void {
    const from = neighbor.state;
    if (from === next) return;
    neighbor.state = next;

    this.eventLog.push(`OSPF: Neighbor ${neighbor.routerId} (${iface.name}): ${from} -> ${next} (${event})`);
    this.neighborChangeCount++;
    const logged = adjacencyChangeIsLogged(this.config, from, next);
    if (this.logAdjacencyChanges || logged) {
      this.eventLog.push(`%OSPF-5-ADJCHG: ${adjacencyChangeText({
        processId: this.config.processId, neighborId: neighbor.routerId, iface: iface.name, oldState: from, newState: next, event,
      })}`);
    }

    this.getBus().publish({
      topic: 'ospf.neighbor.state-changed',
      payload: {
        ...this.routerRef(),
        iface: iface.name,
        neighborId: neighbor.routerId,
        oldState: from,
        newState: next,
        event,
        logged,
      },
    });
  }

  setAdjacencyLogging(enabled: boolean, detail: boolean): void {
    this.config.logAdjacencyChanges = enabled;
    this.config.logAdjacencyChangesDetail = detail;
  }

  /**
   * Called when a neighbor adjacency reaches Full state (RFC 2328 §10.4).
   * Triggers Router-LSA re-origination and schedules SPF.
   */
  private onAdjacencyFull(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    const msg = `OSPF: Adjacency with ${neighbor.routerId} (${iface.name}) is now Full`;
    this.eventLog.push(msg);
    // Router-LSA and SPF are triggered in neighborEvent via the state change check
  }

  private resetDeadTimer(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    this.clearDeadTimer(neighbor);
    neighbor.deadTimer = this.timers.setTimeout(() => {
      this.neighborEvent(iface, neighbor, 'InactivityTimer');
    }, iface.deadInterval * 1000);
  }

  private clearDeadTimer(neighbor: OSPFNeighbor): void {
    if (neighbor.deadTimer) {
      this.timers.clear(neighbor.deadTimer);
      neighbor.deadTimer = null;
    }
  }

  /**
   * Start DD retransmission timer (RFC 2328 §10.6).
   * Resends the last DD packet if no response within RxmtInterval.
   */
  private startDDRetransmitTimer(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    // Only set timer if neighbor is still in ExStart (exchange may have already completed)
    if ((neighbor.state as string) !== 'ExStart') return;
    this.cancelDDRetransmitTimer(neighbor);
    neighbor.ddRetransmitTimer = this.timers.setTimeout(() => {
      neighbor.ddRetransmitTimer = null;
      // Reactive: emit the retransmit event; RetransmitActor performs
      // the actual resend via triggerDDRetransmit, which itself
      // re-arms the timer if appropriate.
      this.getBus().publish({
        topic: 'ospf.dd.retransmit-due',
        payload: {
          ...this.routerRef(),
          iface: iface.name,
          neighborId: neighbor.routerId,
        },
      });
    }, iface.retransmitInterval * 1000);
  }

  private cancelDDRetransmitTimer(neighbor: OSPFNeighbor): void {
    if (neighbor.ddRetransmitTimer) {
      this.timers.clear(neighbor.ddRetransmitTimer);
      neighbor.ddRetransmitTimer = null;
    }
  }

  /**
   * Start LSR retransmission timer (RFC 2328 §10.9).
   * Resends the LS Request if no LSU response within RxmtInterval.
   */
  private startLSRRetransmitTimer(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    // Only set timer if neighbor is still in Loading (may have already completed synchronously)
    if (neighbor.state !== 'Loading') return;
    this.cancelLSRRetransmitTimer(neighbor);
    neighbor.lsrRetransmitTimer = this.timers.setTimeout(() => {
      neighbor.lsrRetransmitTimer = null;
      // Reactive: emit the retransmit event; RetransmitActor performs
      // the actual resend via triggerLSRRetransmit.
      this.getBus().publish({
        topic: 'ospf.lsr.retransmit-due',
        payload: {
          ...this.routerRef(),
          iface: iface.name,
          neighborId: neighbor.routerId,
        },
      });
    }, iface.retransmitInterval * 1000);
  }

  private cancelLSRRetransmitTimer(neighbor: OSPFNeighbor): void {
    if (neighbor.lsrRetransmitTimer) {
      this.timers.clear(neighbor.lsrRetransmitTimer);
      neighbor.lsrRetransmitTimer = null;
    }
  }

  private queueForRetransmission(iface: OSPFInterface, neighbor: OSPFNeighbor, lsa: LSA): void {
    neighbor.lsRetransmissionList = neighbor.lsRetransmissionList.filter((queued) => !sameLsa(queued, lsa));
    neighbor.lsRetransmissionList.push(lsa);
    this.startLSURetransmitTimer(iface, neighbor);
  }

  private startLSURetransmitTimer(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    if (neighbor.lsuRetransmitTimer) return;
    neighbor.lsuRetransmitTimer = this.timers.setTimeout(() => {
      neighbor.lsuRetransmitTimer = null;
      this.getBus().publish({
        topic: 'ospf.lsu.retransmit-due',
        payload: { ...this.routerRef(), iface: iface.name, neighborId: neighbor.routerId },
      });
    }, iface.retransmitInterval * 1000);
  }

  private cancelLSURetransmitTimer(neighbor: OSPFNeighbor): void {
    if (neighbor.lsuRetransmitTimer) {
      this.timers.clear(neighbor.lsuRetransmitTimer);
      neighbor.lsuRetransmitTimer = null;
    }
  }

  private dropFromRetransmission(neighbor: OSPFNeighbor, header: LSAHeader): void {
    neighbor.lsRetransmissionList = neighbor.lsRetransmissionList
      .filter((queued) => !(sameLsa(queued, header) && this.isSameInstance(queued, header)));
    if (neighbor.lsRetransmissionList.length === 0) this.cancelLSURetransmitTimer(neighbor);
  }

  private evictOlderInstances(areaId: string, lsa: LSA): void {
    for (const iface of this.interfaces.values()) {
      if (lsa.lsType !== 5 && !areasEqual(iface.areaId, areaId)) continue;
      for (const neighbor of iface.neighbors.values()) {
        if (neighbor.lsRetransmissionList.length === 0) continue;
        neighbor.lsRetransmissionList = neighbor.lsRetransmissionList
          .filter((queued) => !(sameLsa(queued, lsa) && !this.isNewerLSA(queued, lsa)));
        if (neighbor.lsRetransmissionList.length === 0) this.cancelLSURetransmitTimer(neighbor);
      }
    }
  }

  /**
   * Send a Hello directly to a specific IP (for NBMA Attempt state).
   * RFC 2328 §9.5
   */
  private sendHelloTo(iface: OSPFInterface, destIP: string): void {
    if (!this.sendCallback) return;
    const hello: OSPFHelloPacket = {
      type: 'ospf',
      version: OSPF_VERSION_2,
      packetType: 1,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      networkMask: iface.mask,
      helloInterval: iface.helloInterval,
      options: 0x02,
      priority: iface.priority,
      deadInterval: iface.deadInterval,
      designatedRouter: iface.dr,
      backupDesignatedRouter: iface.bdr,
      neighbors: Array.from(iface.neighbors.keys()),
    };
    this.dispatchOutgoing(iface.name, hello, destIP);
  }

  /**
   * Determine if we should form a full adjacency with this neighbor.
   * RFC 2328 §10.4: On broadcast/NBMA, only DR/BDR form adjacencies with all.
   * On point-to-point, always form adjacency.
   */
  private shouldFormAdjacency(iface: OSPFInterface, neighbor: OSPFNeighbor): boolean {
    if (iface.networkType === 'point-to-point' || iface.networkType === 'point-to-multipoint') {
      return true;
    }

    // Broadcast/NBMA: form adjacency if we or neighbor are DR/BDR
    if (iface.state === 'DR' || iface.state === 'Backup') return true;
    // Check what the neighbor declared in its Hello packets
    if (neighbor.neighborDR === neighbor.ipAddress || neighbor.neighborBDR === neighbor.ipAddress) return true;
    // Also check against locally elected DR/BDR (e.g. the elected DR hasn't yet updated its Hello)
    if (iface.dr !== '0.0.0.0' && neighbor.ipAddress === iface.dr) return true;
    if (iface.bdr !== '0.0.0.0' && neighbor.ipAddress === iface.bdr) return true;

    return false;
  }

  // ─── DR/BDR Election (RFC 2328 §9.4) ──────────────────────────

  drElection(iface: OSPFInterface): void {
    if (iface.networkType !== 'broadcast' && iface.networkType !== 'nbma') {
      iface.state = 'PointToPoint';
      return;
    }

    interface Candidate {
      routerId: string;
      ipAddress: string;
      priority: number;
      declaredDR: string;
      declaredBDR: string;
    }

    // Build candidate list (us + all neighbors in state >= TwoWay)
    const candidates: Candidate[] = [];

    // Add ourselves
    if (iface.priority > 0) {
      candidates.push({
        routerId: this.config.routerId,
        ipAddress: iface.ipAddress,
        priority: iface.priority,
        declaredDR: iface.dr,
        declaredBDR: iface.bdr,
      });
    }

    // Add eligible neighbors (state >= TwoWay, priority > 0)
    for (const [, neighbor] of iface.neighbors) {
      if (this.neighborStateOrder(neighbor.state) >= this.neighborStateOrder('TwoWay') &&
          neighbor.priority > 0) {
        candidates.push({
          routerId: neighbor.routerId,
          ipAddress: neighbor.ipAddress,
          priority: neighbor.priority,
          declaredDR: neighbor.neighborDR,
          declaredBDR: neighbor.neighborBDR,
        });
      }
    }

    if (candidates.length === 0) {
      iface.dr = '0.0.0.0';
      iface.bdr = '0.0.0.0';
      iface.state = 'DROther';
      return;
    }

    const ipToNum = ipToUint32;
    const sortCandidates = (pool: typeof candidates) =>
      pool.sort((a, b) => b.priority - a.priority || (ipToNum(b.routerId) - ipToNum(a.routerId)));

    // Step 1: Elect BDR (candidates not declaring themselves as DR)
    const bdrCandidates = candidates.filter(c => c.declaredDR !== c.ipAddress);
    // Among BDR candidates: prefer those declaring themselves BDR, then highest priority, then highest Router ID
    const bdrDeclaring = bdrCandidates.filter(c => c.declaredBDR === c.ipAddress);
    const bdrPool = bdrDeclaring.length > 0 ? bdrDeclaring : bdrCandidates;
    let bdr = bdrPool.length > 0 ? sortCandidates(bdrPool)[0] : null;

    // Step 2: Elect DR (candidates declaring themselves as DR)
    const drDeclaring = candidates.filter(c => c.declaredDR === c.ipAddress);
    const dr = drDeclaring.length > 0 ? sortCandidates(drDeclaring)[0] : bdr;

    // Step 3 (RFC 2328 §9.4 second pass): if BDR was promoted to DR (dr === bdr),
    // re-elect BDR from remaining candidates excluding the new DR.
    if (dr && bdr && dr.routerId === bdr.routerId) {
      const newDRIp = dr.ipAddress;
      const bdrCandidates2 = candidates.filter(c => c.ipAddress !== newDRIp && c.declaredDR !== c.ipAddress);
      const bdrDeclaring2 = bdrCandidates2.filter(c => c.declaredBDR === c.ipAddress);
      const bdrPool2 = bdrDeclaring2.length > 0 ? bdrDeclaring2 : bdrCandidates2;
      bdr = bdrPool2.length > 0 ? sortCandidates(bdrPool2)[0] : null;
    }

    const oldDr = iface.dr;
    const oldBdr = iface.bdr;
    iface.dr = dr?.ipAddress ?? '0.0.0.0';
    iface.bdr = bdr?.ipAddress ?? '0.0.0.0';

    // Update our state
    if (iface.dr === iface.ipAddress) {
      iface.state = 'DR';
    } else if (iface.bdr === iface.ipAddress) {
      iface.state = 'Backup';
    } else {
      iface.state = 'DROther';
    }

    // Reactive flow: just announce the new DR/BDR pair on change.
    // The SignalRefreshActor refreshes interfaces + neighbors signals.
    if (iface.dr !== oldDr || iface.bdr !== oldBdr) {
      this.getBus().publish({
        topic: 'ospf.dr-election',
        payload: {
          ...this.routerRef(),
          iface: iface.name,
          dr: iface.dr,
          bdr: iface.bdr,
        },
      });
    }

    // AdjOK event to all neighbors
    for (const [, neighbor] of iface.neighbors) {
      this.neighborEvent(iface, neighbor, 'AdjOK');
    }

    // Network-LSA origination is owned by `NetworkLsaActor`, which
    // subscribes to `ospf.dr-election` (already emitted above) and
    // re-originates the LSA whenever this engine becomes the DR for
    // the interface.
  }

  private neighborStateOrder(state: OSPFNeighborState): number {
    const order: Record<OSPFNeighborState, number> = {
      'Down': 0, 'Attempt': 1, 'Init': 2, 'TwoWay': 3,
      'ExStart': 4, 'Exchange': 5, 'Loading': 6, 'Full': 7,
    };
    return order[state] ?? 0;
  }

  // ─── DD Exchange (RFC 2328 §10.6-10.8) ─────────────────────────

  private startDDExchange(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    neighbor.ddSeqNumber = Math.floor(this.now() / 1000) & 0xFFFFFFFF;
    // Higher Router ID becomes Master (RFC 2328 §10.6)
    neighbor.isMaster = this.config.routerId > neighbor.routerId;

    // Build DB summary list from our LSDB
    neighbor.dbSummaryList = this.getLSDBHeaders(iface.areaId);

    // Send initial DD with I (Init), M (More), MS (Master if applicable) flags
    const flags = DD_FLAG_INIT | DD_FLAG_MORE | (neighbor.isMaster ? DD_FLAG_MASTER : 0);

    const dd: OSPFDDPacket = {
      type: 'ospf',
      version: OSPF_VERSION_2,
      packetType: 2,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      interfaceMTU: 1500,
      options: 0x02,
      flags,
      ddSequenceNumber: neighbor.ddSeqNumber,
      lsaHeaders: [],
    };

    // Store for potential retransmission (RFC 2328 §10.6)
    neighbor.lastSentDD = dd;
    this.dispatchOutgoing(iface.name, dd, neighbor.ipAddress);

    // Start retransmission timer in case no response arrives
    this.startDDRetransmitTimer(iface, neighbor);
  }

  /**
   * Process incoming Database Description packet (RFC 2328 §10.6).
   */
  processDD(ifaceName: string, srcIP: string, dd: OSPFDDPacket): void {
    this.dispatchIncoming(ifaceName, dd, srcIP);
    const iface = this.resolveVLIface(ifaceName, dd.routerId, dd.areaId)
      ?? this.interfaces.get(ifaceName);
    if (!iface) return;

    const neighbor = iface.neighbors.get(dd.routerId);
    if (!neighbor) return;

    if (neighbor.state === 'TwoWay') {
      // A DD from a neighbor we haven't started exchanging with may mean we should form adjacency.
      // Fire AdjOK — if adjacency should be formed, this transitions us to ExStart.
      this.neighborEvent(iface, neighbor, 'AdjOK');
      // If AdjOK transitioned us to ExStart, fall through to ExStart handling below.
      if ((neighbor.state as string) !== 'ExStart') return;
    }

    if (neighbor.state === 'Full') {
      // RFC 2328 §10.6: if we receive a DD with INIT from a neighbor we thought was Full,
      // something went wrong on the other side — treat as SeqNumberMismatch.
      // Restrict this to P2P/P2MP: on broadcast/NBMA the DR's INIT DDs are received
      // by all routers (broadcast simulation), and bystanders must not misinterpret
      // a DR→DROther INIT as a restart of their own adjacency.
      if ((dd.flags & DD_FLAG_INIT) &&
          iface.networkType !== 'broadcast' && iface.networkType !== 'nbma') {
        this.neighborEvent(iface, neighbor, 'SeqNumberMismatch');
        // After SeqNumberMismatch we drop to ExStart — re-process this DD as ExStart
        if ((neighbor.state as string) !== 'ExStart') return;
      } else {
        return;
      }
    }

    if (neighbor.state === 'ExStart') {
      // Negotiation phase: determine Master/Slave
      const isInit = (dd.flags & DD_FLAG_INIT) !== 0;
      const isMaster = (dd.flags & DD_FLAG_MASTER) !== 0;

      if (isInit && isMaster && dd.routerId > this.config.routerId) {
        // Remote is Master (higher RID) — we become Slave
        neighbor.isMaster = false;
        neighbor.ddSeqNumber = dd.ddSequenceNumber;
        // NegotiationDone transitions to Exchange and calls sendDDWithSummary
        this.neighborEvent(iface, neighbor, 'NegotiationDone');
        // After transitioning to Exchange, check if slave has no more headers
        // and master also sent !MORE — fire ExchangeDone if applicable
        if ((neighbor.state as string) === 'Exchange' && neighbor.dbSummaryList.length === 0 && !(dd.flags & DD_FLAG_MORE)) {
          // We (slave) have no more to send and master also done: exchange complete
          this.neighborEvent(iface, neighbor, 'ExchangeDone');
        }
      } else if (!isInit && !isMaster && dd.ddSequenceNumber === neighbor.ddSeqNumber) {
        // Remote is Slave acknowledging our sequence number — we are Master
        // Process any LSA headers the Slave included in this first Exchange DD
        for (const header of dd.lsaHeaders) {
          const existing = this.lookupLSA(iface.areaId, header.lsType, header.linkStateId, header.advertisingRouter);
          if (!existing || header.lsSequenceNumber > existing.lsSequenceNumber) {
            neighbor.lsRequestList.push(header);
          }
        }
        neighbor.isMaster = true;
        // NegotiationDone transitions to Exchange and calls sendDDWithSummary
        this.neighborEvent(iface, neighbor, 'NegotiationDone');
        // If Slave sent !MORE (all their headers in one shot) AND we (Master) have no more,
        // then exchange is complete from both sides
        if ((neighbor.state as string) === 'Exchange' && neighbor.dbSummaryList.length === 0 && !(dd.flags & DD_FLAG_MORE)) {
          this.neighborEvent(iface, neighbor, 'ExchangeDone');
        }
      }
    } else if (neighbor.state === 'Exchange') {
      // Process LSA headers from the DD
      for (const header of dd.lsaHeaders) {
        const existing = this.lookupLSA(iface.areaId, header.lsType, header.linkStateId, header.advertisingRouter);
        if (!existing || header.lsSequenceNumber > existing.lsSequenceNumber) {
          neighbor.lsRequestList.push(header);
        }
      }

      // Check if exchange is done (no More flag from remote, and we've sent all ours)
      if (!(dd.flags & DD_FLAG_MORE) && neighbor.dbSummaryList.length === 0) {
        this.neighborEvent(iface, neighbor, 'ExchangeDone');
      }
    }
  }

  private sendDDWithSummary(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    // RFC 2328 §10.6: each DD packet must fit within the interface MTU.
    // DD packet overhead = 24 (OSPF header) + 8 (DD fields) = 32 bytes.
    // Each LSA summary header = 20 bytes.
    const maxHeaders = Math.max(1, Math.floor((iface.mtu - 32) / 20));
    const headers = neighbor.dbSummaryList.splice(0, maxHeaders);
    const hasMore = neighbor.dbSummaryList.length > 0;

    const flags = (hasMore ? DD_FLAG_MORE : 0) | (neighbor.isMaster ? DD_FLAG_MASTER : 0);

    const dd: OSPFDDPacket = {
      type: 'ospf',
      version: OSPF_VERSION_2,
      packetType: 2,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      interfaceMTU: iface.mtu,
      options: 0x02,
      flags,
      ddSequenceNumber: neighbor.ddSeqNumber,
      lsaHeaders: headers,
    };

    this.dispatchOutgoing(iface.name, dd, neighbor.ipAddress);
  }

  // ─── LS Request / Update / Ack ─────────────────────────────────

  private sendLSRequest(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    if (neighbor.lsRequestList.length === 0) return;

    // RFC 2328 §10.9: LS Request packet overhead = 24 (OSPF header) bytes.
    // Each request entry = 12 bytes (lsType 4 + linkStateId 4 + advertisingRouter 4).
    const maxRequests = Math.max(1, Math.floor((iface.mtu - 24) / 12));
    const requests = neighbor.lsRequestList.slice(0, maxRequests).map(h => ({
      lsType: h.lsType,
      linkStateId: h.linkStateId,
      advertisingRouter: h.advertisingRouter,
    }));

    const lsr: OSPFLSRequestPacket = {
      type: 'ospf',
      version: OSPF_VERSION_2,
      packetType: 3,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      requests,
    };

    this.dispatchOutgoing(iface.name, lsr, neighbor.ipAddress);

    // Start retransmission timer for LSR (RFC 2328 §10.9)
    this.startLSRRetransmitTimer(iface, neighbor);
  }

  /**
   * Process incoming LS Request
   */
  processLSRequest(ifaceName: string, srcIP: string, lsr: OSPFLSRequestPacket): void {
    this.dispatchIncoming(ifaceName, lsr, srcIP);
    const iface = this.resolveVLIface(ifaceName, lsr.routerId, lsr.areaId)
      ?? this.interfaces.get(ifaceName);
    if (!iface) return;

    // RFC 2328 §10.7: only process LS Requests from neighbors in Exchange, Loading, or Full.
    // In broadcast simulations packets arrive at all routers; non-target recipients must ignore.
    const sender = this.findNeighborByIP(iface, srcIP);
    if (!sender || !['Exchange', 'Loading', 'Full'].includes(sender.state)) return;

    const lsas: LSA[] = [];
    for (const req of lsr.requests) {
      const lsa = this.lookupLSA(iface.areaId, req.lsType, req.linkStateId, req.advertisingRouter);
      if (lsa) {
        lsas.push(lsa);
      }
    }

    if (lsas.length === 0) return;

    // RFC 2328 §13.2: fragment the LS Update to stay within interface MTU.
    // LSU overhead = 24 (OSPF header) + 4 (numLSAs field) = 28 bytes.
    // Each LSA's wire size is given by lsa.length (defaulting to 24 for a
    // minimal Router-LSA with zero links).
    const lsuOverhead = 28;
    let batch: LSA[] = [];
    let batchBytes = lsuOverhead;

    const flushBatch = () => {
      if (batch.length === 0) return;
      const lsu: OSPFLSUpdatePacket = {
        type: 'ospf',
        version: OSPF_VERSION_2,
        packetType: 4,
        routerId: this.config.routerId,
        areaId: iface.areaId,
        numLSAs: batch.length,
        lsas: batch,
      };
      this.dispatchOutgoing(iface.name, lsu, srcIP);
      batch = [];
      batchBytes = lsuOverhead;
    };

    for (const lsa of lsas) {
      const lsaSize = lsa.length ?? 24;
      if (batch.length > 0 && batchBytes + lsaSize > iface.mtu) {
        flushBatch();
      }
      batch.push(lsa);
      batchBytes += lsaSize;
    }
    flushBatch();
  }

  /**
   * Process incoming LS Update (RFC 2328 §13)
   */
  processLSUpdate(ifaceName: string, srcIP: string, lsu: OSPFLSUpdatePacket): void {
    this.dispatchIncoming(ifaceName, lsu, srcIP);
    const iface = this.resolveVLIface(ifaceName, lsu.routerId, lsu.areaId)
      ?? this.interfaces.get(ifaceName);
    if (!iface) return;

    const neighbor = this.findNeighborByIP(iface, srcIP);
    if (!neighbor) return;

    // Reentrancy guard: sendLSRequest → sendCallback → processLSRequest → sendCallback →
    // processLSUpdate is a legitimate synchronous chain. Guard prevents the "all Loading
    // neighbors" block from calling sendLSRequest recursively (which would stack-overflow
    // in broadcast simulations where every packet is delivered to every router).
    const reentrant = this.insideProcessLSUpdate;
    this.insideProcessLSUpdate = true;

    const ackedHeaders: LSAHeader[] = [];
    let lsdbChanged = false;
    let topologyChanged = false; // true if any Type 1/2 LSA was installed (needs full SPF)

    for (const lsa of lsu.lsas) {
      // RFC 2328 §13 step 1: Validate checksum — discard if invalid.
      if (!verifyOSPFLSAChecksum(lsa)) {
        this.packetStats.rxChecksumErrors++;
        continue;
      }
      this.lsaReceivedCount++;

      // Reactive: announce reception so observers (capture, replay,
      // telemetry) can audit incoming LSAs without instrumenting the
      // engine. The event fires *before* install/flood decisions —
      // it's a fact about what arrived on the wire.
      this.getBus().publish({
        topic: 'ospf.lsa.received',
        payload: {
          ...this.routerRef(),
          iface: iface.name,
          fromRouterId: neighbor.routerId,
          lsa: this.headerOf(lsa),
        },
      });

      const key = makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter);
      const areaDB = this.lsdb.areas.get(iface.areaId);

      for (const [, nbr] of iface.neighbors) {
        nbr.lsRequestList = nbr.lsRequestList.filter(
          (h) => makeLSDBKey(h.lsType, h.linkStateId, h.advertisingRouter) !== key,
        );
      }

      const existing = this.lookupLSA(iface.areaId, lsa.lsType, lsa.linkStateId, lsa.advertisingRouter);

      if (lsa.lsAge >= OSPF_MAX_AGE && (!existing || this.isNewerLSA(lsa, existing))) {
        ackedHeaders.push(this.extractHeader(lsa));
        if (existing) {
          if (lsa.lsType === 5) this.lsdb.external.delete(key);
          else areaDB?.delete(key);
          this.lsArrivalTimes.delete(key);
          lsdbChanged = true;
          if (lsa.lsType === 1 || lsa.lsType === 2) topologyChanged = true;
          const maxAgeExclude = (iface.networkType === 'broadcast' || iface.networkType === 'nbma')
            ? ifaceName : null;
          this.evictOlderInstances(iface.areaId, lsa);
          this.floodLSA(iface.areaId, lsa, maxAgeExclude);
        }
        continue;
      }

      if (!existing || this.isNewerLSA(lsa, existing)) {
        if (this.isSelfOriginated(lsa)) {
          ackedHeaders.push(this.extractHeader(lsa));
          this.takeBackSelfOriginated(iface.areaId, lsa);
          continue;
        }
        // MinLSArrival (RFC 2328 §13, step 5b): rate-limit acceptance of any
        // instance of the same LSA (same LS type / Link State ID / Adv Router)
        // to at most once per MinLSArrival (1 second).  This applies regardless
        // of whether the incoming LSA has a higher sequence number.
        const arrKey = makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter);
        const now = this.now();
        if (!this.batchConvergence && existing && this.lsArrivalTimes.has(arrKey)) {
          const lastArrival = this.lsArrivalTimes.get(arrKey)!;
          if (now - lastArrival < OSPF_MIN_LS_ARRIVAL * 1000) {
            continue; // Drop — arrived too quickly (MinLSArrival)
          }
        }
        this.lsArrivalTimes.set(arrKey, now);

        // Install the LSA
        this.installLSA(iface.areaId, lsa);
        lsdbChanged = true;
        if (lsa.lsType === 1 || lsa.lsType === 2) topologyChanged = true;

        // Remove this LSA from ALL neighbors' request lists — not just the sender's.
        // In broadcast topologies, multiple neighbors may deliver the same LSA
        // simultaneously; removing from only the sender leaves the LSA in other
        // neighbors' lists, causing an infinite sendLSRequest loop.
        for (const [, nbr] of iface.neighbors) {
          nbr.lsRequestList = nbr.lsRequestList.filter(
            h => !(h.lsType === lsa.lsType && h.linkStateId === lsa.linkStateId && h.advertisingRouter === lsa.advertisingRouter)
          );
        }

        // Flood to other neighbors.
        // For P2P/P2MP: no interface exclusion (the only path back is through the same interface;
        //   MinLSArrival prevents a flood-back loop since the reflected LSA arrives at t=0).
        // For broadcast/NBMA: exclude the incoming interface (flood via DR only).
        const floodExclude = (iface.networkType === 'broadcast' || iface.networkType === 'nbma')
          ? ifaceName : null;
        this.evictOlderInstances(iface.areaId, lsa);
        this.floodLSA(iface.areaId, lsa, floodExclude);

        // Acknowledge
        ackedHeaders.push(this.extractHeader(lsa));
      } else if (this.isSameInstance(lsa, existing)) {
        const queued = neighbor.lsRetransmissionList.some((entry) => sameLsa(entry, lsa));
        if (queued) this.dropFromRetransmission(neighbor, lsa);
        else ackedHeaders.push(this.extractHeader(lsa));
      }
    }

    // Send LSAck
    if (ackedHeaders.length > 0) {
      const ack: OSPFLSAckPacket = {
        type: 'ospf',
        version: OSPF_VERSION_2,
        packetType: 5,
        routerId: this.config.routerId,
        areaId: iface.areaId,
        lsaHeaders: ackedHeaders,
      };
      this.dispatchOutgoing(iface.name, ack, srcIP);
    }

    // Check if loading is done for ALL Loading neighbors on this interface.
    // In broadcast topologies, installing one LSA may satisfy multiple neighbors'
    // requests simultaneously (because all neighbors' lsRequestLists were updated).
    for (const [, nbr] of iface.neighbors) {
      if (nbr.state === 'Loading' && nbr.lsRequestList.length === 0) {
        this.neighborEvent(iface, nbr, 'LoadingDone');
      } else if (!reentrant && nbr.state === 'Loading' && nbr.lsRequestList.length > 0) {
        // Only send the next LSR batch from the outermost processLSUpdate call.
        // Recursive calls (reentrant=true) skip this to prevent stack overflow via
        // the sendLSRequest → sendCallback → processLSRequest → processLSUpdate chain.
        this.sendLSRequest(iface, nbr);
      }
    }

    // Schedule SPF if LSDB changed
    if (lsdbChanged) {
      this.scheduleSPF(topologyChanged);
    }

    if (!reentrant) this.insideProcessLSUpdate = false;
  }

  /**
   * Process incoming LS Acknowledgment
   */
  processLSAck(ifaceName: string, srcIP: string, ack: OSPFLSAckPacket): void {
    this.dispatchIncoming(ifaceName, ack, srcIP);
    const iface = this.resolveVLIface(ifaceName, ack.routerId, ack.areaId)
      ?? this.interfaces.get(ifaceName);
    if (!iface) return;

    const neighbor = this.findNeighborByIP(iface, srcIP);
    if (!neighbor) return;

    for (const header of ack.lsaHeaders) this.dropFromRetransmission(neighbor, header);
  }

  private findNeighborByIP(iface: OSPFInterface, srcIP: string): OSPFNeighbor | null {
    for (const [, neighbor] of iface.neighbors) {
      if (neighbor.ipAddress === srcIP) return neighbor;
    }
    return null;
  }

  // ─── LSA Comparison (RFC 2328 §13.1) ──────────────────────────

  private isNewerLSA(a: LSAHeader, b: LSAHeader): boolean {
    if (a.lsSequenceNumber !== b.lsSequenceNumber) {
      return a.lsSequenceNumber > b.lsSequenceNumber;
    }
    if (a.checksum !== b.checksum) {
      return a.checksum > b.checksum;
    }
    if (a.lsAge === OSPF_MAX_AGE && b.lsAge !== OSPF_MAX_AGE) return true;
    if (b.lsAge === OSPF_MAX_AGE && a.lsAge !== OSPF_MAX_AGE) return false;
    if (Math.abs(a.lsAge - b.lsAge) > 900) {
      return a.lsAge < b.lsAge; // Younger (lower age) is newer
    }
    return false; // Same
  }

  private isSameInstance(a: LSAHeader, b: LSAHeader): boolean {
    return !this.isNewerLSA(a, b) && !this.isNewerLSA(b, a);
  }

  // ─── LSDB Management ──────────────────────────────────────────

  private originateOwnLSA<T extends LSA>(areaId: string, lsa: T): T {
    const key = makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter);
    const current = this.lookupLSA(areaId, lsa.lsType, lsa.linkStateId, lsa.advertisingRouter) as T | undefined;
    if (current && current.lsAge < OSPF_MAX_AGE && lsaContents(current) === lsaContents(lsa)) {
      this.cancelDeferredOrigination(key);
      return current;
    }
    const last = this.lastOriginationAt.get(key);
    const wait = this.batchConvergence || last === undefined ? 0 : last + OSPF_MIN_LS_INTERVAL * 1000 - this.now();
    if (wait > 0) {
      this.deferOrigination(key, areaId, lsa, wait);
      return current ?? lsa;
    }
    return this.originateNow(areaId, key, lsa, current);
  }

  private originateNow<T extends LSA>(areaId: string, key: LSDBKey, lsa: T, current: LSA | undefined): T {
    this.cancelDeferredOrigination(key);
    this.installOwnInstance(areaId, key, { ...lsa, lsAge: 0, lsSequenceNumber: this.nextSequenceFor(key, current) });
    return this.lookupLSA(areaId, lsa.lsType, lsa.linkStateId, lsa.advertisingRouter) as T;
  }

  private installOwnInstance(areaId: string, key: LSDBKey, lsa: LSA): void {
    this.lastOriginationAt.set(key, this.now());
    this.lsaOriginatedCount++;
    this.installLSA(areaId, lsa);
    this.floodLSA(areaId, lsa, null);
  }

  private nextSequenceFor(key: LSDBKey, current: LSAHeader | undefined): number {
    const last = Math.max(current?.lsSequenceNumber ?? 0, this.lastSequence.get(key) ?? 0);
    const next = last === 0 ? OSPF_INITIAL_SEQUENCE_NUMBER : last + 1;
    this.lastSequence.set(key, next);
    return next;
  }

  private deferOrigination(key: LSDBKey, areaId: string, lsa: LSA, wait: number): void {
    const pending = this.deferredOriginations.get(key);
    if (pending) {
      pending.lsa = lsa;
      pending.areaId = areaId;
      return;
    }
    const timer = this.timers.setTimeout(() => {
      const due = this.deferredOriginations.get(key);
      if (!due) return;
      this.deferredOriginations.delete(key);
      const current = this.lookupLSA(due.areaId, due.lsa.lsType, due.lsa.linkStateId, due.lsa.advertisingRouter);
      if (current && current.lsAge < OSPF_MAX_AGE && lsaContents(current) === lsaContents(due.lsa)) return;
      this.originateNow(due.areaId, key, due.lsa, current);
    }, wait);
    this.deferredOriginations.set(key, { areaId, lsa, timer });
  }

  private isSelfOriginated(lsa: LSAHeader): boolean {
    if (lsa.advertisingRouter === this.config.routerId) return true;
    if (lsa.lsType !== 2) return false;
    return [...this.interfaces.values()].some((iface) => iface.ipAddress === lsa.linkStateId);
  }

  private takeBackSelfOriginated(areaId: string, stale: LSA): void {
    const key = makeLSDBKey(stale.lsType, stale.linkStateId, stale.advertisingRouter);
    this.lastSequence.set(key, Math.max(this.lastSequence.get(key) ?? 0, stale.lsSequenceNumber));
    this.cancelDeferredOrigination(key);
    const current = this.lookupLSA(areaId, stale.lsType, stale.linkStateId, stale.advertisingRouter);
    if (current && current.lsAge < OSPF_MAX_AGE) {
      this.installOwnInstance(areaId, key, { ...current, lsAge: 0, lsSequenceNumber: this.nextSequenceFor(key, current) } as LSA);
      return;
    }
    this.floodLSA(areaId, { ...stale, lsAge: OSPF_MAX_AGE } as LSA, null);
  }

  private cancelDeferredOrigination(key: LSDBKey): void {
    const pending = this.deferredOriginations.get(key);
    if (!pending) return;
    this.timers.clear(pending.timer);
    this.deferredOriginations.delete(key);
  }

  installLSA(areaId: string, lsa: LSA): void {
    // Always (re-)compute the checksum so that locally originated LSAs and
    // test fixtures with arbitrary placeholder values (e.g. 0x1234) carry a
    // valid Fletcher-16 before they are stored or forwarded.
    lsa.checksum = computeOSPFLSAChecksum(lsa);

    const key = makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter);

    if (lsa.lsType === 5) {
      this.lsdb.external.set(key, lsa as ExternalLSA);
    } else if (lsa.lsType === 7) {
      // Type 7 (NSSA External) is area-scoped — stored in area LSDB
      let areaDB = this.lsdb.areas.get(areaId);
      if (!areaDB) {
        areaDB = new Map();
        this.lsdb.areas.set(areaId, areaDB);
      }
      areaDB.set(key, lsa);

      // ABR auto-translation: if we are an ABR connected to backbone, translate Type 7 → Type 5
      const area = this.config.areas.get(areaId);
      if (area?.type === 'nssa' && this.isABR() && lsa.advertisingRouter !== this.config.routerId) {
        this.translateNSSAtoExternal(lsa as NSSAExternalLSA);
      }
    } else {
      let areaDB = this.lsdb.areas.get(areaId);
      if (!areaDB) {
        areaDB = new Map();
        this.lsdb.areas.set(areaId, areaDB);
      }
      areaDB.set(key, lsa);
    }

    // Reactive flow: just emit. The SignalRefreshActor refreshes
    // `lsdbSummary` and the SpfActor decides whether to schedule SPF
    // (full vs partial, gated on `spfRunning`).
    this.getBus().publish({
      topic: 'ospf.lsa.installed',
      payload: { ...this.routerRef(), areaId, lsa: this.headerOf(lsa) },
    });
  }

  lsaIsNewer(a: LSA, b: LSA): boolean {
    return this.isNewerLSA(a, b);
  }

  lookupLSA(areaId: string, lsType: LSAType, linkStateId: string, advertisingRouter: string): LSA | undefined {
    const key = makeLSDBKey(lsType, linkStateId, advertisingRouter);

    if (lsType === 5) {
      return this.lsdb.external.get(key);
    }

    const areaDB = this.lsdb.areas.get(areaId);
    return areaDB?.get(key);
  }

  getLSDB(): LSDB {
    return this.lsdb;
  }

  getAreaLSDB(areaId: string): Map<LSDBKey, LSA> | undefined {
    return this.lsdb.areas.get(areaId);
  }

  getLSDBHeaders(areaId: string): LSAHeader[] {
    const headers: LSAHeader[] = [];
    const areaDB = this.lsdb.areas.get(areaId);
    if (areaDB) {
      for (const lsa of areaDB.values()) {
        headers.push(this.extractHeader(lsa));
      }
    }
    // Include external LSAs
    for (const lsa of this.lsdb.external.values()) {
      headers.push(this.extractHeader(lsa));
    }
    return headers;
  }

  getLSDBCount(): number {
    let count = 0;
    for (const areaDB of this.lsdb.areas.values()) {
      count += areaDB.size;
    }
    count += this.lsdb.external.size;
    return count;
  }

  private extractHeader(lsa: LSA): LSAHeader {
    return {
      lsAge: lsa.lsAge,
      options: lsa.options,
      lsType: lsa.lsType,
      linkStateId: lsa.linkStateId,
      advertisingRouter: lsa.advertisingRouter,
      lsSequenceNumber: lsa.lsSequenceNumber,
      checksum: lsa.checksum,
      length: lsa.length,
    };
  }

  // ─── LSA Origination ──────────────────────────────────────────

  /**
   * Originate a Router-LSA (Type 1) for the given area.
   * RFC 2328 §12.4.1
   */
  originateRouterLSA(areaId: string): RouterLSA {
    const links: RouterLSALink[] = [];
    let flags = 0;

    // Check if we're an ABR (interfaces in multiple areas)
    const areas = new Set<string>();
    for (const [, iface] of this.interfaces) {
      areas.add(iface.areaId);
    }
    if (areas.size > 1) flags |= 0x01; // B-bit: ABR

    // Generate links for each interface in this area
    for (const [, iface] of this.interfaces) {
      if (!areasEqual(iface.areaId, areaId)) continue;
      if (iface.state === 'Down') continue;

      if (iface.networkType === 'loopback') {
        // RFC 2328 §12.4.1.1 : une interface de bouclage est annoncée
        // comme un lien de type 3 dont le LinkID est SON ADRESSE et le
        // LinkData 255.255.255.255 — un hôte isolé, pas le sous-réseau.
        // C'est cela que signifie « treated as a stub Host », et c'est
        // ce qui fait qu'une loopback en /24 est vue en /32 par les
        // voisins tant qu'on n'a pas changé son type de réseau.
        links.push({
          linkId: iface.ipAddress,
          linkData: '255.255.255.255',
          type: 3,
          numTOS: 0,
          metric: 0,
        });
      } else if (iface.networkType === 'point-to-point') {
        // Add point-to-point link for each Full neighbor
        for (const [, neighbor] of iface.neighbors) {
          if (neighbor.state === 'Full') {
            links.push({
              linkId: neighbor.routerId,
              linkData: iface.ipAddress,
              type: 1, // Point-to-point
              numTOS: 0,
              metric: iface.cost,
            });
          }
        }
        // Stub network for the interface subnet
        const networkAddr = this.computeNetwork(iface.ipAddress, iface.mask);
        links.push({
          linkId: networkAddr,
          linkData: iface.mask,
          type: 3, // Stub network
          numTOS: 0,
          metric: iface.cost,
        });
      } else {
        // Broadcast: Transit or Stub
        if (iface.state === 'DR' || iface.state === 'Backup' || iface.state === 'DROther') {
          const hasFullNeighbor = this.hasFullNeighborOnInterface(iface);
          if (hasFullNeighbor && iface.dr !== '0.0.0.0') {
            // Transit network
            links.push({
              linkId: iface.dr,
              linkData: iface.ipAddress,
              type: 2, // Transit network
              numTOS: 0,
              metric: iface.cost,
            });
          } else {
            // Stub network
            const networkAddr = this.computeNetwork(iface.ipAddress, iface.mask);
            links.push({
              linkId: networkAddr,
              linkData: iface.mask,
              type: 3, // Stub network
              numTOS: 0,
              metric: iface.cost,
            });
          }
        } else if (iface.state === 'Waiting' || iface.state === 'Loopback') {
          // Waiting state (no neighbors yet) or Loopback: advertise as stub
          const networkAddr = this.computeNetwork(iface.ipAddress, iface.mask);
          links.push({
            linkId: networkAddr,
            linkData: iface.mask,
            type: 3, // Stub network
            numTOS: 0,
            metric: iface.cost,
          });
        }
      }
    }

    // Virtual link type 4 links (RFC 2328 §12.4.1.1) — only in backbone Router-LSA
    if (isBackboneAreaId(areaId)) {
      for (const [peerRouterId, vl] of this.virtualLinks) {
        const vlNeighbor = vl.iface.neighbors.get(peerRouterId);
        if (vlNeighbor && vlNeighbor.state === 'Full') {
          flags |= 0x04; // V-bit: this router is a virtual link endpoint
          links.push({
            linkId: peerRouterId,
            linkData: vl.iface.ipAddress || '0.0.0.0',
            type: 4, // Virtual link
            numTOS: 0,
            metric: vl.iface.cost,
          });
        }
      }
    }

    const lsa: RouterLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 1,
      linkStateId: this.config.routerId,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 24 + links.length * 12,
      flags,
      numLinks: links.length,
      links,
    };

    return this.originateOwnLSA(areaId, lsa);
  }

  /**
   * Originate a Network-LSA (Type 2) — only if we are the DR.
   * RFC 2328 §12.4.2
   */
  originateNetworkLSA(iface: OSPFInterface): NetworkLSA | null {
    if (iface.state !== 'DR') {
      this.flushOwnLSA(iface.areaId, 2, iface.ipAddress);
      return null;
    }

    const attachedRouters: string[] = [this.config.routerId];

    for (const [, neighbor] of iface.neighbors) {
      if (neighbor.state === 'Full') {
        attachedRouters.push(neighbor.routerId);
      }
    }

    if (attachedRouters.length < 2) {
      this.flushOwnLSA(iface.areaId, 2, iface.ipAddress);
      return null;
    }

    const lsa: NetworkLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 2,
      linkStateId: iface.ipAddress,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 24 + attachedRouters.length * 4,
      networkMask: iface.mask,
      attachedRouters,
    };

    return this.originateOwnLSA(iface.areaId, lsa);
  }

  private hasFullNeighborOnInterface(iface: OSPFInterface): boolean {
    for (const [, neighbor] of iface.neighbors) {
      if (neighbor.state === 'Full') return true;
    }
    return false;
  }

  // ─── ABR / ASBR Detection ──────────────────────────────────────

  /**
   * Returns true if this router has interfaces in more than one area (ABR).
   * RFC 2328 §1.2: A router attached to multiple areas is called an ABR.
   */
  isABR(): boolean {
    const areas = new Set<string>();
    for (const [, iface] of this.interfaces) {
      areas.add(iface.areaId);
    }
    return areas.size > 1;
  }

  /**
   * Returns true if redistribution is configured (ASBR).
   * RFC 2328 §1.2: An ASBR imports routes from other protocols.
   */
  isASBR(): boolean {
    return this.config.redistributeConnected ||
           this.config.redistributeStatic ||
           this.config.redistributeRip ||
           this.config.defaultInformationOriginate;
  }

  /**
   * Configure connected route redistribution.
   */
  setRedistributeConnected(enable: boolean): void {
    this.config.redistributeConnected = enable;
  }

  /**
   * Configure static route redistribution.
   */
  setRedistributeStatic(enable: boolean): void {
    this.config.redistributeStatic = enable;
  }

  setRedistributeRip(enable: boolean): void {
    this.config.redistributeRip = enable;
  }

  // ─── Type 3 Summary LSA (RFC 2328 §12.4.3) ────────────────────

  /**
   * Originate a Summary-LSA (Type 3) for an IP network into the given area.
   * Called by ABR to advertise intra-area routes from one area into another.
   * RFC 2328 §12.4.3
   */
  originateSummaryLSA(intoAreaId: string, network: string, mask: string, metric: number): SummaryLSA {
    const lsa: SummaryLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 3,
      linkStateId: network,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      // 20-byte header + 4 (networkMask) + 4 (TOS count 1B pad + 3B metric) = 28
      length: 28,
      networkMask: mask,
      metric,
    };
    return this.originateOwnLSA(intoAreaId, lsa);
  }

  // ─── Type 4 Summary ASBR LSA (RFC 2328 §12.4.4) ───────────────

  /**
   * Originate a Summary-LSA (Type 4) advertising an ASBR into the given area.
   * Called by ABR when it knows of an ASBR in an adjacent area.
   * RFC 2328 §12.4.4: Link State ID = ASBR Router ID, networkMask = 0.0.0.0.
   */
  originateASBRSummaryLSA(intoAreaId: string, asbrRouterId: string, metric: number): ASBRSummaryLSA {
    const lsa: ASBRSummaryLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 4,
      linkStateId: asbrRouterId,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 28,
      networkMask: '0.0.0.0',
      metric,
    };
    return this.originateOwnLSA(intoAreaId, lsa);
  }

  // ─── Type 7 NSSA External LSA (RFC 3101) ───────────────────────

  /**
   * Originate an NSSA-External-LSA (Type 7) for an external route.
   * Only originated by ASBRs in NSSA areas.
   * RFC 3101 §2.4
   */
  originateNSSAExternalLSA(
    areaId: string,
    network: string,
    mask: string,
    metric: number,
    metricType: 1 | 2 = 2,
    forwardingAddress: string = '0.0.0.0',
  ): NSSAExternalLSA {
    const lsa: NSSAExternalLSA = {
      lsAge: 0,
      // N-bit (0x08) set to indicate NSSA LSA; E-bit also set
      options: 0x08 | 0x02,
      lsType: 7,
      linkStateId: network,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      // Same structure as Type 5: 20-byte header + 16 bytes body = 36
      length: 36,
      networkMask: mask,
      metricType,
      metric,
      forwardingAddress,
      externalRouteTag: 0,
    };
    return this.originateOwnLSA(areaId, lsa);
  }

  /**
   * Translate an NSSA-External-LSA (Type 7) into an AS-External-LSA (Type 5).
   * Called by the ABR with the highest Router ID when it receives a Type 7.
   * RFC 3101 §3.2: The ABR becomes the advertising router of the Type 5.
   */
  translateNSSAtoExternal(nssaLsa: NSSAExternalLSA): ExternalLSA {
    const lsa: ExternalLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 5,
      linkStateId: nssaLsa.linkStateId,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 36,
      networkMask: nssaLsa.networkMask,
      metricType: nssaLsa.metricType,
      metric: nssaLsa.metric,
      forwardingAddress: nssaLsa.forwardingAddress,
      externalRouteTag: nssaLsa.externalRouteTag,
    };
    return this.originateOwnLSA(OSPF_BACKBONE_AREA, lsa);
  }

  /**
   * Originate an AS-External-LSA (Type 5) for a redistributed route.
   * Type 5 LSAs are AS-wide and stored in the external LSDB.
   * RFC 2328 §12.4.5
   */
  originateExternalLSA(
    network: string,
    mask: string,
    metric: number,
    metricType: 1 | 2 = 2,
    forwardingAddress: string = '0.0.0.0',
  ): ExternalLSA {
    const lsa: ExternalLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 5,
      linkStateId: network,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 36,
      networkMask: mask,
      metricType,
      metric,
      forwardingAddress,
      externalRouteTag: 0,
    };
    return this.originateOwnLSA(OSPF_BACKBONE_AREA, lsa);
  }

  /**
   * Redistribute an external route into OSPF.
   * Automatically chooses Type 7 for NSSA areas and Type 5 for normal/backbone areas.
   * Cisco equivalent: `redistribute <protocol>` on an ASBR.
   * RFC 3101 §2.4, RFC 2328 §12.4.5
   */
  redistributeExternalRoute(
    network: string,
    mask: string,
    metric: number,
    metricType: 1 | 2 = 2,
    forwardingAddress: string = '0.0.0.0',
  ): void {
    // Collect all areas this router has interfaces in
    const usedAreaIds = new Set<string>();
    for (const [, iface] of this.interfaces) {
      usedAreaIds.add(iface.areaId);
    }

    let generatedType5 = false;
    for (const areaId of usedAreaIds) {
      const area = this.config.areas.get(areaId);
      if (area?.type === 'nssa') {
        // NSSA area: originate Type 7 (area-scoped)
        this.originateNSSAExternalLSA(areaId, network, mask, metric, metricType, forwardingAddress);
      } else if (!generatedType5) {
        // Normal/backbone: originate Type 5 once (AS-wide)
        this.originateExternalLSA(network, mask, metric, metricType, forwardingAddress);
        generatedType5 = true;
      }
    }
    // Fallback: no interfaces configured yet — originate Type 5
    if (!generatedType5 && usedAreaIds.size === 0) {
      this.originateExternalLSA(network, mask, metric, metricType, forwardingAddress);
    }
    this.redistributedPrefixes.set(redistributedPrefixKey(network, mask), { network, mask });
  }

  replaceRedistributedRoutes(routes: readonly RedistributedRoute[]): void {
    const wanted = new Set<string>();
    for (const route of routes) {
      wanted.add(redistributedPrefixKey(route.network, route.mask));
      this.redistributeExternalRoute(route.network, route.mask, route.metric, route.metricType);
    }
    for (const [key, prefix] of [...this.redistributedPrefixes]) {
      if (!wanted.has(key)) this.withdrawExternalRoute(prefix.network, prefix.mask);
    }
  }

  withdrawExternalRoute(network: string, mask: string): void {
    this.redistributedPrefixes.delete(redistributedPrefixKey(network, mask));
    this.flushOwnLSA(OSPF_BACKBONE_AREA, 5, network);
    for (const [areaId, area] of this.config.areas) {
      if (area.type === 'nssa') this.flushOwnLSA(areaId, 7, network);
    }
  }

  // ─── LSA Flooding (RFC 2328 §13.3) ─────────────────────────────

  private floodLSA(areaId: string, lsa: LSA, excludeIface: string | null): void {
    for (const [ifName, iface] of this.interfaces) {
      if (ifName === excludeIface) continue;
      if (!areasEqual(iface.areaId, areaId) && lsa.lsType !== 5) continue;
      if (iface.passive) continue;
      // RFC 2328 §12.4.5 / RFC 3101 §3.4: AS-external-LSAs (Type 5) are never
      // flooded into stub, totally-stubby, or NSSA areas — that's the whole
      // point of those area types. Type 7 already carries the NSSA-internal
      // equivalent; a stub/totally-stubby area gets only the default route.
      if (lsa.lsType === 5) {
        const ifaceAreaType = this.config.areas.get(iface.areaId)?.type;
        if (ifaceAreaType === 'stub' || ifaceAreaType === 'totally-stubby' || ifaceAreaType === 'nssa') continue;
      }

      for (const [, neighbor] of iface.neighbors) {
        if (neighbor.state === 'Full' || neighbor.state === 'Exchange' || neighbor.state === 'Loading') {
          this.queueForRetransmission(iface, neighbor, lsa);

          const lsu: OSPFLSUpdatePacket = {
            type: 'ospf',
            version: OSPF_VERSION_2,
            packetType: 4,
            routerId: this.config.routerId,
            areaId,
            numLSAs: 1,
            lsas: [lsa],
          };

          // Send to DR/BDR on broadcast, or directly on P2P
          const destIP = iface.networkType === 'broadcast'
            ? OSPF_ALL_SPF_ROUTERS.toString()
            : neighbor.ipAddress;

          this.dispatchOutgoing(iface.name, lsu, destIP);
        }
      }
    }
  }

  /**
   * Force a re-flood of every self-originated LSA currently held in the LSDB,
   * over real LSU frames (RFC 2328 §13.3). Receiving routers supersede any
   * stale instance they still hold (lower sequence) via {@link processLSUpdate}.
   */
  refloodSelfOriginatedLSAs(): void {
    for (const [areaId, areaDB] of this.lsdb.areas) {
      for (const [, lsa] of areaDB) {
        if (lsa.advertisingRouter !== this.config.routerId) continue;
        if (lsa.lsAge >= OSPF_MAX_AGE) continue;
        this.floodLSA(areaId, lsa, null);
      }
    }
    // Type-5 (AS-external) LSAs live in the AS-wide external LSDB, not in any
    // area's LSDB — they need their own reflood pass, or a late-forming
    // adjacency (still converging when the LSA was first originated) never
    // gets the redistributed/default route at all.
    for (const [, lsa] of this.lsdb.external) {
      if (lsa.advertisingRouter !== this.config.routerId) continue;
      if (lsa.lsAge >= OSPF_MAX_AGE) continue;
      this.floodLSA(OSPF_BACKBONE_AREA, lsa, null);
    }
  }

  // ─── SPF Calculation (Dijkstra - RFC 2328 §16) ─────────────────

  /**
   * Schedule an SPF calculation.
   * @param isTopologyChange  true  → topology (Type 1/2 LSA) changed → full Dijkstra required
   *                          false → only leaves/summaries/externals changed → partial SPF
   *
   * If a full-SPF is already pending, a subsequent partial-SPF request does NOT downgrade it.
   * If a partial-SPF is pending and a full-SPF arrives, the pending run is upgraded to full.
   */
  scheduleSPF(isTopologyChange = true): void {
    // Re-entry guard: when SPF is currently running (e.g. during ABR
    // summary origination which calls installLSA, which the SpfActor
    // would otherwise relay back here), simply ignore the request —
    // the in-flight run already covers the change.
    if (this.spfRunning) return;

    // Upgrade a pending partial to full if needed; never downgrade full → partial.
    if (isTopologyChange) this.spfNeedsFullRun = true;

    // Exponential back-off (RFC 2328 §16.5 / Cisco 'timers throttle spf'):
    //   - First SPF after a quiet period → use initial delay, reset hold counter
    //   - Rapid re-schedules                → use current hold, double it for next time
    const now = this.now();
    const timeSinceLastRun = now - this.spfLastRunAt;

    let delay: number;
    if (!this.spfPending) {
      // First schedule after idle: use initial delay
      if (this.spfLastRunAt === 0 || timeSinceLastRun > this.spfThrottleMax) {
        delay = this.spfThrottleInitial;
        this.spfCurrentHold = this.spfThrottleHold;
      } else {
        delay = this.spfCurrentHold;
        this.spfCurrentHold = Math.min(this.spfCurrentHold * 2, this.spfThrottleMax);
      }
    } else {
      // Already pending — always cancel and reschedule with the configured delay so
      // callers (e.g. setThrottleSPF followed by scheduleSPF) get the right timer.
      if (this.spfLastRunAt === 0 || timeSinceLastRun > this.spfThrottleMax) {
        delay = this.spfThrottleInitial;
        this.spfCurrentHold = this.spfThrottleHold;
      } else {
        delay = this.spfCurrentHold;
        this.spfCurrentHold = Math.min(this.spfCurrentHold * 2, this.spfThrottleMax);
      }
    }

    this.spfPending = true;
    if (this.spfTimer) this.timers.clear(this.spfTimer);
    this.spfTimer = this.timers.setTimeout(() => {
      this.spfPending = false;
      this.spfTimer = null;
      this.spfLastRunAt = this.now();
      if (this.spfNeedsFullRun) {
        this.spfNeedsFullRun = false;
        this.runSPF();
      } else {
        this.runPartialSPF();
      }
    }, delay);
  }

  /**
   * Configure SPF throttle timers (Cisco: 'timers throttle spf <initial> <hold> <max>').
   * RFC 2328 §16.5: prevents SPF thrashing on rapid topology changes.
   * @param initial  Initial delay before first SPF (ms)
   * @param hold     Base hold interval; doubles on each rapid re-schedule (ms)
   * @param max      Maximum hold interval (ms)
   */
  setThrottleSPF(initial: number, hold: number, max: number): void {
    this.spfThrottleInitial = initial;
    this.spfThrottleHold = hold;
    this.spfThrottleMax = max;
    this.spfCurrentHold = hold;
  }

  getThrottleSPFConfig(): { initial: number; hold: number; max: number } {
    return {
      initial: this.spfThrottleInitial,
      hold: this.spfThrottleHold,
      max: this.spfThrottleMax,
    };
  }

  /** Return the type of SPF that was last executed ('full', 'partial', or null if never run). */
  getLastSPFType(): 'full' | 'partial' | null {
    return this.lastSPFType;
  }

  /**
   * Run Dijkstra's SPF algorithm on the LSDB (full recalculation).
   * RFC 2328 §16.1–§16.4
   * If this router is an ABR, also originates Type 3/4 Summary LSAs.
   */
  runSPF(): OSPFRouteEntry[] {
    const startedAt = this.getScheduler().now();
    this.spfRunning = true;
    this.lastSPFType = 'full';
    this.spfRunCount++;
    this.lastSpfAt = startedAt;
    this.ospfRoutes = [];

    // Step 1: Compute intra-area + inter-area routes for each area via Dijkstra
    const intraAreaRoutesByArea = new Map<string, OSPFRouteEntry[]>();
    for (const [areaId] of this.config.areas) {
      this.spfRunsByArea.set(areaId, (this.spfRunsByArea.get(areaId) ?? 0) + 1);
      const { routes: areaRoutes, tree } = this.runSPFForArea(areaId);
      intraAreaRoutesByArea.set(areaId, [...areaRoutes, ...this.attachedStubRoutes(areaId)]);
      this.spfTreeCache.set(areaId, tree);
      this.ospfRoutes.push(...areaRoutes);
    }

    // Step 2: Merge equal-cost routes to the same destination (ECMP deduplication)
    this.ospfRoutes = this.mergeRoutesByDestination(this.ospfRoutes);

    // Step 3: Process external routes (Type 5 / Type 7) — RFC 2328 §16.4
    const externalRoutes = this.processExternalRoutes(this.spfTreeCache, this.ospfRoutes);
    this.ospfRoutes.push(...externalRoutes);

    // Step 4: If ABR, originate Type 3 Summary LSAs into other areas
    if (this.isABR()) {
      this.originateSummariesAsABR(intraAreaRoutesByArea);
    }

    this.spfRunning = false;

    // Reactive flow: emit ospf.spf.run + ospf.routes-recomputed. The
    // SignalRefreshActor refreshes routes/runtime signals.
    const runtimeMs = Math.max(0, this.getScheduler().now() - startedAt);
    const bus = this.getBus();
    bus.publish({
      topic: 'ospf.spf.run',
      payload: {
        ...this.routerRef(),
        kind: 'full',
        runtimeMs,
        routesCount: this.ospfRoutes.length,
        runIndex: this.spfRunCount,
      },
    });
    bus.publish({
      topic: 'ospf.routes-recomputed',
      payload: { ...this.routerRef(), routes: [...this.ospfRoutes] },
    });

    return this.ospfRoutes;
  }

  /**
   * Partial SPF: re-use the cached SPF tree (skip Dijkstra), only recompute
   * inter-area and external routes.  Called when only Type 3/4/5/7 LSAs changed.
   * RFC 2328: equivalent to re-running §16.2–§16.4 without §16.1.
   */
  private runPartialSPF(): void {
    const startedAt = this.getScheduler().now();
    this.spfRunning = true;
    this.lastSPFType = 'partial';

    // Rebuild routes from the cached tree (no Dijkstra re-run)
    const intraAreaRoutesByArea = new Map<string, OSPFRouteEntry[]>();
    const allRoutes: OSPFRouteEntry[] = [];

    for (const [areaId] of this.config.areas) {
      const tree = this.spfTreeCache.get(areaId);
      if (!tree) continue;

      const routes = this.buildRoutesFromTree(areaId, tree);
      intraAreaRoutesByArea.set(areaId, routes);
      allRoutes.push(...routes);
    }

    // ECMP merge
    const merged = this.mergeRoutesByDestination(allRoutes);

    // External routes
    const externalRoutes = this.processExternalRoutes(this.spfTreeCache, merged);
    merged.push(...externalRoutes);

    this.ospfRoutes = merged;
    this.spfRunning = false;

    const runtimeMs = Math.max(0, this.getScheduler().now() - startedAt);
    const bus = this.getBus();
    bus.publish({
      topic: 'ospf.spf.run',
      payload: {
        ...this.routerRef(),
        kind: 'partial',
        runtimeMs,
        routesCount: this.ospfRoutes.length,
        runIndex: this.spfRunCount,
      },
    });
    bus.publish({
      topic: 'ospf.routes-recomputed',
      payload: { ...this.routerRef(), routes: [...this.ospfRoutes] },
    });
  }

  /**
   * ABR summary origination (RFC 2328 §12.4.3 / §12.4.4).
   * For each intra-area route in area A, originate a Type 3 LSA into every
   * other area B connected to this ABR.
   * For each ASBR (Router-LSA with E-bit) found in an area, originate a
   * Type 4 LSA into every other area.
   */
  /**
   * Originate Type 3 / Type 4 Summary LSAs for each intra-area route into all
   * other areas (RFC 2328 §12.4.3).  Handles:
   *  - Totally-stubby and Totally-NSSA areas (skip Type 3; inject Type 3 default)
   *  - NSSA default-information-originate (inject Type 7 default)
   *  - Area ranges (aggregate + suppress individual routes)
   *
   * Exposed as public so unit tests can drive it with hand-crafted route maps
   * without running full SPF.
   */
  originateSummariesAsABR(intraAreaRoutesByArea: Map<string, OSPFRouteEntry[]>): void {
    const myAreas = Array.from(this.config.areas.keys());
    const nssaDefaultsDone = new Set<string>(); // avoid duplicate default per target area

    for (const sourceAreaId of myAreas) {
      const routes = intraAreaRoutesByArea.get(sourceAreaId) ?? [];

      // Determine which routes to propagate from this source area:
      //   – From a non-backbone area: propagate only intra-area routes (to backbone and other areas).
      //   – From the backbone: propagate intra-area routes AND inter-area routes that were learned
      //     from other areas (RFC 2328 §12.4.3: backbone routes propagated into non-backbone areas).
      const intraRoutes = routes.filter(r => {
        if (r.network === '0.0.0.0') return false;
        if (r.routeType === 'intra-area') return true;
        // Backbone inter-area routes (learned from other areas via Type 3 LSAs) should be
        // propagated into non-backbone areas — this is the backbone pass-through function.
        if (r.routeType === 'inter-area' && isBackboneAreaId(sourceAreaId)) return true;
        return false;
      });

      for (const targetAreaId of myAreas) {
        if (targetAreaId === sourceAreaId) continue;

        const targetArea = this.config.areas.get(targetAreaId);

        // Skip Type 3 into totally-stubby areas
        if (targetArea?.type === 'totally-stubby') continue;

        // Skip Type 3 into Totally NSSA areas (will inject default below)
        if (targetArea?.type === 'nssa' && targetArea.nssaNoSummary) continue;

        // Apply area ranges from the source area
        const { individual, aggregates } = this.applyAreaRanges(sourceAreaId, intraRoutes);

        for (const route of individual) {
          this.originateSummaryLSA(targetAreaId, route.network, route.mask, route.cost);
        }
        for (const [, agg] of aggregates) {
          if (agg.advertise) {
            this.originateSummaryLSA(targetAreaId, agg.network, agg.mask, agg.metric);
          }
        }

        // Type 4 ASBR summaries — do not flood into NSSA (RFC 3101 §3.4)
        if (targetArea?.type !== 'nssa') {
          const sourceDB = this.lsdb.areas.get(sourceAreaId);
          if (sourceDB) {
            for (const [, lsa] of sourceDB) {
              if (lsa.lsType !== 1) continue;
              const rLsa = lsa as RouterLSA;
              if ((rLsa.flags & 0x02) === 0) continue; // E-bit not set
              if (rLsa.advertisingRouter === this.config.routerId) continue;
              const asbrVertex = routes.find(rt => rt.advertisingRouter === rLsa.advertisingRouter);
              const metric = asbrVertex ? asbrVertex.cost : 1;
              this.originateASBRSummaryLSA(targetAreaId, rLsa.advertisingRouter, metric);
            }
          }
        }
      }
    }

    // Post-pass: NSSA-specific defaults (once per target area)
    for (const [areaId, area] of this.config.areas) {
      if (area.type !== 'nssa') continue;
      if (nssaDefaultsDone.has(areaId)) continue;
      nssaDefaultsDone.add(areaId);

      // Totally NSSA: inject Type 3 default (0.0.0.0/0) into the area
      if (area.nssaNoSummary) {
        this.originateSummaryLSA(areaId, '0.0.0.0', '0.0.0.0', 1);
      }

      // nssa default-information-originate: inject Type 7 default
      if (area.nssaDefaultInfoOriginate) {
        this.originateNSSAExternalLSA(areaId, '0.0.0.0', '0.0.0.0', 1);
      }
    }
  }

  // ─── Area Range helpers ─────────────────────────────────────────

  /**
   * Apply area ranges to a list of routes from a given area.
   * Returns individual routes (not covered by any range) and aggregate entries
   * (one per matching range, with metric = max covered route cost).
   */
  private applyAreaRanges(
    areaId: string,
    routes: OSPFRouteEntry[],
  ): {
    individual: OSPFRouteEntry[];
    aggregates: Map<string, { network: string; mask: string; metric: number; advertise: boolean }>;
  } {
    const area = this.config.areas.get(areaId);
    const ranges = area?.ranges ?? [];

    if (ranges.length === 0) {
      return { individual: [...routes], aggregates: new Map() };
    }

    const aggregates = new Map<string, { network: string; mask: string; metric: number; advertise: boolean }>();
    const individual: OSPFRouteEntry[] = [];

    for (const route of routes) {
      const match = ranges.find(r => this.routeInRange(route.network, route.mask, r.network, r.mask));
      if (match) {
        const key = `${match.network}:${match.mask}`;
        const existing = aggregates.get(key);
        if (!existing) {
          aggregates.set(key, { network: match.network, mask: match.mask, metric: route.cost, advertise: match.advertise });
        } else if (route.cost > existing.metric) {
          existing.metric = route.cost;
        }
        // Individual route is suppressed (omitted from `individual`)
      } else {
        individual.push(route);
      }
    }

    return { individual, aggregates };
  }

  /**
   * Returns true when routeNet/routeMask is a subnet of (or equal to) rangeNet/rangeMask.
   * The range mask must be at least as general (shorter prefix) as the route mask.
   */
  private routeInRange(
    routeNet: string, routeMask: string,
    rangeNet: string, rangeMask: string,
  ): boolean {
    const rMask    = this.ipToNum(rangeMask);
    // Use >>> 0 after each & to stay in unsigned territory for comparison
    const rNet     = (this.ipToNum(rangeNet)  & rMask) >>> 0;
    const route    = (this.ipToNum(routeNet)  & rMask) >>> 0;
    const rMaskNum = this.ipToNum(routeMask);
    // The range mask must be at least as long (more specific) as the range mask
    return route === rNet && ((rMaskNum & rMask) >>> 0) === rMask;
  }

  private ipToNum(ip: string): number {
    return ip.split('.').reduce((acc: number, oct: string) => (acc << 8) | parseInt(oct, 10), 0) >>> 0;
  }

  /** Run Dijkstra for one area; return both the SPF tree and derived routes. */
  private runSPFForArea(areaId: string): { routes: OSPFRouteEntry[]; tree: Map<string, SPFVertex> } {
    const areaDB = this.lsdb.areas.get(areaId);
    const emptyTree = new Map<string, SPFVertex>();
    if (!areaDB) return { routes: [], tree: emptyTree };

    // ── Dijkstra ────────────────────────────────────────────────────────────
    const tree: Map<string, SPFVertex> = new Map();
    const candidates: SPFVertex[] = [];

    // Start with our own Router-LSA
    const rootKey = makeLSDBKey(1, this.config.routerId, this.config.routerId);
    const rootLSA = areaDB.get(rootKey) as RouterLSA | undefined;
    if (!rootLSA) return { routes: [], tree: emptyTree };

    const rootVertex: SPFVertex = {
      id: this.config.routerId,
      type: 'router',
      distance: 0,
      parent: null,
      lsa: rootLSA,
      nextHop: null,
      outInterface: null,
    };
    tree.set(rootVertex.id, rootVertex);

    this.addCandidatesFromVertex(rootVertex, areaId, areaDB, tree, candidates);

    while (candidates.length > 0) {
      candidates.sort((a, b) => a.distance - b.distance);
      const best = candidates.shift()!;
      tree.set(OSPFEngine.spfVertexKey(best.type, best.id), best);
      this.addCandidatesFromVertex(best, areaId, areaDB, tree, candidates);
    }
    // ── End Dijkstra ─────────────────────────────────────────────────────────

    const routes = this.buildRoutesFromTree(areaId, tree);
    return { routes, tree };
  }

  /**
   * Build intra-area + inter-area routes from a pre-computed SPF tree.
   * Used by both full SPF (fresh tree) and partial SPF (cached tree).
   */
  private attachedStubRoutes(areaId: string): OSPFRouteEntry[] {
    const own = this.lookupLSA(areaId, 1, this.config.routerId, this.config.routerId) as RouterLSA | undefined;
    if (!own) return [];
    return own.links.filter((link) => link.type === 3).map((link) => ({
      network: link.linkId,
      mask: link.linkData,
      routeType: 'intra-area' as const,
      areaId,
      nextHop: '',
      iface: [...this.interfaces.values()].find((iface) => areasEqual(iface.areaId, areaId)
        && this.computeNetwork(iface.ipAddress, link.linkData) === link.linkId)?.name ?? '',
      cost: link.metric,
      advertisingRouter: this.config.routerId,
    }));
  }

  private buildRoutesFromTree(areaId: string, tree: Map<string, SPFVertex>): OSPFRouteEntry[] {
    const routes: OSPFRouteEntry[] = [];
    const areaDB = this.lsdb.areas.get(areaId);
    if (!areaDB) return routes;

    // Intra-area routes from tree vertices
    for (const [id, vertex] of tree) {
      if (id === this.config.routerId) continue;

      if (vertex.type === 'router') {
        const rLSA = vertex.lsa as RouterLSA;
        for (const link of rLSA.links) {
          if (link.type === 3) { // Stub network
            const nextHop = vertex.nextHop || vertex.id;
            const outIface = vertex.outInterface || this.findIfaceForNextHop(nextHop);
            if (outIface) {
              routes.push({
                network: link.linkId,
                mask: link.linkData,
                routeType: 'intra-area',
                areaId,
                nextHop,
                iface: outIface,
                cost: vertex.distance + link.metric,
                advertisingRouter: rLSA.advertisingRouter,
              });
            }
          }
        }
      } else if (vertex.type === 'network') {
        const nLSA = vertex.lsa as NetworkLSA;
        const nextHop = vertex.nextHop || '';
        const outIface = vertex.outInterface || this.findIfaceForNextHop(nextHop);
        if (outIface) {
          const netAddr = this.computeNetwork(nLSA.linkStateId, nLSA.networkMask);
          routes.push({
            network: netAddr,
            mask: nLSA.networkMask,
            routeType: 'intra-area',
            areaId,
            nextHop,
            iface: outIface,
            cost: vertex.distance,
            advertisingRouter: nLSA.advertisingRouter,
          });
        }
      }
    }

    // Inter-area routes from Type 3 Summary LSAs (RFC 2328 §16.2)
    for (const [, lsa] of areaDB) {
      if (lsa.lsType !== 3) continue;
      const sumLsa = lsa as SummaryLSA;
      if (sumLsa.lsAge >= OSPF_MAX_AGE) continue;
      if (sumLsa.metric >= OSPF_INFINITY_METRIC) continue;
      if (sumLsa.advertisingRouter === this.config.routerId) continue;

      const abrVertex = tree.get(sumLsa.advertisingRouter);
      if (!abrVertex) continue;

      const totalCost = abrVertex.distance + sumLsa.metric;
      if (totalCost >= OSPF_INFINITY_METRIC) continue;

      const nextHop = abrVertex.nextHop || abrVertex.id;
      const outIface = abrVertex.outInterface || this.findIfaceForNextHop(nextHop);
      if (!outIface) continue;

      routes.push({
        network: sumLsa.linkStateId,
        mask: sumLsa.networkMask,
        routeType: 'inter-area',
        areaId,
        nextHop,
        iface: outIface,
        cost: totalCost,
        advertisingRouter: sumLsa.advertisingRouter,
      });
    }

    return routes;
  }

  /**
   * Merge routes with the same (network, mask) destination:
   * – Keep only routes with minimum cost.
   * – Merge equal-cost routes into one entry with nextHops/ifaces arrays (ECMP, max 16).
   * RFC 2328 §16 / Cisco: up to 16 equal-cost paths installed.
   */
  private mergeRoutesByDestination(routes: OSPFRouteEntry[]): OSPFRouteEntry[] {
    const ECMP_MAX = 16;
    const byDest = new Map<string, OSPFRouteEntry>();

    for (const r of routes) {
      const key = `${r.network}/${r.mask}`;
      const existing = byDest.get(key);

      if (!existing) {
        // First route for this destination
        byDest.set(key, { ...r, nextHops: [r.nextHop], ifaces: [r.iface] });
      } else if (r.cost < existing.cost) {
        // Strictly better path — replace
        byDest.set(key, { ...r, nextHops: [r.nextHop], ifaces: [r.iface] });
      } else if (r.cost === existing.cost && (existing.nextHops!.length) < ECMP_MAX) {
        // Equal cost — add ECMP path if not already present
        if (!existing.nextHops!.includes(r.nextHop)) {
          existing.nextHops!.push(r.nextHop);
          existing.ifaces!.push(r.iface);
        }
      }
      // Worse cost → discard
    }

    return Array.from(byDest.values());
  }

  /**
   * Build external routes from Type 5 (AS-external) and Type 7 (NSSA external) LSAs.
   * RFC 2328 §16.4: E1 total cost = path-to-ASBR + external-metric;
   *                 E2 cost = external-metric only (type2Cost holds path-to-ASBR for tie-breaking).
   * If forwarding address ≠ 0.0.0.0, use route to FA instead of route to ASBR.
   */
  private processExternalRoutes(
    trees: Map<string, Map<string, SPFVertex>>,
    currentRoutes: OSPFRouteEntry[],
  ): OSPFRouteEntry[] {
    const routes: OSPFRouteEntry[] = [];

    const findASBRInTrees = (asbrId: string): SPFVertex | undefined => {
      for (const [, tree] of trees) {
        const v = tree.get(asbrId);
        if (v) return v;
      }
      return undefined;
    };

    const resolveNextHopForAddress = (addr: string): { nextHop: string; iface: string; cost: number } | null => {
      // Find a route that covers addr in the current (intra/inter-area) routing table
      for (const r of currentRoutes) {
        if (this.isInSameSubnet(addr, r.network, r.mask)) {
          return { nextHop: r.nextHop, iface: r.iface, cost: r.cost };
        }
      }
      // Also check directly connected interfaces
      for (const [, iface] of this.interfaces) {
        if (this.isInSameSubnet(addr, iface.ipAddress, iface.mask)) {
          return { nextHop: addr, iface: iface.name, cost: 0 };
        }
      }
      return null;
    };

    // ── Type 5 AS-External LSAs ──────────────────────────────────────────────
    for (const [, extLsa] of this.lsdb.external) {
      if (extLsa.lsAge >= OSPF_MAX_AGE) continue;
      if (extLsa.metric >= OSPF_INFINITY_METRIC) continue;

      const asbrVertex = findASBRInTrees(extLsa.advertisingRouter);
      if (!asbrVertex) continue; // ASBR unreachable

      let nextHop: string;
      let outIface: string;
      let pathCost: number;

      if (extLsa.forwardingAddress !== '0.0.0.0') {
        // Use route to forwarding address
        const faRoute = resolveNextHopForAddress(extLsa.forwardingAddress);
        if (!faRoute) continue; // FA unreachable → route not installed
        nextHop = faRoute.nextHop;
        outIface = faRoute.iface;
        pathCost = faRoute.cost;
      } else {
        nextHop = asbrVertex.nextHop || asbrVertex.id;
        outIface = asbrVertex.outInterface || this.findIfaceForNextHop(nextHop) || '';
        pathCost = asbrVertex.distance;
      }

      if (!outIface) continue;

      if (extLsa.metricType === 1) {
        routes.push({
          network: extLsa.linkStateId,
          mask: extLsa.networkMask,
          routeType: 'external-type1',
          areaId: OSPF_BACKBONE_AREA,
          nextHop,
          iface: outIface,
          cost: pathCost + extLsa.metric,
          advertisingRouter: extLsa.advertisingRouter,
        });
      } else {
        routes.push({
          network: extLsa.linkStateId,
          mask: extLsa.networkMask,
          routeType: 'external-type2',
          areaId: OSPF_BACKBONE_AREA,
          nextHop,
          iface: outIface,
          cost: extLsa.metric,
          type2Cost: pathCost,
          advertisingRouter: extLsa.advertisingRouter,
        });
      }
    }

    // ── Type 7 NSSA-External LSAs ────────────────────────────────────────────
    for (const [areaId, areaDB] of this.lsdb.areas) {
      const area = this.config.areas.get(areaId);
      if (area?.type !== 'nssa') continue;

      const areaTree = trees.get(areaId);
      if (!areaTree) continue;

      for (const [, lsa] of areaDB) {
        if (lsa.lsType !== 7) continue;
        const n7 = lsa as NSSAExternalLSA;
        if (n7.lsAge >= OSPF_MAX_AGE) continue;
        if (n7.metric >= OSPF_INFINITY_METRIC) continue;

        const asbrVertex = areaTree.get(n7.advertisingRouter);
        if (!asbrVertex) continue;

        const pathCost = asbrVertex.distance;
        const nextHop = asbrVertex.nextHop || asbrVertex.id;
        const outIface = asbrVertex.outInterface || this.findIfaceForNextHop(nextHop) || '';
        if (!outIface) continue;

        if (n7.metricType === 1) {
          routes.push({
            network: n7.linkStateId,
            mask: n7.networkMask,
            routeType: 'external-type1',
            areaId,
            nextHop,
            iface: outIface,
            cost: pathCost + n7.metric,
            advertisingRouter: n7.advertisingRouter,
          });
        } else {
          routes.push({
            network: n7.linkStateId,
            mask: n7.networkMask,
            routeType: 'external-type2',
            areaId,
            nextHop,
            iface: outIface,
            cost: n7.metric,
            type2Cost: pathCost,
            advertisingRouter: n7.advertisingRouter,
          });
        }
      }
    }

    return routes;
  }

  private addCandidatesFromVertex(
    vertex: SPFVertex,
    areaId: string,
    areaDB: Map<LSDBKey, LSA>,
    tree: Map<string, SPFVertex>,
    candidates: SPFVertex[],
  ): void {
    if (vertex.type === 'router') {
      const rLSA = vertex.lsa as RouterLSA;
      for (const link of rLSA.links) {
        if (link.type === 1) {
          // Point-to-point to another router
          const neighborKey = makeLSDBKey(1, link.linkId, link.linkId);
          const neighborLSA = areaDB.get(neighborKey) as RouterLSA | undefined;
          if (!neighborLSA) continue;
          if (tree.has(link.linkId)) continue;

          const newDist = vertex.distance + link.metric;
          const nextHop = vertex.distance === 0 ? this.getDirectNextHop(link.linkId) : vertex.nextHop;
          const outIface = vertex.distance === 0 ? this.findIfaceForNeighbor(link.linkId) : vertex.outInterface;

          this.addOrUpdateCandidate(candidates, {
            id: link.linkId,
            type: 'router',
            distance: newDist,
            parent: vertex,
            lsa: neighborLSA,
            nextHop: nextHop,
            outInterface: outIface,
          });
        } else if (link.type === 2) {
          // Transit network — look up Network-LSA
          const drIP = link.linkId;
          const networkKey = makeLSDBKey(2, drIP, drIP);
          // Need to find the Network-LSA by link state ID (DR IP)
          let networkLSA: NetworkLSA | undefined;
          for (const [k, lsa] of areaDB) {
            if (lsa.lsType === 2 && lsa.linkStateId === drIP) {
              networkLSA = lsa as NetworkLSA;
              break;
            }
          }
          if (!networkLSA) continue;
          if (tree.has(OSPFEngine.spfVertexKey('network', drIP))) continue;

          const newDist = vertex.distance + link.metric;
          const nextHop = vertex.distance === 0 ? null : vertex.nextHop;
          const outIface = vertex.distance === 0 ? this.findIfaceByIP(link.linkData) : vertex.outInterface;

          this.addOrUpdateCandidate(candidates, {
            id: drIP,
            type: 'network',
            distance: newDist,
            parent: vertex,
            lsa: networkLSA,
            nextHop: nextHop,
            outInterface: outIface,
          });
        } else if (link.type === 4) {
          // Virtual link — only meaningful in backbone SPF (RFC 2328 §15)
          if (!isBackboneAreaId(areaId)) continue;
          const peerRouterId = link.linkId;
          const neighborKey = makeLSDBKey(1, peerRouterId, peerRouterId);
          const neighborLSA = areaDB.get(neighborKey) as RouterLSA | undefined;
          if (!neighborLSA) continue;
          if (tree.has(peerRouterId)) continue;

          const newDist = vertex.distance + link.metric;

          // Next-hop and outgoing interface: use the VL neighbor's known transit IP
          // and the transit area interface (from SPF cache or direct lookup).
          const nextHop = vertex.distance === 0 ? this.getVLNextHop(peerRouterId) : vertex.nextHop;
          const outIface = vertex.distance === 0 ? this.getVLOutIface(peerRouterId) : vertex.outInterface;

          this.addOrUpdateCandidate(candidates, {
            id: peerRouterId,
            type: 'router',
            distance: newDist,
            parent: vertex,
            lsa: neighborLSA,
            nextHop,
            outInterface: outIface,
          });
        }
      }
    } else if (vertex.type === 'network') {
      const nLSA = vertex.lsa as NetworkLSA;
      for (const routerId of nLSA.attachedRouters) {
        if (routerId === this.config.routerId) continue;
        if (tree.has(routerId)) continue;

        const routerKey = makeLSDBKey(1, routerId, routerId);
        const routerLSA = areaDB.get(routerKey) as RouterLSA | undefined;
        if (!routerLSA) continue;

        const newDist = vertex.distance + 0; // Network→Router cost is 0
        const nextHop = vertex.parent?.id === this.config.routerId
          ? this.getNextHopViaNetwork(routerId, nLSA)
          : vertex.nextHop;
        const outIface = vertex.outInterface;

        this.addOrUpdateCandidate(candidates, {
          id: routerId,
          type: 'router',
          distance: newDist,
          parent: vertex,
          lsa: routerLSA,
          nextHop: nextHop,
          outInterface: outIface,
        });
      }
    }
  }

  /**
   * SPF tree keys are per-vertex-type: a router vertex is keyed by its
   * Router ID, a network (transit-segment) vertex by its DR's IP. These are
   * separate ID namespaces per RFC 2328 §16.1 — but when a router's
   * auto-detected Router ID equals an IP it's also DR for (common on a
   * single-subnet router with one interface), the bare strings collide.
   * Only network-vertex keys need the qualifier: router lookups elsewhere
   * (ABR/ASBR by Router ID) never need to see a network vertex.
   */
  private static spfVertexKey(type: 'router' | 'network', id: string): string {
    return type === 'network' ? `net:${id}` : id;
  }

  private addOrUpdateCandidate(candidates: SPFVertex[], newVertex: SPFVertex): void {
    const existing = candidates.find(c => c.id === newVertex.id && c.type === newVertex.type);
    if (existing) {
      if (newVertex.distance < existing.distance) {
        existing.distance = newVertex.distance;
        existing.parent = newVertex.parent;
        existing.nextHop = newVertex.nextHop;
        existing.outInterface = newVertex.outInterface;
      }
    } else {
      candidates.push(newVertex);
    }
  }

  // ─── Helper methods for SPF ─────────────────────────────────────

  private getDirectNextHop(neighborRouterId: string): string | null {
    for (const [, iface] of this.interfaces) {
      const neighbor = iface.neighbors.get(neighborRouterId);
      if (neighbor && neighbor.state === 'Full') {
        return neighbor.ipAddress;
      }
    }
    return null;
  }

  private getNextHopViaNetwork(routerId: string, networkLSA: NetworkLSA): string | null {
    // The next hop is the router's interface IP on the network
    // We need to find the router's link data for this network
    for (const [, iface] of this.interfaces) {
      const neighbor = iface.neighbors.get(routerId);
      if (neighbor) return neighbor.ipAddress;
    }
    return null;
  }

  private findIfaceForNeighbor(routerId: string): string | null {
    for (const [, iface] of this.interfaces) {
      if (iface.neighbors.has(routerId)) return iface.name;
    }
    return null;
  }

  private findIfaceByIP(ip: string): string | null {
    for (const [, iface] of this.interfaces) {
      if (iface.ipAddress === ip) return iface.name;
    }
    return null;
  }

  private findIfaceForNextHop(nextHop: string): string | null {
    for (const [, iface] of this.interfaces) {
      if (this.isInSameSubnet(nextHop, iface.ipAddress, iface.mask)) {
        return iface.name;
      }
    }
    return null;
  }

  /** Get the next-hop IP toward a VL peer (the peer's transit area IP from Hello). */
  private getVLNextHop(peerRouterId: string): string | null {
    const vl = this.virtualLinks.get(peerRouterId);
    if (!vl) return null;
    const neighbor = vl.iface.neighbors.get(peerRouterId);
    if (neighbor?.ipAddress) return neighbor.ipAddress;
    return null;
  }

  /** Get the outgoing interface name toward a VL peer (transit area interface). */
  private getVLOutIface(peerRouterId: string): string | null {
    const vl = this.virtualLinks.get(peerRouterId);
    if (!vl) return null;
    // Prefer transit area SPF tree
    const transitTree = this.spfTreeCache.get(vl.transitAreaId);
    if (transitTree) {
      const peerVertex = transitTree.get(peerRouterId);
      if (peerVertex?.outInterface) return peerVertex.outInterface;
    }
    // Fall back: any interface in the transit area
    for (const [, iface] of this.interfaces) {
      if (areasEqual(iface.areaId, vl.transitAreaId)) return iface.name;
    }
    return null;
  }

  // ─── Route Table ──────────────────────────────────────────────

  getRoutes(): OSPFRouteEntry[] {
    return [...this.ospfRoutes];
  }

  // ─── Event Log ─────────────────────────────────────────────────

  getEventLog(): string[] {
    return [...this.eventLog];
  }

  clearEventLog(): void {
    this.eventLog = [];
  }

  // ─── Neighbors API ─────────────────────────────────────────────

  getNeighbors(): OSPFNeighbor[] {
    const result: OSPFNeighbor[] = [];
    for (const [, iface] of this.interfaces) {
      for (const [, neighbor] of iface.neighbors) {
        result.push(neighbor);
      }
    }
    return result;
  }

  getNeighborCount(): number {
    let count = 0;
    for (const [, iface] of this.interfaces) {
      count += iface.neighbors.size;
    }
    return count;
  }

  getFullNeighborCount(): number {
    let count = 0;
    for (const [, iface] of this.interfaces) {
      for (const [, neighbor] of iface.neighbors) {
        if (neighbor.state === 'Full') count++;
      }
    }
    return count;
  }

  getSpfRunCount(): number {
    return this.spfRunCount;
  }

  getSpfRunCountForArea(areaId: string): number {
    return this.spfRunsByArea.get(areaId) ?? 0;
  }

  msSinceLastSpf(): number | null {
    return this.lastSpfAt === null ? null : this.getScheduler().now() - this.lastSpfAt;
  }

  getLsaOriginatedCount(): number {
    return this.lsaOriginatedCount;
  }

  getLsaReceivedCount(): number {
    return this.lsaReceivedCount;
  }

  getNeighborChangeCount(): number {
    return this.neighborChangeCount;
  }

  // ─── LSA Aging (RFC 2328 §14) ──────────────────────────────────

  /**
   * Start the 1-second LSA aging timer.
   * Each tick increments every LSA's lsAge by 1.
   * LSAs reaching MaxAge (3600s) are purged; own LSAs reaching LS_REFRESH_TIME
   * (1800s) are re-originated (seq bumped, age reset).
   */
  startLSAgeTimer(): void {
    if (this.lsAgeTimer) return;
    this.lsAgeTimer = this.timers.setInterval(() => this.tickLSAge(), 1_000);
  }

  /** Stop the LSA aging timer. */
  stopLSAgeTimer(): void {
    if (this.lsAgeTimer) {
      this.timers.clear(this.lsAgeTimer);
      this.lsAgeTimer = null;
    }
  }

  /**
   * One aging tick: increment every LSA's lsAge by 1 second.
   *   - If age >= MaxAge (3600): purge from LSDB and trigger SPF.
   *   - If age == LS_REFRESH_TIME (1800) and we are the originator: refresh the
   *     LSA (bump seq, reset age to 0, reflood — bypassing MinLSInterval).
   *
   * Can be called directly in tests instead of relying on setInterval.
   */
  tickLSAge(): void {
    let changed = false;
    const flushed: { areaId: string; lsa: LSA }[] = [];
    const refreshDue: { areaId: string; lsa: LSA }[] = [];

    for (const [areaId, areaDB] of this.lsdb.areas) {
      const toDelete: { key: string; lsa: LSA }[] = [];
      for (const [key, lsa] of areaDB) {
        lsa.lsAge += 1;
        if (lsa.lsAge >= OSPF_MAX_AGE) {
          toDelete.push({ key, lsa });
          this.lsArrivalTimes.delete(key);
          changed = true;
        } else if (
          lsa.advertisingRouter === this.config.routerId &&
          lsa.lsAge === OSPF_LS_REFRESH_TIME
        ) {
          // Reactive: defer the actual refresh to `LsaRefreshActor`.
          refreshDue.push({ areaId, lsa });
        }
      }
      for (const { key, lsa } of toDelete) {
        areaDB.delete(key);
        flushed.push({ areaId, lsa });
      }
    }

    // Age external LSAs
    const toDeleteExt: { key: string; lsa: LSA }[] = [];
    for (const [key, lsa] of this.lsdb.external) {
      lsa.lsAge += 1;
      if (lsa.lsAge >= OSPF_MAX_AGE) {
        toDeleteExt.push({ key, lsa });
        this.lsArrivalTimes.delete(key);
        changed = true;
      } else if (
        lsa.advertisingRouter === this.config.routerId &&
        lsa.lsAge === OSPF_LS_REFRESH_TIME
      ) {
        refreshDue.push({ areaId: OSPF_BACKBONE_AREA, lsa });
      }
    }
    for (const { key, lsa } of toDeleteExt) {
      this.lsdb.external.delete(key);
      flushed.push({ areaId: OSPF_BACKBONE_AREA, lsa });
    }

    // Emit refresh-due events; LsaRefreshActor performs the refresh.
    if (refreshDue.length > 0) {
      const bus = this.getBus();
      for (const { areaId, lsa } of refreshDue) {
        bus.publish({
          topic: 'ospf.lsa.refresh-due',
          payload: { ...this.routerRef(), areaId, lsa: this.headerOf(lsa) },
        });
      }
    }

    if (flushed.length > 0) {
      // Reactive flow: emit one ospf.lsa.flushed per evicted LSA. The
      // SignalRefreshActor refreshes lsdbSummary; the SpfActor schedules
      // a full SPF run.
      const bus = this.getBus();
      for (const { areaId, lsa } of flushed) {
        bus.publish({
          topic: 'ospf.lsa.flushed',
          payload: {
            ...this.routerRef(),
            areaId,
            lsa: this.headerOf(lsa),
            reason: 'maxage',
          },
        });
      }
    }
    // `changed` is implied by `flushed.length > 0`; the SpfActor reacts
    // to the lsa.flushed events above so we don't need to call
    // scheduleSPF() ourselves here.
  }

  /**
   * Refresh a self-originated LSA: bump the sequence number, reset age to 0,
   * recompute the checksum, and reflood (bypassing MinLSInterval since this
   * is a mandatory periodic refresh, not a topology-driven re-origination).
   *
   * Public-but-internal: called by `LsaRefreshActor` in response to
   * `ospf.lsa.refresh-due` events. User code should not invoke it.
   */
  refreshOwnLSA(areaId: string, stale: LSA): void {
    const key = makeLSDBKey(stale.lsType, stale.linkStateId, stale.advertisingRouter);
    const lsa = { ...stale, lsAge: 0, lsSequenceNumber: this.nextSequenceFor(key, stale) } as LSA;
    this.installOwnInstance(areaId, key, lsa);
    // Reactive: announce the periodic refresh so observers can audit
    // self-originated LSA churn (telemetry, replay snapshots, …).
    this.getBus().publish({
      topic: 'ospf.lsa.refreshed',
      payload: { ...this.routerRef(), areaId, lsa: this.headerOf(lsa) },
    });
  }

  // ─── Cleanup ──────────────────────────────────────────────────

  shutdown(): void {
    this.running = false;

    // Tear down the reactive actors first so they don't react to the
    // state mutations below (which are bookkeeping, not domain events).
    this.signalRefreshActor?.stop();
    this.spfActor?.stop();
    this.routerLsaActor?.stop();
    this.lsaRefreshActor?.stop();
    this.networkLsaActor?.stop();
    this.routingTableSync?.stop();
    this.helloActor?.stop();
    this.retransmitActor?.stop();

    // Cancel everything in one shot — TimerSet uses the per-handle
    // scheduler reference so no leak even if setScheduler() was called
    // mid-flight.
    this.timers.clearAll();
    this.lsAgeTimer = null;
    this.spfTimer = null;
    for (const [, iface] of this.interfaces) {
      iface.helloTimer = null;
      iface.waitTimer = null;
      for (const [, neighbor] of iface.neighbors) {
        neighbor.deadTimer = null;
        neighbor.ddRetransmitTimer = null;
        neighbor.lsrRetransmitTimer = null;
        neighbor.lsuRetransmitTimer = null;
      }
    }

    this.interfaces.clear();
    this.lsdb = createEmptyLSDB();
    this.ospfRoutes = [];
    this.lastSequence.clear();
    this.lastOriginationAt.clear();
    this.deferredOriginations.clear();
    this.lsArrivalTimes.clear();
    this.spfLastRunAt = 0;
    this.spfCurrentHold = this.spfThrottleHold;
    // Bookkeeping reset — bypass the actors and refresh signals to
    // their empty/disabled baseline.
    this.rebuildLSDBSignal();
    this.rebuildNeighborSignal();
    this.rebuildInterfaceSignal();
    this.rebuildRoutesSignal();
    this.updateRuntimeSignal();
  }

  // ─── Utility ──────────────────────────────────────────────────

  private computeNetwork(ip: string, mask: string): string {
    return networkAddress(ip, mask);
  }

  private isInSameSubnet(ip1: string, ip2: string, mask: string): boolean {
    return inSameSubnet(ip1, ip2, mask);
  }

  /**
   * Dispatch an incoming OSPF packet to the correct handler.
   */
  processPacket(ifaceName: string, srcIP: string, packet: OSPFPacket): void {
    // Validate router ID isn't our own (ignore our own packets)
    if (packet.routerId === this.config.routerId) return;

    // RFC 2328 §8.2 — authentication check before any FSM processing.
    const rxIface = this.interfaces.get(ifaceName);
    if (rxIface?.state === 'Down') return;
    if (rxIface) {
      if (this.authenticationRejection(rxIface, packet) !== null) {
        Logger.warn(this.deviceId ?? 'ospf', 'ospf:auth-fail',
          `OSPF packet type ${packet.packetType} from ${srcIP} dropped on ${ifaceName}: authentication mismatch`);
        return;
      }
      if (!this.ifaceForReceivedPacket(
        ifaceName, packet.areaId, packet.routerId, srcIP, packet.packetType)) return;
    }

    switch (packet.packetType) {
      case 1:
        this.processHello(ifaceName, srcIP, packet as OSPFHelloPacket);
        break;
      case 2:
        this.processDD(ifaceName, srcIP, packet as OSPFDDPacket);
        break;
      case 3:
        this.processLSRequest(ifaceName, srcIP, packet as OSPFLSRequestPacket);
        break;
      case 4:
        this.processLSUpdate(ifaceName, srcIP, packet as OSPFLSUpdatePacket);
        break;
      case 5:
        this.processLSAck(ifaceName, srcIP, packet as OSPFLSAckPacket);
        break;
    }
    const sender = rxIface?.authType === 2 ? rxIface.neighbors.get(packet.routerId) : undefined;
    if (sender) {
      sender.authSequence = packet.authSequence;
      sender.authKeyId = packet.authKeyId;
    }
  }

  /**
   * Check which interfaces match configured network statements.
   * Returns matching { interfaceName, areaId } pairs.
   */
  matchInterfaces(routerInterfaces: Array<{ name: string; ip: string; mask: string }>): Array<{ name: string; ip: string; mask: string; areaId: string }> {
    const matches: Array<{ name: string; ip: string; mask: string; areaId: string }> = [];

    for (const ri of routerInterfaces) {
      for (const net of this.config.networks) {
        if (this.wildcardMatch(ri.ip, net.network, net.wildcard)) {
          matches.push({ ...ri, areaId: net.areaId });
          break;
        }
      }
    }

    return matches;
  }

  private wildcardMatch(ip: string, network: string, wildcard: string): boolean {
    return wildcardMatches(ip, network, wildcard);
  }
}
