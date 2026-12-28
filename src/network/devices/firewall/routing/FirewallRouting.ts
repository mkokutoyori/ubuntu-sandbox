import { deadTimeOf, ospfNeighborRole } from './ospfNeighborRole';
import {
  CONTROL_PROCESSOR_SWITCH, SOFTWARE_RESTART, applyRestartSettings, gracefulRestartOf, restartsGracefully,
} from './ospfRestart';
import type {
  KeyLifetime, OspfDatabaseFacts, OspfInterfaceFacts, OspfLsaFacts, RipDatabaseRow,
  OspfNeighborFacts, OspfStatusAreaFacts, OspfStatusFacts,
} from './DynamicRoutingTypes';
import {
  ETHERTYPE_IPV4, IPAddress, IP_PROTO_OSPF, MACAddress, RIP_METRIC_INFINITY, SubnetMask,
  createIPv4Packet,
  type EthernetFrame, type IPv4Packet, type RIPPacket,
} from '../../../core/types';
import { inSameSubnet, ipToUint32, ipv4MulticastToMac, networkAddress } from '../../../core/ip';
import { ospfWireLength } from '../../../ospf/OspfWire';
import { OSPFEngine, type RedistributedRoute } from '../../../ospf/OSPFEngine';
import type {
  OSPFNetworkType, OSPFPacket, LSA, RouterLSA, SummaryLSA, ExternalLSA,
} from '../../../ospf/types';

import { RIP_TIMERS } from '../../../core/constants';
import { RIPEngine } from '../../../rip/RIPEngine';
import {
  AccessListStore, accessListPermits, maskPrefixLength,
  type AccessList, type PrefixList,
} from './AccessList';
import { IpPrefixListStore } from '../../router/policy/IpPrefixList';
import { RoutePolicyStore } from '../../router/policy/RoutePolicy';
import { AsPathListStore } from '../../router/policy/AsPathList';
import { CommunityListStore } from '../../router/policy/CommunityList';
import type { IEventBus } from '../../../../events/EventBus';
import type { TcpSocket, TcpStack } from '../../../tcp/TcpStack';
import {
  OSPF_DEFAULTS, RIP_DEFAULTS,
  type BgpConfiguration, type OspfConfiguration, type Ospf6Configuration, type RipConfiguration, type RouteMapPatch, type AsPathListPatch, type CommunityListPatch, type KeyChainPatch,
} from './DynamicRoutingTypes';
import { FirewallBgp } from './FirewallBgp';
import { FirewallOspf6, type FirewallOspf6Deps } from './FirewallOspf6';
import type { FirewallRoute } from '../l3/RouteTable';

export interface RoutingPortFacts {
  readonly name: string;
  readonly ip: string;
  readonly mask: string;
  readonly mac: MACAddress;
  readonly loopback: boolean;
}

export interface FirewallRoutingDeps {
  readonly sendArpAware: (
    iface: string, packet: IPv4Packet, nextHop: IPAddress) => void;
  readonly deviceId: string;
  readonly hostname: () => string;
  readonly now: () => number;
  readonly bus: () => IEventBus;
  readonly ports: () => readonly RoutingPortFacts[];
  readonly runsDaemons: () => boolean;
  readonly sendFrame: (iface: string, frame: EthernetFrame) => void;
  readonly connectedRoutes: () => ReadonlyArray<{
    network: string; mask: string; iface: string;
  }>;
  readonly selectedRoutes: () => readonly FirewallRoute[];
  readonly replaceRoutes: (source: RoutingSource, routes: readonly LearnedRoute[]) => void;
  readonly replaceRoute: (route: LearnedRoute) => void;
  readonly withdrawRoute: (source: RoutingSource, network: string, mask: string) => void;
  readonly removeRoutes: (source: RoutingSource) => void;
  readonly resolvedMac: (ip: string, iface: string) => MACAddress | undefined;
  readonly tcp: () => TcpStack;
  readonly egressToward?: (ip: string) => { localIp: string; localIface: string } | null;
  readonly listenBgp: (accept: (socket: TcpSocket) => void) => void;
  readonly ensureBfdSession: (iface: string, neighborIp: string) => void;
  readonly ipv6: Pick<FirewallOspf6Deps, 'dataPlane' | 'ports' | 'interfaceIndex'>;
}

