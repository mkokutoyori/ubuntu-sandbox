import { deadTimeOf, ospfNeighborRole } from './ospfNeighborRole';
import {
  CONTROL_PROCESSOR_SWITCH, SOFTWARE_RESTART, applyRestartSettings, gracefulRestartOf, restartsGracefully,
} from './ospfRestart';
import type { RoutePolicyApply } from '../../router/policy/RoutePolicy';
import { aggregateExternalRoutes, coversIpv4Route, lowestMetric, type ExternalSummary } from '../../../ospf/ExternalSummary';
import type {
  OspfArea, OspfConfiguration, OspfDatabaseFacts, OspfInterfaceFacts, OspfInterfaceSettings, OspfLsaFacts,
  OspfNeighborFacts, OspfStatusAreaFacts, OspfStatusFacts,
} from './DynamicRoutingTypes';
import { OSPF_DEFAULTS } from './DynamicRoutingTypes';
import { ETHERTYPE_IPV4, IPAddress, IP_PROTO_OSPF, MACAddress, createIPv4Packet } from '../../../core/types';
import { classfulMask, ipv4MulticastToMac } from '../../../core/ip';
import { ospfWireLength } from '../../../ospf/OspfWire';
import { OSPFEngine, type RedistributedRoute } from '../../../ospf/OSPFEngine';
import { electRouterId } from '../../../routing/RouterIdElection';
import {
  OSPF_VIRTUAL_LINK_TTL, OSPF_DEFAULT_DEAD_INTERVAL, OSPF_DEFAULT_HELLO_INTERVAL, OSPF_DEFAULT_RETRANSMIT_INTERVAL, OSPF_DEFAULT_TRANSMIT_DELAY,
  areasEqual, type ExternalLSA, type LSA, type OSPFAreaType, type OSPFNetworkType, type OSPFPacket, type OSPFRouteEntry,
  type RouterLSA, type SummaryLSA,
} from '../../../ospf/types';
import { redistributableRoutes, routeOrigin, type RouteMapJudge } from './redistribution';
import type { FirewallRoutingDeps, LearnedRoute } from './FirewallRouting';

const OSPF_DISTANCE = 110;
const NSSA_DEFAULT_METRIC = 1;

const isDefaultRoute = (route: { readonly network: string; readonly mask: string }): boolean =>
  route.network === '0.0.0.0' && route.mask === '0.0.0.0';

function authTypeOf(mode: string | undefined): number {
  if (mode === 'message-digest') return 2;
  if (mode === 'text') return 1;
  return 0;
}

export interface FirewallOspfDeps extends Pick<FirewallRoutingDeps,
  'deviceId' | 'bus' | 'ports' | 'selectedRoutes' | 'sendFrame' | 'resolvedMac' | 'ensureBfdSession' | 'sendArpAware' | 'nextHopTowards'> {
  readonly processId: number;
  readonly judgeRoute: RouteMapJudge;
  readonly inboundFilterPermits: (name: string, network: string, mask: string) => boolean;
  readonly prefixListPermits: (name: string, network: string, mask: string) => boolean;
  readonly routesOfProcess: (processId: number) => readonly LearnedRoute[];
  readonly routesChanged: () => void;
}

export class FirewallOspf {
  private engine: OSPFEngine | null = null;
  private config: OspfConfiguration = OSPF_DEFAULTS;
  private redistributes = false;
  private routerIdInForce = '';
  private readonly declaredLinks = new Map<string, string>();
  private aggregated: ReadonlyMap<ExternalSummary, RedistributedRoute | null> = new Map();

  constructor(private readonly deps: FirewallOspfDeps) {}

  getEngine(): OSPFEngine | null { return this.engine; }

  getConfiguration(): OspfConfiguration { return this.config; }

