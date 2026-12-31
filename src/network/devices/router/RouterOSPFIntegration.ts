/**
 * RouterOSPFIntegration - OSPF/OSPFv3 Integration Engine
 *
 * Extracted from Router to follow Single Responsibility Principle.
 * Manages OSPF convergence, adjacency formation, route computation,
 * and topology-wide LSA exchange for both OSPFv2 (RFC 2328) and
 * OSPFv3 (RFC 5340).
 *
 * Uses a static registry pattern for cross-router topology traversal
 * without importing Router directly (avoids circular dependencies).
 */

import type { GracefulHelperPolicy } from '../../ospf/GracefulRestart';
import { isTunnelInterface } from './tunnel/TunnelInterfaces';
import { aggregateExternalRoutes, coversIpv4Route, lowestMetric, type ExternalSummary, type ExternalSummaryRules } from '@/network/ospf/ExternalSummary';
import type { RoutePolicyResult, RoutePolicyRouteInput } from './policy/RoutePolicy';
import type { Port } from '../../hardware/Port';
import {
  EthernetFrame, IPv4Packet, MACAddress, IPAddress, SubnetMask,
  IPv6Address,
  ETHERTYPE_IPV4, IP_PROTO_OSPF,
  createIPv4Packet, type IPv6Packet,
} from '../../core/types';
import { ospfWireLength } from '../../ospf/OspfWire';
import { openOspfv3, type Ospfv3Authentication } from '../../ospf/Ospfv3Authentication';
import { installOspfv3Routes, ospfv3AddressesOf, sendOspfv3 } from '../../ospf/Ospfv3Link';
import { resolveAcrossTransparentDevices } from '../../equipment/TopologyWalk';
import { ipv4MulticastToMac } from '../../core/ip';
import { Logger } from '../../core/Logger';
import { OSPF_CONSTANTS } from '../../core/constants';
import { OSPFEngine } from '../../ospf/OSPFEngine';
import type { LinkStateEngine, MaximumMetric, RedistributedRoute } from '../../ospf/LinkStateEngine';
import { OSPFv3Engine } from '../../ospf/OSPFv3Engine';
import type { OSPFPacket, OSPFPacketHeader, OSPFInterface, OSPFInterfaceOptions, OSPFNetworkType, OSPFRouteEntry, OspfUnicastNeighbor } from '../../ospf/types';
import { OSPF_ROUTER_ID_ABSENT, OSPF_VIRTUAL_LINK_TTL, areasEqual, isBackboneAreaId } from '../../ospf/types';
import { carriedInstallTime } from '../../routing/RouteInstallTime';
import type { ACLEngine } from './ACLEngine';
import type { IPv6DataPlane, IPv6RouteEntry } from './IPv6DataPlane';
import type { RouteEntry } from '../Router';
import type { BfdAgent } from '../../bfd/BfdAgent';
import { carrierBearer } from '../inspection/InterfaceStatusView';
import { electRouterId, type RouterIdCandidate } from '../../routing/RouterIdElection';

// ─── OSPF Extra Config Type ─────────────────────────────────────

/** Advanced OSPF configuration not stored in OSPFEngine itself */
export interface OspfInterfaceSettings {
  cost?: number; priority?: number;
  helloInterval?: number; deadInterval?: number;
  authType?: number; authKey?: string; md5Keys?: ReadonlyMap<number, string>;
  demandCircuit?: boolean; networkType?: string;
  mtuIgnore?: boolean; retransmitInterval?: number; transmitDelay?: number;
  silent?: boolean;
  bfd?: boolean; bfdTemplate?: string;
  floodReduction?: boolean; databaseFilterAllOut?: boolean; helloMultiplier?: number;
  area?: string; processId?: number;
}

const AUTHENTICATION_TYPES: Readonly<Record<'simple' | 'message-digest' | 'null', number>> = { null: 0, simple: 1, 'message-digest': 2 };
const DEFAULT_KEY_ID = 0;
const BACKBONE_AREA = '0';
const DEFAULT_POLL_INTERVAL_SEC = 120;

export interface DefaultInformationOriginate {
  always: boolean;
  metric?: number;
  metricType: 1 | 2;
  routeMap?: string;
}

export const DEFAULT_INFORMATION_METRIC = 10;

export interface Ospfv3InterfaceSettings {
  cost?: number;
  priority?: number;
  networkType?: string;
  helloInterval?: number;
  deadInterval?: number;
  authentication?: Ospfv3Authentication;
  mtuIgnore?: boolean;
  area?: string;
  processId?: number;
}

export interface Ospfv3Redistribution {
  metric?: number;
  metricType?: number;
  tag?: number;
}

export interface Ospfv2Redistribution extends Ospfv3Redistribution {
  subnets: boolean;
  routePolicy?: string;
}

export interface Ospfv3Settings {
  readonly interfaces: Map<string, Ospfv3InterfaceSettings>;
  readonly virtualLinks: Map<string, string>;
  redistributeStatic?: Ospfv3Redistribution;
  redistributeConnected?: Ospfv3Redistribution;
  defaultInformation?: DefaultInformationOriginate;
  distributeList?: { name: string; direction: 'in' | 'out' };
  bfdAllInterfaces?: boolean;
  restart?: OspfRestartConfiguration;
}

export interface OspfRestartConfiguration {
  readonly periodSec?: number;
  readonly helper?: Partial<GracefulHelperPolicy>;
}

export interface OspfRestartDefaults {
  readonly opaqueCapability: boolean;
  readonly helper: GracefulHelperPolicy;
}

export const RESTART_HELPER_BY_DEFAULT: OspfRestartDefaults = Object.freeze({
  opaqueCapability: true, helper: { enabled: true, strictLsaChecking: false },
});

export interface OSPFExtraConfig {
  distance?: { all?: number; intraArea?: number; interArea?: number; external?: number };
  shutdown?: boolean;
  spfThrottle?: { initial: number; hold: number; max: number };
  maxLsa?: number;
  restart?: OspfRestartConfiguration;
  ciscoNsf?: { enabled: boolean; enforceGlobal: boolean; helperDisabled: boolean };
  bfdAllInterfaces?: boolean;
  redistributeStatic?: Ospfv2Redistribution;
  redistributeConnected?: Ospfv2Redistribution;
  redistributeRip?: Ospfv2Redistribution;
  redistributeOther?: Array<{
    protocol: 'bgp' | 'eigrp' | 'ospf' | 'isis' | 'unr'; id?: string;
  } & Ospfv2Redistribution>;
  virtualLinks: Map<string, string>;
  areaDefaultCost: Map<string, number>;
  areaAuthentication: Map<string, 'simple' | 'message-digest' | 'null'>;
  areaPrefixFilters?: Map<string, { in?: string; out?: string }>;
  areaKeys: Map<string, Pick<OspfInterfaceSettings, 'authKey' | 'md5Keys'>>;
  timersLsaArrivalMs?: number;
  timersLsaIntervalMs?: number;
  timersThrottleLsa?: { startMs: number; holdMs: number; maxMs: number };
  timersPacingFloodMs?: number;
  timersPacingRetransmissionMs?: number;
  shamLinks?: Map<string, { areaId: string; source: string; destination: string }>;
  distributeList?: { aclId?: string; prefixListName?: string; direction: 'in' | 'out' };
  defaultInformation?: DefaultInformationOriginate;
  defaultMetric?: number;
  pendingIfConfig: Map<string, OspfInterfaceSettings>;
  v3: Ospfv3Settings;
  maxMetric?: MaximumMetric;
  nbmaNeighbors?: Array<{ ip: string; priority?: number; pollInterval?: number }>;
  summaryAddresses?: ExternalSummary[];
  capabilities?: { transit?: boolean; opaque?: boolean };
}

// ─── Router Context Interface ───────────────────────────────────

