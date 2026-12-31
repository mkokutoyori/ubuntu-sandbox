import { TimeToLive, TtlFloor } from '../../../core/IpHeaderFields';
import { IPAddress, IPv6Address, SubnetMask, type IPv6Packet } from '../../../core/types';
import { ipToUint32, tryIpToUint32, prefixLengthToMaskUint32 } from '../../../core/ip';
import type { FirewallRoute } from '../l3/RouteTable';
import type { RibRoute } from '../../../routing/types';
import type { RoutePolicyApply, RoutePolicyRouteInput } from '../../router/policy/RoutePolicy';
import type { BgpAggregate, BgpAggregationPolicy, BgpIpv6Aggregate } from '../../../bgp/aggregation';
import { BGPEngine, BGP_REDISTRIBUTED_SOURCES, type BGPConfig, type BgpPathTest as RouteTest, type BgpPeerLink, type BgpNeighborCfg, type BgpNetworkStmt, type BgpPathRow, type BgpTableActivity, type BgpRouteDecision, type BgpRedistribution } from '../../../bgp/BGPEngine';
import { BGP_DEFAULT_HOLD_SEC, BGP_DEFAULT_KEEPALIVE_SEC } from '../../../bgp/messages';
import { BGP_PORT, CEASE_SUBCODE } from '../../../bgp/messages';
import { BGP_DEFAULT_LOCAL_PREF } from '../../../bgp/bestPath';
import type { IpPrefixListStore } from '../../router/policy/IpPrefixList';
import type { CommunityListStore } from '../../router/policy/CommunityList';
import type { AsPathListStore } from '../../router/policy/AsPathList';
import type { RoutePolicyStore } from '../../router/policy/RoutePolicy';
import { bgpTransport } from '../../../bgp/bgpTransport';
import type { TcpPeerShape, TcpSocket, TcpStack } from '../../../tcp/TcpStack';
import type { TcpSegment } from '../../../tcp/types';
import type { IEventBus } from '../../../../events/EventBus';
import type { ProtocolNeighborView } from '../../../routing/types';
import type { ConnectedNetwork } from '../../../routing/RoutingPeerLocator';
import {
  BGP_DEFAULTS, type BgpAggregation, type BgpAggregationSettings, type BgpIpv6Aggregation, type BgpNeighbour, type NamedRouteFilter, type BgpConfiguration, type BgpSummaryFacts, type BgpAdvertisedRoutes,
} from './DynamicRoutingTypes';
import type { RoutingPortFacts } from './FirewallRouting';
import type { FirewallOspf6Deps, Ospf6LearnedRoute } from './FirewallOspf6';
import type { Ipv6LearnedPath, Ipv6UnicastOrigin } from '../../../bgp/ipv6/Ipv6UnicastSpeaker';
import type { IPv6RouteEntry } from '../../router/IPv6DataPlane';
import { selectIpv6SourceAddress } from '../../../layers/internet/Ipv6Egress';
import { maskPrefixLength } from './AccessList';
import { redistributableRoutes, type RedistributionDeps, type RouteMapJudge } from './redistribution';

export function isBgpSegment({ payload }: IPv6Packet): boolean {
  const { sourcePort, destinationPort } = payload as TcpSegment;
  return sourcePort === BGP_PORT || destinationPort === BGP_PORT;
}

export interface FirewallBgpDeps extends RedistributionDeps {
  readonly deviceId: string;
  readonly bus: () => IEventBus;
  readonly tcp: () => TcpStack;
  readonly egressToward?: (ip: string) => { localIp: string; localIface: string } | null;
  readonly nextHopTowards: (ip: string) => { readonly iface: string; readonly nextHop: string; readonly route?: FirewallRoute } | undefined;
  readonly ports: () => readonly RoutingPortFacts[];
  readonly connectedRoutes: () => ReadonlyArray<{
    network: string; mask: string; iface: string;
  }>;
  readonly replaceRoutes: (routes: ReadonlyArray<{
    network: string; mask: string; nextHop?: string; iface: string;
    distance: number; metric: number; routeType?: string;
  }>) => void;
  readonly removeRoutes: () => void;
  readonly listen: (accept: (socket: TcpSocket) => void) => void;
  readonly prefixLists: () => IpPrefixListStore;
  readonly judgeRoute: RouteMapJudge;
  readonly routePolicies: () => RoutePolicyStore;
  readonly asPathLists: () => AsPathListStore;
  readonly communityLists: () => CommunityListStore;
  readonly ipv6: Pick<FirewallOspf6Deps, 'dataPlane'>;
  readonly ipv6RoutesOfProcess: (processId: number) => readonly Ospf6LearnedRoute[];
}