  apply(config: OspfConfiguration): string | undefined {
    const previous = this.config;
    this.config = config;
    if (!config.enabled) { this.stop(); return undefined; }
    if (config.routerId === '0.0.0.0') {
      return 'a router ID of 0.0.0.0 is invalid (RFC 2328 §C.1).';
    }
    if (this.engine === null) this.start(config);
    else this.reconfigure(this.engine, previous, config);
    if (!sameDistances(previous.distance, config.distance)) this.deps.routesChanged();
    this.activateInterfaces();
    this.refreshRedistribution();
    return undefined;
  }

  private start(config: OspfConfiguration): void {
    const engine = new OSPFEngine(this.deps.processId);
    engine.setDeviceId(this.deps.deviceId);
    engine.setEventBus(this.deps.bus());
    engine.setSendCallback((iface, packet, destIP, virtualSource) => { this.emit(iface, packet, destIP, virtualSource); });
    engine.routingTableSync?.onRoutes(() => { this.deps.routesChanged(); });
    this.engine = engine;
    this.redistributes = false;
    this.applySettings(engine, config);
    for (const area of config.areas) this.declareArea(engine, area.id, undefined, area);
    for (const network of config.networks) {
      engine.addNetwork(network.prefix, wildcardOf(network.mask), network.area);
    }
    this.routerIdInForce = config.routerId || this.electedRouterId();
    engine.setRouterId(this.routerIdInForce);
    engine.startLSAgeTimer();
  }

  private applySettings(engine: OSPFEngine, config: OspfConfiguration): void {
    engine.setReferenceBandwidth(config.referenceBandwidthMbit);
    engine.setAbrRequiresBackbone(config.abrType === 'cisco' || config.abrType === 'ibm');
    this.filterSummaries(engine);
    engine.setOpaqueCapability(restartsGracefully(config.restart));
    applyRestartSettings(engine, config.restart);
    if (config.spfThrottle !== undefined) {
      const { delaySec, holdSec } = config.spfThrottle;
      engine.setThrottleSPF(delaySec * 1000, holdSec * 1000, holdSec * 1000);
    }
    const { pacing } = config;
    if (pacing === undefined) return;
    engine.setLsaPacing(pacing.arrivalMs, pacing.lsaThrottle, pacing);
    if (pacing.spfThrottle !== undefined) engine.setThrottleSPF(pacing.spfThrottle.initial, pacing.spfThrottle.hold, pacing.spfThrottle.max);
  }

  private reconfigure(engine: OSPFEngine, previous: OspfConfiguration, config: OspfConfiguration): void {
    this.applySettings(engine, config);
    const areaIds = new Set([...previous.areas, ...config.areas].map((area) => area.id));
    for (const id of areaIds) {
      const named = (areas: OspfConfiguration['areas']) => areas.find((entry) => entry.id === id);
      this.declareArea(engine, id, named(previous.areas), named(config.areas));
    }
    if (JSON.stringify(previous.areas) !== JSON.stringify(config.areas)) engine.scheduleSPF();
    for (const held of [...engine.getConfig().networks]) {
      if (!config.networks.some((network) => network.prefix === held.network
        && wildcardOf(network.mask) === held.wildcard && areasEqual(network.area, held.areaId))) {
        engine.removeNetwork(held.network, held.wildcard, held.areaId);
      }
    }
    for (const network of config.networks) engine.addNetwork(network.prefix, wildcardOf(network.mask), network.area);
    this.withdrawUncoveredInterfaces(engine);
    for (const name of [...engine.getConfig().passiveInterfaces]) {
      if (!config.passiveInterfaces.includes(name)) engine.removePassiveInterface(name);
    }
    this.settleRouterId(engine, config);
  }

