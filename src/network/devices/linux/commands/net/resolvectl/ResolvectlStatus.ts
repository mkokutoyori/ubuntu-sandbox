import { emit } from '../../../kerberos/Krb5ToolOutput';
import { RUN_STUB_RESOLV, RUN_UPSTREAM_RESOLV } from '../../../net/ResolvedService';
import { parseBoolean } from '../../../systemd/ConfigFiles';
import { renderTable, type TableCell } from '../../../systemd/SystemdTable';
import { columnsOf, isLoopback, linksOf, type ResolvectlRun } from './ResolvectlHost';

export type StatusMode = 'dns' | 'domain' | 'default-route' | 'llmnr' | 'mdns' | 'dnsovertls' | 'dnssec' | 'nta';

const ETC_RESOLV_CONF = '/etc/resolv.conf';
const STATIC_RESOLV_CONF = '/usr/lib/systemd/resolv.conf';
const LIST_INDENT = 'Global: '.length;

const yesNo = (value: boolean): string => (value ? 'yes' : 'no');

function extendedBoolean(name: string, value: string): string {
  const parsed = parseBoolean(value);
  return parsed === null ? `${name}=${value}` : `${parsed ? '+' : '-'}${name}`;
}

function protocols({ service }: ResolvectlRun, link: string | null): string[] {
  const dnssec = service.dnssecModeFor(link);
  return [
    ...(link === null ? [] : [`${service.isDefaultRoute(link) ? '+' : '-'}DefaultRoute`]),
    extendedBoolean('LLMNR', service.llmnrFor(link)),
    extendedBoolean('mDNS', service.mdnsFor(link)),
    extendedBoolean('DNSOverTLS', service.dnsOverTlsModeFor(link)),
    `DNSSEC=${dnssec}/${dnssec === 'no' ? 'unsupported' : 'supported'}`,
  ];
}

function resolvConfMode({ ctx }: ResolvectlRun): string {
  const { vfs } = ctx.executor;
  const current = vfs.resolveInode(ETC_RESOLV_CONF);
  if (current === null) return 'missing';
  const known = [['uplink', RUN_UPSTREAM_RESOLV], ['stub', RUN_STUB_RESOLV], ['static', STATIC_RESOLV_CONF]] as const;
  return known.find(([, path]) => vfs.resolveInode(path) === current)?.[0] ?? 'foreign';
}

function currentScopes({ ctx, service }: ResolvectlRun, link: string): string[] {
  const port = ctx.net.getPorts().get(link);
  if (port === undefined || !port.getIsUp() || !(port.isConnected() || port.isCarrierless())) return [];
  const hasIpv4 = port.getIPAddress() !== null;
  const ipv6 = port.getIPv6Addresses();
  const routable = hasIpv4 || ipv6.some((entry) => !entry.address.isLinkLocal());
  const multicast = (protocol: 'llmnr' | 'mdns', label: string): string[] => (service.linkLocalMode(protocol, link) === 'no' ? [] : [
    ...(hasIpv4 ? [`${label}/IPv4`] : []), ...(ipv6.length > 0 ? [`${label}/IPv6`] : []),
  ]);
  return [...(routable && service.linkConfig(link).dnsServers.length > 0 ? ['DNS'] : []), ...multicast('llmnr', 'LLMNR'), ...multicast('mdns', 'mDNS')];
}

type Entry = readonly [string, readonly string[]];

function wrapped(items: readonly string[], width: number): string[] {
  const lines: string[] = [];
  for (const item of items) {
    const last = lines.length - 1;
    if (last >= 0 && lines[last].length + 1 + item.length <= width) lines[last] += ` ${item}`;
    else lines.push(item);
  }
  return lines;
}

function printEntries(run: ResolvectlRun, entries: readonly Entry[]): void {
  const keyWidth = Math.max(...entries.map(([key]) => key.length));
  const valueWidth = run.onTerminal ? columnsOf(run) - keyWidth - 1 : Number.POSITIVE_INFINITY;
  const rows = entries.flatMap(([key, items]) => wrapped(items, valueWidth).map((line, index): TableCell[] => [
    { kind: 'text', value: index === 0 ? key : '' }, { kind: 'string', value: line },
  ]));
  emit(run.out, 'stdout', renderTable([{ header: 'key', align: 'right' }, { header: 'value', align: 'left' }], rows, false, run.palette));
}

