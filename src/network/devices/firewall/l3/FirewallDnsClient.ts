import { PathClock } from '../../../core/time/PathClock';
import { IP_PROTO_UDP, type IPv4Packet, type UDPPacket } from '../../../core/types';
import { udpDatagram } from './FirewallEgress';
import {
  buildLegacyQueryMessage, nextDnsTransactionId, resourceRecordToLegacyRecord,
} from '../../../dns/compat/DnsWireCompat';
import { decodeDnsMessage, encodeDnsMessage } from '../../../dns/wire/DnsMessageCodec';
import { DEFAULT_CACHE_LIMITS, DnsCache } from '../../../dns/resolver/DnsCache';
import { resolutionFromCache, type ResolutionResult } from '../../../dns/resolver/RecursiveResolver';
import { DnsRcode } from '../../../dns/wire/DnsHeaderFlags';
import { RRType } from '../../../dns/wire/RRType';
import type {
  ResourceRecord, ResourceRecordData, SoaRecordData,
} from '../../../dns/wire/ResourceRecord';

export const DNS_PORT = 53;
const EPHEMERAL_BASE = 40000;

export type DnsAddressFamily = 'ipv4' | 'ipv6';

const QUERY_TYPE: Record<DnsAddressFamily, { readonly code: number; readonly name: 'A' | 'AAAA' }> = {
  ipv4: { code: RRType.A, name: 'A' },
  ipv6: { code: RRType.AAAA, name: 'AAAA' },
};

export interface FirewallDnsSettings {
  readonly primary: string;
  readonly secondary: string;
  readonly further?: readonly string[];
  readonly retries?: number;
  readonly timeoutMs?: number;
  readonly domain: string;
  readonly cacheNotFound?: boolean;
  readonly cacheTtlSeconds?: number;
}

export interface ResolvedFqdn {
  readonly fqdn: string;
  readonly addresses: readonly string[];
  readonly ttl: number;
}

export interface FirewallDnsDeps {
  send(destination: string, sourcePort: number, payload: Uint8Array): boolean;
  now(): number;
  learnedServers?(): readonly string[];
}

interface PendingQuery {
  readonly id: number;
  readonly qtype: number;
  readonly fqdn: string;
  readonly records: ResourceRecord<ResourceRecordData>[];
  rcode?: number;
  soa?: ResourceRecord<SoaRecordData>;
  late: boolean;
}

const LATE_REPLY_BACKLOG = 64;
const LATE_REPLY_POLLS = 2000;

const UNANSWERED: ResolutionResult = Object.freeze({ status: 'SERVFAIL', answers: [], fromCache: false });

function statusOfRcode(rcode: number): ResolutionResult['status'] {
  if (rcode === DnsRcode.NOERROR) return 'NOERROR';
  return rcode === DnsRcode.NXDOMAIN ? 'NXDOMAIN' : 'SERVFAIL';
}

function addressesOf(records: readonly ResourceRecord<ResourceRecordData>[], qtype: number): string[] {
  return records.flatMap(record => {
    if (record.data.type !== qtype) return [];
    const legacy = resourceRecordToLegacyRecord(record);
    return legacy === null ? [] : [legacy.value];
  });
}

export class FirewallDnsClient {
  private settings: FirewallDnsSettings = { primary: '', secondary: '', domain: '' };
  private readonly cache: DnsCache;
  private readonly asked = new Map<string, string>();
  private readonly inflight = new Map<number, PendingQuery>();
  private sourcePort = EPHEMERAL_BASE;

  constructor(private readonly deps: FirewallDnsDeps) {
    this.cache = new DnsCache(() => deps.now(), () => ({
      ...DEFAULT_CACHE_LIMITS,
      maxTtlSeconds: this.settings.cacheTtlSeconds ?? null,
      maxNegativeTtlSeconds: this.settings.cacheNotFound === true ? this.settings.cacheTtlSeconds ?? null : 0,
    }));
  }

  applySettings(settings: FirewallDnsSettings): void {
    this.settings = settings;
  }

  getSettings(): FirewallDnsSettings { return this.settings; }

  servers(): readonly string[] {
    const declared = [this.settings.primary, this.settings.secondary, ...(this.settings.further ?? [])];
    const learned = this.deps.learnedServers?.() ?? [];
    return [...new Set([...declared, ...learned])]
      .filter(server => server.length > 0 && server !== '0.0.0.0');
  }

  observe(packet: IPv4Packet): boolean {
    if (packet.protocol !== IP_PROTO_UDP) return false;

    const udp = packet.payload as UDPPacket | undefined;
    if (udp?.type !== 'udp' || udp.sourcePort !== DNS_PORT) return false;
    if (!(udp.payload instanceof Uint8Array)) return false;

    let response;
    try {
      response = decodeDnsMessage(udp.payload);
    } catch {
      return false;
    }
    const waiting = this.inflight.get(response.id);
    if (!waiting) return false;

    for (const answer of response.answers) {
      if (answer.data.type === waiting.qtype) waiting.records.push(answer);
    }
    waiting.rcode = response.flags.rcode;
    const soa = response.authorities.find(record => record.data.type === RRType.SOA);
    if (soa !== undefined) waiting.soa = soa as ResourceRecord<SoaRecordData>;
    if (waiting.late) this.settleLate(waiting);
    return true;
  }

  private settleLate(query: PendingQuery): void {
    this.inflight.delete(query.id);
    if (query.records.length > 0) this.cache.storePositive(query.records, query.fqdn);
    else if (query.rcode !== undefined && query.soa !== undefined) this.cache.storeNegative(query.fqdn, query.qtype, query.rcode, query.soa);
  }