  private declareArea(engine: OSPFEngine, id: string, previous: OspfArea | undefined, area: OspfArea | undefined): void {
    engine.changeAreaType(id, engineAreaType(area?.type ?? 'regular'));
    engine.setAreaDefaultCost(id, area?.defaultCost);
    if (area?.nssa !== undefined) {
      const { noSummary, redistributes, originatesDefault } = area.nssa;
      engine.configureNSSA(id, {
        noSummary, redistributes, defaultInfoOriginate: originatesDefault !== undefined,
        defaultMetric: originatesDefault?.metric ?? NSSA_DEFAULT_METRIC, defaultMetricType: originatesDefault?.metricType ?? 2,
      });
    }
    for (const range of previous?.ranges ?? []) engine.removeAreaRange(id, range.prefix, range.mask);
    for (const range of area?.ranges ?? []) engine.addAreaRange(id, range.prefix, range.mask, range.advertise);
  }

  private declareVirtualLinks(engine: OSPFEngine): void {
    const wanted = new Map(this.config.areas.flatMap((area) => (area.virtualLinks ?? []).map((link) => [link.peer, { area: area.id, link }] as const)));
    for (const [peer, held] of [...engine.getVirtualLinks()]) {
      const asked = wanted.get(peer);
      if (asked === undefined || !areasEqual(asked.area, held.transitAreaId) || this.declaredLinks.get(peer) !== JSON.stringify(asked.link)) engine.removeVirtualLink(peer);
    }
    for (const [peer, { area, link }] of wanted) {
      const transit = [...engine.getConfig().areas.values()].find((candidate) => areasEqual(candidate.areaId, area));
      if (engine.getVirtualLinks().has(peer) || transit?.type !== 'normal' || engine.interfacesInArea(area) === 0) continue;
      this.declaredLinks.set(peer, JSON.stringify(link));
      engine.addVirtualLink(transit.areaId, peer, {
        helloInterval: link.helloIntervalSec, deadInterval: link.deadIntervalSec,
        retransmitInterval: link.retransmitIntervalSec, transmitDelay: link.transmitDelaySec, ...authenticationOf(link),
      });
      engine.scheduleSPF();
    }
  }

  private filterSummaries(engine: OSPFEngine): void {
    const filters = this.config.areas.filter((area) => area.prefixFilters !== undefined);
    engine.setSummaryFilter(filters.length === 0 ? null : (areaId, direction, route) => {
      const name = filters.find((area) => areasEqual(area.id, areaId))?.prefixFilters?.[direction];
      return name === undefined || this.deps.prefixListPermits(name, route.network, route.mask);
    });
  }

  refreshPolicies(): void {
    if (this.config.areas.some((area) => area.prefixFilters !== undefined)) this.engine?.scheduleSPF();
  }

  private settleRouterId(engine: OSPFEngine, config: OspfConfiguration): void {
    const wanted = config.routerId || (engine.getInterfaces().size === 0 ? this.electedRouterId() : this.routerIdInForce);
    if (wanted === engine.getRouterId()) return;
    if (config.routerIdWaitsForRestart === true && engine.getNeighborCount() > 0) return;
    this.routerIdInForce = wanted;
    if (engine.getInterfaces().size === 0) engine.setRouterId(wanted);
    else engine.restart(null, wanted);
  }

  private withdrawUncoveredInterfaces(engine: OSPFEngine): void {
    const covered = new Set(engine.matchInterfaces([...this.deps.ports()]).map((matched) => matched.name));
    for (const name of [...engine.getInterfaces().keys()]) {
      if (!covered.has(name)) engine.removeInterface(name);
    }
  }

  stop(): void {
    this.engine?.shutdown();
    this.engine = null;
    this.deps.routesChanged();
  }

  boot(): void { this.apply(this.config); }

  clear(): boolean {
    if (this.engine === null) return false;
    this.routerIdInForce = this.config.routerId || this.electedRouterId();
    this.engine.restart(null, this.routerIdInForce);
    return true;
  }

  restartSoftware(): void { this.engine?.restart(gracefulRestartOf(this.config.restart, SOFTWARE_RESTART)); }