const isIpv6 = (address: string): boolean => address.includes(':');

const EXTERNAL_DISTANCE = 20;
const INTERNAL_DISTANCE = 200;
const UNTRUSTED_DISTANCE = 255;
const DIRECTLY_CONNECTED_TTL = 1;

type RouteJudge = (network: string, prefixLength: number, asPath: readonly number[], communities: readonly string[]) => BgpRouteDecision | null;

function decisionOf(apply: RoutePolicyApply, network = ''): BgpRouteDecision {
  return {
    localPref: apply.localPreference, weight: apply.weight, med: apply.cost, origin: apply.origin, nextHop: isIpv6(network) ? apply.ipv6NextHop : apply.ipNextHop, nextHopIsPeer: apply.nextHopIsPeer,
    communities: apply.communities, communityAdditive: apply.communityAdditive, asPathEdit: apply.asPathEdit,
  };
}

type Ipv6RedistributedRoute = Pick<IPv6RouteEntry, 'prefix' | 'prefixLength'> & Partial<Pick<IPv6RouteEntry, 'nextHop' | 'iface' | 'metric'>> & { readonly routeType?: string };

const ipv6RouteFacts = ({ prefix, prefixLength, nextHop, iface, metric, routeType }: Ipv6RedistributedRoute): RoutePolicyRouteInput => ({
  network: prefix.withScopeId(null).toString(), prefixLength, iface, metric, routeType, ...(nextHop ? { nextHop: nextHop.withScopeId(null).toString() } : {}),
});

const policyOf = (peer: BgpNeighbour | undefined): string => JSON.stringify([
  peer?.prefixListIn, peer?.prefixListOut, peer?.routeMapIn, peer?.routeMapOut, peer?.asPathListIn, peer?.asPathListOut, peer?.distributeIn, peer?.distributeOut,
  peer?.password, peer?.hopLimit, peer?.connectedOnly, peer?.localAs, peer?.securityHops, peer?.connectionMode, peer?.discoversPathMtu, peer?.gracefulRestart,
]);

export const AS_NUMBER_MAX = 4294967295;

export interface BgpClearScope {
  readonly kind: 'all' | 'ip' | 'as' | 'external';
  readonly value?: string;
  readonly family?: 'ipv4' | 'ipv6';
}

function sameRouterIdentity(
  previous: BgpConfiguration, config: BgpConfiguration,
): boolean {
  return previous.asn === config.asn && previous.routerId === config.routerId;
}

const NO_TABLE_COUNTS = Object.freeze({
  version: 0, asPathEntries: 0, communityEntries: 0,
});

const NO_ACTIVITY: BgpTableActivity = Object.freeze({ prefixesAdded: 0, prefixesRemoved: 0, pathsAdded: 0, pathsRemoved: 0 });

const NO_MESSAGES = Object.freeze({
  received: 0, sent: 0, notificationsReceived: 0, notificationsSent: 0,
});

export class FirewallBgp {
  private engine: BGPEngine | null = null;
  private config: BgpConfiguration = BGP_DEFAULTS;
  private listening = false;
  private readvertisementPending = false;
  private losingInterface = false;
  private readonly heldDown = new Set<string>();

  holdDown(ip: string, held: boolean): void {
    if (held === this.heldDown.has(ip)) return;
    if (held) this.heldDown.add(ip); else this.heldDown.delete(ip);
    const engine = this.engine;
    if (engine === null) return;
    engine.enable(this.engineConfig(this.config));
    engine.resetPeers((peer) => peer === ip);
  }

  bfdNeighbours(): readonly string[] {
    return this.config.neighbours.filter(peer => peer.bfd === true).map(peer => peer.ip);
  }

  constructor(private readonly deps: FirewallBgpDeps) {}

