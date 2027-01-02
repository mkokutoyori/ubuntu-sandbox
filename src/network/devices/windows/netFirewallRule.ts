import { IPAddress, IPv6Address } from '@/network/core/types';
import { ENDPOINT_MAPPER_PORT } from '@/network/dcerpc/EndpointMapper';
import { RPC_OVER_HTTP_ENDPOINT_MAPPER_PORT } from './server/ad/domainControllerPorts';
import { matchEnumValue } from './netIpAddress';
import { applyCimCriteria, cimNotFound } from './cimQuery';

export type NetFirewallAction = 'NotConfigured' | 'Allow' | 'Block';
export type NetFirewallDirection = 'Inbound' | 'Outbound';
export type NetFirewallProfile = 'Any' | 'Domain' | 'Private' | 'Public' | 'NotApplicable';
export type FirewallAddress = IPAddress | IPv6Address;

export const NET_FIREWALL_ACTIONS: readonly NetFirewallAction[] = ['NotConfigured', 'Allow', 'Block'];
export const NET_FIREWALL_DIRECTIONS: readonly NetFirewallDirection[] = ['Inbound', 'Outbound'];
export const NET_FIREWALL_PROFILES: readonly NetFirewallProfile[] =
  ['Any', 'Domain', 'Private', 'Public', 'NotApplicable'];
export const NET_FIREWALL_ENABLED: readonly string[] = ['True', 'False'];

export const FIREWALL_PROTOCOL_NUMBERS: Readonly<Record<string, number>> = {
  ICMPv4: 1, IGMP: 2, TCP: 6, UDP: 17, IPv6: 41, IPv6Route: 43, IPv6Frag: 44,
  GRE: 47, ICMPv6: 58, IPv6NoNxt: 59, IPv6Opts: 60, VRRP: 112, PGM: 113, L2TP: 115,
};

export const ANY = 'Any';
export const MAX_PORT = 65535;

export function parseFirewallProtocol(raw: string): string | null {
  const token = raw.trim();
  if (token === '') return null;
  if (token.toLowerCase() === ANY.toLowerCase()) return ANY;
  const named = Object.keys(FIREWALL_PROTOCOL_NUMBERS)
    .find(k => k.toLowerCase() === token.toLowerCase());
  if (named) return named;
  if (!/^\d+$/.test(token)) return null;
  const value = parseInt(token, 10);
  if (value > 255) return null;
  const canonical = Object.entries(FIREWALL_PROTOCOL_NUMBERS).find(([, n]) => n === value);
  return canonical ? canonical[0] : String(value);
}

export function protocolNumberOf(protocol: string): number | null {
  if (protocol === ANY) return null;
  const named = FIREWALL_PROTOCOL_NUMBERS[protocol];
  if (named !== undefined) return named;
  return /^\d+$/.test(protocol) ? parseInt(protocol, 10) : null;
}

export function parseProfileSpec(raw: string | readonly string[]): string | null {
  const tokens = listTokens(raw);
  const named = tokens.map(token => matchEnumValue(NET_FIREWALL_PROFILES, token));
  if (named.length === 0 || named.some(profile => profile === null)) return null;
  if (named.includes(ANY)) return ANY;
  return NET_FIREWALL_PROFILES.filter(profile => named.includes(profile)).join(', ');
}

export function profileSpecMatches(spec: string, profile: string): boolean {
  return spec === ANY || spec.split(', ').includes(profile);
}

const ICMP_PROTOCOLS: readonly string[] = ['ICMPv4', 'ICMPv6'];
const MAX_ICMP_NUMBER = 255;