/** Interface to access router state needed by OSPF integration */
export interface OSPFRouterContext {
  readonly id: string;
  readonly name: string;
  getPorts(): Map<string, Port>;
  getRoutingTable(): RouteEntry[];
  setRoutingTable(table: RouteEntry[]): void;
  pushRoute(route: RouteEntry): void;
  sendFrame(iface: string, frame: EthernetFrame): void;
  getArpEntry(ip: string): { mac: MACAddress; iface: string } | undefined;
  getACLEngine(): ACLEngine;
  getIPv6Engine(): IPv6DataPlane;
  getIPv6AccessLists(): import('../Router').IPv6ACL[] | undefined;
  getBfdAgent?(): BfdAgent | undefined;
  getIpPrefixListStore?(): import('./policy/IpPrefixList').IpPrefixListStore;
  getBus?(): import('@/events/EventBus').IEventBus;
  /**
   * Le plafond de chemins à coût égal du protocole (`maximum-paths` /
   * `maximum load-balancing`). Optionnel parce que ce contexte est aussi
   * rempli par des objets de test qui n'ont pas de `Router` derrière ;
   * absent, rien n'est plafonné, ce qui est le comportement d'avant.
   */
  maximumPathsFor?(proto: string): number;
  checksOspfMtu?(): boolean;
  ospfRestartDefaults?(): OspfRestartDefaults;
  ospfLoopbacksAreFree?(): boolean;
  getMonotonicClockMs?(): number;
  defaultOspfPreference?(external: boolean): number;
  summaryMetricOf?: ExternalSummaryRules['metricOf'];
  evaluateRoutePolicy?(name: string, route: RoutePolicyRouteInput): RoutePolicyResult | null;
  tunnelEndpoints?(): readonly string[];
  originateIpv4?(packet: IPv4Packet, destination: IPAddress): boolean;
}

type OspfVersion = 2 | 3;

const SPF_ROUNDS_MAX = 8;
const OSPFV3_DEFAULT_ROUTE_METRIC = 1;
const REDISTRIBUTED_METRIC = 20;
const NETWORK_TYPE_KEYWORDS: Readonly<Record<string, OSPFNetworkType>> = { 'non-broadcast': 'nbma' };

function engineNetworkType(keyword: string | undefined): OSPFNetworkType | undefined {
  return keyword === undefined ? undefined : NETWORK_TYPE_KEYWORDS[keyword] ?? keyword as OSPFNetworkType;
}

// ─── OSPF Integration Engine ────────────────────────────────────

const DEAD_INTERVAL_PER_HELLO = 4;

function tuningOf(settings: OspfInterfaceSettings): Pick<OSPFInterfaceOptions, 'helloMultiplier' | 'withholdsLsas'> {
  return {
    ...(settings.helloMultiplier === undefined ? {} : { helloMultiplier: settings.helloMultiplier }),
    ...(settings.databaseFilterAllOut === undefined ? {} : { withholdsLsas: settings.databaseFilterAllOut }),
  };
}

function effectiveDeadInterval(settings: { helloInterval?: number; deadInterval?: number } | undefined): number | undefined {
  if (settings?.deadInterval !== undefined) return settings.deadInterval;
  return settings?.helloInterval === undefined ? undefined : settings.helloInterval * DEAD_INTERVAL_PER_HELLO;
}

export class RouterOSPFIntegration {
  /** Static registry for cross-router topology traversal */
  private static registry = new Map<string, RouterOSPFIntegration>();

  static getByEquipmentId(id: string): RouterOSPFIntegration | undefined {
    return this.registry.get(id);
  }

  private static registered(): RouterOSPFIntegration[] {
    return [...this.registry.values()];
  }

  // ── OSPF Engine instances ──
  private ospfEngine: OSPFEngine | null = null;
  private readonly carrierDown = new Set<string>();
  private ospfv3Engine: OSPFv3Engine | null = null;

  // ── Extra config (advanced features not in OSPFEngine) ──
  private extraConfig: OSPFExtraConfig = {
    virtualLinks: new Map(),
    areaDefaultCost: new Map(),
    areaAuthentication: new Map(),
    areaKeys: new Map(),
    pendingIfConfig: new Map(),
    v3: { interfaces: new Map(), virtualLinks: new Map() },
  };

  constructor(private readonly ctx: OSPFRouterContext) {
    RouterOSPFIntegration.registry.set(ctx.id, this);
  }

  /** Unregister from static registry (called when router is destroyed) */
  dispose(): void {
    RouterOSPFIntegration.registry.delete(this.ctx.id);
  }

  /** Expose context for peer access during topology traversal */
  getContext(): OSPFRouterContext { return this.ctx; }

  // ════════════════════════════════════════════════════════════════
  // Public Methods — Enable/Disable/Getters
  // ════════════════════════════════════════════════════════════════

  private manualRouterId: string | null = null;

  configureRouterId(routerId: string): void {
    this.manualRouterId = routerId;
    if (this.ospfEngine?.getNeighborCount() === 0) this.ospfEngine.setRouterId(routerId);
  }

  configuredRouterId(): string | null { return this.manualRouterId ?? this.ospfEngine?.getRouterId() ?? null; }

  routerIdAutomatique(): string | null {
    const candidates: RouterIdCandidate[] = [];
    for (const [nom, port] of this.ctx.getPorts()) {
      const ip = port.getIPAddress();
      if (!ip) continue;
      if (!/^Loopback/i.test(nom) && !(port.getIsUp() && !port.isAdminDown())) continue;
      candidates.push({ iface: nom, ip: ip.toString() });
    }
    return electRouterId(candidates);
  }

  /**
   * Un processus OSPF ne tourne JAMAIS sous l'identifiant 0.0.0.0.
   *
   * L'identifiant etait elu une seule fois, a l'entree dans
   * `router ospf`, et jamais rejoue. Dans l'ordre que tout le monde
   * tape — le processus d'abord, les adresses ensuite — aucune
   * interface n'etait encore utilisable a cet instant : le moteur
   * demarrait donc SANS identifiant, formait ses adjacences et
   * annoncait ses LSA sous 0.0.0.0, que `show ip protocols` affichait
   * tel quel. C'est ce que le message `%OSPF-4-NORTRID` existe
   * precisement pour empecher, et 0.0.0.0 n'est pas un identifiant
   * (RFC 2328 §1.2) mais le mot pour dire qu'il n'y en a pas.
   *
   * L'election est donc rejouee tant qu'il n'y en a pas, avant que la
   * convergence n'active la moindre interface — donc avant qu'un seul
   * Hello ne parte sous un identifiant nul. Un `router-id` pose a la
   * main n'est jamais touche.
   */
  private allouerRouterIdSiManquant(): void {
    if (!this.ospfEngine || this.manualRouterId !== null) return;
    if (this.ospfEngine.getRouterId() !== OSPF_ROUTER_ID_ABSENT) return;
    const auto = this.routerIdAutomatique();
    if (auto) this.ospfEngine.setRouterId(auto);
  }

  /** Enable OSPF and create the engine with the given process ID */
  enableOSPF(processId: number = 1): void {
    if (this.ospfEngine) return;
    this.ospfEngine = new OSPFEngine(processId);
    this.enabledAtMs = this.ctx.getMonotonicClockMs?.() ?? 0;
    this.ospfEngine.setDeviceId(this.ctx.id);
    this.ospfEngine.setLoopbacksAreFree(this.ctx.ospfLoopbacksAreFree?.() ?? false);
    const bus = this.ctx.getBus?.();
    if (bus) this.ospfEngine.setEventBus(bus);

    const auto = this.routerIdAutomatique();
    if (auto) this.ospfEngine.setRouterId(auto);
    else {
      bus?.publish({
        topic: 'ospf.router-id.unavailable',
        payload: { processId, deviceId: this.ctx.id },
      });
    }

    this.wireSendCallback(2, false);
    this.ospfEngine.startLSAgeTimer();

    // Reactive RIB sync: every `ospf.routes-recomputed` the engine ever
    // publishes — including ones the engine schedules and fires entirely on
    // its own (SPF throttle timer after a link/neighbor goes down, LSA
    // aging, dead-interval expiry) — gets pushed into the RIB. Without this,
    // only `autoConverge()`'s own direct `installRoutes()` call (driven by
    // CLI commands / link-up) ever reached the RIB, so autonomous
    // reconvergence recomputed routes the engine never actually installed.
    this.ospfEngine.routingTableSync?.onRoutes((routes) => this.installRoutes(routes));

    Logger.info(this.ctx.id, 'ospf:enabled',
      `${this.ctx.name}: OSPFv2 process ${processId} enabled, Router ID ${this.ospfEngine.getRouterId()}`);
  }

