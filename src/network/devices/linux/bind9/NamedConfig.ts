import { IPAddress } from '@/network/core/types';
import { COOKIE_SECRET_LENGTH, type CookieAlgorithm } from '@/network/dns/cookie/DnsCookie';
import { AddressMatchList } from './NamedAcl';
import { NamedConfigError } from './NamedConfigError';
import { fail, keywordOf, argsOf, requireBlock } from './NamedConfStatements';
import {
  parseListenHeader, isEncryptedOrHttpListener, parseTlsProfile, parseHttpProfile, registerProfile, resolveListener,
  type NamedHttpProfile, type NamedListener, type NamedListenHeader, type NamedTlsProfile,
} from './NamedTlsConfig';

export type { NamedHttpProfile, NamedListener, NamedTlsProfile } from './NamedTlsConfig';

interface PendingListener {
  readonly header: NamedListenHeader;
  readonly addresses: AddressMatchList;
  readonly statement: NamedConfStatement;
}
import type { NamedConfStatement } from './NamedConfParser';
import { parseUpdatePolicyRule, type UpdatePolicyRule } from './NamedUpdatePolicy';
import { makeDsRecord, makeDnskeyRecord } from '@/network/dns/wire/ResourceRecord';
import type { ResourceRecord, DsRecordData } from '@/network/dns/wire/ResourceRecord';
import { Nat64Prefix } from '@/network/nat/nat64/Nat64Prefix';
import { DEFAULT_DNS64_EXCLUDE, type Ipv6Range } from '@/network/dns/dns64/Dns64';
import { IPv6Address } from '@/network/core/types';
import { dsDigestOf, keyTagOf as keyTagOfAnchor, DnssecDigestType } from '@/network/dns/dnssec/DnsKey';

export { NamedConfigError } from './NamedConfigError';

export type DnssecValidationMode = 'auto' | 'yes' | 'no';
export type ForwardMode = 'first' | 'only';
export type NotifyMode = 'yes' | 'no' | 'explicit' | 'primary-only';
export type ZoneType = 'primary' | 'secondary' | 'forward' | 'hint';

export interface NamedDns64 {
  readonly prefix: Nat64Prefix;
  readonly clients: AddressMatchList;
  readonly mapped: AddressMatchList;
  readonly exclude: readonly Ipv6Range[];
  readonly recursiveOnly: boolean;
  readonly breakDnssec: boolean;
}

export interface NamedRemoteServer {
  readonly address: string;
  readonly port: number | null;
  readonly key: string | null;
  readonly tls: string | null;
}

export type ServerIdOption = { readonly kind: 'none' } | { readonly kind: 'hostname' } | { readonly kind: 'text'; readonly text: string };

export interface NamedPlainListen {
  readonly port: number;
  readonly addresses: AddressMatchList;
  readonly ipv6: boolean;
}

export interface NamedOptions {
  readonly dns64: readonly NamedDns64[];
  readonly directory: string;
  readonly recursion: boolean;
  readonly queryLog: boolean;
  readonly dnssecValidation: DnssecValidationMode;
  readonly plainListens: readonly NamedPlainListen[];
  readonly servfailTtl: number;
  readonly maxCacheTtl: number | null;
  readonly maxNcacheTtl: number;
  readonly minimalResponses: MinimalResponsesMode;
  readonly ednsUdpSize: number;
  readonly serverId: ServerIdOption;
  readonly answerCookie: boolean;
  readonly requireServerCookie: boolean;
  readonly cookieAlgorithm: CookieAlgorithm;
  readonly cookieSecrets: readonly string[];
  readonly version: VersionOption;
  readonly emptyZonesEnable: boolean;
  readonly listeners: readonly NamedListener[];
  readonly allowQuery: AddressMatchList;
  readonly allowRecursion: AddressMatchList;
  readonly allowTransfer: AddressMatchList;
  readonly forwarders: readonly string[];
  readonly forwardMode: ForwardMode;
  readonly notify: NotifyMode;
  readonly notifyToSoa: boolean;
  readonly alsoNotify: readonly NamedRemoteServer[] | null;
  readonly tcpTimeouts: NamedTcpTimeouts;
}

export interface NamedZone {
  readonly name: string;
  readonly type: ZoneType;
  readonly file: string | null;
  readonly primaries: readonly NamedRemoteServer[];
  readonly alsoNotify: readonly NamedRemoteServer[] | null;
  readonly notify: NotifyMode | null;
  readonly notifyToSoa: boolean | null;
  readonly allowQuery: AddressMatchList | null;
  readonly allowTransfer: AddressMatchList | null;
  readonly allowUpdate: AddressMatchList;
  readonly updatePolicy: readonly UpdatePolicyRule[] | null;
  readonly forwarders: readonly string[];
  readonly forward: ForwardMode | null;
  readonly declaredAt: { readonly file: string; readonly line: number };
  readonly view: string | null;
}

export interface NamedView {
  readonly name: string;
  readonly matchClients: AddressMatchList;
  readonly zones: readonly NamedZone[];
}

export interface NamedTcpTimeouts {
  readonly initial: number;
  readonly idle: number;
  readonly keepalive: number;
  readonly advertised: number;
}

export interface NamedLoggingChannel {
  readonly name: string;
  readonly target: 'file' | 'null';
  readonly path: string | null;
  readonly severity: string;
}

