import { IPAddress, IPv6Address } from '@/network/core/types';
import { Port } from '@/network/hardware/Port';
import { addUnitMatches, showJournalTail } from '../../../journal/JournalctlTool';
import type { JournalMatches } from '../../../journal/JournalMatches';
import { journalctlHost } from '../../../journal/LinuxJournalctlHost';
import { emit } from '../../../kerberos/Krb5ToolOutput';
import { formeLien } from '../../../LinuxIpCommand';
import { LOOPBACK_LINK, scopeOf, type AddressScope } from '../../../net/LinkState';
import { readLease, readLinkState, readManagerState, type StateFile } from '../../../net/NetworkdStateFiles';
import { renderTable, type TableCell } from '../../../systemd/SystemdTable';
import { formatTimespan } from '../../../systemd/SystemdTime';
import {
  acquireLinks, devicePropertiesOf, NOT_AVAILABLE, onlineColor, operationalColor, plainCell, setupColor, tableWidth,
  type LinkInfo, type NetworkctlRun,
} from './NetworkctlHost';
import { lldpNeighborsOf } from './NetworkctlLldp';

const BLACK_CIRCLE = '●';
const MAIN_TABLE = 254;
const USEC_PER_JIFFY = 10_000;
const USEC_PER_MSEC = 1000;
const SCOPE_ORDER: readonly AddressScope[] = ['global', 'link', 'host'];
const BIT_RATE_UNITS: readonly (readonly [number, string])[] = [[1_000_000, 'T'], [1000, 'G'], [1, 'M']];

type Row = readonly TableCell[];

const wordsOf = (value: string | undefined): string[] => (value ?? '').split(' ').filter((word) => word !== '');
const yesNo = (value: boolean): string => (value ? 'yes' : 'no');

class StatusTable {
  private readonly rows: Row[] = [];

  constructor(private readonly run: NetworkctlRun, private readonly title: Row | null) {}

  addMarked(dot: TableCell, key: string, value: TableCell): void {
    this.rows.push([dot, plainCell(key), value]);
  }

  add(key: string, value: TableCell | string): void {
    this.rows.push([plainCell('', this.run.palette.grey), plainCell(key), typeof value === 'string' ? plainCell(value) : value]);
  }

  addKnown(key: string, value: string | null | undefined): void {
    if (value !== null && value !== undefined && value !== '') this.add(key, value);
  }

  addList(key: string, values: readonly string[]): void {
    values.forEach((value, index) => this.add(index === 0 ? key : '', value));
  }

  print(): void {
    const titled = this.title === null ? [] : [this.title];
    const keyWidth = Math.max(...[...titled, ...this.rows].map(([, key]) => (key.kind === 'text' ? key.value.length : 0)));
    const aligned = this.rows.map(([dot, key, value]): Row => [dot, key.kind === 'text' ? plainCell(key.value.padStart(keyWidth)) : key, value]);
    const columns = [{ header: 'dot', align: 'left' as const }, { header: 'key', align: 'left' as const }, { header: 'value', align: 'left' as const }];
    emit(this.run.out, 'stdout', renderTable(columns, [...titled, ...aligned], false, this.run.palette, tableWidth(this.run)));
  }
}

interface LocalAddress {
  readonly address: IPAddress | IPv6Address;
  readonly rank: number;
  readonly index: number;
  readonly name: string;
}

const octetsOf = (address: IPAddress | IPv6Address): readonly number[] => (address instanceof IPAddress ? [address.toUint32()] : address.getHextets());

function compareAddresses(a: LocalAddress, b: LocalAddress): number {
  const families = Number(a.address instanceof IPv6Address) - Number(b.address instanceof IPv6Address);
  if (families !== 0) return families;
  const [left, right] = [a, b].map(({ rank, index, address }) => [rank, index, ...octetsOf(address)]);
  const differing = left.findIndex((value, position) => value !== right[position]);
  return differing < 0 ? 0 : left[differing] - right[differing];
}

function sortedAddresses(addresses: readonly LocalAddress[]): LocalAddress[] {
  return [...addresses].sort(compareAddresses).filter((entry, index, all) => index === 0 || compareAddresses(entry, all[index - 1]) !== 0);
}

const withoutZone = (address: IPAddress | IPv6Address): string => address.toString().split('%')[0];
const placed = ({ address, name }: LocalAddress, everywhere: boolean): string => `${withoutZone(address)}${everywhere ? ` on ${name}` : ''}`;