  /** Disable OSPF and remove all OSPF routes */
  disableOSPF(): void {
    if (this.ospfEngine) {
      this.ospfEngine.shutdown();
      this.ospfEngine = null;
      this.manualRouterId = null;
      this.ctx.setRoutingTable(this.ctx.getRoutingTable().filter(r => r.type !== 'ospf'));
      Logger.info(this.ctx.id, 'ospf:disabled', `${this.ctx.name}: OSPF disabled`);
    }
  }

  /** Enable OSPFv3 for IPv6 routing */
  enableOSPFv3(processId: number = 1): void {
    if (this.ospfv3Engine) return;
    this.ospfv3Engine = new OSPFv3Engine(processId);
    const v3Bus = this.ctx.getBus?.();
    if (v3Bus) this.ospfv3Engine.setEventBus(v3Bus);

    this.ospfv3Engine.setDeviceId(this.ctx.id);
    this.ospfv3Engine.routingTableSync?.onRoutes((routes) => this.installRoutesV3(routes));
    this.wireSendCallback(3, false);
    this.ospfv3Engine.startLSAgeTimer();
    this.electRouterIdV3();
    if (this.ospfv3Engine.getRouterId() === OSPF_ROUTER_ID_ABSENT) {
      v3Bus?.publish({ topic: 'ospf.router-id.unavailable', payload: { processId, deviceId: this.ctx.id, version: 3 } });
    }
    Logger.info(this.ctx.id, 'ospfv3:enabled', `${this.ctx.name}: OSPFv3 process ${processId} enabled`);
  }

  disableOSPFv3(): void {
    if (!this.ospfv3Engine) return;
    this.ospfv3Engine.shutdown();
    this.ospfv3Engine = null;
    this.extraConfig.v3 = { interfaces: new Map(), virtualLinks: new Map() };
    this.routerIdManuelV3 = false;
    this.installRoutesV3([]);
    this.autoConverge();
  }

  getOSPFEngine(): OSPFEngine | null { return this.ospfEngine; }
  getOSPFv3Engine(): OSPFv3Engine | null { return this.ospfv3Engine; }
  isOSPFEnabled(): boolean { return this.ospfEngine !== null; }

  staticRoutesChanged(): void {
    const { redistributeStatic, defaultInformation, v3 } = this.extraConfig;
    if (redistributeStatic || defaultInformation || v3.redistributeStatic || v3.defaultInformation) this.autoConverge();
  }
  isOSPFv3Enabled(): boolean { return this.ospfv3Engine !== null; }
  getExtraConfig(): OSPFExtraConfig { return this.extraConfig; }

  // ════════════════════════════════════════════════════════════════
  // OSPF Packet Sending & Delivery
  // ════════════════════════════════════════════════════════════════

  /**
   * Send an OSPF packet out an interface (encapsulated in IP).
   * OSPF uses IP protocol 89 directly (not UDP).
   */
  private sendPacket(outIface: string, ospfPkt: OSPFPacket, destIP: string, virtualSource?: string): void {
    const port = this.ctx.getPorts().get(outIface);
    if (!port) return;
    const myIP = port.getIPAddress();
    if (!myIP) return;

    const ipPkt = createIPv4Packet(
      myIP,
      new IPAddress(destIP),
      IP_PROTO_OSPF,
      1,  // TTL=1 (link-local)
      ospfPkt,
      ospfWireLength(ospfPkt),
    );

    if (virtualSource !== undefined) {
      const throughTransit = createIPv4Packet(
        new IPAddress(virtualSource), new IPAddress(destIP), IP_PROTO_OSPF, OSPF_VIRTUAL_LINK_TTL, ospfPkt, ospfWireLength(ospfPkt));
      this.ctx.originateIpv4?.(throughTransit, new IPAddress(destIP));
      return;
    }

    // Determine destination MAC (RFC 1112 §6.4 for multicast groups)
    let dstMAC: MACAddress;
    if (destIP === '224.0.0.5' || destIP === '224.0.0.6') {
      dstMAC = new MACAddress(ipv4MulticastToMac(destIP));
    } else {
      const cached = this.ctx.getArpEntry(destIP);
      dstMAC = cached ? cached.mac : MACAddress.broadcast();
    }

    this.ctx.sendFrame(outIface, {
      srcMAC: port.getMAC(),
      dstMAC,
      etherType: ETHERTYPE_IPV4,
      payload: ipPkt,
    });
  }

  /** OSPF packets from the wire (proto 89) — the only path into the engine. */
  receivePacket(ifaceName: string, srcIP: string, packet: OSPFPacket): void {
    this.ospfEngine?.processPacket(ifaceName, srcIP, packet);
  }

  private espSequence = 0;

  private sendPacketV3(iface: string, packet: OSPFPacketHeader, destination: string, virtualSource?: string): void {
    sendOspfv3({
      port: (name) => this.ctx.getPorts().get(name),
      dataPlane: () => this.ctx.getIPv6Engine(),
      sendFrame: (name, frame) => { this.ctx.sendFrame(name, frame); },
    }, {
      iface, packet, destination, virtualSource, sequenceNumber: ++this.espSequence,
      association: this.extraConfig.v3.interfaces.get(iface)?.authentication,
    });
  }

  receivePacketV3(ifaceName: string, received: IPv6Packet): void {
    if (!this.ospfv3Engine) return;
    const packet = openOspfv3(this.extraConfig.v3.interfaces.get(ifaceName)?.authentication, received);
    if (packet) this.ospfv3Engine.processPacket(ifaceName, received.sourceIP.toString(), packet);
  }

  /**
   * Wire every engine's sendCallback to sendPacket (real frames out the
   * port). Cable delivery is synchronous, so the FSM-driven exchange
   * completes within the convergence call.
   */
  private engineOf(version: OspfVersion): LinkStateEngine | null {
    return version === 2 ? this.ospfEngine : this.ospfv3Engine;
  }

  private wireSendCallback(version: OspfVersion, delayed: boolean): void {
    const engine = this.engineOf(version);
    engine?.setSendCallback((ifaceName, packet, destination, virtualSource) => {
      const emit = () => (version === 2
        ? this.sendPacket(ifaceName, packet, destination, virtualSource)
        : this.sendPacketV3(ifaceName, packet, destination, virtualSource));
      const delay = delayed ? engine.getInterface(ifaceName)?.propagationDelayMs ?? 0 : 0;
      if (delay > 0) engine.defer(emit, delay);
      else emit();
    });
  }

  private static isLiveTunnel(port: Port): boolean {
    return isTunnelInterface(port.getName()) && port.isOperationallyUp();
  }

  /** True when the engine interface maps to a cabled physical port. */
  private static isCabled(peer: RouterOSPFIntegration, ifaceName: string): boolean {
    const ports = peer.ctx.getPorts();
    const port = ports.get(ifaceName);
    if (port === undefined) return false;
    return carrierBearer(ifaceName, port, ports).getCable() !== null || RouterOSPFIntegration.isLiveTunnel(port);
  }

  private pumpHellos(peers: readonly RouterOSPFIntegration[], version: OspfVersion): void {
    for (const peer of peers) {
      const engine = peer.engineOf(version);
      for (const [name, iface] of engine?.getInterfaces() ?? []) {
        if (iface.passive || !RouterOSPFIntegration.isCabled(peer, name)) continue;
        engine!.sendHelloOnInterface(name);
      }
    }
  }

  private static adjacencies(engine: LinkStateEngine): OSPFInterface[] {
    return [...engine.getInterfaces().values(), ...[...engine.getVirtualLinks().values()].map((link) => link.iface)]
      .filter((iface) => !iface.passive);
  }

