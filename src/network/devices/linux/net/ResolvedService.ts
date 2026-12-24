/**
 * systemd-resolved — le stub qui répond enfin.
 *
 * `ss -ulnp` annonçait un stub à l'écoute sur 127.0.0.53:53 depuis
 * toujours : c'était un `bind()` sans gestionnaire, posé pour que `ss` et
 * `netstat` aient l'air justes. Le système affirmait un service qui
 * n'existait pas (`docs/PRD-resolvectl.md` §0).
 *
 * Ce module est le service réel : configuration globale et par lien,
 * sélection du serveur selon les domaines, cache, et compteurs.
 *
 * Référence : `systemd-resolved.service(8)`, `resolved.conf(5)`.
 */

import { simulationNowMs } from '@/network/core/SystemClock';
import { isLoopbackServer, parseDnsServerWord } from './DnsServerWord';
import { isLocalhostName } from './ResolvedSynthesis';

import {
  DEFAULT_CACHE_LIMITS, DnsCache, type DnsCacheLimits, type DnsCacheLookup, type DnsReply,
} from '@/network/dns/resolver/DnsCache';
import type { DnssecStatus } from '@/network/dns/dnssec/DnsValidator';
import { rrTypeFromName } from '@/network/dns/compat/DnsWireCompat';
import { DnsRcode } from '@/network/dns/wire/DnsHeaderFlags';
import { RRType } from '@/network/dns/wire/RRType';
import {
  makeAaaaRecord, makeARecord,
  type AaaaRecordData, type ARecordData, type ResourceRecord, type ResourceRecordData,
} from '@/network/dns/wire/ResourceRecord';

export type TriState = 'yes' | 'no' | 'resolve';
export type DnssecMode = 'yes' | 'no' | 'allow-downgrade';
export type DnsOverTlsMode = 'yes' | 'no' | 'opportunistic';
export type CacheMode = 'yes' | 'no' | 'no-negative';
export type DnsStubListenerMode = 'yes' | 'no' | 'udp' | 'tcp';

export interface StubListenerExtra {
  readonly mode: DnsStubListenerMode;
  readonly address: string;
  readonly port: number;
}

/**
 * Réglages d'un lien. `null` veut dire « non posé sur ce lien » : c'est
 * alors le global de `resolved.conf` qui s'applique. Une valeur par défaut
 * en dur masquerait le global, et `DNSOverTLS=`/`DNSSEC=` n'auraient
 * jamais d'effet sur un lien existant.
 */
export interface ResolvedLinkConfig {
  dnsServers: string[];
  /** Un domaine préfixé `~` ne sert qu'au routage, pas à la recherche. */
  domains: string[];
  defaultRoute: boolean | null;
  llmnr: TriState | null;
  mdns: TriState | null;
  dnssec: DnssecMode | null;
  dnsOverTls: DnsOverTlsMode | null;
  /**
   * `resolvectl nta` — domaines soustraits à la validation DNSSEC. Un nom
   * couvert par une ancre négative est rendu sans être validé.
   */
  negativeTrustAnchors: string[];
  /** Posée par networkd plutôt que par l'opérateur. */
  fromNetworkd: boolean;
}

export interface ResolvedGlobalConfig {
  dnsServers: string[];
  fallbackDns: string[];
  domains: string[];
  llmnr: TriState;
  mdns: TriState;
  dnssec: DnssecMode;
  dnsOverTls: DnsOverTlsMode;
  cacheMode: CacheMode;
  dnsStubListener: DnsStubListenerMode;
  dnsStubListenerExtra: StubListenerExtra[];
  readEtcHosts: boolean;
  resolveUnicastSingleLabel: boolean;
  cacheFromLocalhost: boolean;
  staleRetentionUsec: number;
}

export interface ResolvedStatistics {
  transactions: number;
  cacheHits: number;
  cacheMisses: number;
  currentCacheSize: number;
  failedTransactions: number;
  /** Réponses validées comme signées et intègres. */
  secureTransactions: number;
  insecureTransactions: number;
  bogusTransactions: number;
  indeterminateTransactions: number;
}

const NO_STATISTICS: ResolvedStatistics = {
  transactions: 0, cacheHits: 0, cacheMisses: 0, currentCacheSize: 0, failedTransactions: 0,
  secureTransactions: 0, insecureTransactions: 0, bogusTransactions: 0, indeterminateTransactions: 0,
};

export function defaultLinkConfig(): ResolvedLinkConfig {
  return {
    dnsServers: [],
    domains: [],
    defaultRoute: null,
    llmnr: null,
    mdns: null,
    dnssec: null,
    dnsOverTls: null,
    negativeTrustAnchors: [],
    fromNetworkd: false,
  };
}

export function defaultGlobalConfig(): ResolvedGlobalConfig {
  return {
    dnsServers: [],
    fallbackDns: [],
    domains: [],
    llmnr: 'no',
    mdns: 'no',
    dnssec: 'no',
    dnsOverTls: 'no',
    cacheMode: 'no-negative',
    dnsStubListener: 'yes',
    dnsStubListenerExtra: [],
    readEtcHosts: true,
    resolveUnicastSingleLabel: false,
    cacheFromLocalhost: false,
    staleRetentionUsec: 0,
  };
}

