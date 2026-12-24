import { simulationNowMs } from '@/network/core/SystemClock';

import type { EndHost } from '@/network/devices/EndHost';
import type { ListenerIdentity } from '@/network/tcp/ListenerSocketSink';
import { Zone, ZoneError } from '@/network/dns/zone/Zone';
import { ZoneStore, ZoneStoreError } from '@/network/dns/zone/ZoneStore';
import { reverseZoneNameFor, classlessOwnerFor } from '@/network/dns/zone/ReverseZoneNames';
import { renderZoneFile, parseZoneFile, ZoneFileError } from '@/network/dns/zone/ZoneFile';
import { AuthoritativeServer } from '@/network/dns/resolver/AuthoritativeServer';
import { RecursiveResolver, type ResolutionResult, type RecursiveResolverEdnsOptions } from '@/network/dns/resolver/RecursiveResolver';
import { EdnsSupportCache } from '@/network/dns/resolver/EdnsSupportCache';
import {
  readServerSettings, writeServerSettings,
  type DnsServerIdentity, type DnsServerSettingEntry, type DnsServerSettingValue,
} from './DnsServerSettings';
import {
  readDiagnostics, writeDiagnostics, readDebugLogSettings, readLogLevel,
  type DnsDiagnosticsChanges, type DnsDiagnosticsEntry,
} from './DnsServerDiagnostics';
import { DnsDebugLog, type DnsLogFileSink } from './DnsDebugLog';
import type { DnsPacketObserver } from '@/network/dns/transport/DnsPacketObserver';
import { IANA_ROOT_HINTS, renderRootHintsFile, type RootHint } from '@/network/dns/resolver/RootHints';
import { DnsCache, type DnsCacheRecordView } from '@/network/dns/resolver/DnsCache';
import { bindDnsUdpServer, unbindDnsUdpServer, truncateForUdp, type DnsDatagramHandler } from '@/network/dns/transport/DnsUdpTransport';
import { ResponseRateLimiter, type RateVerdict } from '@/network/dns/rrl/ResponseRateLimiter';
import { bindDnsTcpServer, unbindDnsTcpServer, type DnsStreamHandler } from '@/network/dns/transport/DnsTcpTransport';
import { isUpdateMessage } from '@/network/dns/update/DnsUpdate';
import {
  evaluateUpdate, updateResponse, parseOrFormerr, DnsUpdateRcode,
  authorizeUpdate, signIfKeyed,
} from '@/network/dns/update/UpdateResponder';
import { TsigKeyring, tsigKeyFromBase64 } from '@/network/dns/tsig/Tsig';
import { buildRecursiveResponse, recursiveResolveOptions } from '@/network/dns/resolver/RecursiveResponse';
import { makeDnskeyRecord } from '@/network/dns/wire/ResourceRecord';
import type { DsRecordData } from '@/network/dns/wire/ResourceRecord';
import { makeDsForKey, DNSKEY_FLAG_KSK, DnssecAlgorithm } from '@/network/dns/dnssec/DnsKey';
import { base64ToBytes } from '@/crypto/encoding';

const WINDOWS_CRYPTO_ALGORITHMS: ReadonlyMap<string, number> = new Map([
  ['rsasha1', DnssecAlgorithm.RSASHA1],
  ['rsasha256', DnssecAlgorithm.RSASHA256],
  ['ecdsap256sha256', DnssecAlgorithm.ECDSAP256SHA256],
]);
import { isTransferQuery, refuseTransfer } from '@/network/dns/transfer/AxfrSession';
import { isNotify, makeNotifyAck } from '@/network/dns/transfer/NotifyProtocol';
import { SecondaryZoneRefresher, notifyZoneTargets, serveZoneTransfer, datagramReply } from '@/network/dns/transfer/ZoneTransferHosting';
import { DnsOpcode, DnsRcode } from '@/network/dns/wire/DnsHeaderFlags';
import { findOpt, makeOptRecord, DEFAULT_EDNS_PAYLOAD_SIZE } from '@/network/dns/wire/EdnsOptRecord';
import type { DnsMessage } from '@/network/dns/wire/DnsMessage';
import { encodeDnsMessage } from '@/network/dns/wire/DnsMessageCodec';
import { normalizeDnsName, relativeTo } from '@/network/dns/wire/DnsName';
import { RRType } from '@/network/dns/wire/RRType';
import {
  makeARecord, makeAaaaRecord, makeCnameRecord, makePtrRecord, makeMxRecord, makeSrvRecord, makeSoaRecord,
  makeNsRecord, makeTxtRecord,
  type ResourceRecord, type ResourceRecordData, type SoaRecordData,
  type ARecordData, type AaaaRecordData, type CnameRecordData, type PtrRecordData, type MxRecordData,
  type SrvRecordData, type NsRecordData, type TxtRecordData, type DhcidRecordData, makeDhcidRecord,
} from '@/network/dns/wire/ResourceRecord';
import { dhcidToPresentation } from '@/network/dns/wire/Dhcid';
import {
  DnsServerParameters, MemoryDnsParameterStore, DEFAULT_GLOBAL_QUERY_BLOCK_LIST,
  type DnsParameterStore, type DnsCacheSettings, type DnsEdnsSettings, type DnsGlobalNames, type GlobalQueryBlock,
} from './DnsServerParameters';
import { ptrQName } from '@/network/dns/compat/DnsWireCompat';
import {
  DnsServerStatistics, zoneRecordType,
  type ServerStatisticsSnapshot, type ZoneStatisticsSnapshot, type ZoneQueryOutcome, type ZoneTransferKind,
} from './DnsServerStatistics';
import {
  countServicePacket, countRecursionPacket, countSecondaryPacket, countNotifyPacket, countUpdate, countNotifyReceived,
  countValidation, countRateVerdict, type MasterRefusal, type UpdateFacts,
} from './DnsStatisticsObservers';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { ZonedDate } from '@/network/core/time/ZonedDate';
import { ClientSubnetStore, type ClientSubnetAction, type ClientSubnetView } from './DnsClientSubnets';
import {
  DEFAULT_RESPONSE_RATE_LIMITING, planResponseRateLimiting,
  type ResponseRateLimitingChanges, type ResponseRateLimitingSettings,
} from './DnsResponseRateLimiting';
import {
  DnsPolicyStore, type NewPolicy, type PolicyAction, type PolicyChanges, type PolicyFacts, type PolicyKind, type PolicyScope,
  type PolicyView,
} from './DnsPolicies';
import { minuteOfDay } from './DnsPolicyCriteria';
import {
  DEFAULT_RECURSION_SCOPE, DnsRecursionScopes, isDefaultRecursionScope, type RecursionScopeChanges, type RecursionScopeView,
} from './DnsRecursionScopes';
import { RATE_ANALYTIC_EVENTS, type DnsAnalyticSink } from './DnsAnalyticLog';
import { DnsZoneScopes, ZONE_SCOPE_REFUSALS, zoneScopeFilePath, type ZoneScopeView } from './DnsZoneScopes';

export interface DnsOpResult { ok: boolean; message: string }

function refusalToResult(refusal: string | null): DnsOpResult {
  return refusal === null ? { ok: true, message: '' } : { ok: false, message: refusal };
}

export interface DnsZoneStatisticsResult extends DnsOpResult { zones: ZoneStatisticsSnapshot[] }

export type DnsDynamicUpdateMode = 'None' | 'NonsecureAndSecure' | 'Secure';
export type DnsZoneType = 'Primary' | 'Secondary' | 'Forwarder';
export type DnsTransferPolicy =
  'NoTransfer' | 'TransferToZoneNameServer' | 'TransferToSecureServers' | 'TransferAnyServer';
export type DnsNotifyPolicy = 'NoNotify' | 'Notify' | 'NotifyServers';

export const DNS_TRANSFER_POLICIES: readonly DnsTransferPolicy[] =
  ['NoTransfer', 'TransferToZoneNameServer', 'TransferToSecureServers', 'TransferAnyServer'];
export const DNS_NOTIFY_POLICIES: readonly DnsNotifyPolicy[] = ['NoNotify', 'Notify', 'NotifyServers'];

export interface DnsZoneInfo {
  isPaused: boolean;
  name: string;
  type: DnsZoneType;
  recordCount: number;
  dynamicUpdate: DnsDynamicUpdateMode;
  zoneFile: string;
  isDsIntegrated: boolean;
  isReverse: boolean;
  isLoaded: boolean;
  serial: number | null;
  secureSecondaries: DnsTransferPolicy;
  secondaryServers: string[];
  notify: DnsNotifyPolicy;
  notifyServers: string[];
  masterServers: string[];
  lastZoneTransfer: number | null;
  isExpired: boolean;
}

export interface DnsZoneAgingInfo {
  name: string;
  agingEnabled: boolean;
  noRefreshSeconds: number;
  refreshSeconds: number;
  availableForScavengeMs: number | null;
  scavengeServers: string[];
}

export interface DnsScavengingInfo {
  scavengingEnabled: boolean;
  intervalSeconds: number;
  noRefreshSeconds: number;
  refreshSeconds: number;
  lastScavengeMs: number | null;
}

export interface DnsRecordOptions { age?: boolean; allowUpdateAny?: boolean; scope?: string }

export interface DnsRecordInfo {
  name: string;
  type: string;
  ttl: number;
  text: string;
  data: Record<string, string | number>;
  timestampMs: number | null;
}

export interface DnsRecordSpec { type: string; data: Record<string, string | number> }

export type DnsRootHintInfo = RootHint;

export interface DnsForwarderInfo { addresses: string[]; useRootHint: boolean; timeoutSeconds: number; enableReordering: boolean }

export interface DnsZoneFileSink {
  read(fileName: string): string | null;
  write(fileName: string, text: string): void;
  remove(fileName: string): void;
}

export interface DnsRoleEnvironment {
  parameters?: DnsParameterStore;
  now?: () => number;
  timeZone?: () => string;
  zoneFiles?: DnsZoneFileSink;
  logFiles?: DnsLogFileSink;
  directoryAvailable?: () => boolean;
  identity?: () => DnsServerIdentity;
  analytic?: DnsAnalyticSink;
}

export interface DnsPrimaryZoneOptions {
  dsIntegrated?: boolean;
  loadExisting?: boolean;
  adminEmail?: string;
  ttl?: number;
  networkId?: string;
  zoneFile?: string;
  dynamicUpdate?: DnsDynamicUpdateMode;
}

export interface DnsPrimaryZoneChanges {
  dynamicUpdate?: DnsDynamicUpdateMode;
  secureSecondaries?: DnsTransferPolicy;
  secondaryServers?: string[];
  notify?: DnsNotifyPolicy;
  notifyServers?: string[];
}

const DNS_PORT = 53;
const DAY_SECONDS = 86400;
const DEFAULT_AGING_SECONDS = 7 * DAY_SECONDS;
const RECORD_TIMESTAMP_UNIT_MS = 3_600_000;

function recordTimestampOf(atMs: number): number {
  return Math.floor(atMs / RECORD_TIMESTAMP_UNIT_MS) * RECORD_TIMESTAMP_UNIT_MS;
}
const UNLOADED_RETRY_SECONDS = 600;
const WINDOWS_EDNS_PAYLOAD_SIZE = 1280;
const GLOBAL_NAMES_ZONE = 'globalnames';
const DEFAULT_NON_SECURE_UPDATE_RECORDS = 30;

const RR_TYPE_NAME = new Map<number, string>(
  Object.entries(RRType).map(([name, code]) => [code, name]),
);

const RECORD_FIELDS: Record<string, readonly string[]> = {
  A: ['IPv4Address'],
  AAAA: ['IPv6Address'],
  CNAME: ['HostNameAlias'],
  PTR: ['PtrDomainName'],
  NS: ['NameServer'],
  MX: ['Preference', 'MailExchange'],
  SRV: ['Priority', 'Weight', 'Port', 'DomainName'],
  TXT: ['DescriptiveText'],
};

export function formatRecordFields(type: string, fields: Record<string, string | number>): string | null {
  switch (type.toUpperCase()) {
    case 'A': return String(fields.IPv4Address);
    case 'AAAA': return String(fields.IPv6Address);
    case 'CNAME': return String(fields.HostNameAlias);
    case 'PTR': return String(fields.PtrDomainName);
    case 'NS': return String(fields.NameServer);
    case 'TXT': return String(fields.DescriptiveText);
    case 'MX': return `[${fields.Preference}] ${fields.MailExchange}`;
    case 'SRV': return `[${fields.Priority}][${fields.Weight}] ${fields.Port} ${fields.DomainName}`;
    case 'SOA':
      return `[${fields.SerialNumber}][${fields.RefreshInterval}][${fields.RetryDelay}][${fields.ExpireLimit}][${fields.MinimumTimeToLive}] ${fields.PrimaryServer} ${fields.ResponsiblePerson}`;
    default: return null;
  }
}

function formatRecordData(rr: ResourceRecord<ResourceRecordData>): string {
  const fields = recordFields(rr);
  const typeName = RR_TYPE_NAME.get(rr.data.type) ?? '';
  const known = formatRecordFields(typeName, fields);
  if (known !== null) return known;
  return rr.data.type === RRType.DHCID
    ? dhcidToPresentation(rr.data as DhcidRecordData)
    : JSON.stringify(rr.data);
}

function recordFields(rr: ResourceRecord<ResourceRecordData>): Record<string, string | number> {
  switch (rr.data.type) {
    case RRType.A: return { IPv4Address: (rr.data as ARecordData).address.toString() };
    case RRType.AAAA: return { IPv6Address: (rr.data as AaaaRecordData).address.toString() };
    case RRType.CNAME: return { HostNameAlias: (rr.data as CnameRecordData).cname };
    case RRType.PTR: return { PtrDomainName: (rr.data as PtrRecordData).ptrdname };
    case RRType.NS: return { NameServer: (rr.data as NsRecordData).nsdname };
    case RRType.TXT: return { DescriptiveText: (rr.data as TxtRecordData).text.join('') };
    case RRType.MX: {
      const d = rr.data as MxRecordData;
      return { Preference: d.preference, MailExchange: d.exchange };
    }
    case RRType.SRV: {
      const d = rr.data as SrvRecordData;
      return { Priority: d.priority, Weight: d.weight, Port: d.port, DomainName: d.target };
    }
    case RRType.SOA: {
      const d = rr.data as SoaRecordData;
      return {
        PrimaryServer: d.mname, ResponsiblePerson: d.rname, SerialNumber: d.serial,
        RefreshInterval: d.refresh, RetryDelay: d.retry, ExpireLimit: d.expire, MinimumTimeToLive: d.minimum,
      };
    }
    default: return {};
  }
}

