/**
 * Linux `ip` command handler (iproute2)
 *
 * Implements: ip addr, ip link, ip route, ip neigh, ip help
 * Uses IpNetworkContext to access network state without coupling to EndHost.
 *
 * Error messages and output match real iproute2 behavior.
 */

import { RoutingTableNames } from './network/RoutingTableNames';
import { executeIpXfrm, type IpXfrmContext } from './xfrm/IpXfrmCommand';
import { abbreviates, chosen, IprouteArguments } from './iproute/IprouteArguments';
import {
  accepted, duplicateArgument, failure, IprouteError, kernelExplanation, kernelRefusal, invalidArgument, unknownDevice,
} from './iproute/IprouteFailure';
import {
  ADDRESS_USAGE, IP_USAGE, LINK_USAGE, MULTICAST_ADDRESS_USAGE, NEIGHBOUR_USAGE, ROUTE_USAGE, RULE_USAGE, TUNNEL_USAGE,
} from './iproute/IprouteUsage';
import { hasHostBits, prefixCovers, type AddressFamily, type InetPrefix } from './iproute/InetPrefix';
import { IPROUTE_VERSION, ipObject, parseCommandLine, withoutNamespace, type GlobalOptions, type IpCommandLine } from './iproute/GlobalOptions';
import { parseAddressChange, parseAddressFilter, selectsAddresses, type AddressFilter } from './iproute/AddressArguments';
import {
  expectHardwareAddress, expectNoTypeWords, parseBondOptions, parseLinkChange, parseVethPeer, parseVlanOptions,
  type LinkChange,
} from './iproute/LinkArguments';
import { parseNeighbourChange, parseNeighbourFilter, parseNeighbourLookup } from './iproute/NeighbourArguments';
import { parseRoute, parseRouteFilter, parseRouteLookup, type RouteFilter, type RouteWords } from './iproute/RouteArguments';
import { parseRuleChange, parseRuleFilter, type RuleWords } from './iproute/RuleArguments';
import { parseTunnel } from './iproute/TunnelArguments';
import { DEFAULT_QDISC_FALLBACK } from './LinuxIpv4Settings';
import { findHostByAddress } from './network/HostLookup';
import { ipColorizer, type IpColorizer } from './LinuxIpColor';
import { IPAddress, IPv6Address, MACAddress, SubnetMask } from '../../core/types';
import type { RouteAttributes, RouteException, RouteRemovalFilter } from '../EndHost';
import { broadcastAddress, inSameSubnet } from '../../core/ip';
import { ipv6ToBigInt } from '../../core/Ipv6Arithmetic';
import {
  buildAddrJsonEntry,
  buildLinkJsonEntry,
  buildRouteJsonEntry,
  shownRoutePrefix,
  buildNeighJsonEntry,
  toJsonText,
} from './commands/net/IpJsonFormat';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { strerror } from '@/network/core/Errno';

// ─── Network Context Interface ──────────────────────────────────────

export interface IpInterfaceInfo {
  name: string;
  mac: string;
  ip: string | null;
  mask: string | null;
  cidr: number | null;
  mtu: number;
  isUp: boolean;
  isConnected: boolean;
  isDHCP: boolean;
  leaseRemainingSec?: number | null;
  txQueueLen?: number;
  pointToPoint?: boolean;
  ppp?: boolean;
  peer?: string | null;
  qdisc?: string;
  promiscuous?: boolean;
  master?: string | null;
  counters: {
    framesIn: number;
    framesOut: number;
    bytesIn: number;
    bytesOut: number;
    errorsIn?: number;
    errorsOut?: number;
  };
  ipv6?: IpInterfaceV6Address[];
  secondaryIPs?: Array<{ ip: string; cidr: number; secondary?: boolean }>;
  /**
   * Interface sans notion de porteuse (`lo`, `dummy`). Linux la
   * distingue partout : son état opérationnel est `UNKNOWN` — ni `UP`
   * ni `DOWN`, parce que la question ne se pose pas — et ses fanions
   * portent `NOARP` au lieu de `MULTICAST`.
   */
  carrierless?: boolean;
}

export interface IpInterfaceV6Address {
  address: string;
  prefixLength: number;
  scope: 'host' | 'link' | 'global';
  flags?: readonly string[];
  validLft?: number | null;
  preferredLft?: number | null;
}

function lifetimeText(seconds: number | null | undefined): string {
  return seconds === null || seconds === undefined ? 'forever' : `${seconds}sec`;
}

export interface IpRouteEntry {
  network: string;
  cidr: number;
  nextHop: string | null;
  iface: string;
  type: 'connected' | 'static' | 'default';
  metric: number;
  protocol?: string;
  isDHCP: boolean;
  srcIp?: string;
  /** The route's interface has no carrier; `ip route` renders `linkdown`. */
  linkdown?: boolean;
}

export interface IpNeighborEntry {
  ip: string;
  mac: string;
  iface: string;
  state: string;
  router?: boolean;
}

export interface IpV6RouteEntry {
  prefix: string;
  prefixLength: number;
  nextHop: string | null;
  iface: string;
  type: 'connected' | 'static' | 'default' | 'ra';
  proto?: 'ra';
  metric: number;
  expiresInMs?: number;
  preference?: number;
}

function routeTail6(route: IpV6RouteEntry): string {
  const expires = route.expiresInMs === undefined ? '' : `expires ${Math.floor(route.expiresInMs / 1000)}sec `;
  const preference = route.preference === 1 ? 'high' : route.preference === -1 ? 'low' : 'medium';
  return `${expires}pref ${preference}`;
}

export interface IpTunnelInfo {
  name: string;
  mode: 'gre';
  local: string;
  remote: string;
  key?: number;
  ttl?: number;
}

export interface IpTunnelContext {
  addTunnel(name: string, local: string, remote: string, opts?: { key?: number; ttl?: number }): string;
  removeTunnel(name: string): string;
  listTunnels(): IpTunnelInfo[];
}

export interface IpLinkOpsContext {
  addDummy(name: string): string;
  addBond(name: string): string;
  enslave(bond: string, iface: string): string;
  release(iface: string): string;
  bondOption(bond: string, key: string, value: string): boolean;
  addVeth(name: string, peerName: string): string;
  addVlan(name: string, parent: string, vid: number, mvrp?: boolean): string;
  addWireguard(name: string): string;
  deleteLink(name: string): string;
  kindOf?(name: string): string | null;
}

export interface IpNetworkContext {
  /**
   * The machine these commands run on, so a neighbour lookup follows the
   * cable plant from here (docs/PRD-Frame-Only-Refactor.md P6).
   */
  getLocalDevice?(): object | null;
  getInterfaceNames(): string[];
  routingTableNames?(): RoutingTableNames;
  getInterfaceInfo(name: string): IpInterfaceInfo | null;
  /** Stable ifindex for an interface, assigned once, never recomputed from list position. */
  getIfIndex(name: string): number;
  configureInterface(ifName: string, ip: IPAddress, cidr: number): string;
  addInterfaceIP?(ifName: string, ip: IPAddress, cidr: number): string;
  addInterfaceIPv6?(ifName: string, addr: string, prefixLength: number): string;
  removeInterfaceIPv6?(ifName: string, addr: string): string;
  removeInterfaceAddress?(ifName: string, ip: IPAddress): string;
  removeInterfaceIP(ifName: string): string;
  getRoutingTable(tableId?: number): IpRouteEntry[];
  getIPv6RoutingTable?(): IpV6RouteEntry[];
  ownsIPv6Address?(address: string): boolean;
  selectIPv6Source?(iface: string, destination: string): string | null;
  addIPv6Route?(
    prefix: string, prefixLength: number, gateway: string | null, dev: string | null,
    metric?: number,
  ): string;
  deleteIPv6Route?(prefix: string, prefixLength: number, gateway: string | null): string;
  addDefaultRoute(gateway: IPAddress, metric?: number, mode?: 'add' | 'append' | 'replace'): string;
  addStaticRoute(
    network: IPAddress,
    cidr: number,
    gateway: IPAddress,
    metric?: number,
    routeOpts?: { allowDuplicate?: boolean; table?: number },
  ): string;
  addDeviceRoute?(network: IPAddress, cidr: number, iface: string, table?: number, metric?: number): string;
  gatewayReachable?(gateway: IPAddress, iface?: string): boolean;
  stampRoute?(network: IPAddress, cidr: number, table: number, attributes: RouteAttributes): void;
  deleteDefaultRoute(filter?: RouteRemovalFilter): string;
  deleteRoute(
    network: IPAddress,
    cidr: number,
    filter?: RouteRemovalFilter & { table?: number },
  ): string;
  getNeighborTable(): IpNeighborEntry[];
  getNeighborTable6?(): IpNeighborEntry[];
  addNeighbor(ip: IPAddress, mac: MACAddress, ifName: string): string;
  deleteNeighbor(ip: IPAddress, ifName: string): string;
  flushNeighbors(ifName?: string): string;
  setInterfaceUp(ifName: string): string;
  setInterfaceDown(ifName: string): string;
  setInterfaceMTU(ifName: string, mtu: number): string;
  setInterfaceMac(ifName: string, mac: string): string;
  setInterfaceTxQueueLen(ifName: string, n: number): string;
  setInterfacePromiscuous(ifName: string, on: boolean): string;
  /** Optional XFRM (IPsec) context for ip xfrm commands */
  xfrm?: IpXfrmContext;
  /** Optional GRE tunnel context for ip tunnel commands */
  tunnel?: IpTunnelContext;
  /** Optional virtual interface CRUD for ip link add/delete */
  linkOps?: IpLinkOpsContext;
  /** Optional policy-routing rule context for ip rule */
  rule?: IpRuleContext;
  resolveRouteWithRules(
    dest: IPAddress, from: IPAddress | null,
  ): { iface: string; nextHopIP: string; table: number; source?: string } | null;
  routeLookupFacts?(dest: IPAddress): { local: boolean; uid: number; exception: RouteException | null };
  flushRouteCache?(): string;
  /** Optional network namespace CRUD for ip netns (list/add/del only — exec is handled upstream) */
  netns?: IpNetnsContext;
  /** Optional IPv4 multicast membership context for `ip maddr` (IGMP). */
  maddr?: IpMaddrContext;
}

export interface IpMaddrContext {
  join(ifName: string, group: string): boolean;
  leave(ifName: string, group: string): boolean;
  list(ifName?: string): Array<{ iface: string; group: string }>;
}

export interface IpNetnsContext {
  add(name: string): string;
  remove(name: string): string;
  list(): string[];
}

export interface IpRuleInfo {
  priority: number;
  from?: string;
  to?: string;
  fwmark?: number;
  inverted?: boolean;
  suppressPrefixLength?: number;
  table: number;
}

export interface IpRuleContext {
  addRule(rule: Omit<IpRuleInfo, 'priority'> & { priority?: number }): string;
  removeRule(priority: number): string;
  listRules(): IpRuleInfo[];
}

export type IpFamily = AddressFamily;

export interface IpOutputOptions {
  family: IpFamily;
  stats: boolean;
  json: boolean;
  pretty: boolean;
  oneline: boolean;
  /** Ce qui colorie la sortie, ou l'identité quand `-c` est absent. */
  color: IpColorizer;
  brief: boolean;
  warn(line: string): void;
}