export interface NamedLogging {
  readonly channels: ReadonlyMap<string, NamedLoggingChannel>;
  readonly categories: ReadonlyMap<string, readonly string[]>;
}

export interface NamedKey {
  readonly name: string;
  readonly algorithm: string;
  readonly secret: string;
}

/** One `inet` clause of a `controls{}` block — the `rndc` control channel's listen spec. */
export interface NamedControls {
  readonly address: string;
  readonly port: number;
  readonly allow: AddressMatchList;
  readonly keys: readonly string[];
}

export interface NamedConfig {
  readonly options: NamedOptions;
  readonly zones: readonly NamedZone[];
  readonly views: readonly NamedView[];
  readonly acls: ReadonlyMap<string, AddressMatchList>;
  readonly logging: NamedLogging;
  readonly keys: ReadonlyMap<string, NamedKey>;
  readonly controls: readonly NamedControls[];
  readonly declaresControls: boolean;
  readonly trustAnchors: readonly ResourceRecord<DsRecordData>[];
  readonly tlsProfiles: ReadonlyMap<string, NamedTlsProfile>;
  readonly warnings: readonly string[];
}

const DEFAULT_DIRECTORY = '/var/cache/bind';
const DEFAULT_RNDC_PORT = 953;
const DEFAULT_DNS_PORT = 53;
export type MinimalResponsesMode = 'yes' | 'no' | 'no-auth' | 'no-auth-recursive';
export type VersionOption = { readonly kind: 'real' } | { readonly kind: 'none' } | { readonly kind: 'text'; readonly text: string };

export const DEFAULT_EDNS_UDP_SIZE = 1232;
const MIN_EDNS_UDP_SIZE = 512;
const MAX_EDNS_UDP_SIZE = 4096;
const DEFAULT_MAX_CACHE_TTL = 604800;
const DEFAULT_MAX_NCACHE_TTL = 10800;
const MAX_NCACHE_TTL = 604800;
const TTL_UNIT_SECONDS: Readonly<Record<string, number>> = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };
const DEFAULT_SERVFAIL_TTL = 1;
const MAX_SERVFAIL_TTL = 30;
const DEFAULT_SEVERITY = 'info';
const ZONE_TYPE_ALIASES: Readonly<Record<string, ZoneType>> = {
  primary: 'primary',
  master: 'primary',
  secondary: 'secondary',
  slave: 'secondary',
  forward: 'forward',
  hint: 'hint',
};

function ttlWord(statement: NamedConfStatement, word: string | undefined): number {
  const match = /^(\d+)([smhdw]?)$/i.exec(word ?? '');
  if (match === null) fail(statement, `expected a TTL near '${word ?? ';'}'`);
  return Number(match[1]) * TTL_UNIT_SECONDS[(match[2] || 's').toLowerCase()];
}

function rejectExtraWords(statement: NamedConfStatement, allowed: number): void {
  const extra = statement.values[allowed + 1];
  if (extra !== undefined) {
    throw new NamedConfigError(statement.file, extra.line ?? statement.line, `missing ';' before '${extra.text}'`);
  }
}

function parseBoolean(statement: NamedConfStatement): boolean {
  rejectExtraWords(statement, 1);
  const value = argsOf(statement)[0];
  if (value === 'yes' || value === 'true') return true;
  if (value === 'no' || value === 'false') return false;
  return fail(statement, `boolean expected near '${value ?? ';'}'`);
}

function parseForwardMode(statement: NamedConfStatement): ForwardMode {
  const value = argsOf(statement)[0];
  if (value !== 'only' && value !== 'first') {
    fail(statement, `expected 'first' or 'only' near '${value ?? ';'}'`);
  }
  return value;
}

function parseNotifyMode(statement: NamedConfStatement): NotifyMode {
  const value = argsOf(statement)[0];
  if (value === 'explicit') return 'explicit';
  if (value === 'master-only' || value === 'primary-only') return 'primary-only';
  return parseBoolean(statement) ? 'yes' : 'no';
}

function parseAddressList(statement: NamedConfStatement): string[] {
  const addresses: string[] = [];
  for (const entry of requireBlock(statement)) {
    const text = keywordOf(entry);
    if (!IPAddress.isValid(text)) fail(entry, `expected IP address near '${text}'`);
    addresses.push(text);
  }
  return addresses;
}

function normalizeZoneName(name: string): string {
  const lowered = name.toLowerCase();
  return lowered.endsWith('.') && lowered !== '.' ? lowered.slice(0, -1) : lowered;
}

interface MutableOptions {
  dns64: NamedDns64[];
  directory: string;
  recursion: boolean;
  queryLog: boolean;
  dnssecValidation: DnssecValidationMode;
  plainListens: NamedPlainListen[];
  servfailTtl: number;
  maxCacheTtl: number | null;
  maxNcacheTtl: number;
  minimalResponses: MinimalResponsesMode;
  ednsUdpSize: number;
  serverId: ServerIdOption;
  answerCookie: boolean;
  requireServerCookie: boolean;
  cookieAlgorithm: CookieAlgorithm;
  cookieSecrets: string[];
  version: VersionOption;
  emptyZonesEnable: boolean;
  listeners: NamedListener[];
  allowQuery: AddressMatchList;
  allowRecursion: AddressMatchList;
  allowTransfer: AddressMatchList;
  forwarders: string[];
  forwardMode: ForwardMode;
  notify: NotifyMode;
  notifyToSoa: boolean;
  alsoNotify: NamedRemoteServer[] | null;
  tcpTimeouts: { initial: number; idle: number; keepalive: number; advertised: number };
}