  resumeAfterTakeover(): void { this.engine?.restart(gracefulRestartOf(this.config.restart, CONTROL_PROCESSOR_SWITCH)); }

  receive(iface: string, source: string, packet: OSPFPacket): void { this.engine?.processPacket(iface, source, packet); }

  learnedRoutes(): readonly LearnedRoute[] {
    if (this.engine === null) return [];
    this.provisionBfd(this.engine);
    const named = this.config.distributeListIn;
    return this.engine.getRoutes()
      .filter((route) => !named || this.deps.inboundFilterPermits(named, route.network, route.mask))
      .map((route) => ({
        network: route.network,
        mask: route.mask,
        nextHop: route.nextHop,
        iface: route.iface,
        distance: this.distanceOf(route),
        metric: route.cost,
        source: 'ospf' as const,
        routeType: route.routeType,
      }));
  }

  private distanceOf(route: OSPFRouteEntry): number {
    const { distance } = this.config;
    if (route.routeType === 'intra-area') return distance?.intraArea ?? OSPF_DISTANCE;
    if (route.routeType === 'inter-area') return distance?.interArea ?? OSPF_DISTANCE;
    return distance?.external ?? OSPF_DISTANCE;
  }

  redistributesFrom(source: string): boolean {
    return this.engine !== null && this.config.redistribute.some((entry) => entry.source === source);
  }

  redistributesFromProcess(processId: number): boolean {
    return this.engine !== null && this.config.redistribute.some((entry) => entry.source === 'ospf' && entry.processId === processId);
  }

  refreshRedistribution(): void {
    const { redistribute, defaultInformation, defaultMetric, defaultRoute, summaries } = this.config;
    if (this.engine === null || (redistribute.length === 0 && defaultInformation === 'disable' && !this.redistributes)) return;
    this.redistributes = redistribute.length > 0 || defaultInformation !== 'disable';

    const chosen: RedistributedRoute[] = redistribute
      .filter((entry) => entry.source !== 'ospf' || (entry.processId !== undefined && entry.processId !== this.deps.processId))
      .flatMap((entry) => redistributableRoutes(entry, this.deps)
      .filter((route) => !isDefaultRoute(route) && (entry.classfulOnly !== true || classfulMask(route.network) === route.mask))
      .flatMap((route) => {
        const applied = entry.routeMap === undefined ? {} : this.deps.judgeRoute(entry.routeMap, route);
        if (applied === null) return [];
        return [{
          network: route.network, mask: route.mask, metric: applied.cost ?? (entry.metric || defaultMetric), metricType: metricTypeOf(applied) ?? entry.metricType,
          ...(entry.tag === undefined ? {} : { tag: entry.tag }),
        }];
      }));
    const { routes: advertised, components } = aggregateExternalRoutes(chosen, summaries ?? [], { covers: coversIpv4Route, metricOf: lowestMetric });
    this.aggregated = components;
    const origination = defaultInformation === 'disable' ? null : this.judgeDefaultRoute(defaultInformation === 'always', defaultRoute?.routeMap);
    if (origination !== null) {
      advertised.push({
        network: '0.0.0.0', mask: '0.0.0.0', metric: origination.cost ?? defaultRoute?.metric ?? defaultMetric,
        metricType: metricTypeOf(origination) ?? defaultRoute?.metricType ?? 2,
      });
    }
    this.engine.replaceRedistributedRoutes(advertised);
  }

  externalSummaries(): ReadonlyMap<ExternalSummary, RedistributedRoute | null> { return this.aggregated; }

  private judgeDefaultRoute(always: boolean, routeMap: string | undefined): RoutePolicyApply | null {
    if (routeMap === undefined) return always || this.knowsDefaultRoute() ? {} : null;
    for (const route of this.deps.selectedRoutes()) {
      const applied = routeOrigin(route) === 'ospf' ? null : this.deps.judgeRoute(routeMap, route);
      if (applied !== null) return applied;
    }
    return null;
  }