export interface IpCommandResult {
  readonly output: string;
  readonly stderr: string;
  readonly exitCode: number;
}

export function runIpCommand(ctx: IpNetworkContext, args: readonly string[], outputPiped = false): IpCommandResult {
  const warnings: string[] = [];
  const settled = (output: string, exitCode: number, complaint?: string): IpCommandResult => (
    { output, stderr: [...warnings, ...(complaint === undefined ? [] : [complaint])].join('\n'), exitCode });
  try {
    return settled(dispatchIp(ctx, parseCommandLine(args), outputPiped, (line) => { warnings.push(line); }), 0);
  } catch (error) {
    if (error instanceof IprouteError) return settled('', error.exitCode, error.message);
    throw error;
  }
}

/**
 * `outputPiped` répond au seul `-c=auto` : le vrai `ip` n'y colorie que
 * si sa sortie standard est un terminal. Les trois autres formes (`-c`
 * nu, `=always`, `=never`) tranchent sans rien demander à personne.
 */
export function executeIpCommand(ctx: IpNetworkContext, args: string[], outputPiped = false): string {
  const { output, stderr } = runIpCommand(ctx, args, outputPiped);
  return [stderr, output].filter((text) => text !== '').join('\n');
}

function outputOptions(options: GlobalOptions, outputPiped: boolean, warn: (line: string) => void): IpOutputOptions {
  const { family, stats, json, pretty, oneline, brief } = options;
  const color = ipColorizer(options.color === 'always' || (options.color === 'auto' && !outputPiped));
  return { family, stats, json, pretty, oneline, brief, color, warn };
}

function dispatchIp(ctx: IpNetworkContext, line: IpCommandLine, outputPiped: boolean, warn: (line: string) => void): string {
  if (line.options.version) return `ip utility, ${IPROUTE_VERSION}`;
  const [word, ...rest] = line.words;
  if (word === undefined) throw new IprouteError(IP_USAGE);
  const opts = outputOptions(line.options, outputPiped, warn);
  switch (ipObject(word)) {
    case 'help': throw new IprouteError(IP_USAGE);
    case 'address': return ipAddr(ctx, rest, opts);
    case 'link': return ipLink(ctx, rest, opts);
    case 'route': return ipRoute(ctx, rest, opts);
    case 'neighbor': case 'neighbour': return ipNeigh(ctx, rest, opts);
    case 'xfrm': {
      if (ctx.xfrm === undefined) throw kernelRefusal('Operation not supported');
      const { output, exitCode } = executeIpXfrm(ctx.xfrm, { stats: opts.stats, oneline: opts.oneline }, rest);
      if (exitCode !== 0) throw new IprouteError(output, exitCode);
      return output;
    }
    case 'tunnel': case 'tunl': return ipTunnel(ctx, rest);
    case 'rule': return ipRule(ctx, rest, opts);
    case 'netns': return ipNetns(ctx, rest, line.options.everything);
    case 'maddress': return ipMaddr(ctx, rest);
    case 'monitor': return '';
    case null: throw failure(`Object "${word}" is unknown, try "ip help".`);
    default: throw kernelRefusal('Operation not supported');
  }
}

const LISTING_VERBS = ['list', 'show', 'lst'] as const;
const isListing = (word: string): boolean => chosen(word, LISTING_VERBS) !== undefined;
const unknownCommand = (word: string, object: string): IprouteError =>
  new IprouteError(`Command "${word}" is unknown, try "ip ${object} help".`);
const knownDevice = (ctx: IpNetworkContext) => (name: string): boolean => ctx.getInterfaceInfo(name) !== null;

function refuseUnmodelled(words: readonly string[]): void {
  if (words.length > 0) throw kernelRefusal('Operation not supported');
}

// ─── ip maddr ───────────────────────────────────────────────────────

/**
 * `ip maddr {add|del|show} [ADDRESS] [dev NAME]` — multicast group
 * membership. iproute2 accepts an IPv4 group here and the kernel joins it,
 * which is what makes an IGMP Membership Report go out.
 */
function ipMaddr(ctx: IpNetworkContext, args: readonly string[]): string {
  const m = ctx.maddr;
  if (!m) throw kernelRefusal('Operation not supported');
  const verb = args[0] ?? 'show';
  const change = chosen(verb, ['add', 'delete'] as const);
  if (change === undefined && !isListing(verb)) {
    throw abbreviates(verb, 'help') ? new IprouteError(MULTICAST_ADDRESS_USAGE) : unknownCommand(verb, 'maddr');
  }
  const words = new IprouteArguments(args.slice(1));
  let dev: string | null = null;
  let group: string | null = null;
  while (words.remaining) {
    const word = words.take();
    if (word === 'dev') dev = words.take();
    else {
      const value = change !== undefined && abbreviates(word, 'address') ? words.take() : word;
      if (abbreviates(value, 'help')) throw new IprouteError(MULTICAST_ADDRESS_USAGE);
      if (change === undefined) dev = value;
      else if (group !== null) throw duplicateArgument('address', value);
      else group = value;
    }
  }

  if (change === undefined) {
    const byIface = new Map<string, string[]>();
    for (const entry of m.list(dev ?? undefined)) {
      const list = byIface.get(entry.iface) ?? [];
      list.push(entry.group);
      byIface.set(entry.iface, list);
    }
    const names = dev ? [dev] : ctx.getInterfaceNames();
    const lines: string[] = [];
    for (const name of names) {
      if (!ctx.getInterfaceInfo(name)) continue;
      lines.push(`${ctx.getIfIndex(name)}:\t${name}`);
      // Every interface is permanently a member of the all-systems group.
      lines.push(`\tinet 224.0.0.1`);
      for (const g of byIface.get(name) ?? []) lines.push(`\tinet ${g}`);
    }
    return lines.join('\n');
  }

  if (dev === null) throw new IprouteError('Not enough information: "dev" is required.');
  if (!ctx.getInterfaceInfo(dev)) throw failure(`ioctl: ${strerror('ENODEV')}`);
  if (group === null || IPAddress.tryParse(group) === null) throw failure(`"${group ?? ''}" is invalid lladdr.`);
  const ok = change === 'add' ? m.join(dev, group) : m.leave(dev, group);
  if (!ok) throw failure(`ioctl: ${strerror(change === 'add' ? 'EINVAL' : 'ENOENT')}`);
  return '';
}

// ─── ip addr ────────────────────────────────────────────────────────

const ADDRESS_VERBS = ['add', 'change', 'replace', 'delete', 'list', 'show', 'lst', 'flush', 'save', 'showdump', 'restore', 'help'] as const;

function ipAddr(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  if (args.length === 0) return ipAddrShow(ctx, [], opts);
  const rest = args.slice(1);
  switch (args[0] === 'chg' ? 'change' : chosen(args[0], ADDRESS_VERBS)) {
    case 'add': return ipAddrAdd(ctx, rest, opts);
    case 'change': return ipAddrChangeOrReplace(ctx, rest, 'change', opts);
    case 'replace': return ipAddrChangeOrReplace(ctx, rest, 'replace', opts);
    case 'delete': return ipAddrDel(ctx, rest, opts);
    case 'list': case 'show': case 'lst': return ipAddrShow(ctx, rest, opts);
    case 'flush': return ipAddrFlush(ctx, rest, opts);
    case 'help': throw new IprouteError(ADDRESS_USAGE);
    case undefined: throw unknownCommand(args[0], 'address');
    default: throw kernelRefusal('Operation not supported');
  }
}

interface ListedAddress {
  readonly text: string;
  readonly scope: string;
  readonly label: string | null;
  readonly flags: ReadonlySet<string>;
}

function keepsAddress(filter: AddressFilter, address: ListedAddress): boolean {
  if (filter.covering !== null && !prefixCovers(filter.covering, address.text)) return false;
  if (filter.scope !== null && address.scope !== filter.scope) return false;
  if (filter.label !== null && address.label !== null && address.label !== filter.label) return false;
  return [...filter.flags].every(([flag, wanted]) => address.flags.has(flag) === wanted);
}

interface RoleAddress { readonly ip: string; readonly cidr: number; readonly secondary: boolean }

function withRoles(info: IpInterfaceInfo): RoleAddress[] {
  const primaries = info.ip !== null && info.cidr !== null ? [{ ip: info.ip, cidr: info.cidr }] : [];
  const placed = (info.secondaryIPs ?? []).map(({ ip, cidr, secondary: known }) => {
    const secondary = known ?? primaries.some((primary) => primary.cidr === cidr
      && inSameSubnet(primary.ip, ip, SubnetMask.fromCIDR(cidr).toString()));
    if (!secondary) primaries.push({ ip, cidr });
    return { ip, cidr, secondary };
  });
  return [...placed.filter(({ secondary }) => !secondary), ...placed.filter(({ secondary }) => secondary)];
}

function onlyListed(info: IpInterfaceInfo, filter: AddressFilter, family: IpFamily): IpInterfaceInfo | null {
  const held = info.ip !== null || (info.secondaryIPs ?? []).length > 0 || (info.ipv6 ?? []).length > 0;
  if (family === 'link') return info;
  if (family === 'any' && (!held || !selectsAddresses(filter))) return info;
  const permanent = new Set(info.isDHCP ? [] : ['permanent']);
  const primaryKept = family !== 'inet6' && info.ip !== null && info.cidr !== null
    && keepsAddress(filter, { text: info.ip, scope: scopeIpv4(info.ip), label: info.name, flags: permanent });
  const secondaries = family === 'inet6' ? [] : withRoles(info).filter(({ ip, secondary }) => keepsAddress(filter, {
    text: ip, scope: scopeIpv4(ip), label: info.name, flags: new Set(['permanent', ...(secondary ? ['secondary'] : [])]),
  }));
  const sixes = family === 'inet' ? [] : (info.ipv6 ?? []).filter((v6) => keepsAddress(filter, {
    text: v6.address, scope: v6.scope, label: null,
    flags: new Set([...(v6.flags ?? []).map((flag) => (flag === 'temporary' ? 'secondary' : flag)), ...(v6.flags?.includes('dynamic') ? [] : ['permanent'])]),
  }));
  if (!primaryKept && secondaries.length === 0 && sixes.length === 0) return null;
  return { ...info, ...(primaryKept ? {} : { ip: null, mask: null, cidr: null }), secondaryIPs: secondaries, ipv6: sixes };
}

function selectedInterfaces(ctx: IpNetworkContext, filter: AddressFilter, family: IpFamily): IpInterfaceInfo[] {
  const names = filter.device !== null ? [filter.device] : ['lo', ...ctx.getInterfaceNames().filter((name) => name !== 'lo')];
  const selected: IpInterfaceInfo[] = [];
  for (const name of names) {
    const info = ctx.getInterfaceInfo(name);
    if (info === null) continue;
    if (filter.up && !computeIfaceFlags(info).includes('UP')) continue;
    if (filter.master === false && info.master) continue;
    if (typeof filter.master === 'string' && info.master !== filter.master) continue;
    if (filter.kind !== null && ctx.linkOps?.kindOf?.(name) !== filter.kind) continue;
    const listed = onlyListed(info, filter, family);
    if (listed !== null) selected.push(listed);
  }
  return selected;
}