const RIP_INVALID_SECONDS = RIP_TIMERS.ROUTE_TIMEOUT_MS / 1000;

function withinLifetime(lifetime: KeyLifetime | undefined, now: number): boolean {
  return lifetime === undefined || (lifetime.fromMs <= now && now < lifetime.untilMs);
}

export type RoutingSource = 'rip' | 'ospf' | 'bgp';

export interface LearnedRoute {
  readonly network: string;
  readonly mask: string;
  readonly nextHop?: string;
  readonly iface: string;
  readonly distance: number;
  readonly metric: number;
  readonly source: RoutingSource;
  readonly routeType?: string;
}

const RIP_DISTANCE = 120;

interface RipRibRoute {
  readonly network: IPAddress;
  readonly mask: SubnetMask;
  readonly nextHop?: IPAddress;
  readonly iface: string;
  readonly metric: number;
}
const OSPF_DISTANCE = 110;

const routeOrigin = (route: FirewallRoute): string => (route.kind === 'connected' ? 'connected' : route.protocol ?? 'static');

const isDefaultRoute = (route: { readonly network: string; readonly mask: string }): boolean =>
  route.network === '0.0.0.0' && route.mask === '0.0.0.0';

function authTypeOf(mode: string | undefined): number {
  if (mode === 'message-digest') return 2;
  if (mode === 'text') return 1;
  return 0;
}

export class FirewallRouting {
  private readonly bgpService: FirewallBgp;
  private readonly ospf6Service: FirewallOspf6;
  private rip: RIPEngine | null = null;
  private readonly accessLists = new AccessListStore();
  private readonly prefixLists = new IpPrefixListStore();
  private readonly routePolicies = new RoutePolicyStore();
  private readonly asPathLists = new AsPathListStore();
  private readonly keyChains = new Map<string, KeyChainPatch>();
  private readonly communityLists = new CommunityListStore();
  private ospf: OSPFEngine | null = null;
  private ripConfig: RipConfiguration = RIP_DEFAULTS;
  private ospfConfig: OspfConfiguration = OSPF_DEFAULTS;
  private redistributesIntoOspf = false;

  constructor(private readonly deps: FirewallRoutingDeps) {
    this.bgpService = new FirewallBgp({
      deviceId: deps.deviceId,
      bus: deps.bus,
      tcp: deps.tcp,
      egressToward: deps.egressToward,
      ports: deps.ports,
      connectedRoutes: deps.connectedRoutes,
      selectedRoutes: deps.selectedRoutes,
      replaceRoutes: (routes) => {
        deps.replaceRoutes('bgp', routes.map((route) => ({ ...route, source: 'bgp' as const })));
      },
      removeRoutes: () => { deps.removeRoutes('bgp'); },
      listen: deps.listenBgp,
      prefixLists: () => this.prefixLists,
      routePolicies: () => this.routePolicies,
      asPathLists: () => this.asPathLists,
      communityLists: () => this.communityLists,
    });
    this.ospf6Service = new FirewallOspf6({
      deviceId: deps.deviceId,
      bus: deps.bus,
      ...deps.ipv6,
      sendFrame: deps.sendFrame,
      fallbackRouterId: () => this.derivedRouterId(),
      permitsRoute: (routeMap, network, prefixLength) => this.routePolicyPermits(routeMap, network, prefixLength),
      ensureBfdSession: deps.ensureBfdSession,
    });
  }

  applyOspf6(config: Ospf6Configuration): void { this.ospf6Service.apply(config); }

  getOspf6(): FirewallOspf6 { return this.ospf6Service; }

  applyBgp(config: BgpConfiguration): string | undefined {
    return this.bgpService.apply(config);
  }

  getBgp(): FirewallBgp { return this.bgpService; }