  private drainLoadingNeighbors(engines: readonly LinkStateEngine[]): boolean {
    let drained = false;
    for (let round = 0; round < 3; round++) {
      let pending = false;
      for (const engine of engines) {
        for (const iface of RouterOSPFIntegration.adjacencies(engine)) {
          for (const [remoteRid, neighbor] of iface.neighbors) {
            if (neighbor.state !== 'Loading') continue;
            pending = true;
            drained = true;
            engine.triggerLSRRetransmit(iface.name, remoteRid);
          }
        }
      }
      if (!pending) break;
    }
    return drained;
  }

  private static resumeNegotiations(engines: readonly LinkStateEngine[]): void {
    for (const engine of engines) {
      for (const iface of RouterOSPFIntegration.adjacencies(engine)) {
        for (const [remoteRid, neighbor] of iface.neighbors) {
          if ((neighbor.state === 'ExStart' || neighbor.state === 'Exchange') && neighbor.isMaster) engine.triggerDDRetransmit(iface.name, remoteRid);
        }
      }
    }
  }

  private driveWireConvergence(
    peers: readonly RouterOSPFIntegration[], engines: readonly LinkStateEngine[], version: OspfVersion,
  ): void {
    this.pumpHellos(peers, version);
    this.pumpHellos(peers, version);
    for (const engine of engines) {
      for (const iface of engine.getInterfaces().values()) {
        const elects = iface.networkType === 'broadcast' || iface.networkType === 'nbma';
        if (elects && iface.state === 'Waiting') engine.drElection(iface);
      }
    }
    this.pumpHellos(peers, version);
    RouterOSPFIntegration.resumeNegotiations(engines);
  }

  // ════════════════════════════════════════════════════════════════
  // OSPFv2 Auto-Convergence & LSA Exchange
  // ════════════════════════════════════════════════════════════════

  /**
   * Trigger OSPF convergence: activate matching interfaces, discover neighbors
   * via cables, exchange LSAs, and compute/install routes.
   * Called after network commands and cable connects.
   */
  /**
   * A port lost its carrier: the OSPF interface goes down, taking its
   * adjacencies with it, and the SPF routes learned through it are
   * withdrawn. Symmetrical with {@link autoConverge}, which re-activates
   * the interface when the cable comes back
   * (docs/PRD-Link-State.md §2.1 P7).
   */
  onPortUp(portName: string): void {
    this.carrierDown.delete(portName);
    const port = this.ctx.getPorts().get(portName);
    if (!port?.isOperationallyUp()) return;
    for (const engine of [this.ospfEngine, this.ospfv3Engine]) {
      if (engine?.getInterface(portName)?.state === 'Down') engine.interfaceUp(portName);
    }
  }

  onPortDown(portName: string): void {
    this.carrierDown.add(portName);
    if (this.ospfv3Engine?.getInterface(portName)) this.ospfv3Engine.deactivateInterface(portName);
    if (!this.ospfEngine) return;
    if (!this.ospfEngine.getInterface(portName)) return;
    // deactivateInterface() only schedules SPF (RFC 2328 §16.5 throttle
    // timer) — it doesn't recompute routes synchronously, so there is
    // nothing fresh to install yet. The routingTableSync subscription
    // wired in enableOSPF() installs the real result once that timer
    // actually fires.
    this.ospfEngine.deactivateInterface(portName);
  }

  applyInterfaceSettings(ifName: string, updates: OspfInterfaceSettings): void {
    const pending = this.extraConfig.pendingIfConfig.get(ifName) ?? {};
    Object.assign(pending, updates);
    this.extraConfig.pendingIfConfig.set(ifName, pending);
    const iface = this.ospfEngine?.getInterface(ifName);
    if (this.ospfEngine && iface) {
      iface.unicastNeighbors = this.polledNeighbors(engineNetworkType(updates.networkType) ?? iface.networkType, iface);
      this.applyLiveSettings(this.ospfEngine, iface, updates, effectiveDeadInterval(pending));
      if (updates.retransmitInterval !== undefined) iface.retransmitInterval = updates.retransmitInterval;
      if (updates.transmitDelay !== undefined) iface.transmitDelay = updates.transmitDelay;
    }
    this.autoConverge();
  }

  private applyLiveSettings(
    engine: LinkStateEngine, iface: OSPFInterface, updates: OspfInterfaceSettings, deadInterval: number | undefined,
  ): void {
    if (updates.cost !== undefined) engine.setInterfaceCost(iface.name, updates.cost);
    if (updates.priority !== undefined) engine.setInterfacePriority(iface.name, updates.priority);
    const networkType = engineNetworkType(updates.networkType);
    if (networkType !== undefined) engine.setInterfaceNetworkType(iface.name, networkType);
    if (updates.helloInterval !== undefined) iface.helloInterval = updates.helloInterval;
    if (deadInterval !== undefined) iface.deadInterval = deadInterval;
    if (updates.mtuIgnore !== undefined) iface.mtuIgnore = updates.mtuIgnore;
    engine.setInterfaceTuning(iface.name, tuningOf(updates));
  }

  private checksMtu(): boolean {
    return this.ctx.checksOspfMtu?.() ?? false;
  }

  applyV3InterfaceSettings(ifName: string, updates: Ospfv3InterfaceSettings): void {
    const { interfaces } = this.extraConfig.v3;
    const settings = { ...interfaces.get(ifName), ...updates };
    interfaces.set(ifName, settings);
    const iface = this.ospfv3Engine?.getInterface(ifName);
    if (this.ospfv3Engine && iface) this.applyLiveSettings(this.ospfv3Engine, iface, updates, effectiveDeadInterval(settings));
    this.autoConverge();
  }

  setV3InterfaceArea(ifName: string, processId: number, area: string): void {
    this.enableOSPFv3(processId);
    this.applyV3InterfaceSettings(ifName, { area, processId });
  }

  clearV3InterfaceArea(ifName: string): void {
    const settings = this.extraConfig.v3.interfaces.get(ifName);
    if (!settings) return;
    delete settings.area;
    delete settings.processId;
    this.autoConverge();
  }

  setV3RouterId(routerId: string): void {
    const engine = this.ospfv3Engine;
    if (!engine) return;
    this.routerIdManuelV3 = true;
    if (engine.getRouterId() === routerId) return;
    for (const name of [...engine.getInterfaces().keys()]) engine.removeInterface(name);
    engine.setRouterId(routerId);
    this.autoConverge();
  }

  private routerIdManuelV3 = false;

  configuredV3RouterId(): string | null {
    return this.routerIdManuelV3 ? this.ospfv3Engine?.getRouterId() ?? null : null;
  }

  private electRouterIdV3(): void {
    const engine = this.ospfv3Engine;
    if (!engine || engine.getRouterId() !== OSPF_ROUTER_ID_ABSENT) return;
    const elected = this.routerIdAutomatique();
    if (elected) engine.setRouterId(elected);
  }

  removeNetwork(network: string, wildcard: string, areaId: string): void {
    this.ospfEngine?.removeNetwork(network, wildcard, areaId);
    this.withdrawUncoveredInterfaces();
    this.autoConverge();
  }

  setInterfaceArea(ifName: string, processId: number, areaId: string): void {
    this.enableOSPF(processId);
    const pending = this.extraConfig.pendingIfConfig.get(ifName) ?? {};
    pending.area = areaId;
    pending.processId = processId;
    this.extraConfig.pendingIfConfig.set(ifName, pending);
    const iface = this.ospfEngine?.getInterface(ifName);
    if (iface && !areasEqual(iface.areaId, areaId)) this.ospfEngine!.removeInterface(ifName);
    this.autoConverge();
  }

  clearInterfaceArea(ifName: string): void {
    const pending = this.extraConfig.pendingIfConfig.get(ifName);
    if (pending) {
      delete pending.area;
      delete pending.processId;
    }
    this.withdrawUncoveredInterfaces();
    this.autoConverge();
  }

