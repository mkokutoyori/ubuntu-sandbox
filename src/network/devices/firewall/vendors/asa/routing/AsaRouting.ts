import { inSameSubnet } from '@/network/core/ip';
import { SubnetMask } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { areaKey, ospfConfigurationOf, ospfInterfaceLines, ospfRouterLines, type AsaNamedPort, type AsaOspfProcess } from './AsaOspfState';
import { BGP_DEFAULTS, EIGRP_DEFAULTS, RIP_DEFAULTS, type NamedRouteFilter } from '../../../routing/DynamicRoutingTypes';
import { eigrpConfigurationOf, eigrpInterfaceLines, eigrpRouterLines, MICROSECONDS_PER_DELAY_UNIT } from './AsaEigrpState';
import { ripConfigurationOf, ripInterfaceLines, ripRouterLines } from './AsaRipState';
import { bgpAccessLists, bgpConfigurationOf, bgpRouterLines } from './AsaBgpState';
import type { AsaRunningRouters } from './redistributedSource';
import { ospf6ConfigurationOf, type AsaOspf6Interface, type AsaOspf6Process } from './AsaOspf6State';
import { AsaBgpLists } from './AsaBgpLists';
import { AsaKeyChains } from './AsaKeyChains';
import { AsaRouteMaps } from './AsaRouteMaps';
import { AsaRoutingState } from './AsaRoutingState';

const ROUTER_PROTOCOLS = ['ospf', 'eigrp', 'rip', 'bgp'] as const;
type AsaRouterProtocol = typeof ROUTER_PROTOCOLS[number];

export class AsaRouting {
  readonly state = new AsaRoutingState();

  readonly prefixDescriptions = new Map<string, string>();
  readonly ospf6 = new Map<number, AsaOspf6Process>();
  readonly bfdTimers = new Map<string, { readonly txMs: number; readonly rxMs: number; readonly multiplier: number }>();
  readonly ospf6Interfaces = new Map<string, AsaOspf6Interface>();
  private readonly appliedOspf6 = new Map<number, string>();
  private compiledFilters = '';
  readonly routeMaps: AsaRouteMaps;
  readonly keyChains: AsaKeyChains;
  readonly bgpLists: AsaBgpLists;

  constructor(private readonly fw: AsaFirewall) {
    this.bgpLists = new AsaBgpLists(() => fw.getRouting());
    this.keyChains = new AsaKeyChains({ localMs: () => fw.localNow(), utcMs: () => fw.deviceClock().utcMs(fw.localNow()) });
    this.routeMaps = new AsaRouteMaps({
      addressPasses: (acl, address, mask) => fw.accessPolicy().admitsRoute(acl, address, mask),
      ipv6AddressPasses: (acl, address) => fw.accessPolicy().admitsAddress(acl, address),
      prefixLists: () => fw.getRouting().getPrefixLists(), nameOf: (port) => fw.getZoneTable().zoneOf(port),
      asPathPasses: (list, asPath) => fw.getRouting().getAsPathLists().get(list)?.evaluate(asPath) === 'permit',
      communitiesPass: (list, communities, exact) => fw.getRouting().getCommunityLists().get(list)?.evaluate(communities, exact) === 'permit',
    });
  }

  policiesChanged(): void {
    this.fw.accessPolicy().refresh();
    this.routeMaps.install(this.fw.getRouting().getRoutePolicies());
    this.fw.getRouting().refreshOspfPolicies();
    this.refresh();
  }

  accessListsUsed(): readonly string[] { return [...this.routeMaps.accessListsUsed(), ...this.filteringLists()]; }

  private filteringLists(): readonly string[] {
    const { bgp, eigrp, rip } = this.state;
    return [
      ...(bgp === undefined ? [] : bgpAccessLists(bgp)), ...(eigrp?.distributions ?? []).map(({ acl }) => acl),
      ...(eigrp?.defaultLists.values() ?? []), ...(rip?.distributions ?? []).map(({ acl }) => acl),
    ];
  }