  applyRip(config: RipConfiguration): string | undefined {
    this.ripConfig = config;
    if (!config.enabled) {
      this.stopRip();
      return undefined;
    }

    if (!this.rip) {
      this.rip = new RIPEngine(this.deps.deviceId, this.deps.hostname(), this.ripCallbacks(),
        { addsHopOnReceipt: true });
      this.rip.setEventBus?.(this.deps.bus());
      this.rip.start();
    }
    const engine = this.rip;
    const wanted = new Set(config.networks.map((network) => `${network.prefix}/${network.mask}`));
    for (const held of engine.getConfig().networks) {
      if (!wanted.has(`${held.network}/${held.mask}`)) engine.withdrawNetwork(held.network);
    }
    for (const network of config.networks) {
      engine.advertiseNetwork(new IPAddress(network.prefix), new SubnetMask(network.mask));
    }
    for (const iface of engine.getConfig().passiveInterfaces) {
      if (!config.passiveInterfaces.includes(iface)) engine.removePassiveInterface(iface);
    }
    for (const iface of config.passiveInterfaces) engine.setPassiveInterface(iface);
    engine.setDefaultInformationOriginate(config.defaultInformationOriginate);
    const sources = ['connected', 'static', 'ospf', 'bgp'] as const;
    for (const source of sources) engine.removeRedistribution(source);
    for (const entry of config.redistribute) {
      const source = sources.find(candidate => candidate === entry.source);
      if (source !== undefined) engine.setRedistribution(source, entry.metric === 0 ? undefined : entry.metric, entry.routeMap);
    }
    return undefined;
  }

  applyOspf(config: OspfConfiguration): string | undefined {
    this.ospfConfig = config;
    if (!config.enabled) { this.stopOspf(); return undefined; }
    if (config.routerId === '0.0.0.0') {
      return 'a router ID of 0.0.0.0 is invalid (RFC 2328 §C.1).';
    }

    this.ospf?.shutdown();
    const engine = new OSPFEngine(1);
    engine.setDeviceId(this.deps.deviceId);
    engine.setEventBus(this.deps.bus());
    engine.setRouterId(config.routerId.length > 0 ? config.routerId : this.derivedRouterId());
    engine.setSendCallback((iface, packet, destIP) => {
      this.emitOspf(iface, packet, destIP);
    });
    engine.routingTableSync?.onRoutes(() => { this.installOspfRoutes(); });

    engine.setReferenceBandwidth(config.referenceBandwidthMbit);
    engine.setAbrRequiresBackbone(config.abrType === 'cisco' || config.abrType === 'ibm');
    for (const area of config.areas) {
      engine.setAreaType(area.id, engineAreaType(area.type));
    }
    for (const network of config.networks) {
      engine.addNetwork(network.prefix, wildcardOf(network.mask), network.area);
    }

    engine.setOpaqueCapability(restartsGracefully(config.restart));
    applyRestartSettings(engine, config.restart);

    this.ospf = engine;
    engine.startLSAgeTimer();
    this.activateOspfInterfaces();
    this.refreshOspfRedistribution();
    return undefined;
  }

  refreshOspfRedistribution(): void {
    const { redistribute, defaultInformation, defaultMetric } = this.ospfConfig;
    if (this.ospf === null || (redistribute.length === 0 && defaultInformation === 'disable' && !this.redistributesIntoOspf)) return;
    this.redistributesIntoOspf = redistribute.length > 0 || defaultInformation !== 'disable';

    const held = this.deps.selectedRoutes().filter(route => routeOrigin(route) !== 'ospf');
    const chosen: RedistributedRoute[] = redistribute.flatMap(entry => held
      .filter(route => routeOrigin(route) === entry.source && !isDefaultRoute(route))
      .filter(route => entry.routeMap === undefined || this.routeMapPermits(entry.routeMap, route.network, route.mask))
      .map(route => ({
        network: route.network, mask: route.mask, metric: entry.metric || defaultMetric, metricType: entry.metricType,
      })));
    if (defaultInformation === 'always' || (defaultInformation === 'enable' && held.some(isDefaultRoute))) {
      chosen.push({ network: '0.0.0.0', mask: '0.0.0.0', metric: defaultMetric, metricType: 2 });
    }
    this.ospf.replaceRedistributedRoutes(chosen);
  }

  getRip(): RIPEngine | null { return this.rip; }