  private withdrawUncoveredInterfaces(): void {
    const engine = this.ospfEngine;
    if (!engine) return;
    for (const [name, iface] of [...engine.getInterfaces()]) {
      const wanted = this.areaWantedFor(name);
      if (wanted === undefined || !areasEqual(wanted, iface.areaId)) engine.removeInterface(name);
    }
  }

  private areaWantedFor(ifName: string): string | undefined {
    const interfaceLevel = this.extraConfig.pendingIfConfig.get(ifName)?.area;
    if (interfaceLevel !== undefined) return interfaceLevel;
    const port = this.ctx.getPorts().get(ifName);
    const ip = port?.getIPAddress();
    const mask = port?.getSubnetMask();
    if (!ip || !mask || !this.ospfEngine) return undefined;
    return this.ospfEngine.matchInterfaces([{ name: ifName, ip: ip.toString(), mask: mask.toString() }])[0]?.areaId;
  }

  resetInterfaceCost(ifName: string): void {
    delete this.extraConfig.pendingIfConfig.get(ifName)?.cost;
    this.ospfEngine?.resetInterfaceCost(ifName);
    this.autoConverge();
  }

  autoConverge(): void {
    if (this.ospfEngine) {
      this.allouerRouterIdSiManquant();
      if (this.extraConfig.shutdown) this.holdProcessDown();
      else {
        this.activateConfiguredInterfaces();
        this.converge(2);
      }
    }
    if (this.ospfv3Engine) this.converge(3);
  }

  private activateConfiguredInterfaces(): void {
    if (!this.ospfEngine) return;
    this.tuneProcess(this.ospfEngine);
    const candidates = this.usableIpv4Interfaces();
    const matches = new Map(this.ospfEngine.matchInterfaces(candidates).map((m) => [m.name, m]));
    for (const candidate of candidates) {
      const areaId = this.extraConfig.pendingIfConfig.get(candidate.name)?.area;
      if (areaId !== undefined) matches.set(candidate.name, { ...candidate, areaId });
    }
    for (const match of matches.values()) {
      const active = this.ospfEngine.getInterface(match.name);
      if (active) active.mtu = this.ctx.getPorts().get(match.name)?.getMTU() ?? active.mtu;
      else this.activateMatched(match);
    }
    for (const iface of this.ospfEngine.getInterfaces().values()) {
      Object.assign(iface, this.authenticationOf(iface.name, iface.areaId));
      iface.unicastNeighbors = this.polledNeighbors(iface.networkType, iface);
    }
    this.applyVirtualLinks(this.ospfEngine, this.extraConfig.virtualLinks, this.authenticationOf('', BACKBONE_AREA));
  }

  private authenticationOf(ifName: string, areaId: string): Pick<OspfInterfaceSettings, 'authType' | 'authKey' | 'md5Keys'> {
    const own = this.extraConfig.pendingIfConfig.get(ifName);
    const ofArea = <T>(held: ReadonlyMap<string, T>): T | undefined => [...held].find(([id]) => areasEqual(id, areaId))?.[1];
    const keys = ofArea(this.extraConfig.areaKeys);
    const authType = own?.authType ?? AUTHENTICATION_TYPES[ofArea(this.extraConfig.areaAuthentication) ?? 'null'];
    const md5Keys = own?.md5Keys ?? keys?.md5Keys;
    return {
      authType, authKey: own?.authKey ?? keys?.authKey,
      md5Keys: authType === 2 && !md5Keys?.size ? new Map([[DEFAULT_KEY_ID, '']]) : new Map(md5Keys),
    };
  }

  private polledNeighbors(
    networkType: OSPFNetworkType | undefined, iface: { readonly ipAddress: string; readonly mask: string },
  ): OspfUnicastNeighbor[] | undefined {
    if (networkType !== 'nbma') return undefined;
    const [address, mask] = [new IPAddress(iface.ipAddress), new SubnetMask(iface.mask)];
    return (this.extraConfig.nbmaNeighbors ?? []).filter((neighbor) => new IPAddress(neighbor.ip).isInSameSubnet(address, mask))
      .map((neighbor) => ({ address: neighbor.ip, pollIntervalSec: neighbor.pollInterval ?? DEFAULT_POLL_INTERVAL_SEC }));
  }

  private tuneProcess(engine: OSPFEngine): void {
    const { maxMetric, timersLsaArrivalMs, timersLsaIntervalMs: interval, timersThrottleLsa: lsa, timersPacingFloodMs, timersPacingRetransmissionMs, spfThrottle } = this.extraConfig;
    const throttle = lsa === undefined ? interval === undefined ? undefined : { initial: 0, hold: interval, max: interval } : { initial: lsa.startMs, hold: lsa.holdMs, max: lsa.maxMs };
    engine.setMaximumMetric(maxMetric ?? null);
    this.filterSummaries();
    engine.setOpaqueCapability(this.isOpaqueCapable());
    engine.setGracefulHelper(this.restartHelperOf(this.extraConfig.restart));
    engine.setLsaPacing(timersLsaArrivalMs, throttle, { floodMs: timersPacingFloodMs, retransmissionMs: timersPacingRetransmissionMs });
    engine.setThrottleSPF(
      spfThrottle?.initial ?? OSPF_CONSTANTS.SPF_THROTTLE_INITIAL_MS, spfThrottle?.hold ?? OSPF_CONSTANTS.SPF_THROTTLE_HOLD_MS,
      spfThrottle?.max ?? OSPF_CONSTANTS.SPF_THROTTLE_MAX_MS,
    );
  }

  filterSummaries(): void {
    const filters = [...this.extraConfig.areaPrefixFilters ?? []];
    this.ospfEngine?.setSummaryFilter(filters.length === 0 ? null : (areaId, direction, { network, mask }) => {
      const name = filters.find(([id]) => areasEqual(id, areaId))?.[1][direction];
      const list = name === undefined ? undefined : this.ctx.getIpPrefixListStore?.().get(name, 'ipv4');
      return list === undefined || list.evaluate(network, new SubnetMask(mask).toCIDR()) === 'permit';
    });
  }

  private restartDefaults(): OspfRestartDefaults { return this.ctx.ospfRestartDefaults?.() ?? RESTART_HELPER_BY_DEFAULT; }

  isOpaqueCapable(): boolean { return this.extraConfig.capabilities?.opaque ?? this.restartDefaults().opaqueCapability; }

  restartHelperOf(configured: OspfRestartConfiguration | undefined): GracefulHelperPolicy {
    return { ...this.restartDefaults().helper, ...configured?.helper };
  }

  tuneRestart(): void {
    this.ospfEngine?.setOpaqueCapability(this.isOpaqueCapable());
    this.ospfEngine?.setGracefulHelper(this.restartHelperOf(this.extraConfig.restart));
    this.ospfv3Engine?.setGracefulHelper(this.restartHelperOf(this.extraConfig.v3.restart));
  }

  resetProcess(): void {
    const engine = this.ospfEngine;
    if (!engine || this.extraConfig.shutdown) return;
    this.tuneProcess(engine);
    engine.restart(null, this.manualRouterId ?? this.routerIdAutomatique() ?? engine.getRouterId());
  }

  resetV3Process(): void {
    this.ospfv3Engine?.restart(null);
  }

  private enabledAtMs = 0;

  startedAtMs(): number { return this.enabledAtMs; }

  machineStarted(): void {
    if (!this.ospfEngine) return;
    if (this.manualRouterId !== null && this.manualRouterId !== this.ospfEngine.getRouterId()) this.resetProcess();
    this.tuneProcess(this.ospfEngine);
    this.ospfEngine.startupBegins();
  }

  externalSummaries(): ReadonlyMap<ExternalSummary, RedistributedRoute | null> {
    return this.aggregated;
  }

  private aggregated: ReadonlyMap<ExternalSummary, RedistributedRoute | null> = new Map();