export function parseIcmpTypeSpec(raw: string | readonly string[]): string | null {
  const tokens = listTokens(raw);
  if (tokens.length === 0) return null;
  if (tokens.length === 1 && tokens[0].toLowerCase() === ANY.toLowerCase()) return ANY;
  const kept: string[] = [];
  for (const token of tokens) {
    const parts = /^(\d+)(?::(\d+|\*|any))?$/i.exec(token);
    if (parts === null || Number(parts[1]) > MAX_ICMP_NUMBER) return null;
    const code = parts[2] !== undefined && /^\d+$/.test(parts[2]) ? Number(parts[2]) : null;
    if (code !== null && code > MAX_ICMP_NUMBER) return null;
    kept.push(code === null ? String(Number(parts[1])) : `${Number(parts[1])}:${code}`);
  }
  return kept.join(',');
}

export function icmpTypeSpecMatches(spec: string | undefined, type: number | undefined, code: number | undefined): boolean {
  if (spec === undefined || spec === ANY) return true;
  return spec.split(',').some(part => {
    const [wantedType, wantedCode] = part.split(':');
    return Number(wantedType) === type && (wantedCode === undefined || Number(wantedCode) === code);
  });
}

function listTokens(raw: string | readonly string[]): string[] {
  return (Array.isArray(raw) ? raw : [String(raw)])
    .flatMap(part => String(part).split(','))
    .map(part => part.trim())
    .filter(part => part !== '');
}

const RPC_ENDPOINT_MAPPER_PORTS: readonly number[] = [ENDPOINT_MAPPER_PORT.value, RPC_OVER_HTTP_ENDPOINT_MAPPER_PORT];

const RPC_DYNAMIC_PORTS = 'RPC';
const RPC_ENDPOINT_MAPPER = 'RPCEPMap';

function rpcPortKeyword(token: string): string | undefined {
  return [RPC_DYNAMIC_PORTS, RPC_ENDPOINT_MAPPER].find((keyword) => keyword.toLowerCase() === token.toLowerCase());
}

export function parsePortSpec(raw: string | readonly string[]): string | null {
  const tokens = listTokens(raw);
  if (tokens.length === 0) return null;
  if (tokens.length === 1 && tokens[0].toLowerCase() === ANY.toLowerCase()) return ANY;
  const kept: string[] = [];
  for (const token of tokens) {
    const keyword = rpcPortKeyword(token);
    if (keyword !== undefined) { kept.push(keyword); continue; }
    const range = /^(\d+)-(\d+)$/.exec(token);
    if (range) {
      const low = parseInt(range[1], 10);
      const high = parseInt(range[2], 10);
      if (low > MAX_PORT || high > MAX_PORT || low > high) return null;
      kept.push(`${low}-${high}`);
      continue;
    }
    if (!/^\d+$/.test(token)) return null;
    const value = parseInt(token, 10);
    if (value > MAX_PORT) return null;
    kept.push(String(value));
  }
  return kept.join(',');
}

export function portSpecMatches(spec: string, port: number, rpcPorts: () => readonly number[] = () => []): boolean {
  if (spec === '' || spec === ANY) return true;
  return spec.split(',').some(part => {
    const range = /^(\d+)-(\d+)$/.exec(part);
    if (part === RPC_DYNAMIC_PORTS) return rpcPorts().includes(port);
    if (part === RPC_ENDPOINT_MAPPER) return RPC_ENDPOINT_MAPPER_PORTS.includes(port);
    if (range) return port >= parseInt(range[1], 10) && port <= parseInt(range[2], 10);
    return parseInt(part, 10) === port;
  });
}

export interface FirewallAddressSets {
  dns(): readonly string[];
  dhcp(): readonly string[];
  wins(): readonly string[];
  defaultGateway(): readonly string[];
  localSubnets(): readonly string[];
  intranet(): readonly string[];
}

export interface FirewallKeywordSets extends FirewallAddressSets {
  rpcPorts(): readonly number[];
  programListeningOn(localPort: number): string | null;
}

const ADDRESS_KEYWORDS: Readonly<Record<string, keyof FirewallAddressSets>> = {
  localsubnet: 'localSubnets', dns: 'dns', dhcp: 'dhcp', wins: 'wins', defaultgateway: 'defaultGateway', intranet: 'intranet',
};

