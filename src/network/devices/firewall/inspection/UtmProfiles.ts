import { DEFAULT_SEARCH_ENGINES, type SearchEngineMode } from './SearchEngines';
import { DEFAULT_OVERSIZE_LIMIT_MB } from './StreamAssembler';

import type { IpsSignatureBody } from './IpsEngine';
export type UtmAction = 'allow' | 'block' | 'monitor';
export type SslInspectionMode = 'disable' | 'certificate-inspection' | 'deep-inspection';

export interface AntivirusProfile {
  readonly name: string;
  readonly httpScan: UtmAction;
  readonly ftpScan: UtmAction;
  readonly smtpScan: UtmAction;
  readonly quarantineSec?: number;
  readonly comment?: string;
}

export interface UrlFilterEntry {
  readonly id: string;
  readonly pattern: string;
  readonly type: 'simple' | 'wildcard' | 'regex';
  readonly action: UtmAction;
}

export interface CategoryFilterEntry {
  readonly id: string;
  readonly category: number;
  readonly action: UtmAction;
}

export interface FilterTable {
  readonly id: string;
  readonly name: string;
  readonly entries: readonly UrlFilterEntry[];
  readonly comment?: string;
}

export interface WebFilterProfile {
  readonly name: string;
  readonly urlFilterTable?: string;
  readonly categoryFilters: readonly CategoryFilterEntry[];
  readonly unclassifiedAction: UtmAction;
  readonly logAllUrl: boolean;
  readonly featureSet?: string;
  readonly safeSearch?: readonly ('url' | 'header')[];
  readonly youtubeRestrict?: 'none' | 'strict' | 'moderate';
  readonly vimeoRestrict?: string;
  readonly comment?: string;
}

export interface SearchEngine {
  readonly name: string;
  readonly hostname: string;
  readonly url: string;
  readonly query: string;
  readonly safesearch: SearchEngineMode;
  readonly safesearchStr: string;
}

export interface DnsFilterProfile {
  readonly name: string;
  readonly categoryFilters: readonly CategoryFilterEntry[];
  readonly domainFilterTable?: string;
  readonly blockAction: 'block' | 'redirect' | 'block-sevrfail';
  readonly redirectPortal?: string;
  readonly redirectPortal6?: string;
  readonly unclassifiedAction: UtmAction;
  readonly comment?: string;
}

export interface FileFilterEntry {
  readonly id: string;
  readonly fileTypes: readonly string[];
  readonly action: UtmAction;
  readonly direction: 'any' | 'incoming' | 'outgoing';
}

export interface FileFilterProfile {
  readonly name: string;
  readonly entries: readonly FileFilterEntry[];
  readonly scanArchiveContents: boolean;
  readonly comment?: string;
}

export interface IpsCustomSignature {
  readonly tag: string;
  readonly ruleId: number;
  readonly body: IpsSignatureBody;
  readonly action: 'pass' | 'block';
  readonly enabled: boolean;
  readonly severity?: string;
  readonly location?: string;
  readonly protocol?: string;
  readonly os?: string;
  readonly application?: string;
  readonly log: boolean;
}

export interface IpsSensorEntry {
  readonly id: string;
  readonly rules: readonly number[];
  readonly severities: readonly string[];
  readonly locations: readonly string[];
  readonly protocols: readonly string[];
  readonly oses: readonly string[];
  readonly applications: readonly string[];
  readonly defaultActions: readonly string[];
  readonly defaultStatuses: readonly string[];
  readonly action: 'pass' | 'block' | 'reset' | 'default';
  readonly status: 'enable' | 'disable' | 'default';
  readonly log: boolean;
  readonly quarantineSec?: number;
}

export interface IpsSensor {
  readonly name: string;
  readonly entries: readonly IpsSensorEntry[];
  readonly comment?: string;
}

export interface ApplicationEntry {
  readonly id: string;
  readonly application: string;
  readonly action: UtmAction;
  readonly log?: boolean;
  readonly quarantineSec?: number;
}

export interface ApplicationList {
  readonly name: string;
  readonly entries: readonly ApplicationEntry[];
  readonly otherApplicationAction: UtmAction;
  readonly comment?: string;
}

export interface SslSshProfile {
  readonly name: string;
  readonly httpsMode: SslInspectionMode;
  readonly httpsPorts: readonly number[];
  readonly caName: string;
  readonly untrustedCaName?: string;
  readonly serverCertMode?: string;
  readonly untrustedCert?: UntrustedCertAction;
  readonly sniServerCertCheck?: 'enable' | 'strict' | 'disable';
  readonly minSslVersion?: string;
  readonly clientCertificate?: 'bypass' | 'inspect' | 'block';
  readonly exemptions?: readonly SslExemptEntry[];
  readonly comment?: string;
}