  private compileFilters(): void {
    const wanted = this.filteringLists().join(' ');
    if (wanted === this.compiledFilters) return;
    this.compiledFilters = wanted;
    this.fw.accessPolicy().refresh();
  }

  routeFilter(name: string): NamedRouteFilter {
    const policy = this.fw.accessPolicy();
    return { name, permits: (network, mask) => policy.lists.get(name) === undefined || policy.admitsRoute(name, network, mask) };
  }

  prefixFilter(name: string): NamedRouteFilter {
    const listed = () => this.fw.getRouting().getPrefixLists().get(name);
    return { name: `prefix ${name}`, permits: (network, mask) => listed() === undefined || listed()!.evaluate(network, new SubnetMask(mask).toCIDR()) === 'permit' };
  }

  ports(): readonly AsaNamedPort[] {
    return this.fw.interfaceNames().flatMap((port) => {
      const nameif = this.fw.getZoneTable().zoneOf(port);
      return nameif === undefined ? [] : [{ port, nameif }];
    });
  }

  applyOspf(process: AsaOspfProcess): string {
    const ports = this.ports().map((named) => {
      const { ip, mask, mtu } = this.fw.getInterfaceTable().get(named.port) ?? {};
      return { ...named, area: this.areaOf(process, named.port), ip, mask, mtu };
    });
    return this.fw.getRouting().applyOspf(ospfConfigurationOf(process, ports, this.state.ospfInterfaces, this.running(), this.keyChains), process.pid) ?? '';
  }

  private areaOf(process: AsaOspfProcess, port: string): string | undefined {
    const ip = this.fw.getInterfaceTable().get(port)?.ip;
    const typed = ip === undefined ? undefined : process.networks.find((entry) => inSameSubnet(ip, entry.network, entry.mask))?.area;
    return typed === undefined ? undefined : areaKey(process, typed);
  }

  removeOspf(pid: number): void {
    this.state.ospf.delete(pid);
    this.fw.getRouting().removeOspf(pid);
  }

  applyEigrp(): void {
    const process = this.state.eigrp;
    this.compileFilters();
    this.fw.getRouting().applyEigrp(process === undefined ? EIGRP_DEFAULTS : eigrpConfigurationOf(process, this.ports(), this.state.eigrpInterfaces, this.running(), (acl) => this.routeFilter(acl)));
  }

  applyOspf6(): void {
    const ports = this.ports().map((named) => ({ ...named, mtu: this.fw.getPort(named.port)?.getIPv6MTU() ?? 1500 }));
    for (const pid of [...this.appliedOspf6.keys()].filter((held) => !this.ospf6.has(held))) {
      this.appliedOspf6.delete(pid);
      this.fw.getRouting().removeOspf6(pid);
    }
    for (const [pid, process] of this.ospf6) {
      const wanted = ospf6ConfigurationOf(process, this.ospf6Interfaces, ports);
      const text = JSON.stringify(wanted);
      if (text === this.appliedOspf6.get(pid)) continue;
      this.appliedOspf6.set(pid, text);
      this.fw.getRouting().applyOspf6(wanted, pid);
    }
  }

  applyRip(): void {
    const process = this.state.rip;
    this.compileFilters();
    this.fw.getRouting().applyRip(process === undefined ? RIP_DEFAULTS
      : ripConfigurationOf(process, this.ports(), this.state.ripInterfaces, this.running(), (acl) => this.routeFilter(acl)));
  }

  applyBgp(): void {
    const process = this.state.bgp;
    this.compileFilters();
    const configuration = process === undefined ? BGP_DEFAULTS : bgpConfigurationOf(process, this.running(), { byAccessList: (acl) => this.routeFilter(acl), byPrefixList: (list) => this.prefixFilter(list) });
    const watched = (ip: string): boolean => this.bfdTimers.has(this.fw.bfdSettings().portToward(ip) ?? '');
    this.fw.applyBgpWithBfd({ ...configuration, neighbours: configuration.neighbours.map((peer) => ({ ...peer, bfd: peer.bfd === true && watched(peer.ip) })) });
    if (this.bfdTimers.size === 0) return;
    const wanted = this.fw.getRouting().getBgp().bfdNeighbours();
    const agent = this.fw.getBfdAgent();
    for (const session of [...agent.listSessions()]) if (!wanted.includes(session.neighborIp)) agent.removeSession(session.iface, session.neighborIp);
  }