const KEYWORD_NAMES: Readonly<Record<string, string>> = {
  localsubnet: 'LocalSubnet', dns: 'DNS', dhcp: 'DHCP', wins: 'WINS', defaultgateway: 'DefaultGateway',
  internet: 'Internet', intranet: 'Intranet', intranetremoteaccess: 'IntranetRemoteAccess',
  playtodevice: 'PlayToDevice', captiveportal: 'CaptivePortal',
};

const ALWAYS_EMPTY_KEYWORDS = new Set(['intranetremoteaccess', 'playtodevice', 'captiveportal']);
const PREDICATE_KEYWORDS = new Set(['internet']);

function keywordOf(part: string): { name: string; family: string } | null {
  const match = /^([A-Za-z]+?)([46])?$/.exec(part);
  if (match === null) return null;
  const name = match[1].toLowerCase();
  return ADDRESS_KEYWORDS[name] !== undefined || ALWAYS_EMPTY_KEYWORDS.has(name) || PREDICATE_KEYWORDS.has(name)
    ? { name, family: match[2] ?? '' }
    : null;
}

const MAX_IPV6_PREFIX = 128;

function compareIpv6(left: IPv6Address, right: IPv6Address): number {
  const others = right.getHextets();
  for (const [index, hextet] of left.getHextets().entries()) {
    if (hextet !== others[index]) return hextet - others[index];
  }
  return 0;
}

function parseIpv6Token(token: string): string | null {
  const range = /^([^-]+)-([^-]+)$/.exec(token);
  if (range !== null) {
    const low = IPv6Address.tryParse(range[1]);
    const high = IPv6Address.tryParse(range[2]);
    if (low === null || high === null || compareIpv6(low, high) > 0) return null;
    return `${low.toString()}-${high.toString()}`;
  }
  const [network, prefix] = token.split('/');
  const address = IPv6Address.tryParse(network);
  if (address === null) return null;
  if (prefix === undefined) return address.toString();
  if (!/^\d+$/.test(prefix) || Number(prefix) > MAX_IPV6_PREFIX) return null;
  return `${address.toString()}/${Number(prefix)}`;
}

function ipv6PartMatches(part: string, target: IPv6Address): boolean {
  if (!part.includes(':')) return false;
  const range = /^([^-]+)-([^-]+)$/.exec(part);
  if (range !== null) {
    const low = IPv6Address.tryParse(range[1]);
    const high = IPv6Address.tryParse(range[2]);
    return low !== null && high !== null && compareIpv6(low, target) <= 0 && compareIpv6(target, high) <= 0;
  }
  const [network, prefix] = part.split('/');
  const address = IPv6Address.tryParse(network);
  if (address === null) return false;
  return prefix === undefined ? address.equals(target) : address.isInSameSubnet(target, Number(prefix));
}

