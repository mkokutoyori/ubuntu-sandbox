import type { Router, RouteEntry } from '../../Router';
import { IPAddress, SubnetMask } from '../../../core/types';
import { padToWidth } from '../cli/TextTable';
import { huaweiDisplayInterfaceName } from '../cli-utils';
import { VRP_STATIC_PREFERENCE } from '../../SwitchSvi';

export interface VrpRoute {
  readonly network: IPAddress;
  readonly mask: SubnetMask;
  readonly protocol: string;
  readonly preference: number;
  readonly cost: number;
  readonly relayed: boolean;
  readonly nextHop: string;
  readonly iface: string;
  readonly active: boolean;
  readonly processId?: number;
  readonly tag?: number;
  readonly ageMs?: number;
}

const LOCAL_HOST = '127.0.0.1';
const HOST_MASK = new SubnetMask('255.255.255.255');
const LAST_MASK_WITH_BROADCAST = 30;
const LINE_WIDTH = 80;
const RULE = '-'.repeat(78);
const FLAGS_LEGEND = 'Route Flags: R - relay, D - download to fib';
const COLUMNS = 'Destination/Mask    Proto   Pre  Cost      Flags NextHop         Interface';

const direct = (network: string, mask: SubnetMask, nextHop: string, iface: string, ageMs?: number): VrpRoute => ({
  network: new IPAddress(network), mask, protocol: 'Direct', preference: 0, cost: 0, relayed: false, nextHop, iface, active: true, ageMs,
});

export function connectedRoutes(address: IPAddress, mask: SubnetMask, iface: string, withBroadcast: boolean, ageMs?: number): VrpRoute[] {
  const host = direct(address.toString(), HOST_MASK, LOCAL_HOST, iface, ageMs);
  if (mask.toCIDR() === 32) return [host];
  return [
    direct(address.networkAddress(mask).toString(), mask, address.toString(), iface, ageMs), host,
    ...(withBroadcast && mask.toCIDR() <= LAST_MASK_WITH_BROADCAST
      ? [direct(address.broadcastAddress(mask).toString(), HOST_MASK, LOCAL_HOST, iface, ageMs)] : []),
  ];
}

export function inLoopBackRoutes(withBroadcast: boolean, ageMs?: number): VrpRoute[] {
  const local = (network: string, mask = HOST_MASK) => direct(network, mask, LOCAL_HOST, 'InLoopBack0', ageMs);
  return [
    local('127.0.0.0', new SubnetMask('255.0.0.0')), local(LOCAL_HOST),
    ...(withBroadcast ? [local('127.255.255.255'), local('255.255.255.255')] : []),
  ];
}

const DYNAMIC_PROTOCOLS: Readonly<Record<string, string>> = { rip: 'RIP', eigrp: 'EIGRP' };

function protocolName(route: RouteEntry): string {
  if (route.type === 'bgp') return route.routeType === 'ibgp' ? 'IBGP' : 'EBGP';
  if (route.type !== 'ospf') return DYNAMIC_PROTOCOLS[route.type] ?? 'Static';
  if (route.routeType?.includes('nssa')) return 'O_NSSA';
  return route.routeType?.includes('external') ? 'O_ASE' : 'OSPF';
}

function learnedRoute(router: Router, route: RouteEntry, active: boolean, ageMs: number): VrpRoute {
  const iface = router.egressInterfaceOf(route);
  const isStatic = route.type === 'static' || route.type === 'default';
  return {
    network: route.network, mask: route.mask, protocol: protocolName(route), preference: route.ad, cost: route.metric ?? 0,
    relayed: route.type === 'bgp' || (isStatic && route.ifaceConfigured !== true && !/^null/i.test(iface)),
    nextHop: route.nextHop?.toString() ?? '0.0.0.0', iface, active, ageMs, tag: route.tag,
    processId: route.type === 'ospf' ? router._getOSPFEngineInternal()?.getProcessId() : route.type === 'rip' ? 1 : undefined,
  };
}