  clearCounters(): void {
    this.engine?.resetPacketStats();
    for (const neighbor of this.engine?.getNeighbors() ?? []) neighbor.stateChanges = 0;
  }

  private knowsDefaultRoute(): boolean {
    return this.deps.selectedRoutes().some((route) => isDefaultRoute(route) && routeOrigin(route) !== 'ospf');
  }

  linkChanged(iface: string, up: boolean): void {
    const known = this.engine?.getInterface(iface);
    if (!known) return;
    if (!up) this.engine!.deactivateInterface(iface);
    else if (known.state === 'Down') this.engine!.interfaceUp(iface);
  }

  refreshInterfaces(): void {
    if (this.engine !== null) {
      this.withdrawUncoveredInterfaces(this.engine);
      this.settleRouterId(this.engine, this.config);
    }
    this.activateInterfaces();
    this.refreshRedistribution();
  }

  private activateInterfaces(): void {
    const engine = this.engine;
    if (engine === null) return;

    const ports = this.deps.ports();
    let reweighed = false;
    for (const matched of engine.matchInterfaces([...ports])) {
      const settings = this.config.interfaces.find((entry) => entry.iface === matched.name);
      const loopback = ports.some((port) => port.name === matched.name && port.loopback);
      const known = engine.getInterface(matched.name);
      if (known?.costExplicit === true && wantedCost(settings) === undefined) engine.resetInterfaceCost(matched.name);
      const costBefore = known?.cost;
      const retimed = known !== undefined && settings !== undefined && !loopback && known.helloInterval !== settings.helloIntervalSec;
      engine.activateInterface(
        matched.name, matched.ip, matched.mask, matched.areaId,
        loopback ? { networkType: 'loopback', cost: wantedCost(settings) } : { ...timersOf(settings), ...authenticationOf(settings) });
      if (retimed) engine.rearmHello(matched.name);
      if (costBefore !== undefined && costBefore !== known?.cost) reweighed = true;
      if (this.config.passiveInterfaces.includes(matched.name) && !engine.isPassiveInterface(matched.name)) {
        engine.setPassiveInterface(matched.name);
      }
      if (engine.getInterface(matched.name)?.state !== 'Down' && ports.some((port) => port.name === matched.name && !port.up)) {
        engine.deactivateInterface(matched.name);
      }
    }
    if (reweighed) engine.originateEverything();
    this.declareVirtualLinks(engine);
  }

  neighbors(): readonly OspfNeighborFacts[] {
    const engine = this.engine;
    if (!engine) return [];
    return [...engine.getInterfaces()].flatMap(([name, iface]) => [...iface.neighbors.values()].map((neighbour) => ({
      routerId: neighbour.routerId,
      priority: neighbour.priority,
      state: neighbour.state,
      role: ospfNeighborRole(iface, neighbour.ipAddress),
      ...deadTimeOf(iface, neighbour, engine.now()),
      address: neighbour.ipAddress,
      iface: name,
    })));
  }

  database(): OspfDatabaseFacts | null {
    const engine = this.engine;
    if (!engine) return null;

    const lsdb = engine.getLSDB();
    const areas = [...lsdb.areas.entries()].map(([areaId, entries]) => ({
      areaId,
      lsas: [...entries.values()].map(lsaFacts),
    }));
    return {
      routerId: engine.getRouterId(),
      areas,
      external: [...lsdb.external.values()].map(lsaFacts),
    };
  }

