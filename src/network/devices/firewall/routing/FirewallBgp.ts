import { IPAddress, SubnetMask } from '../../../core/types';
import { ipToUint32, tryIpToUint32, prefixLengthToMaskUint32 } from '../../../core/ip';
import { BGPEngine, BGP_REDISTRIBUTED_SOURCES, type BgpPeerLink, type BgpNeighborCfg, type BgpNetworkStmt, type BgpPathRow, type BgpTableActivity, type BgpRouteDecision, type BgpRedistribution } from '../../../bgp/BGPEngine';
import { BGP_DEFAULT_HOLD_SEC, BGP_DEFAULT_KEEPALIVE_SEC } from '../../../bgp/messages';
import { BGP_PORT, CEASE_SUBCODE } from '../../../bgp/messages';
import { BGP_DEFAULT_LOCAL_PREF } from '../../../bgp/bestPath';
import type { IpPrefixListStore } from '../../router/policy/IpPrefixList';
import type { CommunityListStore } from '../../router/policy/CommunityList';
import type { AsPathListStore } from '../../router/policy/AsPathList';
import type { RoutePolicyStore } from '../../router/policy/RoutePolicy';
import { bgpTransport } from '../../../bgp/bgpTransport';
import type { TcpSocket, TcpStack } from '../../../tcp/TcpStack';
import type { IEventBus } from '../../../../events/EventBus';
import type { ProtocolNeighborView } from '../../../routing/types';
import type { ConnectedNetwork } from '../../../routing/RoutingPeerLocator';
import {
  BGP_DEFAULTS, type BgpConfiguration, type BgpSummaryFacts, type BgpAdvertisedRoutes,
} from './DynamicRoutingTypes';
import type { RoutingPortFacts } from './FirewallRouting';
import { maskPrefixLength } from './AccessList';
import { redistributableRoutes, type RedistributionDeps, type RouteMapJudge } from './redistribution';

export interface FirewallBgpDeps extends RedistributionDeps {
  readonly deviceId: string;
  readonly bus: () => IEventBus;
  readonly tcp: () => TcpStack;
  readonly egressToward?: (ip: string) => { localIp: string; localIface: string } | null;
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
}

const UNTRUSTED_DISTANCE = 255;

export const AS_NUMBER_MAX = 4294967295;

export interface BgpClearScope {
  readonly kind: 'all' | 'ip' | 'as' | 'external';
  readonly value?: string;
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
      this.deps.removeRoutes();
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

