import { IPv6Address, type MACAddress, type NDPRouterAdvertisement } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';
import { addressWithin } from '../dhcp/AsaDhcp6';
import { advertisementsConflict } from '@/network/icmp/RouterAdvertisementConsistency';
import { NDP_REACHABLE_TIME_MS, type NeighborParameters } from '../../../../host/NeighborCache';
import type { Port } from '../../../../../hardware/Port';
import { AsaDuplicateDetection, type WithheldAddress } from './AsaDuplicateDetection';

export interface AsaIpv6Address { readonly address: string; readonly length: number; readonly eui64: boolean; readonly standby?: string; readonly prefixName?: string }

export interface AsaAdvertisedPrefix {
  readonly prefix: string;
  readonly length: number;
  readonly validSec: number;
  readonly preferredSec: number;
  readonly offLink: boolean;
  readonly noAutoconfig: boolean;
  readonly noAdvertise: boolean;
}

interface LearnedPrefix { readonly prefix: string; readonly length: number; readonly untilMs: number }

const SLAAC_LENGTH = 64;
const LINK_LOCAL_LENGTH = 64;
const EXPIRY_CHECK_MS = 1000;
const autoconfiguredRoute = (port: string): string => `asa:autoconfig:${port}`;

export const IPV6_ND_DEFAULTS: Readonly<Record<'dadAttempts' | 'nsIntervalMs' | 'reachableMs' | 'raIntervalMs' | 'raLifetimeSec' | 'validSec' | 'preferredSec', number>> = Object.freeze({ dadAttempts: 1, nsIntervalMs: 1000, reachableMs: 0, raIntervalMs: 200_000, raLifetimeSec: 1800, validSec: 2_592_000, preferredSec: 604_800 });

export class AsaIpv6Interface {
  enabled = false;
  linkLocal?: string;
  linkLocalStandby?: string;
  autoconfig?: 'addresses' | 'default trust dhcp' | 'default trust ignore';
  readonly learned = new Map<string, LearnedPrefix>();
  defaultRouter?: { readonly gateway: string; readonly untilMs: number };
  readonly addresses: AsaIpv6Address[] = [];
  suppressesRa = false;
  managed = false;
  other = false;
  dadAttempts = IPV6_ND_DEFAULTS.dadAttempts;
  nsIntervalMs = IPV6_ND_DEFAULTS.nsIntervalMs;
  reachableMs = IPV6_ND_DEFAULTS.reachableMs;
  raIntervalMs = IPV6_ND_DEFAULTS.raIntervalMs;
  raIntervalInMs = false;
  raLifetimeSec = IPV6_ND_DEFAULTS.raLifetimeSec;
  readonly prefixes: AsaAdvertisedPrefix[] = [];

  get advertisedIntervalMs(): number { return this.nsIntervalMs === IPV6_ND_DEFAULTS.nsIntervalMs ? 0 : this.nsIntervalMs; }

  active(): boolean { return this.enabled || this.addresses.length > 0 || this.linkLocal !== undefined || this.autoconfig !== undefined; }
}

export interface AsaIpv6Route { readonly nameif: string; readonly prefix: string; readonly length: number; readonly gateway: string; readonly distance: number }

export interface AsaIpv6Neighbor { readonly address: string; readonly nameif: string; readonly mac: string }

export interface AsaIcmp6Rule { readonly permits: boolean; readonly network: string; readonly length: number; readonly type?: number; readonly nameif: string }

const ICMPV6 = 58;

export const sameNetwork6 = (left: string, right: string, length: number): boolean =>
  new IPv6Address(left).getNetworkPrefix(length).toString() === new IPv6Address(right).getNetworkPrefix(length).toString();

const routeId = ({ nameif, prefix, length, gateway }: AsaIpv6Route): string => `asa:${nameif}:${prefix}/${length}:${gateway}`;

