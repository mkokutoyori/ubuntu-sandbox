import { bridgeGroupOfInterface } from '../../../l2/BridgeGroups';
import { networkAddress } from '@/network/core/ip';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import type { FirewallRoute } from '../../../l3/RouteTable';
import type { AsaFirewall } from '../AsaFirewall';
import { asaElapsed } from './asaElapsed';
import { asaOspfRouteCode } from './AsaOspfViews';

const LEGEND = [
  'Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP',
  '       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area ',
  '       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2',
  '       E1 - OSPF external type 1, E2 - OSPF external type 2, V - VPN',
  '       i - IS-IS, su - IS-IS summary, L1 - IS-IS level-1, L2 - IS-IS level-2',
  '       ia - IS-IS inter area, * - candidate default, U - per-user static route',
  '       o - ODR, P - periodic downloaded static route, + - replicated route',
];

const CODE_WIDTH = 9;
const LONGEST_INLINE_PREFIX = 24;
const CONTINUATION = ' '.repeat(11);
const THROUGH_VPN = 'connected by VPN (advertised)';
const HOST_MASK = '255.255.255.255';

const PROTOCOLS = ['bgp', 'connected', 'eigrp', 'ospf', 'rip', 'static'] as const;
export type AsaRouteProtocol = typeof PROTOCOLS[number];
export const NUMBERED_ROUTE_PROTOCOLS: readonly AsaRouteProtocol[] = ['bgp', 'eigrp', 'ospf'];

export function isAsaRouteProtocol(word: string): word is AsaRouteProtocol { return PROTOCOLS.some((protocol) => protocol === word); }

export interface RouteFilter {
  readonly protocol?: AsaRouteProtocol;
  readonly instance?: number;
  readonly iface?: string;
  readonly destination?: string;
}

interface Line {
  readonly protocol: string;
  readonly code: string;
  readonly network: string;
  readonly mask: string;
  readonly iface: string;
  readonly paths: readonly string[];
}

function codeOf(route: FirewallRoute): string {
  if (route.protocol === 'ospf') return asaOspfRouteCode(route.routeType, route.mask === '0.0.0.0');
  const letter = { bgp: 'B', eigrp: 'D', rip: 'R', vpn: 'V' }[route.protocol ?? ''] ?? 'S';
  const marked = route.mask === '0.0.0.0' ? `${letter}*` : letter;
  return route.protocol === 'eigrp' && route.routeType === 'external' ? `${marked === letter ? `${letter} ` : marked}EX` : marked;
}

function connectedLines(fw: AsaFirewall): Line[] {
  return fw.interfaceNames().flatMap((iface) => {
    const info = fw.getInterfaceTable().get(iface);
    const nameif = fw.getZoneTable().zoneOf(iface) ?? (bridgeGroupOfInterface(iface) === undefined ? undefined : iface);
    if (!info?.ip || !info.mask || nameif === undefined || fw.getInterfaceTable().addressHolderOf(iface) !== iface || !fw.interfaceForwards(iface)) return [];
    const path = [`is directly connected, ${nameif}`];
    return [
      ...(info.mask === HOST_MASK ? [] : [{ protocol: 'connected', code: 'C', network: networkAddress(info.ip, info.mask), mask: info.mask, iface, paths: path }]),
      { protocol: 'connected', code: 'L', network: info.ip, mask: HOST_MASK, iface, paths: path },
    ];
  });
}

function ageOf(fw: AsaFirewall, route: FirewallRoute): string {
  return route.protocol === undefined || route.installedAt === undefined ? '' : `${asaElapsed(fw.now() - route.installedAt)}, `;
}

function learnedLines(fw: AsaFirewall): Line[] {
  const grouped = new Map<string, FirewallRoute[]>();
  for (const route of fw.getVdom().routes.kernel()) {
    if (route.kind === 'connected' || fw.getZoneTable().zoneOf(route.iface) === undefined) continue;
    const key = `${route.network} ${route.mask}`;
    grouped.set(key, [...(grouped.get(key) ?? []), route]);
  }
  return [...grouped.values()].map((routes) => ({
    protocol: routes[0].protocol ?? 'static', code: codeOf(routes[0]), network: routes[0].network, mask: routes[0].mask, iface: routes[0].iface,
    paths: routes.map((route) => (route.protocol === 'vpn' ? `${THROUGH_VPN}, ${fw.getZoneTable().zoneOf(route.iface)}`
      : `[${route.distance}/${route.metric ?? 0}] via ${route.nextHop ?? '0.0.0.0'}, ${ageOf(fw, route)}${fw.getZoneTable().zoneOf(route.iface)}`)),
  }));
}

function render(line: Line): string[] {
  const prefix = `${line.network} ${line.mask}`;
  const head = `${padToWidth(line.code, CODE_WIDTH)}${prefix} `;
  const wraps = (line.paths[0].startsWith('[') || line.paths[0].startsWith(THROUGH_VPN)) && prefix.length > LONGEST_INLINE_PREFIX;
  if (wraps) return [head, ...line.paths.map((path) => `${CONTINUATION}${path}`)];
  return [`${head}${line.paths[0]}`, ...line.paths.slice(1).map((path) => `${CONTINUATION}${path}`)];
}

export function renderAsaRoutes(fw: AsaFirewall, filter: RouteFilter): string {
  const learned = learnedLines(fw);
  const asked = filter.destination?.split(/\s+/)[0];
  const lines = [...learned, ...connectedLines(fw)]
    .filter((line) => filter.protocol === undefined || (line.protocol === filter.protocol && fw.dynamicRouting().owns(filter.protocol, filter.instance, line)))
    .filter((line) => filter.iface === undefined || line.iface === filter.iface)
    .filter((line) => asked === undefined || networkAddress(asked, line.mask) === line.network);
  const gateway = learned.find((line) => line.mask === '0.0.0.0');
  const via = gateway === undefined ? undefined : /via (\S+),/.exec(gateway.paths[0])?.[1];
  const resort = via === undefined ? 'Gateway of last resort is not set' : `Gateway of last resort is ${via} to network 0.0.0.0`;
  return [...LEGEND, resort, '', ...lines.flatMap(render)].join('\n');
}
