import { IPv6Address } from '../../../../../core/types';
import { ipv6ToBigInt } from '../../../../../core/Ipv6Arithmetic';
import type { Port } from '../../../../../hardware/Port';
import type {
  IPv6RouteEntry, NeighborCacheEntry,
} from '../../../../router/IPv6DataPlane';
import { ospfRouteCode } from '../../../../../ospf/routeCodes';
import { uptimeClock } from './getViews';

export type Ipv6RoutingView = 'all' | 'static' | 'connected' | 'ospf';

const withoutZone = (address: string): string => address.split('%')[0];

const INFINITE_LIFETIME_SEC = 4_294_967_295;
const JIFFIES_PER_SECOND = 100;
const GLOBAL_SCOPE = 0;
const LINK_SCOPE = 253;
const HOST_SCOPE = 254;

export interface Ipv6AddressListFacts {
  readonly ports: readonly Port[];
  readonly indexOf: (iface: string) => number;
  readonly routes: readonly IPv6RouteEntry[];
  readonly bootMs: number;
  readonly vdom: string;
}

export function renderIpv6AddressList(facts: Ipv6AddressListFacts): string {
  const line = (index: number, name: string, flag: string, scope: number, length: number, address: string, lifetimes: readonly number[], stamp: number): string =>
    `dev=${index} devname=${name} flag=${flag} scope=${scope} prefix=${length} addr=${address} `
    + `preferred=${lifetimes[0]} valid=${lifetimes[1]} cstamp=${stamp} tstamp=${stamp}`;
  const lines: string[] = [];
  for (const port of facts.ports) {
    const installedAt = facts.routes.find(route => route.type === 'connected' && route.iface === port.getName())?.installedAtMs ?? facts.bootMs;
    const stamp = Math.max(0, Math.floor((installedAt - facts.bootMs) / 1000 * JIFFIES_PER_SECOND));
    for (const entry of port.getIPv6Addresses()) {
      const permanent = entry.origin === 'static' || entry.origin === 'link-local';
      const lifetimes = [entry.preferredLifetime, entry.validLifetime].map(seconds =>
        seconds === undefined || !Number.isFinite(seconds) ? INFINITE_LIFETIME_SEC : Math.floor(seconds));
      lines.push(line(facts.indexOf(port.getName()), port.getName(), permanent ? 'P' : '', entry.origin === 'link-local' ? LINK_SCOPE : GLOBAL_SCOPE,
        entry.prefixLength, withoutZone(entry.address.toString()), lifetimes, stamp));
    }
  }
  lines.push(line(facts.indexOf(facts.vdom), facts.vdom, 'P', HOST_SCOPE, 128, '::1', [INFINITE_LIFETIME_SEC, INFINITE_LIFETIME_SEC], 0));
  return lines.join('\n');
}

export function renderIpv6NeighborCache(
  entries: ReadonlyMap<string, NeighborCacheEntry>,
): string {
  const lines: string[] = [];
  let index = 0;
  for (const [address, entry] of entries) {
    lines.push(`ndp entry ${index++}: ${withoutZone(address)} `
      + `dev=${entry.iface} mac=${entry.mac} state=${entry.state}`);
  }
  return lines.join('\n');
}

const ROUTING_TABLE_HEADER: readonly string[] = Object.freeze([
  'IPv6 Routing Table', '',
  'Codes: K - kernel route, C - connected, S - static, R - RIP, O - OSPF,', '',
  '       IA - OSPF inter area', '',
  '       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2', '',
  '       E1 - OSPF external type 1, E2 - OSPF external type 2', '',
  '       i - IS-IS, B - BGP, V - BGP VPNv6', '',
  '       * - candidate default', '', '', '',
  'Timers: Uptime', '', '', '',
  'Routing table for VRF=0', '',
]);
const ROUTING_TABLE_TITLE = ROUTING_TABLE_HEADER.slice(-2);
const VIA_COLUMN = 8;
const LEARNED_ROUTE_PRIORITY = 1024;
const NO_ROUTE = 'No route available';

function byPrefix(left: IPv6RouteEntry, right: IPv6RouteEntry): number {
  const [first, second] = [ipv6ToBigInt(left.prefix), ipv6ToBigInt(right.prefix)];
  if (first !== second) return first < second ? -1 : 1;
  return left.prefixLength - right.prefixLength || (left.priority ?? 0) - (right.priority ?? 0);
}

function samePrefix(left: IPv6RouteEntry, right: IPv6RouteEntry): boolean {
  return left.prefixLength === right.prefixLength && left.prefix.toString() === right.prefix.toString();
}

export function renderIpv6RoutingTable(routes: readonly IPv6RouteEntry[], now: number, vdom = 'root', bootMs = now, view: Ipv6RoutingView = 'all'): string {
  const loopback: IPv6RouteEntry = {
    prefix: new IPv6Address('::1'), prefixLength: 128, nextHop: null, iface: vdom, type: 'connected', ad: 0, metric: 0, installedAtMs: bootMs,
  };
  const carried = [...routes, loopback].filter(route => view === 'all' || (route.type === 'default' ? 'static' : route.type) === view);
  const installed = (view === 'ospf' ? carried : carried
    .filter(route => !routes.some(other => samePrefix(route, other) && other.ad < route.ad)))
    .sort(byPrefix);
  if (view === 'ospf' && installed.length === 0) return NO_ROUTE;
  return [...(view === 'all' ? ROUTING_TABLE_HEADER : ROUTING_TABLE_TITLE), ...installed.map((route, position) => {
    const prefix = `${route.prefix}/${route.prefixLength}`;
    const age = uptimeClock((now - (route.installedAtMs ?? bootMs)) / 1000);
    if (route.type === 'connected') return `${'C'.padEnd(VIA_COLUMN)}${prefix} via ::, ${route.iface}, ${age}`;
    const isDefault = route.prefixLength === 0;
    const code = route.type === 'ospf' ? ospfRouteCode(route.routeType, isDefault) : isDefault ? 'S*' : 'S';
    const head = `${code.padEnd(VIA_COLUMN)}${prefix} `;
    const continued = position > 0 && samePrefix(installed[position - 1], route);
    return `${continued ? ' '.repeat(head.length) : head}[${route.ad}/${route.metric}] via ${route.nextHop ?? '::'}, ${route.iface}, ${age}, [${route.priority ?? (route.type === 'ospf' ? LEARNED_ROUTE_PRIORITY : 0)}/0]`;
  })].join('\n');
}