  status(): OspfStatusFacts | null {
    const engine = this.engine;
    if (!engine) return null;

    const lsdb = engine.getLSDB();
    const externals = [...lsdb.external.values()];
    const areas: OspfStatusAreaFacts[] = [];

    for (const [areaId, area] of engine.getConfig().areas) {
      const interfaces = [...engine.getInterfaces().values()]
        .filter(iface => iface.areaId === areaId);
      const lsas = [...(lsdb.areas.get(areaId)?.values() ?? [])];
      areas.push({
        areaId,
        interfaceCount: interfaces.length,
        activeInterfaceCount: interfaces.filter(iface => iface.state !== 'Down').length,
        fullyAdjacentNeighbors: interfaces.reduce((total, iface) => total
          + [...(iface.neighbors ?? new Map()).values()]
            .filter(neighbour => neighbour.state === 'Full').length, 0),
        authenticated: area.authentication !== undefined && area.authentication !== 'null',
        spfRuns: engine.getSpfRunCountForArea(areaId),
        lsaCount: lsas.length,
        lsaChecksumSum: lsas.reduce((total, lsa) => total + lsa.checksum, 0),
      });
    }

    return {
      routerId: engine.getRouterId(),
      externalLsaCount: externals.length,
      externalLsaChecksumSum: externals.reduce((total, lsa) => total + lsa.checksum, 0),
      nonDefaultExternalLsaCount:
        externals.filter(lsa => lsa.linkStateId !== '0.0.0.0').length,
      lsaOriginated: engine.getLsaOriginatedCount(),
      lsaReceived: engine.getLsaReceivedCount(),
      msSinceLastSpf: engine.msSinceLastSpf(),
      gracefulRestart: restartsGracefully(this.config.restart),
      areas,
    };
  }

  interfaces(): readonly OspfInterfaceFacts[] {
    const engine = this.engine;
    if (!engine) return Object.freeze([]);

    const out: OspfInterfaceFacts[] = [];
    let ifindex = 1;
    for (const [name, iface] of engine.getInterfaces()) {
      const neighbours = [...(iface.neighbors ?? new Map()).values()];
      out.push({
        name,
        up: iface.state !== 'Down',
        ifindex: ifindex++,
        mtu: 1500,
        bandwidthMbit: 1000,
        enabled: true,
        address: iface.ipAddress,
        prefixLength: maskLength(iface.mask),
        broadcast: broadcastOf(iface.ipAddress, iface.mask),
        areaId: iface.areaId,
        routerId: engine.getRouterId(),
        networkType: NETWORK_TYPE_LABELS[iface.networkType],
        cost: iface.cost,
        transmitDelay: iface.transmitDelay,
        state: iface.state === 'PointToPoint' ? 'Point-To-Point' : iface.state,
        priority: iface.priority,
        drRouterId: routerIdAt(neighbours, iface.dr, engine.getRouterId(), iface.ipAddress),
        drAddress: iface.dr === '0.0.0.0' ? undefined : iface.dr,
        bdrRouterId: routerIdAt(neighbours, iface.bdr, engine.getRouterId(), iface.ipAddress),
        bdrAddress: iface.bdr === '0.0.0.0' ? undefined : iface.bdr,
        helloInterval: iface.helloInterval,
        deadInterval: iface.deadInterval,
        retransmitInterval: iface.retransmitInterval,
        passive: iface.passive === true,
        neighbourCount: neighbours.length,
        adjacentCount: neighbours.filter(n => n.state === 'Full').length,
      });
    }
    return out;
  }

  private bfdWanted(iface: string): boolean {
    const setting = this.config.interfaces.find(entry => entry.iface === iface)?.bfd ?? 'global';
    return setting === 'enable' || (setting === 'global' && this.config.bfd === true);
  }

  private provisionBfd(engine: OSPFEngine): void {
    for (const [name, iface] of engine.getInterfaces()) {
      if (!this.bfdWanted(name)) continue;
      for (const neighbor of iface.neighbors.values()) {
        if (neighbor.state === 'Full') this.deps.ensureBfdSession(name, neighbor.ipAddress);
      }
    }
  }