export type UntrustedCertAction = 'allow' | 'block' | 'ignore';

export interface SslExemptEntry {
  readonly type: string;
  readonly category?: number;
  readonly regex?: string;
  readonly addressName?: string;
}

export interface ProtocolOptions {
  readonly name: string;
  readonly httpPorts: readonly number[];
  readonly httpsPorts: readonly number[];
  readonly ftpPorts: readonly number[];
  readonly dnsPorts: readonly number[];
  readonly oversizeLimitMb: number;
  readonly blockOversize: boolean;
  readonly comment?: string;
}

export const DEFAULT_PROTOCOL_OPTIONS: ProtocolOptions = Object.freeze({
  name: 'default',
  httpPorts: Object.freeze([80]),
  httpsPorts: Object.freeze([443]),
  ftpPorts: Object.freeze([21]),
  dnsPorts: Object.freeze([53]),
  oversizeLimitMb: DEFAULT_OVERSIZE_LIMIT_MB,
  blockOversize: false,
});

export type UrlCategoryId = number;

export interface UrlCategory {
  readonly id: UrlCategoryId;
  readonly name: string;
  readonly domains: readonly string[];
}

export const UNCLASSIFIED_CATEGORY = 0;

export const LOCAL_URL_CATEGORIES: readonly UrlCategory[] = Object.freeze([
  Object.freeze({
    id: 26, name: 'Social Networking',
    domains: Object.freeze(['social.example', 'reseau.example', 'lab-social.test']),
  }),
  Object.freeze({
    id: 33, name: 'Games',
    domains: Object.freeze(['jeux.example', 'games.example', 'lab-games.test']),
  }),
  Object.freeze({
    id: 14, name: 'Adult Materials',
    domains: Object.freeze(['adulte.example', 'lab-adult.test']),
  }),
  Object.freeze({
    id: 52, name: 'Information Technology',
    domains: Object.freeze(['docs.example', 'lab-it.test']),
  }),
]);

export function categoryOfDomain(host: string): UrlCategoryId {
  const lowered = host.toLowerCase();
  for (const category of LOCAL_URL_CATEGORIES) {
    for (const domain of category.domains) {
      if (lowered === domain || lowered.endsWith(`.${domain}`)) return category.id;
    }
  }
  return UNCLASSIFIED_CATEGORY;
}

export function categoryName(id: UrlCategoryId): string {
  if (id === UNCLASSIFIED_CATEGORY) return 'Unrated';
  return LOCAL_URL_CATEGORIES.find(category => category.id === id)?.name ?? 'Unrated';
}

export class UtmProfileStore {
  private readonly antivirus = new Map<string, AntivirusProfile>();
  private readonly webfilter = new Map<string, WebFilterProfile>();
  private readonly searchEngines = new Map<string, SearchEngine>();
  private readonly dnsfilter = new Map<string, DnsFilterProfile>();
  private readonly filefilter = new Map<string, FileFilterProfile>();
  private readonly applications = new Map<string, ApplicationList>();
  private readonly ipsSensors = new Map<string, IpsSensor>();
  private readonly ipsCustom = new Map<string, IpsCustomSignature>();
  private readonly sslSsh = new Map<string, SslSshProfile>();
  private readonly protocolOptions = new Map<string, ProtocolOptions>();
  private readonly urlFilterTables = new Map<string, FilterTable>();
  private readonly domainFilterTables = new Map<string, FilterTable>();

  constructor() {
    this.protocolOptions.set('default', DEFAULT_PROTOCOL_OPTIONS);
    for (const entry of DEFAULT_SEARCH_ENGINES) {
      this.searchEngines.set(entry.name, {
        name: entry.name, hostname: entry.hostname ?? '', url: entry.url ?? '', query: entry.query ?? '',
        safesearch: entry.safesearch ?? 'disable', safesearchStr: entry.safesearchStr ?? '',
      });
    }
  }

  setAntivirus(profile: AntivirusProfile): void { this.antivirus.set(profile.name, profile); }
  getAntivirus(name: string): AntivirusProfile | undefined { return this.antivirus.get(name); }
  removeAntivirus(name: string): boolean { return this.antivirus.delete(name); }
  antivirusNames(): readonly string[] { return Object.freeze([...this.antivirus.keys()]); }

  setWebFilter(profile: WebFilterProfile): void { this.webfilter.set(profile.name, profile); }
  getWebFilter(name: string): WebFilterProfile | undefined { return this.webfilter.get(name); }
  removeWebFilter(name: string): boolean { return this.webfilter.delete(name); }
  webFilterNames(): readonly string[] { return Object.freeze([...this.webfilter.keys()]); }