  awaitingReply(fqdn: string, family: DnsAddressFamily = 'ipv4'): boolean {
    const code = QUERY_TYPE[family].code;
    return [...this.inflight.values()].some(query => query.fqdn === fqdn && query.qtype === code);
  }

  async resolveAwaiting(fqdn: string, family: DnsAddressFamily = 'ipv4'): Promise<readonly string[]> {
    const known = this.resolve(fqdn, family);
    return known.length > 0 ? known : this.awaitReply(fqdn, family);
  }

  async awaitReply(fqdn: string, family: DnsAddressFamily = 'ipv4'): Promise<readonly string[]> {
    const code = QUERY_TYPE[family].code;
    for (let poll = 0; poll < LATE_REPLY_POLLS; poll++) {
      const outstanding = [...this.inflight.values()].some(query => query.fqdn === fqdn && query.qtype === code);
      if (!outstanding) break;
      await Promise.resolve();
    }
    const cached = this.cache.lookup(fqdn, code);
    return cached.kind === 'hit' ? addressesOf(cached.records, code) : [];
  }

  resolve(fqdn: string, family: DnsAddressFamily = 'ipv4'): readonly string[] {
    const cached = this.cache.lookup(fqdn, QUERY_TYPE[family].code);
    if (cached.kind === 'hit') return addressesOf(cached.records, QUERY_TYPE[family].code);
    if (cached.kind === 'negative' || cached.kind === 'servfail') return [];
    return this.query(fqdn, family);
  }

  resolution(fqdn: string, family: DnsAddressFamily = 'ipv4'): ResolutionResult {
    return resolutionFromCache(this.cache.lookup(fqdn, QUERY_TYPE[family].code)) ?? this.ask(fqdn, family);
  }

  query(fqdn: string, family: DnsAddressFamily = 'ipv4'): readonly string[] {
    return addressesOf(this.ask(fqdn, family).answers, QUERY_TYPE[family].code);
  }

  private ask(fqdn: string, family: DnsAddressFamily): ResolutionResult {
    const type = QUERY_TYPE[family];
    let refusal: ResolutionResult = UNANSWERED;
    this.asked.set(fqdn.toLowerCase(), fqdn);
    const silent = new Set(this.servers());
    const attempts = Array.from({ length: (this.settings.retries ?? 0) + 1 }, (_, round) => [...silent].map((server) => ({ server, round }))).flat();
    for (const { server, round } of attempts) {
      if (!silent.has(server)) continue;
      const id = nextDnsTransactionId();
      const message = buildLegacyQueryMessage(id, fqdn, type.name);
      if (!message) return UNANSWERED;

      const collected: PendingQuery = { id, qtype: type.code, fqdn, records: [], late: false };
      this.inflight.set(id, collected);
      const startedAt = PathClock.now();
      this.deps.send(server, this.nextSourcePort(), encodeDnsMessage(message));
      if (PathClock.now() - startedAt > (this.settings.timeoutMs ?? Infinity) * 2 ** round) { this.inflight.delete(id); continue; }
      if (collected.rcode !== undefined) silent.delete(server);

      if (collected.records.length > 0) {
        this.inflight.delete(id);
        this.cache.storePositive(collected.records, fqdn);
        return { status: 'NOERROR', answers: collected.records, fromCache: false };
      }
      if (collected.rcode !== undefined && collected.soa !== undefined) {
        this.inflight.delete(id);
        this.cache.storeNegative(fqdn, type.code, collected.rcode, collected.soa);
        return { status: statusOfRcode(collected.rcode), answers: [], authorities: [collected.soa], fromCache: false };
      }
      if (collected.rcode !== undefined) refusal = { status: statusOfRcode(collected.rcode), answers: [], fromCache: false };
      collected.late = true;
      this.trimLateBacklog();
    }
    return refusal;
  }

  private trimLateBacklog(): void {
    while (this.inflight.size > LATE_REPLY_BACKLOG) {
      const oldest = this.inflight.keys().next().value;
      if (oldest === undefined) return;
      this.inflight.delete(oldest);
    }
  }

  forget(fqdn: string): void {
    this.asked.delete(fqdn.toLowerCase());
    this.cache.flushName(fqdn);
  }

  cachedAddresses(): readonly { readonly fqdn: string; readonly address: string; readonly ttl: number }[] {
    return this.cache.entries().filter(({ negative, typeNumber }) => !negative && (typeNumber === RRType.A || typeNumber === RRType.AAAA))
      .map(({ entry, data, ttl }) => ({ fqdn: entry, address: data, ttl }));
  }

  forgetEverything(): void { this.asked.clear(); this.cache.flush(); }

  entries(): readonly ResolvedFqdn[] {
    const byName = new Map<string, { addresses: string[]; ttl: number }>();
    for (const view of this.cache.entries()) {
      if (view.negative) continue;
      const key = view.entry.toLowerCase();
      const known = byName.get(key);
      if (known === undefined) byName.set(key, { addresses: [view.data], ttl: view.ttl });
      else {
        known.addresses.push(view.data);
        known.ttl = Math.min(known.ttl, view.ttl);
      }
    }
    return Object.freeze([...this.asked].map(([key, fqdn]) => {
      const resolved = byName.get(key);
      return {
        fqdn,
        addresses: Object.freeze([...(resolved?.addresses ?? [])]),
        ttl: resolved?.ttl ?? 0,
      };
    }));
  }

  private nextSourcePort(): number {
    this.sourcePort = this.sourcePort >= 65000 ? EPHEMERAL_BASE : this.sourcePort + 1;
    return this.sourcePort;
  }
}

export function dnsQueryDatagram(
  source: string, destination: string, sourcePort: number, payload: Uint8Array,
): IPv4Packet {
  return udpDatagram(source, destination, sourcePort, DNS_PORT, payload);
}