const FLUSH_ROUND_REPORT = (count: number): string => `\n*** Round 1, deleting ${count} addresses ***\n*** Flush is complete after 1 round ***`;

function ipAddrFlush(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  if (args.length === 0) throw failure('Flush requires arguments.');
  if (opts.family === 'link') throw failure('Cannot flush link addresses.');
  const filter = parseAddressFilter(args, opts.family, knownDevice(ctx));
  let removed = 0;
  for (const info of selectedInterfaces(ctx, filter, opts.family)) {
    if (opts.family !== 'inet6') {
      for (const { ip } of info.secondaryIPs ?? []) {
        accepted(ctx.removeInterfaceAddress?.(info.name, new IPAddress(ip)) ?? '');
        removed++;
      }
      if (info.ip !== null) {
        accepted(ctx.removeInterfaceIP(info.name));
        removed++;
      }
    }
    if (opts.family === 'inet') continue;
    for (const { address } of info.ipv6 ?? []) {
      accepted(ctx.removeInterfaceIPv6?.(info.name, address) ?? '');
      removed++;
    }
  }
  if (!opts.stats) return '';
  return removed === 0 ? 'Nothing to flush.' : FLUSH_ROUND_REPORT(removed);
}

function ipAddrShow(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const filter = parseAddressFilter(args, opts.family, knownDevice(ctx));
  const infos = selectedInterfaces(ctx, filter, opts.family);
  if (opts.brief) return ipAddrBrief(infos, opts);
  if (opts.json) {
    return toJsonText(infos.map((info) => buildAddrJsonEntry(info, ctx.getIfIndex(info.name), computeIfaceFlags(info), opts.family, opts.stats)), opts.pretty);
  }
  if (opts.oneline) return infos.flatMap((info) => onelineAddresses(info, ctx.getIfIndex(info.name), opts)).join('\n');
  return infos.map((info) => formatAddrInterface(info, ctx.getIfIndex(info.name), opts)).join('\n');
}

const ONE_LINE_SEPARATOR = '\\';

function collapseOneline(block: string): string {
  return block.split('\n').join(ONE_LINE_SEPARATOR);
}

function onelineAddresses(info: IpInterfaceInfo, idx: number, opts: IpOutputOptions): string[] {
  const lines = formatAddrInterface(info, idx, { ...opts, stats: false }).split('\n');
  const first = lines.findIndex((line) => line.startsWith('    inet'));
  if (first === -1) return [];
  const addresses = lines.slice(first);
  return addresses.flatMap((line, at) => (at % 2 === 0 ? [`${idx}: ${info.name}${line}${ONE_LINE_SEPARATOR}${addresses[at + 1]}`] : []));
}

/**
 * Le `scope` d'une adresse IPv4, tel que le noyau le choisit : `host`
 * pour 127.0.0.0/8, qui ne quitte jamais la machine, `global` sinon.
 * C'est une propriété de l'adresse et non de l'interface qui la porte.
 */
function scopeIpv4(ip: string | null): string {
  return ip !== null && ip.startsWith('127.') ? 'host' : 'global';
}

/**
 * La forme d'un lien : son état opérationnel, sa file d'attente et sa
 * longueur de file.
 *
 * `ip addr` et `ip link` décrivent la MÊME interface et calculaient ces
 * trois faits chacun de leur côté, si bien qu'une machine annonçait
 * `state UNKNOWN` à l'une et `state UP` à l'autre pour `lo`, au même
 * instant. Une seule règle, deux vues.
 */
export function formeLien(info: IpInterfaceInfo): { state: string; qdisc: string; qlen: string } {
  return {
    // `UNKNOWN` est l'état d'une interface dont la porteuse n'est pas
    // une question : c'est ce que `lo` et une `dummy` affichent sur une
    // vraie machine.
    state: info.carrierless && !(info.pointToPoint && !info.isUp) ? 'UNKNOWN'
      : info.isUp && info.isConnected ? 'UP' : 'DOWN',
    // Pas de file sur une interface qui n'attend rien.
    qdisc: info.pointToPoint && !info.isUp ? 'noop' : info.carrierless && !info.ppp ? 'noqueue' : info.qdisc ?? DEFAULT_QDISC_FALLBACK,
    qlen: ` qlen ${info.txQueueLen ?? 1000}`,
  };
}

function linkLayerLine(info: IpInterfaceInfo, c: IpColorizer): string {
  if (info.pointToPoint) return `    link/${info.ppp ? 'ppp' : 'none'} `;
  const isLoopback = info.name === 'lo';
  return `    link/${isLoopback ? 'loopback' : 'ether'} ${c.mac(String(info.mac))} brd ${c.mac(isLoopback ? '00:00:00:00:00:00' : 'ff:ff:ff:ff:ff:ff')}`;
}

export function computeIfaceFlags(info: IpInterfaceInfo): string[] {
  const isLoopback = info.name === 'lo';
  const flags: string[] = [];

  if (isLoopback) {
    flags.push('LOOPBACK');
  } else {
    // `NO-CARRIER` n'a de sens que là où une porteuse peut manquer : une
    // interface `dummy` l'affichait, ce qu'aucun Linux n'écrit.
    if (info.isUp && !info.isConnected && !info.carrierless) flags.push('NO-CARRIER');
    flags.push(info.pointToPoint ? 'POINTOPOINT' : 'BROADCAST');
    // Rien à résoudre au bout d'une interface sans porteuse : le vrai
    // Linux marque `NOARP` là où une carte porte `MULTICAST`.
    if (info.ppp) flags.push('MULTICAST');
    if (info.carrierless) flags.push('NOARP');
  }
  if (info.isUp) flags.push('UP');
  // PROMISC is IFF bit 8 and MULTICAST bit 12, so the kernel lists it
  // first — that is the order iproute2 prints, not an arbitrary slot.
  if (info.promiscuous) flags.push('PROMISC');
  if (isLoopback) {
    flags.push('UP');
  } else if (!info.carrierless) {
    flags.push('MULTICAST');
  }
  if (info.isUp && info.isConnected) flags.push('LOWER_UP');

  return [...new Set(flags)];
}

function statsLines(info: IpInterfaceInfo): string[] {
  const c = info.counters;
  const errorsIn = c.errorsIn ?? 0;
  const errorsOut = c.errorsOut ?? 0;
  return [
    '    RX:  bytes packets errors dropped  missed   mcast',
    `    ${padToWidth(String(c.bytesIn), 5, 'right')}${padToWidth(String(c.framesIn), 8, 'right')}${padToWidth(String(errorsIn), 7, 'right')}${padToWidth('0', 8, 'right')}${padToWidth('0', 8, 'right')}${padToWidth('0', 8, 'right')}`,
    '    TX:  bytes packets errors dropped carrier collsns',
    `    ${padToWidth(String(c.bytesOut), 5, 'right')}${padToWidth(String(c.framesOut), 8, 'right')}${padToWidth(String(errorsOut), 7, 'right')}${padToWidth('0', 8, 'right')}${padToWidth('0', 8, 'right')}${padToWidth('0', 8, 'right')}`,
  ];
}

function formatAddrInterface(info: IpInterfaceInfo, idx: number, opts: IpOutputOptions): string {
  const isLoopback = info.name === 'lo';
  const uniqueFlags = computeIfaceFlags(info);
  const family = opts.family;

  const { state, qdisc, qlen } = formeLien(info);
  const group = 'default';

  const c = opts.color;
  const lines: string[] = [];
  lines.push(`${idx}: ${c.ifname(`${info.name}: `)}<${uniqueFlags.join(',')}> mtu ${info.mtu} qdisc ${qdisc}${info.master ? ` master ${info.master}` : ''} state ${c.operstate(state, `${state} `)}group ${group}${qlen}`);
  if (family === 'any') lines.push(linkLayerLine(info, c));
  if (opts.stats) lines.push(...statsLines(info));

  if (family !== 'inet6' && info.ip && info.cidr !== null) {
    const dynFlag = info.isDHCP ? 'dynamic ' : '';
    // Le `scope` est une propriété de l'ADRESSE, pas de l'interface :
    // 127.0.0.0/8 ne sort jamais de la machine, une 10.0.0.1 posée sur
    // `lo` si (c'est tout l'intérêt de l'y poser). En le déduisant de
    // l'interface, une adresse ajoutée sur la boucle était annoncée
    // `scope host` — donc décrite comme injoignable alors qu'elle est
    // précisément là pour être annoncée par un démon de routage.
    const scope = scopeIpv4(info.ip);
    // Une adresse de bouclage n'a pas de broadcast : `ip` n'en imprime
    // aucun pour `127.0.0.1/8`, et nous en calculions un.
    const brd = isLoopback || info.pointToPoint ? null : broadcastAddress(info.ip, info.cidr);
    // L'espace qui précède `scope` appartient à ce qui le précède : au
    // fragment colorié quand il y a un `brd`, à la chaîne nue sinon.
    const brdStr = brd ? ` brd ${c.inet(`${brd} `)}` : ' ';
    const local = info.peer ? `${c.inet(String(info.ip))} peer ${info.peer}` : c.inet(String(info.ip));
    lines.push(`    inet ${local}/${info.cidr}${brdStr}scope ${scope} ${dynFlag}${info.name}`);
    const lifetime = lifetimeText(info.isDHCP ? info.leaseRemainingSec : null);
    lines.push(`       valid_lft ${lifetime} preferred_lft ${lifetime}`);
  }
  if (family !== 'inet6') {
    for (const { ip, cidr, secondary } of withRoles(info)) {
      const secBrd = isLoopback || info.pointToPoint ? null : broadcastAddress(ip, cidr);
      lines.push(`    inet ${c.inet(ip)}/${cidr}${secBrd ? ` brd ${c.inet(`${secBrd} `)}` : ' '}scope ${scopeIpv4(ip)} ${secondary ? 'secondary ' : ''}${info.name}`);
      lines.push('       valid_lft forever preferred_lft forever');
    }
  }

  if (family !== 'inet') {
    for (const v6 of info.ipv6 ?? []) {
      const flags = (v6.flags ?? []).map((flag) => `${flag} `).join('');
      lines.push(`    inet6 ${c.inet6(String(v6.address))}/${v6.prefixLength} scope ${v6.scope} ${flags}`);
      lines.push(`       valid_lft ${lifetimeText(v6.validLft)} preferred_lft ${lifetimeText(v6.preferredLft)}`);
    }
  }

  return lines.join('\n');
}

function briefColumns(info: IpInterfaceInfo, c: IpColorizer): string {
  const { state } = formeLien(info);
  return `${c.ifname(`${padToWidth(info.name, 16)} `)}${c.operstate(state, `${padToWidth(state, 14)} `)}`;
}

function briefAddresses(info: IpInterfaceInfo, c: IpColorizer): string[] {
  const out: string[] = [];
  if (info.ip && info.cidr !== null) out.push(`${c.inet(String(info.ip))}/${info.cidr}`);
  for (const secondary of info.secondaryIPs ?? []) {
    out.push(`${c.inet(secondary.ip)}/${secondary.cidr}`);
  }
  for (const v6 of info.ipv6 ?? []) {
    out.push(`${c.inet6(String(v6.address))}/${v6.prefixLength}`);
  }
  return out;
}