function defaultOptions(): MutableOptions {
  return {
    dns64: [],
    directory: DEFAULT_DIRECTORY,
    recursion: true,
    queryLog: false,
    dnssecValidation: 'auto',
    plainListens: [],
    servfailTtl: DEFAULT_SERVFAIL_TTL,
    maxCacheTtl: DEFAULT_MAX_CACHE_TTL,
    maxNcacheTtl: DEFAULT_MAX_NCACHE_TTL,
    minimalResponses: 'no-auth-recursive',
    ednsUdpSize: DEFAULT_EDNS_UDP_SIZE,
    serverId: { kind: 'none' },
    answerCookie: true,
    requireServerCookie: false,
    cookieAlgorithm: 'siphash24',
    cookieSecrets: [],
    version: { kind: 'real' },
    emptyZonesEnable: true,
    listeners: [],
    allowQuery: AddressMatchList.any(),
    allowRecursion: AddressMatchList.localTrust(),
    allowTransfer: AddressMatchList.any(),
    forwarders: [],
    forwardMode: 'first',
    notify: 'yes',
    notifyToSoa: false,
    alsoNotify: null,
    tcpTimeouts: { initial: DEFAULT_TCP_TIMEOUT, idle: DEFAULT_TCP_TIMEOUT, keepalive: DEFAULT_TCP_TIMEOUT, advertised: DEFAULT_TCP_TIMEOUT },
  };
}

function parseOptions(
  statement: NamedConfStatement,
  options: MutableOptions,
  acls: ReadonlyMap<string, AddressMatchList>,
  pendingListeners: PendingListener[],
  pendingAlsoNotify: NamedConfStatement[],
  warnings: string[],
): void {
  const cookieSecretEntries: NamedConfStatement[] = [];
  for (const entry of requireBlock(statement)) {
    const keyword = keywordOf(entry);
    const args = argsOf(entry);
    switch (keyword) {
      case 'directory':
        rejectExtraWords(entry, 1);
        options.directory = args[0] ?? options.directory;
        break;
      case 'recursion':
        options.recursion = parseBoolean(entry);
        break;
      case 'empty-zones-enable':
        options.emptyZonesEnable = parseBoolean(entry);
        break;
      case 'querylog':
        options.queryLog = parseBoolean(entry);
        break;
      case 'forwarders':
        options.forwarders = parseAddressList(entry);
        break;
      case 'forward':
        options.forwardMode = parseForwardMode(entry);
        break;
      case 'listen-on':
      case 'listen-on-v6': {
        const header = parseListenHeader(entry);
        if (isEncryptedOrHttpListener(header)) {
          pendingListeners.push({ header, addresses: AddressMatchList.fromStatements(requireBlock(entry), acls), statement: entry });
          break;
        }
        let port = DEFAULT_DNS_PORT;
        if (args[0] === 'port') {
          const parsed = Number(args[1]);
          if (!Number.isInteger(parsed)) fail(entry, `expected port number near '${args[1] ?? ';'}'`);
          port = parsed;
        }
        options.plainListens.push({ port, addresses: AddressMatchList.fromStatements(requireBlock(entry), acls), ipv6: keyword === 'listen-on-v6' });
        break;
      }
      case 'servfail-ttl': {
        const value = Number(args[0]);
        if (!Number.isInteger(value) || value < 0) {
          fail(entry, `expected a number of seconds near '${args[0] ?? ';'}'`);
        }
        options.servfailTtl = Math.min(value, MAX_SERVFAIL_TTL);
        break;
      }
      case 'max-cache-ttl':
        options.maxCacheTtl = args[0] === 'unlimited' ? null : ttlWord(entry, args[0]);
        break;
      case 'max-ncache-ttl':
        options.maxNcacheTtl = Math.min(ttlWord(entry, args[0]), MAX_NCACHE_TTL);
        break;
      case 'version': {
        const value = entry.values[1];
        if (value === undefined) fail(entry, "expected a string or 'none' near ';'");
        options.version = !value.quoted && value.text === 'none' ? { kind: 'none' } : { kind: 'text', text: value.text };
        break;
      }
      case 'server-id':
        rejectExtraWords(entry, 1);
        options.serverId = args[0] === 'none' ? { kind: 'none' } : args[0] === 'hostname' ? { kind: 'hostname' } : { kind: 'text', text: args[0] ?? '' };
        break;
      case 'answer-cookie':
        options.answerCookie = parseBoolean(entry);
        break;
      case 'require-server-cookie':
        options.requireServerCookie = parseBoolean(entry);
        break;
      case 'cookie-algorithm':
        rejectExtraWords(entry, 1);
        if (args[0] !== 'aes' && args[0] !== 'siphash24') fail(entry, `expected 'aes' or 'siphash24' near '${args[0] ?? ';'}'`);
        options.cookieAlgorithm = args[0];
        break;
      case 'cookie-secret': {
        const text = entry.values[1]?.text;
        if (text === undefined) fail(entry, "expected a quoted string near ';'");
        options.cookieSecrets.push(text);
        cookieSecretEntries.push(entry);
        break;
      }
      case 'edns-udp-size': {
        const size = Number(args[0]);
        if (!Number.isInteger(size) || size < 0) fail(entry, `expected a number near '${args[0] ?? ';'}'`);
        options.ednsUdpSize = Math.min(Math.max(size, MIN_EDNS_UDP_SIZE), MAX_EDNS_UDP_SIZE);
        break;
      }
      case 'minimal-responses':
        if (args[0] !== 'yes' && args[0] !== 'no' && args[0] !== 'no-auth' && args[0] !== 'no-auth-recursive') {
          fail(entry, `expected 'yes', 'no', 'no-auth' or 'no-auth-recursive' near '${args[0] ?? ';'}'`);
        }
        options.minimalResponses = args[0];
        break;
      case 'dnssec-validation':
        if (args[0] !== 'auto' && args[0] !== 'yes' && args[0] !== 'no') {
          fail(entry, `expected 'auto', 'yes' or 'no' near '${args[0] ?? ';'}'`);
        }
        options.dnssecValidation = args[0];
        break;
      case 'dns64':
        options.dns64.push(parseDns64(entry, acls));
        break;
      case 'allow-query':
        options.allowQuery = AddressMatchList.fromStatements(requireBlock(entry), acls);
        break;
      case 'allow-recursion':
        options.allowRecursion = AddressMatchList.fromStatements(requireBlock(entry), acls);
        break;
      case 'allow-transfer':
        options.allowTransfer = AddressMatchList.fromStatements(requireBlock(entry), acls);
        break;
      case 'notify':
        options.notify = parseNotifyMode(entry);
        break;
      case 'notify-to-soa':
        options.notifyToSoa = parseBoolean(entry);
        break;
      case 'also-notify':
        pendingAlsoNotify.push(entry);
        break;
      case 'tcp-initial-timeout':
      case 'tcp-idle-timeout':
      case 'tcp-keepalive-timeout':
      case 'tcp-advertised-timeout': {
        const bounds = TCP_TIMEOUT_BOUNDS[keyword];
        options.tcpTimeouts[bounds.field] = parseTcpTimeout(entry, bounds, warnings);
        break;
      }
      default:
        fail(entry, `unknown option '${keyword}'`);
    }
  }
  for (const entry of cookieSecretEntries) {
    const text = entry.values[1].text;
    if (!/^([0-9a-fA-F]{2})*$/.test(text)) fail(entry, 'cookie-secret: invalid hex string');
    if (text.length !== COOKIE_SECRET_LENGTH * 2) {
      fail(entry, `${options.cookieAlgorithm === 'aes' ? 'AES' : 'SipHash-2-4'} cookie-secret must be 128 bits`);
    }
  }
}

