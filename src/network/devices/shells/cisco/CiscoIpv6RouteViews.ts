import type { Router } from '../../Router';
import type { IPv6RouteEntry } from '../../router/IPv6DataPlane';
import { IPv6Address } from '../../../core/types';
import { padToWidth } from '../cli/TextTable';

const LEGEND = [
  'Codes: C - Connected, L - Local, S - Static, U - Per-user Static route',
  '       B - BGP, HA - Home Agent, MR - Mobile Router, R - RIP',
  '       H - NHRP, I1 - ISIS L1, I2 - ISIS L2, IA - ISIS interarea',
  '       IS - ISIS summary, D - EIGRP, EX - EIGRP external, NM - NEMO',
  '       ND - ND Default, NDp - ND Prefix, DCE - Destination, NDr - Redirect',
  '       O - OSPF Intra, OI - OSPF Inter, OE1 - OSPF ext 1, OE2 - OSPF ext 2',
  '       ON1 - OSPF NSSA ext 1, ON2 - OSPF NSSA ext 2, la - LISP alt',
  '       lr - LISP site-registrations, ld - LISP dyn-eid, a - Application',
] as const;

const OSPF_CODES: Readonly<Record<string, string>> = {
  'intra-area': 'O', 'inter-area': 'OI', 'external-type1': 'OE1', 'external-type2': 'OE2', 'nssa-external-type1': 'ON1', 'nssa-external-type2': 'ON2',
};
const OSPF_KINDS: Readonly<Record<string, string>> = {
  O: 'intra area', OI: 'inter area', OE1: 'external type 1', OE2: 'external type 2', ON1: 'NSSA external type 1', ON2: 'NSSA external type 2',
};

const HOST_PREFIX_LENGTH = 128;
const ROUTE_OVERHEAD_BYTES = 192;
const ROUTE_MEMORY_BYTES = 216;
const MULTICAST = { prefix: new IPv6Address('ff00::'), prefixLength: 8 };

export type Ipv6RouteSource = 'connected' | 'local' | 'static' | 'ospf';

interface RibRoute {
  readonly code: string;
  readonly source: Ipv6RouteSource;
  readonly prefix: IPv6Address;
  readonly prefixLength: number;
  readonly distance: number;
  readonly metric: number;
  readonly paths: string[];
}

const upper = (address: IPv6Address): string => address.toString().split('%')[0].toUpperCase();
const nameOf = ({ prefix, prefixLength }: Pick<RibRoute, 'prefix' | 'prefixLength'>): string => `${upper(prefix)}/${prefixLength}`;

function pathOf(route: IPv6RouteEntry): string {
  if (route.nextHop === null) return `via ${route.iface}, directly connected`;
  const named = route.type === 'ospf' || route.ifaceConfigured === true;
  return `via ${upper(route.nextHop)}${named && route.iface !== '' ? `, ${route.iface}` : ''}`;
}

const sourceOf = (route: IPv6RouteEntry): Ipv6RouteSource =>
  (route.type === 'connected' ? 'connected' : route.type === 'ospf' ? 'ospf' : 'static');

const codeOf = (route: IPv6RouteEntry): string =>
  ({ connected: 'C', local: 'L', static: 'S', ospf: OSPF_CODES[String(route.routeType)] ?? 'O' })[sourceOf(route)];

function bestRoutes(router: Router): RibRoute[] {
  const best = new Map<string, RibRoute>();
  for (const route of router._getIPv6RoutingTableInternal()) {
    const key = nameOf(route);
    const held = best.get(key);
    const candidate: RibRoute = {
      code: codeOf(route), source: sourceOf(route), prefix: route.prefix, prefixLength: route.prefixLength,
      distance: route.ad, metric: route.metric, paths: [pathOf(route)],
    };
    const gap = held === undefined ? -1 : candidate.distance - held.distance || candidate.metric - held.metric;
    if (gap < 0) best.set(key, candidate);
    else if (gap === 0 && held!.source === candidate.source && !held!.paths.includes(candidate.paths[0])) held!.paths.push(candidate.paths[0]);
  }
  return [...best.values()];
}

function localRoutes(router: Router, connected: readonly RibRoute[]): RibRoute[] {
  const served = new Set(connected.map(nameOf));
  const receives = (prefix: IPv6Address, prefixLength: number, iface: string, code: string): RibRoute =>
    ({ code, source: 'local', prefix, prefixLength, distance: 0, metric: 0, paths: [`via ${iface}, receive`] });
  const addresses = [...router._getPortsInternal()].flatMap(([iface, port]) => port.getIPv6Addresses()
    .filter(({ address, prefixLength }) => !address.isLinkLocal() && served.has(nameOf({ prefix: address.getNetworkPrefix(prefixLength), prefixLength })))
    .map(({ address, prefixLength }) => receives(address, HOST_PREFIX_LENGTH, iface, prefixLength === HOST_PREFIX_LENGTH ? 'LC' : 'L')));
  return [...addresses, receives(MULTICAST.prefix, MULTICAST.prefixLength, 'Null0', 'L')];
}