function ipAddrBrief(infos: readonly IpInterfaceInfo[], opts: IpOutputOptions): string {
  return infos.map((info) => {
    const shown = {
      ...info,
      ...(opts.family === 'inet6' ? { ip: null, secondaryIPs: [] } : {}),
      ...(opts.family === 'inet' ? { ipv6: [] } : {}),
    };
    const addresses = briefAddresses(shown, opts.color);
    return `${briefColumns(info, opts.color)}${addresses.join(' ')}${addresses.length > 0 ? ' ' : ''}`;
  }).join('\n');
}

function ipLinkBrief(infos: readonly IpInterfaceInfo[], c: IpColorizer): string {
  return infos.map((info) => `${briefColumns(info, c)}${padToWidth(info.mac ?? '', 17)} <${computeIfaceFlags(info).join(',')}> `).join('\n');
}

function addrExistsOnDevice(info: IpInterfaceInfo, ipStr: string): boolean {
  if (info.ip === ipStr) return true;
  if ((info.secondaryIPs ?? []).some(s => s.ip === ipStr)) return true;
  if ((info.ipv6 ?? []).some(v6 => v6.address === ipStr)) return true;
  return false;
}

interface AddressTarget {
  readonly info: IpInterfaceInfo;
  readonly local: InetPrefix | null;
  readonly text: string;
}

function addressTarget(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): AddressTarget {
  const { local, localWord, device, broadcast, scope, label, unsupported } = parseAddressChange(args, opts.family, opts.warn);
  const info = ctx.getInterfaceInfo(device);
  if (local !== null && !local.lengthGiven && local.family === 'inet' && local.address === null) throw kernelRefusal('Invalid argument');
  if (info === null) throw unknownDevice(device);
  refuseUnmodelled(unsupported);
  if (label !== null && label !== device) refuseUnmodelled(['label']);
  if (broadcast !== null && broadcast !== '+' && local?.address instanceof IPAddress
    && broadcast !== '-' && broadcast.address?.toString() !== broadcastAddress(local.address.toString(), local.bits)) refuseUnmodelled(['broadcast']);
  if (broadcast === '-') refuseUnmodelled(['broadcast']);
  if (scope !== null && local?.address instanceof IPAddress && scope !== scopeIpv4(local.address.toString())) refuseUnmodelled(['scope']);
  return { info, local, text: local?.address?.toString().split('%')[0] ?? localWord };
}

function ipAddrAdd(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const { info, local, text } = addressTarget(ctx, args, opts);
  if (local === null || local.address === null) throw kernelRefusal('Invalid argument');
  if (addrExistsOnDevice(info, text)) throw kernelRefusal('File exists');
  if (local.address instanceof IPv6Address) {
    if (!ctx.addInterfaceIPv6) throw kernelRefusal('Operation not supported');
    return accepted(ctx.addInterfaceIPv6(info.name, text, local.bits));
  }
  return accepted((ctx.addInterfaceIP ?? ctx.configureInterface).call(ctx, info.name, local.address, local.bits));
}

function ipAddrChangeOrReplace(ctx: IpNetworkContext, args: readonly string[], mode: 'change' | 'replace', opts: IpOutputOptions): string {
  const { info, local, text } = addressTarget(ctx, args, opts);
  if (local === null || local.address === null) throw kernelRefusal('Invalid argument');
  const known = addrExistsOnDevice(info, text);
  if (mode === 'change' && !known) throw kernelRefusal('Cannot assign requested address');
  if (local.address instanceof IPv6Address) {
    if (known) return '';
    return accepted(ctx.addInterfaceIPv6?.(info.name, text, local.bits) ?? 'RTNETLINK answers: Operation not supported');
  }
  if (info.ip === text) return accepted(ctx.configureInterface(info.name, local.address, local.bits));
  if (known) accepted(ctx.removeInterfaceAddress?.(info.name, local.address) ?? '');
  return accepted((ctx.addInterfaceIP ?? ctx.configureInterface).call(ctx, info.name, local.address, local.bits));
}

const WILDCARD_DELETION = (word: string): string => [
  'Warning: Executing wildcard deletion to stay compatible with old scripts.',
  `         Explicitly specify the prefix length (${word}/32) to avoid this warning.`,
  '         This special behaviour is likely to disappear in further releases,',
  '         fix your scripts!',
].join('\n');

function ipAddrDel(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const { info, local, text } = addressTarget(ctx, args, opts);
  if (local === null) return accepted(ctx.removeInterfaceIP(info.name));
  const absent = kernelRefusal('Cannot assign requested address');
  if (local.address instanceof IPv6Address) {
    if (!(info.ipv6 ?? []).some((entry) => entry.address === text && entry.prefixLength === local.bits)) throw absent;
    return accepted(ctx.removeInterfaceIPv6?.(info.name, text) ?? 'RTNETLINK answers: Operation not supported');
  }
  if (local.address === null) throw absent;
  if (!local.lengthGiven) opts.warn(WILDCARD_DELETION(text));
  const held = [...(info.ip !== null ? [{ ip: info.ip, cidr: info.cidr }] : []), ...(info.secondaryIPs ?? [])].find(({ ip }) => ip === text);
  if (held === undefined || (local.lengthGiven && held.cidr !== local.bits)) throw absent;
  return accepted(ctx.removeInterfaceAddress ? ctx.removeInterfaceAddress(info.name, local.address) : ctx.removeInterfaceIP(info.name));
}

// ─── ip link ────────────────────────────────────────────────────────

const LINK_VERBS = ['add', 'set', 'change', 'replace', 'delete', 'show', 'lst', 'list', 'xstats', 'afstats', 'property', 'help'] as const;

function ipLink(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  if (args.length === 0) return ipLinkShow(ctx, [], opts);
  const rest = args.slice(1);
  switch (chosen(args[0], LINK_VERBS)) {
    case 'add': return ipLinkAdd(ctx, rest);
    case 'set': case 'change': return ipLinkSet(ctx, parseLinkChange(rest, false, knownDevice(ctx)));
    case 'delete': return ipLinkDel(ctx, rest);
    case 'show': case 'lst': case 'list': return ipLinkShow(ctx, rest, opts);
    case 'help': throw new IprouteError(LINK_USAGE);
    case undefined: throw unknownCommand(args[0], 'link');
    default: throw kernelRefusal('Operation not supported');
  }
}

function firstFreeName(ctx: IpNetworkContext, stem: string, taken: readonly string[] = []): string {
  for (let index = 0; ; index++) {
    const name = `${stem}${index}`;
    if (ctx.getInterfaceInfo(name) === null && !taken.includes(name)) return name;
  }
}

function createLink(ctx: IpNetworkContext, linkOps: IpLinkOpsContext, change: LinkChange): string {
  const { type, typeWords, parent } = change;
  switch (type) {
    case 'dummy': case 'wireguard': {
      expectNoTypeWords(typeWords);
      const name = change.device ?? firstFreeName(ctx, type === 'dummy' ? 'dummy' : 'wg');
      accepted(type === 'dummy' ? linkOps.addDummy(name) : linkOps.addWireguard(name));
      return name;
    }
    case 'bond': {
      const options = parseBondOptions(typeWords);
      const name = change.device ?? firstFreeName(ctx, 'bond');
      accepted(linkOps.addBond(name));
      applyBondOptions(linkOps, name, options);
      return name;
    }
    case 'veth': {
      const peer = parseVethPeer(typeWords, knownDevice(ctx));
      refuseUnmodelled(peer?.unsupported ?? []);
      const name = change.device ?? firstFreeName(ctx, 'veth');
      const peerName = peer?.device ?? firstFreeName(ctx, 'veth', [name]);
      accepted(linkOps.addVeth(name, peerName));
      if (peer !== null) applyLinkAttributes(ctx, peerName, peer);
      return name;
    }
    case 'vlan': {
      const { id, mvrp, unsupported } = parseVlanOptions(typeWords);
      if (typeWords.length === 0) throw kernelExplanation('8021q: VLAN properties not specified');
      if (id !== null && id >= 4095) throw kernelExplanation('8021q: Invalid VLAN id');
      if (id === null) throw kernelExplanation('8021q: VLAN id not specified');
      if (parent === null) throw kernelExplanation('8021q: link not specified');
      refuseUnmodelled(unsupported);
      const name = change.device ?? firstFreeName(ctx, 'vlan');
      accepted(linkOps.addVlan(name, parent, id, mvrp));
      return name;
    }
    default:
      throw kernelExplanation('Unknown device type');
  }
}

function ipLinkAdd(ctx: IpNetworkContext, args: readonly string[]): string {
  const linkOps = ctx.linkOps;
  if (!linkOps) throw kernelRefusal('Operation not supported');
  const change = parseLinkChange(args, true, knownDevice(ctx));
  if (change.type === null) throw failure('Not enough information: "type" argument is required');
  refuseUnmodelled(change.unsupported);
  return applyLinkAttributes(ctx, createLink(ctx, linkOps, change), change);
}

function ipLinkDel(ctx: IpNetworkContext, args: readonly string[]): string {
  const { device } = parseLinkChange(args, false, knownDevice(ctx));
  if (!ctx.linkOps) throw kernelRefusal('Operation not supported');
  return accepted(ctx.linkOps.deleteLink(device!));
}

const NAMED_BOND_OPTIONS: ReadonlySet<string> = new Set(['mode', 'lacp_rate', 'lacp_active', 'xmit_hash_policy', 'ad_select']);
const MODELLED_BOND_OPTIONS: ReadonlySet<string> = new Set([
  ...NAMED_BOND_OPTIONS, 'miimon', 'updelay', 'downdelay', 'peer_notify_delay', 'min_links', 'ad_actor_sys_prio', 'ad_user_port_key', 'ad_actor_system',
]);

function applyBondOptions(ops: IpLinkOpsContext, device: string, options: readonly { readonly name: string; readonly value: string }[]): void {
  for (const { name, value } of options) {
    if (ops.bondOption(device, name, value)) continue;
    if (!MODELLED_BOND_OPTIONS.has(name)) throw kernelRefusal('Operation not supported');
    if (name === 'ad_actor_system') expectHardwareAddress(value);
    else if (NAMED_BOND_OPTIONS.has(name) || !/^(0x[0-9a-f]+|\d+)$/i.test(value)) throw invalidArgument(`invalid ${name}`, value);
    throw kernelRefusal('Invalid argument');
  }
}

function applyLinkAttributes(ctx: IpNetworkContext, device: string, change: LinkChange): string {
  if (change.mtu !== null) accepted(ctx.setInterfaceMTU(device, change.mtu));
  if (change.hardwareAddress !== null) accepted(ctx.setInterfaceMac(device, change.hardwareAddress.toString()));
  if (change.queueLength !== null) {
    if (change.queueLength < 0) throw kernelRefusal('Numerical result out of range');
    accepted(ctx.setInterfaceTxQueueLen(device, change.queueLength));
  }
  if (change.promiscuous !== null) accepted(ctx.setInterfacePromiscuous(device, change.promiscuous));
  if (change.master !== null) {
    if (!ctx.linkOps) throw kernelRefusal('Operation not supported');
    accepted(change.master === false ? ctx.linkOps.release(device) : ctx.linkOps.enslave(change.master, device));
  }
  if (change.up !== null) accepted(change.up ? ctx.setInterfaceUp(device) : ctx.setInterfaceDown(device));
  return '';
}