  onBfdSessionDown(iface: string, neighborIp: string): void {
    if (!this.engine || !this.bfdWanted(iface)) return;
    const ospfIface = this.engine.getInterface(iface);
    const neighbor = [...(ospfIface?.neighbors.values() ?? [])].find(entry => entry.ipAddress === neighborIp);
    if (ospfIface && neighbor) this.engine.neighborEvent(ospfIface, neighbor, 'KillNbr');
  }

  private emit(iface: string, packet: OSPFPacket, destIP: string, virtualSource?: string): void {
    const port = this.deps.ports().find(entry => entry.name === iface);
    if (!port) return;

    const crossesTransit = virtualSource !== undefined;
    const ipPacket = createIPv4Packet(
      new IPAddress(virtualSource ?? port.ip), new IPAddress(destIP), IP_PROTO_OSPF, crossesTransit ? OSPF_VIRTUAL_LINK_TTL : 1, packet, ospfWireLength(packet));
    const reachesStaticNeighbor = this.config.interfaces.some((entry) => entry.iface === iface && entry.staticNeighbors !== undefined);
    if (crossesTransit || reachesStaticNeighbor) {
      const hop = this.deps.nextHopTowards(destIP);
      if (hop !== undefined) this.deps.sendArpAware(hop.iface, ipPacket, new IPAddress(hop.nextHop));
      return;
    }

    this.deps.sendFrame(iface, {
      srcMAC: port.mac,
      dstMAC: multicastOrResolved(destIP, this.deps.resolvedMac(destIP, iface)),
      etherType: ETHERTYPE_IPV4,
      payload: ipPacket,
    });
  }

  private electedRouterId(): string {
    const ports = this.deps.ports();
    const covered = this.config.electsAmongNetworks === true ? this.engine?.matchInterfaces([...ports]) ?? [] : [];
    return highestAddress(covered.length > 0 ? covered : ports);
  }
}

export function highestAddress(addressed: ReadonlyArray<{ readonly name: string; readonly ip: string }>): string {
  return electRouterId(addressed.map((port) => ({ iface: port.name, ip: port.ip }))) ?? '0.0.0.1';
}

function sameDistances(left: OspfConfiguration['distance'], right: OspfConfiguration['distance']): boolean {
  return left?.intraArea === right?.intraArea && left?.interArea === right?.interArea && left?.external === right?.external;
}

function wantedCost(settings: OspfInterfaceSettings | undefined): number | undefined {
  return settings?.costExplicit === true ? settings.cost : settings?.cost || undefined;
}

function timersOf(settings: OspfInterfaceSettings | undefined) {
  return {
    cost: wantedCost(settings),
    priority: settings?.priority ?? 1,
    networkType: settings === undefined ? 'broadcast' as const : engineNetworkType(settings.networkType),
    helloInterval: settings?.helloIntervalSec ?? OSPF_DEFAULT_HELLO_INTERVAL,
    deadInterval: settings?.deadIntervalSec ?? OSPF_DEFAULT_DEAD_INTERVAL,
    retransmitInterval: settings?.retransmitIntervalSec ?? OSPF_DEFAULT_RETRANSMIT_INTERVAL,
    transmitDelay: settings?.transmitDelaySec ?? OSPF_DEFAULT_TRANSMIT_DELAY,
    mtu: settings?.mtu,
    mtuIgnore: settings?.mtuIgnore,
    helloMultiplier: settings?.helloMultiplier ?? 0,
    withholdsLsas: settings?.withholdsLsas ?? false,
    unicastNeighbors: settings?.staticNeighbors?.map((address) => ({ address, pollIntervalSec: 0 })),
  };
}

function metricTypeOf(applied: RoutePolicyApply): 1 | 2 | undefined {
  return applied.metricType === undefined ? undefined : applied.metricType === 'type-1' ? 1 : 2;
}