/** L'adresse du stub. Le résolveur NSS ne laisse passer qu'elle en 127.*. */
export const STUB_ADDRESS = '127.0.0.53';
export const RESOLVED_CONF_PATH = '/etc/systemd/resolved.conf';
export const RUN_STUB_RESOLV = '/run/systemd/resolve/stub-resolv.conf';
export const RUN_UPSTREAM_RESOLV = '/run/systemd/resolve/resolv.conf';
const ETC_RESOLV_CONF = '/etc/resolv.conf';
const RESOLVED_RUN_DIRECTORY = 'run/systemd/resolve/';
const RESOLV_CONF_MAX_SERVERS = 3;
const TOO_MANY_SERVERS = '# Too many DNS servers configured, the following entries may be ignored.\n';
const STUB_PURPOSE = `# This is a dynamic resolv.conf file for connecting local clients to the
# internal DNS stub resolver of systemd-resolved. This file lists all
# configured search domains.
#
# Run "resolvectl status" to see details about the uplink DNS servers
# currently in use.
`;
const UPLINK_PURPOSE = `# This is a dynamic resolv.conf file for connecting local clients directly to
# all known uplink DNS servers. This file lists all configured search domains.
`;

function resolvConfHeading(path: string, purpose: string): string {
  return `# This is ${path} managed by man:systemd-resolved(8).
# Do not edit.
#
# This file might be symlinked as /etc/resolv.conf. If you're looking at
# /etc/resolv.conf and seeing this text, you have followed the symlink.
#
${purpose}#
# Third party programs should typically not access this file directly, but only
# through the symlink at /etc/resolv.conf. To manage man:resolv.conf(5) in a
# different way, replace this symlink by a static file or a different symlink.
#
# See man:systemd-resolved.service(8) for details about the supported modes of
# operation for /etc/resolv.conf.

`;
}

export interface ResolverLinkDeclaration {
  readonly servers: readonly string[];
  readonly domains: readonly string[];
  readonly useDns: boolean;
}

export function resolvConfFollowsResolved(vfs: { lstat(path: string): { type: string; target: string } | null }): boolean {
  const node = vfs.lstat(ETC_RESOLV_CONF);
  return node !== null && node.type === 'symlink' && node.target.includes(RESOLVED_RUN_DIRECTORY);
}

export type ResolvedQtype = string;

export interface ResolvedQueryOutcome {
  addresses: string[];
  records: readonly ResourceRecord<ResourceRecordData>[];
  authorities: readonly ResourceRecord<ResourceRecordData>[];
  additionals: readonly ResourceRecord<ResourceRecordData>[];
  /** D'où vient la réponse — `resolvectl query` le dit à l'opérateur. */
  origin: 'cache' | 'network' | 'hosts' | 'none';
  link: string | null;
  recordLinks?: readonly (string | null)[];
  server: string | null;
  /**
   * Verdict DNSSEC de la réponse. `unset` quand le mode est `no` : on n'a
   * pas validé, ce qui n'est pas la même chose qu'avoir validé et trouvé
   * la zone non signée (`insecure`).
   */
  dnssec: DnssecStatus | 'unset';
  /** True quand la réponse a voyagé chiffrée (DNS-over-TLS). */
  encrypted: boolean;
  /**
   * Par quel protocole la réponse est venue. `resolvectl query` le dit à
   * l'opérateur, et c'est la seule façon de distinguer un nom résolu par
   * le lien d'un nom résolu par un serveur.
   */
  protocol: 'dns' | 'llmnr' | 'mdns';
  /**
   * Ce que l'amont a répondu. `nodata` — le nom existe mais pas pour ce
   * type — ne se confond pas avec `nxdomain` : une recherche A+AAAA dont
   * seule la moitié existe est le cas courant, pas une erreur.
   */
  verdict: 'answer' | 'nodata' | 'nxdomain' | 'failure';
  rcode?: number;
  /** Motif du refus, quand la réponse a été écartée. */
  refusedBecause?: ResolutionRefusal;
}

export type ResolutionRefusal = 'bogus' | 'unsigned-but-required' | 'no-encrypted-transport' | 'no-servers' | 'sources-off';

export type ResolutionProtocol = 'dns' | 'llmnr' | 'mdns';

export interface ResolutionRequest {
  readonly link?: string | null;
  readonly protocols?: ReadonlySet<ResolutionProtocol>;
  readonly validate?: boolean;
  readonly synthesize?: boolean;
  readonly cache?: boolean;
  readonly network?: boolean;
}

export interface SyntheticAnswer {
  readonly verdict: 'answer' | 'nodata' | 'nxdomain';
  readonly records: readonly ResourceRecord<ResourceRecordData>[];
  readonly links: readonly (string | null)[];
}

const UNFILTERED: ResolutionRequest = {};
const LINK_DEFAULTS: Readonly<Record<'llmnr' | 'mdns', TriState>> = { llmnr: 'yes', mdns: 'no' };

export type UpstreamAnswer = DnsReply;