export function parseAddressSpec(raw: string | readonly string[]): string | null {
  const tokens = listTokens(raw);
  if (tokens.length === 0) return null;
  if (tokens.length === 1 && tokens[0].toLowerCase() === ANY.toLowerCase()) return ANY;
  const kept: string[] = [];
  for (const token of tokens) {
    const keywordMatch = /^([A-Za-z]+?)([46])?$/.exec(token);
    const keyword = keywordMatch === null ? undefined : KEYWORD_NAMES[keywordMatch[1].toLowerCase()];
    if (keyword !== undefined) { kept.push(`${keyword}${keywordMatch?.[2] ?? ''}`); continue; }
    if (token.includes(':')) {
      const parsed = parseIpv6Token(token);
      if (parsed === null) return null;
      kept.push(parsed);
      continue;
    }
    const range = /^([^-]+)-([^-]+)$/.exec(token);
    if (range !== null) {
      const low = IPAddress.tryParse(range[1]);
      const high = IPAddress.tryParse(range[2]);
      if (low === null || high === null || (low.toUint32() >>> 0) > (high.toUint32() >>> 0)) return null;
      kept.push(`${low.toString()}-${high.toString()}`);
      continue;
    }
    const maskedSubnet = /^([^/]+)\/(\d+\.\d+\.\d+\.\d+)$/.exec(token);
    if (maskedSubnet !== null) {
      const base = IPAddress.tryParse(maskedSubnet[1]);
      const mask = IPAddress.tryParse(maskedSubnet[2]);
      if (base === null || mask === null) return null;
      const bits = (mask.toUint32() >>> 0).toString(2).padStart(32, '0');
      if (!/^1*0*$/.test(bits)) return null;
      kept.push(`${base.toString()}/${bits.indexOf('0') === -1 ? 32 : bits.indexOf('0')}`);
      continue;
    }
    const slash = token.indexOf('/');
    const network = slash === -1 ? token : token.slice(0, slash);
    const value = IPAddress.tryParse(network);
    if (value === null) return null;
    if (slash === -1) { kept.push(value.toString()); continue; }
    const lengthText = token.slice(slash + 1);
    if (!/^\d+$/.test(lengthText)) return null;
    const prefixLength = parseInt(lengthText, 10);
    if (prefixLength > 32) return null;
    kept.push(`${value.toString()}/${prefixLength}`);
  }
  return kept.join(',');
}

function familyHolds(family: string, isIpv6: boolean): boolean {
  return family === '' || (family === '6') === isIpv6;
}

function expandAddressSpec(spec: string, sets: FirewallAddressSets | undefined): string[] {
  return spec.split(',').flatMap((part) => {
    const keyword = keywordOf(part);
    if (keyword === null) return [part];
    if (PREDICATE_KEYWORDS.has(keyword.name)) return [part];
    const set = ADDRESS_KEYWORDS[keyword.name];
    if (set === undefined || sets === undefined) return [];
    return sets[set]().filter((member) => familyHolds(keyword.family, member.includes(':')));
  });
}

export function addressSetIsEmpty(spec: string, sets: FirewallAddressSets): boolean {
  if (spec === '' || spec === ANY) return false;
  const parts = spec.split(',');
  return parts.some((part) => keywordOf(part) !== null) && expandAddressSpec(spec, sets).length === 0;
}

export function addressSpecMatches(spec: string, address: FirewallAddress, sets?: FirewallAddressSets): boolean {
  if (spec === '' || spec === ANY) return true;
  const isIpv6 = address instanceof IPv6Address;
  return expandAddressSpec(spec, sets).some(part => {
    const predicate = keywordOf(part);
    if (predicate !== null) {
      return predicate.name === 'internet' && familyHolds(predicate.family, isIpv6)
        && sets !== undefined && !addressSpecMatches('Intranet', address, sets);
    }
    if (address instanceof IPv6Address) return ipv6PartMatches(part, address);
    const target = address.toUint32() >>> 0;
    const range = /^([^-]+)-([^-]+)$/.exec(part);
    if (range !== null) {
      const low = IPAddress.tryParse(range[1]);
      const high = IPAddress.tryParse(range[2]);
      return low !== null && high !== null && target >= (low.toUint32() >>> 0) && target <= (high.toUint32() >>> 0);
    }
    const slash = part.indexOf('/');
    if (slash === -1) return part === address.toString();
    const network = IPAddress.tryParse(part.slice(0, slash));
    if (network === null) return false;
    const prefixLength = parseInt(part.slice(slash + 1), 10);
    if (prefixLength === 0) return true;
    const mask = (0xffffffff << (32 - prefixLength)) >>> 0;
    return ((network.toUint32() >>> 0) & mask) === (target & mask);
  });
}