export function publicRoutes(router: Router): VrpRoute[] {
  const now = router.getMonotonicClockMs();
  const installed = new Set(router.installedRoutes());
  const learned = router.getRoutingTable().flatMap((route) => {
    const ageMs = now - (route.installedAt ?? now);
    if (route.type !== 'connected') return [learnedRoute(router, route, installed.has(route), ageMs)];
    if (!installed.has(route)) return [];
    const address = router.getPort(route.iface)?.getIPAddress();
    return address && address.isInSameSubnet(route.network, route.mask)
      ? connectedRoutes(address, route.mask, route.iface, true, ageMs)
      : [direct(route.network.toString(), route.mask, LOCAL_HOST, route.iface, ageMs)];
  });
  return [...learned, ...inLoopBackRoutes(true, router.getUptimeMs())];
}

export interface SwitchRoute {
  readonly network: IPAddress;
  readonly mask: SubnetMask;
  readonly nextHop?: IPAddress;
  readonly preference?: number;
  readonly address?: IPAddress;
  readonly iface: string;
  readonly proto: 'connected' | 'static';
}

export function switchRoutes(held: readonly SwitchRoute[]): VrpRoute[] {
  const key = (route: SwitchRoute): string => `${route.network}/${route.mask.toCIDR()}`;
  const usable = held.filter((route) => route.iface !== '-');
  const preferenceOf = (route: SwitchRoute): number => (route.proto === 'connected' ? 0 : route.preference ?? VRP_STATIC_PREFERENCE);
  const best = new Map<string, number>();
  for (const route of usable) best.set(key(route), Math.min(best.get(key(route)) ?? Infinity, preferenceOf(route)));
  return [
    ...held.flatMap((route) => (route.address
      ? connectedRoutes(route.address, route.mask, route.iface, false)
      : [{
        network: route.network, mask: route.mask, protocol: 'Static', preference: preferenceOf(route), cost: 0, relayed: true,
        nextHop: route.nextHop?.toString() ?? '0.0.0.0', iface: route.iface,
        active: route.iface !== '-' && best.get(key(route)) === preferenceOf(route),
      }])),
    ...inLoopBackRoutes(false),
  ];
}

const prefixOf = (route: VrpRoute): string => `${route.network}/${route.mask.toCIDR()}`;

const inOrder = (routes: readonly VrpRoute[]): VrpRoute[] => [...routes].sort((a, b) =>
  a.network.toUint32() - b.network.toUint32() || a.mask.toCIDR() - b.mask.toCIDR() || a.preference - b.preference);

function wrapped(line: string): string[] {
  return line.length <= LINE_WIDTH ? [line] : [line.slice(0, LINE_WIDTH), ...wrapped(line.slice(LINE_WIDTH))];
}

function rows(routes: readonly VrpRoute[]): string[] {
  let previous = '';
  return inOrder(routes).flatMap((route) => {
    const prefix = prefixOf(route);
    const shown = prefix === previous ? '' : `${padToWidth(route.network.toString(), 15, 'right')}/${route.mask.toCIDR()}`;
    previous = prefix;
    const flags = `${route.relayed ? 'R' : ''}${route.active ? 'D' : ''}`;
    return wrapped(`${padToWidth(shown, 20)}${padToWidth(route.protocol, 8)}${padToWidth(String(route.preference), 5)}`
      + `${padToWidth(String(route.cost), 10)}${padToWidth(flags, 3, 'right')}   ${padToWidth(route.nextHop, 16)}${huaweiDisplayInterfaceName(route.iface)}`);
  });
}

const counted = (routes: readonly VrpRoute[]): string =>
  `         Destinations : ${padToWidth(String(new Set(routes.map(prefixOf)).size), 9)}Routes : ${padToWidth(String(routes.length), 9)}`;

export function routingTable(routes: readonly VrpRoute[]): string {
  const active = routes.filter((route) => route.active);
  return [FLAGS_LEGEND, RULE, 'Routing Tables: Public', counted(active), '', COLUMNS, '', ...rows(active)].join('\n');
}

const PROTOCOL_FAMILIES: Readonly<Record<string, readonly string[]>> = {
  direct: ['Direct'], static: ['Static'], ospf: ['OSPF', 'O_ASE', 'O_NSSA'], rip: ['RIP'], bgp: ['IBGP', 'EBGP'], isis: ['ISIS'], unr: ['Unr'],
};