export interface ResolvedDeps {
  /** Interroge réellement un serveur sur le câble. Null = pas de réponse. */
  queryUpstream(
    server: string, name: string, qtype: ResolvedQtype,
    dnssecOk: boolean, encrypted: boolean,
  ): Promise<UpstreamAnswer | null>;
  /**
   * Variante synchrone, utilisée quand il n'y a rien à valider. Valider
   * coûte des allers-retours supplémentaires vers le haut de la chaîne,
   * donc la validation impose le chemin asynchrone ; sans elle, le
   * résolveur NSS synchrone du système peut continuer d'interroger le
   * stub dans la même pile d'appel.
   */
  queryUpstreamSync?(server: string, name: string, qtype: ResolvedQtype): UpstreamAnswer | null;
  /** Valide une réponse signée en remontant la chaîne de confiance. */
  validate?(records: readonly ResourceRecord<ResourceRecordData>[]): Promise<DnssecStatus>;
  /**
   * True quand une ancre de confiance est posée. Sans ancre, aucune
   * chaîne ne peut aboutir : il n'y a donc rien à valider, et le chemin
   * synchrone reste ouvert.
   */
  hasTrustAnchors?(): boolean;
  /** Interroge le lien en LLMNR (RFC 4795) — noms mono-label. */
  resolveLlmnr?(name: string, qtype: 'A' | 'AAAA'): Promise<string[] | null>;
  /** Interroge le lien en mDNS (RFC 6762) — noms `.local`. */
  resolveMdns?(name: string): Promise<string[]>;
  queryMdns?(name: string, qtype: ResolvedQtype): Promise<readonly ResourceRecord<ResourceRecordData>[]>;
  interfaces?(): readonly string[];
  relevantInterfaces?(): readonly string[];
  synthesize?(name: string, qtype: ResolvedQtype): SyntheticAnswer | null;
  now?(): number;
  /** Cherche un nom dans `/etc/hosts` : `known` dit qu'il y figure, `addresses` ce qui répond au type demandé. */
  hostsLookup?(name: string, qtype: ResolvedQtype): { known: boolean; addresses: string[] };
}

function labelCount(name: string): number {
  return name === '' ? 0 : name.split('.').length;
}

function isKeptOffTheNetwork(name: string): boolean {
  return isLocalhostName(name) || /(^|\.)(invalid|0\.in-addr\.arpa|127\.in-addr\.arpa)$/.test(name)
    || name === '_gateway' || name === '_outbound' || name === '255.255.255.255.in-addr.arpa' || /^[01](\.0){31}\.ip6\.arpa$/.test(name);
}

/** True pour un nom du domaine `.local`, terrain exclusif de mDNS. */
export function isMdnsName(name: string): boolean {
  const n = name.toLowerCase().replace(/\.$/, '');
  return n === 'local' || n.endsWith('.local');
}

/** True pour un nom mono-label, seul terrain de LLMNR. */
export function isLlmnrName(name: string): boolean {
  const n = name.toLowerCase().replace(/\.$/, '');
  return n !== '' && !n.includes('.');
}

const RESOLVED_CACHE_LIMITS: DnsCacheLimits = {
  ...DEFAULT_CACHE_LIMITS, maxTtlSeconds: 7200, maxNegativeTtlSeconds: 7200,
};
const STRANGE_RCODE_TTL_SECONDS = 10;
const SYNTHETIC_TTL_SECONDS = 0;
const LINK_LOCAL_TTL_SECONDS = { llmnr: 30, mdns: 120 } as const;
const USEC_PER_MILLISECOND = 1000;
const MILLIS_PER_SECOND = 1000;

interface Asked {
  readonly answer: UpstreamAnswer | null;
  readonly server: string | null;
  readonly encrypted: boolean;
  readonly strange: boolean;
  readonly strictRefusals: number;
  readonly rcode?: number;
}

function typeOf(qtype: ResolvedQtype): number {
  return rrTypeFromName(qtype) ?? RRType.A;
}

function isAddressType(qtype: ResolvedQtype): boolean {
  return qtype === 'A' || qtype === 'AAAA';
}

function addressesOf(records: readonly ResourceRecord<ResourceRecordData>[], qtype: ResolvedQtype): string[] {
  if (!isAddressType(qtype)) return [];
  const wanted = typeOf(qtype);
  return records.filter((rr) => rr.data.type === wanted).map((rr) => (rr.data as ARecordData | AaaaRecordData).address.toString());
}

function addressRecords(
  name: string, qtype: ResolvedQtype, addresses: readonly string[], ttl: number,
): ResourceRecord<ResourceRecordData>[] {
  return addresses.map((address) => (qtype === 'AAAA' ? makeAaaaRecord(name, ttl, address) : makeARecord(name, ttl, address)));
}

function outcomeOf(fields: Partial<ResolvedQueryOutcome>): ResolvedQueryOutcome {
  return {
    addresses: [], records: [], authorities: [], additionals: [], origin: 'none', link: null, server: null,
    dnssec: 'unset', encrypted: false, protocol: 'dns', verdict: 'failure', ...fields,
  };
}

interface Envelope {
  readonly authorities: readonly ResourceRecord<ResourceRecordData>[];
  readonly additionals: readonly ResourceRecord<ResourceRecordData>[];
  readonly storedAtMs: number;
}

function flattened(
  records: readonly ResourceRecord<ResourceRecordData>[], authorities: readonly ResourceRecord<ResourceRecordData>[],
  additionals: readonly ResourceRecord<ResourceRecordData>[],
): { records: ResourceRecord<ResourceRecordData>[]; authorities: ResourceRecord<ResourceRecordData>[]; additionals: ResourceRecord<ResourceRecordData>[] } {
  const smallest = Math.min(...[...records, ...authorities, ...additionals].map((rr) => rr.ttl));
  const equalised = (rrs: readonly ResourceRecord<ResourceRecordData>[]) => rrs.map((rr) => ({ ...rr, ttl: smallest }));
  return { records: equalised(records), authorities: equalised(authorities), additionals: equalised(additionals) };
}

function usable(answer: UpstreamAnswer): boolean {
  return answer.rcode === DnsRcode.NOERROR || answer.rcode === DnsRcode.NXDOMAIN;
}