export interface NetFirewallRuleEntry {
  name: string;
  displayName: string;
  description: string;
  group: string;
  enabled: boolean;
  action: NetFirewallAction;
  direction: NetFirewallDirection;
  profile: string;
  protocol: string;
  icmpType?: string;
  localPort: string;
  remotePort: string;
  localAddress: string;
  remoteAddress: string;
  program?: string;
  builtIn: boolean;
}

export interface NetFirewallRuleRequest {
  name?: string;
  displayName?: string;
  description?: string;
  group?: string;
  enabled?: string;
  action?: string;
  direction?: string;
  profile?: string | readonly string[];
  protocol?: string;
  icmpType?: string | readonly string[];
  localPort?: string | readonly string[];
  remotePort?: string | readonly string[];
  localAddress?: string | readonly string[];
  remoteAddress?: string | readonly string[];
}

export type NetFirewallDecision =
  | { ok: true; rule: NetFirewallRuleEntry; message?: undefined }
  | { ok: false; rule?: undefined; message: string };

function refuseEnum(parameter: string, values: readonly string[]): string {
  return `Cannot validate argument on parameter '${parameter}'. The argument does not belong to the set "${values.join(',')}".`;
}

export function planNetFirewallRule(
  request: NetFirewallRuleRequest, nameFor: () => string,
): NetFirewallDecision {
  const refuse = (message: string): NetFirewallDecision => ({ ok: false, message });
  const displayName = (request.displayName ?? '').trim();
  if (displayName === '') {
    return refuse('Cannot process command because of one or more missing mandatory parameters: DisplayName.');
  }

  const action = request.action === undefined ? 'Allow' : matchEnumValue(NET_FIREWALL_ACTIONS, request.action);
  if (action === null) return refuse(refuseEnum('Action', NET_FIREWALL_ACTIONS));
  const direction = request.direction === undefined ? 'Inbound'
    : matchEnumValue(NET_FIREWALL_DIRECTIONS, request.direction);
  if (direction === null) return refuse(refuseEnum('Direction', NET_FIREWALL_DIRECTIONS));
  const profile = request.profile === undefined ? ANY : parseProfileSpec(request.profile);
  if (profile === null) return refuse(refuseEnum('Profile', NET_FIREWALL_PROFILES));
  const enabledWord = request.enabled === undefined ? 'True' : matchEnumValue(NET_FIREWALL_ENABLED, request.enabled);
  if (enabledWord === null) return refuse(refuseEnum('Enabled', NET_FIREWALL_ENABLED));

  const protocol = request.protocol === undefined ? ANY : parseFirewallProtocol(request.protocol);
  if (protocol === null) {
    return refuse(`Cannot validate argument on parameter 'Protocol'. The argument "${request.protocol}" is not a valid protocol.`);
  }
  const icmpType = request.icmpType === undefined ? ANY : parseIcmpTypeSpec(request.icmpType);
  if (icmpType === null || (icmpType !== ANY && !ICMP_PROTOCOLS.includes(protocol))) {
    return refuse(`Cannot validate argument on parameter 'IcmpType'. The argument "${String(request.icmpType)}" is not a valid ICMP type.`);
  }
  const ports: Record<'localPort' | 'remotePort', string> = { localPort: ANY, remotePort: ANY };
  for (const key of ['localPort', 'remotePort'] as const) {
    const given = request[key];
    if (given === undefined) continue;
    const parsed = parsePortSpec(given);
    if (parsed === null) {
      const label = key === 'localPort' ? 'LocalPort' : 'RemotePort';
      return refuse(`Cannot validate argument on parameter '${label}'. The argument "${String(given)}" is not a valid port.`);
    }
    ports[key] = parsed;
  }
  const addresses: Record<'localAddress' | 'remoteAddress', string> = { localAddress: ANY, remoteAddress: ANY };
  for (const key of ['localAddress', 'remoteAddress'] as const) {
    const given = request[key];
    if (given === undefined) continue;
    const parsed = parseAddressSpec(given);
    if (parsed === null) {
      const label = key === 'localAddress' ? 'LocalAddress' : 'RemoteAddress';
      return refuse(`Cannot validate argument on parameter '${label}'. The argument "${String(given)}" is not a valid address.`);
    }
    addresses[key] = parsed;
  }

  const name = (request.name ?? '').trim();
  return {
    ok: true,
    rule: {
      name: name === '' ? nameFor() : name,
      displayName,
      description: request.description ?? '',
      group: request.group ?? '',
      enabled: enabledWord === 'True',
      action,
      direction,
      profile,
      protocol,
      ...(icmpType === ANY ? {} : { icmpType }),
      localPort: ports.localPort,
      remotePort: ports.remotePort,
      localAddress: addresses.localAddress,
      remoteAddress: addresses.remoteAddress,
      builtIn: false,
    },
  };
}

