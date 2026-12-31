import type {
  KeyLifetime, OspfDatabaseFacts, OspfInterfaceFacts, OspfNeighborFacts, OspfStatusFacts, RipDatabaseRow,
} from './DynamicRoutingTypes';
import {
  IPAddress, MACAddress, RIP_METRIC_INFINITY, SubnetMask,
  type EthernetFrame, type IPv4Packet, type RIPPacket,
} from '../../../core/types';
import type { IPv6Packet } from '../../../core/types';
import { inSameSubnet, ipToUint32, isMulticastIpv4, networkAddress } from '../../../core/ip';
import type { OSPFEngine } from '../../../ospf/OSPFEngine';
import type { OSPFInterface, OSPFPacket } from '../../../ospf/types';

import { RIP_TIMERS } from '../../../core/constants';
import { RIPEngine } from '../../../rip/RIPEngine';
import {
  AccessListStore, accessListPermits, maskPrefixLength,
  type AccessList, type PrefixList,
} from './AccessList';
import { IpPrefixListStore } from '../../router/policy/IpPrefixList';
import { RoutePolicyStore, type RoutePolicyApply } from '../../router/policy/RoutePolicy';
import { AsPathListStore } from '../../router/policy/AsPathList';
import { CommunityListStore } from '../../router/policy/CommunityList';
import type { IEventBus } from '../../../../events/EventBus';
import type { TcpSocket, TcpStack } from '../../../tcp/TcpStack';
import {
  RIP_DEFAULTS,
  type RipRedistribution,
  type BgpConfiguration, type EigrpConfiguration, type OspfConfiguration, type Ospf6Configuration, type RipConfiguration, type RouteMapPatch, type AsPathListPatch, type CommunityListPatch, type KeyChainPatch,
} from './DynamicRoutingTypes';
import { FirewallBgp } from './FirewallBgp';
import { FirewallEigrp } from './FirewallEigrp';
import type { EigrpPacket } from '../../../eigrp/packets';
import { FirewallOspf, highestAddress } from './FirewallOspf';
import { FirewallOspf6, type FirewallOspf6Deps } from './FirewallOspf6';
import type { FirewallRoute } from '../l3/RouteTable';
import { redistributableRoutes, type RedistributableRoute } from './redistribution';

export interface RoutingPortFacts {
  readonly name: string;
  readonly ip: string;
  readonly mask: string;
  readonly mac: MACAddress;
  readonly loopback: boolean;
  readonly up: boolean;
  readonly bandwidthKbps?: number;
  readonly delayUsec?: number;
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
  readonly nextHopTowards: (ip: string) => { readonly iface: string; readonly nextHop: string; readonly route?: FirewallRoute } | undefined;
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

export type RoutingSource = 'rip' | 'ospf' | 'bgp' | 'eigrp';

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
const SINGLE_OSPF_PROCESS = 1;

interface RipRibRoute {
  readonly network: IPAddress;
  readonly mask: SubnetMask;
  readonly nextHop?: IPAddress;
  readonly iface: string;
  readonly metric: number;
}

export class FirewallRouting {
  private readonly bgpService: FirewallBgp;
  private readonly ospf6Processes = new Map<number, FirewallOspf6>();
  private readonly eigrpService: FirewallEigrp;
  private rip: RIPEngine | null = null;
  private readonly accessLists = new AccessListStore();
  private readonly prefixLists = new IpPrefixListStore();
  private readonly routePolicies = new RoutePolicyStore();
  private readonly asPathLists = new AsPathListStore();
  private readonly keyChains = new Map<string, KeyChainPatch>();
  private readonly communityLists = new CommunityListStore();
  private readonly ospfProcesses = new Map<number, FirewallOspf>();
  private ripConfig: RipConfiguration = RIP_DEFAULTS;