function verdictOf(answer: UpstreamAnswer, qtype: ResolvedQtype): ResolvedQueryOutcome['verdict'] {
  if (answer.rcode === DnsRcode.NXDOMAIN) return 'nxdomain';
  if (answer.rcode !== DnsRcode.NOERROR) return 'failure';
  const wanted = typeOf(qtype);
  return answer.answers.some((rr) => wanted === RRType.ANY || rr.data.type === wanted) ? 'answer' : 'nodata';
}

export class ResolvedService {
  private global = defaultGlobalConfig();
  private readonly links = new Map<string, ResolvedLinkConfig>();
  private readonly cache: DnsCache;
  private readonly envelopes = new Map<string, Envelope>();
  private readonly currentServers = new Map<string, string>();
  private stats: ResolvedStatistics = { ...NO_STATISTICS };
  logLevel = 'info';

  constructor(private readonly deps: ResolvedDeps) {
    this.cache = new DnsCache(
      () => this.now(), () => RESOLVED_CACHE_LIMITS, () => this.global.staleRetentionUsec / USEC_PER_MILLISECOND,
    );
  }

  private now(): number {
    return (this.deps.now ?? (() => simulationNowMs()))();
  }

  setGlobal(cfg: ResolvedGlobalConfig): void { this.global = cfg; }
  getGlobal(): Readonly<ResolvedGlobalConfig> { return this.global; }

  linkConfig(iface: string): ResolvedLinkConfig {
    let cfg = this.links.get(iface);
    if (!cfg) { cfg = defaultLinkConfig(); this.links.set(iface, cfg); }
    return cfg;
  }

  listLinks(): ReadonlyMap<string, ResolvedLinkConfig> { return this.links; }

  /** `resolvectl revert <lien>` — retire tout ce qui a été posé sur ce lien. */
  revertLink(iface: string): void { this.links.set(iface, defaultLinkConfig()); }

  /**
   * Le lien dont un `Domains=` couvre le nom gagne ; sinon un lien
   * `default-route` ; sinon le global ; sinon `FallbackDNS`. C'est la
   * règle de systemd, et c'est elle qui rend `status` lisible.
   */
  selectServer(name: string): { server: string | null; link: string | null } {
    const { servers, link } = this.selectServers(name);
    return { server: servers[0] ?? null, link };
  }

  selectServers(name: string): { servers: string[]; link: string | null } {
    const routed = this.routeServers(name);
    const current = this.currentServers.get(routed.link ?? '');
    const at = current === undefined ? -1 : routed.servers.indexOf(current);
    return at <= 0 ? routed : { ...routed, servers: [...routed.servers.slice(at), ...routed.servers.slice(0, at)] };
  }

  currentServerOf(link: string | null): string | null {
    const listed = link === null ? this.global.dnsServers : this.links.get(link)?.dnsServers ?? [];
    const current = this.currentServers.get(link ?? '');
    return current !== undefined && listed.includes(current) ? current : null;
  }

  resetServerFeatures(): void { this.currentServers.clear(); }

  isDefaultRoute(link: string): boolean {
    const cfg = this.links.get(link);
    if (cfg === undefined) return false;
    return cfg.defaultRoute ?? (cfg.dnsServers.length > 0 && !cfg.domains.some((domain) => domain.startsWith('~')));
  }

  searchDomains(): string[] {
    return [...new Set([...this.global.domains, ...[...this.links.values()].flatMap((link) => link.domains)])].filter((domain) => !domain.startsWith('~'));
  }

  private onLink(link: string): { servers: string[]; link: string | null } {
    return { servers: [...(this.links.get(link)?.dnsServers ?? [])], link };
  }

  private routeServers(name: string): { servers: string[]; link: string | null } {
    const fqdn = name.toLowerCase().replace(/\.$/, '');
    const scopes: Array<{ link: string | null; servers: readonly string[]; domains: readonly string[]; defaultRoute: boolean }> = [
      ...[...this.links].map(([link, cfg]) => ({ link, servers: cfg.dnsServers, domains: cfg.domains, defaultRoute: this.isDefaultRoute(link) })),
      { link: null, servers: this.global.dnsServers, domains: this.global.domains, defaultRoute: true },
    ].filter((scope) => scope.servers.length > 0);
    const matchOf = (domains: readonly string[]): number => Math.max(-1, ...domains
      .map((raw) => raw.replace(/^~/, '').toLowerCase().replace(/\.$/, ''))
      .filter((domain) => domain === '' || fqdn === domain || fqdn.endsWith(`.${domain}`))
      .map(labelCount));
    const best = Math.max(-1, ...scopes.map((scope) => matchOf(scope.domains)));
    const chosen = best >= 0 ? scopes.find((scope) => matchOf(scope.domains) === best) : scopes.find((scope) => scope.defaultRoute);
    if (chosen !== undefined) return { servers: [...chosen.servers], link: chosen.link };
    if (scopes.length > 0) return { servers: [], link: null };
    if (this.global.fallbackDns.length > 0) return { servers: [...this.global.fallbackDns], link: null };
    return { servers: [], link: null };
  }

  /**
   * Le mode DNSSEC effectif pour un lien : le réglage du lien l'emporte
   * sur le global, comme chez systemd.
   */
  dnssecModeFor(link: string | null): DnssecMode {
    if (link) {
      const cfg = this.links.get(link);
      if (cfg?.dnssec) return cfg.dnssec;
    }
    return this.global.dnssec;
  }

