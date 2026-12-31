import { IPv6Address, type MACAddress, type NDPRouterAdvertisement } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';

export interface AsaIpv6Address { readonly address: string; readonly length: number; readonly eui64: boolean; readonly standby?: string }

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

  constructor(private readonly fw: AsaFirewall) {}

  on(port: string): AsaIpv6Interface {
    const held = this.interfaces.get(port);
    if (held !== undefined) return held;
    const fresh = new AsaIpv6Interface();
    this.interfaces.set(port, fresh);
    return fresh;
  }

  addressOn(port: string, { address, length, eui64 }: AsaIpv6Address): IPv6Address {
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
    return this.interfaces.get(port)?.active() === true ? this.fw.getPort(port)?.getLinkLocalIPv6()?.withScopeId(null).toString() : undefined;
  }

  linkLocalPair(port: string, macOf: (active: boolean) => MACAddress | undefined): { readonly active: string; readonly standby: string } | undefined {
    const settings = this.interfaces.get(port);
    const derived = (role: boolean): string | undefined => { const mac = macOf(role); return mac === undefined ? undefined : IPv6Address.fromMAC(mac).toString(); };
    const active = settings?.linkLocal ?? derived(true);
    const standby = settings?.linkLocalStandby ?? derived(false);
    return settings?.active() !== true || active === undefined || standby === undefined ? undefined : { active, standby };
  }

  setAutoconfig(name: string, mode: AsaIpv6Interface['autoconfig']): void {
    const settings = this.on(name);
    settings.autoconfig = mode;
    settings.learned.clear();
    settings.defaultRouter = undefined;
    this.fw.removeIpv6StaticRoute(autoconfiguredRoute(name));
    this.apply(name);
    if (mode !== undefined) this.fw.getIpv6().dataPlane().solicitRouters(name);
    this.watch();
  }

  private stopWatching?: () => void;

  private watch(): void {
    if ([...this.interfaces.values()].some(({ autoconfig }) => autoconfig !== undefined)) { this.stopWatching ??= this.fw.every(EXPIRY_CHECK_MS, () => this.expire()); return; }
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

  advertised(name: string, router: IPv6Address, { options, routerLifetime }: NDPRouterAdvertisement): void {
    const settings = this.interfaces.get(name);
    if (settings?.autoconfig === undefined) return;
    let fresh = false;
    for (const option of options) {
      if (option.optionType !== 'prefix-info' || !option.autonomous || option.prefixLength !== SLAAC_LENGTH || option.prefix.isLinkLocal()) continue;
      const key = option.prefix.toString();
      fresh ||= settings.learned.has(key) !== option.validLifetime > 0;
      if (option.validLifetime === 0) settings.learned.delete(key);
      else settings.learned.set(key, { prefix: key, length: option.prefixLength, untilMs: this.fw.now() + option.validLifetime * 1000 });
    }
    if (fresh) this.apply(name);
    if (settings.autoconfig === 'default trust ignore') this.followRouter(name, settings, router.withScopeId(null).toString(), routerLifetime);
  }

  addressesOf(name: string): readonly AsaIpv6Address[] {
    const settings = this.interfaces.get(name);
    return settings === undefined ? [] : [...settings.addresses, ...[...settings.learned.values()].map(({ prefix, length }) => ({ address: prefix, length, eui64: true }))];
  }

  apply(name: string): void {
    const port = this.fw.getPort(name);
    const settings = this.interfaces.get(name);
    if (port === undefined) return;
    const engine = this.fw.getIpv6().dataPlane();
    port.disableIPv6();
    engine.setRoutingTable(engine.getRoutingTableInternal().filter((route) => route.type !== 'connected' || route.iface !== name));
    if (settings === undefined || !settings.active()) {
      engine.configureRA(name, { enabled: false, suppressAll: true });
      this.fw.setIpv6AllowAccess(name, []);
      return;
    }
    port.enableIPv6();
    const carrying = this.fw.failover().isActive();
    const linkLocal = carrying ? settings.linkLocal : settings.linkLocalStandby;
    if (linkLocal !== undefined) port.configureIPv6(new IPv6Address(linkLocal), 64);
    for (const typed of this.addressesOf(name)) {
      const held = this.heldOn(name, typed);
      if (held !== undefined) this.fw.configureIpv6Interface(name, held.toString(), typed.length);
    }
    this.fw.setIpv6AllowAccess(name, ['ping']);
    const advertises = carrying && !settings.suppressesRa;
    const advertised = settings.addresses.map((typed) => ({ prefix: this.addressOn(name, typed).getNetworkPrefix(typed.length), prefixLength: typed.length }))
      .filter(({ prefix, prefixLength }) => !settings.prefixes.some((held) => held.length === prefixLength && sameNetwork6(held.prefix, prefix.toString(), prefixLength)));
    engine.configureRA(name, {
      enabled: advertises, suppressAll: !advertises, interval: settings.raIntervalMs, routerLifetime: settings.raLifetimeSec, managedFlag: settings.managed, otherConfigFlag: settings.other,
      declaredPrefixesOnly: true,
      prefixes: [
        ...advertised.map((each) => ({ ...each, onLink: true, autonomous: true, validLifetime: IPV6_ND_DEFAULTS.validSec, preferredLifetime: IPV6_ND_DEFAULTS.preferredSec })),
        ...settings.prefixes.filter(({ noAdvertise }) => !noAdvertise).map((held) => ({
          prefix: new IPv6Address(held.prefix), prefixLength: held.length, onLink: !held.offLink, autonomous: !held.noAutoconfig, validLifetime: held.validSec, preferredLifetime: held.preferredSec,
        })),
      ],
    });
    if (advertises) engine.advertiseOnInterface(name);
    this.fw.getRouting().getOspf6().refreshInterfaces();
  }

  addRoute(route: AsaIpv6Route): boolean {
    const iface = this.fw.portNamed(route.nameif);
    if (iface === undefined) return false;
    this.dropRoute(route);
    this.routes.push(route);
    this.fw.applyIpv6StaticRoute({ id: routeId(route), destination: route.prefix, prefixLength: route.length, gateway: route.gateway, iface, distance: route.distance, priority: 0, enabled: true });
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