  ripDatabase(): readonly RipDatabaseRow[] {
    const engine = this.rip;
    if (engine === null) return [];
    const declared = engine.getConfig();
    const enabled = (address: string): boolean => declared.networks.some(entry => inSameSubnet(address, entry.network.toString(), entry.mask.toString()));
    const connected: RipDatabaseRow[] = this.deps.ports()
      .filter(port => port.ip !== '' && port.ip !== '0.0.0.0' && enabled(port.ip))
      .map(port => ({ code: 'Rc', network: `${networkAddress(port.ip, port.mask)}/${new SubnetMask(port.mask).toCIDR()}`, metric: 1, iface: port.name }));
    const origin: RipDatabaseRow[] = this.ripConfig.defaultInformationOriginate ? [{ code: 'Rs', network: '0.0.0.0/0', metric: 1, iface: '--' }] : [];
    const learned: RipDatabaseRow[] = [...engine.getRoutes()].map(([network, state]) => ({
      code: 'R', network, nextHop: state.learnedFrom, metric: state.metric, iface: state.iface, remainingSec: Math.max(0, RIP_INVALID_SECONDS - state.age),
    }));
    return [...origin, ...connected, ...learned].sort((left, right) => ipToUint32(left.network.split('/')[0]) - ipToUint32(right.network.split('/')[0]));
  }

  getAccessLists(): AccessListStore { return this.accessLists; }

  getPrefixLists(): IpPrefixListStore { return this.prefixLists; }

  getRoutePolicies(): RoutePolicyStore { return this.routePolicies; }

  routeMapPermits(name: string, network: string, mask: string): boolean {
    return this.routePolicyPermits(name, network, maskPrefixLength(mask));
  }

  private routePolicyPermits(name: string, network: string, prefixLength: number): boolean {
    const verdict = this.routePolicies.get(name)?.evaluate(
      { network, prefixLength, asPath: [], communities: [] },
      this.prefixLists, this.asPathLists, this.communityLists);
    return verdict !== undefined && verdict.action !== 'deny';
  }

  applyRouteMap(patch: RouteMapPatch): void {
    this.routePolicies.remove(patch.name);
    const policy = this.routePolicies.upsert(patch.name);
    for (const rule of patch.rules) {
      const node = policy.upsertNode(rule.id, rule.action);
      if (rule.matchPrefixList !== undefined) node.ifMatch({ ipPrefix: rule.matchPrefixList });
      if (rule.matchPrefixList6 !== undefined) node.ifMatch({ ipv6Prefix: rule.matchPrefixList6 });
      if (rule.matchAsPath !== undefined) node.ifMatch({ asPath: rule.matchAsPath });
      if (rule.matchCommunity !== undefined) node.ifMatch({ community: rule.matchCommunity });
      node.applySet({
        ...(rule.setLocalPreference !== undefined ? { localPreference: rule.setLocalPreference } : {}),
        ...(rule.setMetric !== undefined ? { cost: rule.setMetric } : {}),
        ...(rule.setAsPath !== undefined ? { asPathEdit: rule.setAsPath } : {}),
        ...(rule.setWeight !== undefined ? { weight: rule.setWeight } : {}),
        ...(rule.setCommunity !== undefined && rule.setCommunity.length > 0 ? { communities: rule.setCommunity, communityAdditive: rule.setCommunityAdditive === true } : {}),
      });
    }
  }

  applyAsPathList(patch: AsPathListPatch): void {
    this.asPathLists.upsert(patch.name).replace(patch.rules);
  }

  applyCommunityList(patch: CommunityListPatch): void {
    this.communityLists.upsert(patch.name).replace(patch.rules.map(rule => ({ ...rule, kind: patch.kind })));
  }

  removeCommunityList(name: string): void {
    this.communityLists.remove(name);
  }

  applyKeyChain(patch: KeyChainPatch): void {
    this.keyChains.set(patch.name, patch);
  }

  removeKeyChain(name: string): void {
    this.keyChains.delete(name);
  }

  removeAsPathList(name: string): void {
    this.asPathLists.remove(name);
  }

  removeRouteMap(name: string): void {
    this.routePolicies.remove(name);
  }

  applyAccessList(list: AccessList): void {
    this.accessLists.upsert(list);
    this.installOspfRoutes();
  }

  removeAccessList(name: string): void {
    if (this.accessLists.remove(name)) this.installOspfRoutes();
  }