  private usableIpv4Interfaces(): Array<{ name: string; ip: string; mask: string }> {
    const usable: Array<{ name: string; ip: string; mask: string }> = [];
    for (const [name, port] of this.ctx.getPorts()) {
      const ip = port.getIPAddress();
      const mask = port.getSubnetMask();
      if (ip && mask && !this.carrierDown.has(name) && port.lineProtocolHolds()) {
        usable.push({ name, ip: ip.toString(), mask: mask.toString() });
      }
    }
    return usable;
  }

  private applyVirtualLinks(
    engine: LinkStateEngine, wanted: ReadonlyMap<string, string>, authentication: Pick<OspfInterfaceSettings, 'authType' | 'authKey' | 'md5Keys'> = {},
  ): void {
    for (const { iface } of engine.getVirtualLinks().values()) {
      iface.authType = authentication.authType ?? 0;
      iface.authKey = authentication.authKey ?? '';
      iface.md5Keys = new Map(authentication.md5Keys);
    }
    for (const [peer, link] of [...engine.getVirtualLinks()]) {
      if (![...wanted].some(([area, target]) => target === peer && areasEqual(area, link.transitAreaId))) engine.removeVirtualLink(peer);
    }
    for (const [transitArea, peer] of wanted) {
      if (isBackboneAreaId(transitArea) || engine.getVirtualLinks().has(peer)) continue;
      const area = [...engine.getConfig().areas.values()].find((candidate) => areasEqual(candidate.areaId, transitArea));
      if (area?.type === 'normal' && area.interfaces.length > 0) engine.addVirtualLink(area.areaId, peer, authentication);
    }
  }

  private activateV3Interfaces(): void {
    this.electRouterIdV3();
    const engine = this.ospfv3Engine;
    engine?.setGracefulHelper(this.restartHelperOf(this.extraConfig.v3.restart));
    if (!engine || engine.getRouterId() === OSPF_ROUTER_ID_ABSENT) return;
    const { interfaces, virtualLinks } = this.extraConfig.v3;
    for (const [name, iface] of [...engine.getInterfaces()]) {
      const area = interfaces.get(name)?.area;
      if (area === undefined || !areasEqual(area, iface.areaId)) engine.removeInterface(name);
    }
    for (const [name, settings] of interfaces) {
      if (settings.area !== undefined) this.activateV3Interface(engine, name, settings.area, settings);
    }
    this.applyVirtualLinks(engine, virtualLinks);
  }

  private activateV3Interface(engine: OSPFv3Engine, name: string, area: string, settings: Ospfv3InterfaceSettings): void {
    const ports = this.ctx.getPorts();
    const port = ports.get(name);
    const linkLocal = port?.getLinkLocalIPv6()?.withScopeId(null);
    if (!port || !linkLocal || this.carrierDown.has(name) || !port.lineProtocolHolds()) {
      if (engine.getInterface(name)) engine.deactivateInterface(name);
      return;
    }
    const addresses = ospfv3AddressesOf(port);
    if (!engine.getInterface(name)) {
      engine.activateInterface(name, area, {
        ipAddress: linkLocal.toString(),
        interfaceId: [...ports.keys()].indexOf(name) + 1,
        addresses,
        cost: settings.cost,
        priority: settings.priority,
        networkType: engineNetworkType(settings.networkType) ?? (isTunnelInterface(name) ? 'point-to-point' : undefined),
        helloInterval: settings.helloInterval,
        deadInterval: effectiveDeadInterval(settings),
        mtu: port.getIPv6MTU(),
        mtuIgnore: settings.mtuIgnore ?? !this.checksMtu(),
      });
      return;
    }
    if (engine.getInterface(name)!.state === 'Down') engine.interfaceUp(name);
    engine.getInterface(name)!.mtu = port.getIPv6MTU();
    engine.setInterfaceAddresses(name, linkLocal.toString(), addresses);
  }

  private activateMatched(match: { name: string; ip: string; mask: string; areaId: string }): void {
    const pending = this.extraConfig.pendingIfConfig.get(match.name);
    const networkType: OSPFNetworkType | undefined = engineNetworkType(pending?.networkType)
      ?? (isTunnelInterface(match.name) ? 'point-to-point' : undefined);
    this.ospfEngine!.activateInterface(match.name, match.ip, match.mask, match.areaId, {
      unicastNeighbors: this.polledNeighbors(networkType, { ipAddress: match.ip, mask: match.mask }),
      cost: pending?.cost,
      priority: pending?.priority,
      helloInterval: pending?.helloInterval,
      deadInterval: effectiveDeadInterval(pending),
      networkType,
      ...this.authenticationOf(match.name, match.areaId),
      mtu: this.ctx.getPorts().get(match.name)?.getMTU(),
      mtuIgnore: pending?.mtuIgnore ?? !this.checksMtu(),
      ...tuningOf(pending ?? {}),
    });
    const iface = this.ospfEngine!.getInterface(match.name);
    if (!pending || !iface) return;
    if (pending.retransmitInterval !== undefined) iface.retransmitInterval = pending.retransmitInterval;
    if (pending.transmitDelay !== undefined) iface.transmitDelay = pending.transmitDelay;
  }

  private converge(version: OspfVersion): void {
    const peers = this.collectDomain(version);
    for (const peer of peers) {
      if (version === 2) peer.activateConfiguredInterfaces();
      else peer.activateV3Interfaces();
      peer.wireSendCallback(version, false);
    }
    const engines = peers.map((peer) => peer.engineOf(version)).filter((engine): engine is LinkStateEngine =>
      engine !== null && engine.getRouterId() !== OSPF_ROUTER_ID_ABSENT);

    this.driveWireConvergence(peers, engines, version);
    for (const engine of engines) engine.setBatchConvergence(true);
    this.exchangeDatabases(peers, engines, version);
    this.settleShortestPaths(engines);
    if (engines.some((engine) => engine.getVirtualLinks().size > 0)) this.convergeVirtualLinks(peers, engines, version);
    for (const engine of engines) engine.setBatchConvergence(false);

    for (const peer of peers) {
      peer.wireSendCallback(version, true);
      peer.provisionBfdSessions(version);
    }
  }

  private exchangeDatabases(
    peers: readonly RouterOSPFIntegration[], engines: readonly LinkStateEngine[], version: OspfVersion,
  ): void {
    for (const engine of engines) engine.originateLocalLSAs();
    for (const peer of peers) {
      if (version === 2) peer.originateRedistributedRoutes();
      else peer.originateRedistributedRoutesV3();
    }
    for (const engine of engines) engine.refloodSelfOriginatedLSAs();
    if (!this.drainLoadingNeighbors(engines)) return;
    for (const engine of engines) engine.originateLocalLSAs();
    for (const engine of engines) engine.refloodSelfOriginatedLSAs();
  }

  private settleShortestPaths(engines: readonly LinkStateEngine[]): void {
    let pending = engines;
    for (let round = 0; round < SPF_ROUNDS_MAX && pending.length > 0; round++) {
      const received = new Map(engines.map((engine) => [engine, engine.getLsaReceivedCount()]));
      for (const engine of pending) engine.runSPF();
      pending = engines.filter((engine) => engine.getLsaReceivedCount() !== received.get(engine));
    }
  }

  private convergeVirtualLinks(
    peers: readonly RouterOSPFIntegration[], engines: readonly LinkStateEngine[], version: OspfVersion,
  ): void {
    for (let round = 0; round < 3; round++) for (const engine of engines) engine.sendVirtualHellos();
    RouterOSPFIntegration.resumeNegotiations(engines);
    this.exchangeDatabases(peers, engines, version);
    this.settleShortestPaths(engines);
  }

  /** For every Full neighbor on a BFD-enabled interface, ensure a BFD session exists. */
  private provisionBfdSessions(version: OspfVersion): void {
    const engine = this.engineOf(version);
    const bfdAgent = this.ctx.getBfdAgent?.();
    if (!engine || !bfdAgent) return;
    for (const [ifaceName, iface] of engine.getInterfaces()) {
      if (!this.bfdTracks(version, ifaceName)) continue;
      for (const neighbor of iface.neighbors.values()) {
        if (neighbor.state === 'Full') bfdAgent.ensureSession(ifaceName, neighbor.ipAddress);
      }
    }
  }