export class AsaIpv6 {
  readonly interfaces = new Map<string, AsaIpv6Interface>();
  readonly routes: AsaIpv6Route[] = [];
  readonly neighbors: AsaIpv6Neighbor[] = [];
  readonly icmp: AsaIcmp6Rule[] = [];
  enabledEverywhere = false;
  private readonly withheld = new Map<string, readonly WithheldAddress[]>();
  readonly uniqueness = new AsaDuplicateDetection({
    usable: (name) => this.fw.carries(name),
    attempts: (name) => this.speakerFor(name).dadAttempts,
    intervalMs: (name) => this.speakerFor(name).nsIntervalMs,
    holderOf: (name, address) => this.holderOf(name, address),
    after: (milliseconds, run) => this.fw.after(milliseconds, run),
    conflicted: (name, address, holder) => { this.fw.duplicateAddress(name, address.withScopeId(null), holder); },
    settled: (name) => { this.apply(name); },
  });

  constructor(private readonly fw: AsaFirewall) {}

  withheldOn(name: string): readonly WithheldAddress[] { return this.withheld.get(name) ?? []; }

  neighborParameters(name: string): NeighborParameters {
    const { reachableMs, nsIntervalMs } = this.speakerFor(name);
    return { reachableTimeMs: reachableMs === 0 ? NDP_REACHABLE_TIME_MS : reachableMs, retransTimerMs: nsIntervalMs };
  }

  linkRestored(name: string): void {
    if (!this.runsOn(name) || this.speakerFor(name).dadAttempts === 0) return;
    const bridge = this.fw.bridgeOver(name);
    for (const each of bridge === undefined ? [name] : [bridge, name]) this.uniqueness.forget(each);
    this.apply(bridge ?? name);
  }

  private holderOf(name: string, address: IPv6Address): MACAddress | undefined {
    const port = this.fw.getPort(name);
    const idle = port?.isIPv6Enabled() === false;
    if (idle && address.isLinkLocal()) port.configureIPv6(address, LINK_LOCAL_LENGTH);
    else if (idle) port.enableIPv6();
    const holder = this.fw.getIpv6().dataPlane().holderOnLink(name, address);
    if (idle) port.disableIPv6();
    return holder === undefined || this.fw.failover().ownsMac(name, holder) ? undefined : holder;
  }

  on(port: string): AsaIpv6Interface {
    const held = this.interfaces.get(port);
    if (held !== undefined) return held;
    const fresh = new AsaIpv6Interface();
    this.interfaces.set(port, fresh);
    return fresh;
  }

  addressOn(port: string, { address, length, eui64, prefixName }: AsaIpv6Address): IPv6Address | undefined {
    if (prefixName !== undefined) {
      const delegated = this.fw.dhcp6Service().delegatedPrefix(prefixName);
      return delegated === undefined ? undefined : addressWithin(delegated, address);
    }
    const typed = new IPv6Address(address);
    if (!eui64) return typed;
    const own = IPv6Address.fromMAC(this.fw.getPort(port)!.getMAC()).getHextets().slice(4);
    const network = typed.getNetworkPrefix(Math.min(length, 64)).getHextets().slice(0, 4);
    return new IPv6Address([...network, ...own]);
  }

  private heldOn(port: string, typed: AsaIpv6Address): IPv6Address | undefined {
    if (typed.eui64 || this.fw.failover().isActive()) return this.addressOn(port, typed);
    return typed.standby === undefined ? undefined : new IPv6Address(typed.standby);
  }

  linkLocalOf(port: string): string | undefined {
    return this.runsOn(port) ? this.fw.getPort(port)?.getLinkLocalIPv6()?.withScopeId(null).toString() : undefined;
  }

  linkLocalPair(port: string, macOf: (active: boolean) => MACAddress | undefined): { readonly active: string; readonly standby: string } | undefined {
    const settings = this.interfaces.get(port);
    const derived = (role: boolean): string | undefined => { const mac = macOf(role); return mac === undefined ? undefined : IPv6Address.fromMAC(mac).toString(); };
    const active = settings?.linkLocal ?? derived(true);
    const standby = settings?.linkLocalStandby ?? derived(false);
    return settings?.active() !== true || active === undefined || standby === undefined ? undefined : { active, standby };
  }