function ipLinkSet(ctx: IpNetworkContext, change: LinkChange): string {
  refuseUnmodelled(change.unsupported);
  if (change.newName !== null) refuseUnmodelled(['name']);
  if (change.type === 'bond') {
    if (!ctx.linkOps) throw kernelRefusal('Operation not supported');
    applyBondOptions(ctx.linkOps, change.device!, parseBondOptions(change.typeWords));
  } else if (change.type !== null) refuseUnmodelled(['type']);
  return applyLinkAttributes(ctx, change.device!, change);
}

function ipLinkShow(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const filter = parseAddressFilter(args, opts.family, knownDevice(ctx), LINK_USAGE);
  const infos = selectedInterfaces(ctx, { ...filter, covering: null, scope: null, label: null, flags: new Map() }, 'any');
  if (opts.brief) return ipLinkBrief(infos, opts.color);
  if (opts.json) {
    return toJsonText(infos.map((info) => buildLinkJsonEntry(info, ctx.getIfIndex(info.name), computeIfaceFlags(info), opts.stats)), opts.pretty);
  }
  return infos.map((info) => formatLinkInterface(info, ctx.getIfIndex(info.name), opts.stats, opts.color))
    .map((block) => (opts.oneline ? collapseOneline(block) : block)).join('\n');
}

function formatLinkInterface(
  info: IpInterfaceInfo, idx: number, stats = false, c: IpColorizer = ipColorizer(false),
): string {
  const isLoopback = info.name === 'lo';
  const uniqueFlags = computeIfaceFlags(info);

  const { state, qdisc, qlen } = formeLien(info);
  const mode = 'DEFAULT';
  const group = 'default';

  const lines: string[] = [];
  const maitre = info.master ? ` master ${info.master}` : '';
  lines.push(`${idx}: ${c.ifname(`${info.name}: `)}<${uniqueFlags.join(',')}> mtu ${info.mtu} qdisc ${qdisc}${maitre} state ${c.operstate(state, `${state} `)}mode ${mode} group ${group}${qlen}`);
  lines.push(linkLayerLine(info, c));
  if (stats) lines.push(...statsLines(info));

  return lines.join('\n');
}

export type IpMonitorObject = 'link' | 'addr' | 'route' | 'neigh';

export interface IpMonitorLinkChange {
  iface: string;
}

export interface IpMonitorAddrChange {
  iface: string;
  ip: string;
  cidr: number;
  deleted: boolean;
}

export interface IpMonitorRouteChange {
  destination: string;
  mask: string;
  gateway: string | null;
  iface: string;
  metric: number;
  deleted: boolean;
}

export interface IpMonitorNeighChange {
  ip: string;
  mac: string;
  iface: string;
  state: string;
  deleted: boolean;
}

export interface IpMonitorSpec {
  objects: Set<IpMonitorObject>;
  labelled: boolean;
}

const IP_MONITOR_ALIASES: Record<string, IpMonitorObject> = {
  link: 'link', l: 'link',
  address: 'addr', addr: 'addr', a: 'addr',
  route: 'route', r: 'route',
  neigh: 'neigh', neighbour: 'neigh', neighbor: 'neigh', n: 'neigh',
};

const IP_MONITOR_ALL: IpMonitorObject[] = ['link', 'addr', 'route', 'neigh'];

export function parseIpMonitorSpec(args: string[]): IpMonitorSpec | { error: string } {
  if (args.length === 0) return { objects: new Set(IP_MONITOR_ALL), labelled: true };
  const objects = new Set<IpMonitorObject>();
  for (const arg of args) {
    if (arg === 'all') { for (const o of IP_MONITOR_ALL) objects.add(o); continue; }
    const mapped = IP_MONITOR_ALIASES[arg];
    if (!mapped) return { error: `Error: argument "${arg}" is wrong: unknown object, try "ip monitor help".` };
    objects.add(mapped);
  }
  return { objects, labelled: objects.size > 1 };
}

function monitorLabel(object: IpMonitorObject, labelled: boolean): string {
  if (!labelled) return '';
  switch (object) {
    case 'link': return '[LINK]';
    case 'addr': return '[ADDR]';
    case 'route': return '[ROUTE]';
    case 'neigh': return '[NEIGH]';
  }
}

export function formatIpMonitorLink(
  ctx: IpNetworkContext, change: IpMonitorLinkChange, labelled: boolean,
): string | null {
  const info = ctx.getInterfaceInfo(change.iface);
  if (!info) return null;
  const idx = ctx.getIfIndex(change.iface);
  return monitorLabel('link', labelled) + formatLinkInterface(info, idx);
}

export function formatIpMonitorAddr(
  ctx: IpNetworkContext, change: IpMonitorAddrChange, labelled: boolean,
): string {
  const idx = ctx.getIfIndex(change.iface);
  const brd = broadcastAddress(change.ip, change.cidr);
  const brdStr = brd ? ` brd ${brd}` : '';
  const head = `${idx}: ${change.iface}    inet ${change.ip}/${change.cidr}${brdStr} scope global ${change.iface}`;
  const body = '       valid_lft forever preferred_lft forever';
  const prefix = monitorLabel('addr', labelled) + (change.deleted ? 'Deleted ' : '');
  return `${prefix}${head}\n${body}`;
}

export function formatIpMonitorRoute(change: IpMonitorRouteChange, labelled: boolean): string {
  const cidr = new SubnetMask(change.mask).toCIDR();
  const dest = cidr === 0 ? 'default' : `${change.destination}/${cidr}`;
  const via = change.gateway ? ` via ${change.gateway}` : '';
  const metricStr = change.metric > 0 ? ` metric ${change.metric}` : '';
  const line = `${dest}${via} dev ${change.iface}${metricStr}`;
  const prefix = monitorLabel('route', labelled) + (change.deleted ? 'Deleted ' : '');
  return `${prefix}${line}`;
}

export function formatIpMonitorNeigh(change: IpMonitorNeighChange, labelled: boolean): string {
  const dev = change.iface ? ` dev ${change.iface}` : '';
  const lladdr = change.mac ? ` lladdr ${change.mac}` : '';
  const line = `${change.ip}${dev}${lladdr} ${change.state}`;
  const prefix = monitorLabel('neigh', labelled) + (change.deleted ? 'Deleted ' : '');
  return `${prefix}${line}`;
}

// ─── ip route ───────────────────────────────────────────────────────

const tableNamesOf = (ctx: IpNetworkContext): RoutingTableNames => ctx.routingTableNames?.() ?? RoutingTableNames.builtIn;
const tableLookup = (ctx: IpNetworkContext) => (word: string): number | null => tableNamesOf(ctx).idOf(word);

const ROUTE_VERBS = ['add', 'change', 'replace', 'prepend', 'append', 'test', 'delete', 'list', 'show', 'lst', 'get', 'flush', 'save', 'restore', 'showdump', 'help'] as const;
const MAIN_TABLE = 254;

function ipRoute(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  if (args.length === 0) return ipRouteShow(ctx, [], opts);
  const rest = args.slice(1);
  const verb = args[0] === 'chg' ? 'change' : args[0] === 'rpl' ? 'replace' : chosen(args[0], ROUTE_VERBS);
  switch (verb) {
    case 'list': case 'show': case 'lst': return ipRouteShow(ctx, rest, opts);
    case 'get': return ipRouteGet(ctx, rest, opts);
    case 'add': case 'change': case 'replace': case 'append': return installRoute(ctx, readRoute(ctx, rest, opts), verb);
    case 'delete': return removeRoute(ctx, readRoute(ctx, rest, opts));
    case 'flush': return ipRouteFlush(ctx, rest, opts);
    case 'help': throw new IprouteError(ROUTE_USAGE);
    case undefined: throw unknownCommand(args[0], 'route');
    default: throw kernelRefusal('Operation not supported');
  }
}

const readRoute = (ctx: IpNetworkContext, words: readonly string[], opts: IpOutputOptions): RouteWords =>
  parseRoute(words, opts.family, tableLookup(ctx), knownDevice(ctx));

function ipv4Number(text: string): number | null {
  return IPAddress.tryParse(text)?.toUint32() ?? null;
}

export function routeProto(route: IpRouteEntry): string {
  if (route.protocol !== undefined) return route.protocol;
  if (route.type === 'connected') return 'kernel';
  return route.type === 'default' && route.isDHCP ? 'dhcp' : 'static';
}

function routeScope(route: IpRouteEntry): string {
  if (route.type === 'connected') return 'link';
  return route.nextHop ? 'global' : 'link';
}

function routeMatches(route: IpRouteEntry, filter: RouteFilter): boolean {
  if (filter.unmatched) return false;
  if (filter.within !== null && !(route.cidr >= filter.within.bits && prefixCovers(filter.within, route.network))) return false;
  if (filter.covering !== null) {
    const wanted = filter.covering;
    const own: InetPrefix = { family: 'inet', address: new IPAddress(route.network), bits: route.cidr, lengthGiven: true };
    if (route.cidr > wanted.bits || !prefixCovers(own, wanted.address?.toString() ?? '0.0.0.0')) return false;
  }
  if (filter.device !== null && route.iface !== filter.device) return false;
  if (filter.via !== null && (route.nextHop === null || !prefixCovers(filter.via, route.nextHop))) return false;
  if (filter.source !== null && (route.srcIp === undefined || !prefixCovers(filter.source, route.srcIp))) return false;
  if (filter.protocol !== null && routeProto(route) !== filter.protocol) return false;
  if (filter.scope !== null && routeScope(route) !== filter.scope) return false;
  if (filter.metric !== null && route.metric !== filter.metric) return false;
  return filter.type === null || filter.type === 'unicast';
}

const routeTableOf = (filter: RouteFilter): number | undefined => (typeof filter.table === 'number' ? filter.table : undefined);

function ipRouteFlush(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  if (args.length === 0) throw failure('"ip route flush" requires arguments.');
  const filter = parseRouteFilter(args, opts.family, tableLookup(ctx));
  if (filter.table === 'cache') return accepted(ctx.flushRouteCache?.() ?? '');
  if (opts.family === 'inet6') {
    for (const route of ctx.getIPv6RoutingTable?.() ?? []) {
      if (route6Matches(route, filter) && route.type !== 'connected') accepted(ctx.deleteIPv6Route?.(route.prefix, route.prefixLength, route.nextHop) ?? '');
    }
    return '';
  }
  const table = routeTableOf(filter);
  const doomed = ctx.getRoutingTable(table).filter((route) => routeMatches(route, filter));
  if (doomed.some((route) => route.type === 'connected')) refuseUnmodelled(['kernel route']);
  for (const route of doomed) {
    const removal = { nextHop: route.nextHop === null ? null : new IPAddress(route.nextHop), metric: route.metric, iface: route.iface };
    accepted(route.type === 'default' && (table ?? MAIN_TABLE) === MAIN_TABLE
      ? ctx.deleteDefaultRoute({ metric: route.metric, iface: route.iface })
      : ctx.deleteRoute(new IPAddress(route.network), route.cidr, { ...removal, table: table ?? MAIN_TABLE }));
  }
  return '';
}