  apply(config: BgpConfiguration): string | undefined {
    const previous = this.config;
    this.config = config;
    if (!config.enabled) {
      this.engine?.disable(CEASE_SUBCODE.PEER_DECONFIGURED);
      this.engine = null;
      if (previous.enabled) this.shapeSegments(previous, config);
      this.deps.removeRoutes();
      this.installIpv6([]);
      return undefined;
    }

    const live = this.engine;
    if (live !== null && previous.enabled && sameRouterIdentity(previous, config)) {
      this.reconfigure(live, previous, config);
      return undefined;
    }

    live?.disable(CEASE_SUBCODE.OTHER_CONFIGURATION_CHANGE);
    const engine = new BGPEngine(this.deps.deviceId);
    engine.setBus(this.deps.bus());
    engine.setDeviceContext({
      connectedNetworks: () => this.connectedNetworks(),
      ribRoutes: () => this.ribRoutes(),
    });
    engine.setWire({ connect: (ip) => this.dial(ip) });
    engine.setOnRibChange(() => { this.installRoutes(); });
    engine.setIpv6Host({ originated: () => this.originatedIpv6(), routesChanged: (routes) => { this.installIpv6(routes); } });

    this.engine = engine;
    this.shapeSegments(previous, config);
    this.listen();
    engine.enable(this.engineConfig(config));
    this.installRoutes();
    return undefined;
  }

  private shapeSegments(previous: BgpConfiguration, config: BgpConfiguration): void {
    const tcp = this.deps.tcp();
    const kept = new Set(config.neighbours.filter((peer) => peer.password !== undefined).map((peer) => peer.ip));
    for (const peer of previous.neighbours) if (!kept.has(peer.ip)) tcp.setMd5Secret(peer.ip, BGP_PORT, undefined);
    for (const peer of config.neighbours) if (peer.password !== undefined) tcp.setMd5Secret(peer.ip, BGP_PORT, peer.password);
    for (const peer of previous.neighbours) tcp.setPeerShape(peer.ip, BGP_PORT, undefined);
    for (const peer of config.neighbours) tcp.setPeerShape(peer.ip, BGP_PORT, this.segmentShapeOf(peer.ip));
  }

  powerLost(): void {
    this.engine?.disable(CEASE_SUBCODE.ADMINISTRATIVE_SHUTDOWN);
    this.engine = null;
    this.heldDown.clear();
    this.deps.removeRoutes();
    this.installIpv6([]);
  }

  boot(): void { this.apply(this.config); }

  private reconfigure(
    engine: BGPEngine, previous: BgpConfiguration, config: BgpConfiguration,
  ): void {
    const avant = new Map(previous.neighbours.map(peer => [peer.ip, peer]));
    this.shapeSegments(previous, config);
    engine.enable(this.engineConfig(config));
    const now = new Map(config.neighbours.map(peer => [peer.ip, peer]));
    engine.resetPeers((ip, cfg) => {
      const ancien = avant.get(ip);
      const courant = now.get(ip);
      return ancien !== undefined && (ancien.remoteAs !== cfg.remoteAs
        || policyOf(ancien) !== policyOf(courant) || JSON.stringify([previous.distributeIn, previous.distributeOut]) !== JSON.stringify([config.distributeIn, config.distributeOut]));
    });
    this.installRoutes();
  }

  private engineConfig(config: BgpConfiguration): Partial<BGPConfig> {
    return {
      ...(config.dampening ? { dampening: config.dampening } : {}),
      ...(config.gracefulRestart ? { gracefulRestart: config.gracefulRestart } : {}),
      asn: config.asn,
      routerId: config.routerId.length > 0 ? config.routerId : this.derivedRouterId(),
      networks: config.networks.map(network => ({
        network: network.prefix, mask: network.mask, importCheck: network.importCheck,
        ...(network.routeMap === undefined ? {} : { decide: () => this.judge(network.routeMap!, { network: network.prefix, prefixLength: maskPrefixLength(network.mask) }) }),
      })),
      aggregates: (config.aggregates ?? []).map((aggregate) => this.engineAggregate(aggregate)),
      ipv6Aggregates: (config.ipv6?.aggregates ?? []).map((aggregate) => this.engineIpv6Aggregate(aggregate)),
      bestPath: config.bestPath,
      enforcesFirstAs: config.enforcesFirstAs,
      longestAsPath: config.longestAsPath,
      nextHopReachable: config.honoursNextHop === true ? (nextHop: string) => this.reachesNextHop(nextHop) : undefined,
      neighbors: new Map(config.neighbours.map(peer => [peer.ip, {
        ip: peer.ip, remoteAs: peer.remoteAs, activated: true, weight: peer.weight, ipv6Only: peer.ipv6,
        shutdown: peer.shutdown === true || peer.activated === false || this.heldDown.has(peer.ip),
        holdTimeSec: peer.holdTimeSec, keepaliveSec: peer.keepaliveSec, minHoldTimeSec: peer.minHoldTimeSec, keepsReceived: peer.softReconfiguration,
        nextHopSelf: peer.nextHopSelf, sendsCommunities: peer.sendsCommunities, prefixLimit: peer.prefixLimit, hidesPrivateAs: peer.hidesPrivateAs,
        ...(peer.originatesDefault === undefined ? {} : { originatesDefault: () => this.injectedDefault(peer.originatesDefault!.routeMap, peer.ipv6 === true) }),
        advertisementIntervalSec: peer.advertisementIntervalSec, localAs: peer.localAs, connectionMode: peer.connectionMode, gracefulRestart: peer.gracefulRestart, conditional: this.conditionalOf(peer),
        ...this.filtersOf(peer, config),
      }])),
      defaultLocalPref: config.defaultLocalPreference ?? BGP_DEFAULT_LOCAL_PREF,
      redistribute: this.redistributions(config),
    };
  }