function localAddresses({ ctx }: NetworkctlRun, link: string | null): LocalAddress[] {
  const everywhere = link === null;
  return sortedAddresses([...ctx.net.getPorts()].filter(([name]) => everywhere || name === link).flatMap(([name, port]) => {
    const primary = port.getIPAddress();
    return [
      ...(primary === null ? [] : [primary]), ...port.getSecondaryIPs().map(({ ip }) => ip),
      ...port.getIPv6Addresses().filter(({ deprecated }) => deprecated !== true).map((entry) => entry.address),
    ].filter((address) => !everywhere || scopeOf(address) !== 'host')
      .map((address) => ({ address, name, index: ctx.net.getIfIndex(name), rank: SCOPE_ORDER.indexOf(scopeOf(address)) }));
  }));
}

function localGateways({ ctx }: NetworkctlRun, link: string | null): LocalAddress[] {
  const { net } = ctx;
  const gateways = [
    ...net.getRoutingTableFor(MAIN_TABLE).filter(({ mask }) => mask.toCIDR() === 0),
    ...net.getIPv6RoutingTable().filter(({ prefixLength }) => prefixLength === 0),
  ];
  return sortedAddresses(gateways.flatMap(({ nextHop, iface, metric }): LocalAddress[] => (
    nextHop === null || (link !== null && iface !== link) ? [] : [{ address: nextHop, name: iface, index: net.getIfIndex(iface), rank: metric }])));
}

function showLogs(run: NetworkctlRun, select: (matches: JournalMatches) => void): void {
  const { ctx, onTerminal, palette, settings, out } = run;
  const logs = showJournalTail(journalctlHost(ctx.executor, onTerminal, palette), select, { monotonicUsec: 0 }, settings.lines);
  if (logs !== '') emit(out, 'stdout', logs);
}

function bitRateText(megabits: number): string {
  const [factor, suffix] = BIT_RATE_UNITS.find(([size]) => megabits >= size) ?? BIT_RATE_UNITS[BIT_RATE_UNITS.length - 1];
  return `${Math.floor(megabits / factor)}${suffix}bps`;
}

function addNetdevRows(table: StatusTable, { netdev }: LinkInfo): void {
  if (netdev?.kind === 'bond') {
    const timespan = (jiffies: number): string => formatTimespan(jiffies * USEC_PER_JIFFY, USEC_PER_MSEC);
    table.add('Mode:', netdev.options.mode);
    table.add('Miimon:', timespan(netdev.options.miimon));
    table.add('Updelay:', timespan(netdev.options.updelay));
    table.add('Downdelay:', timespan(netdev.options.downdelay));
  } else if (netdev?.kind === 'vlan') table.add('VLan Id:', String(netdev.vlanId));
}

function addHardwareRows(run: NetworkctlRun, table: StatusTable, link: LinkInfo): void {
  const port = run.ctx.net.getPorts().get(link.name)!;
  const { path, driver, vendor, model } = devicePropertiesOf(run, link.name);
  table.addKnown('Path:', path);
  table.addKnown('Driver:', driver);
  table.addKnown('Vendor:', vendor);
  table.addKnown('Model:', model);
  const hasMac = link.name !== LOOPBACK_LINK && !port.isPointToPoint();
  if (hasMac) table.add('HW Address:', port.getMAC().toString());
  if (hasMac && link.netdev === null && !port.getPermanentMAC().equals(port.getMAC())) table.add('HW Permanent Address:', port.getPermanentMAC().toString());
  const bounded = link.netdev === null && link.name !== LOOPBACK_LINK;
  table.add('MTU:', `${port.getMTU()}${bounded ? ` (min: ${Port.MTU_MIN}, max: ${port.getMaxMTU()})` : ''}`);
  table.add('QDisc:', formeLien(link.ip).qdisc);
  table.addKnown('Master:', link.ip.master);
  addNetdevRows(table, link);
  if (!bounded) return;
  table.add('Auto negotiation:', yesNo(port.isAutoNegotiation()));
  table.add('Speed:', port.hasCarrier() ? bitRateText(port.getNegotiatedSpeed()) : NOT_AVAILABLE);
  if (port.hasCarrier()) table.add('Duplex:', port.getNegotiatedDuplex());
  table.add('Port:', 'tp');
}

function addAddressRows(run: NetworkctlRun, table: StatusTable, link: string | null, lease: StateFile | null): void {
  const everywhere = link === null;
  table.addList('Address:', localAddresses(run, link).map((entry) => (
    `${placed(entry, everywhere)}${withoutZone(entry.address) === lease?.ADDRESS ? ` (DHCP4${lease.SERVER_ADDRESS === undefined ? '' : ` via ${lease.SERVER_ADDRESS}`})` : ''}`)));
  table.addList('Gateway:', localGateways(run, link).map((entry) => placed(entry, everywhere)));
}