  /** Le réglage LLMNR effectif : celui du lien s'il est posé, sinon le global. */
  llmnrFor(link: string | null): TriState {
    return link === null ? this.global.llmnr : this.links.get(link)?.llmnr ?? LINK_DEFAULTS.llmnr;
  }

  /** Le réglage mDNS effectif : celui du lien s'il est posé, sinon le global. */
  mdnsFor(link: string | null): TriState {
    return link === null ? this.global.mdns : this.links.get(link)?.mdns ?? LINK_DEFAULTS.mdns;
  }

  /**
   * Le mode DNS-over-TLS effectif pour un lien : le réglage du lien
   * l'emporte sur le global, comme pour DNSSEC.
   */
  dnsOverTlsModeFor(link: string | null): DnsOverTlsMode {
    if (link) {
      const cfg = this.links.get(link);
      if (cfg?.dnsOverTls) return cfg.dnsOverTls;
    }
    return this.global.dnsOverTls;
  }

  /**
   * True quand la requête ne peut pas se régler dans la pile d'appel :
   * chiffrer demande une poignée de main TCP, valider demande de remonter
   * la chaîne. Les deux imposent l'asynchrone.
   */
  requiresAsync(link: string | null, name?: string): boolean {
    return this.willValidate(link, name) || this.dnsOverTlsModeFor(link) !== 'no';
  }

  /** True quand une requête pour ce lien passera par la validation. */
  willValidate(link: string | null, name?: string): boolean {
    if (this.dnssecModeFor(link) === 'no') return false;
    if (this.deps.validate === undefined) return false;
    if (name !== undefined && this.underNegativeTrustAnchor(link, name)) return false;
    return this.deps.hasTrustAnchors?.() ?? true;
  }

  /** True si le nom tombe sous une ancre négative posée sur ce lien. */
  underNegativeTrustAnchor(link: string | null, name: string): boolean {
    const anchors = link ? this.links.get(link)?.negativeTrustAnchors ?? [] : [];
    const fqdn = name.toLowerCase().replace(/\.$/, '');
    return anchors.some((raw) => {
      const domain = raw.toLowerCase().replace(/\.$/, '');
      return domain !== '' && (fqdn === domain || fqdn.endsWith(`.${domain}`));
    });
  }

  private cacheEnabled(): boolean { return this.global.cacheMode !== 'no'; }

  private mayRemember(server: string | null): boolean {
    if (!this.cacheEnabled()) return false;
    return server === null || !isLoopbackServer(server) || this.global.cacheFromLocalhost;
  }

  private liveEnvelope(key: string, qtype: ResolvedQtype): Pick<Envelope, 'authorities' | 'additionals'> {
    const held = this.envelopes.get(this.envelopeKey(key, qtype));
    if (held === undefined) return { authorities: [], additionals: [] };
    const elapsed = Math.floor((this.now() - held.storedAtMs) / MILLIS_PER_SECOND);
    const decayed = (rrs: readonly ResourceRecord<ResourceRecordData>[]) => rrs.map((rr) => ({ ...rr, ttl: rr.ttl - elapsed })).filter((rr) => rr.ttl > 0);
    return { authorities: decayed(held.authorities), additionals: decayed(held.additionals) };
  }

  private envelopeKey(key: string, qtype: ResolvedQtype): string {
    return `${key}|${typeOf(qtype)}`;
  }

  private fromCache(known: DnsCacheLookup, key: string, qtype: ResolvedQtype): ResolvedQueryOutcome {
    if (known.kind === 'hit') {
      const envelope = this.liveEnvelope(key, qtype);
      const equal = flattened(known.records, envelope.authorities, envelope.additionals);
      return outcomeOf({
        addresses: addressesOf(equal.records, qtype), records: equal.records, authorities: equal.authorities, additionals: equal.additionals,
        origin: 'cache', dnssec: known.security ?? 'unset', encrypted: known.origin?.encrypted ?? false,
        protocol: known.origin?.protocol ?? 'dns', verdict: 'answer',
      });
    }
    if (known.kind === 'negative') {
      const equal = flattened(known.aliases ?? [], [known.soa], []);
      return outcomeOf({
        records: equal.records, authorities: equal.authorities, origin: 'cache',
        verdict: known.rcode === DnsRcode.NXDOMAIN ? 'nxdomain' : 'nodata',
      });
    }
    return outcomeOf({ origin: 'cache', rcode: DnsRcode.SERVFAIL });
  }

  private cachedOutcome(key: string, qtype: ResolvedQtype): ResolvedQueryOutcome | null {
    if (!this.cacheEnabled()) return null;
    const known = this.cache.lookup(key, typeOf(qtype));
    if (known.kind === 'miss') return null;
    this.stats.cacheHits++;
    return this.fromCache(known, key, qtype);
  }

  private staleOutcome(key: string, qtype: ResolvedQtype): ResolvedQueryOutcome | null {
    if (!this.cacheEnabled() || this.global.staleRetentionUsec <= 0) return null;
    const known = this.cache.lookup(key, typeOf(qtype), true);
    return known.kind === 'hit' && known.stale === true ? this.fromCache(known, key, qtype) : null;
  }

  private fromHosts(key: string, qtype: ResolvedQtype): ResolvedQueryOutcome | null {
    if (!this.global.readEtcHosts || this.deps.hostsLookup === undefined || !isAddressType(qtype)) return null;
    const found = this.deps.hostsLookup(key, qtype);
    if (!found.known) return null;
    return outcomeOf({
      addresses: found.addresses, records: addressRecords(key, qtype, found.addresses, SYNTHETIC_TTL_SECONDS),
      origin: 'hosts', dnssec: 'secure', encrypted: true, verdict: found.addresses.length > 0 ? 'answer' : 'nodata',
    });
  }