  constructor(private readonly deps: FirewallRoutingDeps) {
    this.bgpService = new FirewallBgp({
      deviceId: deps.deviceId,
      bus: deps.bus,
      tcp: deps.tcp,
      egressToward: deps.egressToward,
      nextHopTowards: deps.nextHopTowards,
      ports: deps.ports,
      connectedRoutes: deps.connectedRoutes,
      selectedRoutes: deps.selectedRoutes,
      replaceRoutes: (routes) => {
        deps.replaceRoutes('bgp', routes.map((route) => ({ ...route, source: 'bgp' as const })));
        this.redistributeAfterChangeOf('bgp');
      },
      routesOfProcess: (processId) => this.ospfRoutesOf(processId),
      removeRoutes: () => {
        deps.removeRoutes('bgp');
        this.redistributeAfterChangeOf('bgp');
      },
      listen: deps.listenBgp,
      prefixLists: () => this.prefixLists,
      judgeRoute: (name, route) => this.judgeRoute(name, route),
      routePolicies: () => this.routePolicies,
      asPathLists: () => this.asPathLists,
      communityLists: () => this.communityLists,
      ipv6: deps.ipv6,
      ipv6RoutesOfProcess: (processId) => this.ospf6Processes.get(processId)?.learnedRoutes() ?? [],
    });
    this.eigrpService = new FirewallEigrp({
      deviceId: deps.deviceId,
      bus: deps.bus,
      ports: deps.ports,
      sendFrame: deps.sendFrame,
      sendArpAware: deps.sendArpAware,
      selectedRoutes: deps.selectedRoutes,
      routesOfProcess: (processId) => this.ospfRoutesOf(processId),
      replaceRoutes: (routes) => { deps.replaceRoutes('eigrp', routes); },
      removeRoutes: () => { deps.removeRoutes('eigrp'); },
      judgeRoute: (name, route) => this.judgeRoute(name, route),
      routesChanged: () => { this.redistributeAfterChangeOf('eigrp'); },
    });
  }

  applyOspf6(config: Ospf6Configuration, processId = SINGLE_OSPF_PROCESS): void { this.getOspf6(processId).apply(config); }

  removeOspf6(processId: number): void {
    const removed = this.ospf6Processes.get(processId);
    this.ospf6Processes.delete(processId);
    removed?.stop();
  }

  getOspf6(processId = SINGLE_OSPF_PROCESS): FirewallOspf6 {
    const known = this.ospf6Processes.get(processId);
    if (known !== undefined) return known;
    const { deviceId, bus, ipv6, sendFrame, ensureBfdSession } = this.deps;
    const created = new FirewallOspf6({
      processId, deviceId, bus, ...ipv6, sendFrame, ensureBfdSession,
      fallbackRouterId: () => this.derivedRouterId(),
      permitsRoute: (routeMap, network, prefixLength) => this.routePolicyPermits(routeMap, network, prefixLength),
      routesOfProcess: (other) => this.ospf6Processes.get(other)?.learnedRoutes() ?? [],
      routesChanged: () => { this.ospf6RoutesChanged(processId); },
    });
    this.ospf6Processes.set(processId, created);
    return created;
  }

  private ospf6RoutesChanged(processId: number): void {
    this.bgpService.scheduleReadvertisement();
    for (const [other, process] of this.ospf6Processes) {
      if (other === processId) continue;
      process.reinstallRoutes();
      if (process.redistributesFromProcess(processId)) process.refreshRedistribution();
    }
  }

  receiveOspf6(iface: string, packet: IPv6Packet): void { for (const process of this.ospf6Processes.values()) process.receive(iface, packet); }

  refreshOspf6Interfaces(): void {
    for (const process of this.ospf6Processes.values()) process.refreshInterfaces();
    this.bgpService.scheduleReadvertisement();
  }

  refreshOspf6Redistribution(): void {
    for (const process of this.ospf6Processes.values()) process.refreshRedistribution();
    this.bgpService.scheduleReadvertisement();
  }

  applyBgp(config: BgpConfiguration): string | undefined {
    return this.bgpService.apply(config);
  }

  getBgp(): FirewallBgp { return this.bgpService; }

  applyEigrp(config: EigrpConfiguration): string | undefined { return this.eigrpService.apply(config); }

  getEigrp(): FirewallEigrp { return this.eigrpService; }

  private ospfRoutesOf(processId: number): readonly LearnedRoute[] { return this.ospfProcesses.get(processId)?.learnedRoutes() ?? []; }

