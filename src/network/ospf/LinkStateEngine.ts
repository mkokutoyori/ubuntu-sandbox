import { LsaOriginationThrottle, PacketPacer, type OspfPacing, type OspfThrottle } from './LsaPacing';
import {
  OSPFConfig, OSPFInterface, OSPFNeighbor, OSPFNeighborState, OSPFNeighborEvent, OSPFInterfaceOptions,
  OSPFInterfaceState, OSPFArea, OSPFAreaType, OSPFNetworkType, OSPFPacketStats, OSPFLsuRetransmission, LSA,
  LSAHeader, LSAType, RouterLSA, ExternalLSA, LSDB, LSDBKey, makeLSDBKey, createEmptyLSDB, OSPFPacket,
  OSPFPacketHeader, OSPFHelloPacket, OSPFv3HelloPacket, OSPFDDPacket, OSPFLSUpdatePacket, OSPFLSAckPacket,
  OSPFLSRequestPacket, SPFVertex, OSPFRouteEntry, OSPFRouteType, DD_FLAG_INIT, DD_FLAG_MORE, DD_FLAG_MASTER,
  OSPF_DEFAULT_HELLO_INTERVAL, OSPF_DEFAULT_DEAD_INTERVAL, OSPF_DEFAULT_RETRANSMIT_INTERVAL,
  OSPF_DEFAULT_TRANSMIT_DELAY, OSPF_MAX_AGE, OSPF_LS_REFRESH_TIME, OSPF_MIN_LS_INTERVAL, OSPF_MIN_LS_ARRIVAL,
  OSPF_INITIAL_SEQUENCE_NUMBER, OSPF_BACKBONE_AREA, areasEqual, isBackboneAreaId, normalizeAreaId,
  OSPF_INFINITY_METRIC, announcedAsFull, type GraceLSA, createDefaultOSPFConfig, adjacencyChangeIsLogged, adjacencyChangeText, OSPF_ROUTER_ID_ABSENT,
} from './types';
import type { OspfRouterRef } from './events';
import { isGraceLsa } from './GraceLsa';
import {
  GracefulRestart, type AdjacencyStanding, type GracefulHelperPolicy, type GracefulRestartRequest,
} from './GracefulRestart';
import type { IProtocolEngine } from '../core/interfaces';
import { Logger } from '../core/Logger';
import { OSPF_CONSTANTS } from '../core/constants';
import { ipToUint32 } from '../core/ip';
import { type IEventBus } from '@/events/EventBus';
import { BusHolder } from '@/events/BusHolder';
import { getDefaultScheduler, type IScheduler } from '@/events/Scheduler';
import { TimerSet } from '@/events/TimerSet';
import { lsaHeaderOf } from './observables';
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

// ─── Callback type for sending packets ─────────────────────────────

export type OSPFSendCallback = (
  iface: string,
  packet: OSPFPacket,
  destIP: string,
  virtualSource?: string,
) => void;

function lsaContents(lsa: LSA): string {
  const { lsAge: _age, lsSequenceNumber: _sequence, checksum: _checksum, ...contents } = lsa;
  return JSON.stringify(contents);
}

const DEFAULT_LSA_THROTTLE: OspfThrottle = { initial: 0, hold: OSPF_MIN_LS_INTERVAL * 1000, max: OSPF_MIN_LS_INTERVAL * 1000 };
const FLOODING_STATES: ReadonlySet<OSPFNeighborState> = new Set<OSPFNeighborState>(['Exchange', 'Loading', 'Full']);

export interface RedistributedRoute {
  readonly network: string;
  readonly mask: string;
  readonly metric: number;
  readonly metricType: 1 | 2;
  readonly tag?: number;
}

export interface MaximumMetric {
  readonly includeStub: boolean;
  readonly summaryMetric?: number;
  readonly externalMetric?: number;
  readonly onStartupSec?: number;
}

const MAX_LINK_METRIC = 0xFFFF;
const LINK_LSA = 0x0008;

function redistributedPrefixKey(network: string, mask: string): string {
  return `${network}/${mask}`;
}

function sameLsa(a: LSAHeader, b: LSAHeader): boolean {
  return a.lsType === b.lsType && a.linkStateId === b.linkStateId && a.advertisingRouter === b.advertisingRouter;
}

export interface LsaTypeCodes {
  readonly router: LSAType;
  readonly network: LSAType;
  readonly interAreaPrefix: LSAType;
  readonly interAreaRouter: LSAType;
  readonly external: LSAType;
  readonly nssaExternal: LSAType;
}

export interface OspfDestination {
  readonly network: string;
  readonly mask: string;
}

export type OspfSummaryFilter = (areaId: string, direction: 'in' | 'out', route: OspfDestination) => boolean;

export type OspfVirtualLinkOptions = Pick<OSPFInterfaceOptions,
  'helloInterval' | 'deadInterval' | 'retransmitInterval' | 'transmitDelay' | 'authType' | 'authKey' | 'md5Keys' | 'keyRing'>;

export interface OspfPath {
  readonly nextHop: string;
  readonly iface: string;
  readonly cost: number;
}

export interface OspfNeighborLoss {
  readonly routerId: string;
  readonly address: string;
  readonly areaId: string;
  readonly iface: string;
  readonly event: OSPFNeighborEvent;
  readonly passive: boolean;
  readonly at: number;
}

export interface OspfBorderRouter {
  readonly routerId: string;
  readonly areaId: string;
  readonly cost: number;
  readonly nextHop: string;
  readonly iface: string;
  readonly intraArea: boolean;
  readonly abr: boolean;
  readonly asbr: boolean;
}

export interface OspfVirtualLink {
  transitAreaId: string;
  peerRouterId: string;
  iface: OSPFInterface;
}

type AnyHelloPacket = OSPFHelloPacket | OSPFv3HelloPacket;

const ROUTER_LSA_ABR_FLAG = 0x01;
const ROUTER_LSA_ASBR_FLAG = 0x02;
const ROUTER_LSA_VIRTUAL_FLAG = 0x04;
const LSA_HEADER_BYTES = 20;
const DEFAULT_STUB_COST = 1;
const NSSA_DEFAULT_COST = 1;
const NO_ROUTER = '0.0.0.0';
const PATH_TYPE_ORDER: readonly OSPFRouteType[] = ['intra-area', 'inter-area', 'external-type1', 'nssa-external-type1', 'external-type2', 'nssa-external-type2'];

export function routerIdOutranks(candidate: string, other: string): boolean {
  return ipToUint32(candidate) > ipToUint32(other);
}

export abstract class LinkStateEngine implements IProtocolEngine {
  protected abstract readonly version: 2 | 3;
  protected abstract readonly protocolName: string;
  protected abstract readonly lsaTypes: LsaTypeCodes;
  protected abstract readonly allSpfRouters: string;
  protected abstract optionsFor(areaId: string): number;
  protected abstract readonly areaTypeOptions: number;
  protected abstract readonly packetHeaderBytes: number;
  protected abstract readonly ddFixedBytes: number;
  protected abstract readonly defaultDestination: OspfDestination;
  protected abstract readonly unspecifiedAddress: string;

  protected abstract refreshAllSignals(): void;
  abstract _refreshInterfaceSignal(): void;
  abstract _refreshInterfaceNeighborSignals(): void;
  abstract _refreshNeighborInterfaceRuntimeSignals(): void;
  abstract _refreshLSDBSignal(): void;
  abstract _refreshRoutesSignal(): void;
  abstract _refreshRoutesAndRuntimeSignals(lastSpfDurationMs: number): void;
  abstract _refreshRuntimeSignal(): void;

  protected abstract designationOf(party: { routerId: string; ipAddress: string }): string;
  protected abstract helloFor(iface: OSPFInterface): AnyHelloPacket;
  protected abstract composeGrace(iface: OSPFInterface, request: GracefulRestartRequest, sequence: number): GraceLSA;
  protected abstract adjacenciesOf(areaId: string, own: LSA): AdjacencyStanding[];
  protected abstract checksumOf(lsa: LSA): number;
  protected abstract checksumHolds(lsa: LSA): boolean;
  protected abstract neighborFrom(iface: OSPFInterface, srcIP: string, packet: OSPFPacketHeader): OSPFNeighbor | null;
  protected abstract routerLsaId(): string;
  protected abstract flushNetworkLSA(iface: OSPFInterface): void;
  protected abstract flushExternalLSA(areaId: string, lsType: LSAType, destination: OspfDestination): void;
  protected abstract routeInRange(routeNet: string, routeMask: string, rangeNet: string, rangeMask: string): boolean;
  protected abstract attachedStubRoutes(areaId: string): OSPFRouteEntry[];
  protected abstract buildRoutesFromTree(areaId: string, tree: Map<string, SPFVertex>): OSPFRouteEntry[];
  protected abstract addCandidatesFromVertex(
    vertex: SPFVertex, areaId: string, areaDB: Map<LSDBKey, LSA>, tree: Map<string, SPFVertex>, candidates: SPFVertex[],
  ): void;
  protected abstract destinationOf(lsa: LSA): OspfDestination;
  protected abstract asbrDescribedBy(lsa: LSA): string;
  protected abstract interfaceTowards(nextHop: string): string | null;
  protected abstract pathToAddress(address: string, routes: readonly OSPFRouteEntry[]): OspfPath | null;
  protected abstract virtualPeerAddress(link: OspfVirtualLink, vertex: SPFVertex): string | null;
  protected abstract virtualSourceAddress(transit: OSPFInterface): string;
  abstract originateRouterLSA(areaId: string): LSA;
  abstract originateNetworkLSA(iface: OSPFInterface): LSA | null;
  abstract originateSummaryLSA(intoAreaId: string, network: string, mask: string, metric: number): LSA;
  abstract originateASBRSummaryLSA(intoAreaId: string, asbrRouterId: string, metric: number): LSA;
  abstract originateNSSAExternalLSA(
    areaId: string, network: string, mask: string, metric: number, metricType?: 1 | 2, forwardingAddress?: string, tag?: number,
  ): LSA;
  abstract originateExternalLSA(
    network: string, mask: string, metric: number, metricType?: 1 | 2, forwardingAddress?: string, tag?: number,
  ): LSA;
  protected abstract translateNSSAtoExternal(nssaLsa: LSA): LSA;

  protected config: OSPFConfig;
  protected lsdb: LSDB;
  protected interfaces: Map<string, OSPFInterface> = new Map();
  protected ospfRoutes: OSPFRouteEntry[] = [];
  protected sendCallback: OSPFSendCallback | null = null;
  protected running = false;

  protected readonly lastSequence = new Map<string, number>();
  protected readonly lastOriginationAt = new Map<string, number>();
  protected readonly deferredOriginations = new Map<string, { areaId: string; lsa: LSA; timer: symbol }>();
  private readonly flushedInstances = new Map<string, LSA>();
  protected readonly redistributedPrefixes = new Map<string, { network: string; mask: string }>();

  /** LSA aging timer (fires every 1 second). TimerSet token. */
  protected lsAgeTimer: symbol | null = null;

  /** MinLSArrival: last install timestamp (ms) per LSA key, for received LSAs */
  protected lsArrivalTimes: Map<string, number> = new Map();

  /** Reentrancy guard: prevents recursive sendLSRequest inside processLSUpdate */
  protected insideProcessLSUpdate = false;

  /**
   * Batch-reconvergence mode. When the topology integration drives a whole
   * domain to convergence in a single synchronous pass, no simulated time
   * elapses between LSA originations and receptions. The wall-clock pacing
   * rules MinLSInterval (§12.4, flood side) and MinLSArrival (§13 step 5b,
   * receive side) must therefore be relaxed so a newer LSA instance can still
   * supersede a stale copy on the wire. Set/cleared by the integration around
   * the origination + re-flood phase.
   */
  protected batchConvergence = false;

  /** Toggle batch-reconvergence pacing relaxation (see {@link batchConvergence}). */
  setBatchConvergence(on: boolean): void { this.batchConvergence = on; }

  /** SPF throttle — configurable via setThrottleSPF() */
  protected spfThrottleInitial: number = OSPF_CONSTANTS.SPF_THROTTLE_INITIAL_MS;
  protected spfThrottleHold: number = OSPF_CONSTANTS.SPF_THROTTLE_HOLD_MS;
  protected spfThrottleMax: number = OSPF_CONSTANTS.SPF_THROTTLE_MAX_MS;
  protected spfCurrentHold: number = OSPF_CONSTANTS.SPF_THROTTLE_HOLD_MS;
  protected spfLastRunAt = 0;            // timestamp (ms) when SPF last ran

  /** SPF scheduling — TimerSet token. */
  protected spfTimer: symbol | null = null;
  protected spfPending = false;

  /** Partial SPF: cached SPF trees per area (skip Dijkstra when only leaves change) */
  protected spfTreeCache: Map<string, Map<string, SPFVertex>> = new Map();
  /** Whether the pending SPF must be a full Dijkstra run (true) or just a partial re-scan */
  protected spfNeedsFullRun = true;
  /** Type of the last completed SPF run (used by tests) */
  protected lastSPFType: 'full' | 'partial' | null = null;
  /** Guard: true while SPF/partial-SPF is executing; prevents re-entrant scheduling */
  protected spfRunning = false;

  /** Total number of SPF runs performed */
  protected spfRunCount = 0;
  protected readonly spfRunsByArea = new Map<string, number>();
  protected lastSpfAt: number | null = null;
  protected lsaOriginatedCount = 0;
  protected lsaReceivedCount = 0;

  /** Total number of neighbor state changes logged */
  protected neighborChangeCount = 0;