function buildRecord(fqdn: string, ttl: number, spec: DnsRecordSpec): ResourceRecord<ResourceRecordData> {
  const type = spec.type.toUpperCase();
  const fields = RECORD_FIELDS[type];
  if (!fields) throw new Error(`Record type "${spec.type}" is not supported by this DNS server.`);
  for (const field of fields) {
    const value = spec.data[field];
    if (value === undefined || value === '') {
      throw new Error(`The ${type} record data is missing "${field}".`);
    }
  }
  const text = (field: string): string => String(spec.data[field]);
  const number = (field: string): number => Number(spec.data[field]);
  switch (type) {
    case 'A': return makeARecord(fqdn, ttl, text('IPv4Address'));
    case 'AAAA': return makeAaaaRecord(fqdn, ttl, text('IPv6Address'));
    case 'CNAME': return makeCnameRecord(fqdn, ttl, text('HostNameAlias'));
    case 'PTR': return makePtrRecord(fqdn, ttl, text('PtrDomainName'));
    case 'NS': return makeNsRecord(fqdn, ttl, text('NameServer'));
    case 'TXT': return makeTxtRecord(fqdn, ttl, text('DescriptiveText'));
    case 'MX': return makeMxRecord(fqdn, ttl, number('Preference'), text('MailExchange'));
    default: return makeSrvRecord(fqdn, ttl, {
      priority: number('Priority'), weight: number('Weight'), port: number('Port'), target: text('DomainName'),
    });
  }
}

function sameFields(a: Record<string, string | number>, b: Record<string, string | number>): boolean {
  const keys = Object.keys(b);
  return keys.length > 0 && keys.every(k => normalizeValue(a[k]) === normalizeValue(b[k]));
}

function normalizeValue(value: string | number | undefined): string {
  return String(value ?? '').toLowerCase().replace(/\.$/, '');
}

function bumpSerial(zone: Zone): void {
  const d = zone.soa.data;
  zone.updateSoa(makeSoaRecord(zone.soa.name, zone.soa.ttl, {
    mname: d.mname, rname: d.rname, serial: d.serial + 1,
    refresh: d.refresh, retry: d.retry, expire: d.expire, minimum: d.minimum,
  }));
}

function recordKey(rr: ResourceRecord<ResourceRecordData>): string {
  return `${rr.name.toLowerCase()}|${rr.data.type}|${formatRecordData(rr)}`;
}

const ZONE_NAME = /^[a-z0-9_][a-z0-9_/-]*(\.[a-z0-9_/-]+)*$/;

function zoneNameProblem(origin: string): string | null {
  return ZONE_NAME.test(origin) ? null : `"${origin}" is not a valid DNS zone name (letters, digits, "-" and "_" separated by dots).`;
}

function isUnder(name: string, zone: string): boolean {
  return name === zone || name.endsWith(`.${zone}`);
}

const THREAD_ID_BASE = 0x0A00;
const THREAD_ID_SPAN = 0x0400;
const HASH_MULTIPLIER = 31;

function threadIdFor(name: string): number {
  let hash = 0;
  for (const character of name) hash = (hash * HASH_MULTIPLIER + character.charCodeAt(0)) >>> 0;
  return THREAD_ID_BASE + (hash % THREAD_ID_SPAN);
}

function parseAddresses(values: readonly string[]): IPAddress[] | string {
  const parsed: IPAddress[] = [];
  for (const value of values) {
    const ip = IPAddress.tryParse(value);
    if (!ip) return `"${value}" is not a valid IPv4 address.`;
    parsed.push(ip);
  }
  return parsed;
}

interface ZoneSettings {
  type: DnsZoneType;
  zoneFile: string;
  dsIntegrated: boolean;
  transfer: DnsTransferPolicy;
  secondaryServers: string[];
  notify: DnsNotifyPolicy;
  notifyServers: string[];
  masters: string[];
  lastTransferMs: number | null;
  nextRefreshMs: number | null;
  expired: boolean;
}

interface ZoneAging { enabled: boolean; noRefreshSeconds: number; refreshSeconds: number; availableAtMs: number | null; scavengeServers: string[] }

interface ReverseTarget { zone: Zone; owner: string; alias: { zone: Zone; name: string } | null }

interface ConditionalForwarder { masters: string[]; timeoutSeconds: number; useRecursion: boolean; zoneFile: string; resolver: RecursiveResolver }

interface ForwarderEntry { address: string; resolver: RecursiveResolver; averageMs: number | null; failures: number }

class ForwarderPool {
  private entries: ForwarderEntry[] = [];
  private entriesTimeout = 0;

  constructor(private readonly resolverFor: (address: IPAddress, timeoutSeconds: number) => RecursiveResolver) {}

  of(configured: readonly string[], timeoutSeconds: number): ForwarderEntry[] {
    if (timeoutSeconds !== this.entriesTimeout) {
      this.entries = [];
      this.entriesTimeout = timeoutSeconds;
    }
    if (configured.length === this.entries.length && configured.every((address, index) => address === this.entries[index].address)) {
      return this.entries;
    }
    const parsed = parseAddresses(configured);
    if (typeof parsed === 'string') {
      this.entries = [];
      return this.entries;
    }
    this.entries = configured.map((address, index) => this.entries.find(entry => entry.address === address)
      ?? { address, resolver: this.resolverFor(parsed[index], timeoutSeconds), averageMs: null, failures: 0 });
    return this.entries;
  }
}

interface RecursionGovernance { readonly served: Served | null; readonly scope: string }

interface QueryGovernance { readonly served: Served | null; readonly records: Zone | null }

interface ResolutionAttempt { resolver: RecursiveResolver; report?: (elapsedMs: number, succeeded: boolean) => void }

interface Served {
  readonly reply: DnsMessage | DnsMessage[] | Promise<DnsMessage> | null;
  readonly imputedName?: string;
}

interface Peer {
  readonly source?: IPAddress | IPv6Address;
  readonly destination?: IPAddress | IPv6Address;
}

interface UdpRequestor extends Peer {
  readonly port?: number;
}

export interface DnsPolicyListResult extends DnsOpResult { policies: PolicyView[] }

export interface DnsZoneScopeListResult extends DnsOpResult { scopes: ZoneScopeView[] }

function isReverseLookupZone(origin: string): boolean {
  return origin.endsWith('.arpa');
}

function zoneMissing(name: string): string {
  return `Zone "${name}" does not exist on this server.`;
}

const RATE_ERROR_CODES: ReadonlySet<number> = new Set([DnsRcode.FORMERR, DnsRcode.SERVFAIL, DnsRcode.REFUSED]);

const RRL_EXCEPTION_SCOPE: PolicyScope = { zone: null, kinds: ['RrlException'] };

const ENABLEABLE_POLICY_KINDS: readonly PolicyKind[] = ['QueryProcessing', 'Recursion', 'ZoneTransfer'];

const QUERY_POLICY_KINDS: readonly PolicyKind[] = ['QueryProcessing', 'Recursion'];

const TRANSFER_POLICY_KINDS: readonly PolicyKind[] = ['ZoneTransfer'];

export class WindowsDnsServerRole {
  private readonly store = new ZoneStore();
  private readonly authoritative = new AuthoritativeServer(this.store, {
    blocks: (zoneOrigin, qname) => this.blockedByGlobalQueryList(zoneOrigin, qname),
    acceptsEdns: () => this.parameters.ednsSettings().enableReception,
    rotates: () => this.parameters.flag('RoundRobin', true),
    writesApexNs: () => this.parameters.flag('WriteAuthorityNs', false),
    recursionAvailable: () => this.parameters.recursionEnabled(),
  });
  private readonly cache: DnsCache;
  private readonly ednsSupport: EdnsSupportCache;
  private readonly settings = new Map<string, ZoneSettings>();
  private readonly conditional = new Map<string, ConditionalForwarder>();
  private readonly clientSubnets = new ClientSubnetStore();
  private readonly zoneScopes = new DnsZoneScopes();
  private readonly pausedForwarders = new Set<string>();
  private readonly policies = new DnsPolicyStore({
    clientSubnetExists: name => this.clientSubnets.find(name) !== null,
    clientSubnetContains: (name, address) => this.clientSubnets.contains(name, address),
    scopeExists: (kind, zone, scope) => this.scopeExists(kind, zone, scope),
  });
  private readonly timeZone: () => string;
  private readonly rateLimiter: ResponseRateLimiter;
  private responseRateLimiting: ResponseRateLimitingSettings = { ...DEFAULT_RESPONSE_RATE_LIMITING };
  private readonly analytic: DnsAnalyticSink | null;
  private readonly secondaries: SecondaryZoneRefresher;
  private readonly keyring = new TsigKeyring();
  private readonly trustAnchors: ResourceRecord<DsRecordData>[] = [];
  private readonly trustAnchorKeys = new Map<string, { name: string; cryptoAlgorithm: string; base64: string }>();
  private readonly zoneDynamicUpdate = new Map<string, DnsDynamicUpdateMode>();
  private readonly defaultForwarders = new ForwarderPool((address, timeoutSeconds) => this.forwardingResolver([address], timeoutSeconds));
  private readonly scopeForwarders = new Map<string, ForwarderPool>();
  private readonly recursionScopes = new DnsRecursionScopes();
  private readonly parameters: DnsServerParameters;
  private readonly aging = new Map<string, ZoneAging>();
  private readonly timestamps = new Map<string, number>();
  private readonly owners = new Map<string, string>();
  private readonly updatableByAny = new Set<string>();
  private scavengingEnabled = false;
  private scavengingIntervalSeconds = DEFAULT_AGING_SECONDS;
  private scavengeNoRefreshSeconds = DEFAULT_AGING_SECONDS;
  private scavengeRefreshSeconds = DEFAULT_AGING_SECONDS;
  private lastScavengeMs: number | null = null;
  private readonly startedAtMs: number;
  private rootHints: RootHint[] = IANA_ROOT_HINTS.map(h => ({ ...h }));
  private rootResolver: RecursiveResolver | null = null;
  private running = false;

  private readonly now: () => number;
  private readonly debugLog: DnsDebugLog;
  private readonly statistics: DnsServerStatistics;
  private readonly serviceObserver: DnsPacketObserver = (event) => {
    this.debugLog.observe(event);
    countServicePacket(this.statistics, event);
  };
  private readonly forwardingObserver: DnsPacketObserver = (event) => {
    this.debugLog.observe(event);
    countRecursionPacket(this.statistics, event, true);
  };
  private readonly iterationObserver: DnsPacketObserver = (event) => {
    this.debugLog.observe(event);
    countRecursionPacket(this.statistics, event, false);
  };
  private readonly secondaryObserver: DnsPacketObserver = (event) => {
    this.debugLog.observe(event);
    countSecondaryPacket(this.statistics, event);
  };
  private readonly notifyObserver: DnsPacketObserver = (event) => {
    this.debugLog.observe(event);
    countNotifyPacket(this.statistics, event);
  };
  private readonly zoneFiles: DnsZoneFileSink | null;
  private readonly directoryAvailable: () => boolean;
  private readonly identityOf: () => DnsServerIdentity;

  constructor(private readonly host: EndHost, environment: DnsRoleEnvironment = {}) {
    this.now = environment.now ?? (() => simulationNowMs());
    this.timeZone = environment.timeZone ?? (() => 'UTC');
    this.statistics = new DnsServerStatistics({ now: this.now, uptimeMs: () => host.getUptimeMs() });
    this.rateLimiter = new ResponseRateLimiter(this.now);
    this.analytic = environment.analytic ?? null;
    this.zoneFiles = environment.zoneFiles ?? null;
    this.parameters = new DnsServerParameters(environment.parameters ?? new MemoryDnsParameterStore());
    this.debugLog = new DnsDebugLog({
      level: () => readLogLevel(this.parameters),
      settings: () => readDebugLogSettings(this.parameters),
      files: environment.logFiles ?? null,
      now: this.now,
      timeZone: this.timeZone,
      threadId: threadIdFor(host.getHostname()),
    });
    this.directoryAvailable = environment.directoryAvailable ?? (() => false);
    this.identityOf = environment.identity ?? (() => ({
      computerName: this.host.getHostname(), majorVersion: 10, minorVersion: 0, buildNumber: 0, isReadOnlyDc: false,
      directoryAvailable: this.directoryAvailable(), addresses: this.localAddresses(),
    }));
    this.cache = new DnsCache(this.now, () => this.parameters.cacheLimits());
    this.statistics.gauge('RecordStatistics', 'CacheCurrent', () => this.cacheEntries().length);
    this.ednsSupport = new EdnsSupportCache(this.now, () => this.parameters.ednsSettings().cacheTimeoutSeconds);
    if (!this.parameters.hasGlobalQueryBlock()) {
      this.parameters.setGlobalQueryBlock({ enabled: true, list: DEFAULT_GLOBAL_QUERY_BLOCK_LIST });
    }
    this.startedAtMs = this.now();
    this.rootResolver = this.resolverOver(parseAddresses(this.rootHints.map(h => h.address)) as IPAddress[]);
    this.secondaries = new SecondaryZoneRefresher(host, (name, force) => { void this.refreshSecondary(name, force); }, this.secondaryObserver);
  }

  isRunning(): boolean { return this.running; }

  getTsigKeyring(): TsigKeyring { return this.keyring; }

  start(identity: ListenerIdentity = {}): void {
    if (this.running) return;
    const processName = identity.processName ?? 'dns';
    this.statistics.restart();
    this.rateLimiter.reset();
    for (const name of this.settings.keys()) this.statistics.trackZone(name);
    bindDnsUdpServer(this.host, this.handleUdp, DNS_PORT, processName, undefined, undefined, { pid: identity.pid, service: identity.service }, this.serviceObserver);
    bindDnsTcpServer(this.host, this.handleTcp, DNS_PORT, { processName, pid: identity.pid, service: identity.service, observer: this.serviceObserver, onConnection: () => this.statistics.add('QueryStatistics', 'TcpClientConnections') });
    this.running = true;
  }

  stop(): void {
    if (!this.running) return;
    unbindDnsUdpServer(this.host, DNS_PORT);
    unbindDnsTcpServer(this.host, DNS_PORT);
    this.running = false;
  }