function parseDns64(
  statement: NamedConfStatement, acls: ReadonlyMap<string, AddressMatchList>,
): NamedDns64 {
  const args = argsOf(statement);
  let prefix: Nat64Prefix;
  try {
    prefix = Nat64Prefix.parse(args[0] ?? '');
  } catch (error) {
    return fail(statement, (error as Error).message);
  }
  let clients = AddressMatchList.any();
  let mapped = AddressMatchList.any();
  let exclude: readonly Ipv6Range[] = DEFAULT_DNS64_EXCLUDE;
  let recursiveOnly = true;
  let breakDnssec = false;
  for (const entry of statement.block ?? []) {
    switch (keywordOf(entry)) {
      case 'clients':
        clients = AddressMatchList.fromStatements(requireBlock(entry), acls);
        break;
      case 'mapped':
        mapped = AddressMatchList.fromStatements(requireBlock(entry), acls);
        break;
      case 'exclude':
        exclude = requireBlock(entry).flatMap((item): Ipv6Range[] => {
          const text = keywordOf(item);
          if (text === 'none') return [];
          const [address, length] = text.split('/');
          const network = IPv6Address.tryParse(address);
          const bits = Number(length);
          if (network === null || !Number.isInteger(bits) || bits < 0 || bits > 128) {
            return fail(item, `expected IPv6 prefix near '${text}'`);
          }
          return [{ network, length: bits }];
        });
        break;
      case 'recursive-only':
        recursiveOnly = parseBoolean(entry);
        break;
      case 'break-dnssec':
        breakDnssec = parseBoolean(entry);
        break;
      case 'suffix': {
        const value = argsOf(entry)[0] ?? '';
        if (value !== '::') fail(entry, `dns64 suffix '${value}' is not supported: RFC 6052 section 2.2 keeps the suffix bits zero`);
        break;
      }
      default:
        fail(entry, `unknown dns64 option '${keywordOf(entry)}'`);
    }
  }
  return { prefix, clients, mapped, exclude, recursiveOnly, breakDnssec };
}

interface ZoneDraft {
  type: ZoneType | null;
  file: string | null;
  primaries: NamedRemoteServer[];
  alsoNotify: NamedRemoteServer[] | null;
  notify: NotifyMode | null;
  notifyToSoa: boolean | null;
  allowQuery: AddressMatchList | null;
  allowTransfer: AddressMatchList | null;
  allowUpdate: AddressMatchList | null;
  updatePolicy: UpdatePolicyRule[] | null;
  forwarders: string[];
  forward: ForwardMode | null;
  authoritativeOnly: Map<string, NamedConfStatement>;
}

