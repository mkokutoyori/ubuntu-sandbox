import type { DHCPClientLease } from '@/network/dhcp/types';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import { parseEnvironmentFile } from '../systemd/EnvironmentFile';
import type { ResolvedLinkConfig, ResolvedService } from './ResolvedService';
import { DEFAULT_ONLINE_REQUIREMENT, LOOPBACK_LINK, managerStateOf, type LinkState, type OnlineRequirement } from './LinkState';

const NETIF_DIRECTORY = '/run/systemd/netif';
const LINKS_DIRECTORY = `${NETIF_DIRECTORY}/links`;
const LEASES_DIRECTORY = `${NETIF_DIRECTORY}/leases`;
const LLDP_DIRECTORY = `${NETIF_DIRECTORY}/lldp`;
const MANAGER_STATE_PATH = `${NETIF_DIRECTORY}/state`;
const PRIVATE_DATA_NOTICE = '# This is private data. Do not parse.';
const STATE_FILE_MODE = 0o644;

export type StateFile = Readonly<Record<string, string>>;

export interface StateFileOwner {
  readonly uid: number;
  readonly gid: number;
}

const yesNo = (value: boolean): string => (value ? 'yes' : 'no');
const linkPath = (index: number): string => `${LINKS_DIRECTORY}/${index}`;
const leasePath = (index: number): string => `${LEASES_DIRECTORY}/${index}`;
const fileOf = (lines: readonly string[]): string => `${[PRIVATE_DATA_NOTICE, ...lines].join('\n')}\n`;
const listed = (key: string, values: readonly string[]): string[] => (values.length === 0 ? [] : [`${key}=${[...new Set(values)].join(' ')}`]);

interface NameServiceFacts {
  readonly dns: readonly string[];
  readonly ntp: readonly string[];
  readonly searchDomains: readonly string[];
  readonly routeDomains: readonly string[];
}

function nameServiceOf(link: LinkState, resolved: ResolvedLinkConfig): NameServiceFacts {
  return {
    dns: resolved.dnsServers,
    ntp: [...new Set([...(link.network?.ntp ?? []), ...(link.lease?.ntpServers ?? [])])],
    searchDomains: resolved.domains.filter((domain) => !domain.startsWith('~')),
    routeDomains: resolved.domains.filter((domain) => domain.startsWith('~')).map((domain) => domain.slice(1)),
  };
}

function requiredRangeText({ least, most }: OnlineRequirement): string {
  return most === DEFAULT_ONLINE_REQUIREMENT.most ? least : `${least}:${most}`;
}

function linkStateText(link: LinkState, resolved: ResolvedLinkConfig): string {
  const { network } = link;
  const facts = nameServiceOf(link, resolved);
  return fileOf([
    `ADMIN_STATE=${link.setup}`, `OPER_STATE=${link.operational}`, `CARRIER_STATE=${link.carrier}`, `ADDRESS_STATE=${link.address}`,
    `IPV4_ADDRESS_STATE=${link.ipv4Address}`, `IPV6_ADDRESS_STATE=${link.ipv6Address}`,
    ...(network === null ? [] : [
      ...(link.online === null ? [] : [`ONLINE_STATE=${link.online}`]),
      `REQUIRED_FOR_ONLINE=${yesNo(network.online.required)}`, `REQUIRED_OPER_STATE_FOR_ONLINE=${requiredRangeText(network.online)}`,
      `REQUIRED_FAMILY_FOR_ONLINE=${network.online.family}`, `ACTIVATION_POLICY=${network.activationPolicy}`, `NETWORK_FILE=${network.networkFile}`,
      `DNS=${facts.dns.join(' ')}`, `NTP=${facts.ntp.join(' ')}`, 'SIP=', `DOMAINS=${facts.searchDomains.join(' ')}`,
      `ROUTE_DOMAINS=${facts.routeDomains.join(' ')}`, `LLMNR=${resolved.llmnr ?? 'yes'}`, `MDNS=${resolved.mdns ?? 'no'}`,
      ...(resolved.defaultRoute === null ? [] : [`DNS_DEFAULT_ROUTE=${yesNo(resolved.defaultRoute)}`]),
      ...(resolved.dnsOverTls === null ? [] : [`DNS_OVER_TLS=${resolved.dnsOverTls}`]),
      ...(resolved.dnssec === null ? [] : [`DNSSEC=${resolved.dnssec}`]),
      ...listed('DNSSEC_NTA', resolved.negativeTrustAnchors),
    ]),
    ...(link.lease === null ? [] : [`DHCP_LEASE=${leasePath(link.index)}`]),
  ]);
}