  private running(): AsaRunningRouters {
    const { eigrp, bgp } = this.state;
    return { eigrp: eigrp?.asn, bgp: bgp?.asn, keepsInternalBgp: bgp?.redistributesInternal === false };
  }

  setDelay(port: string, tensOfMicroseconds: number | undefined): void {
    if (tensOfMicroseconds === undefined) this.state.delays.delete(port);
    else this.state.delays.set(port, tensOfMicroseconds);
    this.fw.getPort(port)?.setDelayUs(tensOfMicroseconds === undefined ? null : tensOfMicroseconds * MICROSECONDS_PER_DELAY_UNIT);
  }

  refresh(): void {
    for (const process of this.state.ospf.values()) this.applyOspf(process);
    this.applyOspf6();
    if (this.state.eigrp !== undefined) this.applyEigrp();
    if (this.state.rip !== undefined) this.applyRip();
    if (this.state.bgp !== undefined) this.applyBgp();
  }

  owns(protocol: string, instance: number | undefined, route: { readonly network: string; readonly mask: string }): boolean {
    if (instance === undefined) return true;
    if (protocol !== 'ospf') return (protocol === 'eigrp' || protocol === 'bgp') && this.runs(protocol, instance);
    return this.state.ospf.has(instance) && this.fw.getRouting().ospfProcess(instance).learnedRoutes()
      .some((learned) => learned.network === route.network && learned.mask === route.mask);
  }

  routerLines(): string[] {
    return [
      ...[...this.state.ospf.values()].flatMap(ospfRouterLines),
      ...(this.state.eigrp === undefined ? [] : eigrpRouterLines(this.state.eigrp)),
      ...(this.state.rip === undefined ? [] : ripRouterLines(this.state.rip)),
      ...(this.state.bgp === undefined ? [] : bgpRouterLines(this.state.bgp)),
    ];
  }

  interfaceLines(port: string): string[] {
    const delay = this.state.delays.get(port);
    return [
      ...(delay === undefined ? [] : [` delay ${delay}`]),
      ...ospfInterfaceLines(this.state.ospfInterfaces.get(port)),
      ...eigrpInterfaceLines(this.state.eigrpInterfaces.get(port)),
      ...ripInterfaceLines(this.state.ripInterfaces.get(port)),
    ];
  }

  forgetInterfaces(): void {
    this.state.ospfInterfaces.clear();
    this.state.eigrpInterfaces.clear();
    this.state.ripInterfaces.clear();
    this.ospf6Interfaces.clear();
    this.bfdTimers.clear();
    for (const port of [...this.state.delays.keys()]) this.setDelay(port, undefined);
    this.refresh();
  }

  clear(protocol?: string, instance?: string): boolean {
    if (protocol === undefined) return ROUTER_PROTOCOLS.every((each) => this.clearProtocol(each));
    const known = ROUTER_PROTOCOLS.find((each) => each === protocol);
    if (known === undefined) return false;
    if (instance === undefined) return this.clearProtocol(known);
    return this.runs(known, Number(instance)) && this.clearProtocol(known, Number(instance));
  }

  private runs(protocol: AsaRouterProtocol, instance: number): boolean {
    if (protocol === 'rip') return false;
    return protocol === 'ospf' ? this.state.ospf.has(instance) : this.state[protocol]?.asn === instance;
  }

  private clearProtocol(protocol: AsaRouterProtocol, instance?: number): boolean {
    if (protocol === 'ospf') {
      for (const pid of instance === undefined ? [...this.state.ospf.keys()] : [instance]) this.removeOspf(pid);
      return true;
    }
    this.state[protocol] = undefined;
    if (protocol === 'eigrp') this.applyEigrp();
    else if (protocol === 'rip') this.applyRip();
    else this.applyBgp();
    this.refresh();
    return true;
  }
}