  speakerFor(name: string): AsaIpv6Interface {
    return this.interfaces.get(this.fw.bridgeOver(name) ?? name) ?? new AsaIpv6Interface();
  }

  private runsOn(name: string): boolean {
    const bridge = this.fw.bridgeOver(name);
    return this.interfaces.get(name)?.active() === true || (bridge !== undefined && this.speakerFor(name).addresses.length > 0) || (this.enabledEverywhere && !this.fw.isBridgeInterface(name));
  }

  detectsDuplicates(): boolean { return this.fw.interfaceNames().some((name) => this.runsOn(name) && this.speakerFor(name).dadAttempts > 0); }

  holdsNetwork(name: string): boolean {
    const settings = this.interfaces.get(name);
    return settings !== undefined && (settings.addresses.length > 0 || settings.autoconfig !== undefined || this.fw.dhcp6Service().engaged(name));
  }

  enableEverywhere(on: boolean): void {
    this.enabledEverywhere = on;
    for (const name of this.fw.interfaceNames()) this.settle(name);
  }

  forget(name: string): void {
    const members = this.fw.membersOfBridge(name);
    this.interfaces.delete(name);
    for (const member of members) this.settle(member);
  }

  setAutoconfig(name: string, mode: AsaIpv6Interface['autoconfig']): void {
    const settings = this.on(name);
    settings.autoconfig = mode;
    settings.learned.clear();
    settings.defaultRouter = undefined;
    this.fw.removeIpv6StaticRoute(autoconfiguredRoute(name));
    this.apply(name);
    this.watch();
    if (mode !== undefined) this.fw.getIpv6().dataPlane().solicitRouters(name);
  }

  followsRouter(name: string): boolean { return this.interfaces.get(name)?.autoconfig?.startsWith('default') === true || this.fw.dhcp6Service().takesDefault(name); }

  private trusts(name: string, gateway: string): boolean {
    return this.interfaces.get(name)?.autoconfig !== 'default trust dhcp' || this.fw.dhcp6Service().takesDefault(name) || this.fw.dhcp6Service().lease('address', name)?.serverAddress === gateway;
  }

  reviewDefaultRouter(name: string): void {
    if (!this.followsRouter(name)) {
      this.on(name).defaultRouter = undefined;
      this.fw.removeIpv6StaticRoute(autoconfiguredRoute(name));
    }
    this.watch();
  }

  private stopWatching?: () => void;

  private watch(): void {
    if ([...this.interfaces].some(([port, { autoconfig }]) => autoconfig !== undefined || this.followsRouter(port))) { this.stopWatching ??= this.fw.every(EXPIRY_CHECK_MS, () => this.expire()); return; }
    this.stopWatching?.();
    this.stopWatching = undefined;
  }

  private expire(): void {
    const now = this.fw.now();
    for (const [name, settings] of this.interfaces) {
      const gone = [...settings.learned].filter(([, { untilMs }]) => untilMs <= now);
      for (const [key] of gone) settings.learned.delete(key);
      if (gone.length > 0) this.apply(name);
      if (settings.defaultRouter !== undefined && settings.defaultRouter.untilMs <= now) this.followRouter(name, settings, settings.defaultRouter.gateway, 0);
    }
  }

  private followRouter(name: string, settings: AsaIpv6Interface, gateway: string, lifetimeSec: number): void {
    if (settings.defaultRouter !== undefined && settings.defaultRouter.gateway !== gateway) return;
    settings.defaultRouter = lifetimeSec === 0 ? undefined : { gateway, untilMs: this.fw.now() + lifetimeSec * 1000 };
    if (lifetimeSec === 0) this.fw.removeIpv6StaticRoute(autoconfiguredRoute(name));
    else this.fw.applyIpv6StaticRoute({ id: autoconfiguredRoute(name), destination: '::', prefixLength: 0, gateway, iface: name, distance: 1, priority: 0, enabled: true });
  }

