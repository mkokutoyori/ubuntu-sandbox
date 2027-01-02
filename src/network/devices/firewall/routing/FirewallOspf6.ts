import { aggregateExternalRoutes, highestMetric } from '@/network/ospf/ExternalSummary';
import {
  CONTROL_PROCESSOR_SWITCH, SOFTWARE_RESTART, applyRestartSettings, gracefulRestartOf,
} from './ospfRestart';
import { deadTimeOf, ospfNeighborRole } from './ospfNeighborRole';
import type { IEventBus } from '../../../../events/EventBus';
import type { Port } from '../../../hardware/Port';
import type { EthernetFrame, IPv6Packet } from '../../../core/types';
import { IPv6Address } from '../../../core/types';
import { ipv6ToBigInt, parseIpv6Prefix } from '../../../core/Ipv6Arithmetic';
import type { IPv6DataPlane, IPv6RouteEntry } from '../../router/IPv6DataPlane';
import { OSPFv3Engine } from '../../../ospf/OSPFv3Engine';
import type { RedistributedRoute } from '../../../ospf/LinkStateEngine';
import { openOspfv3, type Ospfv3Authentication } from '../../../ospf/Ospfv3Authentication';
import { OSPFV3_DISTANCE, VIRTUAL_LINK_HOP_LIMIT, crossesVirtualLink, installOspfv3Routes, ospfv3AddressesOf, sendOspfv3 } from '../../../ospf/Ospfv3Link';
import {
  OSPF_ROUTER_ID_ABSENT, areasEqual, type LSA, type OSPFAreaType, type OSPFNeighbor, type OSPFNetworkType, type OSPFRouteEntry, type OSPFv3Interface,
} from '../../../ospf/types';
import type {
  Ospf6Area, Ospf6Configuration, Ospf6Redistribution, Ospf6InterfaceFacts, Ospf6InterfaceSettings, Ospf6NeighborFacts, Ospf6RouteFacts,
  Ospf6StatusFacts, Ospf6TopologyRow,
} from './DynamicRoutingTypes';

const AUTO_COST = 0;
const KBPS_PER_MBIT = 1_000;
const BITS_PER_MBIT = 1_000_000;
const ROUTER_LSA_ABR_FLAG = 0x01;
const ROUTER_LSA_ASBR_FLAG = 0x02;

const NETWORK_TYPES: Readonly<Record<string, OSPFNetworkType>> = Object.freeze({
  'point-to-point': 'point-to-point',
  'non-broadcast': 'nbma',
  'point-to-multipoint': 'point-to-multipoint',
  'point-to-multipoint-non-broadcast': 'point-to-multipoint',
  broadcast: 'broadcast',
});

const NETWORK_TYPE_LABELS: Readonly<Record<OSPFNetworkType, string>> = Object.freeze({
  broadcast: 'BROADCAST', 'point-to-point': 'POINTOPOINT', nbma: 'NBMA', 'point-to-multipoint': 'POINTOMULTIPOINT', loopback: 'LOOPBACK',
});

export interface FirewallOspf6Deps {
  readonly deviceId: string;
  readonly bus: () => IEventBus;
  readonly dataPlane: () => IPv6DataPlane;
  readonly ports: () => readonly Port[];
  readonly interfaceIndex: (iface: string) => number;
  readonly sendFrame: (iface: string, frame: EthernetFrame) => void;
  readonly fallbackRouterId: () => string;
  readonly permitsRoute: (routeMap: string, network: string, prefixLength: number) => boolean;
  readonly ensureBfdSession: (iface: string, neighbor: string) => void;
  readonly processId: number;
  readonly routesOfProcess: (processId: number) => readonly Ospf6LearnedRoute[];
  readonly routesChanged: () => void;
}

export interface Ospf6LearnedRoute extends Pick<IPv6RouteEntry, 'prefix' | 'prefixLength'> {
  readonly attached: boolean;
  readonly routeType: string;
}

function areaTypeOf(area: Ospf6Area): OSPFAreaType {
  if (area.type === 'nssa') return 'nssa';
  if (area.type !== 'stub') return 'normal';
  return area.summary ? 'stub' : 'totally-stubby';
}

function compareIpv6Prefixes(left: string, right: string): number {
  const [first, second] = [left, right].map((text) => parseIpv6Prefix(text));
  if (!first || !second) return 0;
  const [low, high] = [ipv6ToBigInt(new IPv6Address(first.address)), ipv6ToBigInt(new IPv6Address(second.address))];
  if (low !== high) return low < high ? -1 : 1;
  return first.prefixLength - second.prefixLength;
}