const AUTHORITATIVE_ONLY_OPTIONS: readonly string[] = ['notify', 'notify-to-soa', 'allow-query'];

const DEFAULT_TCP_TIMEOUT = 300;

interface TcpTimeoutBounds {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly field: keyof NamedTcpTimeouts;
}

const TCP_TIMEOUT_BOUNDS: Readonly<Record<string, TcpTimeoutBounds>> = {
  'tcp-initial-timeout': { label: 'tcp-initial-timeout', min: 25, max: 1200, field: 'initial' },
  'tcp-idle-timeout': { label: 'tcp-idle-timeout', min: 1, max: 1200, field: 'idle' },
  'tcp-keepalive-timeout': { label: 'tcp-keepalive-timeout', min: 1, max: 65535, field: 'keepalive' },
  'tcp-advertised-timeout': { label: 'tcp-advertized-timeout', min: 0, max: 65535, field: 'advertised' },
};

function parseTcpTimeout(entry: NamedConfStatement, bounds: TcpTimeoutBounds, warnings: string[]): number {
  const args = argsOf(entry);
  const value = Number(args[0]);
  if (args[0] === undefined || !/^\d+$/.test(args[0])) fail(entry, `expected number near '${args[0] ?? ';'}'`);
  rejectExtraWords(entry, 1);
  const where = `${entry.file}:${entry.line}: ${bounds.label} value is out of range`;
  if (value < bounds.min) {
    warnings.push(`${where}: raising to ${bounds.min}`);
    return bounds.min;
  }
  if (value > bounds.max) {
    warnings.push(`${where}: lowering to ${bounds.max}`);
    return bounds.max;
  }
  return value;
}

function parsePortWord(item: NamedConfStatement, word: string | undefined, message: string): number {
  const parsed = Number(word);
  if (word === undefined || !Number.isInteger(parsed)) fail(item, `${message} near '${word ?? ';'}'`);
  if (parsed < 0 || parsed > 65535) fail(item, `port number out of range near '${word}'`);
  return parsed;
}

function parseRemoteServer(item: NamedConfStatement, tlsNames: ReadonlySet<string>, defaultPort: number | null): NamedRemoteServer {
  const words = item.values.map((value) => value.text);
  if (!IPAddress.isValid(words[0])) fail(item, `expected IP address near '${words[0]}'`);
  let port: number | null = defaultPort;
  let key: string | null = null;
  let tls: string | null = null;
  let index = 1;
  if (words[index] === 'port') {
    port = parsePortWord(item, words[index + 1], "expected port number or '*'");
    index += 2;
  }
  if (words[index] === 'key') {
    if (words[index + 1] === undefined) fail(item, "expected string near ';'");
    key = words[index + 1];
    index += 2;
  }
  if (words[index] === 'tls') {
    if (words[index + 1] === undefined) fail(item, "unexpected token near ';'");
    tls = words[index + 1];
    if (tls !== 'ephemeral' && !tlsNames.has(tls)) fail(item, `tls '${tls}' is not defined`);
    index += 2;
  }
  if (index < words.length) fail(item, `missing ';' before '${words[index]}'`);
  return { address: words[0], port, key, tls };
}

function parseRemoteServers(statement: NamedConfStatement, tlsNames: ReadonlySet<string>): NamedRemoteServer[] {
  const header = argsOf(statement);
  let defaultPort: number | null = null;
  let index = 0;
  if (header[index] === 'port') {
    defaultPort = parsePortWord(statement, header[index + 1], 'expected number');
    index += 2;
  }
  if (header[index] === 'dscp') {
    parsePortWord(statement, header[index + 1], 'expected number');
    index += 2;
  }
  if (index < header.length) fail(statement, `'{' expected near '${header[index]}'`);
  return requireBlock(statement).map((item) => parseRemoteServer(item, tlsNames, defaultPort));
}