  private refusesUnicast(key: string, qtype: ResolvedQtype): boolean {
    return isAddressType(qtype) && isLlmnrName(key) && !this.global.resolveUnicastSingleLabel;
  }

  private counted(outcome: ResolvedQueryOutcome): ResolvedQueryOutcome {
    if (outcome.verdict !== 'answer') this.stats.failedTransactions++;
    return outcome;
  }

  private failed(fields: Partial<ResolvedQueryOutcome> = {}): ResolvedQueryOutcome {
    return this.counted(outcomeOf(fields));
  }

  private conclude(
    key: string, qtype: ResolvedQtype, answer: UpstreamAnswer,
    via: { link: string | null; server: string; dnssec: DnssecStatus | 'unset'; encrypted: boolean },
  ): ResolvedQueryOutcome {
    const verdict = verdictOf(answer, qtype);
    const negative = verdict !== 'answer';
    if (this.mayRemember(via.server) && !(negative && this.global.cacheMode === 'no-negative')) {
      this.cache.storeReply(key, typeOf(qtype), answer, {
        security: via.dnssec === 'unset' ? undefined : via.dnssec, trust: 'answer',
        origin: { protocol: 'dns', encrypted: via.encrypted },
      });
    }
    if (verdict === 'nxdomain') this.stats.failedTransactions++;
    this.currentServers.set(via.link ?? '', via.server);
    const companions = negative ? [] : [...answer.authorities, ...(answer.additionals ?? [])];
    if (companions.length > 0 && this.mayRemember(via.server)) {
      this.envelopes.set(this.envelopeKey(key, qtype), {
        authorities: answer.authorities, additionals: answer.additionals ?? [], storedAtMs: this.now(),
      });
    }
    return outcomeOf({
      addresses: addressesOf(answer.answers, qtype), records: answer.answers,
      authorities: answer.authorities, additionals: negative ? [] : answer.additionals ?? [], origin: 'network', link: via.link, server: via.server,
      dnssec: via.dnssec, encrypted: via.encrypted, verdict,
    });
  }

  private noAnswer(
    key: string, qtype: ResolvedQtype, link: string | null, servers: readonly string[], asked: Asked,
  ): ResolvedQueryOutcome {
    const stale = this.staleOutcome(key, qtype);
    if (stale !== null) return stale;
    if (asked.strange && this.mayRemember(null)) this.cache.storeServfail(key, typeOf(qtype), STRANGE_RCODE_TTL_SECONDS);
    return this.failed({ link, server: servers[0] ?? null, ...(asked.rcode === undefined ? {} : { rcode: asked.rcode }) });
  }

  private askSync(servers: readonly string[], key: string, qtype: ResolvedQtype): Asked | null {
    let rcode: number | undefined;
    for (const server of servers) {
      const reply = this.deps.queryUpstreamSync!(server, key, qtype);
      if (reply === null) return null;
      if (usable(reply)) return { answer: reply, server, encrypted: false, strange: rcode !== undefined, strictRefusals: 0 };
      rcode ??= reply.rcode;
    }
    return { answer: null, server: null, encrypted: false, strange: rcode !== undefined, strictRefusals: 0, rcode };
  }

  private countTransaction(): void {
    this.stats.transactions++;
    if (this.cacheEnabled()) this.stats.cacheMisses++;
  }

  private synthesized(key: string, qtype: ResolvedQtype, outcome: ResolvedQueryOutcome): ResolvedQueryOutcome {
    const unresolved = outcome.verdict === 'nxdomain' || (outcome.verdict === 'failure' && (outcome.refusedBecause === undefined || outcome.refusedBecause === 'no-servers'));
    const synthetic = unresolved ? this.deps.synthesize?.(key, qtype) ?? null : null;
    if (synthetic === null) return outcome;
    return outcomeOf({
      addresses: addressesOf(synthetic.records, qtype), records: synthetic.records, recordLinks: synthetic.links,
      origin: 'hosts', dnssec: 'secure', encrypted: true, verdict: synthetic.verdict,
    });
  }

  resolveSync(name: string, qtype: ResolvedQtype = 'A'): ResolvedQueryOutcome | null {
    const key = name.toLowerCase().replace(/\.$/, '');
    const outcome = this.lookUpSync(key, qtype);
    return outcome === null ? null : this.synthesized(key, qtype, outcome);
  }

  private lookUpSync(key: string, qtype: ResolvedQtype): ResolvedQueryOutcome | null {
    const hosts = this.fromHosts(key, qtype);
    if (hosts !== null) return hosts;
    const known = this.cachedOutcome(key, qtype);
    if (known !== null) {
      this.stats.transactions++;
      return known;
    }
    if (isKeptOffTheNetwork(key)) return this.failed({ refusedBecause: 'no-servers' });
    if (this.usesLinkLocal(key) || this.refusesUnicast(key, qtype)) return null;
    const { servers, link } = this.selectServers(key);
    if (this.requiresAsync(link, key) || !this.deps.queryUpstreamSync) return null;
    if (servers.some((server) => (parseDnsServerWord(server)?.port ?? 0) !== 0)) return null;

    if (servers.length === 0) return this.failed({ refusedBecause: 'no-servers' });
    const asked = this.askSync(servers, key, qtype);
    if (asked === null) return null;
    this.countTransaction();
    if (asked.answer === null) return this.noAnswer(key, qtype, link, servers, asked);
    return this.conclude(key, qtype, asked.answer, { link, server: asked.server!, dnssec: 'unset', encrypted: false });
  }