const structureOf = ({ pacing: _pacing, distance: _distance, ...structure }: Ospf6Configuration): string => JSON.stringify(structure);

const isDefault = (route: Pick<IPv6RouteEntry, 'prefixLength'>): boolean => route.prefixLength === 0;

export class FirewallOspf6 {
  private engine: OSPFv3Engine | null = null;
  private config: Ospf6Configuration | null = null;
  private startedAt = 0;
  private espSequence = 0;
  private readonly routeAges = new Map<string, number>();

  constructor(private readonly deps: FirewallOspf6Deps) {}

  private now(): number { return this.deps.dataPlane().routeClockMs(); }

  getEngine(): OSPFv3Engine | null { return this.engine; }

  getConfiguration(): Ospf6Configuration | null { return this.config; }

  apply(config: Ospf6Configuration): void {
    if (this.engine !== null && this.config !== null && structureOf(this.config) === structureOf(config)) {
      this.config = config;
      this.paceEngine(this.engine, config);
      this.reinstallRoutes();
      this.deps.routesChanged();
      return;
    }
    this.stop();
    this.config = config;
    if (config.areas.length === 0 && config.interfaces.length === 0) return;
    const engine = new OSPFv3Engine(this.deps.processId);
    engine.setDeviceId(this.deps.deviceId);
    engine.setEventBus(this.deps.bus());
    const routerId = config.routerId === OSPF_ROUTER_ID_ABSENT ? this.deps.fallbackRouterId() : config.routerId;
    if (routerId === OSPF_ROUTER_ID_ABSENT) return;
    engine.setRouterId(routerId);
    engine.setReferenceBandwidth(config.referenceBandwidthMbit);
    this.paceEngine(engine, config);
    engine.setAbrRequiresBackbone(config.abrType !== 'standard');
    engine.setAdjacencyLogging(config.logNeighbourChanges, false);
    applyRestartSettings(engine, config.restart);
    engine.setSendCallback((iface, packet, destination, virtualSource) => {
      sendOspfv3({
        port: (name) => this.portNamed(name), dataPlane: this.deps.dataPlane, sendFrame: this.deps.sendFrame,
      }, {
        iface, packet, destination, virtualSource, sequenceNumber: ++this.espSequence,
        association: virtualSource === undefined ? this.interfaceProtection(iface) : this.virtualProtections(iface, engine.virtualPeerAt(destination))[0],
      });
    });
    engine.routingTableSync?.onRoutes((routes) => {
      this.installRoutes(routes);
      this.deps.routesChanged();
    });
    for (const area of config.areas) this.declareArea(engine, area);
    this.engine = engine;
    this.startedAt = this.now();
    engine.startLSAgeTimer();
    this.refreshInterfaces();
  }

  private paceEngine(engine: OSPFv3Engine, { pacing, spfDelaySec, spfHoldSec }: Ospf6Configuration): void {
    const { initial, hold, max } = pacing?.spfThrottle ?? { initial: spfDelaySec * 1000, hold: spfHoldSec * 1000, max: spfHoldSec * 1000 };
    engine.setThrottleSPF(initial, hold, max);
    engine.setLsaPacing(pacing?.arrivalMs, pacing?.lsaThrottle, pacing);
  }

  private distanceOf(routeType: string): number {
    const { intraArea, interArea, external } = this.config?.distance ?? {};
    return (routeType === 'intra-area' ? intraArea : routeType === 'inter-area' ? interArea : external) ?? OSPFV3_DISTANCE;
  }

  stop(): void {
    this.engine?.shutdown();
    this.engine = null;
    this.routeAges.clear();
    this.installRoutes([]);
    this.deps.routesChanged();
  }

  reinstallRoutes(): void { if (this.engine !== null) this.installRoutes(this.engine.getRoutes()); }

  learnedRoutes(): readonly Ospf6LearnedRoute[] {
    return (this.engine?.getRoutes() ?? []).map((route) => ({
      prefix: new IPv6Address(route.network), prefixLength: Number(route.mask), attached: route.nextHop === '', routeType: route.routeType,
    }));
  }

  redistributesFromProcess(processId: number): boolean {
    return this.config?.redistribute.some((entry) => entry.source === 'ospf' && entry.processId === processId) === true;
  }

  boot(): void { if (this.config !== null) this.apply(this.config); }