  private judge(map: string, route: RoutePolicyRouteInput): BgpRouteDecision | null {
    const verdict = this.deps.routePolicies().get(map)?.evaluate({ asPath: [], communities: [], ...route }, this.deps.prefixLists(), this.deps.asPathLists(), this.deps.communityLists());
    return verdict === undefined || verdict.action === 'deny' ? null : decisionOf(verdict.apply ?? {}, route.network);
  }

  private selecting(map: string): RouteTest {
    return (network, prefixLength, asPath, communities) => this.judge(map, { network, prefixLength, asPath, communities }) !== null;
  }

  private conditionalOf({ conditional }: BgpNeighbour): BgpNeighborCfg['conditional'] {
    if (conditional === undefined) return undefined;
    const { advertiseMap, watchedMap, whenMissing, everyPath } = conditional;
    return { selects: this.selecting(advertiseMap), watches: this.selecting(watchedMap), whenMissing, everyPath };
  }

  private aggregationPolicy({ asSet, summaryOnly, suppressMap, advertiseMap, attributeMap }: BgpAggregationSettings, network: string, prefixLength: number): BgpAggregationPolicy {
    return {
      asSet, summaryOnly,
      ...(suppressMap === undefined ? {} : { suppresses: this.selecting(suppressMap) }), ...(advertiseMap === undefined ? {} : { contributes: this.selecting(advertiseMap) }),
      ...(attributeMap === undefined ? {} : { attributes: this.judge(attributeMap, { network, prefixLength }) ?? {} }),
    };
  }

  private engineAggregate(aggregate: BgpAggregation): BgpAggregate {
    const { prefix: network, mask } = aggregate;
    return { network, mask, ...this.aggregationPolicy(aggregate, network, maskPrefixLength(mask)) };
  }

  private engineIpv6Aggregate(aggregate: BgpIpv6Aggregation): BgpIpv6Aggregate {
    const { network, prefixLength } = aggregate;
    return { network, prefixLength, ...this.aggregationPolicy(aggregate, network, prefixLength) };
  }

  private injectedDefault(routeMap: string | undefined, ipv6: boolean): BgpRouteDecision | null {
    if (routeMap === undefined) return {};
    if (ipv6) return this.ipv6Held().map((route) => this.judge(routeMap, ipv6RouteFacts(route))).find((decision) => decision !== null) ?? null;
    for (const route of this.deps.selectedRoutes()) {
      const applied = this.deps.judgeRoute(routeMap, route);
      if (applied !== null) return decisionOf(applied);
    }
    return null;
  }

  private reachesNextHop(nextHop: string): boolean {
    const hop = this.deps.nextHopTowards(nextHop);
    return hop !== undefined && hop.route?.protocol !== 'bgp';
  }

  private filtersOf(peer: BgpNeighbour, config: BgpConfiguration): Pick<BgpNeighborCfg, 'inboundPolicy' | 'outboundPolicy'> {
    const policy = (
      list: string | undefined, map: string | undefined, paths: string | undefined, distributions: readonly (NamedRouteFilter | undefined)[],
    ): RouteJudge | undefined => {
      const filters = distributions.filter((filter): filter is NamedRouteFilter => filter !== undefined);
      if (!list && !map && !paths && filters.length === 0) return undefined;
      return (network, prefixLength, asPath, communities) => {
        if (list && this.deps.prefixLists().get(list, peer.ipv6 === true ? 'ipv6' : 'ipv4')?.evaluate(network, prefixLength) !== 'permit') return null;
        if (paths && this.deps.asPathLists().get(paths)?.evaluate(asPath) !== 'permit') return null;
        const mask = SubnetMask.fromCIDR(prefixLength).toString();
        if (filters.some((filter) => !filter.permits(network, mask))) return null;
        return map ? this.judge(map, { network, prefixLength, asPath, communities }) : {};
      };
    };
    const inboundPolicy = policy(peer.prefixListIn, peer.routeMapIn, peer.asPathListIn, [peer.distributeIn, ...(peer.ipv6 === true ? [] : [config.distributeIn])]);
    const outboundPolicy = policy(peer.prefixListOut, peer.routeMapOut, peer.asPathListOut, [peer.distributeOut, ...(peer.ipv6 === true ? [] : [config.distributeOut])]);
    return { ...(inboundPolicy === undefined ? {} : { inboundPolicy }), ...(outboundPolicy === undefined ? {} : { outboundPolicy }) };
  }