function parseZoneEntries(
  statement: NamedConfStatement,
  zoneName: string,
  acls: ReadonlyMap<string, AddressMatchList>,
  tlsNames: ReadonlySet<string>,
): ZoneDraft {
  const draft: ZoneDraft = {
    type: null, file: null, primaries: [], alsoNotify: null, notify: null, notifyToSoa: null,
    allowQuery: null, allowTransfer: null, allowUpdate: null, updatePolicy: null, forwarders: [], forward: null,
    authoritativeOnly: new Map(),
  };
  for (const entry of requireBlock(statement)) {
    const keyword = keywordOf(entry);
    const args = argsOf(entry);
    if (AUTHORITATIVE_ONLY_OPTIONS.includes(keyword)) draft.authoritativeOnly.set(keyword, entry);
    switch (keyword) {
      case 'type': {
        rejectExtraWords(entry, 1);
        const type = ZONE_TYPE_ALIASES[args[0] ?? ''];
        if (!type) fail(entry, `'${args[0] ?? ''}' unexpected`);
        draft.type = type;
        break;
      }
      case 'file':
        rejectExtraWords(entry, 1);
        draft.file = args[0] ?? null;
        break;
      case 'primaries':
      case 'masters': {
        draft.primaries.push(...parseRemoteServers(entry, tlsNames));
        break;
      }
      case 'also-notify':
        draft.alsoNotify = parseRemoteServers(entry, tlsNames);
        break;
      case 'notify':
        draft.notify = parseNotifyMode(entry);
        break;
      case 'notify-to-soa':
        draft.notifyToSoa = parseBoolean(entry);
        break;
      case 'allow-query':
        draft.allowQuery = AddressMatchList.fromStatements(requireBlock(entry), acls);
        break;
      case 'allow-transfer':
        draft.allowTransfer = AddressMatchList.fromStatements(requireBlock(entry), acls);
        break;
      case 'allow-update':
        draft.allowUpdate = AddressMatchList.fromStatements(requireBlock(entry), acls);
        break;
      case 'update-policy':
        draft.updatePolicy = requireBlock(entry).map(parseUpdatePolicyRule);
        break;
      case 'forwarders':
        draft.forwarders = parseAddressList(entry);
        break;
      case 'forward':
        draft.forward = parseForwardMode(entry);
        break;
      default:
        fail(entry, `unknown option '${keyword}'`);
    }
  }
  if (draft.allowUpdate !== null && draft.updatePolicy !== null) {
    fail(statement, `zone '${zoneName}': 'allow-update' and 'update-policy' cannot both be set`);
  }
  return draft;
}

function validateZone(statement: NamedConfStatement, zoneName: string, draft: ZoneDraft): ZoneType {
  if (draft.type === null) fail(statement, `zone '${zoneName}': type not present`);
  if ((draft.type === 'primary' || draft.type === 'hint') && draft.file === null) {
    fail(statement, `zone '${zoneName}': missing 'file' entry`);
  }
  if (draft.type === 'secondary' && draft.primaries.length === 0) {
    fail(statement, `zone '${zoneName}': missing 'primaries' entry`);
  }
  if (draft.type === 'forward' && draft.forwarders.length === 0) {
    fail(statement, `zone '${zoneName}': missing 'forwarders' entry`);
  }
  if (draft.forward !== null && draft.type !== 'forward') {
    fail(statement, `option 'forward' is not allowed in '${draft.type}' zone '${zoneName}'`);
  }
  if (draft.type === 'hint' || draft.type === 'forward') {
    for (const [option, entry] of draft.authoritativeOnly) {
      fail(entry, `option '${option}' is not allowed in '${draft.type}' zone '${zoneName}'`);
    }
  }
  return draft.type;
}

function resolveZoneFile(file: string | null, directory: string): string | null {
  if (file === null) return null;
  return file.startsWith('/') ? file : `${directory}/${file}`;
}

function parseZone(
  statement: NamedConfStatement,
  directory: string,
  acls: ReadonlyMap<string, AddressMatchList>,
  seen: Map<string, NamedZone>,
  tlsNames: ReadonlySet<string>,
  view: string | null = null,
): NamedZone {
  const nameValue = statement.values[1];
  if (!nameValue) fail(statement, "expected zone name after 'zone'");
  const name = normalizeZoneName(nameValue.text);

  const previous = seen.get(name);
  if (previous) {
    fail(statement, `zone '${name}': already exists previous definition: ${previous.declaredAt.file}:${previous.declaredAt.line}`);
  }

  const draft = parseZoneEntries(statement, name, acls, tlsNames);
  const type = validateZone(statement, name, draft);

  return {
    name,
    type,
    file: resolveZoneFile(draft.file, directory),
    primaries: draft.primaries,
    alsoNotify: draft.alsoNotify,
    notify: draft.notify,
    notifyToSoa: draft.notifyToSoa,
    allowQuery: draft.allowQuery,
    allowTransfer: draft.allowTransfer,
    allowUpdate: draft.allowUpdate ?? AddressMatchList.none(),
    updatePolicy: draft.updatePolicy,
    forwarders: draft.forwarders,
    forward: draft.forward,
    declaredAt: { file: statement.file, line: statement.line },
    view,
  };
}

function parseView(
  statement: NamedConfStatement,
  directory: string,
  acls: ReadonlyMap<string, AddressMatchList>,
  tlsNames: ReadonlySet<string>,
): NamedView {
  const name = statement.values[1]?.text;
  if (!name) fail(statement, "expected view name after 'view'");
  const rest = statement.values.slice(2).map((v) => v.text);
  if (rest.length > 0 && rest[0].toUpperCase() !== 'IN') fail(statement, `unknown class '${rest[0]}' for view '${name}'`);
  let matchClients: AddressMatchList = AddressMatchList.any();
  const zones: NamedZone[] = [];
  const seen = new Map<string, NamedZone>();
  for (const entry of requireBlock(statement)) {
    const keyword = keywordOf(entry);
    if (keyword === 'match-clients') matchClients = AddressMatchList.fromStatements(requireBlock(entry), acls);
    else if (keyword === 'zone') {
      const zone = parseZone(entry, directory, acls, seen, tlsNames, name);
      seen.set(zone.name, zone);
      zones.push(zone);
    } else fail(entry, `'${keyword}' is not simulated inside a view: only match-clients and zone are`);
  }
  return { name, matchClients, zones };
}