  clearProcess(): boolean {
    this.engine?.restart(null);
    return this.engine !== null;
  }

  restartRoutingSoftware(): void {
    this.engine?.restart(gracefulRestartOf(this.config?.restart, SOFTWARE_RESTART));
  }

  resumeAfterTakeover(): void {
    this.engine?.restart(gracefulRestartOf(this.config?.restart, CONTROL_PROCESSOR_SWITCH));
  }

  private declareArea(engine: OSPFv3Engine, area: Ospf6Area): void {
    engine.setAreaType(area.id, areaTypeOf(area));
    engine.setAreaDefaultCost(area.id, area.defaultCost);
    if (area.type === 'nssa') {
      engine.configureNSSA(area.id, {
        noSummary: !area.summary,
        defaultInfoOriginate: area.nssaDefault !== undefined,
        defaultMetric: area.nssaDefault?.metric,
        defaultMetricType: area.nssaDefault?.metricType,
        redistributes: area.nssaRedistributes,
      });
    }
    for (const range of area.ranges) {
      const network = new IPv6Address(range.network).getNetworkPrefix(range.prefixLength).toString();
      engine.addAreaRange(area.id, network, String(range.prefixLength), range.advertise);
    }
  }

  private portNamed(name: string): Port | undefined {
    return this.deps.ports().find((port) => port.getName() === name);
  }

  private settingsOf(iface: string): Ospf6InterfaceSettings | undefined {
    return this.config?.interfaces.find((entry) => entry.iface === iface && entry.enabled);
  }

  private interfaceProtection(iface: string): Ospfv3Authentication | undefined {
    return this.settingsOf(iface)?.protection;
  }

  private virtualProtections(iface: string, peer?: string, hopLimit = VIRTUAL_LINK_HOP_LIMIT): (Ospfv3Authentication | undefined)[] {
    const transit = this.engine?.getInterface(iface)?.areaId;
    const area = this.config?.areas.find((entry) => transit !== undefined && areasEqual(entry.id, transit));
    return (area?.virtualLinks ?? []).filter((link) => (peer === undefined || link.peer === peer) && hopLimit >= VIRTUAL_LINK_HOP_LIMIT - (link.securityHops ?? VIRTUAL_LINK_HOP_LIMIT)).map((link) => link.protection);
  }

  refreshInterfaces(): void {
    const { engine, config } = this;
    if (engine === null || config === null) return;
    for (const settings of config.interfaces) {
      const port = this.portNamed(settings.iface);
      const linkLocal = port?.getLinkLocalIPv6()?.withScopeId(null);
      if (!settings.enabled || !port || !linkLocal) {
        if (engine.getInterface(settings.iface)) engine.removeInterface(settings.iface);
        continue;
      }
      if (!port.isOperationallyUp()) {
        if (engine.getInterface(settings.iface)?.state !== 'Down') engine.deactivateInterface(settings.iface);
        continue;
      }
      const active = engine.getInterface(settings.iface);
      if (active) {
        if (active.state === 'Down') engine.interfaceUp(settings.iface);
        engine.setInterfaceAddresses(settings.iface, linkLocal.toString(), ospfv3AddressesOf(port));
      } else {
        this.activate(engine, settings, port, linkLocal.toString());
      }
    }
    this.declareVirtualLinks(engine, config);
    this.refreshRedistribution();
  }

  private activate(engine: OSPFv3Engine, settings: Ospf6InterfaceSettings, port: Port, linkLocal: string): void {
    if (this.config?.passiveInterfaces.includes(settings.iface)) engine.setPassiveInterface(settings.iface);
    engine.activateInterface(settings.iface, settings.area, {
      ipAddress: linkLocal,
      interfaceId: this.deps.interfaceIndex(settings.iface),
      addresses: ospfv3AddressesOf(port),
      cost: settings.cost === AUTO_COST ? undefined : settings.cost,
      bandwidthBps: port.getNegotiatedSpeed() * BITS_PER_MBIT || port.getBandwidthKbps() * KBPS_PER_MBIT,
      priority: settings.priority,
      networkType: NETWORK_TYPES[settings.networkType],
      helloInterval: settings.helloIntervalSec,
      deadInterval: settings.deadIntervalSec,
      retransmitInterval: settings.retransmitIntervalSec,
      transmitDelay: settings.transmitDelaySec,
      mtu: settings.mtu || port.getIPv6MTU(),
      mtuIgnore: settings.mtuIgnore,
      withholdsLsas: settings.withholdsLsas,
      unicastNeighbors: settings.networkType.endsWith('non-broadcast') || settings.neighbors.length > 0 ? settings.neighbors : undefined,
    });
  }

