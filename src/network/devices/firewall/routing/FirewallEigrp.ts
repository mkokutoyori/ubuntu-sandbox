import type { IEventBus } from '../../../../events/EventBus';
import { networkAddress } from '../../../core/ip';
import { createIPv4Packet, ETHERTYPE_IPV4, IP_PROTO_EIGRP, IPAddress, SubnetMask, type EthernetFrame, type IPv4Packet } from '../../../core/types';
import { EIGRPEngine, type EigrpOriginatedPrefix, type EigrpSeedMetric } from '../../../eigrp/EIGRPEngine';
import { eigrpWireLength } from '../../../eigrp/EigrpPacketBytes';
import { EIGRP_DEFAULT_HELLO_SEC, EIGRP_DEFAULT_HOLD_SEC, EIGRP_MULTICAST_IP, type EigrpExternalProtocol, type EigrpPacket } from '../../../eigrp/packets';
import { linkDestinationFor } from '../../../layers/internet/Ipv4Egress';
import type { ConnectedNetwork } from '../../../routing/RoutingPeerLocator';
import { EIGRP_DEFAULTS, type EigrpConfiguration, type EigrpInterfaceSettings } from './DynamicRoutingTypes';
import type { LearnedRoute, RoutingPortFacts } from './FirewallRouting';
import { highestAddress, wildcardOf } from './FirewallOspf';
import { redistributableRoutes, type RedistributionDeps, type RouteMapJudge } from './redistribution';

export interface FirewallEigrpDeps extends RedistributionDeps {
  readonly deviceId: string;
  readonly bus: () => IEventBus;
  readonly ports: () => readonly RoutingPortFacts[];
  readonly sendFrame: (iface: string, frame: EthernetFrame) => void;
  readonly sendArpAware: (iface: string, packet: IPv4Packet, nextHop: IPAddress) => void;
  readonly replaceRoutes: (routes: readonly LearnedRoute[]) => void;
  readonly removeRoutes: () => void;
  readonly routesChanged: () => void;
  readonly judgeRoute: RouteMapJudge;
}

const takesInterfaceMetric = (source: string): boolean => source === 'connected' || source === 'static';

export class FirewallEigrp {
  private engine: EIGRPEngine | null = null;
  private config: EigrpConfiguration = EIGRP_DEFAULTS;
  private routerIdInForce = '';
  private installed = '';

  constructor(private readonly deps: FirewallEigrpDeps) {}

  getEngine(): EIGRPEngine | null { return this.engine; }

  getConfiguration(): EigrpConfiguration { return this.config; }

  apply(config: EigrpConfiguration): string | undefined {
    const previous = this.config;
    this.config = config;
    if (!config.enabled) {
      this.stop();
      return undefined;
    }
    if (this.engine !== null && previous.asn !== config.asn) this.stop();
    const engine = this.engine ?? this.start(config);
    this.settle(engine, previous, config);
    this.converge();
    return undefined;
  }

  private start(config: EigrpConfiguration): EIGRPEngine {
    const engine = new EIGRPEngine(this.deps.deviceId);
    engine.setBus(this.deps.bus());
    engine.setDeviceContext({ connectedNetworks: () => this.connectedNetworks() });
    engine.setRedistributedPrefixes(() => this.redistributed());
    engine.setWire({ send: (iface, destination, packet) => { this.emit(iface, destination, packet); } });
    engine.setOnNeighborChange(() => { this.install(); });
    engine.setKeyResolver((iface) => this.keyOf(iface));
    this.routerIdInForce = config.routerId ?? highestAddress(this.deps.ports());
    this.engine = engine;
    engine.enable({ asn: config.asn, routerId: this.routerIdInForce });
    return engine;
  }

  private settle(engine: EIGRPEngine, previous: EigrpConfiguration, config: EigrpConfiguration): void {
    if (config.routerId !== undefined) this.routerIdInForce = config.routerId;
    else if (previous.routerId !== undefined) this.routerIdInForce = highestAddress(this.deps.ports());
    engine.configure({ routerId: this.routerIdInForce, autoSummary: config.autoSummary, distances: config.distance });
    engine.setDefaultRouteExchange(config.defaultInformation);
    engine.setRouteFilters((config.distributions ?? []).map(({ direction, iface, source, filter }) => ({
      direction, iface, source: source as EigrpExternalProtocol | undefined,
      permits: (network, prefixLength) => filter.permits(network, SubnetMask.fromCIDR(prefixLength).toString()),
    })));
    engine.setSummaries(new Map(config.interfaces.filter((entry) => (entry.summaries ?? []).length > 0).map((entry) => [entry.name, entry.summaries!])));
    if (JSON.stringify(engine.getStub()) !== JSON.stringify(config.stub ?? null)) engine.setStub(config.stub ?? null);
    for (const held of [...engine.getConfig().networks]) {
      if (!config.networks.some((entry) => entry.prefix === held.network && wildcardOf(entry.mask) === held.wildcard)) {
        engine.removeNetwork(held.network, held.wildcard);
      }
    }
    engine.leaveInactiveInterfaces();
    for (const network of config.networks) engine.addNetwork({ network: network.prefix, wildcard: wildcardOf(network.mask) });
    const stated = new Map<string, string[]>();
    for (const { iface, address } of config.staticNeighbors ?? []) stated.set(iface, [...stated.get(iface) ?? [], address]);
    engine.setStaticNeighbors(stated);
    for (const port of this.deps.ports()) {
      const passive = config.passiveInterfaces.includes(port.name);
      if (engine.getConfig().passive.has(port.name) !== passive) engine.setPassive(port.name, passive);
      this.settleInterface(engine, port.name, config.interfaces.find((entry) => entry.name === port.name));
    }
  }