export interface NetFirewallSelection {
  name?: string[];
  displayName?: string[];
  description?: string[];
  group?: string[];
  displayGroup?: string[];
  enabled?: string[];
  action?: string[];
  direction?: string[];
}

export function selectFirewallRules<T extends NetFirewallRuleEntry>(
  rules: readonly T[], selection: NetFirewallSelection,
): T[] {
  return applyCimCriteria(rules, [
    [selection.name, r => r.name],
    [selection.displayName, r => r.displayName],
    [selection.description, r => r.description],
    [selection.group, r => r.group],
    [selection.displayGroup, r => r.group],
    [selection.enabled, r => (r.enabled ? 'True' : 'False')],
    [selection.action, r => r.action],
    [selection.direction, r => r.direction],
  ]);
}

export function noMatchingFirewallRule(selection: NetFirewallSelection): string | null {
  return cimNotFound('MSFT_NetFirewallRule', [
    ['Name', selection.name],
    ['DisplayName', selection.displayName],
    ['Group', selection.group],
    ['DisplayGroup', selection.displayGroup],
  ]);
}

export interface FirewallPacketFacts {
  direction: NetFirewallDirection;
  protocolNumber: number;
  localAddress: FirewallAddress;
  remoteAddress: FirewallAddress;
  localPort: number;
  remotePort: number;
  icmpType?: number;
  icmpCode?: number;
  profile: NetFirewallProfile;
}

function programMatches(program: string | undefined, listening: string | null): boolean {
  if (program === undefined) return true;
  return listening?.toLowerCase() === program.slice(program.lastIndexOf('\\') + 1).toLowerCase();
}

export function firewallRuleMatches(rule: NetFirewallRuleEntry, packet: FirewallPacketFacts, sets?: FirewallKeywordSets): boolean {
  if (!rule.enabled) return false;
  if (rule.direction !== packet.direction) return false;
  const wanted = protocolNumberOf(rule.protocol);
  if (wanted !== null && wanted !== packet.protocolNumber) return false;
  if (!profileSpecMatches(rule.profile, packet.profile)) return false;
  if (!icmpTypeSpecMatches(rule.icmpType, packet.icmpType, packet.icmpCode)) return false;
  if (!addressSpecMatches(rule.localAddress, packet.localAddress, sets)) return false;
  if (!addressSpecMatches(rule.remoteAddress, packet.remoteAddress, sets)) return false;
  if (!portSpecMatches(rule.localPort, packet.localPort, sets?.rpcPorts)) return false;
  if (!portSpecMatches(rule.remotePort, packet.remotePort)) return false;
  return programMatches(rule.program, sets?.programListeningOn(packet.localPort) ?? null);
}

export function firewallRuleKey(name: string): string {
  return name.trim().toLowerCase();
}

export function generatedFirewallRuleName(ordinal: number): string {
  const hex = (ordinal + 1).toString(16).padStart(12, '0');
  return `{00000000-0000-0000-0000-${hex}}`;
}