  advertised(name: string, router: IPv6Address, advertisement: NDPRouterAdvertisement): void {
    const own = this.fw.getIpv6().dataPlane().advertisementOf(name);
    if (own !== undefined && advertisementsConflict(own, advertisement)) this.fw.conflictingRouter(name, router.withScopeId(null));
    const settings = this.interfaces.get(name);
    if (settings === undefined) return;
    if (settings.autoconfig !== undefined) this.learnPrefixes(name, settings, advertisement);
    const gateway = router.withScopeId(null).toString();
    if (this.followsRouter(name) && this.trusts(name, gateway)) this.followRouter(name, settings, gateway, advertisement.routerLifetime);
  }

  private learnPrefixes(name: string, settings: AsaIpv6Interface, { options }: NDPRouterAdvertisement): void {
    let fresh = false;
    for (const option of options) {
      if (option.optionType !== 'prefix-info' || !option.autonomous || option.prefixLength !== SLAAC_LENGTH || option.prefix.isLinkLocal()) continue;
      const key = option.prefix.toString();
      fresh ||= settings.learned.has(key) !== option.validLifetime > 0;
      if (option.validLifetime === 0) settings.learned.delete(key);
      else settings.learned.set(key, { prefix: key, length: option.prefixLength, untilMs: this.fw.now() + option.validLifetime * 1000 });
    }
    if (fresh) this.apply(name);
  }

  addressesOf(name: string): readonly AsaIpv6Address[] {
    const settings = this.interfaces.get(name);
    return settings === undefined ? [] : [...settings.addresses, ...[...settings.learned.values()].map(({ prefix, length }) => ({ address: prefix, length, eui64: true }))];
  }

  apply(name: string): void {
    this.settle(name);
    for (const member of this.fw.membersOfBridge(name)) this.settle(member);
  }

  settle(name: string): void {
    const port = this.fw.getPort(name);
    const own = this.interfaces.get(name);
    if (port === undefined) return;
    const engine = this.fw.getIpv6().dataPlane();
    port.disableIPv6();
    this.withheld.delete(name);
    engine.setRoutingTable(engine.getRoutingTableInternal().filter((route) => route.type !== 'connected' || route.iface !== name));
    if (!this.runsOn(name) && !(own !== undefined && this.fw.dhcp6Service().engaged(name))) {
      this.uniqueness.forget(name);
      engine.configureRA(name, { enabled: false, suppressAll: true });
      this.fw.setIpv6AllowAccess(name, []);
      return;
    }
    port.enableIPv6();
    const carrying = this.fw.failover().isActive();
    const settings = this.speakerFor(name);
    const bridge = this.fw.bridgeOver(name);
    const linkLocal = carrying ? own?.linkLocal : own?.linkLocalStandby;
    if (linkLocal !== undefined) port.configureIPv6(new IPv6Address(linkLocal), LINK_LOCAL_LENGTH);
    const wanted = this.addressesOf(bridge ?? name).flatMap((typed) => {
      const address = this.heldOn(bridge ?? name, typed);
      const lease = typed.prefixName === undefined ? undefined : this.fw.dhcp6Service().delegatedPrefix(typed.prefixName)?.lease;
      return address === undefined ? [] : [{ address, length: typed.length, learned: settings.learned.has(typed.address) && !settings.addresses.includes(typed), valid: lease?.validLifetime ?? IPV6_ND_DEFAULTS.validSec, preferred: lease?.preferredLifetime ?? IPV6_ND_DEFAULTS.preferredSec }];
    });
    const resolved = this.unique(name, port, bridge === undefined ? wanted : []) ? wanted.filter(({ address }) => !this.withheldOn(bridge ?? name).some((held) => held.address.equals(address))) : [];
    if (bridge === undefined) for (const { address, length } of resolved) this.fw.configureIpv6Interface(name, address.toString(), length);
    if (this.fw.isBridgeInterface(name)) for (const { address, origin } of port.getIPv6Addresses()) if (origin === 'link-local') port.removeIPv6Address(address);
    this.fw.setIpv6AllowAccess(name, ['ping']);
    const advertises = carrying && !settings.suppressesRa && this.fw.advertisesOn(name);
    const advertised = resolved.filter(({ learned }) => !learned).map(({ address, length, valid, preferred }) => ({ prefix: address.getNetworkPrefix(length), prefixLength: length, validLifetime: valid, preferredLifetime: preferred }))
      .filter(({ prefix, prefixLength }) => !settings.prefixes.some((held) => held.length === prefixLength && sameNetwork6(held.prefix, prefix.toString(), prefixLength)));
    engine.configureRA(name, {
      enabled: advertises, suppressAll: !advertises, interval: settings.raIntervalMs, routerLifetime: settings.raLifetimeSec, reachableTimeMs: settings.reachableMs, retransTimerMs: settings.advertisedIntervalMs, managedFlag: settings.managed, otherConfigFlag: settings.other,
      declaredPrefixesOnly: true,
      prefixes: [
        ...advertised.map((each) => ({ ...each, onLink: true, autonomous: true })),
        ...settings.prefixes.filter(({ noAdvertise }) => !noAdvertise).map((held) => ({
          prefix: new IPv6Address(held.prefix), prefixLength: held.length, onLink: !held.offLink, autonomous: !held.noAutoconfig, validLifetime: held.validSec, preferredLifetime: held.preferredSec,
        })),
      ],
    });
    if (advertises) engine.advertiseOnInterface(name);
    this.fw.getRouting().refreshOspf6Interfaces();
    this.fw.dhcp6Service().attach(name);
  }