  /**
   * A BFD session went Down on an interface where OSPF requested BFD
   * tracking — kill the neighbor immediately instead of waiting out the
   * dead-interval (RFC 5880's whole reason to exist).
   */
  onBfdSessionDown(iface: string, neighborIp: string): void {
    const version = neighborIp.includes(':') ? 3 : 2;
    const engine = this.engineOf(version);
    const ospfIface = engine?.getInterface(iface);
    if (!engine || !ospfIface || !this.bfdTracks(version, iface)) return;
    const neighbor = [...ospfIface.neighbors.values()].find(n => n.ipAddress === neighborIp);
    if (neighbor) engine.neighborEvent(ospfIface, neighbor, version === 2 ? 'KillNbr' : 'InactivityTimer');
  }

  private bfdTracks(version: OspfVersion, iface: string): boolean {
    if (version === 3) return this.extraConfig.v3.bfdAllInterfaces === true;
    return this.extraConfig.bfdAllInterfaces === true || this.extraConfig.pendingIfConfig.get(iface)?.bfd === true;
  }

  private takesPart(version: OspfVersion): boolean {
    return this.engineOf(version) !== null && !(version === 2 && this.extraConfig.shutdown === true);
  }

  private collectDomain(version: OspfVersion): RouterOSPFIntegration[] {
    const domain = new Set<RouterOSPFIntegration>([this]);
    for (const current of domain) {
      for (const port of current.ctx.getPorts().values()) {
        const cable = port.getCable();
        const remotePort = cable?.getPortA() === port ? cable.getPortB() : cable?.getPortA();
        if (!remotePort) continue;
        const found = resolveAcrossTransparentDevices(
          remotePort, (device) => RouterOSPFIntegration.getByEquipmentId(device.getId())?.takesPart(version) === true);
        for (const { device } of found) domain.add(RouterOSPFIntegration.getByEquipmentId(device.getId())!);
      }
      for (const peer of current.tunnelPeers()) if (peer.takesPart(version)) domain.add(peer);
    }
    return [...domain];
  }

  private tunnelPeers(): RouterOSPFIntegration[] {
    const far = new Set(this.ctx.tunnelEndpoints?.() ?? []);
    if (far.size === 0) return [];
    const holds = (port: Port) => far.has(port.getIPAddress()?.toString() ?? '')
      || port.getIPv6Addresses().some((entry) => far.has(entry.address.toString()));
    return RouterOSPFIntegration.registered()
      .filter((candidate) => candidate !== this && [...candidate.ctx.getPorts().values()].some(holds));
  }

  private originateRedistributedRoutesV3(): void {
    const engine = this.ospfv3Engine;
    if (!engine || engine.getInterfaces().size === 0) return;
    const { redistributeStatic, redistributeConnected, defaultInformation } = this.extraConfig.v3;
    engine.setDefaultInformationOriginate(defaultInformation !== undefined);
    engine.setRedistributeStatic(redistributeStatic !== undefined);
    engine.setRedistributeConnected(redistributeConnected !== undefined);

    const held = this.ctx.getIPv6Engine().getRoutingTableInternal();
    const routes: RedistributedRoute[] = [];
    const isDefault = (route: IPv6RouteEntry) => route.prefixLength === 0;
    if (defaultInformation && (defaultInformation.always || held.some((route) => isDefault(route) && route.type !== 'ospf'))) {
      routes.push({
        network: '::', mask: '0',
        metric: defaultInformation.metric ?? OSPFV3_DEFAULT_ROUTE_METRIC, metricType: defaultInformation.metricType,
      });
    }
    const redistribute = (source: string, settings: Ospfv3Redistribution | undefined) => {
      if (!settings) return;
      for (const route of held) {
        if (route.type !== source || isDefault(route) || route.prefix.isLinkLocal()) continue;
        if (source === 'connected' && engine.getInterface(route.iface)) continue;
        const network = route.prefix.toString();
        if (this.isFilteredV3(network, route.prefixLength, 'out')) continue;
        routes.push({
          network, mask: String(route.prefixLength),
          metric: settings.metric ?? REDISTRIBUTED_METRIC, metricType: settings.metricType === 1 ? 1 : 2, tag: settings.tag,
        });
      }
    };
    redistribute('static', redistributeStatic);
    redistribute('connected', redistributeConnected);
    engine.replaceRedistributedRoutes(routes);
  }

  private isFilteredV3(network: string, prefixLength: number, direction: 'in' | 'out'): boolean {
    const filter = this.extraConfig.v3.distributeList;
    if (!filter || filter.direction !== direction) return false;
    const prefixList = this.ctx.getIpPrefixListStore?.()?.get(filter.name, 'ipv6');
    if (prefixList) return prefixList.evaluate(network, prefixLength) !== 'permit';
    const accessList = this.ctx.getIPv6AccessLists()?.find((candidate) => candidate.name === filter.name);
    const target = new IPv6Address(network);
    for (const entry of accessList?.entries ?? []) {
      const prefix = entry.srcPrefix ?? entry.prefix;
      const length = entry.srcPrefixLength ?? entry.prefixLength;
      const matches = !prefix || prefix === 'any'
        || (prefixLength >= length && target.isInSameSubnet(new IPv6Address(prefix), length));
      if (matches) return entry.action !== 'permit';
    }
    return false;
  }

  private installRoutesV3(routes: ReadonlyArray<OSPFRouteEntry>): void {
    installOspfv3Routes(this.ctx.getIPv6Engine(), routes, {
      permits: (network, prefixLength) => !this.isFilteredV3(network, prefixLength, 'in'),
      maximumPaths: this.ctx.maximumPathsFor?.('ospf'),
    });
  }

  /**
   * `filter-policy { <acl> | ip-prefix <name> } { import | export }`
   * (Huawei) — evaluated against a candidate route's network/mask.
   * `import` gates installRoutes() (routes learned via OSPF into the RIB);
   * `export` gates originateRedistributedRoutes() (routes redistributed
   * from another source into OSPF). No per-protocol scoping: one filter
   * applies to every redistributed source, matching the single-value
   * `distributeList` config shape.
   */
  private isFilteredByDistributeList(network: string, mask: string, direction: 'in' | 'out'): boolean {
    const distList = this.extraConfig.distributeList;
    if (!distList || distList.direction !== direction) return false;

    if (distList.prefixListName) {
      const list = this.ctx.getIpPrefixListStore?.()?.get(distList.prefixListName, 'ipv4');
      if (!list) return false;
      // No matching entry is an implicit deny, same as a real ip-prefix list.
      return list.evaluate(network, new SubnetMask(mask).toCIDR()) !== 'permit';
    }

    if (distList.aclId) return this.aclPermitsNetwork(distList.aclId, network) === false;
    return false;
  }

  private aclPermitsNetwork(reference: string, network: string): boolean | null {
    const acl = this.ctx.getACLEngine().getAccessListsInternal()
      .find((candidate) => candidate.id === Number(reference) || candidate.name === reference);
    if (!acl) return null;
    for (const entry of acl.entries) {
      const wildcard = this.ipToNum(entry.srcWildcard?.toString() ?? '255.255.255.255');
      const source = this.ipToNum(entry.srcIP?.toString() ?? '0.0.0.0');
      if ((this.ipToNum(network) & ~wildcard) === (source & ~wildcard)) return entry.action === 'permit';
    }
    return false;
  }

