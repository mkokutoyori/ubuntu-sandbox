import { IPAddress } from '@/network/core/types';
import { fortiFirmwareVersion } from '../FortiFirmware';
import { ospfRouteCode } from '@/network/ospf/routeCodes';
import { cpuStatesLines, memoryLine } from './systemLoad';
import type { SystemLoad } from '../../../health/SystemLoad';
import {
  renderTable, FIXED_TABLE, type TableStyle, padToWidth } from '../../../../shells/cli/TextTable';
import type { InterfaceTable } from '../../../l3/InterfaceTable';
import type { BgpPathRow } from '../../../../../bgp/BGPEngine';
import { samePrefix, type FirewallRoute, type RouteTable } from '../../../l3/RouteTable';
import type { Firewall } from '../../../Firewall';
import type { SslVpnSessionMode } from '../../../vpn/SslVpnSessionTable';
import type { ArpService } from '../../../l3/ArpService';
import type { SecurityRule } from '../../../model/SecurityRule';
import type { BgpSummaryFacts, BgpAdvertisedRoutes } from '../../../routing/DynamicRoutingTypes';

function clusterLines(facts: SystemStatusFacts): string[] {
  if (facts.cluster === undefined) return [];
  return [
    `Cluster uptime: ${spelledUptime(facts.cluster.uptimeMs)}`,
    `Cluster state change time: ${facts.cluster.stateChangeTime}`,
  ];
}

function spelledUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 86400)} days,`
    + ` ${Math.floor((seconds % 86400) / 3600)} hours,`
    + ` ${Math.floor((seconds % 3600) / 60)} minutes,`
    + ` ${seconds % 60} seconds`;
}

export function platformName(model: string): string {
  return `${model}-KVM`;
}

export interface SystemClusterFacts {
  readonly uptimeMs: number;
  readonly stateChangeTime: string;
}

export interface SystemStatusFacts {
  readonly model: string;
  readonly version: string;
  readonly build: string;
  readonly buildDate: string;
  readonly branch: string;
  readonly versionSuffix: string;
  readonly x86_64: boolean;
  readonly fortiguard: readonly string[];
  readonly fipsCcMode: string;
  readonly lastRebootReason: string;
  readonly serial: string;
  readonly hostname: string;
  readonly operationMode: string;
  readonly vdom: string;
  readonly maxVdoms: number;
  readonly vdomsInNat: number;
  readonly vdomsInTransparent: number;
  readonly vdomConfiguration: string;
  readonly haMode: string;
  readonly cluster?: SystemClusterFacts;
  readonly licenseStatus: string;
  readonly vmCpus: number;
  readonly vmCpusAllowed: number;
  readonly vmMemoryMb: number;
  readonly vmMemoryMbAllowed: number;
  readonly logDisk: string;
  readonly systemTime: string;
}

export function renderSystemStatus(facts: SystemStatusFacts): string {
  return [
    `Version: ${platformName(facts.model)} ${fortiFirmwareVersion(facts)}`,
    ...facts.fortiguard,
    `Serial-Number: ${facts.serial}`,
    `License Status: ${facts.licenseStatus}`,
    `VM Resources: ${facts.vmCpus} CPU/${facts.vmCpusAllowed} allowed,`
    + ` ${facts.vmMemoryMb} MB RAM/${facts.vmMemoryMbAllowed} MB allowed`,
    `Log hard disk: ${facts.logDisk}`,
    `Hostname: ${facts.hostname}`,
    `Operation Mode: ${facts.operationMode}`,
    `Current virtual domain: ${facts.vdom}`,
    `Max number of virtual domains: ${facts.maxVdoms}`,
    `Virtual domains status: ${facts.vdomsInNat} in NAT mode,`
    + ` ${facts.vdomsInTransparent} in TP mode`,
    `Virtual domain configuration: ${facts.vdomConfiguration}`,
    `FIPS-CC mode: ${facts.fipsCcMode}`,
    `Current HA mode: ${facts.haMode}`,
    ...clusterLines(facts),
    `Branch point: ${facts.build}`,
    `Release Version Information: ${facts.branch}`,
    ...(facts.x86_64 ? ['FortiOS x86-64: Yes'] : []),
    `System time: ${facts.systemTime}`,
    `Last reboot reason: ${facts.lastRebootReason}`,
  ].join('\n');
}

export interface PerformanceFacts {
  readonly load: SystemLoad;
  readonly uptimeMs: number;
}

const AVERAGE_WINDOWS: readonly number[] = Object.freeze([1, 10, 30]);

function windowLabel(minutes: number): string {
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

export function renderPerformanceStatus(facts: PerformanceFacts): string {
  const seconds = Math.floor(facts.uptimeMs / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const load = facts.load;

  const networkUsage = AVERAGE_WINDOWS.map((window) => {
    const kbps = load.averageKbps(window);
    return `${kbps.inbound} / ${kbps.outbound} kbps in ${windowLabel(window)}`;
  }).join(', ');
  const sessions = AVERAGE_WINDOWS.map((window) =>
    `${load.averageSessions(window)} sessions in ${windowLabel(window)}`).join(', ');
  const setupRate = AVERAGE_WINDOWS.map((window) =>
    `${load.averageSetupRate(window)} sessions per second in last `
    + `${windowLabel(window)}`).join(', ');

  return [
    ...cpuStatesLines(load),
    memoryLine(load.memory()),
    `Average network usage: ${networkUsage}`,
    `Average sessions: ${sessions}`,
    `Average session setup rate: ${setupRate}`,
    `Virus caught: 0 total in 1 minute`,
    `IPS attacks blocked: 0 total in 1 minute`,
    `Uptime: ${days} days, ${hours} hours, ${minutes} minutes`,
  ].join('\n');
}

export interface InterfaceStatusFacts {
  readonly name: string;
  readonly mode: string;
  readonly ip: string;
  readonly ipv6: string;
  readonly status: string;
  readonly speed: string;
  readonly type: string;
  readonly srcCheck: string;
  readonly dropOverlappedFragment: string;
  readonly dropFragment: string;
  readonly physical: boolean;
}

const ONBOARD_GROUP = '== [onboard]';
const PHYSICAL_INDENT = ' '.repeat(4);
const PHYSICAL_FIELD_INDENT = ' '.repeat(8);
const FORWARD_ERROR_CORRECTION = 'none';

function summaryLine(iface: InterfaceStatusFacts): string {
  const fields: ReadonlyArray<readonly [string, number]> = [
    [`name: ${iface.name}`, 3],
    [`mode: ${iface.mode}`, 4],
    [`ip: ${iface.ip}`, 3],
    [`status: ${iface.status}`, 4],
    [`type: ${iface.type}`, 3],
    [`src-check: ${iface.srcCheck}`, 4],
    [`drop-overlapped-fragment: ${iface.dropOverlappedFragment}`, 4],
    [`drop-fragment: ${iface.dropFragment}`, 0],
  ];
  return fields.map(([text, gap]) => text + ' '.repeat(gap)).join('');
}

export function renderInterfaceSummary(facts: readonly InterfaceStatusFacts[]): string {
  const lines: string[] = [];
  for (const iface of facts) {
    lines.push(`== [ ${iface.name} ]`, summaryLine(iface));
  }
  return lines.join('\n');
}

export function renderInterfacePhysical(facts: readonly InterfaceStatusFacts[]): string {
  const lines: string[] = [ONBOARD_GROUP];
  for (const iface of facts) {
    if (!iface.physical) continue;
    lines.push(
      `${PHYSICAL_INDENT}==[${iface.name}]`,
      `${PHYSICAL_FIELD_INDENT}mode: ${iface.mode}`,
      `${PHYSICAL_FIELD_INDENT}ip: ${iface.ip}`,
      `${PHYSICAL_FIELD_INDENT}ipv6: ${iface.ipv6}`,
      `${PHYSICAL_FIELD_INDENT}status: ${iface.status}`,
      `${PHYSICAL_FIELD_INDENT}speed: ${iface.speed}`,
      `${PHYSICAL_FIELD_INDENT}FEC: ${FORWARD_ERROR_CORRECTION}`,
      `${PHYSICAL_FIELD_INDENT}FEC_cap: ${FORWARD_ERROR_CORRECTION}`,
    );
  }
  return lines.join('\n');
}

const ARP_AGE_UNIT_MS = 60_000;

export function renderArpTable(arp: ArpService, now: number, vdom?: string): string {
  const rows = arp.entries(vdom).map(({ address, entry }) => ({
    address,
    age: String(Math.max(0, Math.floor((now - entry.timestamp) / ARP_AGE_UNIT_MS))),
    mac: entry.mac.toString(),
    iface: entry.iface,
  }));

  return renderTable(rows, [
    { header: 'Address', width: 18, value: row => row.address },
    { header: 'Age(min)', width: 11, value: row => row.age },
    { header: 'Hardware Addr', width: 18, headerWidth: 19, value: row => row.mac },
    { header: 'Interface', width: 0, value: row => row.iface },
  ], FIXED_TABLE).join('\n');
}

export function renderArpKernelList(arp: ArpService, indexOf: (iface: string) => number, vdom?: string): string {
  const lignes: string[] = [];
  for (const { address, entry } of arp.entries(vdom)) {
    lignes.push(`index=${indexOf(entry.iface)} devname=${entry.iface}`
      + ` ifname=${entry.iface} ${address} state=00000002`
      + ` use=0 confirm=0 update=0 ref=1 mac=${entry.mac.toString()}`);
  }
  return lignes.join('\n');
}

const ROUTE_CODE: Readonly<Record<string, string>> = Object.freeze({
  connected: 'C',
  static: 'S',
  default: 'S*',
  dynamic: 'O',
});

const PROTOCOL_CODE: Readonly<Record<string, string>> = Object.freeze({
  rip: 'R',
  ospf: 'O',
  bgp: 'B',
});

export function prefixLength(mask: string): number {
  return mask.split('.')
    .map(octet => Number.parseInt(octet, 10).toString(2).split('1').length - 1)
    .reduce((total, bits) => total + bits, 0);
}

export type RoutingView = 'all' | 'static' | 'connected' | 'database'
  | 'ospf' | 'rip' | 'bgp';

const ROUTE_CODE_LEGEND: readonly string[] = Object.freeze([
  'Codes: K - kernel, C - connected, S - static, R - RIP, B - BGP',
  '       O - OSPF, IA - OSPF inter area',
  '       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2',
  '       E1 - OSPF external type 1, E2 - OSPF external type 2',
  '       i - IS-IS, L1 - IS-IS level-1, L2 - IS-IS level-2, ia - IS-IS inter area',
  '       V - BGP VPNv4',
]);

const DEFAULT_ROUTING_VRF = 'Routing table for VRF=0';
const NO_ROUTE_AVAILABLE = 'No route available';
const ROUTING_LINE_SEPARATOR = '\n\n';

function routeLegend(lastLine: string): string[] {
  return [...ROUTE_CODE_LEGEND, `       ${lastLine}`, ''];
}

export function renderRoutingTable(routes: RouteTable, view: RoutingView, now: number): string {
  if (view === 'database') return renderRoutingDatabase(routes, now);

  const listed = (vrf: number): string[] => routes.selected(vrf)
    .filter(route => keptBy(view, route))
    .map((route, index, kept) => routeLine(routeCode(route).padEnd(8), route, kept[index - 1], now));

  const filtered = view !== 'all';
  const main = listed(0);
  if (filtered && main.length === 0 && routes.vrfs().every(id => id === 0 || listed(id).length === 0)) {
    return NO_ROUTE_AVAILABLE;
  }
  const lines = [...(filtered ? [] : routeLegend('* - candidate default')), DEFAULT_ROUTING_VRF, ...main];
  for (const vrf of routes.vrfs().filter(id => id !== 0)) {
    lines.push(`Routing table for VRF=${vrf}`, ...listed(vrf));
  }
  return lines.join(ROUTING_LINE_SEPARATOR);
}

const KNOWN_VIA: Readonly<Record<string, string>> = { connected: 'connected', static: 'static', default: 'static' };

function routeLine(lead: string, route: FirewallRoute, above: FirewallRoute | undefined, now: number): string {
  const head = `${lead}${route.network}/${prefixLength(route.mask)} `;
  const continues = samePrefix(route, above);
  return `${continues ? ' '.repeat(head.length) : head}${reachedBy(route, now)}`;
}

function knownVia(route: FirewallRoute): string {
  return route.protocol ?? KNOWN_VIA[route.kind] ?? 'static';
}

function routeEntryLines(routes: RouteTable, route: FirewallRoute): string[] {
  return [
    `Routing entry for ${route.network}/${prefixLength(route.mask)}`,
    `  Known via "${knownVia(route)}", distance ${route.distance}, metric ${route.metric ?? 0}${routes.isSelected(route) ? ', best' : ''}`,
    ...routes.nextHopsFor(route).map(path => isOnLink(path)
      ? `  * is directly connected, ${path.iface}` : `  * ${path.nextHop}, via ${path.iface}`),
    '',
  ];
}

export function renderRoutingDetails(routes: RouteTable, address: string | undefined): string | null {
  if (address === undefined || address.length === 0) {
    return routes.selected()
      .filter((route, index, all) => !samePrefix(route, all[index - 1]))
      .flatMap(route => routeEntryLines(routes, route)).join('\n');
  }
  const [host, length] = address.split('/');
  if (IPAddress.tryParse(host) === null) return '% Invalid input';
  const wanted = length === undefined ? undefined : Number(length);
  const route = wanted === undefined
    ? routes.lookup(host)
    : routes.selected().find(candidate => candidate.network === host && prefixLength(candidate.mask) === wanted);
  if (route === undefined) return '% Network not in table';
  const entry = routeEntryLines(routes, route).filter((line, index, all) => !(line === '' && index === all.length - 1));
  return [DEFAULT_ROUTING_VRF, ...entry].join(ROUTING_LINE_SEPARATOR);
}

export function renderRoutingDatabase(routes: RouteTable, now: number): string {
  const lines = [...routeLegend('> - selected route, * - FIB route, p - stale info'), DEFAULT_ROUTING_VRF];

  const listed = routes.all();
  const grouped = listed.filter((route, index) => listed.findIndex(other => samePrefix(other, route)) === index)
    .flatMap(first => listed.filter(route => samePrefix(route, first)).sort((left, right) =>
      left.distance - right.distance || left.priority - right.priority));
  grouped.forEach((route, index) => {
    const kept = routes.isSelected(route);
    const above = grouped[index - 1];
    const continues = samePrefix(route, above) && above.distance === route.distance && above.protocol === route.protocol;
    const prefix = `${route.network}/${prefixLength(route.mask)}`;
    lines.push(`${padToWidth(continues ? '' : protocolLetter(route), 5)}${kept ? '*>' : '  '} `
      + `${continues ? ' '.repeat(prefix.length) : prefix} ${reachedBy(route, now)}`
      + (kept ? '' : ' inactive'));
  });
  return lines.join(ROUTING_LINE_SEPARATOR);
}

function keptBy(view: RoutingView, route: FirewallRoute): boolean {
  if (view === 'static') return route.kind === 'static' || route.kind === 'default';
  if (view === 'connected') return route.kind === 'connected';
  if (view === 'ospf' || view === 'rip' || view === 'bgp') {
    return protocolLetter(route).toLowerCase().startsWith(view[0]);
  }
  return true;
}

function protocolLetter(route: FirewallRoute): string {
  return routeCode(route).replace('*', '').trim();
}

function routeCode(route: FirewallRoute): string {
  if (route.protocol === 'ospf') {
    return ospfRouteCode(route.routeType, isDefaultRoute(route)).trimEnd();
  }
  return (route.protocol === undefined
    ? ROUTE_CODE[route.kind]
    : PROTOCOL_CODE[route.protocol]) ?? 'S';
}

function isDefaultRoute(route: FirewallRoute): boolean {
  return route.network === '0.0.0.0' && route.mask === '0.0.0.0';
}

function isOnLink(route: FirewallRoute): boolean {
  return route.nextHop === undefined || route.nextHop.length === 0 || route.nextHop === route.network;
}

function reachedBy(route: FirewallRoute, now: number): string {
  const metric = `[${route.distance}/${route.metric ?? 0}]`;
  const age = route.protocol === undefined || route.installedAt === undefined
    ? '' : `, ${uptimeClock((now - route.installedAt) / 1000)}`;
  if (route.blackhole) return `${metric} is a summary, Null`;
  if (isOnLink(route)) {
    return route.kind === 'connected'
      ? `is directly connected, ${route.iface}`
      : `${metric} is directly connected, ${route.iface}${age}`;
  }
  const cost = `[${route.priority}/${route.weight ?? 0}]`;
  return `${metric} via ${route.nextHop}, ${route.iface}${age}, ${cost}`;
}

export function renderOspfNeighbors(
  neighbours: ReadonlyArray<{
    routerId: string; priority: number; state: string; address: string; iface: string;
  }>,
): string {
  const header = 'OSPF process 1:\nNeighbor ID     Pri State           '
    + 'Dead Time   Address         Interface';
  if (neighbours.length === 0) return header;

  const rows = neighbours.map(entry => ({
    id: entry.routerId,
    pri: String(entry.priority),
    state: entry.state,
    dead: '00:00:38',
    address: entry.address,
    iface: entry.iface,
  }));

  return [header, ...renderTable(rows, [
    { header: '', width: 16, value: row => row.id },
    { header: '', width: 4, value: row => row.pri },
    { header: '', width: 16, value: row => row.state },
    { header: '', width: 12, value: row => row.dead },
    { header: '', width: 16, value: row => row.address },
    { header: '', width: 0, value: row => row.iface },
  ], FIXED_TABLE)].join('\n');
}


const BGP_STATE_WIDTH = 9;

export function renderBgpSummary(facts: BgpSummaryFacts): string {
  const lines = [
    `BGP router identifier ${facts.routerId}, local AS number ${facts.localAs}`,
    `BGP table version is ${facts.tableVersion}`,
    `${facts.asPathEntries} BGP AS-PATH entries`,
    `${facts.communityEntries} BGP community entries`,
    '',
  ];

  const rows = facts.neighbours.map(peer => ({
    address: peer.address,
    version: '4',
    remoteAs: String(peer.remoteAs),
    received: String(peer.messages.received),
    sent: String(peer.messages.sent),
    tableVersion: String(peer.tableVersionSent),
    inQueue: '0',
    outQueue: '0',
    upDown: peer.isUp ? uptimeClock(peer.uptimeSec) : 'never',
    state: peer.isUp
      ? padToWidth(String(peer.prefixesReceived), BGP_STATE_WIDTH, 'right')
      : padToWidth(` ${peer.state}`, BGP_STATE_WIDTH),
  }));

  lines.push(...renderTable(rows, [
    { header: 'Neighbor', width: 13, headerWidth: 16, value: row => row.address },
    { header: 'V', width: 3, headerWidth: 1, align: 'right', value: row => row.version },
    { header: 'AS', width: 11, align: 'right', value: row => row.remoteAs },
    { header: 'MsgRcvd', width: 8, align: 'right', value: row => row.received },
    { header: 'MsgSent', width: 8, align: 'right', value: row => row.sent },
    { header: 'TblVer', width: 9, align: 'right', value: row => row.tableVersion },
    { header: 'InQ', width: 5, align: 'right', value: row => row.inQueue },
    { header: 'OutQ', width: 5, align: 'right', value: row => row.outQueue },
    {
      header: 'Up/Down', width: 9, headerWidth: 8,
      align: 'right', value: row => row.upDown,
    },
    {
      header: 'State/PfxRcd', width: BGP_STATE_WIDTH, headerWidth: 14,
      align: 'right', value: row => row.state,
    },
  ], FIXED_TABLE));

  lines.push('', `Total number of neighbors ${facts.neighbours.length}`);
  return lines.join('\n');
}

const BGP_NEIGHBOR_TABLE = 'VRF 0 neighbor table:';
const BGP_VERSION = 4;

export function renderBgpNeighbors(facts: BgpSummaryFacts): string {
  if (facts.neighbours.length === 0) return 'No BGP neighbors configured.';

  const lines: string[] = [BGP_NEIGHBOR_TABLE];
  for (const peer of facts.neighbours) {
    lines.push(
      `BGP neighbor is ${peer.address}, remote AS ${peer.remoteAs},`
      + ` local AS ${facts.localAs}, ${peer.remoteAs === facts.localAs ? 'internal' : 'external'} link`,
      ...(peer.description === undefined ? [] : [` Description: ${peer.description}`]),
    );
    if (peer.remoteRouterId.length > 0) {
      lines.push(`  BGP version ${BGP_VERSION}, remote router ID ${peer.remoteRouterId}`);
    }
    lines.push(
      `  BGP state = ${peer.state}${peer.isUp ? `, up for ${uptimeClock(peer.uptimeSec)}` : ''}`,
      `  Local router ID ${facts.routerId}`,
      ...(peer.holdTimeSec === undefined ? [] : [
        `  Configured hold time is ${peer.holdTimeSec}, keepalive interval is ${peer.keepaliveSec} seconds`,
      ]),
      ...(peer.isUp ? ['  Neighbor capabilities:', '    Address family IPv4 Unicast: advertised and received'] : []),
      `  Received ${peer.messages.received} messages,`
      + ` ${peer.messages.notificationsReceived} notifications, 0 in queue`,
      `  Sent ${peer.messages.sent} messages,`
      + ` ${peer.messages.notificationsSent} notifications, 0 in queue`,
      '',
      ' For address family: IPv4 Unicast',
      `  BGP table version ${facts.tableVersion}, neighbor version ${peer.tableVersionSent}`,
      ...(peer.routeMapIn === undefined ? [] : [
        '  Inbound path policy configured',
        `  Route map for incoming advertisements is *${peer.routeMapIn}`,
      ]),
      `  ${peer.prefixesReceived} accepted prefixes, ${peer.prefixesInRib ?? 0} prefixes in rib`,
      `  ${peer.prefixesAnnounced ?? 0} announced prefixes`,
      '',
    );
  }
  return lines.join('\n').trimEnd();
}

export function uptimeClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const two = (value: number) => String(value).padStart(2, '0');
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  if (days < 1) return `${two(hours)}:${two(minutes)}:${two(total % 60)}`;
  if (days < 7) return `${days}d${two(hours)}h${two(minutes)}m`;
  return `${two(Math.floor(days / 7))}w${days % 7}d${two(hours)}h`;
}

function groupLeasesByInterface<T extends { iface: string }>(
  leases: readonly T[],
): Map<string, T[]> {
  const byInterface = new Map<string, T[]>();
  for (const lease of leases) {
    const bucket = byInterface.get(lease.iface) ?? [];
    bucket.push(lease);
    byInterface.set(lease.iface, bucket);
  }
  return byInterface;
}

const LEASE_TABLE: TableStyle = { ...FIXED_TABLE, indent: '  ' };

export function renderDhcpLeases(
  leases: ReadonlyArray<{
    iface: string; ip: string; mac: string; hostName: string; expiresAt: number;
  }>,
  expiry: (at: number) => string,
): string {
  if (leases.length === 0) return '';

  const lines: string[] = [];
  for (const [iface, bucket] of groupLeasesByInterface(leases)) {
    lines.push(iface);
    lines.push(...renderTable(bucket, [
      { header: 'IP', width: 14, value: lease => lease.ip },
      { header: 'MAC-Address', width: 24, value: lease => lease.mac },
      { header: 'Hostname', width: 20, value: lease => lease.hostName },
      { header: 'VCI', width: 20, value: () => '' },
      { header: 'SSID', width: 20, value: () => '' },
      { header: 'AP', width: 20, value: () => '' },
      { header: 'Expiry', width: 0, value: lease => expiry(lease.expiresAt) },
    ], LEASE_TABLE));
  }
  return lines.join('\n');
}

export interface SslVpnListRow {
  readonly index: number;
  readonly user: string;
  readonly group: string;
  readonly sourceIp: string;
  readonly authType: string;
  readonly timeout: number;
  readonly duration: number;
  readonly tunnelIp: string;
  readonly traffic: string;
}

export function sslVpnRowsOf(fw: Firewall, mode?: SslVpnSessionMode): readonly SslVpnListRow[] {
  const table = fw.getSslVpnPortal().sessionTable();
  return table.list(mode).map(session => ({
    index: session.index,
    user: session.user,
    group: session.group,
    sourceIp: session.sourceIp,
    authType: session.authType,
    timeout: table.remaining(session),
    duration: table.durationOf(session),
    tunnelIp: session.tunnelIp,
    traffic: `${session.bytesReceived}/${session.bytesSent}`,
  }));
}

export function renderSslVpnMonitor(fw: Firewall): string {
  const web = sslVpnRowsOf(fw, 'web');
  const tunnel = sslVpnRowsOf(fw, 'tunnel');
  return web.length + tunnel.length === 0 ? '' : [renderSslVpnLoginUsers(web), '', renderSslVpnSessions(tunnel)].join('\n');
}

const SSL_VPN_TABLE = { ...FIXED_TABLE, gap: 1 };

export function renderSslVpnLoginUsers(rows: readonly SslVpnListRow[]): string {
  const lines = ['SSL VPN Login Users:'];
  lines.push(...renderTable(rows, [
    { header: 'Index', width: 7, value: row => String(row.index) },
    { header: 'User', width: 15, value: row => row.user },
    { header: 'Group', width: 15, value: row => row.group },
    { header: 'Auth Type', width: 15, value: row => row.authType },
    { header: 'Timeout', width: 15, value: row => String(row.timeout) },
    { header: 'From', width: 15, value: row => row.sourceIp },
    { header: 'HTTP in/out', width: 15, value: () => '0/0' },
    { header: 'HTTPS in/out', width: 0, value: () => '0/0' },
  ], SSL_VPN_TABLE).map(line => ` ${line}`));
  return lines.join('\n');
}

export function renderSslVpnSessions(rows: readonly SslVpnListRow[]): string {
  const lines = ['SSL VPN sessions:'];
  lines.push(...renderTable(rows, [
    { header: 'Index', width: 7, value: row => String(row.index) },
    { header: 'User', width: 15, value: row => row.user },
    { header: 'Group', width: 15, value: row => row.group },
    { header: 'Source IP', width: 15, value: row => row.sourceIp },
    { header: 'Duration', width: 15, value: row => String(row.duration) },
    { header: 'I/O Bytes', width: 15, value: row => row.traffic },
    { header: 'Tunnel/Dest IP', width: 0, value: row => row.tunnelIp },
  ], SSL_VPN_TABLE).map(line => ` ${line}`));
  return lines.join('\n');
}

export function renderDhcp6Leases(
  leases: ReadonlyArray<{
    iface: string; ip: string; duid: string; expiresAt: number; serverId: string;
  }>,
  expiry: (at: number) => string,
): string {
  if (leases.length === 0) return '';

  const lines: string[] = [];
  for (const [iface, bucket] of groupLeasesByInterface(leases)) {
    lines.push(iface);
    const rows = bucket.map(lease => ({
      ip: lease.ip,
      duid: lease.duid,
      serverId: lease.serverId,
      expiry: expiry(lease.expiresAt),
    }));
    lines.push(...renderTable(rows, [
      { header: 'IPv6-Address', width: 40, value: row => row.ip },
      { header: 'DUID', width: 32, value: row => row.duid },
      { header: 'SERVER-ID', width: 10, value: row => row.serverId },
      { header: 'Expiry', width: 0, value: row => row.expiry },
    ], FIXED_TABLE).map(line => `    ${line}`));
  }
  return lines.join('\n');
}

const BGP_ORIGIN_LETTER: Readonly<Record<string, string>> = { igp: 'i', egp: 'e', incomplete: '?' };

function naturalMask(network: string, prefixLength: number): boolean {
  const first = Number(network.split('.')[0]);
  return network === '0.0.0.0'
    || (first < 128 && prefixLength === 8)
    || (first >= 128 && first < 192 && prefixLength === 16)
    || (first >= 192 && first < 224 && prefixLength === 24);
}

const BGP_LEGEND: readonly string[] = [
  'Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,',
  '              S Stale',
  'Origin codes: i - IGP, e - EGP, ? - incomplete',
  '',
  '   Network          Next Hop            Metric LocPrf Weight RouteTag Path',
];

interface BgpListedPath {
  readonly network: string;
  readonly prefixLength: number;
  readonly nextHop: string;
  readonly med?: number;
  readonly localPref?: number;
  readonly weight: number;
  readonly asPath: readonly number[];
  readonly origin: string;
  readonly best: boolean;
  readonly internal: boolean;
}

function bgpPathLine(path: BgpListedPath, above: BgpListedPath | undefined): string {
  const samePrefixAbove = above?.network === path.network && above.prefixLength === path.prefixLength;
  const prefix = samePrefixAbove ? '' : `${path.network}/${path.prefixLength}`;
  const lead = prefix.length > 16 ? `${prefix}\n${' '.repeat(20)}` : prefix.padEnd(17);
  const right = (value: number | undefined, width: number): string => (value === undefined ? '' : String(value)).padStart(width);
  const asPath = path.asPath.map(as => `${as} `).join('');
  return `*${path.best ? '>' : ' '}${path.internal ? 'i' : ' '}${lead}${path.nextHop.padEnd(16)}${right(path.med, 10)}`
    + `${right(path.localPref, 7)}${right(path.weight, 7)}${right(0, 9)} ${asPath}${BGP_ORIGIN_LETTER[path.origin] ?? '?'} <-/${path.best ? '1' : '-'}>`;
}

export function renderBgpPaths(routerId: string, tableVersion: number, paths: readonly BgpListedPath[]): string {
  const prefixes = new Set(paths.map(path => `${path.network}/${path.prefixLength}`)).size;
  return [
    `VRF 0 BGP table version is ${tableVersion}, local router ID is ${routerId}`,
    ...BGP_LEGEND,
    ...paths.map((path, index) => bgpPathLine(path, paths[index - 1])),
    '', `Total number of prefixes ${prefixes}`,
  ].join('\n');
}

const BGP_ORIGIN_NAME: Readonly<Record<string, string>> = { igp: 'IGP', egp: 'EGP', incomplete: 'incomplete' };

export function renderBgpPrefix(
  paths: readonly BgpPathRow[], receivers: readonly string[], routerId: string,
): string {
  const [first] = paths;
  const best = paths.findIndex(path => path.best) + 1;
  return [
    `VRF 0 BGP routing table entry for ${first.network}/${first.prefixLength}`,
    `Paths: (${paths.length} available, best #${best}, table Default-IP-Routing-Table)`,
    ...(receivers.length === 0 ? ['  Not advertised to any peer'] : ['  Advertised to non peer-group peers:', `   ${receivers.join(' ')}`]),
    ...paths.flatMap(path => [
      '  Original VRF 0',
      `  ${path.source === 'originated' || path.asPath.length === 0 ? 'Local' : path.asPath.join(' ')}`,
      `    ${path.nextHop} from ${path.source === 'originated' ? `0.0.0.0 (${routerId})` : `${path.peerIp} (${path.peerRouterId})`}`,
      `      Origin ${BGP_ORIGIN_NAME[path.origin] ?? path.origin} metric ${path.med ?? 0}, localpref ${path.localPref}${path.weight > 0 ? `, weight ${path.weight}` : ''}, valid, `
        + `${path.source === 'originated' ? 'sourced, local' : path.source === 'ebgp' ? 'external' : 'internal'}${path.best ? ', best' : ''}`,
      ...(path.communities.length === 0 ? [] : [`      Community: ${path.communities.join(' ')}`]),
      '',
    ]),
  ].join('\n').trimEnd();
}

const row = (id: number, name?: string): string[] => [`== [ ${id} ]`, name === undefined ? `id: ${id}` : `id: ${id}   name: ${name}`];

export const READ_ONLY_GET_LISTS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'firewall internet-service-ipbl-reason': [
    ...row(1, 'Botnet_traffic'), ...row(2, 'Malicious_traffic'), ...row(3, 'Credential_harvesting'), ...row(4, 'Spam_traffic'),
  ],
  'firewall internet-service-ipbl-vendor': [
    ...row(1, 'Fortinet'), ...row(2, 'Spamhaus'), ...row(3, 'Blocklist_de'), ...row(4, 'Manitu'), ...row(5, 'Antispam_imp_ch'),
  ],
  'firewall internet-service-reputation': [...row(1), ...row(2), ...row(3), ...row(4), ...row(5)],
  'firewall internet-service-subapp': [...row(104)],
});