  getEngine(): BGPEngine | null { return this.engine; }

  clearSessions(scope: BgpClearScope): readonly string[] {
    return this.reset((ip, remoteAs) => this.covers(scope, ip, remoteAs));
  }

  private covers(scope: BgpClearScope, ip: string, remoteAs: number | undefined): boolean {
    if (scope.family !== undefined && isIpv6(ip) !== (scope.family === 'ipv6')) return false;
    if (scope.kind === 'all') return true;
    if (scope.kind === 'ip') return ip === scope.value;
    if (scope.kind === 'as') return remoteAs === Number(scope.value);
    return remoteAs !== this.config.asn;
  }

  refreshSessions(scope: BgpClearScope, directions: { readonly in: boolean; readonly out: boolean }): void {
    const matches = (ip: string, cfg: BgpNeighborCfg): boolean => this.covers(scope, ip, cfg.remoteAs);
    if (directions.in) this.engine?.requestRefresh(matches);
    if (directions.out) this.engine?.resendRoutes(matches);
    this.installRoutes();
  }

  isLosingInterface(): boolean { return this.losingInterface; }

  interfaceWentDown(iface: string): void {
    this.scheduleReadvertisement();
    if (!this.config.fastExternalFailover) return;
    this.losingInterface = true;
    const lost = this.engine?.losePeers((ip, cfg) => cfg.remoteAs !== this.config.asn && this.connectedPortToward(ip)?.name === iface) ?? [];
    this.losingInterface = false;
    if (lost.length > 0) this.installRoutes();
  }

  scheduleReadvertisement(): void {
    if (this.engine === null || this.readvertisementPending) return;
    this.readvertisementPending = true;
    queueMicrotask(() => {
      this.readvertisementPending = false;
      this.engine?.readvertise();
      this.nextHopsMoved();
    });
  }

  private reset(matches: (ip: string, remoteAs: number | undefined) => boolean): readonly string[] {
    const cleared = this.engine?.resetPeers((ip, cfg) => matches(ip, cfg.remoteAs)) ?? [];
    if (cleared.length > 0) this.installRoutes();
    return cleared;
  }

  getConfig(): BgpConfiguration { return this.config; }

  neighbours(): readonly ProtocolNeighborView[] {
    this.engine?.refreshFromCache();
    return this.engine?.getNeighbors() ?? [];
  }

  advertisedRoutes(peerIp: string): BgpAdvertisedRoutes | null {
    if (!this.config.neighbours.some(peer => peer.ip === peerIp)) return null;
    return {
      routerId: this.config.routerId.length > 0 ? this.config.routerId : '0.0.0.0',
      tableVersion: this.tableVersion(),
      routes: this.engine?.advertisedTo(peerIp) ?? [],
    };
  }

  routerId(): string { return this.config.routerId.length > 0 ? this.config.routerId : this.derivedRouterId(); }

  tableVersion(): number { return this.engine?.bgpTableCounts().version ?? 0; }

  tableActivity(): BgpTableActivity { return this.engine?.tableActivity() ?? NO_ACTIVITY; }

  pathTable(): readonly BgpPathRow[] { return this.engine?.pathTable() ?? []; }

  pathsFrom(peerIp: string, stage: 'accepted' | 'received'): readonly BgpPathRow[] | null {
    const peer = this.config.neighbours.find(candidate => candidate.ip === peerIp);
    if (peer === undefined) return null;
    return this.engine?.pathsFrom(peerIp, stage) ?? [];
  }

  keepsReceived(peerIp: string): boolean {
    return this.config.neighbours.some(peer => peer.ip === peerIp && peer.softReconfiguration === true);
  }

  peersReceiving(network: string, prefixLength: number): readonly string[] {
    return this.engine?.peersReceiving(network, prefixLength) ?? [];
  }