const listed = (key: string, items: readonly string[]): Entry[] => (items.length === 0 ? [] : [[key, items]]);
const current = (server: string | null): Entry[] => (server === null ? [] : [['Current DNS Server:', [server]]]);

function linkTitle({ ctx, palette }: ResolvectlRun, link: string | null): string {
  return `${palette.highlight}${link === null ? 'Global' : `Link ${ctx.net.getIfIndex(link)} (${link})`}${palette.normal}`;
}

function printGlobal(run: ResolvectlRun): void {
  const { service } = run;
  const { dnsServers, fallbackDns, domains } = service.getGlobal();
  emit(run.out, 'stdout', `${linkTitle(run, null)}\n`);
  printEntries(run, [
    ['Protocols:', protocols(run, null)], ['resolv.conf mode:', [resolvConfMode(run)]],
    ...current(service.currentServerOf(null)), ...listed('DNS Servers:', dnsServers), ...listed('Fallback DNS Servers:', fallbackDns), ...listed('DNS Domain:', domains),
  ]);
}

export function printLink(run: ResolvectlRun, link: string, separated: boolean): void {
  const { service } = run;
  const { dnsServers, domains } = service.linkConfig(link);
  const scopes = currentScopes(run, link);
  emit(run.out, 'stdout', `${separated ? '\n' : ''}${linkTitle(run, link)}\n`);
  printEntries(run, [
    ['Current Scopes:', [scopes.length === 0 ? 'none' : scopes.join(' ')]], ['Protocols:', protocols(run, link)],
    ...current(service.currentServerOf(link)), ...listed('DNS Servers:', dnsServers), ...listed('DNS Domain:', domains),
  ]);
}

export function printStatus(run: ResolvectlRun): void {
  printGlobal(run);
  for (const link of linksOf(run.ctx)) printLink(run, link, true);
}

function printList(run: ResolvectlRun, link: string | null, items: readonly string[]): void {
  const columns = columnsOf(run);
  let position = (link === null ? 'Global' : `Link ${run.ctx.net.getIfIndex(link)} (${link})`).length + 2;
  let text = `${linkTitle(run, link)}:`;
  for (const item of items) {
    if (position <= LIST_INDENT || position + 1 + item.length < columns) {
      text += ` ${item}`;
      position += 1 + item.length;
    } else {
      text += `\n${' '.repeat(LIST_INDENT)}${item}`;
      position = item.length + LIST_INDENT;
    }
  }
  emit(run.out, 'stdout', `${text}\n`);
}

function printValue(run: ResolvectlRun, link: string | null, value: string): void {
  emit(run.out, 'stdout', `${linkTitle(run, link)}: ${value}\n`);
}

export function printSetting(run: ResolvectlRun, mode: StatusMode, link: string | null): void {
  const { service } = run;
  const holder = link === null ? service.getGlobal() : service.linkConfig(link);
  switch (mode) {
    case 'dns': return printList(run, link, holder.dnsServers);
    case 'domain': return printList(run, link, holder.domains);
    case 'nta': return printList(run, link, link === null ? [] : [...service.linkConfig(link).negativeTrustAnchors].sort());
    case 'default-route': return link === null ? printGlobal(run) : printValue(run, link, yesNo(service.isDefaultRoute(link)));
    case 'llmnr': return printValue(run, link, service.llmnrFor(link));
    case 'mdns': return printValue(run, link, service.mdnsFor(link));
    case 'dnsovertls': return printValue(run, link, service.dnsOverTlsModeFor(link));
    case 'dnssec': return printValue(run, link, service.dnssecModeFor(link));
  }
}

export function printSettingEverywhere(run: ResolvectlRun, mode: StatusMode): void {
  printSetting(run, mode, null);
  for (const link of linksOf(run.ctx).filter((name) => !isLoopback(name))) printSetting(run, mode, link);
}