  /**
   * Self-originate real Type-5/Type-7 LSAs for this router's own
   * redistribution config (`redistribute static/connected/rip`,
   * `default-information originate`). OSPFEngine.redistributeExternalRoute()
   * already picks Type-7 vs Type-5 per area (RFC 3101 §2.4); every other
   * router then derives its own E1/E2 route from the flooded LSA via the
   * engine's normal SPF/processExternalRoutes() path — no cross-router
   * object introspection needed.
   */
  private originateRedistributedRoutes(): void {
    if (!this.ospfEngine) return;
    this.syncAutonomousSystemBoundaryFlags(this.ospfEngine);
    // No active interfaces yet (e.g. `redistribute` typed before any
    // `network` statement matched one): redistributeExternalRoute() would
    // fall back to an area-less Type-5, which then never gets superseded
    // once the router actually joins an NSSA area. Nothing meaningful to
    // redistribute onto yet — the next autoConverge (post-`network`) retries.
    if (this.ospfEngine.getInterfaces().size === 0) return;
    const extra = this.extraConfig;
    const routes: RedistributedRoute[] = [];

    const defaultInformation = extra.defaultInformation;
    if (defaultInformation && this.defaultRouteIsOriginable(defaultInformation)) {
      routes.push({
        network: '0.0.0.0', mask: '0.0.0.0',
        metric: defaultInformation.metric ?? extra.defaultMetric ?? DEFAULT_INFORMATION_METRIC,
        metricType: defaultInformation.metricType,
      });
    }

    const redistribute = (settings: Ospfv2Redistribution | undefined, comesFrom: (route: RouteEntry) => boolean) => {
      if (!settings) return;
      for (const route of this.ctx.getRoutingTable()) {
        if (!comesFrom(route)) continue;
        const redistributed = this.redistributed(route, settings);
        if (redistributed) routes.push(redistributed);
      }
    };
    const engine = this.ospfEngine;
    redistribute(extra.redistributeStatic, (route) => route.type === 'static' && route.network.toString() !== '0.0.0.0');
    redistribute(extra.redistributeRip, (route) => route.type === 'rip');
    redistribute(extra.redistributeConnected, (route) => route.type === 'connected' && !engine.getInterface(route.iface));
    for (const other of extra.redistributeOther ?? []) {
      if (other.protocol === 'bgp' || other.protocol === 'eigrp') redistribute(other, (route) => route.type === other.protocol);
    }

    const { routes: advertised, components } = aggregateExternalRoutes(routes, extra.summaryAddresses ?? [], {
      covers: coversIpv4Route,
      metricOf: this.ctx.summaryMetricOf ?? lowestMetric,
    });
    this.aggregated = components;
    this.ospfEngine.replaceRedistributedRoutes(advertised);
  }

  private redistributed(route: RouteEntry, settings: Ospfv2Redistribution): RedistributedRoute | null {
    const network = route.network.toString();
    const mask = route.mask.toString();
    if (this.isFilteredByDistributeList(network, mask, 'out')) return null;
    const verdict = settings.routePolicy === undefined ? null : this.ctx.evaluateRoutePolicy?.(settings.routePolicy, {
      network, prefixLength: route.mask.toCIDR(), tag: route.tag,
      permittedByAcl: (acl) => this.aclPermitsNetwork(String(acl), network) === true,
    }) ?? null;
    if (verdict?.action === 'deny') return null;
    const metricType = verdict?.apply?.metricType === undefined ? settings.metricType : verdict.apply.metricType === 'type-1' ? 1 : 2;
    return {
      network, mask,
      metric: verdict?.apply?.cost ?? settings.metric ?? REDISTRIBUTED_METRIC,
      metricType: metricType === 1 ? 1 : 2,
      tag: verdict?.apply?.tag ?? settings.tag,
    };
  }

  private syncAutonomousSystemBoundaryFlags(engine: OSPFEngine): void {
    const extra = this.extraConfig;
    engine.setDefaultInformationOriginate(extra.defaultInformation !== undefined);
    engine.setRedistributeStatic(extra.redistributeStatic !== undefined || (extra.redistributeOther ?? []).length > 0);
    engine.setRedistributeConnected(extra.redistributeConnected !== undefined);
    engine.setRedistributeRip(extra.redistributeRip !== undefined);
  }

  private defaultRouteIsOriginable(info: DefaultInformationOriginate): boolean {
    const conditional = info.routeMap === undefined ? undefined : this.ctx.evaluateRoutePolicy;
    const verdicts = conditional === undefined ? [] : this.ctx.getRoutingTable().map((route) => {
      const network = route.network.toString();
      return conditional(info.routeMap!, {
        network, prefixLength: route.mask.toCIDR(), tag: route.tag, permittedByAcl: (acl) => this.aclPermitsNetwork(String(acl), network) === true,
      });
    });
    if (verdicts.some((verdict) => verdict !== null)) return verdicts.some((verdict) => verdict?.action === 'permit');
    if (info.routeMap !== undefined || info.always) return true;
    return this.ctx.getRoutingTable().some(rt =>
      rt.type === 'default' || (rt.type === 'static' &&
        rt.network.toString() === '0.0.0.0' && rt.mask.toString() === '0.0.0.0'));
  }

  // ── Route Installation ──

  /** Install OSPF-computed routes into the router's RIB */
  private installRoutes(routes: ReadonlyArray<OSPFRouteEntry>): void {
    const previous = this.ctx.getRoutingTable().filter(r => r.type === 'ospf');
    // Remove old OSPF routes
    this.ctx.setRoutingTable(this.ctx.getRoutingTable().filter(r => r.type !== 'ospf'));

    for (const route of routes) {
      const { network, mask } = route;

      // Don't install if a connected route already covers it
      const existing = this.ctx.getRoutingTable().find(
        r => r.type === 'connected' &&
             r.network.toString() === network &&
             r.mask.toString() === mask
      );
      if (existing) continue;

      // Apply distribute-list inbound filtering
      if (this.isFilteredByDistributeList(network, mask, 'in')) continue;

      // ECMP: mergeRoutesByDestination() may have computed several
      // equal-cost paths (route.nextHops/route.ifaces, parallel arrays,
      // always including the primary route.nextHop/route.iface at index
      // 0) — install one RIB entry per path instead of collapsing to
      // just the primary, so Router.lookupRoute has more than one to
      // pick from for real multipath forwarding.
      const nextHops: Array<string | undefined> =
        route.nextHops?.length ? route.nextHops : [route.nextHop];
      const ifaces: Array<string | undefined> =
        route.ifaces?.length ? route.ifaces : [route.iface];

      // `maximum-paths` / `maximum load-balancing` borne ce que le
      // protocole INSTALLE, pas seulement ce que le plan de données
      // choisit : sans ce plafond ici, `show ip route` listerait quatre
      // chemins sur une machine qui n'en emprunte qu'un, et les deux
      // vues de la même machine se contrediraient.
      const plafondOspf = this.ctx.maximumPathsFor?.('ospf') ?? Infinity;
      const retenus = Math.min(nextHops.length, plafondOspf);
      for (let i = 0; i < retenus; i++) {
        const nextHop = nextHops[i];
        const iface = ifaces[i] ?? ifaces[0] ?? '';
        const entry: any = {
          network: new IPAddress(network),
          mask: new SubnetMask(mask),
          nextHop: nextHop ? new IPAddress(nextHop) : null,
          iface,
          type: 'ospf' as any,
          ad: this.distanceFor(route.routeType),
          metric: route.cost ?? 0,
        };
        entry.routeType = route.routeType;
        entry.installedAt = carriedInstallTime(previous, entry);
        this.ctx.pushRoute(entry);
      }
    }
  }

  private distanceFor(routeType: string | undefined): number {
    const distance = this.extraConfig.distance;
    const kind = routeType?.includes('external') ? 'external' : routeType === 'inter-area' ? 'interArea' : 'intraArea';
    return distance?.[kind] ?? distance?.all ?? this.ctx.defaultOspfPreference?.(kind === 'external') ?? 110;
  }

  private holdProcessDown(): void {
    const engine = this.ospfEngine;
    if (!engine) return;
    for (const [name] of [...engine.getInterfaces()]) engine.removeInterface(name);
    this.ctx.setRoutingTable(this.ctx.getRoutingTable().filter(r => r.type !== 'ospf'));
  }

  // ── IP Utility Helpers ──

  private ipToNum(ip: string): number {
    return new IPAddress(ip).toUint32();
  }
}