  applyPrefixList6(list: PrefixList): void {
    const stored = this.prefixLists.upsert(list.name, 'ipv6');
    stored.clear();
    for (const rule of list.rules) stored.upsert(rule);
    this.ospf6Service.refreshRedistribution();
  }

  removePrefixList6(name: string): void {
    if (this.prefixLists.remove(name, 'ipv6')) this.ospf6Service.refreshRedistribution();
  }

  applyPrefixList(list: PrefixList): void {
    const stored = this.prefixLists.upsert(list.name);
    stored.clear();
    for (const rule of list.rules) stored.upsert(rule);
    this.installOspfRoutes();
  }

  removePrefixList(name: string): void {
    if (this.prefixLists.remove(name)) this.installOspfRoutes();
  }

  getOspfConfiguration(): OspfConfiguration { return this.ospfConfig; }

  clearOspfProcess(): boolean {
    this.ospf?.restart(null);
    return this.ospf !== null;
  }

  restartRoutingSoftware(): void {
    this.ospf?.restart(gracefulRestartOf(this.ospfConfig.restart, SOFTWARE_RESTART));
    this.ospf6Service.restartRoutingSoftware();
  }

  resumeOspfAfterTakeover(): void {
    this.ospf?.restart(gracefulRestartOf(this.ospfConfig.restart, CONTROL_PROCESSOR_SWITCH));
    this.ospf6Service.resumeAfterTakeover();
  }

  getOspf(): OSPFEngine | null { return this.ospf; }

  clearOspfProcesses(): void {
    this.clearOspfProcess();
    this.ospf6Service.clearProcess();
  }

  powerLost(): void {
    this.stopRip();
    this.stopOspf();
    this.ospf6Service.stop();
    this.bgpService.powerLost();
  }

  boot(): void {
    this.applyRip(this.ripConfig);
    this.applyOspf(this.ospfConfig);
    this.ospf6Service.boot();
    this.bgpService.boot();
  }

  private stopRip(): void {
    this.rip?.stop();
    this.rip = null;
    this.deps.removeRoutes('rip');
  }

  private stopOspf(): void {
    this.ospf?.shutdown();
    this.ospf = null;
    this.deps.removeRoutes('ospf');
  }

  receiveRip(iface: string, source: IPAddress, packet: RIPPacket): void {
    if (this.deps.runsDaemons()) this.rip?.processPacket(iface, source, packet);
  }

  receiveOspf(iface: string, source: string, packet: OSPFPacket): void {
    if (this.deps.runsDaemons()) this.ospf?.processPacket(iface, source, packet);
  }