function parseLogging(
  statement: NamedConfStatement,
  channels: Map<string, NamedLoggingChannel>,
  categories: Map<string, readonly string[]>,
): void {
  const entries = requireBlock(statement);
  for (const entry of entries) {
    if (keywordOf(entry) !== 'channel') continue;
    const name = argsOf(entry)[0];
    if (!name) fail(entry, "expected channel name after 'channel'");
    channels.set(name, parseChannel(entry, name));
  }
  for (const entry of entries) {
    const keyword = keywordOf(entry);
    if (keyword === 'channel') continue;
    if (keyword !== 'category') fail(entry, `unknown option '${keyword}'`);
    const name = argsOf(entry)[0];
    if (!name) fail(entry, "expected category name after 'category'");
    const channelNames: string[] = [];
    for (const ref of requireBlock(entry)) {
      const channelName = keywordOf(ref);
      if (!channels.has(channelName)) fail(entry, `channel '${channelName}': not defined`);
      channelNames.push(channelName);
    }
    categories.set(name, channelNames);
  }
}

function parseChannel(statement: NamedConfStatement, name: string): NamedLoggingChannel {
  let target: 'file' | 'null' = 'null';
  let path: string | null = null;
  let severity = DEFAULT_SEVERITY;
  for (const entry of requireBlock(statement)) {
    const keyword = keywordOf(entry);
    if (keyword === 'file') {
      target = 'file';
      path = argsOf(entry)[0] ?? null;
    } else if (keyword === 'null') {
      target = 'null';
      path = null;
    } else if (keyword === 'severity') {
      severity = argsOf(entry)[0] ?? DEFAULT_SEVERITY;
    }
  }
  return { name, target, path, severity };
}

function parseKey(statement: NamedConfStatement): NamedKey {
  const name = statement.values[1]?.text;
  if (!name) fail(statement, "expected key name after 'key'");
  let algorithm = '';
  let secret = '';
  for (const entry of requireBlock(statement)) {
    const keyword = keywordOf(entry);
    if (keyword === 'algorithm') algorithm = argsOf(entry)[0] ?? '';
    if (keyword === 'secret') secret = argsOf(entry)[0] ?? '';
  }
  return { name, algorithm, secret };
}

/**
 * A `controls{}` `inet` clause packs two nested blocks (`allow{}` and
 * `keys{}`) into one statement, which `NamedConfStatement.block` can't
 * represent (it only exposes the *first* nested block) — so this walks
 * `statement.parts` directly, pairing each block with the keyword that
 * immediately preceded it.
 */
function blocksByLabel(
  statement: NamedConfStatement,
): Map<string, readonly NamedConfStatement[]> {
  const result = new Map<string, readonly NamedConfStatement[]>();
  let pendingLabel: string | null = null;
  for (const part of statement.parts) {
    if (part.kind === 'value') {
      pendingLabel = part.value.text;
    } else if (part.kind === 'block' && pendingLabel) {
      result.set(pendingLabel, part.statements);
      pendingLabel = null;
    }
  }
  return result;
}

function parseTrustAnchors(statement: NamedConfStatement): ResourceRecord<DsRecordData>[] {
  const anchors: ResourceRecord<DsRecordData>[] = [];
  for (const entry of requireBlock(statement)) {
    const words = entry.values.map((value) => value.text);
    const [name, kind, ...rest] = words;
    if (!name || !kind) fail(entry, "expected a name and a trust anchor type");
    if (kind === 'static-ds' || kind === 'initial-ds') {
      const [keyTag, algorithm, digestType, digest] = rest;
      if (![keyTag, algorithm, digestType].every((word) => /^\d+$/.test(word ?? '')) || !/^[0-9a-fA-F]+$/.test(digest ?? '')) {
        fail(entry, `invalid ${kind} trust anchor`);
      }
      anchors.push(makeDsRecord(name, 0, {
        keyTag: Number(keyTag), algorithm: Number(algorithm), digestType: Number(digestType),
        digest: digest.toUpperCase(),
      }));
    } else if (kind === 'static-key' || kind === 'initial-key') {
      const [flags, protocol, algorithm, key] = rest;
      if (![flags, protocol, algorithm].every((word) => /^\d+$/.test(word ?? '')) || !key) {
        fail(entry, `invalid ${kind} trust anchor`);
      }
      const dnskey = makeDnskeyRecord(name, 0, {
        flags: Number(flags), protocol: Number(protocol), algorithm: Number(algorithm),
        publicKey: key.replace(/\s+/g, ''),
      });
      anchors.push(makeDsRecord(name, 0, {
        keyTag: keyTagOfAnchor(dnskey.data), algorithm: Number(algorithm),
        digestType: DnssecDigestType.SHA256,
        digest: dsDigestOf(name, dnskey.data, DnssecDigestType.SHA256),
      }));
    } else {
      fail(entry, `unknown trust anchor type '${kind}'`);
    }
  }
  return anchors;
}