    this.engine = engine;
    this.listen();
    engine.enable(this.engineConfig(config));
    this.installRoutes();
    return undefined;
  }

  powerLost(): void {
    this.engine?.disable(CEASE_SUBCODE.ADMINISTRATIVE_SHUTDOWN);
    this.engine = null;
    this.heldDown.clear();
    this.deps.removeRoutes();
  }

  boot(): void { this.apply(this.config); }

  private reconfigure(
    engine: BGPEngine, previous: BgpConfiguration, config: BgpConfiguration,
  ): void {
    const avant = new Map(previous.neighbours.map(peer => [peer.ip, peer]));
    engine.enable(this.engineConfig(config));
    const now = new Map(config.neighbours.map(peer => [peer.ip, peer]));
    engine.resetPeers((ip, cfg) => {
      const ancien = avant.get(ip);
      const courant = now.get(ip);
      return ancien !== undefined && (ancien.remoteAs !== cfg.remoteAs
        || ancien.prefixListIn !== courant?.prefixListIn || ancien.prefixListOut !== courant?.prefixListOut
        || ancien.routeMapIn !== courant?.routeMapIn || ancien.routeMapOut !== courant?.routeMapOut);
    });
    this.installRoutes();
  }

  private engineConfig(config: BgpConfiguration): {
    asn: number; routerId: string;
    networks: BgpNetworkStmt[];
    neighbors: Map<string, BgpNeighborCfg>;
    defaultLocalPref: number;
    gracefulRestart?: BgpConfiguration['gracefulRestart'];
    dampening?: BgpConfiguration['dampening'];
    redistribute: BgpRedistribution[];
  } {
    return {
      ...(config.dampening ? { dampening: config.dampening } : {}),
      ...(config.gracefulRestart ? { gracefulRestart: config.gracefulRestart } : {}),
      asn: config.asn,
      routerId: config.routerId.length > 0 ? config.routerId : this.derivedRouterId(),
      networks: config.networks.map(network => ({
        network: network.prefix, mask: network.mask, importCheck: network.importCheck,
      })),
      neighbors: new Map(config.neighbours.map(peer => [peer.ip, {
        ip: peer.ip, remoteAs: peer.remoteAs, activated: true, weight: peer.weight,
        shutdown: peer.shutdown === true || peer.activated === false || this.heldDown.has(peer.ip),
        holdTimeSec: peer.holdTimeSec, keepaliveSec: peer.keepaliveSec, minHoldTimeSec: peer.minHoldTimeSec, keepsReceived: peer.softReconfiguration,
        ...this.filtersOf(peer),
      }])),
      defaultLocalPref: config.defaultLocalPreference ?? BGP_DEFAULT_LOCAL_PREF,
      redistribute: this.redistributions(config),
    };
  }

  private filtersOf(peer: BgpConfiguration['neighbours'][number]): Pick<BgpNeighborCfg, 'inboundPolicy' | 'outboundPolicy'> {
    const policy = (list: string | undefined, map: string | undefined) => (network: string, prefixLength: number, asPath: readonly number[], communities: readonly string[]): BgpRouteDecision | null => {
      if (list !== undefined && this.deps.prefixLists().get(list)?.evaluate(network, prefixLength) !== 'permit') return null;
      if (map === undefined) return {};
      const verdict = this.deps.routePolicies().get(map)?.evaluate({ network, prefixLength, asPath, communities }, this.deps.prefixLists(), this.deps.asPathLists(), this.deps.communityLists());
      if (verdict === undefined || verdict.action === 'deny') return null;
      return {
        localPref: verdict.apply?.localPreference, weight: verdict.apply?.weight, med: verdict.apply?.cost,
        communities: verdict.apply?.communities, communityAdditive: verdict.apply?.communityAdditive,
        asPathEdit: verdict.apply?.asPathEdit,
      };
    };
    return {
      ...(peer.prefixListIn || peer.routeMapIn ? { inboundPolicy: policy(peer.prefixListIn || undefined, peer.routeMapIn || undefined) } : {}),
      ...(peer.prefixListOut || peer.routeMapOut ? { outboundPolicy: policy(peer.prefixListOut || undefined, peer.routeMapOut || undefined) } : {}),
    };
  }

  getEngine(): BGPEngine | null { return this.engine; }

  clearSessions(scope: BgpClearScope): readonly string[] {
    return this.reset((ip, remoteAs) => {
      if (scope.kind === 'all') return true;
      if (scope.kind === 'ip') return ip === scope.value;
      if (scope.kind === 'as') return remoteAs === Number(scope.value);
      return remoteAs !== this.config.asn;
    });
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

  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    this.deps.listen((socket) => { this.accept(socket); });
  }

  private accept(socket: TcpSocket): void {
    const egress = this.egressToward(socket.remoteIp);
    this.engine?.acceptInbound({
      neighborIp: socket.remoteIp,
      localIp: egress?.localIp ?? socket.localIp,
      localIface: egress?.localIface ?? '',
      transport: bgpTransport(socket),
    });
    this.installRoutes();
  }

  private dial(neighborIp: string): BgpPeerLink | null {
    const egress = this.egressToward(neighborIp);
    if (!egress) return null;

    const socket = this.deps.tcp().connect(neighborIp, BGP_PORT);
    if (!socket || socket.state !== 'established') { socket?.close(); return null; }

    return {
      neighborIp,
      localIp: egress.localIp,
      localIface: egress.localIface,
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
        if (entry.processId !== undefined && !redistributableRoutes(entry, this.deps)
          .some((route) => route.network === network && maskPrefixLength(route.mask) === prefixLength)) return false;
        if (name === undefined) return true;
        if (this.deps.routePolicies().get(name) === undefined) return true;
        return redistributableRoutes({ source }, this.deps)
          .some((route) => route.network === network && maskPrefixLength(route.mask) === prefixLength && this.deps.judgeRoute(name, route) !== null);
      };
      const medOf = (network: string, mask: string): number | undefined => {
        if (name === undefined) return entry.metric;
        const route = redistributableRoutes({ source }, this.deps).find((held) => held.network === network && held.mask === mask);
        return route === undefined ? entry.metric : this.deps.judgeRoute(name, route)?.cost ?? entry.metric;
      };
      return [{ source, accepts, medOf }];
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

  private installRoutes(): void {
    this.deps.replaceRoutes((this.engine?.getContributedRoutes() ?? []).map((route) => ({
      routeType: route.learnedBy,
      network: route.network.toString(),
      mask: route.mask.toString(),
      nextHop: route.nextHop?.toString(),
      iface: route.iface,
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