function addNameServiceRows(table: StatusTable, state: StateFile | null): void {
  table.addList('DNS:', wordsOf(state?.DNS));
  table.addList('Search Domains:', wordsOf(state?.DOMAINS));
  table.addList('Route Domains:', wordsOf(state?.ROUTE_DOMAINS));
  table.addList('NTP:', wordsOf(state?.NTP));
}

function addStatisticsRows({ ctx, settings }: NetworkctlRun, table: StatusTable, name: string): void {
  if (!settings.stats) return;
  const counters = ctx.net.getPorts().get(name)!.getCounters();
  const statistics: readonly (readonly [string, number])[] = [
    ['Rx Packets:', counters.framesIn], ['Tx Packets:', counters.framesOut], ['Rx Bytes:', counters.bytesIn], ['Tx Bytes:', counters.bytesOut],
    ['Rx Errors:', counters.errorsIn], ['Tx Errors:', counters.errorsOut], ['Rx Dropped:', counters.dropsIn], ['Tx Dropped:', counters.dropsOut],
    ['Multicast Packets:', 0], ['Collisions:', 0],
  ];
  for (const [key, value] of statistics) table.add(key, String(value));
}

function printLink(run: NetworkctlRun, link: LinkInfo): void {
  const { ctx, palette } = run;
  const { index, name } = link;
  const state = readLinkState(ctx.executor.vfs, index);
  const operational = state?.OPER_STATE;
  const setup = state?.ADMIN_STATE ?? 'unmanaged';
  const painted = (text: string, color: string): string => (color === '' ? text : `${color}${text}${palette.normal}`);
  const table = new StatusTable(run, [plainCell(BLACK_CIRCLE, operationalColor(run, name, operational)), plainCell(`${index}: ${name}`), plainCell('', palette.grey)]);
  table.add('Link File:', devicePropertiesOf(run, name).linkFile ?? NOT_AVAILABLE);
  table.add('Network File:', state?.NETWORK_FILE ?? NOT_AVAILABLE);
  table.add('Type:', link.type);
  table.add('State:', `${painted(operational ?? NOT_AVAILABLE, operationalColor(run, name, operational))} (${painted(setup, setupColor(run, setup))})`);
  table.add('Online state:', plainCell(state?.ONLINE_STATE ?? 'unknown', onlineColor(run, state?.ONLINE_STATE)));
  addHardwareRows(run, table, link);
  addAddressRows(run, table, name, readLease(ctx.executor.vfs, index));
  addNameServiceRows(table, state);
  table.addKnown('Activation Policy:', state?.ACTIVATION_POLICY);
  table.addKnown('Required For Online:', state?.REQUIRED_FOR_ONLINE);
  table.addList('Connected To:', lldpNeighborsOf(run, link).map((neighbor) => (
    `${neighbor.systemName || NOT_AVAILABLE} on port ${neighbor.portId || NOT_AVAILABLE}${neighbor.portDescription ? ` (${neighbor.portDescription})` : ''}`)));
  addStatisticsRows(run, table, name);
  table.print();
  showLogs(run, (matches) => {
    matches.addMatch(`_KERNEL_DEVICE=n${index}`);
    matches.addDisjunction();
    matches.addMatch(`INTERFACE=${name}`);
    matches.addDisjunction();
    matches.addMatch(`DEVICE=${name}`);
  });
}

function printSystem(run: NetworkctlRun): void {
  const state = readManagerState(run.ctx.executor.vfs);
  const color = operationalColor(run, null, state?.OPER_STATE);
  const table = new StatusTable(run, null);
  table.addMarked(plainCell(BLACK_CIRCLE, color), 'State:', plainCell(state?.OPER_STATE ?? NOT_AVAILABLE, color));
  table.add('Online state:', plainCell(state?.ONLINE_STATE ?? 'unknown', onlineColor(run, state?.ONLINE_STATE)));
  addAddressRows(run, table, null, null);
  addNameServiceRows(table, state);
  table.print();
  showLogs(run, (matches) => {
    addUnitMatches(matches, 'systemd-networkd.service');
    addUnitMatches(matches, 'systemd-networkd-wait-online.service');
  });
}

export function printStatus(run: NetworkctlRun, patterns: readonly string[]): boolean {
  if (patterns.length === 0 && !run.settings.all) {
    printSystem(run);
    return true;
  }
  const links = acquireLinks(run, run.settings.all ? [] : patterns);
  links?.forEach((link, position) => {
    if (position > 0) emit(run.out, 'stdout', '\n');
    printLink(run, link);
  });
  return links !== null;
}
