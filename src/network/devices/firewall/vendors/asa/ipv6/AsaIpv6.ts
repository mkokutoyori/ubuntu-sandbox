import { IPv6Address } from '@/network/core/types';
import type { AsaFirewall } from '../AsaFirewall';

export interface AsaIpv6Address { readonly address: string; readonly length: number; readonly eui64: boolean }

export interface AsaAdvertisedPrefix {
  readonly prefix: string;
  readonly length: number;
  readonly validSec: number;
  readonly preferredSec: number;
  readonly offLink: boolean;
  readonly noAutoconfig: boolean;
  readonly noAdvertise: boolean;
}

export const IPV6_ND_DEFAULTS: Readonly<Record<'dadAttempts' | 'nsIntervalMs' | 'reachableMs' | 'raIntervalMs' | 'raLifetimeSec' | 'validSec' | 'preferredSec', number>> = Object.freeze({ dadAttempts: 1, nsIntervalMs: 1000, reachableMs: 0, raIntervalMs: 200_000, raLifetimeSec: 1800, validSec: 2_592_000, preferredSec: 604_800 });

export class AsaIpv6Interface {
  enabled = false;
  linkLocal?: string;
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

  active(): boolean { return this.enabled || this.addresses.length > 0 || this.linkLocal !== undefined; }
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
    if (settings.linkLocal !== undefined) port.configureIPv6(new IPv6Address(settings.linkLocal), 64);
    for (const typed of settings.addresses) this.fw.configureIpv6Interface(name, this.addressOn(name, typed).toString(), typed.length);
    this.fw.setIpv6AllowAccess(name, ['ping']);
    const advertised = settings.addresses.map((typed) => ({ prefix: this.addressOn(name, typed).getNetworkPrefix(typed.length), prefixLength: typed.length }))
      .filter(({ prefix, prefixLength }) => !settings.prefixes.some((held) => held.length === prefixLength && sameNetwork6(held.prefix, prefix.toString(), prefixLength)));
    engine.configureRA(name, {
      enabled: !settings.suppressesRa, suppressAll: settings.suppressesRa, interval: settings.raIntervalMs, routerLifetime: settings.raLifetimeSec, managedFlag: settings.managed, otherConfigFlag: settings.other,
      declaredPrefixesOnly: true,
      prefixes: [
        ...advertised.map((each) => ({ ...each, onLink: true, autonomous: true, validLifetime: IPV6_ND_DEFAULTS.validSec, preferredLifetime: IPV6_ND_DEFAULTS.preferredSec })),
        ...settings.prefixes.filter(({ noAdvertise }) => !noAdvertise).map((held) => ({
          prefix: new IPv6Address(held.prefix), prefixLength: held.length, onLink: !held.offLink, autonomous: !held.noAutoconfig, validLifetime: held.validSec, preferredLifetime: held.preferredSec,
        })),
      ],
    });
    if (!settings.suppressesRa) engine.advertiseOnInterface(name);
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
      this.interfaces.delete(name);
      this.apply(name);
    }
  }
}