  tick(): void {
    const at = this.now();
    if (this.scavengingEnabled && at >= (this.lastScavengeMs ?? this.startedAtMs) + this.scavengingIntervalSeconds * 1000) {
      this.scavengeAll();
    }
    for (const [name, settings] of this.settings) {
      if (settings.type !== 'Secondary') continue;
      const zone = this.store.getZone(name);
      if (zone && settings.lastTransferMs !== null
        && at - settings.lastTransferMs >= zone.soa.data.expire * 1000) {
        this.store.removeZone(name);
        this.secondaries.discard(name);
        settings.expired = true;
        settings.nextRefreshMs = at;
      }
      if (settings.nextRefreshMs !== null && at >= settings.nextRefreshMs) {
        settings.nextRefreshMs = null;
        void this.refreshSecondary(name, false);
      }
    }
  }

  private readonly handleUdp: DnsDatagramHandler = (query, source, port, raw, destination) => {
    const served = this.answer(query, 'udp', { source, destination }, raw);
    if (served.reply === null) return null;
    const reply = datagramReply(served.reply);
    if (served.imputedName === undefined || reply instanceof Promise) return reply;
    return this.limitRate(query, reply, served.imputedName, { source, port, destination });
  };

  private readonly handleTcp: DnsStreamHandler = (query, source, _port, raw, destination) =>
    this.answer(query, 'tcp', { source, destination }, raw).reply;

  private answer(query: DnsMessage, transport: 'udp' | 'tcp', peer: Peer, raw?: Uint8Array): Served {
    const served = this.respond(query, transport, peer, raw);
    if (served.reply === null || Array.isArray(served.reply)) return served;
    const finish = (message: DnsMessage): DnsMessage => {
      this.countZoneQuery(query, message);
      return this.limitAddressRecords(message);
    };
    return { ...served, reply: served.reply instanceof Promise ? served.reply.then(finish) : finish(served.reply) };
  }

  private limitRate(query: DnsMessage, response: DnsMessage, imputedName: string, requestor: UdpRequestor): DnsMessage | null {
    const settings = this.responseRateLimiting;
    if (settings.mode === 'Disable' || requestor.source === undefined || query.flags.opcode !== DnsOpcode.QUERY) return response;
    if (this.policies.decide(null, 'RrlException', this.policyFacts(query, 'udp', requestor)) !== null) return response;
    const verdict = this.rateLimiter.judge({ source: requestor.source, imputedName, error: RATE_ERROR_CODES.has(response.flags.rcode) }, settings);
    if (settings.mode === 'LogOnly') {
      this.logRateVerdict(verdict, query, response, requestor);
      return response;
    }
    const question = query.questions[0];
    const zone = question === undefined ? null : this.store.findZone(normalizeDnsName(question.qname));
    countRateVerdict(this.statistics, verdict, zone?.origin ?? null);
    switch (verdict) {
      case 'drop': return null;
      case 'truncate': return truncateForUdp(response, 0);
      case 'send':
      case 'leak': return response;
    }
  }

  private logRateVerdict(verdict: RateVerdict, query: DnsMessage, response: DnsMessage, requestor: UdpRequestor): void {
    if (verdict === 'send' || this.analytic === null) return;
    const event = RATE_ANALYTIC_EVENTS[verdict];
    const packet = encodeDnsMessage(response);
    this.analytic({
      id: event.id,
      name: event.name,
      fields: {
        InterfaceIP: requestor.destination?.toString() ?? '',
        Destination: requestor.source?.toString() ?? '',
        QNAME: `${normalizeDnsName(query.questions[0]?.qname ?? '')}.`,
        QTYPE: String(query.questions[0]?.qtype ?? 0),
        XID: String(query.id),
        RCODE: String(response.flags.rcode),
        Port: String(requestor.port ?? 0),
        BufferSize: String(packet.length),
        PacketData: Array.from(packet, byte => byte.toString(16).padStart(2, '0')).join(''),
      },
    });
  }

  private countZoneQuery(query: DnsMessage, response: DnsMessage): void {
    const question = query.questions[0];
    if (query.flags.opcode !== DnsOpcode.QUERY || query.questions.length !== 1 || isTransferQuery(query)) return;
    const zone = this.store.findZone(normalizeDnsName(question.qname));
    if (zone === null) return;
    const { rcode } = response.flags;
    const outcome: ZoneQueryOutcome = rcode === DnsRcode.NXDOMAIN ? 'nameError' : rcode === DnsRcode.SERVFAIL ? 'failure' : 'answered';
    this.statistics.zoneQuery(zone.origin, zoneRecordType(question.qtype), outcome);
  }

  private limitAddressRecords(message: DnsMessage): DnsMessage {
    const limit = this.parameters.count('AddressAnswerLimit', 0);
    if (limit <= 0) return message;
    let kept = 0;
    const answers = message.answers.filter(rr => {
      if (rr.data.type !== RRType.A && rr.data.type !== RRType.AAAA) return true;
      kept++;
      return kept <= limit;
    });
    return answers.length === message.answers.length ? message : { ...message, answers };
  }

  private respond(query: DnsMessage, transport: 'udp' | 'tcp', peer: Peer, raw?: Uint8Array): Served {
    const sourceAddress = peer.source instanceof IPAddress ? peer.source.toString() : null;
    if (isNotify(query)) return { reply: this.handleNotify(query, sourceAddress) };
    if (isUpdateMessage(query)) return { reply: this.handleUpdate(query, raw) };
    const facts = this.policyFacts(query, transport, peer);
    if (isTransferQuery(query)) return { reply: this.handleTransfer(query, transport, sourceAddress, facts) };
    const governance = this.governedByQueryPolicy(query, facts);
    if (governance.served !== null) return governance.served;
    const { message: response, imputedName } = this.authoritative.respond(query, governance.records ?? undefined);
    const globalName = this.answerFromGlobalNames(query, response);
    const question = query.questions[0];
    if (globalName !== null) return { reply: globalName, imputedName: normalizeDnsName(question.qname) };
    const outsideAuthority = !response.flags.aa && response.flags.rcode === DnsRcode.REFUSED;
    const unloaded = outsideAuthority && question ? this.unloadedSecondaryFor(question.qname) : null;
    if (unloaded !== null) {
      return { reply: { ...response, flags: { ...response.flags, rcode: DnsRcode.SERVFAIL } }, imputedName: unloaded };
    }
    if (outsideAuthority && question && query.flags.rd) {
      const governance = this.governedByRecursionPolicy(query, facts);
      if (governance.served !== null) return governance.served;
      if (this.recursionEnabledIn(governance.scope)) {
        const resolvers = this.resolversFor(question.qname, governance.scope);
        if (resolvers.length > 0) return { reply: this.recurse(query, resolvers) };
      }
    }
    return { reply: response, imputedName };
  }

  private policyFacts(query: DnsMessage, transport: 'udp' | 'tcp', peer: Peer): PolicyFacts {
    const question = query.questions[0];
    const wall = ZonedDate.in(this.now(), this.timeZone());
    const address = peer.source ?? peer.destination;
    return {
      queryName: question === undefined ? null : normalizeDnsName(question.qname),
      queryType: question === undefined ? null : question.qtype,
      transport: transport === 'tcp' ? 'TCP' : 'UDP',
      internetProtocol: address === undefined ? null : address instanceof IPv6Address ? 'IPv6' : 'IPv4',
      minuteOfDay: minuteOfDay(wall),
      source: peer.source,
      destination: peer.destination,
    };
  }

  private governedByQueryPolicy(query: DnsMessage, facts: PolicyFacts): QueryGovernance {
    const ungoverned: QueryGovernance = { served: null, records: null };
    if (query.flags.opcode !== DnsOpcode.QUERY || query.questions.length !== 1) return ungoverned;
    const zone = this.store.findZone(query.questions[0].qname);
    const decision = this.policies.decide(null, 'QueryProcessing', facts)
      ?? (zone === null ? null : this.policies.decide(zone.origin, 'QueryProcessing', facts));
    if (decision === null) return ungoverned;
    if (decision.action !== 'ALLOW' || zone === null) return { served: this.servedByPolicy(query, decision.action), records: null };
    const chosen = this.policies.nextScope(zone.origin, 'QueryProcessing', decision.name);
    return { served: null, records: chosen === null ? null : this.recordsOfScope(zone, chosen) };
  }

  private recordsOfScope(zone: Zone, scope: string): Zone | null {
    const records = this.zoneScopes.recordsOf(zone.origin, scope);
    records?.updateSoa(zone.soa);
    return records;
  }

  private governedByRecursionPolicy(query: DnsMessage, facts: PolicyFacts): RecursionGovernance {
    const question = query.questions[0];
    const ungoverned: RecursionGovernance = { served: null, scope: DEFAULT_RECURSION_SCOPE };
    if (this.cache.lookup(question.qname, question.qtype).kind !== 'miss') return ungoverned;
    const decision = this.policies.decide(null, 'Recursion', facts);
    if (decision === null) return ungoverned;
    if (decision.action !== 'ALLOW') return { served: this.servedByPolicy(query, decision.action), scope: DEFAULT_RECURSION_SCOPE };
    return { served: null, scope: this.policies.nextScope(null, 'Recursion', decision.name) ?? DEFAULT_RECURSION_SCOPE };
  }

  private recursionEnabledIn(scopeName: string): boolean {
    return isDefaultRecursionScope(scopeName) ? this.parameters.recursionEnabled() : this.recursionScopes.find(scopeName)?.enableRecursion ?? false;
  }

  private servedByPolicy(query: DnsMessage, action: PolicyAction): Served | null {
    if (action === 'ALLOW') return null;
    return action === 'DENY' ? { reply: this.authoritative.refuse(query), imputedName: '' } : { reply: null };
  }

  private unloadedSecondaryFor(qname: string): string | null {
    const name = normalizeDnsName(qname);
    for (const [zone, settings] of this.settings) {
      if (settings.type === 'Secondary' && !this.store.getZone(zone) && isUnder(name, zone)) return zone;
    }
    return null;
  }

  private resolversFor(qname: string, scopeName = DEFAULT_RECURSION_SCOPE): ResolutionAttempt[] {
    const name = normalizeDnsName(qname);
    let best: string | null = null;
    for (const zone of this.conditional.keys()) {
      if (this.pausedForwarders.has(zone)) continue;
      if (isUnder(name, zone) && (best === null || zone.length > best.length)) best = zone;
    }
    if (best !== null) return [{ resolver: this.conditional.get(best)!.resolver }];
    const scope = isDefaultRecursionScope(scopeName) ? null : this.recursionScopes.find(scopeName);
    const entries = this.ordered(scope === null ? this.forwarders() : this.scopeEntries(scope));
    const attempts: ResolutionAttempt[] = entries.map(entry => ({
      resolver: entry.resolver,
      report: (elapsedMs, succeeded) => {
        if (succeeded) {
          entry.failures = 0;
          entry.averageMs = entry.averageMs === null ? elapsedMs : (entry.averageMs + elapsedMs) / 2;
        } else {
          entry.failures++;
        }
      },
    }));
    const rootHints = scope === null ? this.parameters.usesRootHints() : entries.length === 0;
    if (rootHints && this.rootResolver) attempts.push({ resolver: this.rootResolver });
    return attempts;
  }

  private forwarders(): ForwarderEntry[] {
    return this.defaultForwarders.of(this.parameters.forwarders(), this.parameters.forwardingTimeoutSeconds());
  }

  private scopeEntries(scope: RecursionScopeView): ForwarderEntry[] {
    const key = scope.name.trim().toLowerCase();
    const pool = this.scopeForwarders.get(key) ?? new ForwarderPool((address, timeoutSeconds) => this.forwardingResolver([address], timeoutSeconds));
    this.scopeForwarders.set(key, pool);
    return pool.of(scope.forwarders, this.parameters.forwardingTimeoutSeconds());
  }

  private ordered(entries: ForwarderEntry[]): ForwarderEntry[] {
    if (!this.parameters.reorderingEnabled()) return entries;
    return [...entries].sort((a, b) => a.failures - b.failures || (a.averageMs ?? Infinity) - (b.averageMs ?? Infinity));
  }

  private handleTransfer(query: DnsMessage, transport: 'udp' | 'tcp', source: string | null, facts: PolicyFacts): DnsMessage | DnsMessage[] | null {
    const qname = normalizeDnsName(query.questions[0].qname);
    const kind: ZoneTransferKind = query.questions[0].qtype === RRType.IXFR ? 'IXFR' : 'AXFR';
    this.countTransferRequest(qname, kind, transport);
    const decision = this.policies.decide(null, 'ZoneTransfer', facts) ?? (this.store.getZone(qname) === null ? null : this.policies.decide(qname, 'ZoneTransfer', facts));
    if (decision !== null) return decision.action === 'DENY' ? this.refuseTransferRequest(query, 'RefuseSecurity') : null;
    if (transport === 'udp') return this.refuseTransferRequest(query, null);
    const settings = this.settings.get(qname);
    const zone = this.store.getZone(qname);
    const refusal = this.transferRefusal(settings, zone, source);
    if (refusal !== null) return this.refuseTransferRequest(query, refusal);
    const served = serveZoneTransfer(this.store, query);
    if (served === null) return this.refuseTransferRequest(query, 'RefuseNotAuth');
    this.statistics.add('MasterStatistics', kind === 'AXFR' ? 'AxfrSuccess' : 'IxfrTcpSuccess');
    if (kind === 'IXFR') this.statistics.add('MasterStatistics', 'IxfrAxfr');
    if (this.statistics.hasZone(qname)) this.statistics.zoneTransfer(qname, kind, 'successSent');
    return served;
  }

  private countTransferRequest(zoneName: string, kind: ZoneTransferKind, transport: 'udp' | 'tcp'): void {
    this.statistics.add('MasterStatistics', 'Request');
    this.statistics.add('MasterStatistics', kind === 'AXFR' ? 'AxfrRequest' : 'IxfrRequest');
    if (kind === 'IXFR') this.statistics.add('MasterStatistics', transport === 'udp' ? 'IxfrUdpRequest' : 'IxfrTcpRequest');
    if (this.statistics.hasZone(zoneName)) this.statistics.zoneTransfer(zoneName, kind, 'requestReceived');
  }