  private declareVirtualLinks(engine: OSPFv3Engine, config: Ospf6Configuration): void {
    for (const area of config.areas) {
      if (area.type !== 'regular') continue;
      for (const link of area.virtualLinks) {
        if (engine.getVirtualLinks().has(link.peer) || engine.interfacesInArea(area.id) === 0) continue;
        engine.addVirtualLink(area.id, link.peer, {
          helloInterval: link.helloIntervalSec, deadInterval: link.deadIntervalSec,
          retransmitInterval: link.retransmitIntervalSec, transmitDelay: link.transmitDelaySec,
        });
      }
    }
  }

  receive(iface: string, packet: IPv6Packet): void {
    if (!this.engine) return;
    const candidates = crossesVirtualLink(packet) ? this.virtualProtections(iface, undefined, packet.hopLimit) : [this.interfaceProtection(iface)];
    for (const association of candidates) {
      const opened = openOspfv3(association, packet);
      if (opened) {
        this.engine.processPacket(iface, packet.sourceIP.toString(), opened);
        return;
      }
    }
  }

  refreshRedistribution(): void {
    const { engine, config } = this;
    if (engine === null || config === null) return;
    const names = new Set(this.deps.ports().map((port) => port.getName()));
    const held = this.deps.dataPlane().getRoutingTableInternal()
      .filter((route) => route.type !== 'ospf' && names.has(route.iface) && !route.prefix.isLinkLocal());
    const permitted = (routeMap: string | undefined, route: Pick<IPv6RouteEntry, 'prefix' | 'prefixLength'>): boolean =>
      routeMap === undefined || this.deps.permitsRoute(routeMap, route.prefix.toString(), route.prefixLength);

    const offered = (entry: Ospf6Redistribution): readonly Pick<IPv6RouteEntry, 'prefix' | 'prefixLength'>[] =>
      (entry.source !== 'ospf' || entry.processId === undefined ? held.filter((route) => route.type === entry.source)
        : this.deps.routesOfProcess(entry.processId)
          .filter((route) => (route.attached ? entry.includesConnected === true : entry.match?.includes(route.routeType) !== false)));

    const chosen: RedistributedRoute[] = config.redistribute.flatMap((entry) => offered(entry)
      .filter((route) => !isDefault(route) && permitted(entry.routeMap, route))
      .map((route) => ({
        network: route.prefix.toString(), mask: String(route.prefixLength),
        metric: entry.metric || config.defaultMetric, metricType: entry.metricType, tag: entry.tag,
      })));
    const { mode, metric, metricType, routeMap } = config.defaultInformation;
    const heldDefault = held.find((route) => isDefault(route) && permitted(routeMap, route));
    const summarized = this.summarize(chosen, config);
    if (mode === 'always' || (mode === 'enable' && heldDefault !== undefined)) {
      summarized.push({ network: '::', mask: '0', metric, metricType });
    }
    engine.replaceRedistributedRoutes(summarized);
  }

  private summarize(routes: readonly RedistributedRoute[], config: Ospf6Configuration): RedistributedRoute[] {
    const summaries = config.summaries.map((entry) => ({
      network: new IPv6Address(entry.network).getNetworkPrefix(entry.prefixLength).toString(), mask: String(entry.prefixLength),
      advertise: entry.advertise, tag: entry.tag,
    }));
    return aggregateExternalRoutes(routes, summaries, {
      covers: (summary, route) => Number(route.mask) >= Number(summary.mask)
        && new IPv6Address(route.network).isInSameSubnet(new IPv6Address(summary.network), Number(summary.mask)),
      metricOf: highestMetric,
    }).routes;
  }

  private installRoutes(routes: ReadonlyArray<OSPFRouteEntry>): void {
    const names = new Set(this.deps.ports().map((port) => port.getName()));
    installOspfv3Routes(this.deps.dataPlane(), routes, {
      permits: () => true, distanceOf: (routeType) => this.distanceOf(routeType), owns: (iface) => names.has(iface),
      replaces: (iface) => names.has(iface) && (this.config === null || this.config.interfaces.some((entry) => entry.iface === iface)),
    });
    const now = this.now();
    const seen = new Set(routes.map((route) => this.ageKey(route)));
    for (const key of [...this.routeAges.keys()]) if (!seen.has(key)) this.routeAges.delete(key);
    for (const key of seen) if (!this.routeAges.has(key)) this.routeAges.set(key, now);
    this.provisionBfd();
  }