function managerStateText(links: readonly LinkState[], resolver: ResolvedService): string {
  const state = managerStateOf(links);
  const facts = links.filter(({ name, network }) => name !== LOOPBACK_LINK && network !== null)
    .map((link) => nameServiceOf(link, resolver.linkConfig(link.name)));
  return fileOf([
    `OPER_STATE=${state.operational}`, `CARRIER_STATE=${state.carrier}`, `ADDRESS_STATE=${state.address}`,
    `IPV4_ADDRESS_STATE=${state.ipv4Address}`, `IPV6_ADDRESS_STATE=${state.ipv6Address}`,
    ...(state.online === null ? [] : [`ONLINE_STATE=${state.online}`]),
    ...listed('DNS', facts.flatMap(({ dns }) => dns)), ...listed('NTP', facts.flatMap(({ ntp }) => ntp)),
    ...listed('DOMAINS', facts.flatMap(({ searchDomains }) => searchDomains)), ...listed('ROUTE_DOMAINS', facts.flatMap(({ routeDomains }) => routeDomains)),
  ]);
}

function leaseText(lease: DHCPClientLease): string {
  return fileOf([
    `ADDRESS=${lease.ipAddress}`, `NETMASK=${lease.subnetMask}`, ...listed('ROUTER', lease.defaultGateway === null ? [] : [lease.defaultGateway]),
    `SERVER_ADDRESS=${lease.serverIdentifier}`, `T1=${lease.renewalTime}`, `T2=${lease.rebindingTime}`, `LIFETIME=${lease.leaseDuration}`,
    ...listed('DNS', lease.dnsServers), ...listed('NTP', lease.ntpServers), ...(lease.domainName === null ? [] : [`DOMAINNAME=${lease.domainName}`]),
  ]);
}

function dropFilesExcept(vfs: VirtualFileSystem, directory: string, kept: ReadonlySet<string>): void {
  for (const { name } of [...(vfs.listDirectory(directory) ?? [])]) {
    if (name !== '.' && name !== '..' && !kept.has(name)) vfs.deleteFile(`${directory}/${name}`);
  }
}

export function publishNetworkdState(vfs: VirtualFileSystem, owner: StateFileOwner, resolver: ResolvedService, currentLinks: () => LinkState[]): void {
  for (const directory of [NETIF_DIRECTORY, LINKS_DIRECTORY, LEASES_DIRECTORY, LLDP_DIRECTORY]) {
    if (!vfs.exists(directory)) vfs.mkdirp(directory, 0o755, owner.uid, owner.gid);
  }
  const links = currentLinks();
  const leased = links.filter(({ lease }) => lease !== null);
  const provide = (path: string, text: () => string): void => vfs.registerGeneratedFile(path, text, STATE_FILE_MODE, owner.uid, owner.gid);
  const current = (index: number): LinkState | undefined => currentLinks().find((link) => link.index === index);
  provide(MANAGER_STATE_PATH, () => managerStateText(currentLinks(), resolver));
  for (const { index } of links) {
    provide(linkPath(index), () => {
      const link = current(index);
      return link === undefined ? '' : linkStateText(link, resolver.linkConfig(link.name));
    });
  }
  for (const { index } of leased) {
    provide(leasePath(index), () => {
      const lease = current(index)?.lease ?? null;
      return lease === null ? '' : leaseText(lease);
    });
  }
  dropFilesExcept(vfs, LINKS_DIRECTORY, new Set(links.map(({ index }) => String(index))));
  dropFilesExcept(vfs, LEASES_DIRECTORY, new Set(leased.map(({ index }) => String(index))));
}

export function retireNetworkdState(vfs: VirtualFileSystem, owner: StateFileOwner): void {
  const last = vfs.readFile(MANAGER_STATE_PATH);
  for (const directory of [LINKS_DIRECTORY, LEASES_DIRECTORY]) dropFilesExcept(vfs, directory, new Set());
  if (last === null) return;
  vfs.deleteFile(MANAGER_STATE_PATH);
  vfs.createFileAt(MANAGER_STATE_PATH, last, STATE_FILE_MODE, owner.uid, owner.gid);
}

function readStateFile(vfs: VirtualFileSystem, path: string): StateFile | null {
  const text = vfs.readFile(path);
  return text === null ? null : parseEnvironmentFile(text);
}

export const readManagerState = (vfs: VirtualFileSystem): StateFile | null => readStateFile(vfs, MANAGER_STATE_PATH);
export const readLinkState = (vfs: VirtualFileSystem, index: number): StateFile | null => readStateFile(vfs, linkPath(index));
export const readLease = (vfs: VirtualFileSystem, index: number): StateFile | null => readStateFile(vfs, leasePath(index));