  private refuseTransferRequest(query: DnsMessage, reason: MasterRefusal | null): DnsMessage {
    this.statistics.add('MasterStatistics', 'Refused');
    if (reason !== null) this.statistics.add('MasterStatistics', reason);
    return refuseTransfer(query);
  }

  private transferRefusal(settings: ZoneSettings | undefined, zone: Zone | null, source: string | null): MasterRefusal | null {
    if (!settings || !zone || this.store.isPaused(zone.origin)) return 'RefuseNotAuth';
    if (settings.transfer === 'NoTransfer') return 'RefuseShutdown';
    if (source === null) return 'RefuseSecurity';
    switch (settings.transfer) {
      case 'TransferAnyServer': return null;
      case 'TransferToSecureServers': return settings.secondaryServers.includes(source) ? null : 'RefuseSecurity';
      case 'TransferToZoneNameServer': return this.nameServerAddresses(zone).includes(source) ? null : 'RefuseSecurity';
      default: return 'RefuseShutdown';
    }
  }

  private nameServerAddresses(zone: Zone): string[] {
    const addresses: string[] = [];
    for (const ns of zone.getRRSet(zone.origin, RRType.NS) ?? []) {
      const target = normalizeDnsName((ns.data as NsRecordData).nsdname);
      for (const a of this.store.findZone(target)?.getRRSet(target, RRType.A) ?? []) {
        addresses.push((a.data as ARecordData).address.toString());
      }
    }
    return addresses;
  }

  private localAddresses(): string[] {
    return this.host.getPorts().map(port => port.getIPAddress()?.toString()).filter((a): a is string => !!a);
  }

  private handleNotify(query: DnsMessage, source: string | null): DnsMessage {
    const ack = makeNotifyAck(query);
    const name = normalizeDnsName(query.questions[0]?.qname ?? '');
    const settings = this.settings.get(name);
    const fromMaster = settings?.type === 'Secondary' && source !== null && settings.masters.includes(source);
    countNotifyReceived(this.statistics, {
      wellFormed: query.questions.length === 1,
      zoneType: settings?.type ?? null,
      fromMaster,
      localSerial: this.store.getZone(name)?.soa.data.serial ?? null,
      announcedSerial: (query.answers.find(record => record.data.type === RRType.SOA)?.data as SoaRecordData | undefined)?.serial ?? null,
    });
    if (!fromMaster) return { ...ack, flags: { ...ack.flags, rcode: DnsRcode.REFUSED } };
    void this.refreshSecondary(name, false);
    return ack;
  }

  private handleUpdate(query: DnsMessage, raw?: Uint8Array): DnsMessage {
    const facts: UpdateFacts = { zone: null, signed: false, verified: false, refusal: null, empty: false, changed: false };
    const response = this.applyUpdate(query, raw, facts);
    countUpdate(this.statistics, response.flags.rcode, facts);
    return response;
  }

  private applyUpdate(query: DnsMessage, raw: Uint8Array | undefined, facts: UpdateFacts): DnsMessage {
    const now = Math.floor(simulationNowMs() / 1000);
    const request = parseOrFormerr(query);
    const mode = request ? this.dynamicUpdateMode(request.zone) : 'NonsecureAndSecure';
    const auth = authorizeUpdate(raw, mode === 'Secure' ? 'secure' : 'none', this.keyring, now);
    facts.zone = request ? normalizeDnsName(request.zone) : null;
    facts.empty = request !== null && request.updates.length === 0;
    facts.verified = auth.key !== null;
    facts.signed = auth.key !== null || auth.failure !== null;
    if (mode === 'None' || !this.parameters.flag('AllowUpdate', true)) {
      return signIfKeyed(updateResponse(query, DnsRcode.REFUSED), auth, now);
    }
    const reply = (rcode: number): DnsMessage =>
      signIfKeyed(updateResponse(query, rcode), auth, now);

    if (auth.rcode !== DnsRcode.NOERROR) {
      if (mode === 'Secure' && !facts.signed) facts.refusal = 'RefusedNonSecure';
      return reply(auth.rcode);
    }
    if (!request) return reply(DnsRcode.FORMERR);
    if (auth.key === null && request.updates.length > (this.parameters.count('MaxResourceRecordsInNonSecureUpdate', DEFAULT_NON_SECURE_UPDATE_RECORDS) || DEFAULT_NON_SECURE_UPDATE_RECORDS)) {
      return reply(DnsRcode.REFUSED);
    }

    const zone = this.store.getZone(request.zone);
    if (!zone || this.store.isPaused(zone.origin)) return reply(DnsUpdateRcode.NOTAUTH);

    const verdict = evaluateUpdate(zone, request);
    if (verdict.rcode !== DnsRcode.NOERROR) return reply(verdict.rcode);

    const owner = auth.key?.name ?? null;
    if (owner !== null) {
      const foreign = verdict.applied.removals.some(rr => {
        const key = recordKey(rr);
        return this.owners.get(key) !== owner && !this.updatableByAny.has(key);
      });
      if (foreign) {
        facts.refusal = 'RefusedAccessDenied';
        return reply(DnsRcode.REFUSED);
      }
    }
    if (verdict.applied.additions.some(rr => this.collidesWithGlobalNames(zone.origin, rr.name))) return reply(DnsRcode.REFUSED);
    for (const rr of verdict.applied.removals) this.deleteRecord(zone, rr);
    for (const rr of verdict.applied.additions) {
      zone.addRecord(rr);
      this.claimDynamic(zone, rr, owner);
    }
    for (const rr of verdict.applied.refreshed) this.claimDynamic(zone, rr, owner);
    if (verdict.applied.soa) zone.updateSoa(verdict.applied.soa);
    if (verdict.applied.removals.length > 0 || verdict.applied.additions.length > 0 || verdict.applied.soa) {
      facts.changed = true;
      this.zoneChanged(zone);
    }
    return reply(DnsRcode.NOERROR);
  }

  private answerFromGlobalNames(query: DnsMessage, local: DnsMessage): DnsMessage | Promise<DnsMessage> | null {
    const question = query.questions[0];
    const settings = this.parameters.globalNames();
    if (!settings.enabled || this.store.getZone(GLOBAL_NAMES_ZONE) === null || question === undefined || query.questions.length !== 1) return null;
    if (local.flags.rcode === DnsRcode.FORMERR || local.flags.rcode === DnsRcode.NOTIMP) return null;
    const label = normalizeDnsName(question.qname);
    if (label === '' || label.includes('.')) return null;
    const owner = `${label}.${GLOBAL_NAMES_ZONE}`;
    const hosted = this.store.answer({ ...question, qname: owner });
    if (hosted.rcode !== DnsRcode.NOERROR || hosted.answers.length === 0) return null;
    const answeredLocally = local.flags.aa && local.flags.rcode === DnsRcode.NOERROR && local.answers.length > 0;
    if (settings.queryLocalZonesFirst && answeredLocally) return null;
    const answers = hosted.answers.map(rr => (normalizeDnsName(rr.name) === owner ? { ...rr, name: question.qname } : rr));
    return this.completeGlobalName(query, answers);
  }

  private completeGlobalName(query: DnsMessage, answers: readonly ResourceRecord<ResourceRecordData>[]): DnsMessage | Promise<DnsMessage> {
    const question = query.questions[0];
    const reply = (records: readonly ResourceRecord<ResourceRecordData>[], authoritative: boolean): DnsMessage => ({
      id: query.id,
      flags: {
        qr: true, opcode: DnsOpcode.QUERY, aa: authoritative, tc: false, rd: query.flags.rd,
        ra: this.parameters.recursionEnabled(), ad: false, cd: false, rcode: DnsRcode.NOERROR,
      },
      questions: [question],
      answers: records,
      authorities: [],
      additionals: findOpt(query) === null ? [] : [makeOptRecord(DEFAULT_EDNS_PAYLOAD_SIZE)],
    });
    const tail = answers[answers.length - 1];
    if (tail.data.type !== RRType.CNAME || question.qtype === RRType.CNAME) return reply(answers, true);
    const target = { ...query, questions: [{ ...question, qname: (tail.data as CnameRecordData).cname }] };
    const hostedTarget = this.authoritative.answer(target);
    if (hostedTarget.flags.aa) return reply([...answers, ...hostedTarget.answers], true);
    if (query.flags.rd && this.parameters.recursionEnabled()) {
      const resolvers = this.resolversFor(target.questions[0].qname);
      if (resolvers.length > 0) return this.recurse(target, resolvers).then(resolved => reply([...answers, ...resolved.answers], false));
    }
    return reply(answers, true);
  }

  private collidesWithGlobalNames(zoneOrigin: string, name: string): boolean {
    const settings = this.parameters.globalNames();
    const globalNames = this.store.getZone(GLOBAL_NAMES_ZONE);
    if (!settings.enabled || !settings.blockUpdates || globalNames === null || zoneOrigin === GLOBAL_NAMES_ZONE) return false;
    const relative = relativeTo(normalizeDnsName(name), zoneOrigin);
    return relative !== null && globalNames.hasName(`${relative}.${GLOBAL_NAMES_ZONE}`);
  }

  getGlobalNames(): DnsGlobalNames { return this.parameters.globalNames(); }

  setGlobalNames(changes: Partial<DnsGlobalNames>): DnsOpResult {
    this.parameters.setGlobalNames(changes);
    return { ok: true, message: '' };
  }

  private async recurse(query: DnsMessage, attempts: readonly ResolutionAttempt[]): Promise<DnsMessage> {
    const question = query.questions[0];
    const options = recursiveResolveOptions(query);
    this.statistics.add('RecursionStatistics', 'QueriesRecursed');
    this.statistics.add('RecursionStatistics', 'OriginalQuestionRecursed');
    this.statistics.add('RecursionStatistics', 'TotalQuestionsRecursed');
    let result = await this.attempt(attempts[0], question.qname, question.qtype, options);
    for (const next of attempts.slice(1)) {
      if (result.status !== 'SERVFAIL') break;
      result = await this.attempt(next, question.qname, question.qtype, options);
    }
    const response = buildRecursiveResponse(query, result);
    if (response.flags.rcode === DnsRcode.SERVFAIL) this.statistics.add('RecursionStatistics', 'ServerFailure');
    return response;
  }

  private async attempt(
    attempt: ResolutionAttempt, qname: string, qtype: number,
    options: { readonly checkingDisabled?: boolean } = {},
  ): Promise<ResolutionResult> {
    const started = performance.now();
    const result = await attempt.resolver.resolve(qname, qtype, options);
    countValidation(this.statistics, result);
    attempt.report?.(performance.now() - started, result.status !== 'SERVFAIL');
    return result;
  }

  private deleteRecord(zone: Zone, rr: ResourceRecord<ResourceRecordData>): void {
    zone.removeRecord(rr);
    const key = this.bookkeepingKey(zone, rr);
    this.timestamps.delete(key);
    this.owners.delete(key);
    this.updatableByAny.delete(key);
  }

  private stamp(zone: Zone, rr: ResourceRecord<ResourceRecordData>): void {
    this.timestamps.set(this.bookkeepingKey(zone, rr), recordTimestampOf(this.now()));
  }

  private claimDynamic(zone: Zone, rr: ResourceRecord<ResourceRecordData>, owner: string | null): void {
    const key = this.bookkeepingKey(zone, rr);
    if (owner !== null) this.owners.set(key, owner);
    const noRefreshMs = (this.aging.get(zone.origin)?.noRefreshSeconds ?? this.scavengeNoRefreshSeconds) * 1000;
    const stamped = this.timestamps.get(key);
    if (stamped === undefined || this.now() >= stamped + noRefreshMs) this.stamp(zone, rr);
  }

  onZoneChanged: ((zoneName: string) => void) | null = null;

  private zoneChanged(zone: Zone): void {
    bumpSerial(zone);
    this.persist(zone);
    this.notifyPeers(zone);
    this.onZoneChanged?.(zone.origin);
  }

  private persist(zone: Zone): void {
    const settings = this.settings.get(zone.origin);
    if (settings && !settings.dsIntegrated && this.zoneFiles) this.zoneFiles.write(settings.zoneFile, renderZoneFile(zone));
  }

  private notifyPeers(zone: Zone): void {
    const settings = this.settings.get(zone.origin);
    if (!settings || settings.type === 'Forwarder' || settings.notify === 'NoNotify') return;
    const own = this.localAddresses();
    const wanted = settings.notify === 'NotifyServers' ? settings.notifyServers : this.nameServerAddresses(zone);
    const targets = wanted
      .filter(address => !own.includes(address) && !settings.masters.includes(address))
      .map(address => IPAddress.tryParse(address))
      .filter((ip): ip is IPAddress => ip !== null)
      .map((address) => ({ address }));
    notifyZoneTargets(this.host, zone, targets, this.notifyObserver);
  }

  private async refreshSecondary(name: string, force: boolean): Promise<boolean> {
    const settings = this.settings.get(name);
    if (settings?.type !== 'Secondary' || !this.running) return false;
    const masters = parseAddresses(settings.masters);
    if (typeof masters === 'string') return false;
    const serialBefore = this.store.getZone(name)?.soa.data.serial;
    const outcome = await this.secondaries.refresh(this.store, name, masters, force);
    if (outcome.deferred) return false;
    this.statistics.add('PrivateStatistics', 'ZoneLoadInit');
    if (!this.settings.has(name)) {
      this.store.removeZone(name);
      return false;
    }
    const at = this.now();
    const zone = this.store.getZone(name);
    if (outcome.succeeded) {
      settings.lastTransferMs = at;
      settings.expired = false;
      if (zone) {
        this.persist(zone);
        if (zone.soa.data.serial !== serialBefore) this.notifyPeers(zone);
        settings.nextRefreshMs = at + zone.soa.data.refresh * 1000;
      }
    } else {
      settings.nextRefreshMs = at + (zone ? zone.soa.data.retry : UNLOADED_RETRY_SECONDS) * 1000;
    }
    return outcome.succeeded;
  }

  setForwarders(addresses: readonly string[]): DnsOpResult {
    const parsed = parseAddresses(addresses);
    if (typeof parsed === 'string') return { ok: false, message: parsed };
    this.parameters.setForwarders(addresses);
    return { ok: true, message: '' };
  }

  addForwarders(addresses: readonly string[]): DnsOpResult {
    return this.setForwarders([...this.getForwarders(), ...addresses.filter(a => !this.getForwarders().includes(a))]);
  }