function ipRouteShow(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const filter = parseRouteFilter(args, opts.family, tableLookup(ctx));
  const ipv6 = [filter.within, filter.covering, filter.via, filter.source].some((prefix) => prefix?.family === 'inet6');
  if (filter.device !== null && ctx.getInterfaceInfo(filter.device) === null) throw unknownDevice(filter.device);
  if (filter.table === 'cache') return opts.json ? toJsonText([], opts.pretty) : '';
  if (opts.family === 'inet6' || ipv6) return ipRoute6Show(ctx, filter, opts);
  if (opts.family !== 'any' && opts.family !== 'inet') return '';
  const table = ctx.getRoutingTable(routeTableOf(filter)).filter((route) => routeMatches(route, filter));
  if (table.length === 0) return opts.json ? toJsonText([], opts.pretty) : '';

  const sorted = [...table].sort((a, b) => (ipv4Number(a.network) ?? 0) - (ipv4Number(b.network) ?? 0) || a.cidr - b.cidr || a.metric - b.metric);

  if (opts.json) return toJsonText(sorted.map(buildRouteJsonEntry), opts.pretty);

  // Sur une route, le préfixe est DANS la couleur (`10.0.0.0/24 `) alors
  // qu'il en sort sur une adresse d'interface (`10.0.0.1` puis `/24`) :
  // deux formats d'impression distincts dans iproute2, tous deux mesurés.
  const c = opts.color;
  const reseau = (r: IpRouteEntry) => c.inet(`${shownRoutePrefix(r)} `);
  const dev = (r: IpRouteEntry) => c.ifname(`${r.iface} `);

  const proto = (r: IpRouteEntry) => (routeProto(r) === 'boot' ? '' : `proto ${routeProto(r)} `);
  const lines: string[] = [];
  for (const route of sorted) {
    // A route whose interface has no carrier stays listed, with the flag
    // the kernel sets on it — that is what tells an operator the route
    // exists but nothing can leave through it.
    const dead = route.linkdown ? ' linkdown' : '';
    const metricStr = route.metric > 0 ? ` metric ${route.metric}` : '';
    const srcStr = route.srcIp ? ` src ${c.inet(String(route.srcIp))}` : '';
    if (route.type === 'default') {
      lines.push(`default via ${c.inet(`${route.nextHop} `)}dev ${dev(route)}${proto(route)}${srcStr}${metricStr}${dead}`);
    } else if (route.type === 'connected') {
      lines.push(`${reseau(route)}dev ${dev(route)}proto kernel scope link${srcStr}${metricStr}${dead}`);
    } else if (route.nextHop) {
      lines.push(`${reseau(route)}via ${c.inet(`${route.nextHop} `)}dev ${dev(route)}${proto(route)}${srcStr}${metricStr}${dead}`);
    } else {
      lines.push(`${reseau(route)}dev ${dev(route)}${proto(route)}scope link${srcStr}${metricStr}${dead}`);
    }
  }

  return lines.map((line) => line.replace(/ {2,}/g, ' ').trimEnd()).join('\n');
}

function route6Matches(route: IpV6RouteEntry, filter: RouteFilter): boolean {
  if (filter.unmatched) return false;
  if (filter.within !== null && !(route.prefixLength >= filter.within.bits && prefixCovers(filter.within, route.prefix))) return false;
  if (filter.covering !== null) {
    const own: InetPrefix = { family: 'inet6', address: new IPv6Address(route.prefix), bits: route.prefixLength, lengthGiven: true };
    if (route.prefixLength > filter.covering.bits || !prefixCovers(own, filter.covering.address?.toString() ?? '::')) return false;
  }
  if (filter.device !== null && route.iface !== filter.device) return false;
  if (filter.via !== null && (route.nextHop === null || !prefixCovers(filter.via, route.nextHop))) return false;
  if (filter.protocol !== null && routeProtocol6(route) !== filter.protocol) return false;
  return (filter.metric === null || route.metric === filter.metric) && (filter.type === null || filter.type === 'unicast');
}

function ipRoute6Show(ctx: IpNetworkContext, filter: RouteFilter, opts: IpOutputOptions): string {
  const table = (ctx.getIPv6RoutingTable?.() ?? []).filter((route) => route6Matches(route, filter));

  if (opts.json) {
    const entries = table.map(route => ({
      dst: route.type === 'default' ? 'default' : `${route.prefix}/${route.prefixLength}`,
      gateway: route.nextHop ?? undefined,
      dev: route.iface,
      protocol: route.type === 'connected' ? 'kernel' : (route.type === 'ra' ? 'ra' : 'static'),
      metric: route.metric,
      flags: [] as string[],
    }));
    return toJsonText(entries, opts.pretty);
  }

  const c = opts.color;
  const lines: string[] = [];
  for (const route of table) {
    const proto = routeProtocol6(route);
    const dest = route.type === 'default'
      ? 'default '
      : c.inet6(`${route.prefix}/${route.prefixLength} `);
    const via = route.nextHop ? `via ${c.inet6(`${route.nextHop} `)}` : '';
    lines.push(`${dest}${via}dev ${c.ifname(`${route.iface} `)}proto ${proto} metric ${route.metric} ${routeTail6(route)}`);
  }
  return lines.join('\n');
}

type RouteMode = 'add' | 'append' | 'replace' | 'change';

const ANY_IPV4 = new IPAddress('0.0.0.0');
const ipv4Of = (prefix: InetPrefix | null): IPAddress | null => (prefix?.address instanceof IPAddress ? prefix.address : null);
const ipv6Text = (prefix: InetPrefix | null): string | null => (prefix?.address instanceof IPv6Address ? prefix.address.toString().split('%')[0] : null);

function installRoute(ctx: IpNetworkContext, route: RouteWords, mode: RouteMode): string {
  refuseUnmodelled(route.unsupported);
  if (route.type !== 'unicast') refuseUnmodelled([route.type]);
  if (route.gateway !== null && route.gateway.family !== route.family) refuseUnmodelled(['via family']);
  if (hasHostBits(route.destination)) throw route.family === 'inet6' ? kernelRefusal('Invalid argument') : kernelExplanation('Invalid prefix for given prefix length');
  if (route.family === 'inet6') return installRoute6(ctx, route, mode);
  const network = ipv4Of(route.destination) ?? ANY_IPV4;
  const cidr = route.destination.bits;
  const gateway = ipv4Of(route.gateway);
  if (route.source !== null && !ownsAddress(ctx, ipv4Of(route.source))) throw kernelExplanation('Invalid prefsrc address');
  if (gateway === null && route.device === null) throw kernelRefusal('No such device');
  if (gateway !== null && ctx.gatewayReachable?.(gateway, route.device ?? undefined) === false) throw kernelExplanation('Nexthop has invalid gateway');
  accepted(placeRoute(ctx, route, network, cidr, gateway, mode));
  ctx.stampRoute?.(network, cidr, route.table ?? MAIN_TABLE, {
    protocol: route.protocol ?? 'boot',
    ...(route.source === null ? {} : { preferredSource: ipv4Of(route.source)! }),
  });
  return '';
}

function ownsAddress(ctx: IpNetworkContext, address: IPAddress | null): boolean {
  return address === null || ctx.getInterfaceNames().some((name) => {
    const info = ctx.getInterfaceInfo(name);
    return info !== null && addrExistsOnDevice(info, address.toString());
  });
}

function placeRoute(ctx: IpNetworkContext, route: RouteWords, network: IPAddress, cidr: number, gateway: IPAddress | null, mode: RouteMode): string {
  const table = route.table ?? MAIN_TABLE;
  const metric = route.metric ?? 0;
  const samePlace = (entry: IpRouteEntry): boolean => entry.type !== 'connected' && entry.network === network.toString() && entry.cidr === cidr;
  const existing = ctx.getRoutingTable(table).filter((entry) => samePlace(entry) && entry.metric === metric);
  if (mode === 'change' && existing.length === 0) return 'RTNETLINK answers: No such file or directory';
  if (gateway !== null && cidr === 0 && table === MAIN_TABLE) {
    return ctx.addDefaultRoute(gateway, metric, mode === 'change' ? 'replace' : mode);
  }
  if (mode === 'add' && existing.length > 0) return 'RTNETLINK answers: File exists';
  if ((mode === 'replace' || mode === 'change') && existing.length > 0) ctx.deleteRoute(network, cidr, { table, metric });
  if (gateway === null) {
    return ctx.addDeviceRoute?.(network, cidr, route.device!, table, metric) ?? 'RTNETLINK answers: Operation not supported';
  }
  return ctx.addStaticRoute(network, cidr, gateway, metric, { allowDuplicate: true, table });
}

function installRoute6(ctx: IpNetworkContext, route: RouteWords, mode: RouteMode): string {
  if (route.table !== null && route.table !== MAIN_TABLE) refuseUnmodelled(['table']);
  if (route.source !== null) refuseUnmodelled(['src']);
  const prefix = ipv6Text(route.destination) ?? '::';
  const cidr = route.destination.bits;
  const gateway = ipv6Text(route.gateway);
  if (gateway === null && route.device === null) throw kernelRefusal('No such device');
  if (mode === 'replace' || mode === 'change') {
    const gone = ctx.deleteIPv6Route?.(prefix, cidr, null) ?? '';
    if (mode === 'change' && gone !== '') throw kernelRefusal('No such file or directory');
  }
  return accepted(ctx.addIPv6Route?.(prefix, cidr, gateway, route.device, route.metric ?? undefined) ?? 'RTNETLINK answers: Operation not supported');
}

function removeRoute(ctx: IpNetworkContext, route: RouteWords): string {
  const absent = kernelRefusal('No such process');
  if (route.family === 'inet6') {
    return accepted(ctx.deleteIPv6Route?.(ipv6Text(route.destination) ?? '::', route.destination.bits, ipv6Text(route.gateway)) ?? 'RTNETLINK answers: Operation not supported');
  }
  if (route.type !== 'unicast') throw absent;
  const network = ipv4Of(route.destination) ?? ANY_IPV4;
  const cidr = route.destination.bits;
  if (hasHostBits(route.destination)) throw kernelExplanation('Invalid prefix for given prefix length');
  const table = route.table ?? MAIN_TABLE;
  const gateway = ipv4Of(route.gateway);
  const wanted = ctx.getRoutingTable(table).find((entry) => entry.network === network.toString() && entry.cidr === cidr
    && (gateway === null || entry.nextHop === gateway.toString())
    && (route.device === null || entry.iface === route.device)
    && (route.metric === null || entry.metric === route.metric)
    && (route.protocol === null || routeProto(entry) === route.protocol)
    && (route.scope === null || routeScope(entry) === route.scope)
    && (route.source === null || entry.srcIp === ipv4Of(route.source)?.toString()));
  if (wanted === undefined) throw absent;
  const removal = {
    iface: wanted.iface, metric: wanted.metric,
    ...(wanted.nextHop === null ? {} : { nextHop: new IPAddress(wanted.nextHop) }),
  };
  return accepted(wanted.type === 'default' && table === MAIN_TABLE
    ? ctx.deleteDefaultRoute(removal)
    : ctx.deleteRoute(network, cidr, { ...removal, table }));
}