  summaryFacts(): BgpSummaryFacts {
    const live = new Map(this.neighbours().map(peer => [peer.address, peer]));
    const table = this.engine?.bgpTableCounts() ?? NO_TABLE_COUNTS;
    return {
      routerId: this.config.routerId.length > 0 ? this.config.routerId : '0.0.0.0',
      localAs: this.config.asn,
      tableVersion: table.version,
      asPathEntries: table.asPathEntries,
      communityEntries: table.communityEntries,
      neighbours: this.config.neighbours.map(peer => {
        const seen = live.get(peer.ip);
        return {
          address: peer.ip,
          remoteAs: peer.remoteAs,
          state: seen?.isUp ? 'Established' : (seen?.state ?? 'Idle'),
          isUp: seen?.isUp === true,
          uptimeSec: seen?.uptimeSec ?? 0,
          prefixesReceived: this.engine?.prefixesReceivedFrom(peer.ip) ?? 0,
          remoteRouterId: this.engine?.remoteRouterIdOf(peer.ip) ?? '',
          messages: this.engine?.messageCountsFor(peer.ip) ?? NO_MESSAGES,
          tableVersionSent: this.engine?.tableVersionSentTo(peer.ip) ?? 0,
          prefixesAnnounced: this.engine?.prefixesAnnouncedTo(peer.ip) ?? 0,
          prefixesInRib: this.engine?.prefixesSelectedFrom(peer.ip) ?? 0,
          routeMapIn: peer.routeMapIn || undefined,
          description: peer.description,
          holdTimeSec: peer.holdTimeSec ?? BGP_DEFAULT_HOLD_SEC,
          keepaliveSec: peer.keepaliveSec ?? BGP_DEFAULT_KEEPALIVE_SEC,
        };
      }),
    };
  }

  ipv6Table(): readonly BgpPathRow[] { return this.engine?.ipv6UnicastSpeaker()?.pathTable() ?? []; }

  ipv6TableVersion(): number { return this.engine?.ipv6UnicastSpeaker()?.tableVersion() ?? 0; }

  ipv6AnnouncedTo(peerIp: string): readonly { readonly network: string; readonly prefixLength: number }[] { return this.engine?.ipv6UnicastSpeaker()?.announcedTo(peerIp) ?? []; }

  private ipv6Held(): readonly IPv6RouteEntry[] {
    return this.deps.ipv6.dataPlane().getRoutingTableInternal().filter((route) => route.type !== 'bgp' && !route.prefix.isLinkLocal());
  }

  private originatedIpv6(): readonly Ipv6UnicastOrigin[] {
    const { networks, redistribute } = this.config.ipv6 ?? { networks: [], redistribute: [] };
    const held = this.ipv6Held();
    const stated = networks.flatMap(({ network, prefixLength, routeMap }): readonly Ipv6UnicastOrigin[] => {
      if (!held.some((route) => route.prefixLength === prefixLength && route.prefix.withScopeId(null).toString() === network)) return [];
      const decision = routeMap === undefined ? {} : this.judge(routeMap, { network, prefixLength });
      return decision === null ? [] : [{ network, prefixLength, origin: 'igp', decision }];
    });
    const injected = redistribute.flatMap(({ source, processId, match, metric, routeMap }) => (processId === undefined ? held.filter((route) => route.type === source)
      : this.deps.ipv6RoutesOfProcess(processId).filter((route) => !route.attached && match?.includes(route.routeType) !== false))
      .filter((route) => route.prefixLength > 0)
      .flatMap((route): readonly Ipv6UnicastOrigin[] => {
        const facts = ipv6RouteFacts(route);
        const decision = routeMap === undefined ? {} : this.judge(routeMap, facts);
        return decision === null ? [] : [{ network: facts.network, prefixLength: facts.prefixLength, origin: 'incomplete', decision: { ...decision, med: decision.med ?? metric } }];
      }));
    const named = new Set(stated.map(({ network, prefixLength }) => `${network}/${prefixLength}`));
    return [...stated, ...injected.filter(({ network, prefixLength }) => !named.has(`${network}/${prefixLength}`))];
  }

  private installIpv6(routes: readonly Ipv6LearnedPath[]): void {
    const dataPlane = this.deps.ipv6.dataPlane();
    const table = dataPlane.getRoutingTableInternal();
    const others = table.filter((route) => route.type !== 'bgp');
    if (routes.length === 0 && others.length === table.length) return;
    const learned = routes.flatMap((path): IPv6RouteEntry[] => {
      const towards = this.ipv6PathTo(path);
      const ad = this.config.distance?.[path.source === 'ibgp' ? 'internal' : 'external'] ?? (path.source === 'ibgp' ? INTERNAL_DISTANCE : EXTERNAL_DISTANCE);
      if (towards === undefined || ad >= UNTRUSTED_DISTANCE) return [];
      return [{ prefix: new IPv6Address(path.network), prefixLength: path.prefixLength, ...towards, type: 'bgp', ad, metric: path.med, installedAtMs: dataPlane.routeClockMs() }];
    });
    dataPlane.setRoutingTable([...others, ...learned]);
  }