function inPrefixOrder(left: RibRoute, right: RibRoute): number {
  const [a, b] = [left.prefix.getHextets(), right.prefix.getHextets()];
  const at = a.findIndex((group, index) => group !== b[index]);
  return at < 0 ? left.prefixLength - right.prefixLength : a[at] - b[at];
}

function ribOf(router: Router): RibRoute[] {
  const learned = bestRoutes(router);
  const local = localRoutes(router, learned.filter(({ source }) => source === 'connected'));
  const received = new Set(local.map(nameOf));
  return [...learned.filter((route) => !(route.source === 'connected' && received.has(nameOf(route)))), ...local].sort(inPrefixOrder);
}

const rowsOf = (route: RibRoute): string[] => [
  `${padToWidth(route.code, 4)}${nameOf(route)} [${route.distance}/${route.metric}]`,
  ...route.paths.map((path) => `     ${path}`),
];

export function showIpv6Route(router: Router, only?: Ipv6RouteSource): string {
  const rib = ribOf(router);
  const shown = only === undefined ? rib
    : rib.filter(({ source, code }) => source === only || (only === 'connected' && code === 'LC'));
  return [`IPv6 Routing Table - default - ${rib.length} entries`, ...LEGEND, ...shown.flatMap(rowsOf)].join('\n');
}

const tallied = (label: string, count: number): string =>
  `${padToWidth(label, 16)}${padToWidth(String(count), 12)}${padToWidth(String(count * ROUTE_OVERHEAD_BYTES), 12)}${count * ROUTE_MEMORY_BYTES}`;

export function showIpv6RouteSummary(router: Router): string {
  const rib = ribOf(router);
  const counted = (source: Ipv6RouteSource, code?: string): number =>
    rib.filter((route) => route.source === source && (code === undefined || route.code === code)).length;
  const processId = router._getOSPFv3EngineInternal()?.getProcessId();
  const lengths = new Map<number, number>();
  for (const { prefixLength } of rib) lengths.set(prefixLength, (lengths.get(prefixLength) ?? 0) + 1);
  return [
    `IPv6 routing table name is default(0) global scope - ${rib.length} entries`,
    'IPv6 routing table default maximum-paths is 16',
    'Route Source    Networks    Overhead    Memory (bytes)',
    tallied('connected', counted('connected')),
    tallied('local', counted('local')),
    tallied('ND', 0),
    '  Default: 0  Prefix: 0  Destination: 0  Redirect: 0',
    ...(processId === undefined ? [] : [
      tallied(`ospf ${processId}`, counted('ospf')),
      `  Intra-area: ${counted('ospf', 'O')}  Inter-area: ${counted('ospf', 'OI')}  External-1: ${counted('ospf', 'OE1')}  External-2: ${counted('ospf', 'OE2')}`,
      `  NSSA External 1: ${counted('ospf', 'ON1')}  NSSA External 2: ${counted('ospf', 'ON2')}`,
    ]),
    tallied('static', counted('static')),
    `  Static: ${counted('static')}  Per-user static: 0`,
    tallied('Total', rib.length),
    '',
    '  Number of prefixes:',
    `    ${[...lengths].sort(([a], [b]) => a - b).map(([length, count]) => `/${length}: ${count}`).join(', ')}`,
  ].join('\n');
}

function wantedPrefix(words: string): { address: IPv6Address; length: number | undefined } | null {
  const [text, length] = words.split('/');
  try {
    return { address: new IPv6Address(text), length: length === undefined ? undefined : Number(length) };
  } catch {
    return null;
  }
}

function originOf(router: Router, route: RibRoute): string {
  if (route.source === 'ospf') return `"ospf ${router._getOSPFv3EngineInternal()?.getProcessId()}"`;
  return route.source === 'static' ? '"static"' : '"connected"';
}

function kindOf(route: RibRoute): string {
  if (route.source === 'ospf') return `, type ${OSPF_KINDS[route.code]}`;
  return route.source === 'static' ? '' : `, type ${route.source === 'local' ? 'receive' : 'connected'}`;
}

function routingPath(path: string): string {
  const [first, detail] = path.replace(/^via /, '').split(', ');
  if (detail === 'directly connected') return `directly connected via ${first}`;
  return detail === 'receive' ? `receive via ${first}` : [first, detail].filter(Boolean).join(', ');
}

export function showIpv6RouteEntry(router: Router, destination: string): string | null {
  const wanted = wantedPrefix(destination);
  if (wanted === null) return null;
  const { address, length } = wanted;
  const found = ribOf(router)
    .filter((route) => (length === undefined ? address.isInSameSubnet(route.prefix, route.prefixLength)
      : route.prefixLength === length && upper(route.prefix) === upper(address)))
    .sort((a, b) => b.prefixLength - a.prefixLength)[0];
  if (found === undefined) return '% Route not found';
  return [
    `Routing entry for ${nameOf(found)}`,
    `  Known via ${originOf(router, found)}, distance ${found.distance}, metric ${found.metric}${kindOf(found)}`,
    `  Route count is ${found.paths.length}/${found.paths.length}, share count 0`,
    '  Routing paths:',
    ...found.paths.map((path) => `    ${routingPath(path)}`),
  ].join('\n');
}