  private ageKey(route: OSPFRouteEntry): string {
    return `${route.network}/${route.mask}|${route.nextHop}|${route.cost}`;
  }

  private bfdWanted(iface: string): boolean {
    const setting = this.settingsOf(iface)?.bfd ?? 'global';
    return setting === 'enable' || (setting === 'global' && this.config?.bfd === true);
  }

  private provisionBfd(): void {
    for (const iface of this.engine?.getInterfaces().values() ?? []) {
      if (!this.bfdWanted(iface.name)) continue;
      for (const neighbor of iface.neighbors.values()) {
        if (neighbor.state === 'Full') this.deps.ensureBfdSession(iface.name, neighbor.ipAddress);
      }
    }
  }

  onBfdSessionDown(ifaceName: string, address: string): void {
    const iface = this.engine?.getInterface(ifaceName);
    if (!iface || !this.bfdWanted(ifaceName)) return;
    const neighbor = [...iface.neighbors.values()].find((entry) => entry.ipAddress === address);
    if (neighbor) this.engine!.neighborEvent(iface, neighbor, 'InactivityTimer');
  }

  status(): Ospf6StatusFacts | null {
    const { engine, config } = this;
    if (engine === null || config === null) return null;
    const lsdb = engine.getLSDB();
    const sum = (lsas: Iterable<LSA>) => [...lsas].reduce((total, lsa) => total + lsa.checksum, 0);
    return {
      routerId: engine.getRouterId(),
      uptimeMs: this.now() - this.startedAt,
      isAbr: engine.isABR(),
      isAsbr: engine.isASBR(),
      spfDelaySec: config.spfDelaySec,
      spfHoldSec: config.spfHoldSec,
      externalLsaCount: lsdb.external.size,
      externalLsaChecksumSum: sum(lsdb.external.values() as Iterable<LSA>),
      lsaOriginated: engine.getLsaOriginatedCount(),
      lsaReceived: engine.getLsaReceivedCount(),
      areas: [...engine.getConfig().areas.keys()].map((areaId) => {
        const interfaces = [...engine.getInterfaces().values()].filter((iface) => areasEqual(iface.areaId, areaId));
        const lsas = [...(lsdb.areas.get(areaId)?.values() ?? []), ...engine.linkLSAsInArea(areaId)];
        return {
          areaId,
          interfaceCount: config.interfaces.filter((entry) => entry.enabled && areasEqual(entry.area, areaId)).length,
          activeInterfaceCount: interfaces.filter((iface) => iface.state !== 'Down').length,
          fullyAdjacentNeighbors: interfaces.reduce((total, iface) => total + this.adjacentOn(iface), 0),
          authenticated: false,
          spfRuns: engine.getSpfRunCountForArea(areaId),
          lsaCount: lsas.length,
          lsaChecksumSum: sum(lsas),
        };
      }),
    };
  }

  private adjacentOn(iface: OSPFv3Interface): number {
    return [...iface.neighbors.values()].filter((neighbor) => neighbor.state === 'Full').length;
  }

  interfaces(): readonly Ospf6InterfaceFacts[] {
    const engine = this.engine;
    if (engine === null) return [];
    const elected = (iface: OSPFv3Interface, routerId: string) => (routerId === OSPF_ROUTER_ID_ABSENT ? undefined : {
      routerId,
      address: routerId === engine.getRouterId() ? iface.ipAddress : iface.neighbors.get(routerId)?.ipAddress ?? '::',
    });
    return [...engine.getInterfaces().values()].map((iface) => ({
      name: iface.name,
      up: iface.state !== 'Down',
      interfaceId: iface.interfaceId,
      prefixes: [
        { address: iface.ipAddress, prefixLength: 64, linkLocal: true },
        ...iface.addresses.map((entry) => ({ address: entry.address, prefixLength: entry.prefixLen, linkLocal: false })),
      ],
      areaId: iface.areaId,
      instanceId: iface.instanceId,
      routerId: engine.getRouterId(),
      networkType: NETWORK_TYPE_LABELS[iface.networkType],
      cost: iface.cost,
      transmitDelay: iface.transmitDelay,
      state: iface.state === 'PointToPoint' ? 'Point-To-Point' : iface.state,
      priority: iface.priority,
      designated: elected(iface, iface.dr),
      backup: elected(iface, iface.bdr),
      helloInterval: iface.helloInterval,
      deadInterval: iface.deadInterval,
      retransmitInterval: iface.retransmitInterval,
      helloDueMs: iface.passive ? undefined : engine.helloDueInMs(iface),
      neighbourCount: iface.neighbors.size,
      adjacentCount: this.adjacentOn(iface),
    }));
  }