  private ipv6PathTo({ nextHop, linkLocalNextHop, iface }: Ipv6LearnedPath): { readonly nextHop: IPv6Address; readonly iface: string } | undefined {
    if (nextHop === null) return undefined;
    const target = new IPv6Address(nextHop);
    const route = this.deps.ipv6.dataPlane().lookupRoute(target);
    if (route === null || route.type === 'bgp') return undefined;
    if (route.nextHop !== null) return { nextHop: route.nextHop, iface: route.iface };
    return { nextHop: linkLocalNextHop !== undefined && route.iface === iface ? new IPv6Address(linkLocalNextHop) : target, iface: route.iface };
  }

  private ipv6Link(neighborIp: string): { readonly localIp: string; readonly localIface: string; readonly linkLocalIp?: string; readonly attached: boolean } | null {
    const target = new IPv6Address(neighborIp);
    const path = this.deps.ipv6.dataPlane().resolvePath(target);
    const source = path === null ? null : selectIpv6SourceAddress(path.port, target);
    if (path === null || source === null) return null;
    return {
      localIp: source.withScopeId(null).toString(), localIface: path.iface, linkLocalIp: path.port.getLinkLocalIPv6()?.withScopeId(null).toString(), attached: path.nextHopIP.equals(target),
    };
  }