  linkLocalMode(protocol: 'llmnr' | 'mdns', link: string): TriState {
    const modes = protocol === 'llmnr' ? [this.global.llmnr, this.llmnrFor(link)] : [this.global.mdns, this.mdnsFor(link)];
    if (modes.includes('no')) return 'no';
    return modes.includes('resolve') ? 'resolve' : 'yes';
  }

  linkLocalEnabled(protocol: 'llmnr' | 'mdns', wanted: TriState[] = ['yes', 'resolve'], only: string | null = null): boolean {
    return (only !== null ? [only] : this.multicastLinks()).some((link) => wanted.includes(this.linkLocalMode(protocol, link)));
  }

  holdsLinkLocalPort(protocol: 'llmnr' | 'mdns'): boolean {
    return (this.deps.interfaces?.() ?? [...this.links.keys()]).some((link) => this.linkLocalMode(protocol, link) !== 'no');
  }

  private multicastLinks(): readonly string[] {
    return this.deps.relevantInterfaces?.() ?? this.deps.interfaces?.() ?? [...this.links.keys()];
  }

  usesLinkLocal(name: string, link: string | null = null): 'llmnr' | 'mdns' | null {
    if (isMdnsName(name)) return this.deps.resolveMdns !== undefined && this.linkLocalEnabled('mdns', ['yes', 'resolve'], link) ? 'mdns' : null;
    if (isLlmnrName(name)) return this.deps.resolveLlmnr !== undefined && this.linkLocalEnabled('llmnr', ['yes', 'resolve'], link) ? 'llmnr' : null;
    return null;
  }

  private async askInOrder(
    servers: readonly string[], key: string, qtype: ResolvedQtype, wantDnssec: boolean, tls: DnsOverTlsMode,
  ): Promise<Asked> {
    let strange = false;
    let strictRefusals = 0;
    let rcode: number | undefined;
    for (const server of servers) {
      let reply: UpstreamAnswer | null = null;
      let encrypted = false;
      if (tls !== 'no') {
        reply = await this.deps.queryUpstream(server, key, qtype, wantDnssec, true);
        encrypted = reply !== null;
      }
      if (reply === null && tls === 'yes') {
        strictRefusals++;
        continue;
      }
      if (reply === null) reply = await this.deps.queryUpstream(server, key, qtype, wantDnssec, false);
      if (reply === null) continue;
      if (usable(reply)) return { answer: reply, server, encrypted, strange, strictRefusals };
      strange = true;
      rcode ??= reply.rcode;
    }
    return { answer: null, server: null, encrypted: false, strange, strictRefusals, rcode };
  }

  private async viaLinkLocal(
    protocol: 'llmnr' | 'mdns', key: string, link: string | null, qtype: ResolvedQtype,
  ): Promise<ResolvedQueryOutcome> {
    const reached = link ?? this.linkOf(protocol);
    if (protocol === 'mdns' && !isAddressType(qtype)) {
      const records = await (this.deps.queryMdns?.(key, qtype) ?? Promise.resolve([]));
      return records.length === 0
        ? outcomeOf({ link: reached, protocol })
        : outcomeOf({ records, origin: 'network', link: reached, protocol, verdict: 'answer' });
    }
    if (protocol === 'llmnr' && isAddressType(qtype)) {
      const announced = await this.deps.resolveLlmnr!(key, qtype === 'AAAA' ? 'AAAA' : 'A');
      return announced === null ? outcomeOf({ link: reached, protocol }) : this.finishLinkLocal(protocol, key, reached, qtype, announced, 'nodata');
    }
    const addresses = protocol === 'mdns' && qtype === 'A' ? await this.deps.resolveMdns!(key) : [];
    return this.finishLinkLocal(protocol, key, reached, qtype, addresses, qtype === 'A' ? 'failure' : 'nodata');
  }

  private linkOf(protocol: 'llmnr' | 'mdns'): string | null {
    return this.multicastLinks().find((link) => this.linkLocalMode(protocol, link) !== 'no') ?? null;
  }

  async resolve(name: string, qtype: ResolvedQtype = 'A', request: ResolutionRequest = UNFILTERED): Promise<ResolvedQueryOutcome> {
    const key = name.toLowerCase().replace(/\.$/, '');
    const outcome = await this.lookUp(key, qtype, request);
    return request.synthesize === false ? outcome : this.synthesized(key, qtype, outcome);
  }