  private unique(name: string, port: Port, wanted: readonly { readonly address: IPv6Address; readonly length: number }[]): boolean {
    const linkLocal = this.fw.isBridgeInterface(name) ? null : port.getLinkLocalIPv6();
    this.uniqueness.retain(name, [...(linkLocal === null ? [] : [linkLocal]), ...wanted.map(({ address }) => address)]);
    const own = linkLocal === null ? 'UNIQUE' : this.uniqueness.stateOf(name, linkLocal);
    const held = wanted.map(({ address, length }) => ({ address, length, state: own === 'UNIQUE' ? this.uniqueness.stateOf(name, address) : 'TENTATIVE' as const }));
    if (own !== 'UNIQUE') held.push({ address: linkLocal!, length: LINK_LOCAL_LENGTH, state: own });
    this.withheld.set(name, held.flatMap(({ address, length, state }) => (state === 'UNIQUE' ? [] : [{ address, length, state }])));
    if (own !== 'UNIQUE') port.disableIPv6();
    return own === 'UNIQUE';
  }

  addRoute(route: AsaIpv6Route): boolean {
    const iface = this.fw.portNamed(route.nameif);
    if (iface === undefined) return false;
    this.dropRoute(route);
    this.routes.push(route);
    this.fw.applyIpv6StaticRoute({ id: routeId(route), destination: route.prefix, prefixLength: route.length, gateway: route.gateway, iface: this.fw.getInterfaceTable().addressHolderOf(iface), distance: route.distance, priority: 0, enabled: true });
    return true;
  }

  dropRoute(route: AsaIpv6Route): boolean {
    const at = this.routes.findIndex((held) => routeId(held) === routeId(route));
    if (at < 0) return false;
    this.fw.removeIpv6StaticRoute(routeId(this.routes[at]));
    this.routes.splice(at, 1);
    return true;
  }

  admits(nameif: string | undefined, traffic: { readonly protocol: number; readonly sourceIP: string; readonly icmpType?: number }): boolean {
    if (traffic.protocol !== ICMPV6) return true;
    const here = this.icmp.filter((rule) => rule.nameif === nameif);
    if (here.length === 0) return true;
    return here.find((rule) => (rule.type === undefined || rule.type === traffic.icmpType) && sameNetwork6(traffic.sourceIP, rule.network, rule.length))?.permits ?? false;
  }

  clear(): void {
    this.enableEverywhere(false);
    for (const route of [...this.routes]) this.dropRoute(route);
    this.neighbors.length = 0;
    this.icmp.length = 0;
    for (const name of [...this.interfaces.keys()]) {
      this.setAutoconfig(name, undefined);
      this.interfaces.delete(name);
      this.apply(name);
    }
  }
}