  ospfNeighbors(): readonly OspfNeighborFacts[] {
    const engine = this.ospf;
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

  ospfDatabase(): OspfDatabaseFacts | null {
    const engine = this.ospf;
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

  ospfStatus(): OspfStatusFacts | null {
    const engine = this.ospf;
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
      gracefulRestart: restartsGracefully(this.ospfConfig.restart),
      areas,
    };
  }

  ospfInterfaces(): readonly OspfInterfaceFacts[] {
    const engine = this.ospf;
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

  linkChanged(iface: string, up: boolean): void {
    this.ospf6Service.refreshInterfaces();
    const known = this.ospf?.getInterface(iface);
    if (!known) return;
    if (!up) this.ospf!.deactivateInterface(iface);
    else if (known.state === 'Down') this.ospf!.interfaceUp(iface);
  }

  refreshInterfaces(): void {
    this.activateOspfInterfaces();
    this.refreshOspfRedistribution();
  }

  private activateOspfInterfaces(): void {
    if (!this.ospf) return;

    const ports = this.deps.ports();
    const declared = ports.map(port => ({
      name: port.name, ip: port.ip, mask: port.mask,
    }));
    for (const matched of this.ospf.matchInterfaces(declared)) {
      const settings = this.ospfConfig.interfaces.find(
        entry => entry.iface === matched.name);
      const authType = authTypeOf(settings?.authentication);
      const authentication = {
        authType,
        authKey: authType === 1 ? (settings?.md5Keys[0]?.key ?? '') : undefined,
        md5Keys: new Map((settings?.md5Keys ?? []).map(entry => [entry.id, entry.key] as const)),
      };
      const loopback = ports.some((port) => port.name === matched.name && port.loopback);
      this.ospf.activateInterface(
        matched.name, matched.ip, matched.mask, matched.areaId,
        loopback ? { networkType: 'loopback', cost: settings?.cost || undefined } : settings === undefined ? authentication : {
          cost: settings.cost || undefined,
          priority: settings.priority,
          networkType: engineNetworkType(settings.networkType),
          helloInterval: settings.helloIntervalSec,
          deadInterval: settings.deadIntervalSec,
          ...authentication,
        });

      if (this.ospfConfig.passiveInterfaces.includes(matched.name)) {
        this.ospf.setPassiveInterface(matched.name);
      }
    }
  }

  private ospfBfdWanted(iface: string): boolean {
    const setting = this.ospfConfig.interfaces.find(entry => entry.iface === iface)?.bfd ?? 'global';
    return setting === 'enable' || (setting === 'global' && this.ospfConfig.bfd === true);
  }

  private provisionOspfBfd(): void {
    if (!this.ospf) return;
    for (const [name, iface] of this.ospf.getInterfaces()) {
      if (!this.ospfBfdWanted(name)) continue;
      for (const neighbor of iface.neighbors.values()) {
        if (neighbor.state === 'Full') this.deps.ensureBfdSession(name, neighbor.ipAddress);
      }
    }
  }

  onBfdSessionDown(iface: string, neighborIp: string): void {
    this.ospf6Service.onBfdSessionDown(iface, neighborIp);
    if (!this.ospf || !this.ospfBfdWanted(iface)) return;
    const ospfIface = this.ospf.getInterface(iface);
    const neighbor = [...(ospfIface?.neighbors.values() ?? [])].find(entry => entry.ipAddress === neighborIp);
    if (ospfIface && neighbor) this.ospf.neighborEvent(ospfIface, neighbor, 'KillNbr');
  }

  private installOspfRoutes(): void {
    if (!this.ospf) return;
    this.provisionOspfBfd();

    const named = this.ospfConfig.distributeListIn;

    this.deps.replaceRoutes('ospf', this.ospf.getRoutes()
      .filter((route) => !named || this.inboundFilterPermits(named, route.network, route.mask))
      .map((route) => ({
        network: route.network,
        mask: route.mask,
        nextHop: route.nextHop,
        iface: route.iface,
        distance: OSPF_DISTANCE,
        metric: route.cost,
        source: 'ospf' as const,
        routeType: route.routeType,
      })));
  }

  private inboundFilterPermits(named: string, network: string, mask: string): boolean {
    const length = maskPrefixLength(mask);

    const accessList = this.accessLists.get(named);
    if (accessList) return accessListPermits(accessList, network, length);

    const prefixList = this.prefixLists.get(named);
    if (prefixList) return prefixList.evaluate(network, length) === 'permit';

    return false;
  }

  private emitOspf(iface: string, packet: OSPFPacket, destIP: string): void {
    const port = this.deps.ports().find(entry => entry.name === iface);
    if (!port) return;

    const ipPacket = createIPv4Packet(
      new IPAddress(port.ip), new IPAddress(destIP), IP_PROTO_OSPF, 1, packet, ospfWireLength(packet));

    this.deps.sendFrame(iface, {
      srcMAC: port.mac,
      dstMAC: multicastOrResolved(destIP, this.deps.resolvedMac(destIP, iface)),
      etherType: ETHERTYPE_IPV4,
      payload: ipPacket,
    });
  }

  private ripCallbacks() {
    return {
      getInterfaceVersions: (name: string) => {
        const declared = this.ripConfig.interfaces.find(entry => entry.name === name);
        if (!declared) return null;
        return { send: declared.sendVersion, receive: declared.receiveVersion };
      },
      getInterfaceAuth: (name: string) => {
        const declared = this.ripConfig.interfaces.find(entry => entry.name === name);
        if (declared?.authMode === 'text') return { mode: 'text' as const, keyId: 0, key: declared.authString ?? '' };
        if (declared?.authMode !== 'md5') return null;
        const now = this.deps.now();
        const lowest = [...(this.keyChains.get(declared.authKeychain ?? '')?.keys ?? [])]
          .filter(key => withinLifetime(key.send, now)).sort((a, b) => a.id - b.id)[0];
        return { mode: 'md5' as const, keyId: lowest?.id ?? 0, key: lowest?.key ?? '' };
      },
      getInterfaceAcceptAuth: (name: string, keyId: number) => {
        const declared = this.ripConfig.interfaces.find(entry => entry.name === name);
        if (declared?.authMode !== 'md5') return null;
        const held = this.keyChains.get(declared.authKeychain ?? '')?.keys.find(key => key.id === keyId && withinLifetime(key.accept, this.deps.now()));
        return { mode: 'md5' as const, keyId, key: held?.key ?? '' };
      },
      getPortIP: (name: string) => this.portOf(name)
        ? new IPAddress(this.portOf(name)!.ip) : null,
      getPortMask: (name: string) => this.portOf(name)
        ? new SubnetMask(this.portOf(name)!.mask) : null,
      getPortMAC: (name: string) => this.portOf(name)?.mac ?? MACAddress.broadcast(),
      getPortNames: () => this.deps.ports().map(port => port.name),
      sendFrame: (name: string, frame: EthernetFrame) => {
        this.deps.sendFrame(name, frame);
        return true;
      },
      sendIpv4ArpAware: (name: string, packet: IPv4Packet, nextHop: IPAddress) =>
        this.deps.sendArpAware(name, packet, nextHop),
      getRoutingTable: () => this.deps.selectedRoutes().map(route => ({
        network: new IPAddress(route.network),
        mask: new SubnetMask(route.mask),
        iface: route.iface,
        type: route.kind === 'connected' ? 'connected' : route.protocol ?? 'static',
        metric: route.metric ?? 0,
      })),
      installRoute: (route: RipRibRoute) => { this.holdRipRoute(route); },
      removeRoute: (network: IPAddress, mask: SubnetMask) => {
        this.deps.withdrawRoute('rip', network.toString(), mask.toString());
      },
      updateRoute: (_network: IPAddress, _mask: SubnetMask, route: RipRibRoute) => { this.holdRipRoute(route); },
      getRipVersion: () => this.ripConfig.version,
      evaluateRoutePolicy: (name: string, network: IPAddress, mask: SubnetMask) =>
        this.routePolicies.get(name) === undefined ? null
          : (this.routeMapPermits(name, network.toString(), mask.toString()) ? 'permit' as const : 'deny' as const),
    };
  }

  private holdRipRoute(route: RipRibRoute): void {
    const network = route.network.toString();
    const mask = route.mask.toString();
    if (route.metric >= RIP_METRIC_INFINITY) {
      this.deps.withdrawRoute('rip', network, mask);
      return;
    }
    this.deps.replaceRoute({
      network, mask, nextHop: route.nextHop?.toString(), iface: route.iface,
      distance: RIP_DISTANCE, metric: route.metric, source: 'rip',
    });
  }

  private portOf(name: string): RoutingPortFacts | undefined {
    return this.deps.ports().find(port => port.name === name);
  }

  private derivedRouterId(): string {
    const highest = [...this.deps.ports()].map(port => port.ip).sort().pop();
    return highest ?? '0.0.0.1';
  }
}

function multicastOrResolved(destIP: string, resolved?: MACAddress): MACAddress {
  if (destIP === '224.0.0.5' || destIP === '224.0.0.6') {
    return new MACAddress(ipv4MulticastToMac(destIP));
  }
  return resolved ?? MACAddress.broadcast();
}

function engineAreaType(type: string): 'normal' | 'stub' | 'nssa' {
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

function wildcardOf(mask: string): string {
  return mask.split('.')
    .map(octet => String(255 - Number.parseInt(octet, 10)))
    .join('.');
}

export function ripPacketOf(packet: IPv4Packet): RIPPacket | null {
  const payload = packet.payload as { type?: string } | undefined;
  if (payload?.type !== 'udp') return null;

  const udp = packet.payload as { destinationPort: number; payload: unknown };
  if (udp.destinationPort !== 520) return null;

  const rip = udp.payload as RIPPacket | undefined;
  return rip?.type === 'rip' ? rip : null;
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