  private redistributeAfterChangeOf(source: RoutingSource): void {
    for (const process of this.ospfProcesses.values()) {
      if (process.redistributesFrom(source)) process.refreshRedistribution();
    }
    if (this.eigrpService.redistributesFrom(source)) this.eigrpService.converge();
  }

  applyRip(config: RipConfiguration): string | undefined {
    this.ripConfig = config;
    if (!config.enabled) {
      this.stopRip();
      return undefined;
    }

    if (!this.rip) {
      this.rip = new RIPEngine(this.deps.deviceId, this.deps.hostname(), this.ripCallbacks(),
        { addsHopOnReceipt: config.addsHopOnReceipt !== false });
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
    engine.setAutoSummary(config.autoSummary === true);
    const sources = ['connected', 'static', 'ospf', 'eigrp', 'bgp'] as const;
    for (const source of sources) engine.removeRedistribution(source);
    for (const entry of config.redistribute) {
      const source = sources.find(candidate => candidate === entry.source);
      if (source === undefined) continue;
      if (entry.processId === undefined && entry.keepsMetric !== true && entry.routeMap === undefined) engine.setRedistribution(source, entry.metric === 0 ? undefined : entry.metric);
      else engine.setRedistributionSeed(source, ({ network, mask }) => this.ripMetricOf(entry, network.toString(), mask.toString()));
    }
    this.redistributeAfterChangeOf('rip');
    return undefined;
  }

  private ripMetricOf(entry: RipRedistribution, network: string, mask: string): number | null {
    const route = redistributableRoutes(entry, { selectedRoutes: this.deps.selectedRoutes, routesOfProcess: (processId) => this.ospfRoutesOf(processId) })
      .find((candidate) => candidate.network === network && candidate.mask === mask);
    if (route === undefined) return null;
    const applied = entry.routeMap === undefined ? {} : this.judgeRoute(entry.routeMap, route);
    if (applied === null) return null;
    const metric = applied.cost ?? (entry.keepsMetric === true ? route.metric ?? 0 : entry.metric);
    return Math.min(Math.max(metric, 1), RIP_METRIC_INFINITY);
  }

  applyOspf(config: OspfConfiguration, processId = SINGLE_OSPF_PROCESS): string | undefined {
    return this.ospfProcess(processId).apply(config);
  }

  removeOspf(processId: number): void {
    this.ospfProcesses.get(processId)?.stop();
    this.ospfProcesses.delete(processId);
  }

  runningOspf(): readonly FirewallOspf[] {
    return [...this.ospfProcesses.values()].filter((process) => process.getEngine() !== null);
  }

  ospfProcess(processId = SINGLE_OSPF_PROCESS): FirewallOspf {
    const known = this.ospfProcesses.get(processId);
    if (known !== undefined) return known;
    const { deviceId, bus, ports, selectedRoutes, sendFrame, resolvedMac, ensureBfdSession, sendArpAware, nextHopTowards } = this.deps;
    const created = new FirewallOspf({
      processId, deviceId, bus, ports, selectedRoutes, sendFrame, resolvedMac, ensureBfdSession, sendArpAware, nextHopTowards,
      judgeRoute: (name, route) => this.judgeRoute(name, route),
      inboundFilterPermits: (name, network, mask) => this.inboundFilterPermits(name, network, mask),
      prefixListPermits: (name, network, mask) => this.prefixListPermits(name, network, mask),
      routesOfProcess: (other) => this.ospfRoutesOf(other),
      routesChanged: () => {
        this.installOspfRoutes();
        for (const process of this.ospfProcesses.values()) {
          if (process.redistributesFromProcess(processId)) process.refreshRedistribution();
        }
        if (this.eigrpService.redistributesFrom('ospf')) this.eigrpService.converge();
      },
    });
    this.ospfProcesses.set(processId, created);
    return created;
  }

  refreshOspfRedistribution(): void {
    for (const process of this.ospfProcesses.values()) process.refreshRedistribution();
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

  getAsPathLists(): AsPathListStore { return this.asPathLists; }

  getCommunityLists(): CommunityListStore { return this.communityLists; }

  getRoutePolicies(): RoutePolicyStore { return this.routePolicies; }

  routeMapPermits(name: string, network: string, mask: string): boolean {
    return this.routePolicyPermits(name, network, maskPrefixLength(mask));
  }

  judgeRoute(name: string, { network, mask, nextHop, iface, metric, routeType }: RedistributableRoute): RoutePolicyApply | null {
    const verdict = this.routePolicies.get(name)?.evaluate(
      { network, prefixLength: maskPrefixLength(mask), asPath: [], communities: [], nextHop, iface, metric, routeType },
      this.prefixLists, this.asPathLists, this.communityLists);
    return verdict === undefined || verdict.action === 'deny' ? null : verdict.apply ?? {};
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
    this.refreshOspf6Redistribution();
  }

  removePrefixList6(name: string): void {
    if (this.prefixLists.remove(name, 'ipv6')) this.refreshOspf6Redistribution();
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

  getOspfConfiguration(): OspfConfiguration { return this.ospfProcess().getConfiguration(); }

  clearOspfProcess(processId = SINGLE_OSPF_PROCESS): boolean {
    return this.ospfProcesses.get(processId)?.clear() ?? false;
  }

  restartRoutingSoftware(): void {
    for (const process of this.ospfProcesses.values()) process.restartSoftware();
    for (const process of this.ospf6Processes.values()) process.restartRoutingSoftware();
  }

  resumeOspfAfterTakeover(): void {
    for (const process of this.ospfProcesses.values()) process.resumeAfterTakeover();
    for (const process of this.ospf6Processes.values()) process.resumeAfterTakeover();
  }

  getOspf(): OSPFEngine | null { return this.ospfProcesses.get(SINGLE_OSPF_PROCESS)?.getEngine() ?? null; }

  clearOspfProcesses(): void {
    for (const process of this.ospfProcesses.values()) process.clear();
    for (const process of this.ospf6Processes.values()) process.clearProcess();
  }

  powerLost(): void {
    this.stopRip();
    for (const process of this.ospfProcesses.values()) process.stop();
    for (const process of this.ospf6Processes.values()) process.stop();
    this.eigrpService.stop();
    this.bgpService.powerLost();
  }

  boot(): void {
    this.applyRip(this.ripConfig);
    for (const process of this.ospfProcesses.values()) process.boot();
    for (const process of this.ospf6Processes.values()) process.boot();
    this.eigrpService.boot();
    this.bgpService.boot();
  }

  private stopRip(): void {
    this.rip?.stop();
    this.rip = null;
    this.deps.removeRoutes('rip');
    this.redistributeAfterChangeOf('rip');
  }

  receiveRip(iface: string, source: IPAddress, packet: RIPPacket): void {
    if (this.deps.runsDaemons()) this.rip?.processPacket(iface, source, packet);
  }

  receiveEigrp(iface: string, source: IPAddress, destination: IPAddress, packet: EigrpPacket): void {
    if (this.deps.runsDaemons()) this.eigrpService.receive(iface, source, destination, packet);
  }

  receiveOspf(iface: string, source: string, packet: OSPFPacket): void {
    if (!this.deps.runsDaemons()) return;
    this.runningOspf().find((process) => process.getEngine()?.getInterface(iface) !== undefined)?.receive(iface, source, packet);
  }

  ospfInterface(iface: string): OSPFInterface | undefined {
    return this.runningOspf().map((process) => process.getEngine()?.getInterface(iface)).find((known) => known !== undefined);
  }

  ospfNeighbors(): readonly OspfNeighborFacts[] { return this.ospfProcess().neighbors(); }

  ospfDatabase(): OspfDatabaseFacts | null { return this.ospfProcess().database(); }

  ospfStatus(): OspfStatusFacts | null { return this.ospfProcess().status(); }

  ospfInterfaces(): readonly OspfInterfaceFacts[] { return this.ospfProcess().interfaces(); }

  linkChanged(iface: string, up: boolean): void {
    this.refreshOspf6Interfaces();
    for (const process of this.ospfProcesses.values()) process.linkChanged(iface, up);
    this.eigrpService.linkChanged(iface, up);
    if (!up) this.ripLinkLost(iface);
    this.refreshOspfRedistribution();
  }

  private ripLinkLost(iface: string): void {
    const port = this.portOf(iface);
    if (port === undefined) return;
    const mask = new SubnetMask(port.mask);
    this.rip?.onInterfaceDown(iface, new IPAddress(port.ip).networkAddress(mask), mask);
  }

  refreshInterfaces(): void {
    for (const process of this.ospfProcesses.values()) process.refreshInterfaces();
  }

  onBfdSessionDown(iface: string, neighborIp: string): void {
    for (const process of this.ospf6Processes.values()) process.onBfdSessionDown(iface, neighborIp);
    for (const process of this.ospfProcesses.values()) process.onBfdSessionDown(iface, neighborIp);
  }

  private installOspfRoutes(): void {
    const best = new Map<string, { readonly distance: number; readonly processId: number }>();
    const offered = [...this.ospfProcesses].flatMap(([processId, process]) => process.learnedRoutes().map((route) => ({ processId, route })));
    for (const { processId, route } of offered) {
      const prefix = `${route.network}/${route.mask}`;
      const held = best.get(prefix);
      if (held === undefined || route.distance < held.distance) best.set(prefix, { distance: route.distance, processId });
    }
    this.deps.replaceRoutes('ospf', offered
      .filter(({ processId, route }) => best.get(`${route.network}/${route.mask}`)?.processId === processId)
      .map(({ route }) => route));
  }

  private prefixListPermits(name: string, network: string, mask: string): boolean {
    const list = this.prefixLists.get(name);
    return list === undefined || list.evaluate(network, maskPrefixLength(mask)) === 'permit';
  }

  hears(packet: IPv4Packet): boolean {
    const destination = packet.destinationIP.toString();
    return isMulticastIpv4(destination) || this.deps.ports().some((port) => port.ip === destination);
  }

  refreshOspfPolicies(): void { for (const process of this.ospfProcesses.values()) process.refreshPolicies(); }

  private inboundFilterPermits(named: string, network: string, mask: string): boolean {
    const length = maskPrefixLength(mask);

    const accessList = this.accessLists.get(named);
    if (accessList) return accessListPermits(accessList, network, length);

    const prefixList = this.prefixLists.get(named);
    if (prefixList) return prefixList.evaluate(network, length) === 'permit';

    return false;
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
        if (declared?.authKey !== undefined) return { mode: declared.authMode ?? 'text', keyId: declared.authKey.id, key: declared.authKey.key };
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
        if (declared.authKey !== undefined) return { mode: 'md5' as const, keyId, key: declared.authKey.id === keyId ? declared.authKey.key : '' };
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
        this.redistributeAfterChangeOf('rip');
      },
      updateRoute: (_network: IPAddress, _mask: SubnetMask, route: RipRibRoute) => { this.holdRipRoute(route); },
      getRipVersion: () => this.ripConfig.version,
      permitsRoute: (direction: 'in' | 'out', iface: string, network: IPAddress, mask: SubnetMask, source?: string) =>
        (this.ripConfig.distributions ?? []).every((held) => held.direction !== direction || (held.iface !== undefined && held.iface !== iface)
          || (held.source !== undefined && held.source !== source) || held.filter.permits(network.toString(), mask.toString())),
      originatesDefault: () => {
        const map = this.ripConfig.defaultRouteMap;
        return map === undefined || this.deps.selectedRoutes().some((route) => this.judgeRoute(map, route) !== null);
      },
      evaluateRoutePolicy: (name: string, network: IPAddress, mask: SubnetMask) =>
        this.routePolicies.get(name) === undefined ? null
          : (this.routeMapPermits(name, network.toString(), mask.toString()) ? 'permit' as const : 'deny' as const),
    };
  }

  private holdRipRoute(route: RipRibRoute): void {
    this.placeRipRoute(route);
    this.redistributeAfterChangeOf('rip');
  }

  private placeRipRoute(route: RipRibRoute): void {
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
    return highestAddress(this.deps.ports());
  }
}

export function ripPacketOf(packet: IPv4Packet): RIPPacket | null {
  const payload = packet.payload as { type?: string } | undefined;
  if (payload?.type !== 'udp') return null;

  const udp = packet.payload as { destinationPort: number; payload: unknown };
  if (udp.destinationPort !== 520) return null;

  const rip = udp.payload as RIPPacket | undefined;
  return rip?.type === 'rip' ? rip : null;
}