  private linkTo(neighborIp: string): Pick<BgpPeerLink, 'localIp' | 'localIface' | 'linkLocalIp'> | null {
    if (!isIpv6(neighborIp)) return this.egressToward(neighborIp);
    const link = this.ipv6Link(neighborIp);
    return link === null ? null : { localIp: link.localIp, localIface: link.localIface, ...(link.attached ? { linkLocalIp: link.linkLocalIp } : {}) };
  }

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    this.deps.listen((socket) => { this.accept(socket); });
  }

  private accept(socket: TcpSocket): void {
    const egress = this.linkTo(socket.remoteIp);
    if (!this.mayReach(socket.remoteIp)) { socket.close(); return; }
    this.engine?.acceptInbound({
      neighborIp: socket.remoteIp,
      localIp: egress?.localIp ?? socket.localIp,
      localIface: egress?.localIface ?? '',
      linkLocalIp: egress?.linkLocalIp,
      transport: bgpTransport(socket),
    });
    this.installRoutes();
  }

  private external(neighborIp: string): BgpNeighbour | undefined {
    const peer = this.config.neighbours.find((candidate) => candidate.ip === neighborIp);
    return peer === undefined || peer.remoteAs === this.config.asn ? undefined : peer;
  }

  private mayReach(neighborIp: string): boolean {
    const peer = this.external(neighborIp);
    if (isIpv6(neighborIp)) return peer?.connectedOnly !== true || this.ipv6Link(neighborIp)?.attached === true;
    if (peer?.connectedOnly === undefined || this.connectedPortToward(neighborIp) !== undefined) return true;
    return !peer.connectedOnly && this.deps.nextHopTowards(neighborIp)?.route?.mask !== '0.0.0.0';
  }

  private segmentShapeOf(neighborIp: string): TcpPeerShape {
    const hops = this.external(neighborIp)?.securityHops;
    return {
      ttl: this.hopLimitTo(neighborIp), ttlFloor: hops === undefined ? TtlFloor.NONE : TtlFloor.of(TimeToLive.MAX - hops),
      discoversPathMtu: this.config.neighbours.find(({ ip }) => ip === neighborIp)?.discoversPathMtu !== false,
    };
  }

  private hopLimitTo(neighborIp: string): TimeToLive | undefined {
    const peer = this.external(neighborIp);
    if (peer?.securityHops !== undefined) return new TimeToLive(TimeToLive.MAX);
    return peer?.connectedOnly === undefined ? undefined : new TimeToLive(peer.hopLimit ?? DIRECTLY_CONNECTED_TTL);
  }

  private dial(neighborIp: string): BgpPeerLink | null {
    const egress = this.linkTo(neighborIp);
    if (!egress || !this.mayReach(neighborIp)) return null;

    const socket = this.deps.tcp().connect(neighborIp, BGP_PORT, this.segmentShapeOf(neighborIp));
    if (!socket || socket.state !== 'established') { socket?.close(); return null; }

    return {
      neighborIp,
      ...egress,
      transport: bgpTransport(socket),
    };
  }

  private ribRoutes(): Array<{ network: IPAddress; mask: SubnetMask; type: string }> {
    return this.deps.selectedRoutes().map(route => ({
      network: new IPAddress(route.network), mask: new SubnetMask(route.mask),
      type: route.kind === 'default' ? 'static' : route.protocol ?? route.kind,
    }));
  }

  private redistributions(config: BgpConfiguration): BgpRedistribution[] {
    return config.redistribute.flatMap(entry => {
      const source = BGP_REDISTRIBUTED_SOURCES.find(candidate => candidate === entry.source);
      if (source === undefined) return [];
      const name = entry.routeMap;
      const accepts = (network: string, prefixLength: number): boolean => {
        if (prefixLength === 0 && config.originatesDefault === false) return false;
        if (entry.distributeOut?.permits(network, SubnetMask.fromCIDR(prefixLength).toString()) === false) return false;
        if (entry.processId !== undefined && !redistributableRoutes(entry, this.deps)
          .some((route) => route.network === network && maskPrefixLength(route.mask) === prefixLength)) return false;
        if (name === undefined) return true;
        return redistributableRoutes({ source }, this.deps)
          .some((route) => route.network === network && maskPrefixLength(route.mask) === prefixLength && this.deps.judgeRoute(name, route) !== null);
      };
      const decide = (network: string, mask: string): BgpRouteDecision => {
        const route = name === undefined ? undefined : redistributableRoutes({ source }, this.deps).find((held) => held.network === network && held.mask === mask);
        const applied = route === undefined ? null : this.deps.judgeRoute(name!, route);
        return { ...decisionOf(applied ?? {}), med: applied?.cost ?? entry.metric };
      };
      return [{ source, accepts, decisionOf: decide }];
    });
  }

  private connectedNetworks(): ConnectedNetwork[] {
    const ports = this.deps.ports();
    const found: ConnectedNetwork[] = [];
    for (const route of this.deps.connectedRoutes()) {
      const port = ports.find(entry => entry.name === route.iface);
      if (!port) continue;
      found.push({
        network: new IPAddress(route.network),
        mask: new SubnetMask(route.mask),
        iface: route.iface,
        localIp: new IPAddress(port.ip),
      });
    }
    return found;
  }

  private egressToward(ip: string): { localIp: string; localIface: string } | null {
    const port = this.connectedPortToward(ip);
    if (port !== undefined) return { localIp: port.ip, localIface: port.name };
    return tryIpToUint32(ip) === null ? null : this.deps.egressToward?.(ip) ?? null;
  }

  private connectedPortToward(ip: string): { readonly name: string; readonly ip: string } | undefined {
    const target = tryIpToUint32(ip);
    if (target === null) return undefined;
    return this.deps.ports().find(port => {
      const local = tryIpToUint32(port.ip);
      if (local === null) return false;
      const mask = prefixLengthToMaskUint32(new SubnetMask(port.mask).toCIDR());
      return ((local & mask) >>> 0) === ((target & mask) >>> 0);
    });
  }

  nextHopsMoved(): void { if (this.config.honoursNextHop === true && this.engine !== null) this.installRoutes(); }

  private pathTo(route: RibRoute): { readonly nextHop?: string; readonly iface: string } {
    const nextHop = route.nextHop?.toString();
    const hop = this.config.honoursNextHop !== true || nextHop === undefined ? undefined : this.deps.nextHopTowards(nextHop);
    return hop === undefined ? { nextHop, iface: route.iface } : { nextHop: hop.nextHop, iface: hop.iface };
  }

  private installRoutes(): void {
    this.deps.replaceRoutes((this.engine?.getContributedRoutes() ?? []).map((route) => ({
      routeType: route.learnedBy,
      network: route.network.toString(),
      mask: route.mask.toString(),
      ...this.pathTo(route),
      distance: this.config.distance?.[route.learnedBy === 'ibgp' ? 'internal' : 'external'] ?? route.adminDistance,
      metric: route.metric,
    })).filter((route) => route.distance < UNTRUSTED_DISTANCE));
  }

  private derivedRouterId(): string {
    let best = 0;
    let chosen = '0.0.0.1';
    for (const port of this.deps.ports()) {
      const value = ipToUint32(port.ip);
      if (value > best) { best = value; chosen = port.ip; }
    }
    return chosen;
  }
}