  removeForwarders(addresses: readonly string[]): DnsOpResult {
    const missing = addresses.find(a => !this.getForwarders().includes(a));
    if (missing !== undefined) return { ok: false, message: `"${missing}" is not a configured forwarder.` };
    return this.setForwarders(this.getForwarders().filter(a => !addresses.includes(a)));
  }

  setForwarderTimeout(seconds: number): DnsOpResult {
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 15) {
      return { ok: false, message: 'The forwarder timeout must be between 1 and 15 seconds.' };
    }
    this.parameters.setForwardingTimeoutSeconds(seconds);
    return { ok: true, message: '' };
  }

  setEnableReordering(enabled: boolean): DnsOpResult {
    this.parameters.setReorderingEnabled(enabled);
    return { ok: true, message: '' };
  }

  private ednsProbing(): RecursiveResolverEdnsOptions {
    return { probes: () => this.parameters.ednsSettings().enableProbes, payloadSize: WINDOWS_EDNS_PAYLOAD_SIZE, support: this.ednsSupport };
  }

  private forwardingResolver(addresses: readonly IPAddress[], timeoutSeconds = this.parameters.forwardingTimeoutSeconds()): RecursiveResolver {
    return new RecursiveResolver(this.host, addresses, this.cache, { timeoutMs: timeoutSeconds * 1000, forwardRecursively: true, dnssec: { anchors: this.trustAnchors, now: () => Math.floor(this.now() / 1000) }, edns: this.ednsProbing(), observer: this.forwardingObserver });
  }

  private resolverOver(addresses: readonly IPAddress[], timeoutSeconds = this.parameters.forwardingTimeoutSeconds()): RecursiveResolver {
    return new RecursiveResolver(this.host, addresses, this.cache, { timeoutMs: timeoutSeconds * 1000, dnssec: { anchors: this.trustAnchors, now: () => Math.floor(this.now() / 1000) }, edns: this.ednsProbing(), observer: this.iterationObserver });
  }

  getForwarders(): string[] { return this.parameters.forwarders(); }

  getForwarderInfo(): DnsForwarderInfo {
    return {
      addresses: this.getForwarders(), useRootHint: this.parameters.usesRootHints(), timeoutSeconds: this.parameters.forwardingTimeoutSeconds(),
      enableReordering: this.parameters.reorderingEnabled(),
    };
  }

  setUseRootHint(enabled: boolean): DnsOpResult {
    this.parameters.setUsesRootHints(enabled);
    return { ok: true, message: '' };
  }

  getRootHints(): DnsRootHintInfo[] { return this.rootHints.map(h => ({ ...h })); }

  private rootHintsChanged(): void {
    const parsed = parseAddresses([...new Set(this.rootHints.map(h => h.address))]);
    this.rootResolver = typeof parsed !== 'string' && parsed.length > 0 ? this.resolverOver(parsed) : null;
    this.persistRootHints();
  }

  private persistRootHints(): void {
    this.zoneFiles?.write('cache.dns', renderRootHintsFile(this.rootHints));
  }

  private hintName(name: string): string {
    const lower = name.toLowerCase();
    return lower.endsWith('.') ? lower : `${lower}.`;
  }

  addRootHint(nameServer: string, address: string): DnsOpResult {
    const name = this.hintName(nameServer);
    if (!ZONE_NAME.test(name.slice(0, -1))) return { ok: false, message: `"${nameServer}" is not a valid name server name.` };
    const parsed = parseAddresses([address]);
    if (typeof parsed === 'string') return { ok: false, message: parsed };
    if (this.rootHints.some(h => h.name === name && h.address === address)) {
      return { ok: false, message: `The root hint "${nameServer}" ${address} already exists.` };
    }
    this.rootHints.push({ name, address });
    this.rootHintsChanged();
    return { ok: true, message: '' };
  }

  removeRootHint(nameServer: string, address?: string): DnsOpResult {
    const name = this.hintName(nameServer);
    const kept = this.rootHints.filter(h => !(h.name === name && (address === undefined || h.address === address)));
    if (kept.length === this.rootHints.length) return { ok: false, message: `Cannot find the root hint "${nameServer}"${address ? ` ${address}` : ''}.` };
    this.rootHints = kept;
    this.rootHintsChanged();
    return { ok: true, message: '' };
  }

  setRootHint(nameServer: string, addresses: readonly string[]): DnsOpResult {
    const name = this.hintName(nameServer);
    if (!this.rootHints.some(h => h.name === name)) return { ok: false, message: `Cannot find the root hint "${nameServer}".` };
    const parsed = parseAddresses(addresses);
    if (typeof parsed === 'string') return { ok: false, message: parsed };
    if (addresses.length === 0) return { ok: false, message: 'A root hint needs at least one IP address.' };
    this.rootHints = [...this.rootHints.filter(h => h.name !== name), ...addresses.map(address => ({ name, address }))];
    this.rootHintsChanged();
    return { ok: true, message: '' };
  }

  importRootHints(): DnsOpResult {
    const sources = parseAddresses([...new Set([...this.rootHints.map(h => h.address), ...this.getForwarders()])]);
    if (typeof sources === 'string' || sources.length === 0) return { ok: false, message: 'No server is known to import root hints from.' };
    void this.fetchRootHints(sources);
    return { ok: true, message: '' };
  }

  private async fetchRootHints(sources: readonly IPAddress[]): Promise<void> {
    const resolver = new RecursiveResolver(this.host, sources, new DnsCache(this.now), { timeoutMs: 2000 });
    const roots = await resolver.resolve('.', RRType.NS);
    const names = roots.answers.filter(rr => rr.data.type === RRType.NS).map(rr => (rr.data as NsRecordData).nsdname);
    const fetched: RootHint[] = [];
    for (const name of names) {
      const answer = await resolver.resolve(name, RRType.A);
      for (const rr of answer.answers) {
        if (rr.data.type === RRType.A) fetched.push({ name: this.hintName(name), address: (rr.data as ARecordData).address.toString() });
      }
    }
    if (fetched.length === 0) return;
    this.rootHints = fetched;
    this.rootHintsChanged();
  }

  private agingOf(origin: string): ZoneAging {
    let aging = this.aging.get(origin);
    if (!aging) {
      aging = {
        enabled: false, noRefreshSeconds: this.scavengeNoRefreshSeconds, refreshSeconds: this.scavengeRefreshSeconds,
        availableAtMs: null, scavengeServers: [],
      };
      this.aging.set(origin, aging);
    }
    return aging;
  }

  setZoneAging(
    name: string,
    changes: { aging?: boolean; noRefreshSeconds?: number; refreshSeconds?: number; scavengeServers?: string[] },
  ): DnsOpResult {
    const origin = normalizeDnsName(name);
    const settings = this.settings.get(origin);
    if (settings?.type !== 'Primary') return { ok: false, message: `Aging applies to primary zones: "${name}" is not one on this server.` };
    for (const seconds of [changes.noRefreshSeconds, changes.refreshSeconds]) {
      if (seconds !== undefined && (!Number.isFinite(seconds) || seconds < 3600)) {
        return { ok: false, message: 'An aging interval must be at least one hour.' };
      }
    }
    const servers = changes.scavengeServers ? parseAddresses(changes.scavengeServers) : [];
    if (typeof servers === 'string') return { ok: false, message: servers };
    const aging = this.agingOf(origin);
    if (changes.noRefreshSeconds !== undefined) aging.noRefreshSeconds = changes.noRefreshSeconds;
    if (changes.refreshSeconds !== undefined) aging.refreshSeconds = changes.refreshSeconds;
    if (changes.scavengeServers) aging.scavengeServers = [...changes.scavengeServers];
    if (changes.aging !== undefined && changes.aging !== aging.enabled) {
      aging.enabled = changes.aging;
      aging.availableAtMs = changes.aging ? this.now() + (aging.noRefreshSeconds + aging.refreshSeconds) * 1000 : null;
    }
    return { ok: true, message: '' };
  }

  getZoneAging(name: string): DnsZoneAgingInfo | null {
    const origin = normalizeDnsName(name);
    if (this.settings.get(origin)?.type !== 'Primary') return null;
    const aging = this.agingOf(origin);
    return {
      name: origin, agingEnabled: aging.enabled, noRefreshSeconds: aging.noRefreshSeconds,
      refreshSeconds: aging.refreshSeconds, availableForScavengeMs: aging.availableAtMs, scavengeServers: [...aging.scavengeServers],
    };
  }

  setScavenging(changes: {
    enabled?: boolean; intervalSeconds?: number; noRefreshSeconds?: number; refreshSeconds?: number;
    lastScavengeMs?: number; applyOnAllZones?: boolean;
  }): DnsOpResult {
    for (const seconds of [changes.intervalSeconds, changes.noRefreshSeconds, changes.refreshSeconds]) {
      if (seconds !== undefined && (!Number.isFinite(seconds) || seconds < 3600)) {
        return { ok: false, message: 'A scavenging interval must be at least one hour.' };
      }
    }
    if (changes.enabled !== undefined) this.scavengingEnabled = changes.enabled;
    if (changes.intervalSeconds !== undefined) this.scavengingIntervalSeconds = changes.intervalSeconds;
    if (changes.noRefreshSeconds !== undefined) this.scavengeNoRefreshSeconds = changes.noRefreshSeconds;
    if (changes.refreshSeconds !== undefined) this.scavengeRefreshSeconds = changes.refreshSeconds;
    if (changes.lastScavengeMs !== undefined) this.lastScavengeMs = changes.lastScavengeMs;
    if (changes.applyOnAllZones) {
      for (const [origin, settings] of this.settings) {
        if (settings.type !== 'Primary') continue;
        const aging = this.agingOf(origin);
        aging.noRefreshSeconds = this.scavengeNoRefreshSeconds;
        aging.refreshSeconds = this.scavengeRefreshSeconds;
      }
    }
    return { ok: true, message: '' };
  }

  getScavenging(): DnsScavengingInfo {
    return {
      scavengingEnabled: this.scavengingEnabled, intervalSeconds: this.scavengingIntervalSeconds,
      noRefreshSeconds: this.scavengeNoRefreshSeconds, refreshSeconds: this.scavengeRefreshSeconds,
      lastScavengeMs: this.lastScavengeMs,
    };
  }

  startScavenging(): number {
    return this.scavengeAll();
  }

  private scavengeAll(): number {
    const at = this.now();
    let removed = 0;
    for (const [origin, settings] of this.settings) {
      if (settings.type === 'Primary') removed += this.scavengeZone(origin, at);
    }
    this.lastScavengeMs = at;
    return removed;
  }

  private scavengeZone(origin: string, at: number): number {
    const aging = this.aging.get(origin);
    const zone = this.store.getZone(origin);
    if (!aging?.enabled || !zone || aging.availableAtMs === null || at < aging.availableAtMs) return 0;
    if (aging.scavengeServers.length > 0 && !aging.scavengeServers.some(a => this.localAddresses().includes(a))) return 0;
    const lifetimeMs = (aging.noRefreshSeconds + aging.refreshSeconds) * 1000;
    let removed = 0;
    for (const records of [zone, ...this.zoneScopes.recordsOfAll(origin)]) {
      const stale = records.allRecords().filter(rr => {
        const stamped = this.timestamps.get(this.bookkeepingKey(records, rr));
        return stamped !== undefined && at >= stamped + lifetimeMs;
      });
      for (const rr of stale) this.deleteRecord(records, rr);
      if (stale.length > 0) this.recordsChanged(records);
      removed += stale.length;
    }
    return removed;
  }

  setRecursion(enabled: boolean): DnsOpResult {
    this.parameters.setRecursionEnabled(enabled);
    return { ok: true, message: '' };
  }

  isRecursionEnabled(): boolean { return this.parameters.recursionEnabled(); }

  cacheEntries(): DnsCacheRecordView[] {
    return this.cache.entries().filter(entry => !entry.negative);
  }

  clearCache(): void { this.cache.flush(); }

  getStatistics(): ServerStatisticsSnapshot { return this.statistics.snapshot(); }

  clearStatistics(): void { this.statistics.clear(); }

  getClientSubnets(): ClientSubnetView[] { return this.clientSubnets.list(); }

  addClientSubnet(name: string, ipv4: readonly string[], ipv6: readonly string[]): DnsOpResult {
    return refusalToResult(this.clientSubnets.create(name, ipv4, ipv6));
  }

  changeClientSubnet(name: string, action: ClientSubnetAction, ipv4: readonly string[], ipv6: readonly string[]): DnsOpResult {
    return refusalToResult(this.clientSubnets.change(name, action, ipv4, ipv6));
  }

  removeClientSubnet(name: string): DnsOpResult {
    return refusalToResult(this.clientSubnets.remove(name, subnet => this.policies.referencesClientSubnet(subnet)));
  }

  getZoneStatistics(names: readonly string[], clear: boolean): DnsZoneStatisticsResult {
    const keys = names.map(name => normalizeDnsName(name));
    const missing = names.find((_name, index) => !this.settings.has(keys[index]));
    if (missing !== undefined) return { ok: false, message: zoneMissing(missing), zones: [] };
    for (const key of keys) this.statistics.trackZone(key);
    const zones = keys.map(key => this.statistics.zoneSnapshot(key) as ZoneStatisticsSnapshot);
    if (clear) for (const key of keys) this.statistics.clearZone(key);
    return { ok: true, message: '', zones };
  }

  clearZoneStatistics(names: readonly string[]): DnsOpResult {
    const { ok, message } = this.getZoneStatistics(names, true);
    return { ok, message };
  }

  getServerSettings(): DnsServerSettingEntry[] { return readServerSettings(this.parameters, this.identityOf()); }

  getDiagnostics(): DnsDiagnosticsEntry[] {
    return readDiagnostics(this.parameters);
  }

  setDiagnostics(changes: DnsDiagnosticsChanges): DnsOpResult {
    return refusalToResult(writeDiagnostics(this.parameters, changes));
  }

  setServerSettings(changes: ReadonlyMap<string, DnsServerSettingValue>): DnsOpResult {
    return refusalToResult(writeServerSettings(this.parameters, this.identityOf(), changes));
  }

  getResponseRateLimiting(): ResponseRateLimitingSettings { return { ...this.responseRateLimiting }; }

  setResponseRateLimiting(changes: ResponseRateLimitingChanges): DnsOpResult {
    const planned = planResponseRateLimiting(this.responseRateLimiting, changes);
    if (typeof planned === 'string') return refusalToResult(planned);
    this.responseRateLimiting = planned;
    return refusalToResult(null);
  }

  getRateLimitingExceptionLists(): PolicyView[] { return this.policies.list(RRL_EXCEPTION_SCOPE); }

  addRateLimitingExceptionList(spec: NewPolicy): DnsOpResult {
    return refusalToResult(this.policies.create(RRL_EXCEPTION_SCOPE, spec));
  }

  changeRateLimitingExceptionList(name: string, changes: PolicyChanges): DnsOpResult {
    return refusalToResult(this.policies.change(RRL_EXCEPTION_SCOPE, name, changes));
  }

  removeRateLimitingExceptionList(name: string): DnsOpResult {
    return refusalToResult(this.policies.remove(RRL_EXCEPTION_SCOPE, name));
  }

  getQueryResolutionPolicies(zone: string | null): DnsPolicyListResult {
    return this.listPolicies(zone, QUERY_POLICY_KINDS);
  }

  addQueryResolutionPolicy(zone: string | null, spec: NewPolicy): DnsOpResult {
    return this.createPolicy(zone, spec, QUERY_POLICY_KINDS);
  }

  changeQueryResolutionPolicy(zone: string | null, name: string, changes: PolicyChanges): DnsOpResult {
    return this.changePolicy(zone, name, changes, QUERY_POLICY_KINDS);
  }

  removeQueryResolutionPolicy(zone: string | null, name: string): DnsOpResult {
    return this.deletePolicy(zone, name, QUERY_POLICY_KINDS);
  }

  getZoneTransferPolicies(zone: string | null): DnsPolicyListResult {
    return this.listPolicies(zone, TRANSFER_POLICY_KINDS);
  }

  addZoneTransferPolicy(zone: string | null, spec: NewPolicy): DnsOpResult {
    return this.createPolicy(zone, spec, TRANSFER_POLICY_KINDS);
  }

  changeZoneTransferPolicy(zone: string | null, name: string, changes: PolicyChanges): DnsOpResult {
    return this.changePolicy(zone, name, changes, TRANSFER_POLICY_KINDS);
  }

  removeZoneTransferPolicy(zone: string | null, name: string): DnsOpResult {
    return this.deletePolicy(zone, name, TRANSFER_POLICY_KINDS);
  }

  private listPolicies(zone: string | null, kinds: readonly PolicyKind[]): DnsPolicyListResult {
    const scope = this.queryPolicyScope(zone, kinds);
    return typeof scope === 'string' ? { ok: false, message: scope, policies: [] } : { ok: true, message: '', policies: this.policies.list(scope) };
  }

  private createPolicy(zone: string | null, spec: NewPolicy, kinds: readonly PolicyKind[]): DnsOpResult {
    const scope = this.queryPolicyScope(zone, kinds);
    return typeof scope === 'string' ? { ok: false, message: scope } : refusalToResult(this.policies.create(scope, spec));
  }

  private changePolicy(zone: string | null, name: string, changes: PolicyChanges, kinds: readonly PolicyKind[]): DnsOpResult {
    const scope = this.queryPolicyScope(zone, kinds);
    return typeof scope === 'string' ? { ok: false, message: scope } : refusalToResult(this.policies.change(scope, name, changes));
  }

  private deletePolicy(zone: string | null, name: string, kinds: readonly PolicyKind[]): DnsOpResult {
    const scope = this.queryPolicyScope(zone, kinds);
    return typeof scope === 'string' ? { ok: false, message: scope } : refusalToResult(this.policies.remove(scope, name));
  }

  setPolicyEnabled(zone: string | null, name: string | null, enabled: boolean): DnsOpResult {
    const scope = this.queryPolicyScope(zone, ENABLEABLE_POLICY_KINDS);
    return typeof scope === 'string' ? { ok: false, message: scope } : refusalToResult(this.policies.setEnabled(scope, name, enabled));
  }

  private queryPolicyScope(zone: string | null, kinds: readonly PolicyKind[]): PolicyScope | string {
    if (zone === null) return { zone: null, kinds };
    const origin = normalizeDnsName(zone);
    return this.settings.has(origin) ? { zone: origin, kinds: kinds.filter(kind => kind !== 'Recursion') } : zoneMissing(zone);
  }

  private scopeExists(kind: PolicyKind, zone: string | null, scope: string): boolean {
    return kind === 'Recursion'
      ? isDefaultRecursionScope(scope) || this.recursionScopes.find(scope) !== null
      : zone !== null && (this.zoneScopes.isDefault(zone, scope) || this.zoneScopes.find(zone, scope) !== null);
  }

  getZoneScopes(zoneName: string): DnsZoneScopeListResult {
    const zone = this.store.getZone(zoneName);
    if (!zone) return { ok: false, message: zoneMissing(zoneName), scopes: [] };
    const defaultScope: ZoneScopeView = { name: zone.origin, fileName: this.settings.get(zone.origin)?.zoneFile ?? '' };
    return { ok: true, message: '', scopes: [defaultScope, ...this.zoneScopes.list(zone.origin)] };
  }

  addZoneScope(zoneName: string, name: string, loadExisting: boolean): DnsOpResult {
    const zone = this.store.getZone(zoneName);
    if (!zone) return { ok: false, message: zoneMissing(zoneName) };
    if (isReverseLookupZone(zone.origin)) return { ok: false, message: `Zone "${zoneName}" is a reverse lookup zone and cannot have zone scopes.` };
    if (zoneNameProblem(normalizeDnsName(name)) !== null) return { ok: false, message: ZONE_SCOPE_REFUSALS.invalidName };
    const refusal = this.zoneScopes.create(zone.origin, name, () => this.scopeRecords(zone, name, loadExisting));
    if (refusal === null) this.persistScope(this.zoneScopes.recordsOf(zone.origin, name)!, name);
    return refusalToResult(refusal);
  }

  removeZoneScope(zoneName: string, name: string): DnsOpResult {
    const zone = this.store.getZone(zoneName);
    if (!zone) return { ok: false, message: zoneMissing(zoneName) };
    return refusalToResult(this.zoneScopes.remove(zone.origin, name, scope => this.policies.referencesScope('QueryProcessing', zone.origin, scope)));
  }

  private scopeRecords(zone: Zone, name: string, loadExisting: boolean): Zone | string {
    if (!loadExisting) return new Zone(zone.origin, zone.soa);
    const text = this.zoneFiles?.read(zoneScopeFilePath(zone.origin, name)) ?? null;
    if (text === null) return `The zone file "${zoneScopeFilePath(zone.origin, name)}" does not exist in C:\\Windows\\System32\\dns.`;
    try {
      return parseZoneFile(text, zone.origin);
    } catch (e) {
      if (e instanceof ZoneFileError || e instanceof ZoneError) return `The zone file "${zoneScopeFilePath(zone.origin, name)}" is invalid: ${e.message}`;
      throw e;
    }
  }

  private persistScope(records: Zone, name: string): void {
    const settings = this.settings.get(records.origin);
    if (settings && !settings.dsIntegrated && this.zoneFiles) this.zoneFiles.write(zoneScopeFilePath(records.origin, name), renderZoneFile(records));
  }

  private bookkeepingKey(zone: Zone, rr: ResourceRecord<ResourceRecordData>): string {
    const scope = this.zoneScopes.nameOf(zone);
    return scope === null ? recordKey(rr) : `scope:${scope}|${recordKey(rr)}`;
  }

  private recordsChanged(zone: Zone): void {
    const scope = this.zoneScopes.nameOf(zone);
    if (scope === null) this.zoneChanged(zone);
    else this.persistScope(zone, scope);
  }

  getRecursionScopes(): RecursionScopeView[] {
    return [{ name: DEFAULT_RECURSION_SCOPE, forwarders: this.getForwarders(), enableRecursion: this.parameters.recursionEnabled() }, ...this.recursionScopes.list()];
  }

  addRecursionScope(name: string, forwarders: readonly string[], enableRecursion: boolean): DnsOpResult {
    const parsed = parseAddresses(forwarders);
    if (typeof parsed === 'string') return { ok: false, message: parsed };
    return refusalToResult(this.recursionScopes.create(name, forwarders, enableRecursion));
  }

  changeRecursionScope(name: string, changes: RecursionScopeChanges): DnsOpResult {
    if (!isDefaultRecursionScope(name)) {
      const parsed = changes.forwarders === undefined ? [] : parseAddresses(changes.forwarders);
      return typeof parsed === 'string' ? { ok: false, message: parsed } : refusalToResult(this.recursionScopes.change(name, changes));
    }
    const forwarded = changes.forwarders === undefined ? { ok: true, message: '' } : this.setForwarders(changes.forwarders);
    if (!forwarded.ok) return forwarded;
    return changes.enableRecursion === undefined ? forwarded : this.setRecursion(changes.enableRecursion);
  }

  removeRecursionScope(name: string): DnsOpResult {
    return refusalToResult(this.recursionScopes.remove(name, scope => this.policies.referencesScope('Recursion', null, scope)));
  }

  getEdnsSettings(): DnsEdnsSettings { return this.parameters.ednsSettings(); }

  setEdnsSettings(changes: Partial<DnsEdnsSettings>): DnsOpResult {
    this.parameters.setEdnsSettings(changes);
    return { ok: true, message: '' };
  }

  getGlobalQueryBlock(): GlobalQueryBlock { return this.parameters.globalQueryBlock(); }

  setGlobalQueryBlock(changes: { enabled?: boolean; list?: readonly string[] }): DnsOpResult {
    this.parameters.setGlobalQueryBlock({
      enabled: changes.enabled,
      list: changes.list === undefined ? undefined : [...new Set(changes.list.map(name => name.trim().toLowerCase()).filter(name => name !== ''))],
    });
    return { ok: true, message: '' };
  }

  private blockedByGlobalQueryList(zoneOrigin: string, qname: string): boolean {
    const block = this.parameters.globalQueryBlock();
    if (!block.enabled || this.settings.get(zoneOrigin)?.type !== 'Primary') return false;
    const relative = relativeTo(normalizeDnsName(qname), zoneOrigin);
    return relative !== null && block.list.includes(relative);
  }

  getCacheSettings(): DnsCacheSettings { return this.parameters.cacheSettings(); }

  setCacheSettings(changes: Partial<DnsCacheSettings>): DnsOpResult {
    this.parameters.setCacheSettings(changes);
    this.cache.enforceLimits();
    return { ok: true, message: '' };
  }

  private zoneNameConflict(origin: string): DnsOpResult | null {
    const problem = origin === '' ? null : zoneNameProblem(origin);
    if (problem) return { ok: false, message: problem };
    if (this.settings.has(origin) || this.conditional.has(origin)) {
      return { ok: false, message: `A zone named "${origin}" is already configured on this server.` };
    }
    return null;
  }

  private newSettings(type: DnsZoneType, origin: string, zoneFile?: string, dsIntegrated = false): ZoneSettings {
    return {
      type, zoneFile: dsIntegrated ? '' : zoneFile || `${origin}.dns`, dsIntegrated,
      transfer: 'TransferToZoneNameServer', secondaryServers: [],
      notify: 'Notify', notifyServers: [], masters: [],
      lastTransferMs: null, nextRefreshMs: null, expired: false,
    };
  }

  addPrimaryZone(name: string, opts: DnsPrimaryZoneOptions = {}): DnsOpResult {
    const isRoot = name.trim() === '.';
    let origin = normalizeDnsName(name);
    if (opts.networkId !== undefined) {
      const reverse = reverseZoneNameFor(opts.networkId);
      if ('error' in reverse) return { ok: false, message: reverse.error };
      origin = reverse.name;
    }
    if (!origin && !isRoot) return { ok: false, message: 'Cannot process command because of one or more missing mandatory parameters: Name.' };
    const conflict = this.zoneNameConflict(origin);
    if (conflict) return { ok: false, message: conflict.message.replace(origin, name || origin) };
    if (opts.loadExisting && opts.dsIntegrated) {
      return { ok: false, message: '-LoadExisting reads a zone file and cannot be combined with a directory-integrated zone.' };
    }
    if (opts.dsIntegrated && !this.directoryAvailable()) {
      return { ok: false, message: 'Directory-integrated zones need a domain controller: no Active Directory partition is hosted on this server.' };
    }
    const ttl = opts.ttl ?? 3600;
    const mname = `ns1.${origin}`;
    const rname = (opts.adminEmail ?? `hostmaster.${origin}`).replace('@', '.');
    try {
      const settingsToUse = this.newSettings('Primary', origin, opts.zoneFile, opts.dsIntegrated);
      const zone = opts.loadExisting
        ? this.zoneFromFile(origin, settingsToUse.zoneFile)
        : new Zone(origin, makeSoaRecord(origin, ttl, {
          mname, rname, serial: 1, refresh: 900, retry: 600, expire: 86400, minimum: ttl,
        }));
      if (typeof zone === 'string') return { ok: false, message: zone };
      this.store.addZone(zone);
      this.settings.set(origin, settingsToUse);
      this.statistics.trackZone(origin);
      if (opts.dynamicUpdate) this.zoneDynamicUpdate.set(origin, opts.dynamicUpdate);
      this.persist(zone);
      return { ok: true, message: '' };
    } catch (e) {
      if (e instanceof ZoneError || e instanceof ZoneStoreError) return { ok: false, message: e.message };
      throw e;
    }
  }

  private zoneFromFile(origin: string, fileName: string): Zone | string {
    this.statistics.add('PrivateStatistics', 'ZoneLoadInit');
    const text = this.zoneFiles?.read(fileName) ?? null;
    if (text === null) return `The zone file "${fileName}" does not exist in C:\\Windows\\System32\\dns.`;
    try {
      const zone = parseZoneFile(text, origin);
      return zone.origin === origin ? zone : `The zone file "${fileName}" describes "${zone.origin}", not "${origin}".`;
    } catch (e) {
      if (e instanceof ZoneFileError || e instanceof ZoneError) return `The zone file "${fileName}" is invalid: ${e.message}`;
      throw e;
    }
  }

  addSecondaryZone(name: string, masters: readonly string[], zoneFile?: string, loadExisting = false): DnsOpResult {
    const origin = normalizeDnsName(name);
    const parsed = parseAddresses(masters);
    if (typeof parsed === 'string') return { ok: false, message: parsed };
    if (parsed.length === 0) return { ok: false, message: 'A secondary zone needs at least one master server.' };
    const conflict = this.zoneNameConflict(origin);
    if (conflict) return conflict;
    const settings = this.newSettings('Secondary', origin, zoneFile);
    settings.masters = [...masters];
    settings.nextRefreshMs = this.now();
    if (loadExisting) {
      const loaded = this.zoneFromFile(origin, settings.zoneFile);
      if (typeof loaded === 'string') return { ok: false, message: loaded };
      this.store.addZone(loaded);
      settings.lastTransferMs = this.now();
      settings.nextRefreshMs = this.now() + loaded.soa.data.refresh * 1000;
    }
    this.settings.set(origin, settings);
    this.statistics.trackZone(origin);
    if (!loadExisting) void this.refreshSecondary(origin, false);
    return { ok: true, message: '' };
  }

  addConditionalForwarderZone(name: string, masters: readonly string[], timeoutSeconds = this.parameters.forwardingTimeoutSeconds(), useRecursion = true, zoneFile?: string): DnsOpResult {
    const origin = normalizeDnsName(name);
    const parsed = parseAddresses(masters);
    if (typeof parsed === 'string') return { ok: false, message: parsed };
    if (parsed.length === 0) return { ok: false, message: 'A conditional forwarder needs at least one master server.' };
    const conflict = this.zoneNameConflict(origin);
    if (conflict) return conflict;
    if (!Number.isInteger(timeoutSeconds) || timeoutSeconds < 1 || timeoutSeconds > 15) {
      return { ok: false, message: 'The forwarder timeout must be between 1 and 15 seconds.' };
    }
    this.conditional.set(origin, {
      masters: [...masters], timeoutSeconds, useRecursion, zoneFile: zoneFile || `${origin}.dns`,
      resolver: useRecursion ? this.forwardingResolver(parsed, timeoutSeconds) : this.resolverOver(parsed, timeoutSeconds),
    });
    const created = this.conditional.get(origin)!;
    this.zoneFiles?.write(created.zoneFile, created.masters.map(master => `MasterServer ${master}`).join('\n') + '\n');
    return { ok: true, message: '' };
  }

  setConditionalForwarderMasters(name: string, masters: readonly string[] | undefined, timeoutSeconds?: number, useRecursion?: boolean): DnsOpResult {
    const origin = normalizeDnsName(name);
    const current = this.conditional.get(origin);
    if (!current) return { ok: false, message: `Zone "${name}" is not a conditional forwarder zone.` };
    this.conditional.delete(origin);
    const res = this.addConditionalForwarderZone(origin, masters ?? current.masters, timeoutSeconds ?? current.timeoutSeconds, useRecursion ?? current.useRecursion, current.zoneFile);
    if (!res.ok) this.conditional.set(origin, current);
    return res;
  }

  renameZoneFile(name: string, zoneFile: string): DnsOpResult {
    const origin = normalizeDnsName(name);
    const settings = this.settings.get(origin);
    if (!settings) return { ok: false, message: zoneMissing(name) };
    if (settings.dsIntegrated) return { ok: false, message: `Zone "${name}" is directory-integrated and has no zone file.` };
    const previous = settings.zoneFile;
    settings.zoneFile = zoneFile;
    const zone = this.store.getZone(origin);
    if (zone) this.persist(zone);
    if (previous !== zoneFile) this.zoneFiles?.remove(previous);
    return { ok: true, message: '' };
  }

  setPrimaryZone(name: string, changes: DnsPrimaryZoneChanges): DnsOpResult {
    const origin = normalizeDnsName(name);
    const settings = this.settings.get(origin);
    if (!settings || settings.type !== 'Primary') return { ok: false, message: `"${name}" is not a primary zone on this server.` };
    for (const list of [changes.secondaryServers, changes.notifyServers]) {
      const parsed = list ? parseAddresses(list) : [];
      if (typeof parsed === 'string') return { ok: false, message: parsed };
    }
    if (changes.dynamicUpdate) this.zoneDynamicUpdate.set(origin, changes.dynamicUpdate);
    if (changes.secureSecondaries) settings.transfer = changes.secureSecondaries;
    if (changes.secondaryServers) settings.secondaryServers = [...changes.secondaryServers];
    if (changes.notify) settings.notify = changes.notify;
    if (changes.notifyServers) settings.notifyServers = [...changes.notifyServers];
    return { ok: true, message: '' };
  }

  setSecondaryZone(name: string, changes: { masters?: string[]; secureSecondaries?: DnsTransferPolicy; secondaryServers?: string[]; notify?: DnsNotifyPolicy; notifyServers?: string[] }): DnsOpResult {
    const origin = normalizeDnsName(name);
    const settings = this.settings.get(origin);
    if (settings?.type !== 'Secondary') return { ok: false, message: `"${name}" is not a secondary zone on this server.` };
    for (const list of [changes.masters, changes.secondaryServers, changes.notifyServers]) {
      const parsed = list ? parseAddresses(list) : [];
      if (typeof parsed === 'string') return { ok: false, message: parsed };
    }
    if (changes.masters) {
      if (changes.masters.length === 0) return { ok: false, message: 'A secondary zone needs at least one master server.' };
      settings.masters = [...changes.masters];
      this.secondaries.discard(origin);
    }
    if (changes.secureSecondaries) settings.transfer = changes.secureSecondaries;
    if (changes.secondaryServers) settings.secondaryServers = [...changes.secondaryServers];
    if (changes.notify) settings.notify = changes.notify;
    if (changes.notifyServers) settings.notifyServers = [...changes.notifyServers];
    return { ok: true, message: '' };
  }

  startZoneTransfer(name: string): DnsOpResult {
    const origin = normalizeDnsName(name);
    if (this.settings.get(origin)?.type !== 'Secondary') {
      return { ok: false, message: `"${name}" is not a secondary zone on this server.` };
    }
    void this.refreshSecondary(origin, true);
    return { ok: true, message: '' };
  }

  removeZone(name: string): DnsOpResult {
    const origin = normalizeDnsName(name);
    const forwarder = this.conditional.get(origin);
    if (forwarder) {
      this.conditional.delete(origin);
      this.pausedForwarders.delete(origin);
      this.zoneFiles?.remove(forwarder.zoneFile);
      return { ok: true, message: '' };
    }
    const settings = this.settings.get(origin);
    if (!settings) return { ok: false, message: `Zone "${name}" does not exist.` };
    for (const rr of this.store.getZone(origin)?.allRecords() ?? []) this.deleteRecord(this.store.getZone(origin)!, rr);
    this.store.removeZone(origin);
    this.aging.delete(origin);
    this.settings.delete(origin);
    this.policies.removeZone(origin);
    this.zoneScopes.dropZone(origin);
    this.store.setPaused(origin, false);
    this.statistics.forgetZone(origin);
    this.zoneDynamicUpdate.delete(origin);
    this.secondaries.discard(origin);
    if (!settings.dsIntegrated) this.zoneFiles?.remove(settings.zoneFile);
    return { ok: true, message: '' };
  }

  setZonePaused(name: string, paused: boolean): DnsOpResult {
    const origin = normalizeDnsName(name);
    if (this.conditional.has(origin)) {
      if (paused) this.pausedForwarders.add(origin);
      else this.pausedForwarders.delete(origin);
      return { ok: true, message: '' };
    }
    if (!this.settings.has(origin)) return { ok: false, message: zoneMissing(name) };
    this.store.setPaused(origin, paused);
    return { ok: true, message: '' };
  }

  ageRecords(zoneName: string, nodeName: string | null, recurse: boolean): DnsOpResult {
    const zone = this.store.getZone(zoneName);
    if (zone === null) return { ok: false, message: zoneMissing(zoneName) };
    if (!this.agingOf(zone.origin).enabled) return { ok: true, message: '' };
    const given = nodeName === null || nodeName === '' ? '@' : normalizeDnsName(nodeName);
    const node = given === '@' || isUnder(given, zone.origin) ? (given === '@' ? zone.origin : given) : this.fqdn(given, zone);
    for (const rr of zone.allRecords()) {
      const owner = normalizeDnsName(rr.name);
      if (rr.data.type !== RRType.SOA && (recurse ? isUnder(owner, node) : owner === node)) this.stamp(zone, rr);
    }
    return { ok: true, message: '' };
  }

  syncZones(name: string | null): DnsOpResult {
    const origins = name === null ? [...this.settings.keys()] : [normalizeDnsName(name)];
    for (const origin of origins) {
      if (!this.settings.has(origin) && !this.conditional.has(origin)) return { ok: false, message: zoneMissing(name ?? origin) };
    }
    for (const origin of origins) {
      const zone = this.store.getZone(origin);
      if (zone === null) continue;
      this.persist(zone);
      for (const scope of this.zoneScopes.list(origin)) this.persistScope(this.zoneScopes.recordsOf(origin, scope.name)!, scope.name);
    }
    this.persistRootHints();
    return { ok: true, message: '' };
  }

  exportZone(name: string, fileName: string): DnsOpResult {
    const zone = this.store.getZone(name);
    if (zone === null) return { ok: false, message: zoneMissing(name) };
    if (this.zoneFiles === null) return { ok: false, message: 'The DNS directory is not available on this server.' };
    if (this.zoneFiles.read(fileName) !== null) return { ok: false, message: 'Cannot create a file when that file already exists.' };
    this.zoneFiles.write(fileName, renderZoneFile(zone));
    return { ok: true, message: '' };
  }

  restorePrimaryZone(name: string): DnsOpResult {
    const origin = normalizeDnsName(name);
    const settings = this.settings.get(origin);
    if (settings === undefined) return { ok: false, message: zoneMissing(name) };
    if (settings.type !== 'Primary') return { ok: false, message: `Zone "${name}" is not a primary zone.` };
    if (settings.dsIntegrated) return { ok: true, message: '' };
    const loaded = this.zoneFromFile(origin, settings.zoneFile);
    if (typeof loaded === 'string') return { ok: false, message: loaded };
    this.store.removeZone(origin);
    this.store.addZone(loaded);
    return { ok: true, message: '' };
  }

  restoreSecondaryZone(name: string): DnsOpResult {
    const settings = this.settings.get(normalizeDnsName(name));
    if (settings === undefined) return { ok: false, message: zoneMissing(name) };
    if (settings.type !== 'Secondary') return { ok: false, message: `Zone "${name}" is not a secondary zone.` };
    return this.startZoneTransfer(name);
  }

  getZone(name: string): DnsZoneInfo | null {
    return this.zoneInfoByName(normalizeDnsName(name));
  }

  listZones(): DnsZoneInfo[] {
    return [...this.settings.keys(), ...this.conditional.keys()]
      .map(name => this.zoneInfoByName(name)!);
  }

  private zoneInfoByName(name: string): DnsZoneInfo | null {
    const forwarder = this.conditional.get(name);
    if (forwarder) {
      return {
        name, type: 'Forwarder', recordCount: 0, dynamicUpdate: 'None', zoneFile: forwarder.zoneFile, isDsIntegrated: false, isReverse: false,
        isLoaded: true, isPaused: this.pausedForwarders.has(name), serial: null, secureSecondaries: 'NoTransfer', secondaryServers: [],
        notify: 'NoNotify', notifyServers: [], masterServers: [...forwarder.masters],
        lastZoneTransfer: null, isExpired: false,
      };
    }
    const settings = this.settings.get(name);
    if (!settings) return null;
    const zone = this.store.getZone(name);
    return {
      name, type: settings.type, recordCount: zone?.allRecords().length ?? 0,
      dynamicUpdate: this.dynamicUpdateMode(name), zoneFile: settings.zoneFile, isDsIntegrated: settings.dsIntegrated,
      isReverse: isReverseLookupZone(name), isLoaded: zone !== null, serial: zone?.soa.data.serial ?? null,
      isPaused: this.store.isPaused(name) || (settings.type === 'Secondary' && zone === null),
      secureSecondaries: settings.transfer, secondaryServers: [...settings.secondaryServers],
      notify: settings.notify, notifyServers: [...settings.notifyServers],
      masterServers: [...settings.masters], lastZoneTransfer: settings.lastTransferMs,
      isExpired: settings.expired,
    };
  }

  private dynamicUpdateMode(zoneName: string): DnsDynamicUpdateMode {
    const key = normalizeDnsName(zoneName);
    if (this.settings.get(key)?.type === 'Secondary') return 'None';
    return this.zoneDynamicUpdate.get(key) ?? 'NonsecureAndSecure';
  }

  setZoneDynamicUpdate(zoneName: string, mode: DnsDynamicUpdateMode): DnsOpResult {
    return this.setPrimaryZone(zoneName, { dynamicUpdate: mode });
  }

  addTsigKey(name: string, algorithm: string, secret: string): DnsOpResult {
    const key = tsigKeyFromBase64(name, algorithm, secret);
    if (!key) return { ok: false, message: 'The TSIG secret is not valid base64.' };
    this.keyring.add(key);
    return { ok: true, message: '' };
  }

  addTrustAnchor(name: string, cryptoAlgorithm: string, base64: string): DnsOpResult {
    const algorithm = WINDOWS_CRYPTO_ALGORITHMS.get(cryptoAlgorithm.toLowerCase());
    if (algorithm === undefined) {
      return { ok: false, message: `The cryptographic algorithm "${cryptoAlgorithm}" is not supported.` };
    }
    const owner = normalizeDnsName(name);
    let material: Uint8Array;
    try {
      material = base64ToBytes(base64.replace(/\s+/g, ''));
    } catch {
      return { ok: false, message: 'The key data is not valid base64.' };
    }
    if (material.length === 0) return { ok: false, message: 'The key data is empty.' };
    const dnskey = makeDnskeyRecord(owner, 0, {
      flags: DNSKEY_FLAG_KSK, algorithm, publicKey: base64.replace(/\s+/g, ''),
    });
    const anchor = makeDsForKey(owner, 0, dnskey);
    const key = `${owner}|${anchor.data.keyTag}|${algorithm}`;
    if (this.trustAnchorKeys.has(key)) return { ok: true, message: '' };
    this.trustAnchorKeys.set(key, { name: owner, cryptoAlgorithm, base64: base64.replace(/\s+/g, '') });
    this.trustAnchors.push(anchor);
    return { ok: true, message: '' };
  }

  removeTrustAnchor(name: string): DnsOpResult {
    const owner = normalizeDnsName(name);
    const before = this.trustAnchors.length;
    for (let i = this.trustAnchors.length - 1; i >= 0; i--) {
      if (normalizeDnsName(this.trustAnchors[i].name) === owner) this.trustAnchors.splice(i, 1);
    }
    for (const [key, value] of [...this.trustAnchorKeys]) {
      if (value.name === owner) this.trustAnchorKeys.delete(key);
    }
    return this.trustAnchors.length < before
      ? { ok: true, message: '' }
      : { ok: false, message: `The trust anchor "${name}" does not exist.` };
  }

  listTrustAnchors(): { name: string; keyTag: number; cryptoAlgorithm: string; digest: string }[] {
    return this.trustAnchors.map(anchor => ({
      name: anchor.name, keyTag: anchor.data.keyTag,
      cryptoAlgorithm: [...WINDOWS_CRYPTO_ALGORITHMS].find(([, code]) => code === anchor.data.algorithm)?.[0] ?? String(anchor.data.algorithm),
      digest: anchor.data.digest,
    }));
  }

  removeTsigKey(name: string): DnsOpResult {
    return this.keyring.remove(name)
      ? { ok: true, message: '' }
      : { ok: false, message: `TSIG key "${name}" is not configured on this server.` };
  }

  listTsigKeys(): { name: string; algorithm: string }[] {
    return this.keyring.list().map(k => ({ name: k.name, algorithm: k.algorithm }));
  }

  private zoneFor(zoneName: string, cmdletName: string, scope?: string): Zone | { error: DnsOpResult } {
    const key = normalizeDnsName(zoneName);
    const settings = this.settings.get(key);
    if (settings?.type === 'Secondary') {
      return { error: { ok: false, message: `${cmdletName} : Zone "${zoneName}" is a secondary zone and is read-only.` } };
    }
    const zone = this.store.getZone(zoneName);
    if (!zone) return { error: { ok: false, message: `${cmdletName} : ${zoneMissing(zoneName)}` } };
    if (scope === undefined || this.zoneScopes.isDefault(zone.origin, scope)) return zone;
    return this.recordsOfScope(zone, scope) ?? { error: { ok: false, message: ZONE_SCOPE_REFUSALS.absent } };
  }

  private fqdn(recordName: string, zone: Zone): string {
    return recordName === '@' || recordName === '' ? zone.origin : `${recordName}.${zone.origin}`;
  }

  addRecord(
    zoneName: string, recordName: string, spec: DnsRecordSpec, ttl = 3600,
    cmdletName = 'Add-DnsServerResourceRecord', createPtr = false, options: DnsRecordOptions = {},
  ): DnsOpResult {
    const zone = this.zoneFor(zoneName, cmdletName, options.scope);
    if ('error' in zone) return zone.error;
    try {
      const fqdn = this.fqdn(recordName, zone);
      const record = buildRecord(fqdn, ttl, spec);
      let reverse: ReverseTarget | null = null;
      if (createPtr) {
        const type = spec.type.toUpperCase();
        if (type !== 'A' && type !== 'AAAA') return { ok: false, message: '-CreatePtr only applies to A and AAAA records.' };
        const address = String(type === 'A' ? spec.data.IPv4Address : spec.data.IPv6Address);
        reverse = this.reverseTargetFor(address);
        if (!reverse) return { ok: false, message: `No writable reverse lookup zone is authoritative for "${ptrQName(address)}".` };
      }
      zone.addRecord(record);
      if (options.age) this.stamp(zone, record);
      if (options.allowUpdateAny) this.updatableByAny.add(this.bookkeepingKey(zone, record));
      if (reverse) this.writePtr(reverse, ttl, fqdn);
      this.recordsChanged(zone);
      return { ok: true, message: '' };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  addARecord(zoneName: string, recordName: string, ipv4: string, ttl = 3600): DnsOpResult {
    return this.addRecord(zoneName, recordName, { type: 'A', data: { IPv4Address: ipv4 } }, ttl, 'Add-DnsServerResourceRecordA');
  }

  addAaaaRecord(zoneName: string, recordName: string, ipv6: string, ttl = 3600): DnsOpResult {
    return this.addRecord(zoneName, recordName, { type: 'AAAA', data: { IPv6Address: ipv6 } }, ttl, 'Add-DnsServerResourceRecordAAAA');
  }

  addCnameRecord(zoneName: string, recordName: string, hostNameAlias: string, ttl = 3600): DnsOpResult {
    return this.addRecord(zoneName, recordName, { type: 'CNAME', data: { HostNameAlias: hostNameAlias } }, ttl, 'Add-DnsServerResourceRecordCName');
  }

  addPtrRecord(zoneName: string, recordName: string, ptrDomainName: string, ttl = 3600): DnsOpResult {
    return this.addRecord(zoneName, recordName, { type: 'PTR', data: { PtrDomainName: ptrDomainName } }, ttl, 'Add-DnsServerResourceRecordPtr');
  }

  addMxRecord(zoneName: string, recordName: string, preference: number, mailExchange: string, ttl = 3600): DnsOpResult {
    return this.addRecord(zoneName, recordName,
      { type: 'MX', data: { Preference: preference, MailExchange: mailExchange } }, ttl, 'Add-DnsServerResourceRecordMX');
  }

  addSrvRecord(
    zoneName: string, recordName: string, target: { priority: number; weight: number; port: number; target: string }, ttl = 3600,
  ): DnsOpResult {
    return this.addRecord(zoneName, recordName, {
      type: 'SRV',
      data: { Priority: target.priority, Weight: target.weight, Port: target.port, DomainName: target.target },
    }, ttl, 'Add-DnsServerResourceRecord -Srv');
  }

  removeRecord(zoneName: string, recordName: string, type: string, data?: Record<string, string | number>, scope?: string): DnsOpResult {
    const zone = this.zoneFor(zoneName, 'Remove-DnsServerResourceRecord', scope);
    if ('error' in zone) return zone.error;
    const rrType = RRType[type.toUpperCase() as keyof typeof RRType];
    if (rrType === undefined) return { ok: false, message: `Unknown record type "${type}".` };
    const fqdn = this.fqdn(recordName, zone);
    const existing = (zone.getRRSet(fqdn, rrType) ?? [])
      .filter(rr => data === undefined || sameFields(recordFields(rr), data));
    if (existing.length === 0) return { ok: false, message: `Cannot find "${fqdn}" of type ${type} in zone "${zoneName}".` };
    for (const rr of [...existing]) this.deleteRecord(zone, rr);
    this.recordsChanged(zone);
    return { ok: true, message: '' };
  }

  replaceRecord(
    zoneName: string, recordName: string, previous: DnsRecordSpec, next: DnsRecordSpec, ttl?: number, scope?: string,
  ): DnsOpResult {
    const zone = this.zoneFor(zoneName, 'Set-DnsServerResourceRecord', scope);
    if ('error' in zone) return zone.error;
    const rrType = RRType[previous.type.toUpperCase() as keyof typeof RRType];
    const fqdn = this.fqdn(recordName, zone);
    const old = rrType === undefined ? undefined
      : (zone.getRRSet(fqdn, rrType) ?? []).find(rr => sameFields(recordFields(rr), previous.data));
    if (!old) return { ok: false, message: `Cannot find "${fqdn}" of type ${previous.type} in zone "${zoneName}".` };
    let replacement: ResourceRecord<ResourceRecordData>;
    try {
      replacement = buildRecord(fqdn, ttl ?? old.ttl, next);
    } catch (e) { return { ok: false, message: (e as Error).message }; }
    this.deleteRecord(zone, old);
    try {
      zone.addRecord(replacement);
    } catch (e) {
      zone.addRecord(old);
      return { ok: false, message: (e as Error).message };
    }
    this.recordsChanged(zone);
    return { ok: true, message: '' };
  }

  private readonly provisionedRecords = new Set<string>();

  private static provisionedKey(zoneName: string, record: DnsRecordInfo): string {
    return `${zoneName.toLowerCase()}|${record.name.toLowerCase()}|${record.type}|${JSON.stringify(record.data)}`;
  }

  sealProvisionedRecords(): void {
    for (const zone of this.listZones()) {
      for (const record of this.getRecords(zone.name) ?? []) this.provisionedRecords.add(WindowsDnsServerRole.provisionedKey(zone.name, record));
    }
  }

  isProvisionedRecord(zoneName: string, record: DnsRecordInfo): boolean {
    return this.provisionedRecords.has(WindowsDnsServerRole.provisionedKey(zoneName, record));
  }

  getRecords(zoneName: string, recordName?: string, type?: string, scope?: string): DnsRecordInfo[] | null {
    const found = this.store.getZone(zoneName);
    if (!found) return null;
    const zone = scope === undefined || this.zoneScopes.isDefault(found.origin, scope) ? found : this.recordsOfScope(found, scope);
    if (zone === null) return null;
    const wanted = type ? RRType[type.toUpperCase() as keyof typeof RRType] : undefined;
    const all = zone.allRecords().filter(rr => zone === found || rr.data.type !== RRType.SOA);
    const named = recordName ? all.filter(rr => rr.name.toLowerCase() === this.fqdn(recordName, zone).toLowerCase()) : all;
    const filtered = wanted === undefined ? named : named.filter(rr => rr.data.type === wanted);
    return filtered.map(rr => ({
      name: rr.name, type: RR_TYPE_NAME.get(rr.data.type) ?? String(rr.data.type), ttl: rr.ttl,
      text: formatRecordData(rr), data: recordFields(rr), timestampMs: this.timestamps.get(this.bookkeepingKey(zone, rr)) ?? null,
    }));
  }

  applyDynamicARecord(zoneName: string, fqdnName: string, ipv4: string, ttl = 3600): DnsOpResult {
    const zone = this.store.getZone(zoneName);
    if (!zone) return { ok: false, message: zoneMissing(zoneName) };
    for (const rr of zone.getRRSet(fqdnName, RRType.A) ?? []) this.deleteRecord(zone, rr);
    const dynamic = makeARecord(fqdnName, ttl, ipv4);
    zone.addRecord(dynamic);
    this.claimDynamic(zone, dynamic, null);
    this.zoneChanged(zone);
    return { ok: true, message: '' };
  }

  private reverseTargetFor(address: string): ReverseTarget | null {
    const arpa = ptrQName(address);
    const parent = this.store.findZone(arpa);
    for (const zone of this.store.listZones()) {
      const owner = classlessOwnerFor(zone.origin, address);
      if (owner && this.settings.get(zone.origin)?.type !== 'Secondary') {
        return { zone, owner, alias: parent && parent !== zone ? { zone: parent, name: arpa } : null };
      }
    }
    if (!parent || this.settings.get(parent.origin)?.type === 'Secondary') return null;
    return { zone: parent, owner: arpa, alias: null };
  }

  private writePtr(target: ReverseTarget, ttl: number, fqdnName: string): void {
    for (const rr of target.zone.getRRSet(target.owner, RRType.PTR) ?? []) this.deleteRecord(target.zone, rr);
    const ptr = makePtrRecord(target.owner, ttl, fqdnName);
    target.zone.addRecord(ptr);
    this.claimDynamic(target.zone, ptr, null);
    this.zoneChanged(target.zone);
    if (!target.alias) return;
    for (const rr of target.alias.zone.getRRSet(target.alias.name, RRType.CNAME) ?? []) this.deleteRecord(target.alias.zone, rr);
    const alias = makeCnameRecord(target.alias.name, ttl, target.owner);
    target.alias.zone.addRecord(alias);
    this.claimDynamic(target.alias.zone, alias, null);
    this.zoneChanged(target.alias.zone);
  }

  reverseZoneFor(address: string): string | null {
    return this.reverseTargetFor(address)?.zone.origin ?? null;
  }

  applyDynamicPtrRecord(address: string, fqdnName: string, ttl = 3600): DnsOpResult {
    const target = this.reverseTargetFor(address);
    if (!target) return { ok: false, message: `No reverse lookup zone is authoritative for "${ptrQName(address)}".` };
    this.writePtr(target, ttl, fqdnName);
    return { ok: true, message: '' };
  }

  removeDynamicRecord(zoneName: string, fqdnName: string, type: string): DnsOpResult {
    const zone = this.store.getZone(zoneName);
    if (!zone) return { ok: false, message: zoneMissing(zoneName) };
    const rrType = RRType[type.toUpperCase() as keyof typeof RRType];
    if (rrType === undefined) return { ok: false, message: `Unknown record type "${type}".` };
    const existing = zone.getRRSet(fqdnName, rrType) ?? [];
    if (existing.length === 0) {
      return { ok: false, message: `Cannot find "${fqdnName}" of type ${type} in zone "${zoneName}".` };
    }
    for (const rr of [...existing]) this.deleteRecord(zone, rr);
    this.zoneChanged(zone);
    return { ok: true, message: '' };
  }

  removeDynamicPtrRecord(address: string): DnsOpResult {
    const target = this.reverseTargetFor(address);
    if (!target) return { ok: false, message: `No reverse lookup zone is authoritative for "${ptrQName(address)}".` };
    const existing = target.zone.getRRSet(target.owner, RRType.PTR) ?? [];
    if (existing.length === 0) return { ok: false, message: `Cannot find "${target.owner}" of type PTR.` };
    for (const rr of [...existing]) this.deleteRecord(target.zone, rr);
    this.zoneChanged(target.zone);
    if (target.alias) {
      for (const rr of target.alias.zone.getRRSet(target.alias.name, RRType.CNAME) ?? []) this.deleteRecord(target.alias.zone, rr);
      this.zoneChanged(target.alias.zone);
    }
    return { ok: true, message: '' };
  }

  readDhcid(zoneName: string, fqdnName: string): DhcidRecordData | null {
    const zone = this.store.getZone(zoneName);
    if (!zone) return null;
    const set = zone.getRRSet(fqdnName, RRType.DHCID) ?? [];
    return set.length > 0 ? set[0].data as DhcidRecordData : null;
  }

  writeDhcid(zoneName: string, fqdnName: string, data: DhcidRecordData, ttl = 3600): DnsOpResult {
    const zone = this.store.getZone(zoneName);
    if (!zone) return { ok: false, message: zoneMissing(zoneName) };
    for (const rr of zone.getRRSet(fqdnName, RRType.DHCID) ?? []) this.deleteRecord(zone, rr);
    const dhcid = makeDhcidRecord(fqdnName, ttl, {
      identifierType: data.identifierType, digestType: data.digestType, digest: data.digest,
    });
    zone.addRecord(dhcid);
    this.claimDynamic(zone, dhcid, null);
    this.zoneChanged(zone);
    return { ok: true, message: '' };
  }
}