function authenticationOf(settings: Pick<OspfInterfaceSettings, 'authentication' | 'authenticationKey' | 'md5Keys' | 'keyRing'> | undefined) {
  const authType = authTypeOf(settings?.authentication);
  return {
    authType,
    authKey: authType === 1 ? (settings?.authenticationKey ?? settings?.md5Keys[0]?.key ?? '') : undefined,
    md5Keys: new Map((settings?.md5Keys ?? []).map((entry) => [entry.id, entry.key] as const)),
    keyRing: settings?.keyRing,
  };
}

function multicastOrResolved(destIP: string, resolved?: MACAddress): MACAddress {
  if (destIP === '224.0.0.5' || destIP === '224.0.0.6') {
    return new MACAddress(ipv4MulticastToMac(destIP));
  }
  return resolved ?? MACAddress.broadcast();
}

function engineAreaType(type: string): OSPFAreaType {
  if (type === 'totally-stubby') return 'totally-stubby';
  if (type === 'stub') return 'stub';
  if (type === 'nssa') return 'nssa';
  return 'normal';
}

const NETWORK_TYPE_LABELS: Readonly<Record<OSPFNetworkType, string>> = Object.freeze({
  'broadcast': 'BROADCAST',
  'point-to-point': 'POINTOPOINT',
  'nbma': 'NBMA',
  'point-to-multipoint': 'POINTOMULTIPOINT',
  'loopback': 'LOOPBACK',
});

function engineNetworkType(type: string): OSPFNetworkType {
  if (type === 'point-to-point') return 'point-to-point';
  if (type === 'non-broadcast') return 'nbma';
  return 'broadcast';
}

export function wildcardOf(mask: string): string {
  return mask.split('.')
    .map(octet => String(255 - Number.parseInt(octet, 10)))
    .join('.');
}

function lsaFacts(lsa: LSA): OspfLsaFacts {
  const base = {
    lsType: lsa.lsType as number,
    linkStateId: lsa.linkStateId,
    advertisingRouter: lsa.advertisingRouter,
    lsAge: lsa.lsAge,
    lsSequenceNumber: lsa.lsSequenceNumber,
    checksum: lsa.checksum,
  };
  if (lsa.lsType === 1) return { ...base, linkCount: (lsa as RouterLSA).numLinks };
  if (lsa.lsType === 3 || lsa.lsType === 4) {
    const summary = lsa as SummaryLSA;
    return { ...base, route: `${lsa.linkStateId}/${maskLength(summary.networkMask) ?? 0}` };
  }
  if (lsa.lsType === 5) {
    const external = lsa as ExternalLSA;
    return {
      ...base,
      route: `${lsa.linkStateId}/${maskLength(external.networkMask) ?? 0}`,
      metricType: external.metricType,
      routeTag: 0,
    };
  }
  return base;
}

function maskLength(mask: string | undefined): number | undefined {
  if (mask === undefined) return undefined;
  const octets = mask.split('.').map(Number);
  if (octets.length !== 4 || octets.some(Number.isNaN)) return undefined;
  return octets.reduce((total, octet) => total + countBits(octet), 0);
}

function countBits(octet: number): number {
  let bits = 0;
  for (let mask = 128; mask > 0; mask >>= 1) if ((octet & mask) !== 0) bits += 1;
  return bits;
}

function broadcastOf(address: string | undefined, mask: string | undefined): string | undefined {
  if (address === undefined || mask === undefined) return undefined;
  const a = address.split('.').map(Number);
  const m = mask.split('.').map(Number);
  if (a.length !== 4 || m.length !== 4) return undefined;
  return a.map((octet, index) => (octet | (~m[index] & 255))).join('.');
}

function routerIdAt(
  neighbours: ReadonlyArray<{ routerId: string; ipAddress?: string }>,
  address: string, ownRouterId: string, ownAddress: string | undefined,
): string | undefined {
  if (address === '0.0.0.0') return undefined;
  if (address === ownAddress) return ownRouterId;
  return neighbours.find(n => n.ipAddress === address)?.routerId;
}