function parseControlsInet(
  statement: NamedConfStatement,
  acls: ReadonlyMap<string, AddressMatchList>,
  keys: ReadonlyMap<string, NamedKey>,
): NamedControls {
  const values = argsOf(statement);
  const address = values[0];
  if (!address) fail(statement, "expected address after 'inet'");

  let port = DEFAULT_RNDC_PORT;
  if (values[1] === 'port') {
    const parsed = Number(values[2]);
    if (!Number.isInteger(parsed)) fail(statement, `expected port number near '${values[2] ?? ';'}'`);
    port = parsed;
  }

  const blocks = blocksByLabel(statement);
  const allowBlock = blocks.get('allow');
  const allow = allowBlock ? AddressMatchList.fromStatements(allowBlock, acls) : AddressMatchList.none();

  const keysBlock = blocks.get('keys') ?? [];
  const keyNames = keysBlock.map((entry) => keywordOf(entry));
  for (const name of keyNames) {
    if (!keys.has(name)) fail(statement, `no key definition for '${name}'`);
  }

  return { address, port, allow, keys: keyNames };
}

function parseControls(
  statement: NamedConfStatement,
  acls: ReadonlyMap<string, AddressMatchList>,
  keys: ReadonlyMap<string, NamedKey>,
): NamedControls[] {
  const result: NamedControls[] = [];
  for (const entry of requireBlock(statement)) {
    if (keywordOf(entry) !== 'inet') fail(entry, "expected 'inet' in controls block");
    result.push(parseControlsInet(entry, acls, keys));
  }
  return result;
}

export function buildNamedConfig(statements: readonly NamedConfStatement[]): NamedConfig {
  const acls = new Map<string, AddressMatchList>();
  const options = defaultOptions();
  const channels = new Map<string, NamedLoggingChannel>();
  const categories = new Map<string, readonly string[]>();
  const keys = new Map<string, NamedKey>();
  const zoneStatements: NamedConfStatement[] = [];
  const viewStatements: NamedConfStatement[] = [];
  const controlsStatements: NamedConfStatement[] = [];
  const trustAnchors: ResourceRecord<DsRecordData>[] = [];
  const tlsProfiles = new Map<string, NamedTlsProfile>();
  const httpProfiles = new Map<string, NamedHttpProfile>();
  const pendingListeners: PendingListener[] = [];
  const pendingAlsoNotify: NamedConfStatement[] = [];
  const warnings: string[] = [];
  let optionsSeen = false;

  for (const statement of statements) {
    const keyword = keywordOf(statement);
    switch (keyword) {
      case 'acl': {
        const name = statement.values[1]?.text;
        if (!name) fail(statement, "expected ACL name after 'acl'");
        if (acls.has(name)) fail(statement, `attempt to redefine ACL '${name}'`);
        acls.set(name, AddressMatchList.fromStatements(requireBlock(statement), acls));
        break;
      }
      case 'options':
        if (optionsSeen) fail(statement, "'options' redefined near 'options'");
        optionsSeen = true;
        parseOptions(statement, options, acls, pendingListeners, pendingAlsoNotify, warnings);
        break;
      case 'tls':
        registerProfile(tlsProfiles, parseTlsProfile(statement), 'tls', statement);
        break;
      case 'http':
        registerProfile(httpProfiles, parseHttpProfile(statement), 'http', statement);
        break;
      case 'zone':
        zoneStatements.push(statement);
        break;
      case 'view':
        viewStatements.push(statement);
        break;
      case 'logging':
        parseLogging(statement, channels, categories);
        break;
      case 'key': {
        const key = parseKey(statement);
        keys.set(key.name, key);
        break;
      }
      case 'controls':
        controlsStatements.push(statement);
        break;
      case 'trust-anchors':
        trustAnchors.push(...parseTrustAnchors(statement));
        break;
      default:
        fail(statement, `unknown option '${keyword}'`);
    }
  }

  for (const ipv6 of [false, true]) {
    if (!options.plainListens.some((listen) => listen.ipv6 === ipv6)) {
      options.plainListens.push({ port: DEFAULT_DNS_PORT, addresses: AddressMatchList.any(), ipv6 });
    }
  }

  const tlsNames = new Set(tlsProfiles.keys());
  for (const statement of pendingAlsoNotify) options.alsoNotify = parseRemoteServers(statement, tlsNames);

  for (const pending of pendingListeners) {
    options.listeners.push(resolveListener(pending.header, pending.addresses, pending.statement, keywordOf(pending.statement) === 'listen-on-v6', tlsProfiles, httpProfiles));
  }

  const zoneMap = new Map<string, NamedZone>();
  const zones: NamedZone[] = [];
  for (const statement of zoneStatements) {
    const zone = parseZone(statement, options.directory, acls, zoneMap, tlsNames);
    zoneMap.set(zone.name, zone);
    zones.push(zone);
  }

  const views: NamedView[] = [];
  for (const statement of viewStatements) {
    if (zoneStatements.length > 0) fail(zoneStatements[0], "when using 'view' statements, all zones must be in views");
    const view = parseView(statement, options.directory, acls, tlsNames);
    if (views.some((other) => other.name === view.name)) fail(statement, `view '${view.name}': already exists`);
    views.push(view);
    zones.push(...view.zones);
  }

  const controls = controlsStatements.flatMap((statement) => parseControls(statement, acls, keys));

  return {
    options,
    zones,
    views,
    acls,
    logging: { channels, categories },
    keys,
    controls,
    declaresControls: controlsStatements.length > 0,
    trustAnchors,
    tlsProfiles,
    warnings,
  };
}