  protected packetStats: OSPFPacketStats = {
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
  protected eventLog: string[] = [];

  /** Virtual links: keyed by peer Router ID */
  protected virtualLinks: Map<string, OspfVirtualLink> = new Map();

  // ─── Reactive plumbing (Phase 4b2) ──────────────────────────────────
  /** Optional bus override. Falls back to the singleton when null. */
  protected readonly busHolder = new BusHolder();
  /** Optional scheduler override. Falls back to the singleton when null. */
  protected schedulerOverride: IScheduler | null = null;
  /** Optional device id, populated when the engine is attached to an Equipment. */
  protected deviceId: string | undefined = undefined;
  /** Owns every scheduled timer so swapping schedulers can never leak one. */
  protected readonly timers: TimerSet = new TimerSet(() => this.getScheduler());

  protected readonly graceful = new GracefulRestart({
    timers: this.timers,
    now: () => this.now(),
    ownRouterId: () => this.config.routerId,
    links: () => this.floodingInterfaces().filter((iface) => iface.state !== 'Down' && iface.networkType !== 'loopback' && !iface.passive),
    composeGrace: (iface, request, sequence) => this.composeGrace(iface, request, sequence),
    isNewer: (candidate, held) => this.isNewerLSA(candidate, held),
    sendOnLink: (iface, lsa) => this.sendOnLink(iface, lsa),
    floodsTo: (iface, areaId, lsa) => this.carriesScope(iface, areaId, lsa),
    countsAsTopology: (lsa) => this.countsAsTopology(lsa),
    isExternal: (lsa) => lsa.lsType === this.lsaTypes.external || lsa.lsType === this.lsaTypes.nssaExternal,
    adjacencyStanding: () => this.adjacencyStanding(),
    restartEnded: () => this.resumeAfterRestart(),
    helpEnded: (iface, neighbor, heardOneWay) => this.stopHelping(iface, neighbor, heardOneWay),
  });

  /** Bus actors that drive the reactive side effects (signal refresh, SPF
   *  scheduling, Router-LSA re-origination). Allocated in `start()` and
   *  torn down in `shutdown()`. The engine itself only emits events; these
   *  actors react. */
  protected signalRefreshActor: SignalRefreshActor | null = null;
  protected spfActor: SpfActor | null = null;
  protected routerLsaActor: RouterLsaActor | null = null;
  protected lsaRefreshActor: LsaRefreshActor | null = null;
  protected networkLsaActor: NetworkLsaActor | null = null;
  protected helloActor: HelloActor | null = null;
  protected retransmitActor: RetransmitActor | null = null;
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
  protected attachActors(): void {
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
  protected captureInstallers(actor: RoutingTableSyncActor): Array<(routes: ReadonlyArray<OSPFRouteEntry>) => void> {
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

  protected getBus(): IEventBus {
    return this.busHolder.get();
  }

  now(): number { return this.getScheduler().now(); }

  defer(action: () => void, delayMs: number): void {
    this.timers.setTimeout(action, delayMs);
  }

  protected getScheduler(): IScheduler {
    return this.schedulerOverride ?? getDefaultScheduler();
  }

  /** Common identity stamped on every `ospf.*` event. */
  protected routerRef() {
    return {
      routerId: this.config.routerId,
      processId: this.config.processId,
      deviceId: this.deviceId,
      version: this.version,
    };
  }

  owns(ref: OspfRouterRef): boolean {
    return ref.routerId === this.config.routerId
      && ref.processId === this.config.processId
      && (ref.version === undefined || ref.version === this.version);
  }

  isTopologyLsa(lsType: number): boolean {
    return lsType === this.lsaTypes.router || lsType === this.lsaTypes.network;
  }

  isDesignatedRouter(iface: OSPFInterface): boolean {
    return iface.dr === this.ownDesignation(iface);
  }

  protected ownDesignation(iface: OSPFInterface): string {
    return this.designationOf({ routerId: this.config.routerId, ipAddress: iface.ipAddress });
  }

  protected isStubbed(areaId: string): boolean {
    const type = this.config.areas.get(areaId)?.type;
    return type === 'stub' || type === 'totally-stubby' || type === 'nssa';
  }

  protected backboneAreaId(): string {
    for (const areaId of this.config.areas.keys()) if (isBackboneAreaId(areaId)) return areaId;
    return OSPF_BACKBONE_AREA;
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

  /** Internal helper used to enrich `ospf.lsa.*` events with the LSA header. */
  protected headerOf(lsa: LSA): LSAHeader {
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
    this._refreshRuntimeSignal();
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
      throw new Error(`${this.protocolName}: Router ID 0.0.0.0 is invalid (RFC 2328 §C.1)`);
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
  protected dispatchOutgoing(
    iface: string,
    packet: OSPFPacket,
    destIp: string,
  ): void {
    const link = this.virtualLinkOn(iface);
    const egress = link ? this.virtualEgress(link)?.iface : iface;
    if (!egress) return;
    for (const onTheWire of this.wireCopies(link?.iface ?? this.interfaces.get(egress), packet)) {
      this.incrementStat(onTheWire.packetType, 'tx');
      this.getBus().publish({
        topic: 'ospf.packet.outgoing',
        payload: { ...this.routerRef(), iface: egress, destIp, packet: onTheWire },
      });
      if (link) this.sendCallback?.(egress, onTheWire, destIp, link.iface.ipAddress);
      else this.sendCallback?.(egress, onTheWire, destIp);
    }
  }

  protected wireCopies(_iface: OSPFInterface | undefined, packet: OSPFPacket): OSPFPacket[] {
    return [structuredClone(packet)];
  }

  protected authenticationRejection(_iface: OSPFInterface, _packet: OSPFPacket): string | null {
    return null;
  }

  protected incrementStat(packetType: number, direction: 'rx' | 'tx'): void {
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
  protected dispatchIncoming(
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
  protected adjacencyInterface(ifaceName: string): OSPFInterface | undefined {
    return this.interfaces.get(ifaceName) ?? this.virtualLinkOn(ifaceName)?.iface;
  }

  triggerDDRetransmit(ifaceName: string, neighborRid: string): void {
    const iface = this.adjacencyInterface(ifaceName);
    if (!iface) return;
    const neighbor = iface.neighbors.get(neighborRid);
    if (!neighbor) return;

    // The legacy "kick the master after DR election" entry path still
    // requires `isMaster` (it mirrors the explicit caller's intent).
    // The reactive retransmit path uses `_executeDDRetransmit` below
    // which handles both master and slave timer-driven retransmits.
    if (!neighbor.isMaster || !LinkStateEngine.awaitsDescription(neighbor)) return;
    if (!neighbor.lastSentDD) return;
    this.dispatchOutgoing(iface.name, neighbor.lastSentDD, neighbor.ipAddress);
  }

  /**
   * [actor-API] Resend the cached DD packet to a neighbor whose
   * RxmtInterval just elapsed, then re-arm the retransmit timer.
   * Called by `RetransmitActor` in response to `ospf.dd.retransmit-due`.
   */
  _executeDDRetransmit(ifaceName: string, neighborRid: string): void {
    const iface = this.adjacencyInterface(ifaceName);
    if (!iface) return;
    const neighbor = iface.neighbors.get(neighborRid);
    if (!neighbor) return;
    if (LinkStateEngine.awaitsDescription(neighbor) && neighbor.lastSentDD) {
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
    const iface = this.adjacencyInterface(ifaceName);
    if (!iface) return;
    const neighbor = iface.neighbors.get(neighborRid);
    if (!neighbor) return;
    if (neighbor.state === 'Loading' && neighbor.lsRequestList.length > 0) {
      this.sendLSRequest(iface, neighbor);
    }
  }

  triggerLSURetransmit(ifaceName: string, neighborRid: string): void {
    const iface = this.adjacencyInterface(ifaceName);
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
    this.pacer.send(`retransmission ${iface.name}`, this.pacing.retransmissionMs, () => {
      this.dispatchOutgoing(iface.name, {
        type: 'ospf',
        version: this.version,
        packetType: 4,
        routerId: this.config.routerId,
        areaId: iface.areaId,
        numLSAs: lsas.length,
        lsas,
      }, neighbor.ipAddress);
    });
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

  setAreaType(areaId: string, type: OSPFAreaType): void {
    this.ensureArea(areaId).type = type;
  }

  changeAreaType(areaId: string, type: OSPFAreaType): void {
    if (this.ensureArea(areaId).type === type) return;
    this.setAreaType(areaId, type);
    if ([...this.config.areas.keys()].every((id) => this.isStubbed(id))) this.lsdb.external.clear();
    for (const iface of this.interfaces.values()) {
      if (areasEqual(iface.areaId, areaId) && iface.state !== 'Down') this.restartInterface(iface);
    }
  }

  setAreaDefaultCost(areaId: string, cost: number | undefined): void {
    this.ensureArea(areaId).defaultCost = cost;
  }

  protected minimumLsArrivalMs = OSPF_MIN_LS_ARRIVAL * 1000;
  private lsaThrottle: OspfThrottle = DEFAULT_LSA_THROTTLE;
  private originationThrottle = new LsaOriginationThrottle(DEFAULT_LSA_THROTTLE);
  private pacing: OspfPacing = {};
  private readonly pacer = new PacketPacer(() => this.now(), (milliseconds, emit) => { this.timers.setTimeout(emit, milliseconds); });
  private secondsInLsaGroup = 0;

  setLsaPacing(minimumArrivalMs: number | undefined, throttle: OspfThrottle | undefined, pacing: OspfPacing = {}): void {
    this.minimumLsArrivalMs = minimumArrivalMs ?? OSPF_MIN_LS_ARRIVAL * 1000;
    const { initial, hold, max } = throttle ?? DEFAULT_LSA_THROTTLE;
    if (initial !== this.lsaThrottle.initial || hold !== this.lsaThrottle.hold || max !== this.lsaThrottle.max) {
      this.lsaThrottle = { initial, hold, max };
      this.originationThrottle = new LsaOriginationThrottle(this.lsaThrottle);
    }
    this.pacing = pacing;
  }

  getLsaPacing(): OspfPacing & { readonly arrivalMs: number; readonly throttle: OspfThrottle } {
    return { ...this.pacing, arrivalMs: this.minimumLsArrivalMs, throttle: this.lsaThrottle };
  }

  private closesLsaGroup(): boolean {
    this.secondsInLsaGroup += 1;
    if (this.secondsInLsaGroup < (this.pacing.lsaGroupSec ?? 1)) return false;
    this.secondsInLsaGroup = 0;
    return true;
  }

  private refreshesAt(age: number, groupCloses: boolean): boolean {
    if (this.pacing.lsaGroupSec === undefined) return age === OSPF_LS_REFRESH_TIME;
    return age >= OSPF_LS_REFRESH_TIME && (groupCloses || age === OSPF_MAX_AGE - 1);
  }

  private maximumMetric: MaximumMetric | null = null;
  private maximumMetricUntil = 0;
  private redistributedRoutes: readonly RedistributedRoute[] = [];

  setMaximumMetric(settings: MaximumMetric | null): void {
    this.maximumMetric = settings;
  }

  announcesMaximumMetric(): boolean {
    if (this.maximumMetric === null) return false;
    return this.maximumMetric.onStartupSec === undefined || this.now() < this.maximumMetricUntil;
  }

  startupBegins(): void {
    const seconds = this.maximumMetric?.onStartupSec;
    if (seconds === undefined) return;
    this.maximumMetricUntil = this.now() + seconds * 1000;
    this.originateEverything();
    this.timers.setTimeout(() => this.originateEverything(), seconds * 1000);
  }

  originateEverything(): void {
    this.originateLocalLSAs();
    this.replaceRedistributedRoutes(this.redistributedRoutes);
    this.scheduleSPF();
  }

  protected linkMetric(metric: number, leadsToStub: boolean): number {
    return this.announcesMaximumMetric() && (!leadsToStub || this.maximumMetric!.includeStub) ? MAX_LINK_METRIC : metric;
  }

  protected summaryMetric(metric: number): number {
    return this.announcesMaximumMetric() ? this.maximumMetric!.summaryMetric ?? metric : metric;
  }

  protected externalMetric(metric: number): number {
    return this.announcesMaximumMetric() ? this.maximumMetric!.externalMetric ?? metric : metric;
  }

  setAbrRequiresBackbone(required: boolean): void {
    this.config.abrRequiresBackbone = required;
  }

  setAreaAuthentication(areaId: string, mode: 'simple' | 'message-digest' | 'null'): void {
    this.ensureArea(areaId).authentication = mode;
  }

  protected ensureArea(areaId: string): OSPFArea {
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
  addVirtualLink(
    transitAreaId: string, peerRouterId: string,
    timers: OspfVirtualLinkOptions = {},
  ): void {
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

    const backbone = this.backboneAreaId();
    const vlIface: OSPFInterface = {
      name: `vl-${transitAreaId}-${peerRouterId}`,
      ipAddress: this.unspecifiedAddress,
      mask: '255.255.255.255',
      areaId: backbone,
      state: 'PointToPoint',
      networkType: 'point-to-point',
      helloInterval: timers.helloInterval ?? OSPF_DEFAULT_HELLO_INTERVAL,
      deadInterval: timers.deadInterval ?? OSPF_DEFAULT_DEAD_INTERVAL,
      retransmitInterval: timers.retransmitInterval ?? OSPF_DEFAULT_RETRANSMIT_INTERVAL,
      transmitDelay: timers.transmitDelay ?? OSPF_DEFAULT_TRANSMIT_DELAY,
      priority: 0,                 // VL never participates in DR election
      dr: '0.0.0.0',
      bdr: '0.0.0.0',
      cost: 1,                     // updated from transit area SPF tree after each SPF run
      helloTimer: null,
      waitTimer: null,
      neighbors: new Map(),
      passive: false,
      authType: timers.authType ?? 0,
      authKey: timers.authKey ?? '',
      md5Keys: new Map(timers.md5Keys),
      keyRing: timers.keyRing,
      mtu: 1500,
      propagationDelayMs: 0,
    };

    this.virtualLinks.set(peerRouterId, { transitAreaId, peerRouterId, iface: vlIface });

    this.ensureArea(backbone);
  }

  /**
   * Return all configured virtual links, keyed by peer Router ID.
   */
  getVirtualLinks(): Map<string, OspfVirtualLink> {
    return this.virtualLinks;
  }

  /**
   * Configure NSSA-specific options for an area.
   * Cisco equivalents: `area X nssa no-summary` / `area X nssa default-information-originate`
   * Sets area type to 'nssa' and applies the given options.
   */
  configureNSSA(
    areaId: string,
    options: {
      noSummary?: boolean; defaultInfoOriginate?: boolean; defaultMetric?: number; defaultMetricType?: 1 | 2; redistributes?: boolean;
    } = {},
  ): void {
    this.setAreaType(areaId, 'nssa');
    const area = this.config.areas.get(areaId)!;
    if (options.noSummary !== undefined) area.nssaNoSummary = options.noSummary;
    if (options.defaultInfoOriginate !== undefined) area.nssaDefaultInfoOriginate = options.defaultInfoOriginate;
    if (options.defaultMetric !== undefined) area.nssaDefaultMetric = options.defaultMetric;
    if (options.defaultMetricType !== undefined) area.nssaDefaultMetricType = options.defaultMetricType;
    if (options.redistributes !== undefined) area.nssaRedistributes = options.redistributes;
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

  private loseNeighbors(iface: OSPFInterface): void {
    for (const neighbor of [...iface.neighbors.values()]) this.neighborEvent(iface, neighbor, 'KillNbr');
    iface.neighbors.clear();
  }

  protected restartInterface(iface: OSPFInterface): void {
    this.loseNeighbors(iface);
    this.timers.clear(iface.helloTimer);
    iface.helloTimer = null;
    this.timers.clear(iface.waitTimer);
    iface.waitTimer = null;
    iface.dr = '0.0.0.0';
    iface.bdr = '0.0.0.0';
    iface.state = 'Down';
    this.interfaceUp(iface.name);
  }

  setGracefulHelper(policy: GracefulHelperPolicy): void { this.graceful.setHelperPolicy(policy); }

  gracefulRestart(): Pick<GracefulRestart, 'helperPolicy' | 'isRestarting' | 'lastRestart' | 'restartEndsAt' | 'describedOn'> {
    return this.graceful;
  }

  restart(graceful: GracefulRestartRequest | null, routerId = this.config.routerId): void {
    const links = this.floodingInterfaces().filter((iface) => iface.networkType !== 'loopback' && !iface.passive);
    const adjacent = links.filter((iface) => this.hasFullNeighborOnInterface(iface));
    this.areasToRejoin = new Set((adjacent.length > 0 ? adjacent : links).map((iface) => iface.areaId));
    if (graceful) this.graceful.announce(graceful);
    else {
      this.graceful.abandon();
      this.flushEverythingOriginated();
    }
    for (const link of this.virtualLinks.values()) this.silenceVirtualLink(link);
    const active = [...this.interfaces.values()].filter((iface) => iface.state !== 'Down');
    for (const iface of active) this.loseNeighbors(iface);
    this.forgetDatabase();
    this.config.routerId = routerId;
    for (const iface of active) this.restartInterface(iface);
    if (graceful) return;
    this.originateEverything();
    this.runSPF();
  }

  private flushEverythingOriginated(): void {
    for (const { areaId, lsas } of this.stores()) {
      for (const lsa of [...lsas.values()]) {
        if (lsa.advertisingRouter === this.config.routerId) this.flushOwnLSA(areaId, lsa.lsType, lsa.linkStateId);
      }
    }
  }

  protected forgetDatabase(): void {
    for (const pending of this.deferredOriginations.values()) this.timers.clear(pending.timer);
    this.deferredOriginations.clear();
    this.lsdb = createEmptyLSDB();
    this.spfTreeCache.clear();
    this.lastOriginationAt.clear();
    this.lsArrivalTimes.clear();
    this.flushedInstances.clear();
  }

  protected countsAsTopology(lsa: LSAHeader): boolean {
    return !isGraceLsa(lsa) && lsa.lsType !== LINK_LSA;
  }

  protected withholds(lsa: LSAHeader): boolean {
    return this.graceful.isRestarting() && this.countsAsTopology(lsa);
  }

  private confirmedOriginations: Set<string> | null = null;

  private resumeAfterRestart(): void {
    const confirmed = new Set<string>();
    this.confirmedOriginations = confirmed;
    this.originateEverything();
    this.runSPF();
    this.confirmedOriginations = null;
    for (const { areaId, lsas } of this.stores()) {
      for (const lsa of [...lsas.values()]) {
        if (lsa.advertisingRouter !== this.config.routerId || !this.countsAsTopology(lsa)) continue;
        if (!confirmed.has(this.instanceKey(areaId, lsa))) this.flushOwnLSA(areaId, lsa.lsType, lsa.linkStateId);
      }
    }
  }

  private adjacencyStanding(): AdjacencyStanding {
    const standings = [...this.areasToRejoin].flatMap((areaId) => {
      const own = this.lookupLSA(areaId, this.lsaTypes.router, this.routerLsaId(), this.config.routerId);
      return own ? this.adjacenciesOf(areaId, own) : ['pending' as const];
    });
    if (standings.includes('inconsistent')) return 'inconsistent';
    return standings.includes('pending') ? 'pending' : 'restored';
  }

  private areasToRejoin: ReadonlySet<string> = new Set();

  protected standingOf(routerId: string | undefined, answered: boolean | undefined): AdjacencyStanding {
    if (answered === false) return 'inconsistent';
    return this.getNeighbors().some((neighbor) => neighbor.routerId === routerId && neighbor.state === 'Full')
      || (routerId !== undefined && this.virtualLinks.get(routerId)?.iface.neighbors.get(routerId)?.state === 'Full')
      ? 'restored' : 'pending';
  }

  protected attachedStandings(attached: readonly string[] | undefined): AdjacencyStanding[] {
    if (attached === undefined) return ['pending'];
    return attached.filter((routerId) => routerId !== this.config.routerId).map((routerId) => this.standingOf(routerId, true));
  }

  private stopHelping(iface: OSPFInterface, neighbor: OSPFNeighbor, heardOneWay: boolean): void {
    if (this.now() - neighbor.lastHelloReceived >= iface.deadInterval * 1000) this.neighborEvent(iface, neighbor, 'InactivityTimer');
    else if (heardOneWay) this.neighborEvent(iface, neighbor, 'OneWay');
    if ((iface.networkType === 'broadcast' || iface.networkType === 'nbma') && iface.state !== 'Waiting') this.drElection(iface);
    this.originateRouterLSA(iface.areaId);
    if (iface.state === 'DR') this.originateNetworkLSA(iface);
    const transitAreaId = this.transitAreaOf(iface.name);
    if (transitAreaId) this.originateRouterLSA(transitAreaId);
  }

  protected exchangesGrace(): boolean { return true; }

  protected takesGrace(_neighbor: OSPFNeighbor): boolean { return true; }

  protected learnCapabilities(_neighbor: OSPFNeighbor, _options: number): void {}

  protected descriptionOptions(areaId: string): number { return this.optionsFor(areaId); }

  private sendOnLink(iface: OSPFInterface, lsa: LSA): void {
    if (!this.exchangesGrace() || iface.withholdsLsas === true) return;
    lsa.checksum = this.checksumOf(lsa);
    if (this.floodOnInterface(iface, lsa, (neighbor) => this.takesGrace(neighbor))) return;
    if (iface.networkType === 'nbma' || this.isVirtual(iface)) return;
    this.dispatchOutgoing(iface.name, this.updateCarrying(iface, lsa), this.allSpfRouters);
  }

  private heldOn(iface: OSPFInterface, header: Pick<LSAHeader, 'lsType' | 'linkStateId' | 'advertisingRouter'>): LSA | undefined {
    if (isGraceLsa(header as LSAHeader)) return this.graceful.lookup(iface, header.advertisingRouter);
    return this.lookupLSA(iface.areaId, header.lsType, header.linkStateId, header.advertisingRouter);
  }

  isPassiveInterface(ifName: string): boolean {
    return this.config.passiveInterfaces.has(ifName);
  }

  setReferenceBandwidth(mbps: number): void {
    this.config.autoCostReferenceBandwidth = mbps;
    this.config.referenceBandwidth = mbps * 1_000_000;
    for (const iface of this.interfaces.values()) {
      if (iface.costExplicit) continue;
      const bw = LinkStateEngine.inferInterfaceBandwidthBps(iface.name);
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
  protected completeInterface(_iface: OSPFInterface, _options?: OSPFInterfaceOptions): void {}

  protected enableInterface(
    name: string,
    ipAddress: string,
    mask: string,
    areaId: string,
    options?: OSPFInterfaceOptions,
  ): OSPFInterface {
    this.ensureArea(areaId);
    const bandwidth = options?.bandwidthBps ?? LinkStateEngine.inferInterfaceBandwidthBps(name);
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
      retransmitInterval: options?.retransmitInterval ?? OSPF_DEFAULT_RETRANSMIT_INTERVAL,
      transmitDelay: options?.transmitDelay ?? OSPF_DEFAULT_TRANSMIT_DELAY,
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
      keyRing: options?.keyRing,
      mtu: options?.mtu ?? 1500,
      mtuIgnore: options?.mtuIgnore ?? false,
      helloMultiplier: options?.helloMultiplier || undefined,
      withholdsLsas: options?.withholdsLsas,
      unicastNeighbors: options?.unicastNeighbors,
      propagationDelayMs: options?.propagationDelayMs ?? 0,
    };

    this.completeInterface(iface, options);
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

  protected reactivateInterface(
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
    iface.retransmitInterval = options?.retransmitInterval ?? iface.retransmitInterval;
    iface.transmitDelay = options?.transmitDelay ?? iface.transmitDelay;
    iface.mtu = options?.mtu ?? iface.mtu;
    iface.mtuIgnore = options?.mtuIgnore ?? iface.mtuIgnore;
    if (options !== undefined && 'unicastNeighbors' in options) iface.unicastNeighbors = options.unicastNeighbors;
    if (options?.helloMultiplier !== undefined || options?.withholdsLsas !== undefined) this.tuneInterface(iface, options);
    iface.propagationDelayMs = options?.propagationDelayMs ?? iface.propagationDelayMs;
    iface.authType = options?.authType ?? iface.authType;
    iface.authKey = options?.authKey ?? iface.authKey;
    if (options?.md5Keys !== undefined) iface.md5Keys = new Map(options.md5Keys);
    if (options?.authType !== undefined) iface.keyRing = options.keyRing;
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
    if (iface.state === 'DR') this.flushNetworkLSA(iface);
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

    this.setInterfaceState(iface, 'Down');
    iface.neighbors.clear();
    iface.dr = '0.0.0.0';
    iface.bdr = '0.0.0.0';

    if (wasDR) this.flushNetworkLSA(iface);
    this.refreshRouterLSAForArea(areaId);
    this.scheduleSPF();
  }

  removeInterface(name: string): void {
    if (!this.interfaces.has(name)) return;
    this.deactivateInterface(name);
    this.interfaces.delete(name);
    this._refreshInterfaceNeighborSignals();
  }

  protected setInterfaceState(iface: OSPFInterface, newState: OSPFInterfaceState): void {
    const oldState = iface.state;
    if (oldState === newState) return;
    iface.state = newState;
    this.getBus().publish({
      topic: 'ospf.interface.state-changed',
      payload: { ...this.routerRef(), iface: iface.name, oldState, newState },
    });
  }

  protected hasInterfaceInArea(areaId: string): boolean {
    for (const [, iface] of this.interfaces) {
      if (iface.state !== 'Down' && areasEqual(iface.areaId, areaId)) return true;
    }
    for (const [, vl] of this.virtualLinks) {
      if (areasEqual(vl.iface.areaId, areaId)) return true;
    }
    return false;
  }

  protected refreshRouterLSAForArea(areaId: string): void {
    if (this.hasInterfaceInArea(areaId)) {
      this.originateRouterLSA(areaId);
    } else {
      this.flushOwnLSA(areaId, this.lsaTypes.router, this.routerLsaId());
    }
  }

  protected flushOwnLSA(areaId: string, lsType: LSAType, linkStateId: string): void {
    const store = this.storeFor(lsType, areaId);
    if (!store) return;
    const key = makeLSDBKey(lsType, linkStateId, this.config.routerId);
    const lsa = store.get(key);
    if (!lsa || this.withholds(lsa)) return;

    const instance = this.instanceKey(areaId, lsa);
    this.cancelDeferredOrigination(instance);
    this.lastSequence.set(instance, Math.max(this.lastSequence.get(instance) ?? 0, lsa.lsSequenceNumber));
    const flushed = { ...lsa, lsAge: OSPF_MAX_AGE } as LSA;
    this.floodLSA(areaId, flushed, null);
    store.delete(key);
    this.flushedInstances.set(instance, flushed);
    this.graceful.topologyChanged(areaId, flushed, true);

    this.getBus().publish({
      topic: 'ospf.lsa.flushed',
      payload: { ...this.routerRef(), areaId, lsa: this.headerOf(flushed), reason: 'topology-change' },
    } as never);
  }

  interfacesInArea(areaId: string): number {
    return [...this.interfaces.values()].filter((iface) => areasEqual(iface.areaId, areaId)).length;
  }

  setInterfaceTuning(name: string, tuning: Pick<OSPFInterfaceOptions, 'helloMultiplier' | 'withholdsLsas'>): void {
    const iface = this.interfaces.get(name);
    if (iface) this.tuneInterface(iface, tuning);
  }

  private tuneInterface(iface: OSPFInterface, tuning: Pick<OSPFInterfaceOptions, 'helloMultiplier' | 'withholdsLsas'>): void {
    const multiplier = tuning.helloMultiplier || undefined;
    if ('helloMultiplier' in tuning && multiplier !== iface.helloMultiplier) {
      iface.helloMultiplier = multiplier;
      if (iface.helloTimer) this.startHelloTimer(iface);
    }
    if (tuning.withholdsLsas === undefined || tuning.withholdsLsas === (iface.withholdsLsas ?? false)) return;
    iface.withholdsLsas = tuning.withholdsLsas;
    if (iface.state !== 'Down' && !iface.passive) this.restartInterface(iface);
  }

  helloPeriodMs(iface: OSPFInterface): number {
    return iface.helloMultiplier === undefined ? iface.helloInterval * 1000 : Math.floor(1000 / iface.helloMultiplier);
  }

  protected announcedHelloInterval(iface: OSPFInterface): number {
    return iface.helloMultiplier === undefined ? iface.helloInterval : 0;
  }

  helloDueInMs(iface: OSPFInterface): number {
    const period = this.helloPeriodMs(iface);
    return iface.helloArmedAt === undefined ? 0 : period - ((this.now() - iface.helloArmedAt) % period);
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
    const bw = LinkStateEngine.inferInterfaceBandwidthBps(ifName);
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

  sendVLHelloForPeer(peerRouterId: string): void {
    const link = this.virtualLinks.get(peerRouterId);
    if (!link) return;
    const egress = this.virtualEgress(link);
    if (!egress) return;
    link.iface.ipAddress = egress.source;
    this.sendHelloTo(link.iface, egress.destination);
  }

  sendVirtualHellos(): void {
    for (const peerRouterId of this.virtualLinks.keys()) this.sendVLHelloForPeer(peerRouterId);
  }

  transitAreaOf(ifaceName: string): string | undefined {
    return this.virtualLinkOn(ifaceName)?.transitAreaId;
  }

  protected virtualLinkOn(ifaceName: string): OspfVirtualLink | undefined {
    return [...this.virtualLinks.values()].find((link) => link.iface.name === ifaceName);
  }

  protected transitVertex(link: OspfVirtualLink): SPFVertex | undefined {
    for (const [areaId, tree] of this.spfTreeCache) {
      if (areasEqual(areaId, link.transitAreaId)) return tree.get(link.peerRouterId);
    }
    return undefined;
  }

  protected virtualEgress(link: OspfVirtualLink): { iface: string; source: string; destination: string } | null {
    const vertex = this.transitVertex(link);
    const known = link.iface.neighbors.get(link.peerRouterId)?.ipAddress;
    const destination = (vertex ? this.virtualPeerAddress(link, vertex) : null) ?? known;
    const transit = (vertex?.outInterface ? this.interfaces.get(vertex.outInterface) : undefined)
      ?? [...this.interfaces.values()].find((iface) => areasEqual(iface.areaId, link.transitAreaId));
    return destination && transit
      ? { iface: transit.name, source: this.virtualSourceAddress(transit), destination }
      : null;
  }

  virtualLinkEgress(peerRouterId: string): string | null {
    const link = this.virtualLinks.get(peerRouterId);
    return link === undefined || this.transitVertex(link) === undefined ? null : this.virtualEgress(link)?.iface ?? null;
  }

  virtualPeerAt(destination: string): string | undefined {
    return [...this.virtualLinks.values()].find((link) => this.virtualEgress(link)?.destination === destination)?.peerRouterId;
  }

  protected virtualPath(peerRouterId: string): { nextHop: string | null; iface: string | null } {
    const link = this.virtualLinks.get(peerRouterId);
    if (!link) return { nextHop: null, iface: null };
    const vertex = this.transitVertex(link);
    return {
      nextHop: vertex?.nextHop ?? link.iface.neighbors.get(peerRouterId)?.ipAddress ?? null,
      iface: vertex?.outInterface ?? this.virtualEgress(link)?.iface ?? null,
    };
  }

  private settleVirtualLinks(): void {
    for (const link of this.virtualLinks.values()) {
      const vertex = this.transitVertex(link);
      if (vertex) {
        if (link.iface.cost !== vertex.distance) {
          link.iface.cost = vertex.distance;
          if (link.iface.neighbors.size > 0) this.originateRouterLSA(link.iface.areaId);
        }
        if (!link.iface.helloTimer && this.sendCallback) this.startHelloTimer(link.iface);
      } else if (link.iface.helloTimer) {
        this.silenceVirtualLink(link);
      }
    }
  }

  private silenceVirtualLink(link: OspfVirtualLink): void {
    this.timers.clear(link.iface.helloTimer);
    link.iface.helloTimer = null;
    this.loseNeighbors(link.iface);
  }

  removeVirtualLink(peerRouterId: string): void {
    const link = this.virtualLinks.get(peerRouterId);
    if (!link) return;
    this.timers.clear(link.iface.helloTimer);
    for (const neighbor of [...link.iface.neighbors.values()]) this.neighborEvent(link.iface, neighbor, 'KillNbr');
    this.virtualLinks.delete(peerRouterId);
    this.originateRouterLSA(link.iface.areaId);
  }

  protected resolveVLIface(ifaceName: string, peerRouterId: string, packetAreaId: string): OSPFInterface | null {
    if (!isBackboneAreaId(packetAreaId)) return null;
    const transitIface = this.interfaces.get(ifaceName);
    if (!transitIface || isBackboneAreaId(transitIface.areaId)) return null;
    const vl = this.virtualLinks.get(peerRouterId);
    if (!vl || !areasEqual(vl.transitAreaId, transitIface.areaId)) return null;
    vl.iface.ipAddress = this.virtualSourceAddress(transitIface);
    return vl.iface;
  }

  protected ifaceForReceivedPacket(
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

  // ─── Interface State Machine ───────────────────────────────────

  interfaceUp(name: string): void {
    const iface = this.interfaces.get(name);
    if (!iface) return;

    const oldState = iface.state;
    if (iface.networkType === 'loopback') {
      iface.state = 'Loopback';
    } else if (iface.networkType === 'point-to-point' || iface.networkType === 'point-to-multipoint') {
      iface.state = 'PointToPoint';
    } else {
      iface.state = 'Waiting';
      iface.waitTimer = this.timers.setTimeout(() => {
        iface.waitTimer = null;
        this.drElection(iface);
      }, iface.deadInterval * 1000);
    }

    if (!iface.passive && iface.networkType !== 'loopback') {
      this.startHelloTimer(iface);
    }

    this.originateRouterLSA(iface.areaId);

    if (oldState !== iface.state) {
      this.getBus().publish({
        topic: 'ospf.interface.state-changed',
        payload: { ...this.routerRef(), iface: iface.name, oldState, newState: iface.state },
      });
    }
  }

  rearmHello(name: string): void {
    const iface = this.interfaces.get(name);
    if (iface?.helloTimer) this.startHelloTimer(iface);
  }

  protected startHelloTimer(iface: OSPFInterface): void {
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

    iface.helloArmedAt = this.now();
    iface.helloTimer = this.timers.setInterval(
      requestSend,
      this.helloPeriodMs(iface),
    );
  }

  /**
   * [actor-API] Send a Hello on the named interface NOW.
   * Called by `HelloActor` in response to `ospf.hello.send-requested`.
   * Public-but-internal: user code should publish the event instead.
   */
  sendHelloOnInterface(ifaceName: string): void {
    const link = this.virtualLinkOn(ifaceName);
    if (link) {
      this.sendVLHelloForPeer(link.peerRouterId);
      return;
    }
    const iface = this.interfaces.get(ifaceName);
    if (iface) this.sendHello(iface);
  }

  // ─── Hello Protocol (RFC 2328 §9.5) ───────────────────────────

  protected sendHello(iface: OSPFInterface): void {
    if (!iface.unicastNeighbors) {
      this.sendHelloTo(iface, this.allSpfRouters);
      return;
    }
    const heard = new Set([...iface.neighbors.values()].map((neighbor) => neighbor.ipAddress));
    for (const address of heard) this.sendHelloTo(iface, address);
    const polled = iface.lastPolledAt ??= new Map();
    for (const { address, pollIntervalSec } of iface.unicastNeighbors) {
      const last = polled.get(address);
      if (heard.has(address) || (last !== undefined && this.now() - last < pollIntervalSec * 1000)) continue;
      polled.set(address, this.now());
      this.sendHelloTo(iface, address);
    }
  }

  /**
   * Process an incoming Hello packet (RFC 2328 §10.5)
   */
  processHello(ifaceName: string, srcIP: string, hello: AnyHelloPacket): void {
    this.dispatchIncoming(ifaceName, hello as OSPFPacket, srcIP);
    const iface = this.ifaceForReceivedPacket(
      ifaceName, hello.areaId, hello.routerId, srcIP, 1);
    if (!iface) return;
    // passive-interface: hellos neither sent nor processed (IOS behaviour)
    if (iface.passive) return;
    if (iface.networkType === 'point-to-point' && iface.unicastNeighbors?.some(({ address }) => address === srcIP) === false) return;

    // Validate hello parameters
    if (iface.networkType === 'broadcast' && 'networkMask' in hello && hello.networkMask !== iface.mask) {
      this.publierDiscordanceHello(ifaceName, iface, hello, srcIP);
      return;
    }
    if ((hello.options & this.areaTypeOptions) !== (this.optionsFor(iface.areaId) & this.areaTypeOptions)) return;
    if ((iface.helloMultiplier === undefined && hello.helloInterval !== iface.helloInterval) || hello.deadInterval !== iface.deadInterval) {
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
    if (!neighbor.helping || hello.designatedRouter !== NO_ROUTER) {
      neighbor.neighborDR = hello.designatedRouter;
      neighbor.neighborBDR = hello.backupDesignatedRouter;
    }
    neighbor.lastHelloReceived = this.now();
    neighbor.options = hello.options;
    if ('interfaceId' in hello) neighbor.interfaceId = hello.interfaceId;
    const designation = this.designationOf(neighbor);

    // HelloReceived event (resets dead timer)
    this.neighborEvent(iface, neighbor, 'HelloReceived');

    // Check if we are listed in the neighbor's hello (2-Way check)
    const seesUs = hello.neighbors.includes(this.config.routerId);
    let twoWayTransition = false;

    if (seesUs) {
      if (neighbor.helping) neighbor.helping.heardOneWay = false;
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
    if (iface.state === 'Waiting' && this.graceful.isRestarting() && this.resumesRole(iface, hello)) {
      this.timers.clear(iface.waitTimer);
      iface.waitTimer = null;
      this.drElection(iface);
    } else if (iface.state === 'Waiting') {
      // BackupSeen case 1: neighbor declares itself BDR
      if (hello.backupDesignatedRouter === designation) {
        if (iface.waitTimer) { this.timers.clear(iface.waitTimer); iface.waitTimer = null; }
        this.drElection(iface);
      }
      // BackupSeen case 2: neighbor declares itself DR with no BDR
      else if (hello.designatedRouter === designation && hello.backupDesignatedRouter === '0.0.0.0') {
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

  private resumesRole(iface: OSPFInterface, hello: AnyHelloPacket): boolean {
    const own = this.ownDesignation(iface);
    if (hello.designatedRouter === own) iface.dr = own;
    else if (hello.backupDesignatedRouter === own) iface.bdr = own;
    else return false;
    return true;
  }

  protected createNeighbor(
    routerId: string,
    ipAddress: string,
    ifaceName: string,
    hello: AnyHelloPacket,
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
        if (neighbor.helping) {
          neighbor.helping.heardOneWay = true;
          break;
        }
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
        this.graceful.forgetHelp(neighbor);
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
        if (neighbor.helping) break;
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


  protected publierDiscordanceHello(
    ifaceName: string,
    iface: OSPFInterface,
    hello: AnyHelloPacket,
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
        ...('networkMask' in hello ? { maskReceived: hello.networkMask, maskConfigured: iface.mask } : {}),
      },
    });
  }

  protected setNeighborState(
    iface: OSPFInterface,
    neighbor: OSPFNeighbor,
    next: OSPFNeighbor['state'],
    event: OSPFNeighborEvent,
  ): void {
    const from = neighbor.state;
    if (from === next) return;
    neighbor.state = next;
    neighbor.stateChanges = (neighbor.stateChanges ?? 0) + 1;
    if (neighbor.helping && next === 'ExStart') neighbor.helping.heardOneWay = false;
    neighbor.fullSince = next === 'Full' ? neighbor.helping?.fullSince ?? this.now() : undefined;
    if (!neighbor.helping && (next === 'Down' || from === 'Full')) {
      this.lastLoss = {
        routerId: neighbor.routerId, address: neighbor.ipAddress, areaId: iface.areaId, iface: iface.name, event, passive: iface.passive, at: this.now(),
      };
    }

    this.eventLog.push(`${this.protocolName}: Neighbor ${neighbor.routerId} (${iface.name}): ${from} -> ${next} (${event})`);
    this.neighborChangeCount++;
    const logged = adjacencyChangeIsLogged(this.config, from, next);
    if (this.logAdjacencyChanges || logged) {
      this.eventLog.push(`%${this.protocolName}-5-ADJCHG: ${adjacencyChangeText({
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

  private lastLoss: OspfNeighborLoss | null = null;

  lastNeighborLoss(): OspfNeighborLoss | null { return this.lastLoss; }

  setAdjacencyLogging(enabled: boolean, detail: boolean): void {
    this.config.logAdjacencyChanges = enabled;
    this.config.logAdjacencyChangesDetail = detail;
  }

  /**
   * Called when a neighbor adjacency reaches Full state (RFC 2328 §10.4).
   * Triggers Router-LSA re-origination and schedules SPF.
   */
  protected onAdjacencyFull(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    const msg = `${this.protocolName}: Adjacency with ${neighbor.routerId} (${iface.name}) is now Full`;
    this.eventLog.push(msg);
    // Router-LSA and SPF are triggered in neighborEvent via the state change check
  }

  protected resetDeadTimer(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    this.clearDeadTimer(neighbor);
    neighbor.deadTimer = this.timers.setTimeout(() => {
      this.neighborEvent(iface, neighbor, 'InactivityTimer');
    }, iface.deadInterval * 1000);
  }

  protected clearDeadTimer(neighbor: OSPFNeighbor): void {
    if (neighbor.deadTimer) {
      this.timers.clear(neighbor.deadTimer);
      neighbor.deadTimer = null;
    }
  }

  private static awaitsDescription(neighbor: OSPFNeighbor): boolean {
    return neighbor.state === 'ExStart' || (neighbor.state === 'Exchange' && neighbor.isMaster);
  }

  /**
   * Start DD retransmission timer (RFC 2328 §10.6).
   * Resends the last DD packet if no response within RxmtInterval.
   */
  protected startDDRetransmitTimer(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    if (!LinkStateEngine.awaitsDescription(neighbor)) return;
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

  protected cancelDDRetransmitTimer(neighbor: OSPFNeighbor): void {
    if (neighbor.ddRetransmitTimer) {
      this.timers.clear(neighbor.ddRetransmitTimer);
      neighbor.ddRetransmitTimer = null;
    }
  }

  /**
   * Start LSR retransmission timer (RFC 2328 §10.9).
   * Resends the LS Request if no LSU response within RxmtInterval.
   */
  protected startLSRRetransmitTimer(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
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

  protected cancelLSRRetransmitTimer(neighbor: OSPFNeighbor): void {
    if (neighbor.lsrRetransmitTimer) {
      this.timers.clear(neighbor.lsrRetransmitTimer);
      neighbor.lsrRetransmitTimer = null;
    }
  }

  protected queueForRetransmission(iface: OSPFInterface, neighbor: OSPFNeighbor, lsa: LSA): void {
    neighbor.lsRetransmissionList = neighbor.lsRetransmissionList.filter((queued) => !sameLsa(queued, lsa));
    neighbor.lsRetransmissionList.push(lsa);
    this.startLSURetransmitTimer(iface, neighbor);
  }

  protected startLSURetransmitTimer(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    if (neighbor.lsuRetransmitTimer) return;
    neighbor.lsuRetransmitTimer = this.timers.setTimeout(() => {
      neighbor.lsuRetransmitTimer = null;
      this.getBus().publish({
        topic: 'ospf.lsu.retransmit-due',
        payload: { ...this.routerRef(), iface: iface.name, neighborId: neighbor.routerId },
      });
    }, iface.retransmitInterval * 1000);
  }

  protected cancelLSURetransmitTimer(neighbor: OSPFNeighbor): void {
    if (neighbor.lsuRetransmitTimer) {
      this.timers.clear(neighbor.lsuRetransmitTimer);
      neighbor.lsuRetransmitTimer = null;
    }
  }

  protected dropFromRetransmission(neighbor: OSPFNeighbor, header: LSAHeader): void {
    neighbor.lsRetransmissionList = neighbor.lsRetransmissionList
      .filter((queued) => !(sameLsa(queued, header) && this.isSameInstance(queued, header)));
    if (neighbor.lsRetransmissionList.length === 0) this.cancelLSURetransmitTimer(neighbor);
  }

  protected evictOlderInstances(areaId: string, lsa: LSA): void {
    for (const iface of this.interfaces.values()) {
      if (!this.carriesScope(iface, areaId, lsa)) continue;
      for (const neighbor of iface.neighbors.values()) {
        if (neighbor.lsRetransmissionList.length === 0) continue;
        neighbor.lsRetransmissionList = neighbor.lsRetransmissionList
          .filter((queued) => !(sameLsa(queued, lsa) && !this.isNewerLSA(queued, lsa)));
        if (neighbor.lsRetransmissionList.length === 0) this.cancelLSURetransmitTimer(neighbor);
      }
    }
  }

  protected sendHelloTo(iface: OSPFInterface, destIP: string): void {
    if (!this.sendCallback) return;
    this.dispatchOutgoing(iface.name, this.helloFor(iface) as OSPFPacket, destIP);
  }

  /**
   * Determine if we should form a full adjacency with this neighbor.
   * RFC 2328 §10.4: On broadcast/NBMA, only DR/BDR form adjacencies with all.
   * On point-to-point, always form adjacency.
   */
  protected shouldFormAdjacency(iface: OSPFInterface, neighbor: OSPFNeighbor): boolean {
    if (iface.networkType === 'point-to-point' || iface.networkType === 'point-to-multipoint') {
      return true;
    }

    // Broadcast/NBMA: form adjacency if we or neighbor are DR/BDR
    if (iface.state === 'DR' || iface.state === 'Backup') return true;
    // Check what the neighbor declared in its Hello packets
    const designation = this.designationOf(neighbor);
    if (neighbor.neighborDR === designation || neighbor.neighborBDR === designation) return true;
    // Also check against locally elected DR/BDR (e.g. the elected DR hasn't yet updated its Hello)
    if (iface.dr !== NO_ROUTER && designation === iface.dr) return true;
    if (iface.bdr !== NO_ROUTER && designation === iface.bdr) return true;

    return false;
  }

  // ─── DR/BDR Election (RFC 2328 §9.4) ──────────────────────────

  drElection(iface: OSPFInterface): void {
    if (iface.networkType !== 'broadcast' && iface.networkType !== 'nbma') {
      this.setInterfaceState(iface, 'PointToPoint');
      return;
    }

    interface Candidate {
      routerId: string;
      designation: string;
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
        designation: this.ownDesignation(iface),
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
          designation: this.designationOf(neighbor),
          priority: neighbor.priority,
          declaredDR: neighbor.neighborDR,
          declaredBDR: neighbor.neighborBDR,
        });
      }
    }

    if (candidates.length === 0) {
      iface.dr = '0.0.0.0';
      iface.bdr = '0.0.0.0';
      this.setInterfaceState(iface, 'DROther');
      return;
    }

    const ipToNum = ipToUint32;
    const sortCandidates = (pool: typeof candidates) =>
      pool.sort((a, b) => b.priority - a.priority || (ipToNum(b.routerId) - ipToNum(a.routerId)));

    // Step 1: Elect BDR (candidates not declaring themselves as DR)
    const bdrCandidates = candidates.filter(c => c.declaredDR !== c.designation);
    // Among BDR candidates: prefer those declaring themselves BDR, then highest priority, then highest Router ID
    const bdrDeclaring = bdrCandidates.filter(c => c.declaredBDR === c.designation);
    const bdrPool = bdrDeclaring.length > 0 ? bdrDeclaring : bdrCandidates;
    let bdr = bdrPool.length > 0 ? sortCandidates(bdrPool)[0] : null;

    // Step 2: Elect DR (candidates declaring themselves as DR)
    const drDeclaring = candidates.filter(c => c.declaredDR === c.designation);
    const dr = drDeclaring.length > 0 ? sortCandidates(drDeclaring)[0] : bdr;

    // Step 3 (RFC 2328 §9.4 second pass): if BDR was promoted to DR (dr === bdr),
    // re-elect BDR from remaining candidates excluding the new DR.
    if (dr && bdr && dr.routerId === bdr.routerId) {
      const newDRIp = dr.designation;
      const bdrCandidates2 = candidates.filter(c => c.designation !== newDRIp && c.declaredDR !== c.designation);
      const bdrDeclaring2 = bdrCandidates2.filter(c => c.declaredBDR === c.designation);
      const bdrPool2 = bdrDeclaring2.length > 0 ? bdrDeclaring2 : bdrCandidates2;
      bdr = bdrPool2.length > 0 ? sortCandidates(bdrPool2)[0] : null;
    }

    const oldDr = iface.dr;
    const oldBdr = iface.bdr;
    iface.dr = dr?.designation ?? '0.0.0.0';
    iface.bdr = bdr?.designation ?? '0.0.0.0';

    if (this.isDesignatedRouter(iface)) {
      this.setInterfaceState(iface, 'DR');
    } else if (iface.bdr === this.ownDesignation(iface)) {
      this.setInterfaceState(iface, 'Backup');
    } else {
      this.setInterfaceState(iface, 'DROther');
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

  protected neighborStateOrder(state: OSPFNeighborState): number {
    const order: Record<OSPFNeighborState, number> = {
      'Down': 0, 'Attempt': 1, 'Init': 2, 'TwoWay': 3,
      'ExStart': 4, 'Exchange': 5, 'Loading': 6, 'Full': 7,
    };
    return order[state] ?? 0;
  }

  // ─── DD Exchange (RFC 2328 §10.6-10.8) ─────────────────────────

  private announcedMtu(iface: OSPFInterface): number {
    return this.isVirtual(iface) ? 0 : iface.mtu;
  }

  protected startDDExchange(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    neighbor.ddSeqNumber = Math.floor(this.now() / 1000) & 0xFFFFFFFF;
    // Higher Router ID becomes Master (RFC 2328 §10.6)
    neighbor.isMaster = routerIdOutranks(this.config.routerId, neighbor.routerId);

    // Build DB summary list from our LSDB
    neighbor.dbSummaryList = this.databaseSummaryFor(iface);

    // Send initial DD with I (Init), M (More), MS (Master if applicable) flags
    const flags = DD_FLAG_INIT | DD_FLAG_MORE | (neighbor.isMaster ? DD_FLAG_MASTER : 0);

    const dd: OSPFDDPacket = {
      type: 'ospf',
      version: this.version,
      packetType: 2,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      interfaceMTU: this.announcedMtu(iface),
      options: this.descriptionOptions(iface.areaId),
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
    if (!iface.mtuIgnore && dd.interfaceMTU > iface.mtu) {
      Logger.warn(this.deviceId ?? 'ospf', 'ospf:mtu-mismatch',
        `${this.protocolName} database description from ${dd.routerId} on ${iface.name} rejected: MTU ${dd.interfaceMTU} exceeds ${iface.mtu}`);
      return;
    }

    this.learnCapabilities(neighbor, dd.options);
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
          (neighbor.helping || (iface.networkType !== 'broadcast' && iface.networkType !== 'nbma'))) {
        this.neighborEvent(iface, neighbor, 'SeqNumberMismatch');
        neighbor.dbSummaryList = this.databaseSummaryFor(iface);
        if (neighbor.helping && routerIdOutranks(this.config.routerId, neighbor.routerId)) {
          this.startDDExchange(iface, neighbor);
          return;
        }
        // After SeqNumberMismatch we drop to ExStart — re-process this DD as ExStart
        if ((neighbor.state as string) !== 'ExStart') return;
      } else {
        return;
      }
    }

    const fromMaster = (dd.flags & DD_FLAG_MASTER) !== 0;
    if (neighbor.state === 'ExStart') {
      const isInit = (dd.flags & DD_FLAG_INIT) !== 0;
      if (isInit && fromMaster && routerIdOutranks(dd.routerId, this.config.routerId)) {
        neighbor.isMaster = false;
        neighbor.ddSeqNumber = dd.ddSequenceNumber;
        this.neighborEvent(iface, neighbor, 'NegotiationDone');
      } else if (!isInit && !fromMaster && dd.ddSequenceNumber === neighbor.ddSeqNumber) {
        neighbor.isMaster = true;
        this.noteDescribedLSAs(iface, neighbor, dd);
        this.neighborEvent(iface, neighbor, 'NegotiationDone');
      }
      return;
    }
    if (neighbor.state !== 'Exchange' || fromMaster === neighbor.isMaster) return;

    const peerIsDone = (dd.flags & DD_FLAG_MORE) === 0;
    if (neighbor.isMaster) {
      if (dd.ddSequenceNumber !== neighbor.ddSeqNumber) return;
      this.noteDescribedLSAs(iface, neighbor, dd);
      if (peerIsDone && neighbor.describedAll) {
        this.cancelDDRetransmitTimer(neighbor);
        this.neighborEvent(iface, neighbor, 'ExchangeDone');
      } else {
        this.sendDDWithSummary(iface, neighbor);
      }
      return;
    }
    if (dd.ddSequenceNumber === neighbor.ddSeqNumber) {
      if (neighbor.lastSentDD) this.dispatchOutgoing(iface.name, neighbor.lastSentDD, neighbor.ipAddress);
      return;
    }
    neighbor.ddSeqNumber = dd.ddSequenceNumber;
    this.noteDescribedLSAs(iface, neighbor, dd);
    this.sendDDWithSummary(iface, neighbor);
    if (peerIsDone && neighbor.describedAll) this.neighborEvent(iface, neighbor, 'ExchangeDone');
  }

  private noteDescribedLSAs(iface: OSPFInterface, neighbor: OSPFNeighbor, dd: OSPFDDPacket): void {
    for (const header of dd.lsaHeaders) {
      if (isGraceLsa(header) && !this.exchangesGrace()) continue;
      const existing = this.heldOn(iface, header);
      if (!existing || this.isNewerLSA(header, existing)) neighbor.lsRequestList.push(header);
    }
  }

  protected sendDDWithSummary(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    // RFC 2328 §10.6: each DD packet must fit within the interface MTU.
    // DD packet overhead = 24 (OSPF header) + 8 (DD fields) = 32 bytes.
    // Each LSA summary header = 20 bytes.
    const maxHeaders = Math.max(1, Math.floor((iface.mtu - this.packetHeaderBytes - this.ddFixedBytes) / LSA_HEADER_BYTES));
    const headers = neighbor.dbSummaryList.splice(0, maxHeaders);
    const hasMore = neighbor.dbSummaryList.length > 0;
    neighbor.describedAll = !hasMore;
    if (neighbor.isMaster) neighbor.ddSeqNumber += 1;

    const flags = (hasMore ? DD_FLAG_MORE : 0) | (neighbor.isMaster ? DD_FLAG_MASTER : 0);

    const dd: OSPFDDPacket = {
      type: 'ospf',
      version: this.version,
      packetType: 2,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      interfaceMTU: this.announcedMtu(iface),
      options: this.descriptionOptions(iface.areaId),
      flags,
      ddSequenceNumber: neighbor.ddSeqNumber,
      lsaHeaders: headers,
    };

    neighbor.lastSentDD = dd;
    if (neighbor.isMaster) this.startDDRetransmitTimer(iface, neighbor);
    this.dispatchOutgoing(iface.name, dd, neighbor.ipAddress);
  }

  // ─── LS Request / Update / Ack ─────────────────────────────────

  protected sendLSRequest(iface: OSPFInterface, neighbor: OSPFNeighbor): void {
    if (neighbor.lsRequestList.length === 0) return;

    // RFC 2328 §10.9: LS Request packet overhead = 24 (OSPF header) bytes.
    // Each request entry = 12 bytes (lsType 4 + linkStateId 4 + advertisingRouter 4).
    const maxRequests = Math.max(1, Math.floor((iface.mtu - this.packetHeaderBytes) / 12));
    const requests = neighbor.lsRequestList.slice(0, maxRequests).map(h => ({
      lsType: h.lsType,
      linkStateId: h.linkStateId,
      advertisingRouter: h.advertisingRouter,
    }));

    const lsr: OSPFLSRequestPacket = {
      type: 'ospf',
      version: this.version,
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
    const sender = this.neighborFrom(iface, srcIP, lsr);
    if (!sender || !['Exchange', 'Loading', 'Full'].includes(sender.state)) return;

    const lsas: LSA[] = [];
    for (const req of lsr.requests) {
      const lsa = this.heldOn(iface, req) ?? this.flushedInstances.get(this.instanceKey(iface.areaId, req));
      if (lsa) {
        lsas.push(lsa);
      }
    }

    if (lsas.length === 0) return;

    // RFC 2328 §13.2: fragment the LS Update to stay within interface MTU.
    // LSU overhead = 24 (OSPF header) + 4 (numLSAs field) = 28 bytes.
    // Each LSA's wire size is given by lsa.length (defaulting to 24 for a
    // minimal Router-LSA with zero links).
    const lsuOverhead = this.packetHeaderBytes + 4;
    let batch: LSA[] = [];
    let batchBytes = lsuOverhead;

    const flushBatch = () => {
      if (batch.length === 0) return;
      const lsu: OSPFLSUpdatePacket = {
        type: 'ospf',
        version: this.version,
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

    const neighbor = this.neighborFrom(iface, srcIP, lsu);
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
      if (!this.checksumHolds(lsa)) {
        this.packetStats.rxChecksumErrors++;
        continue;
      }
      if (lsa.lsType === this.lsaTypes.external && this.isStubbed(iface.areaId)) continue;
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

      for (const [, nbr] of iface.neighbors) {
        nbr.lsRequestList = nbr.lsRequestList.filter(
          (h) => makeLSDBKey(h.lsType, h.linkStateId, h.advertisingRouter) !== key,
        );
      }

      if (isGraceLsa(lsa)) {
        if (!this.exchangesGrace()) continue;
        this.graceful.receive(iface, lsa);
        ackedHeaders.push(this.extractHeader(lsa));
        continue;
      }

      const existing = this.lookupLSA(iface.areaId, lsa.lsType, lsa.linkStateId, lsa.advertisingRouter);

      if (lsa.lsAge >= OSPF_MAX_AGE && (!existing || this.isNewerLSA(lsa, existing))) {
        ackedHeaders.push(this.extractHeader(lsa));
        if (existing) {
          this.storeFor(lsa.lsType, iface.areaId)?.delete(key);
          this.lsArrivalTimes.delete(this.instanceKey(iface.areaId, lsa));
          this.flushedInstances.set(this.instanceKey(iface.areaId, lsa), lsa);
          lsdbChanged = true;
          if (this.isTopologyLsa(lsa.lsType)) topologyChanged = true;
          const maxAgeExclude = (iface.networkType === 'broadcast' || iface.networkType === 'nbma')
            ? ifaceName : null;
          this.evictOlderInstances(iface.areaId, lsa);
          this.floodLSA(iface.areaId, lsa, maxAgeExclude);
          this.graceful.topologyChanged(iface.areaId, lsa, true);
        }
        continue;
      }

      if (!existing || this.isNewerLSA(lsa, existing)) {
        if (this.isSelfOriginated(lsa) && !this.graceful.isRestarting()) {
          ackedHeaders.push(this.extractHeader(lsa));
          this.takeBackSelfOriginated(iface.areaId, lsa);
          continue;
        }
        // MinLSArrival (RFC 2328 §13, step 5b): rate-limit acceptance of any
        // instance of the same LSA (same LS type / Link State ID / Adv Router)
        // to at most once per MinLSArrival (1 second).  This applies regardless
        // of whether the incoming LSA has a higher sequence number.
        const arrKey = this.instanceKey(iface.areaId, lsa);
        const now = this.now();
        if (!this.batchConvergence && existing && this.lsArrivalTimes.has(arrKey)) {
          const lastArrival = this.lsArrivalTimes.get(arrKey)!;
          if (now - lastArrival < this.minimumLsArrivalMs) {
            continue; // Drop — arrived too quickly (MinLSArrival)
          }
        }
        this.lsArrivalTimes.set(arrKey, now);

        // Install the LSA
        this.installLSA(iface.areaId, lsa, iface.name);
        lsdbChanged = true;
        if (this.isTopologyLsa(lsa.lsType)) topologyChanged = true;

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
        version: this.version,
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

    const neighbor = this.neighborFrom(iface, srcIP, ack);
    if (!neighbor) return;

    for (const header of ack.lsaHeaders) this.dropFromRetransmission(neighbor, header);
  }

  // ─── LSA Comparison (RFC 2328 §13.1) ──────────────────────────

  protected isNewerLSA(a: LSAHeader, b: LSAHeader): boolean {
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

  protected isSameInstance(a: LSAHeader, b: LSAHeader): boolean {
    return !this.isNewerLSA(a, b) && !this.isNewerLSA(b, a);
  }

  // ─── LSDB Management ──────────────────────────────────────────

  protected originateOwnLSA<T extends LSA>(areaId: string, lsa: T): T {
    const key = this.instanceKey(areaId, lsa);
    const current = this.lookupLSA(areaId, lsa.lsType, lsa.linkStateId, lsa.advertisingRouter) as T | undefined;
    if (this.withholds(lsa)) return current ?? lsa;
    this.confirmedOriginations?.add(key);
    if (current && current.lsAge < OSPF_MAX_AGE && lsaContents(current) === lsaContents(lsa)) {
      this.cancelDeferredOrigination(key);
      return current;
    }
    const last = this.lastOriginationAt.get(key);
    const wait = this.batchConvergence || last === undefined && this.lsaThrottle.initial === 0 ? 0 : this.originationThrottle.delayBefore(key, last, this.now());
    if (wait > 0) {
      this.deferOrigination(key, areaId, lsa, wait);
      return current ?? lsa;
    }
    return this.originateNow(areaId, key, lsa, current);
  }

  protected originateNow<T extends LSA>(areaId: string, key: string, lsa: T, current: LSA | undefined): T {
    this.cancelDeferredOrigination(key);
    this.installOwnInstance(areaId, key, { ...lsa, lsAge: 0, lsSequenceNumber: this.nextSequenceFor(key, current) });
    return this.lookupLSA(areaId, lsa.lsType, lsa.linkStateId, lsa.advertisingRouter) as T;
  }

  protected installOwnInstance(areaId: string, key: string, lsa: LSA): void {
    this.originationThrottle.originated(key, this.lastOriginationAt.get(key), this.now());
    this.lastOriginationAt.set(key, this.now());
    this.lsaOriginatedCount++;
    this.installLSA(areaId, lsa);
    this.floodLSA(areaId, lsa, null);
  }

  protected nextSequenceFor(key: string, current: LSAHeader | undefined): number {
    const last = Math.max(current?.lsSequenceNumber ?? 0, this.lastSequence.get(key) ?? 0);
    const next = last === 0 ? OSPF_INITIAL_SEQUENCE_NUMBER : last + 1;
    this.lastSequence.set(key, next);
    return next;
  }

  protected deferOrigination(key: string, areaId: string, lsa: LSA, wait: number): void {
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

  protected isSelfOriginated(lsa: LSAHeader): boolean {
    if (lsa.advertisingRouter === this.config.routerId) return true;
    return this.describesOwnNetwork(lsa);
  }

  protected describesOwnNetwork(_lsa: LSAHeader): boolean {
    return false;
  }

  protected instanceKey(areaId: string, header: Pick<LSAHeader, 'lsType' | 'linkStateId' | 'advertisingRouter'>): string {
    const key = makeLSDBKey(header.lsType, header.linkStateId, header.advertisingRouter);
    return header.lsType === this.lsaTypes.external ? key : `${normalizeAreaId(areaId)}|${key}`;
  }

  protected storeFor(lsType: LSAType, areaId: string): Map<LSDBKey, LSA> | undefined {
    return lsType === this.lsaTypes.external ? this.lsdb.external as Map<LSDBKey, LSA> : this.lsdb.areas.get(areaId);
  }

  protected stores(): Array<{ areaId: string; lsas: Map<LSDBKey, LSA> }> {
    return [
      ...[...this.lsdb.areas].map(([areaId, lsas]) => ({ areaId, lsas })),
      { areaId: this.backboneAreaId(), lsas: this.lsdb.external as Map<LSDBKey, LSA> },
    ];
  }

  protected databaseSummaryFor(iface: OSPFInterface): LSAHeader[] {
    if (iface.withholdsLsas === true) return [];
    const grace = this.exchangesGrace() ? this.graceful.describedOn(iface).map((lsa) => this.extractHeader(lsa)) : [];
    const headers = [...grace, ...this.getLSDBHeaders(iface.areaId)];
    return this.isStubbed(iface.areaId) || this.isVirtual(iface)
      ? headers.filter((header) => header.lsType !== this.lsaTypes.external)
      : headers;
  }

  protected isVirtual(iface: OSPFInterface): boolean {
    return [...this.virtualLinks.values()].some((link) => link.iface === iface);
  }

  protected takeBackSelfOriginated(areaId: string, stale: LSA): void {
    const key = this.instanceKey(areaId, stale);
    this.lastSequence.set(key, Math.max(this.lastSequence.get(key) ?? 0, stale.lsSequenceNumber));
    this.cancelDeferredOrigination(key);
    const current = this.lookupLSA(areaId, stale.lsType, stale.linkStateId, stale.advertisingRouter);
    if (current && current.lsAge < OSPF_MAX_AGE) {
      this.installOwnInstance(areaId, key, { ...current, lsAge: 0, lsSequenceNumber: this.nextSequenceFor(key, current) } as LSA);
      return;
    }
    this.floodLSA(areaId, { ...stale, lsAge: OSPF_MAX_AGE } as LSA, null);
  }

  protected cancelDeferredOrigination(key: string): void {
    const pending = this.deferredOriginations.get(key);
    if (!pending) return;
    this.timers.clear(pending.timer);
    this.deferredOriginations.delete(key);
  }

  installLSA(areaId: string, lsa: LSA, _onIface?: string): void {
    lsa.checksum = this.checksumOf(lsa);
    const watched = this.graceful.watchesTopology();
    const previous = watched ? this.lookupLSA(areaId, lsa.lsType, lsa.linkStateId, lsa.advertisingRouter) : undefined;
    if (lsa.lsType !== this.lsaTypes.external && !this.lsdb.areas.has(areaId)) this.lsdb.areas.set(areaId, new Map());
    this.storeFor(lsa.lsType, areaId)!.set(makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter), lsa);

    if (lsa.lsType === this.lsaTypes.nssaExternal && this.config.areas.get(areaId)?.type === 'nssa'
      && this.isABR() && lsa.advertisingRouter !== this.config.routerId) {
      this.translateNSSAtoExternal(lsa);
    }

    // Reactive flow: just emit. The SignalRefreshActor refreshes
    // `lsdbSummary` and the SpfActor decides whether to schedule SPF
    // (full vs partial, gated on `spfRunning`).
    this.getBus().publish({
      topic: 'ospf.lsa.installed',
      payload: { ...this.routerRef(), areaId, lsa: this.headerOf(lsa) },
    });
    if (watched && (!previous || lsaContents(previous) !== lsaContents(lsa))) {
      this.graceful.topologyChanged(areaId, lsa, previous !== undefined);
    }
  }

  lsaIsNewer(a: LSA, b: LSA): boolean {
    return this.isNewerLSA(a, b);
  }

  lookupLSA(areaId: string, lsType: LSAType, linkStateId: string, advertisingRouter: string): LSA | undefined {
    return this.storeFor(lsType, areaId)?.get(makeLSDBKey(lsType, linkStateId, advertisingRouter));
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
    return this.stores().reduce((count, { lsas }) => count + lsas.size, 0);
  }

  protected extractHeader(lsa: LSA): LSAHeader {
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

  protected hasFullNeighborOnInterface(iface: OSPFInterface): boolean {
    for (const [, neighbor] of iface.neighbors) {
      if (announcedAsFull(neighbor)) return true;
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
    const linked = [...this.virtualLinks.values()].some(({ iface, peerRouterId }) => iface.neighbors.get(peerRouterId)?.state === 'Full');
    if (linked) areas.add(this.backboneAreaId());
    if (this.config.abrRequiresBackbone && !linked && ![...areas].some((id) => isBackboneAreaId(id) && this.hasInterfaceInArea(id))) return false;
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
           this.config.defaultInformationOriginate ||
           this.redistributedPrefixes.size > 0;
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
    forwardingAddress: string = this.unspecifiedAddress,
    tag = 0,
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
        if (area.nssaRedistributes === false) {
          this.flushExternalLSA(areaId, this.lsaTypes.nssaExternal, { network, mask });
          continue;
        }
        // NSSA area: originate Type 7 (area-scoped)
        this.originateNSSAExternalLSA(areaId, network, mask, metric, metricType, forwardingAddress, tag);
      } else if (!generatedType5) {
        // Normal/backbone: originate Type 5 once (AS-wide)
        this.originateExternalLSA(network, mask, metric, metricType, forwardingAddress, tag);
        generatedType5 = true;
      }
    }
    // Fallback: no interfaces configured yet — originate Type 5
    if (!generatedType5 && usedAreaIds.size === 0) {
      this.originateExternalLSA(network, mask, metric, metricType, forwardingAddress, tag);
    }
    this.redistributedPrefixes.set(redistributedPrefixKey(network, mask), { network, mask });
  }

  replaceRedistributedRoutes(routes: readonly RedistributedRoute[]): void {
    this.redistributedRoutes = routes;
    const wanted = new Set<string>();
    for (const route of routes) {
      wanted.add(redistributedPrefixKey(route.network, route.mask));
      this.redistributeExternalRoute(route.network, route.mask, route.metric, route.metricType, undefined, route.tag);
    }
    for (const [key, prefix] of [...this.redistributedPrefixes]) {
      if (!wanted.has(key)) this.withdrawExternalRoute(prefix.network, prefix.mask);
    }
    for (const areaId of this.config.areas.keys()) {
      if (this.hasInterfaceInArea(areaId) && this.advertisesAnotherRole(areaId)) this.originateRouterLSA(areaId);
    }
  }

  protected advertisesAnotherRole(areaId: string): boolean {
    const own = this.lookupLSA(areaId, this.lsaTypes.router, this.routerLsaId(), this.config.routerId) as RouterLSA | undefined;
    return own !== undefined && (own.flags & ROUTER_LSA_ASBR_FLAG) !== (this.routerLsaFlags(areaId) & ROUTER_LSA_ASBR_FLAG);
  }

  withdrawExternalRoute(network: string, mask: string): void {
    this.redistributedPrefixes.delete(redistributedPrefixKey(network, mask));
    this.flushExternalLSA(this.backboneAreaId(), this.lsaTypes.external, { network, mask });
    for (const [areaId, area] of this.config.areas) {
      if (area.type === 'nssa') this.flushExternalLSA(areaId, this.lsaTypes.nssaExternal, { network, mask });
    }
  }

  // ─── LSA Flooding (RFC 2328 §13.3) ─────────────────────────────

  protected carriesScope(iface: OSPFInterface, areaId: string, lsa: LSAHeader): boolean {
    if (lsa.lsType === this.lsaTypes.external) return !this.isStubbed(iface.areaId) && !this.isVirtual(iface);
    return areasEqual(iface.areaId, areaId);
  }

  protected floodingInterfaces(): OSPFInterface[] {
    return [...this.interfaces.values(), ...[...this.virtualLinks.values()].map((link) => link.iface)];
  }

  protected floodLSA(areaId: string, lsa: LSA, excludeIface: string | null): void {
    for (const iface of this.floodingInterfaces()) {
      if (iface.name === excludeIface || iface.passive || iface.withholdsLsas === true || !this.carriesScope(iface, areaId, lsa)) continue;
      this.floodOnInterface(iface, lsa);
    }
  }

  private floodOnInterface(iface: OSPFInterface, lsa: LSA, takes: (neighbor: OSPFNeighbor) => boolean = () => true): boolean {
    const receivers = [...iface.neighbors.values()].filter((neighbor) => FLOODING_STATES.has(neighbor.state) && takes(neighbor));
    if (receivers.length === 0) return false;
    for (const neighbor of receivers) this.queueForRetransmission(iface, neighbor, lsa);

    const lsu = this.updateCarrying(iface, lsa);
    const destinations = iface.networkType === 'broadcast' ? [this.allSpfRouters] : receivers.map((n) => n.ipAddress);
    this.pacer.send(`flood ${iface.name}`, this.batchConvergence ? undefined : this.pacing.floodMs, () => {
      for (const destination of destinations) this.dispatchOutgoing(iface.name, lsu, destination);
    });
    return true;
  }

  private updateCarrying(iface: OSPFInterface, lsa: LSA): OSPFLSUpdatePacket {
    return {
      type: 'ospf', version: this.version, packetType: 4, routerId: this.config.routerId, areaId: iface.areaId, numLSAs: 1, lsas: [lsa],
    };
  }

  originateLocalLSAs(): void {
    for (const areaId of this.config.areas.keys()) this.originateRouterLSA(areaId);
    for (const iface of this.interfaces.values()) if (iface.state === 'DR') this.originateNetworkLSA(iface);
  }

  refloodSelfOriginatedLSAs(): void {
    if (this.graceful.isRestarting()) return;
    for (const { areaId, lsas } of this.stores()) {
      for (const lsa of [...lsas.values()]) {
        if (lsa.advertisingRouter !== this.config.routerId || lsa.lsAge >= OSPF_MAX_AGE) continue;
        this.floodLSA(areaId, lsa, null);
      }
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
    this.spfRunCount++;
    this.lastSpfAt = startedAt;
    const computeTree = (areaId: string) => {
      this.spfRunsByArea.set(areaId, (this.spfRunsByArea.get(areaId) ?? 0) + 1);
      this.spfTreeCache.set(areaId, this.shortestPathTree(areaId));
    };
    const areaIds = [...this.config.areas.keys()];
    for (const areaId of areaIds.filter((id) => !isBackboneAreaId(id))) computeTree(areaId);
    this.settleVirtualLinks();
    for (const areaId of areaIds.filter(isBackboneAreaId)) computeTree(areaId);
    return this.settleRoutes('full', startedAt);
  }

  protected runPartialSPF(): void {
    this.settleRoutes('partial', this.getScheduler().now());
  }

  private settleRoutes(kind: 'full' | 'partial', startedAt: number): OSPFRouteEntry[] {
    if (this.graceful.isRestarting()) return this.ospfRoutes;
    this.spfRunning = true;
    this.lastSPFType = kind;

    const routesByArea = new Map<string, OSPFRouteEntry[]>();
    const internal: OSPFRouteEntry[] = [];
    for (const areaId of this.config.areas.keys()) {
      const tree = this.spfTreeCache.get(areaId);
      if (!tree) continue;
      const areaRoutes = this.buildRoutesFromTree(areaId, tree);
      routesByArea.set(areaId, [...areaRoutes, ...this.attachedStubRoutes(areaId)]);
      internal.push(...areaRoutes);
    }
    const merged = this.mergeRoutesByDestination(internal);
    this.ospfRoutes = [...merged, ...this.processExternalRoutes(this.spfTreeCache, merged)];

    if (this.isABR()) this.originateSummariesAsABR(routesByArea);
    else this.withdrawSummariesExcept(new Set());

    this.spfRunning = false;

    const bus = this.getBus();
    bus.publish({
      topic: 'ospf.spf.run',
      payload: {
        ...this.routerRef(),
        kind,
        runtimeMs: Math.max(0, this.getScheduler().now() - startedAt),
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

  protected withdrawSummariesExcept(wanted: ReadonlySet<string>): void {
    const { interAreaPrefix, interAreaRouter } = this.lsaTypes;
    for (const [areaId, areaDB] of this.lsdb.areas) {
      for (const lsa of [...areaDB.values()]) {
        if (lsa.advertisingRouter !== this.config.routerId) continue;
        if (lsa.lsType !== interAreaPrefix && lsa.lsType !== interAreaRouter) continue;
        if (!wanted.has(this.summaryKey(areaId, lsa))) this.flushOwnLSA(areaId, lsa.lsType, lsa.linkStateId);
      }
    }
  }

  private summaryKey(areaId: string, lsa: LSAHeader): string {
    return `${areaId}|${makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter)}`;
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
    const wanted = new Set<string>();
    const summarize = (areaId: string, lsa: LSA) => { wanted.add(this.summaryKey(areaId, lsa)); };

    for (const sourceAreaId of myAreas) {
      const routes = intraAreaRoutesByArea.get(sourceAreaId) ?? [];

      // Determine which routes to propagate from this source area:
      //   – From a non-backbone area: propagate only intra-area routes (to backbone and other areas).
      //   – From the backbone: propagate intra-area routes AND inter-area routes that were learned
      //     from other areas (RFC 2328 §12.4.3: backbone routes propagated into non-backbone areas).
      const intraRoutes = routes.filter(r => {
        if (this.isDefault(r)) return false;
        if (!this.summaryPasses(sourceAreaId, 'out', r)) return false;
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
          if (!this.summaryPasses(targetAreaId, 'in', route)) continue;
          summarize(targetAreaId, this.originateSummaryLSA(targetAreaId, route.network, route.mask, route.cost));
        }
        for (const [, agg] of aggregates) {
          if (agg.advertise && this.summaryPasses(targetAreaId, 'in', agg)) {
            summarize(targetAreaId, this.originateSummaryLSA(targetAreaId, agg.network, agg.mask, agg.metric));
          }
        }

        // Type 4 ASBR summaries — do not flood into NSSA (RFC 3101 §3.4)
        if (!this.isStubbed(targetAreaId)) {
          const sourceDB = this.lsdb.areas.get(sourceAreaId);
          if (sourceDB) {
            for (const [, lsa] of sourceDB) {
              if (lsa.lsType !== this.lsaTypes.router) continue;
              const rLsa = lsa as RouterLSA;
              if ((rLsa.flags & ROUTER_LSA_ASBR_FLAG) === 0) continue;
              if (rLsa.advertisingRouter === this.config.routerId) continue;
              const asbrVertex = routes.find(rt => rt.advertisingRouter === rLsa.advertisingRouter);
              const metric = this.spfTreeCache.get(sourceAreaId)?.get(rLsa.advertisingRouter)?.distance ?? asbrVertex?.cost ?? 1;
              summarize(targetAreaId, this.originateASBRSummaryLSA(targetAreaId, rLsa.advertisingRouter, metric));
            }
          }
        }
      }
    }

    for (const asbr of this.borderRouters()) {
      if (asbr.intraArea || !isBackboneAreaId(asbr.areaId)) continue;
      for (const targetAreaId of myAreas) {
        if (isBackboneAreaId(targetAreaId) || this.isStubbed(targetAreaId)) continue;
        summarize(targetAreaId, this.originateASBRSummaryLSA(targetAreaId, asbr.routerId, asbr.cost));
      }
    }

    const { network, mask } = this.defaultDestination;
    for (const [areaId, area] of this.config.areas) {
      if (area.type === 'stub' || area.type === 'totally-stubby') {
        summarize(areaId, this.originateSummaryLSA(areaId, network, mask, area.defaultCost ?? DEFAULT_STUB_COST));
      }
      if (area.type !== 'nssa') continue;
      if (area.nssaNoSummary) {
        summarize(areaId, this.originateSummaryLSA(areaId, network, mask, area.defaultCost ?? NSSA_DEFAULT_COST));
      }
      if (area.nssaDefaultInfoOriginate) {
        this.originateNSSAExternalLSA(areaId, network, mask, area.nssaDefaultMetric ?? NSSA_DEFAULT_COST, area.nssaDefaultMetricType ?? 2);
      } else if (!this.redistributedPrefixes.has(redistributedPrefixKey(network, mask))) {
        this.flushExternalLSA(areaId, this.lsaTypes.nssaExternal, { network, mask });
      }
    }
    this.withdrawSummariesExcept(wanted);
  }

  private summaryFilter: OspfSummaryFilter | null = null;

  setSummaryFilter(filter: OspfSummaryFilter | null): void { this.summaryFilter = filter; }

  private summaryPasses(areaId: string, direction: 'in' | 'out', route: OspfDestination): boolean {
    return this.summaryFilter === null || this.summaryFilter(areaId, direction, route);
  }

  protected isDefault(destination: OspfDestination): boolean {
    return destination.network === this.defaultDestination.network && destination.mask === this.defaultDestination.mask;
  }

  // ─── Area Range helpers ─────────────────────────────────────────

  /**
   * Apply area ranges to a list of routes from a given area.
   * Returns individual routes (not covered by any range) and aggregate entries
   * (one per matching range, with metric = max covered route cost).
   */
  protected applyAreaRanges(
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

  protected shortestPathTree(areaId: string): Map<string, SPFVertex> {
    const tree = new Map<string, SPFVertex>();
    const areaDB = this.lsdb.areas.get(areaId);
    const rootLSA = this.lookupLSA(areaId, this.lsaTypes.router, this.routerLsaId(), this.config.routerId);
    if (!areaDB || !rootLSA) return tree;

    const root: SPFVertex = {
      id: this.config.routerId, type: 'router', distance: 0, parent: null, lsa: rootLSA as RouterLSA, nextHop: null, outInterface: null,
    };
    tree.set(root.id, root);
    const candidates: SPFVertex[] = [];
    this.addCandidatesFromVertex(root, areaId, areaDB, tree, candidates);

    while (candidates.length > 0) {
      candidates.sort((a, b) => a.distance - b.distance);
      const best = candidates.shift()!;
      tree.set(LinkStateEngine.spfVertexKey(best.type, best.id), best);
      this.addCandidatesFromVertex(best, areaId, areaDB, tree, candidates);
    }
    return tree;
  }

  /**
   * Merge routes with the same (network, mask) destination:
   * – Keep only routes with minimum cost.
   * – Merge equal-cost routes into one entry with nextHops/ifaces arrays (ECMP, max 16).
   * RFC 2328 §16 / Cisco: up to 16 equal-cost paths installed.
   */
  private static pathRank(route: OSPFRouteEntry): number {
    return PATH_TYPE_ORDER.indexOf(route.routeType);
  }

  protected examinesSummariesOf(areaId: string): boolean {
    if (isBackboneAreaId(areaId) || !this.isABR()) return true;
    return ![...this.config.areas.keys()].some((id) => isBackboneAreaId(id) && this.hasInterfaceInArea(id));
  }

  protected mergeRoutesByDestination(routes: OSPFRouteEntry[]): OSPFRouteEntry[] {
    const ECMP_MAX = 16;
    const byDest = new Map<string, OSPFRouteEntry>();

    for (const r of routes) {
      const key = `${r.network}/${r.mask}`;
      const existing = byDest.get(key);

      if (!existing) {
        // First route for this destination
        byDest.set(key, { ...r, nextHops: [r.nextHop], ifaces: [r.iface] });
      } else if (LinkStateEngine.pathRank(r) < LinkStateEngine.pathRank(existing)
        || (r.routeType === existing.routeType && r.cost < existing.cost)) {
        // Strictly better path — replace
        byDest.set(key, { ...r, nextHops: [r.nextHop], ifaces: [r.iface] });
      } else if (r.routeType === existing.routeType && r.cost === existing.cost && (existing.nextHops!.length) < ECMP_MAX) {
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

  protected processExternalRoutes(
    trees: Map<string, Map<string, SPFVertex>>,
    currentRoutes: OSPFRouteEntry[],
  ): OSPFRouteEntry[] {
    const internal = new Set(currentRoutes.map((route) => redistributedPrefixKey(route.network, route.mask)));
    const routes: OSPFRouteEntry[] = [];
    for (const lsa of this.lsdb.external.values()) {
      const route = this.externalRoute(lsa, this.backboneAreaId(), currentRoutes, this.pathToAsbr(lsa.advertisingRouter, trees));
      if (route) routes.push(route);
    }
    for (const [areaId, areaDB] of this.lsdb.areas) {
      const tree = trees.get(areaId);
      if (!tree || this.config.areas.get(areaId)?.type !== 'nssa') continue;
      for (const lsa of areaDB.values()) {
        if (lsa.lsType !== this.lsaTypes.nssaExternal) continue;
        const asbr = tree.get(lsa.advertisingRouter);
        const route = this.externalRoute(lsa, areaId, currentRoutes, asbr ? this.pathToVertex(asbr) : null);
        if (route) routes.push(route);
      }
    }
    return routes.filter((route) => !internal.has(redistributedPrefixKey(route.network, route.mask)));
  }

  private externalRoute(
    lsa: LSA, areaId: string, currentRoutes: readonly OSPFRouteEntry[], towardsAsbr: OspfPath | null,
  ): OSPFRouteEntry | null {
    const external = lsa as ExternalLSA;
    if (external.advertisingRouter === this.config.routerId || external.lsAge >= OSPF_MAX_AGE) return null;
    if (external.metric >= OSPF_INFINITY_METRIC || !towardsAsbr) return null;
    const path = external.forwardingAddress === this.unspecifiedAddress
      ? towardsAsbr
      : this.pathToAddress(external.forwardingAddress, currentRoutes);
    if (!path?.iface) return null;
    const comparable = external.metricType === 1;
    return {
      ...this.destinationOf(lsa),
      routeType: `${lsa.lsType === this.lsaTypes.nssaExternal ? 'nssa-' : ''}external-type${comparable ? 1 : 2}`,
      areaId,
      nextHop: path.nextHop,
      iface: path.iface,
      cost: comparable ? path.cost + external.metric : external.metric,
      ...(comparable ? {} : { type2Cost: path.cost }),
      advertisingRouter: external.advertisingRouter,
    };
  }

  protected pathToVertex(vertex: SPFVertex): OspfPath | null {
    const nextHop = vertex.nextHop || vertex.id;
    const iface = vertex.outInterface || this.interfaceTowards(nextHop);
    return iface ? { nextHop, iface, cost: vertex.distance } : null;
  }

  routersInArea(areaId: string): ReadonlyArray<{
    readonly routerId: string; readonly flags: number; readonly distance: number; readonly nextHopRouter: string; readonly iface: string | null;
  }> {
    const tree = this.spfTreeCache.get(areaId);
    if (!tree) return [];
    return [...tree.values()].filter((vertex) => vertex.type === 'router').map((vertex) => {
      let first = vertex;
      for (let hop: SPFVertex | null = vertex; hop?.parent; hop = hop.parent) if (hop.type === 'router') first = hop;
      return {
        routerId: vertex.id, flags: (vertex.lsa as RouterLSA).flags, distance: vertex.distance, nextHopRouter: first.id,
        iface: vertex.parent === null ? null : vertex.outInterface,
      };
    });
  }

  borderRouters(): readonly OspfBorderRouter[] {
    const known: OspfBorderRouter[] = [];
    for (const [areaId, tree] of this.spfTreeCache) {
      for (const vertex of tree.values()) {
        if (vertex.type !== 'router' || vertex.id === this.config.routerId) continue;
        const { flags } = vertex.lsa as RouterLSA;
        const path = this.pathToVertex(vertex);
        if (path === null || (flags & (ROUTER_LSA_ABR_FLAG | ROUTER_LSA_ASBR_FLAG)) === 0) continue;
        known.push({
          routerId: vertex.id, areaId, cost: path.cost, nextHop: path.nextHop, iface: path.iface, intraArea: true,
          abr: (flags & ROUTER_LSA_ABR_FLAG) !== 0, asbr: (flags & ROUTER_LSA_ASBR_FLAG) !== 0,
        });
      }
    }
    for (const [areaId, database] of this.lsdb.areas) {
      for (const lsa of database.values()) {
        if (lsa.lsType !== this.lsaTypes.interAreaRouter || lsa.advertisingRouter === this.config.routerId) continue;
        const routerId = this.asbrDescribedBy(lsa);
        const path = known.some((router) => router.routerId === routerId) ? null : this.pathToAsbr(routerId, this.spfTreeCache);
        if (path) known.push({ routerId, areaId, cost: path.cost, nextHop: path.nextHop, iface: path.iface, intraArea: false, abr: false, asbr: true });
      }
    }
    return known;
  }

  protected pathToAsbr(asbrId: string, trees: Map<string, Map<string, SPFVertex>>): OspfPath | null {
    let best: OspfPath | null = null;
    const consider = (path: OspfPath | null) => {
      if (path && (!best || path.cost < best.cost)) best = path;
    };
    for (const tree of trees.values()) {
      const vertex = tree.get(asbrId);
      if (vertex) consider(this.pathToVertex(vertex));
    }
    if (best) return best;
    for (const [areaId, areaDB] of this.lsdb.areas) {
      for (const lsa of areaDB.values()) {
        if (lsa.lsType !== this.lsaTypes.interAreaRouter || lsa.lsAge >= OSPF_MAX_AGE) continue;
        if (lsa.advertisingRouter === this.config.routerId || this.asbrDescribedBy(lsa) !== asbrId) continue;
        const border = trees.get(areaId)?.get(lsa.advertisingRouter);
        const path = border ? this.pathToVertex(border) : null;
        if (path) consider({ ...path, cost: path.cost + (lsa as { metric: number }).metric });
      }
    }
    return best;
  }

  protected routerLsaFlags(areaId: string): number {
    const endsVirtualLink = [...this.virtualLinks.values()].some((link) =>
      areasEqual(link.transitAreaId, areaId) && this.hasFullNeighborOnInterface(link.iface));
    return (this.isABR() ? ROUTER_LSA_ABR_FLAG : 0) | (this.isASBR() ? ROUTER_LSA_ASBR_FLAG : 0)
      | (endsVirtualLink ? ROUTER_LSA_VIRTUAL_FLAG : 0);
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
  protected static spfVertexKey(type: 'router' | 'network', id: string): string {
    return type === 'network' ? `net:${id}` : id;
  }

  protected addOrUpdateCandidate(candidates: SPFVertex[], newVertex: SPFVertex): void {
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
    if (this.flushedInstances.size > 0 && !this.isSynchronizing()) this.flushedInstances.clear();
    const flushed: { areaId: string; lsa: LSA }[] = [];
    const refreshDue: { areaId: string; lsa: LSA }[] = [];
    const groupCloses = this.closesLsaGroup();

    for (const { areaId, lsas } of this.stores()) {
      for (const [key, lsa] of [...lsas]) {
        lsa.lsAge += 1;
        if (lsa.lsAge >= OSPF_MAX_AGE) {
          lsas.delete(key);
          this.lsArrivalTimes.delete(this.instanceKey(areaId, lsa));
          flushed.push({ areaId, lsa });
          this.graceful.topologyChanged(areaId, lsa, true);
        } else if (lsa.advertisingRouter === this.config.routerId && this.refreshesAt(lsa.lsAge, groupCloses)) {
          refreshDue.push({ areaId, lsa });
        }
      }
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
  }

  /**
   * Refresh a self-originated LSA: bump the sequence number, reset age to 0,
   * recompute the checksum, and reflood (bypassing MinLSInterval since this
   * is a mandatory periodic refresh, not a topology-driven re-origination).
   *
   * Public-but-internal: called by `LsaRefreshActor` in response to
   * `ospf.lsa.refresh-due` events. User code should not invoke it.
   */
  private isSynchronizing(): boolean {
    return this.floodingInterfaces().some((iface) => [...iface.neighbors.values()].some(({ state }) => state === 'Exchange' || state === 'Loading'));
  }

  refreshOwnLSA(areaId: string, stale: LSA): void {
    if (this.withholds(stale)) return;
    const key = this.instanceKey(areaId, stale);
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
    this.graceful.reset();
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

    for (const link of this.virtualLinks.values()) {
      link.iface.helloTimer = null;
      link.iface.neighbors.clear();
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
    this.refreshAllSignals();
  }

  /**
   * Dispatch an incoming OSPF packet to the correct handler.
   */
  processPacket(ifaceName: string, srcIP: string, packet: OSPFPacket): void {
    this.packetDepth++;
    try {
      this.handlePacket(ifaceName, srcIP, packet);
    } finally {
      this.packetDepth--;
    }
    if (this.packetDepth === 0) this.graceful.review();
  }

  private packetDepth = 0;

  private handlePacket(ifaceName: string, srcIP: string, packet: OSPFPacket): void {
    // Validate router ID isn't our own (ignore our own packets)
    if (packet.routerId === this.config.routerId) return;

    // RFC 2328 §8.2 — authentication check before any FSM processing.
    const rxIface = this.interfaces.get(ifaceName);
    if (rxIface?.state === 'Down') return;
    const authenticated = rxIface && (this.resolveVLIface(ifaceName, packet.routerId, packet.areaId) ?? rxIface);
    if (rxIface && authenticated) {
      if (this.authenticationRejection(authenticated, packet) !== null) {
        Logger.warn(this.deviceId ?? 'ospf', 'ospf:auth-fail',
          `OSPF packet type ${packet.packetType} from ${srcIP} dropped on ${ifaceName}: authentication mismatch`);
        return;
      }
      if (!this.ifaceForReceivedPacket(
        ifaceName, packet.areaId, packet.routerId, srcIP, packet.packetType)) return;
    }

    switch (packet.packetType) {
      case 1:
        this.processHello(ifaceName, srcIP, packet);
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
    const sender = authenticated?.authType === 2 ? authenticated.neighbors.get(packet.routerId) : undefined;
    if (sender) {
      sender.authSequence = packet.authSequence;
      sender.authKeyId = packet.authKeyId;
    }
  }
}