export function routingTableOfProtocol(routes: readonly VrpRoute[], protocol: string): string | null {
  const family = PROTOCOL_FAMILIES[protocol.toLowerCase()];
  if (family === undefined) return null;
  const title = protocol.toLowerCase() === 'direct' || protocol.toLowerCase() === 'static'
    ? `${protocol[0].toUpperCase()}${protocol.slice(1).toLowerCase()}` : protocol.toUpperCase();
  const held = routes.filter((route) => family.includes(route.protocol));
  const section = (status: string, shown: readonly VrpRoute[]): string[] => [
    `${title} routing table status : <${status}>`, counted(shown), ...(shown.length === 0 ? [] : ['', COLUMNS, '', ...rows(shown)]),
  ];
  return [
    FLAGS_LEGEND, RULE, `Public routing table : ${title}`, counted(held), '',
    ...section('Active', held.filter((route) => route.active)), '', ...section('Inactive', held.filter((route) => !route.active)),
  ].join('\n');
}

export function routingTableTowards(routes: readonly VrpRoute[], destination: IPAddress, mask?: SubnetMask): string {
  const covering = routes.filter((route) => route.active && (mask === undefined
    ? destination.isInSameSubnet(route.network, route.mask)
    : route.mask.toCIDR() === mask.toCIDR() && route.network.equals(destination.networkAddress(mask))));
  const longest = Math.max(...covering.map((route) => route.mask.toCIDR()));
  const matches = covering.filter((route) => route.mask.toCIDR() === longest);
  if (matches.length === 0) return 'Route does not exist.';
  return [FLAGS_LEGEND, RULE, 'Routing Table : Public', `Summary Count : ${matches.length}`, COLUMNS, '', ...rows(matches)].join('\n');
}

const PRIORITIES: Readonly<Record<string, string>> = { Direct: 'high', IBGP: 'low', EBGP: 'low' };

function ageOf(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const two = (value: number) => String(value).padStart(2, '0');
  const days = Math.floor(seconds / 86400);
  return `${days > 0 ? `${days}d` : ''}${two(Math.floor(seconds / 3600) % 24)}h${two(Math.floor(seconds / 60) % 60)}m${two(seconds % 60)}s`;
}

function detail(route: VrpRoute): string[] {
  const flags = `${route.relayed ? 'R' : ' '}${route.active ? 'D' : ''}`.trimEnd();
  return [
    `Destination: ${prefixOf(route)}`,
    `     Protocol: ${padToWidth(route.protocol, 17)}Process ID: ${route.processId ?? 0}`,
    `   Preference: ${padToWidth(String(route.preference), 23)}Cost: ${route.cost}`,
    `      NextHop: ${padToWidth(route.nextHop, 18)}Neighbour: ${route.protocol.endsWith('BGP') ? route.nextHop : '0.0.0.0'}`,
    `        State: ${padToWidth(`${route.active ? 'Active' : 'Inactive'} Adv`, 24)}Age: ${ageOf(route.ageMs ?? 0)}`,
    `          Tag: ${padToWidth(String(route.tag ?? 0), 19)}Priority: ${PRIORITIES[route.protocol] ?? 'medium'}`,
    `        Label: ${padToWidth('NULL', 20)}QoSInfo: 0x0`,
    '   IndirectID: 0x0              ',
    ` RelayNextHop: ${padToWidth('0.0.0.0', 18)}Interface: ${huaweiDisplayInterfaceName(route.iface)}`,
    `     TunnelID: ${padToWidth('0x0', 22)}Flags: ${flags}`,
  ];
}

export function routingTableVerbose(routes: readonly VrpRoute[]): string {
  return [`${FLAGS_LEGEND}, T - to vpn-instance`, RULE, 'Routing Tables: Public', counted(routes), '',
    ...inOrder(routes).flatMap((route) => ['', ...detail(route)])].join('\n');
}

export function displayRoutingTable(routes: readonly VrpRoute[], args: readonly string[]): string | null {
  const [word, value] = args;
  if (word === undefined) return routingTable(routes);
  if (IPAddress.isValid(word)) {
    const mask = value === undefined ? undefined : /^\d+$/.test(value) ? SubnetMask.fromCIDR(Number(value)) : new SubnetMask(value);
    return routingTableTowards(routes, new IPAddress(word), mask);
  }
  if (word.toLowerCase() === 'verbose') {
    return args.length > 1 || routes.some((route) => route.ageMs === undefined) ? null : routingTableVerbose(routes);
  }
  if (word.toLowerCase() === 'protocol' && value !== undefined) return routingTableOfProtocol(routes, value);
  return null;
}