  private async lookUp(key: string, qtype: ResolvedQtype, request: ResolutionRequest): Promise<ResolvedQueryOutcome> {
    const hosts = request.synthesize === false ? null : this.fromHosts(key, qtype);
    if (hosts !== null) return hosts;
    if (isKeptOffTheNetwork(key)) return this.failed({ refusedBecause: 'no-servers' });
    const allows = (protocol: ResolutionProtocol): boolean => request.protocols === undefined || request.protocols.has(protocol);
    const only = request.link ?? null;
    const known = request.cache === false ? null : this.cachedOutcome(key, qtype);
    if (known !== null && allows(known.protocol)) {
      this.stats.transactions++;
      return known;
    }
    if (request.network === false) return this.failed({ refusedBecause: 'sources-off' });

    const routed = only === null ? this.selectServers(key) : this.onLink(only);
    const { servers, link } = allows('dns') ? routed : { servers: [], link: routed.link };

    const candidate = this.usesLinkLocal(key, only);
    const linkLocal = candidate !== null && allows(candidate) ? candidate : null;
    if (linkLocal !== null || servers.length > 0) this.countTransaction();
    if (linkLocal === 'mdns') return this.counted(await this.viaLinkLocal('mdns', key, only, qtype));
    if (linkLocal === 'llmnr' && (servers.length === 0 || this.refusesUnicast(key, qtype))) {
      return this.counted(await this.viaLinkLocal('llmnr', key, only, qtype));
    }
    if (this.refusesUnicast(key, qtype) || servers.length === 0) return this.failed({ refusedBecause: 'no-servers' });
    this.currentServers.set(link ?? '', servers[0]);

    const mode = this.dnssecModeFor(link);
    const wantDnssec = request.validate !== false && this.willValidate(link, key);
    const tls = this.dnsOverTlsModeFor(link);
    const asked = await this.askInOrder(servers, key, qtype, wantDnssec, tls);

    if (asked.answer === null && tls === 'yes' && asked.strictRefusals > 0) {
      return this.failed({ link, server: servers[0], refusedBecause: 'no-encrypted-transport' });
    }
    if (asked.answer === null) {
      const stale = this.staleOutcome(key, qtype);
      if (stale !== null) return stale;
      if (linkLocal === 'llmnr') {
        const viaLink = await this.viaLinkLocal('llmnr', key, link, qtype);
        if (viaLink.verdict === 'answer') return viaLink;
      }
      return this.noAnswer(key, qtype, link, servers, asked);
    }

    const answer = asked.answer;
    const { server, encrypted } = asked;
    if (verdictOf(answer, qtype) !== 'answer' && linkLocal === 'llmnr') {
      const viaLink = await this.viaLinkLocal('llmnr', key, link, qtype);
      if (viaLink.verdict === 'answer') return viaLink;
    }

    let dnssec: DnssecStatus | 'unset' = 'unset';
    if (wantDnssec && verdictOf(answer, qtype) === 'answer') {
      dnssec = await this.deps.validate!(answer.answers);
      if (dnssec === 'secure') this.stats.secureTransactions++;
      else if (dnssec === 'insecure') this.stats.insecureTransactions++;
      else if (dnssec === 'bogus') this.stats.bogusTransactions++;
      else this.stats.indeterminateTransactions++;
      if (dnssec === 'bogus') {
        return this.failed({ link, server: server!, dnssec, encrypted, refusedBecause: 'bogus' });
      }
      if (dnssec === 'insecure' && mode === 'yes') {
        return this.failed({ link, server: server!, dnssec, encrypted, refusedBecause: 'unsigned-but-required' });
      }
    }
    return this.conclude(key, qtype, answer, { link, server: server!, dnssec, encrypted });
  }

  private finishLinkLocal(
    protocol: 'llmnr' | 'mdns', key: string, link: string | null, qtype: ResolvedQtype, addresses: readonly string[], whenEmpty: 'failure' | 'nodata',
  ): ResolvedQueryOutcome {
    if (addresses.length === 0) return outcomeOf({ link, verdict: whenEmpty, protocol });
    const records = addressRecords(key, qtype, addresses, LINK_LOCAL_TTL_SECONDS[protocol]);
    if (this.mayRemember(null)) {
      this.cache.storePositive(records, key, undefined, 'answer', { protocol, encrypted: false });
    }
    return outcomeOf({
      addresses: [...addresses], records, origin: 'network', link, protocol, verdict: 'answer',
    });
  }

  flushCaches(): void {
    this.cache.flush();
    this.envelopes.clear();
    this.stats.currentCacheSize = 0;
  }

  private cacheItemCount(): number {
    const held = this.cache.snapshot();
    return held.recordSets.length + held.negatives.length;
  }

  statistics(): Readonly<ResolvedStatistics> {
    return { ...this.stats, currentCacheSize: this.cacheItemCount() };
  }

  resetStatistics(): void {
    this.stats = { ...NO_STATISTICS };
  }

  stubResolvConf(): string {
    return `${resolvConfHeading(RUN_STUB_RESOLV, STUB_PURPOSE)}nameserver ${STUB_ADDRESS}\noptions edns0 trust-ad\n${this.searchLine()}`;
  }

  private searchLine(): string {
    const search = this.searchDomains();
    return search.length === 0 ? 'search .\n' : `search ${search.join(' ')}\n`;
  }

  upstreamResolvConf(): string {
    const configured = [
      ...this.global.dnsServers,
      ...[...this.links].filter(([link]) => this.isDefaultRoute(link)).flatMap(([, cfg]) => cfg.dnsServers),
    ];
    const words = configured.length > 0 ? configured : this.global.fallbackDns;
    const servers = [...new Set(words.flatMap((word) => {
      const parsed = parseDnsServerWord(word);
      return parsed === null || parsed.port !== 0 ? [] : [parsed.address];
    }))];
    const listed = servers.map((server, index) => `${index === RESOLV_CONF_MAX_SERVERS ? TOO_MANY_SERVERS : ''}nameserver ${server}\n`).join('');
    return `${resolvConfHeading(RUN_UPSTREAM_RESOLV, UPLINK_PURPOSE)}${listed === '' ? '# No DNS servers known.\n' : listed}${this.searchLine()}`;
  }
}