function routeProtocol6(route: IpV6RouteEntry): string {
  if (route.proto !== undefined) return route.proto;
  return route.type === 'connected' ? 'kernel' : route.type === 'ra' ? 'ra' : 'static';
}

function ipv6PrefixCovers(route: IpV6RouteEntry, destination: IPv6Address): boolean {
  const shift = BigInt(128 - route.prefixLength);
  return (ipv6ToBigInt(destination) >> shift) === (ipv6ToBigInt(new IPv6Address(route.prefix)) >> shift);
}

function ipRoute6Get(ctx: IpNetworkContext, destination: IPv6Address, forced: string | null): string {
  const normalized = destination.toString().split('%')[0];
  if (ctx.ownsIPv6Address?.(normalized) === true) {
    return `local ${normalized} from :: dev lo table local proto kernel src ${normalized} metric 0 pref medium`;
  }
  let best: IpV6RouteEntry | null = null;
  for (const route of ctx.getIPv6RoutingTable?.() ?? []) {
    if (forced !== null && route.iface !== forced) continue;
    if (!ipv6PrefixCovers(route, destination)) continue;
    if (best === null || route.prefixLength > best.prefixLength
      || (route.prefixLength === best.prefixLength && route.metric < best.metric)) best = route;
  }
  if (best === null) throw kernelRefusal('Network is unreachable');
  const proto = routeProtocol6(best);
  const via = best.nextHop !== null ? `via ${best.nextHop} ` : '';
  const source = ctx.selectIPv6Source?.(best.iface, normalized);
  const src = source ? `src ${source} ` : '';
  return `${normalized} from :: ${via}dev ${best.iface} proto ${proto} ${src}metric ${best.metric} ${routeTail6(best)}`;
}

function outgoingThrough(ctx: IpNetworkContext, dest: IPAddress, device: string): { iface: string; nextHopIP: string; table: number; source?: string } {
  const route = ctx.getRoutingTable()
    .filter((entry) => entry.iface === device && prefixCovers({ family: 'inet', address: new IPAddress(entry.network), bits: entry.cidr, lengthGiven: true }, dest.toString()))
    .sort((a, b) => b.cidr - a.cidr || a.metric - b.metric)[0];
  return { iface: device, nextHopIP: route?.nextHop ?? dest.toString(), table: MAIN_TABLE, ...(route?.srcIp === undefined ? {} : { source: route.srcIp }) };
}

function ipRouteGet(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const lookup = parseRouteLookup(args, opts.family, knownDevice(ctx), opts.warn);
  refuseUnmodelled(lookup.unsupported);
  if (lookup.destination.address instanceof IPv6Address) return ipRoute6Get(ctx, lookup.destination.address, lookup.outgoing);
  const destAddr = ipv4Of(lookup.destination) ?? ANY_IPV4;
  const fromAddr = ipv4Of(lookup.from);
  if (lookup.incoming !== null) refuseUnmodelled(['iif']);
  if (fromAddr !== null && !ownsAddress(ctx, fromAddr)) throw kernelRefusal('Network is unreachable');
  const dest = destAddr.toString();

  const facts = ctx.routeLookupFacts?.(destAddr) ?? { local: false, uid: 0, exception: null };
  const uid = lookup.uid ?? facts.uid;
  const from = fromAddr ? `from ${fromAddr} ` : '';
  if (facts.local) {
    const src = fromAddr ? '' : `src ${dest} `;
    return `local ${dest} ${from}dev lo table local ${src}uid ${uid} \n    cache <local> `;
  }

  const free = ctx.resolveRouteWithRules(destAddr, fromAddr);
  const resolved = lookup.outgoing === null || free?.iface === lookup.outgoing ? free : outgoingThrough(ctx, destAddr, lookup.outgoing);
  if (!resolved) throw kernelRefusal('Network is unreachable');
  const via = resolved.nextHopIP === dest ? '' : `via ${resolved.nextHopIP} `;
  const table = resolved.table !== MAIN_TABLE ? `table ${tableNamesOf(ctx).nameOf(resolved.table)} ` : '';
  const prefSrc = resolved.source ?? ctx.getInterfaceInfo(resolved.iface)?.ip;
  const src = !fromAddr && prefSrc ? `src ${prefSrc} ` : '';
  return `${dest} ${from}${via}dev ${resolved.iface} ${table}${src}uid ${uid} \n    cache ${routeCacheLine(facts.exception)}`;
}

function routeCacheLine(exception: RouteException | null): string {
  if (!exception) return '';
  const flags = exception.gateway ? '<redirected> ' : '';
  const expires = `expires ${Math.floor(exception.expiresInMs / 1000)}sec `;
  const mtu = exception.mtu ? `mtu ${exception.locked ? 'lock ' : ''}${exception.mtu} ` : '';
  return `${flags}${expires}${mtu}`;
}

// ─── ip neigh ───────────────────────────────────────────────────────

const NEIGHBOUR_VERBS = ['add', 'change', 'replace', 'delete', 'get', 'show', 'lst', 'list', 'flush', 'help'] as const;

function ipNeigh(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  if (args.length === 0) return ipNeighShow(ctx, [], opts);
  const rest = args.slice(1);
  const verb = args[0] === 'chg' ? 'change' : chosen(args[0], NEIGHBOUR_VERBS);
  switch (verb) {
    case 'add': case 'change': case 'replace': return ipNeighInstall(ctx, rest, verb, opts);
    case 'delete': return ipNeighDel(ctx, rest, opts);
    case 'get': return ipNeighGet(ctx, rest, opts);
    case 'show': case 'lst': case 'list': return ipNeighShow(ctx, rest, opts);
    case 'flush': return ipNeighFlush(ctx, rest, opts);
    case 'help': throw new IprouteError(NEIGHBOUR_USAGE);
    default: throw unknownCommand(args[0], 'neigh');
  }
}

const knownNeighbours = (ctx: IpNetworkContext, family: IpFamily): IpNeighborEntry[] => [
  ...(family === 'inet6' ? [] : ctx.getNeighborTable()),
  ...(family === 'inet' ? [] : ctx.getNeighborTable6?.() ?? []),
];

function neighbourLine(neighbour: IpNeighborEntry, c: IpColorizer): string {
  const head = `${c.inet(`${neighbour.ip} `)}dev ${c.ifname(`${neighbour.iface} `)}`;
  if (neighbour.state === 'FAILED') return `${head} FAILED`;
  return `${head}lladdr ${c.mac(`${neighbour.mac} `)}${neighbour.router === true ? 'router ' : ''}${neighbour.state}`;
}

function ipNeighShow(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const filter = parseNeighbourFilter(args, opts.family, false, knownDevice(ctx));
  const { device, to, states } = filter;
  const neighbors = knownNeighbours(ctx, opts.family).filter((n) => (device === null || n.iface === device)
    && (to === null || prefixCovers(to, n.ip))
    && (states === 'all' || (states === null ? n.state !== 'NOARP' : states.has(n.state))));
  if (neighbors.length > 0) {
    if (opts.json) return toJsonText(neighbors.map(buildNeighJsonEntry), opts.pretty);
    return neighbors.map((neighbour) => neighbourLine(neighbour, opts.color)).join('\n');
  }

  // A specific on-link address with no cache entry: when the peer is
  // unreachable (powered off, NIC down, off-topology) the kernel keeps a
  // FAILED entry. A reachable-but-unprobed peer simply has no entry.
  if (to !== null && to.address instanceof IPAddress && to.bits === 32 && states === null) {
    const addr = to.address.toString();
    const route = ctx.getRoutingTable().find((r) => r.type === 'connected'
      && prefixCovers({ family: 'inet', address: new IPAddress(r.network), bits: r.cidr, lengthGiven: true }, addr));
    if (route && (device === null || route.iface === device)) {
      const found = findHostByAddress(addr, undefined, ctx.getLocalDevice?.() as never);
      if (!found || found.poweredOff || found.interfaceDown) {
        if (opts.json) return toJsonText([{ dst: addr, dev: route.iface, state: ['FAILED'] }], opts.pretty);
        return `${opts.color.inet(`${addr} `)}dev ${opts.color.ifname(`${route.iface} `)} FAILED`;
      }
    }
  }
  return opts.json ? toJsonText([], opts.pretty) : '';
}

function ipNeighInstall(ctx: IpNetworkContext, args: readonly string[], verb: 'add' | 'change' | 'replace', opts: IpOutputOptions): string {
  const { destination, device, hardwareWord, state, unsupported } = parseNeighbourChange(args, opts.family, knownDevice(ctx));
  const mac = hardwareWord === null ? null : expectHardwareAddress(hardwareWord);
  refuseUnmodelled(unsupported);
  if (!(destination.address instanceof IPAddress)) refuseUnmodelled(['inet6']);
  const ip = destination.address as IPAddress;
  const held = ctx.getNeighborTable().find((entry) => entry.ip === ip.toString() && entry.iface === device);
  if (verb === 'add' && held !== undefined) throw kernelRefusal('File exists');
  if (verb === 'change' && held === undefined) throw kernelRefusal('No such file or directory');
  if (state !== 'PERMANENT') refuseUnmodelled(['nud']);
  const address = mac ?? (held === undefined ? null : new MACAddress(held.mac));
  if (address === null) throw kernelExplanation('No link layer address given');
  return accepted(ctx.addNeighbor(ip, address, device));
}

function ipNeighDel(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const { destination, device } = parseNeighbourChange(args, opts.family, knownDevice(ctx));
  if (!(destination.address instanceof IPAddress)) refuseUnmodelled(['inet6']);
  return accepted(ctx.deleteNeighbor(destination.address as IPAddress, device));
}

function ipNeighGet(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const { destination, device } = parseNeighbourLookup(args, opts.family, knownDevice(ctx));
  const held = knownNeighbours(ctx, destination.family).find((entry) => entry.iface === device && prefixCovers(destination, entry.ip));
  if (held === undefined) throw kernelRefusal('No such file or directory');
  return neighbourLine(held, opts.color);
}

function ipNeighFlush(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const { device, to, states } = parseNeighbourFilter(args, opts.family, true, knownDevice(ctx));
  if (states === null && (to === null || to.address === null)) return accepted(ctx.flushNeighbors(device ?? undefined));
  for (const entry of ctx.getNeighborTable()) {
    if (device !== null && entry.iface !== device) continue;
    if (to !== null && !prefixCovers(to, entry.ip)) continue;
    if (states === null ? entry.state === 'PERMANENT' || entry.state === 'NOARP' : states !== 'all' && !states.has(entry.state)) continue;
    accepted(ctx.deleteNeighbor(new IPAddress(entry.ip), entry.iface));
  }
  return '';
}

// ─── ip tunnel ──────────────────────────────────────────────────────

const TUNNEL_VERBS = ['add', 'change', 'delete', 'show', 'lst', 'list', 'prl', '6rd', 'help'] as const;