  stop(): void {
    if (this.engine === null) return;
    this.engine.disable();
    this.engine.shutdownTimers();
    this.engine = null;
    this.installed = '';
    this.deps.removeRoutes();
    this.deps.routesChanged();
  }

  boot(): void { this.apply(this.config); }

  receive(iface: string, source: IPAddress, destination: IPAddress, packet: EigrpPacket): void {
    if (this.engine === null) return;
    this.engine.processPacket(iface, source.toString(), packet, destination.toString() === EIGRP_MULTICAST_IP);
    this.engine.refreshFromCache();
    this.install();
  }

  linkChanged(iface: string, up: boolean): void {
    if (!up) this.engine?.onInterfaceDown(iface);
    this.converge();
  }

  clearNeighbors(matches: (neighbor: { readonly ip: string; readonly iface: string }) => boolean): void {
    this.engine?.clearNeighbors(matches);
    this.converge();
  }

  redistributesFrom(source: string): boolean {
    return this.engine !== null && this.config.redistribute.some((entry) => entry.source === source);
  }

  converge(): void {
    if (this.engine === null) return;
    this.engine.converge();
    this.install();
  }

  private settleInterface(engine: EIGRPEngine, iface: string, settings: EigrpInterfaceSettings | undefined): void {
    engine.setInterfaceTiming(iface, {
      helloSec: settings?.helloSec ?? EIGRP_DEFAULT_HELLO_SEC, holdSec: settings?.holdSec ?? EIGRP_DEFAULT_HOLD_SEC,
    });
    engine.setInterfaceSplitHorizon(iface, settings?.splitHorizon !== false);
    engine.setInterfaceAuth(iface, settings?.authentication === undefined ? null : { mode: 'md5', keyChain: iface });
  }

  private keyOf(iface: string): { id: number; secret: string } | null {
    const key = this.config.interfaces.find((entry) => entry.name === iface)?.authentication?.key;
    return key === undefined ? null : { id: key.id, secret: key.key };
  }

  private connectedNetworks(): ConnectedNetwork[] {
    return this.deps.ports().filter((port) => port.up).map((port) => ({
      network: new IPAddress(networkAddress(port.ip, port.mask)), mask: new SubnetMask(port.mask),
      iface: port.name, localIp: new IPAddress(port.ip), ...this.metricOf(port.name),
    }));
  }

  private metricOf(iface: string | undefined): EigrpSeedMetric | undefined {
    const port = this.deps.ports().find((entry) => entry.name === iface);
    return port === undefined ? undefined : { bandwidthKbps: port.bandwidthKbps, delayUsec: port.delayUsec };
  }

  private redistributed(): EigrpOriginatedPrefix[] {
    return this.config.redistribute.flatMap((entry) => redistributableRoutes(entry, this.deps).flatMap((route) => {
      const applied = entry.routeMap === undefined ? {} : this.deps.judgeRoute(entry.routeMap, route);
      if (applied === null) return [];
      const metric = applied.eigrpMetric ?? entry.metric ?? this.config.defaultMetric ?? (takesInterfaceMetric(entry.source) ? this.metricOf(route.iface) : undefined);
      return metric === undefined ? [] : [{
        network: new IPAddress(route.network), mask: new SubnetMask(route.mask),
        ...metric, external: true, externalProtocol: entry.source as EigrpExternalProtocol,
      }];
    }));
  }

  private emit(iface: string, destination: string, packet: EigrpPacket): void {
    const port = this.deps.ports().find((entry) => entry.name === iface);
    if (port === undefined || !port.up) return;
    const target = new IPAddress(destination);
    const datagram = createIPv4Packet(new IPAddress(port.ip), target, IP_PROTO_EIGRP, 1, packet, eigrpWireLength(packet));
    const group = linkDestinationFor(target);
    if (group === null) this.deps.sendArpAware(iface, datagram, target);
    else this.deps.sendFrame(iface, { srcMAC: port.mac, dstMAC: group, etherType: ETHERTYPE_IPV4, payload: datagram });
  }

  private install(): void {
    if (this.engine === null) return;
    const routes: LearnedRoute[] = this.engine.getContributedRoutes().map((route) => ({
      network: route.network.toString(), mask: route.mask.toString(), nextHop: route.nextHop?.toString(), iface: route.iface,
      distance: route.adminDistance, metric: route.metric, source: 'eigrp' as const, routeType: route.external === true ? 'external' : 'internal',
    }));
    const fingerprint = JSON.stringify(routes);
    if (fingerprint === this.installed) return;
    this.installed = fingerprint;
    this.deps.replaceRoutes(routes);
    this.deps.routesChanged();
  }
}