  neighbors(): readonly Ospf6NeighborFacts[] {
    const engine = this.engine;
    if (engine === null) return [];
    const virtual = [...engine.getVirtualLinks().values()].map((link) => link.iface as OSPFv3Interface);
    return [...engine.getInterfaces().values(), ...virtual]
      .flatMap((iface) => [...iface.neighbors.values()].map((neighbor) => this.neighborFacts(engine, iface, neighbor)));
  }

  private neighborFacts(engine: OSPFv3Engine, iface: OSPFv3Interface, neighbor: OSPFNeighbor): Ospf6NeighborFacts {
    return {
      routerId: neighbor.routerId,
      priority: neighbor.priority,
      state: neighbor.state,
      role: ospfNeighborRole(iface, neighbor.routerId),
      ...deadTimeOf(iface, neighbor, engine.now()),
      iface: iface.name,
      instanceId: iface.instanceId ?? 0,
      address: neighbor.ipAddress,
      areaId: iface.areaId,
      designatedRouter: iface.dr,
      backupDesignatedRouter: iface.bdr,
      options: neighbor.options,
      summaryCount: neighbor.state === 'Full' ? 0 : neighbor.dbSummaryList.length,
      requestCount: neighbor.lsRequestList.length,
      retransmissionCount: neighbor.lsRetransmissionList.length,
    };
  }

  topology(): readonly { readonly areaId: string; readonly rows: readonly Ospf6TopologyRow[] }[] {
    const engine = this.engine;
    if (engine === null) return [];
    return [...engine.getConfig().areas.keys()].map((areaId) => ({
      areaId,
      rows: engine.routersInArea(areaId).map(({ routerId, flags, distance, nextHopRouter, iface }) => ({
        routerId,
        bits: `${(flags & ROUTER_LSA_ASBR_FLAG) !== 0 ? 'E' : ''}${(flags & ROUTER_LSA_ABR_FLAG) !== 0 ? 'B' : ''}`,
        ...(iface === null ? {} : { metric: distance, nextHop: nextHopRouter, iface }),
      })),
    }));
  }

  routes(): readonly Ospf6RouteFacts[] {
    const engine = this.engine;
    if (engine === null) return [];
    const attached: Ospf6RouteFacts[] = [...engine.getInterfaces().values()]
      .filter((iface) => iface.state !== 'Down')
      .flatMap((iface) => iface.addresses.map((entry) => ({
        prefix: `${new IPv6Address(entry.address).getNetworkPrefix(entry.prefixLen)}/${entry.prefixLen}`,
        kind: 'connected' as const, metric: iface.cost, areaId: iface.areaId, hops: [{ nextHop: '', iface: iface.name }],
      })));
    const own = new Set(attached.map((route) => route.prefix));
    const learned = engine.getRoutes()
      .filter((route) => route.nextHop !== '' && !own.has(`${route.network}/${route.mask}`))
      .map((route): Ospf6RouteFacts => ({
        prefix: `${route.network}/${route.mask}`,
        kind: route.routeType,
        metric: route.routeType.endsWith('type2') ? route.type2Cost ?? 0 : route.cost,
        externalMetric: route.routeType.endsWith('type2') ? route.cost : undefined,
        areaId: route.areaId,
        hops: (route.nextHops ?? [route.nextHop]).map((nextHop, index) => ({ nextHop, iface: route.ifaces?.[index] ?? route.iface })),
      }));
    return [...attached, ...learned].sort((left, right) => compareIpv6Prefixes(left.prefix, right.prefix));
  }

  attachedNetworks(): readonly IPv6RouteEntry[] {
    return (this.engine?.getRoutes() ?? []).filter((route) => route.nextHop === '').map((route) => ({
      prefix: new IPv6Address(route.network), prefixLength: Number(route.mask), nextHop: null, iface: route.iface,
      type: 'ospf', ad: this.distanceOf(route.routeType), metric: route.cost, routeType: route.routeType,
      installedAtMs: this.routeAges.get(this.ageKey(route)),
    }));
  }
}