function ipTunnel(ctx: IpNetworkContext, args: readonly string[]): string {
  if (args.length === 0) return ipTunnelShow(ctx, []);
  const rest = args.slice(1);
  switch (chosen(args[0], TUNNEL_VERBS)) {
    case 'add': case 'change': return ipTunnelAdd(ctx, rest);
    case 'delete': return ipTunnelDel(ctx, rest);
    case 'show': case 'lst': case 'list': return ipTunnelShow(ctx, rest);
    case 'help': throw new IprouteError(TUNNEL_USAGE);
    case undefined: throw new IprouteError(`Command "${args[0]}" is unknown, try "ip tunnel help"`);
    default: throw kernelRefusal('Operation not supported');
  }
}

const TUNNEL_BASE_DEVICES = { gre: 'gre0', ipip: 'tunl0', sit: 'sit0', isatap: 'sit0', vti: 'ip_vti0' } as const;
const DEFAULT_TUNNEL_NAME = 'gre1';

function ipTunnelAdd(ctx: IpNetworkContext, args: readonly string[]): string {
  const { name, mode, local, remote, key, ttl, unsupported } = parseTunnel(args, knownDevice(ctx));
  if (mode === null) throw failure('cannot determine tunnel mode (ipip, gre, vti or sit)');
  const refused = (reason: string): IprouteError => failure(`add tunnel "${TUNNEL_BASE_DEVICES[mode]}" failed: ${reason}`);
  if (mode !== 'gre' || unsupported.length > 0) throw refused(strerror('EOPNOTSUPP'));
  if (!ctx.tunnel) throw refused(strerror('EOPNOTSUPP'));
  if (local === null || remote === null) throw refused(strerror('EOPNOTSUPP'));
  const wanted = name === '' ? DEFAULT_TUNNEL_NAME : name;
  if (ctx.tunnel.listTunnels().some((tunnel) => tunnel.name === wanted)) throw refused(strerror('EEXIST'));
  return accepted(ctx.tunnel.addTunnel(wanted, local.toString(), remote.toString(), { key: key ?? undefined, ttl: ttl ?? undefined }));
}

function ipTunnelDel(ctx: IpNetworkContext, args: readonly string[]): string {
  const { name, mode } = parseTunnel(args, knownDevice(ctx));
  const wanted = name !== '' ? name : mode === null ? '' : TUNNEL_BASE_DEVICES[mode];
  if (!ctx.tunnel || !ctx.tunnel.listTunnels().some((tunnel) => tunnel.name === wanted)) {
    throw failure(`delete tunnel "${wanted}" failed: ${strerror('ENODEV')}`);
  }
  return accepted(ctx.tunnel.removeTunnel(wanted));
}

function ipTunnelShow(ctx: IpNetworkContext, args: readonly string[]): string {
  const { name, mode, local, remote, key } = parseTunnel(args, knownDevice(ctx));
  const tunnels = (ctx.tunnel?.listTunnels() ?? []).filter((tunnel) => (name === '' || tunnel.name === name)
    && (local === null || tunnel.local === local.toString()) && (remote === null || tunnel.remote === remote.toString())
    && (key === null || tunnel.key === key));
  if (tunnels.length === 0 && mode !== null && name !== '') throw failure(`get tunnel "${name}" failed: ${strerror('ENODEV')}`);
  return tunnels.map((tunnel) => {
    const keyText = tunnel.key !== undefined ? ` key ${tunnel.key}` : '';
    const ttlText = tunnel.ttl !== undefined && tunnel.ttl !== 255 ? ` ttl ${tunnel.ttl}` : ' ttl inherit';
    return `${tunnel.name}: gre/ip remote ${tunnel.remote} local ${tunnel.local}${ttlText}${keyText}`;
  }).join('\n');
}

// ─── ip rule ────────────────────────────────────────────────────────

const RULE_VERBS = ['list', 'lst', 'show', 'save', 'restore', 'add', 'delete', 'flush', 'help'] as const;

function ipRule(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  if (args.length === 0) return ipRuleShow(ctx, [], opts);
  const rest = args.slice(1);
  switch (chosen(args[0], RULE_VERBS)) {
    case 'list': case 'lst': case 'show': return ipRuleShow(ctx, rest, opts);
    case 'add': return ipRuleAdd(ctx, rest, opts);
    case 'delete': return ipRuleDel(ctx, rest, opts);
    case 'flush': return ipRuleFlush(ctx, rest, opts);
    case 'help': throw new IprouteError(RULE_USAGE);
    case undefined: throw unknownCommand(args[0], 'rule');
    default: throw kernelRefusal('Operation not supported');
  }
}

function ruleAgrees(entry: IpRuleInfo, wanted: RuleWords): boolean {
  return (Object.entries(wanted) as [keyof IpRuleInfo, unknown][]).every(([key, value]) => entry[key] === value);
}

function ipRuleAdd(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const { rule: words, unsupported } = parseRuleChange('add', args, opts.family, tableLookup(ctx));
  refuseUnmodelled(opts.family === 'inet6' ? ['inet6'] : unsupported);
  if (!ctx.rule) throw kernelRefusal('Operation not supported');
  const wanted = { ...words, table: words.table ?? MAIN_TABLE };
  const twin = ctx.rule.listRules().some((entry) => ruleAgrees(entry, wanted)
    && (['from', 'to', 'fwmark', 'inverted', 'suppressPrefixLength'] as const).every((key) => entry[key] === wanted[key]));
  if (twin) throw kernelRefusal('File exists');
  return accepted(ctx.rule.addRule(wanted));
}

function ipRuleDel(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  const { rule: wanted, unsupported } = parseRuleChange('del', args, opts.family, tableLookup(ctx));
  if (!ctx.rule) throw kernelRefusal('Operation not supported');
  const found = unsupported.length > 0 ? undefined : ctx.rule.listRules().find((entry) => entry.priority !== 0 && ruleAgrees(entry, wanted));
  if (found === undefined) throw kernelRefusal('No such file or directory');
  return accepted(ctx.rule.removeRule(found.priority));
}

function selectedRules(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): IpRuleInfo[] {
  const { rule: wanted, unsupported } = parseRuleFilter(args, opts.family, tableLookup(ctx));
  if (unsupported.length > 0 || opts.family === 'inet6') return [];
  return (ctx.rule?.listRules() ?? []).filter((entry) => ruleAgrees(entry, wanted));
}

function ipRuleFlush(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  parseRuleFilter(args, opts.family, tableLookup(ctx));
  for (const entry of selectedRules(ctx, [], opts)) if (entry.priority !== 0) accepted(ctx.rule?.removeRule(entry.priority) ?? '');
  return '';
}

const withoutHostLength = (prefix: string): string => prefix.replace(/\/32$/, '');

function ipRuleShow(ctx: IpNetworkContext, args: readonly string[], opts: IpOutputOptions): string {
  return selectedRules(ctx, args, opts).map(r => {
    const from = r.from ? `from ${withoutHostLength(r.from)}` : 'from all';
    const to = r.to ? ` to ${withoutHostLength(r.to)}` : '';
    const mark = r.fwmark === undefined ? '' : ` fwmark 0x${r.fwmark.toString(16)}`;
    const suppressed = r.suppressPrefixLength === undefined ? '' : ` suppress_prefixlength ${r.suppressPrefixLength}`;
    const tableName = tableNamesOf(ctx).nameOf(r.table);
    return `${r.priority}:\t${r.inverted ? 'not ' : ''}${from}${to}${mark} lookup ${tableName}${suppressed}`;
  }).join('\n');
}

// ─── ip netns ───────────────────────────────────────────────────────

const IP_NETNS_HELP = `Usage:\tip netns list
\tip netns add NAME
\tip netns attach NAME PID
\tip netns set NAME NETNSID
\tip [-all] netns delete [NAME]
\tip netns identify [PID]
\tip netns pids NAME
\tip [-all] netns exec [NAME] cmd ...
\tip netns monitor
\tip netns list-id [target-nsid POSITIVE-INT] [nsid POSITIVE-INT]
NETNSID := auto | POSITIVE-INT`;

const NETNS_VERBS = ['list', 'show', 'lst', 'list-id', 'help', 'add', 'set', 'delete', 'identify', 'pids', 'exec', 'monitor', 'attach'] as const;
type NetnsVerb = (typeof NETNS_VERBS)[number];
const NAME_MAX = 255;
const IP_EXIT_FAILURE = 255;
const EXEC_FAILURE_STATUS = 1;
const NO_NETNS_NAME = 'No netns name specified';

function netnsVerb(word: string): NetnsVerb | null {
  return chosen(word, NETNS_VERBS) ?? null;
}

function invalidNetnsName(name: string): boolean {
  return name === '' || new TextEncoder().encode(name).length > NAME_MAX || name.includes('/') || name === '.' || name === '..';
}

export interface NetnsExecRequest {
  readonly name: string;
  readonly command: readonly string[];
}

export interface NetnsExecResult {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
}

export function netnsExecRequest(args: readonly string[]): NetnsExecRequest | null {
  const line = commandLineOf(args);
  if (line === null) return null;
  if (line.options.namespace !== null) return { name: line.options.namespace, command: ['ip', ...withoutNamespace(args)] };
  if (line.words[0] === undefined || ipObject(line.words[0]) !== 'netns') return null;
  const [verb, name, ...command] = line.words.slice(1);
  if (verb === undefined || netnsVerb(verb) !== 'exec') return null;
  if (name === undefined || invalidNetnsName(name) || command.length === 0) return null;
  return { name, command };
}

export function commandLineOf(args: readonly string[]): IpCommandLine | null {
  try {
    return parseCommandLine(args);
  } catch (error) {
    if (error instanceof IprouteError) return null;
    throw error;
  }
}

export function netnsOpenFailure(name: string): NetnsExecResult {
  return { output: '', stderr: `Cannot open network namespace "${name}": ${strerror('ENOENT')}`, exitCode: IP_EXIT_FAILURE };
}

export function netnsExecFailure(program: string, errno: 'ENOENT' | 'EACCES'): NetnsExecResult {
  return { output: '', stderr: `exec of "${program}" failed: ${strerror(errno)}`, exitCode: EXEC_FAILURE_STATUS };
}

function ipNetns(ctx: IpNetworkContext, args: readonly string[], everything: boolean): string {
  const netns = ctx.netns;
  if (!netns) throw kernelRefusal('Operation not supported');
  if (args.length === 0) return netns.list().join('\n');
  const [verb, name] = args;
  if (!everything && name !== undefined && invalidNetnsName(name)) throw new IprouteError(`Invalid netns name "${name}"`);
  switch (netnsVerb(verb)) {
    case 'list':
    case 'show':
    case 'lst':
      return netns.list().join('\n');
    case 'help':
      throw new IprouteError(IP_NETNS_HELP);
    case 'add':
      if (name === undefined) throw failure(NO_NETNS_NAME);
      return accepted(netns.add(name));
    case 'delete':
      if (everything) {
        for (const known of netns.list()) accepted(netns.remove(known));
        return '';
      }
      if (name === undefined) throw failure(NO_NETNS_NAME);
      return accepted(netns.remove(name));
    case 'exec':
      throw failure(name === undefined && !everything ? NO_NETNS_NAME : 'No command specified');
    case null:
      throw unknownCommand(verb, 'netns');
    default:
      throw kernelRefusal('Operation not supported');
  }
}