  setSearchEngine(engine: SearchEngine): void { this.searchEngines.set(engine.name, engine); }
  removeSearchEngine(name: string): boolean { return this.searchEngines.delete(name); }
  searchEngineList(): readonly SearchEngine[] { return Object.freeze([...this.searchEngines.values()]); }

  setDnsFilter(profile: DnsFilterProfile): void { this.dnsfilter.set(profile.name, profile); }
  getDnsFilter(name: string): DnsFilterProfile | undefined { return this.dnsfilter.get(name); }
  removeDnsFilter(name: string): boolean { return this.dnsfilter.delete(name); }
  dnsFilterNames(): readonly string[] { return Object.freeze([...this.dnsfilter.keys()]); }

  setFileFilter(profile: FileFilterProfile): void { this.filefilter.set(profile.name, profile); }
  getFileFilter(name: string): FileFilterProfile | undefined { return this.filefilter.get(name); }
  removeFileFilter(name: string): boolean { return this.filefilter.delete(name); }

  setIpsSensor(sensor: IpsSensor): void { this.ipsSensors.set(sensor.name, sensor); }
  getIpsSensor(name: string): IpsSensor | undefined { return this.ipsSensors.get(name); }
  removeIpsSensor(name: string): boolean { return this.ipsSensors.delete(name); }
  ipsSensorNames(): readonly string[] { return Object.freeze([...this.ipsSensors.keys()]); }

  setIpsCustom(signature: IpsCustomSignature): void { this.ipsCustom.set(signature.tag, signature); }
  removeIpsCustom(tag: string): boolean { return this.ipsCustom.delete(tag); }
  ipsCustomSignatures(): readonly IpsCustomSignature[] { return Object.freeze([...this.ipsCustom.values()]); }

  setApplicationList(list: ApplicationList): void {
    this.applications.set(list.name, list);
  }

  getApplicationList(name: string): ApplicationList | undefined {
    return this.applications.get(name);
  }

  removeApplicationList(name: string): boolean {
    return this.applications.delete(name);
  }

  applicationListNames(): readonly string[] {
    return Object.freeze([...this.applications.keys()]);
  }
  fileFilterNames(): readonly string[] { return Object.freeze([...this.filefilter.keys()]); }

  setSslSsh(profile: SslSshProfile): void { this.sslSsh.set(profile.name, profile); }
  getSslSsh(name: string): SslSshProfile | undefined { return this.sslSsh.get(name); }
  removeSslSsh(name: string): boolean { return this.sslSsh.delete(name); }
  sslSshNames(): readonly string[] { return Object.freeze([...this.sslSsh.keys()]); }

  setUrlFilterTable(table: FilterTable): void { this.urlFilterTables.set(table.id, table); }
  removeUrlFilterTable(id: string): boolean { return this.urlFilterTables.delete(id); }
  urlFilterTableIds(): readonly string[] {
    return Object.freeze([...this.urlFilterTables.keys()]);
  }

  setDomainFilterTable(table: FilterTable): void {
    this.domainFilterTables.set(table.id, table);
  }

  removeDomainFilterTable(id: string): boolean { return this.domainFilterTables.delete(id); }
  domainFilterTableIds(): readonly string[] {
    return Object.freeze([...this.domainFilterTables.keys()]);
  }

  urlFiltersOf(profile: WebFilterProfile): readonly UrlFilterEntry[] {
    if (profile.urlFilterTable === undefined) return Object.freeze([]);
    return this.urlFilterTables.get(profile.urlFilterTable)?.entries ?? Object.freeze([]);
  }

  domainFiltersOf(profile: DnsFilterProfile): readonly UrlFilterEntry[] {
    if (profile.domainFilterTable === undefined) return Object.freeze([]);
    return this.domainFilterTables.get(profile.domainFilterTable)?.entries ?? Object.freeze([]);
  }

  setProtocolOptions(options: ProtocolOptions): void {
    this.protocolOptions.set(options.name, options);
  }

  getProtocolOptions(name?: string): ProtocolOptions {
    if (name === undefined) return DEFAULT_PROTOCOL_OPTIONS;
    return this.protocolOptions.get(name) ?? DEFAULT_PROTOCOL_OPTIONS;
  }

  removeProtocolOptions(name: string): boolean { return this.protocolOptions.delete(name); }
  protocolOptionNames(): readonly string[] {
    return Object.freeze([...this.protocolOptions.keys()]);
  }
}
