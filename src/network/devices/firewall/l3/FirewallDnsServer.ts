import { IPAddress, type IPv4Packet, type IPv6Packet, type UDPPacket } from '../../../core/types';
import {
  buildLegacyResponseMessage, legacyRecordToResourceRecord,
  type DnsRecord,
} from '../../../dns/compat/DnsWireCompat';
import { decodeDnsMessage, encodeDnsMessage } from '../../../dns/wire/DnsMessageCodec';
import type { DnsMessage } from '../../../dns/wire/DnsMessage';
import { DnsRcode } from '../../../dns/wire/DnsHeaderFlags';
import { makeSoaRecord } from '../../../dns/wire/ResourceRecord';
import { Zone } from '../../../dns/zone/Zone';
import { ZoneStore } from '../../../dns/zone/ZoneStore';
import { AuthoritativeServer } from '../../../dns/resolver/AuthoritativeServer';
import { isTransferQuery, refuseTransfer } from '../../../dns/transfer/AxfrSession';
import { isNotify, makeNotifyAck } from '../../../dns/transfer/NotifyProtocol';
import {
  ZoneTransferClient, type ZoneTransferTransport,
} from '../../../dns/transfer/ZoneTransferClient';
import { DNS_PORT, type DnsAddressFamily } from './FirewallDnsClient';
import { applyDns64, messageOfResolution, resolutionOfMessage } from '../../../dns/dns64/Dns64';
import type { ResolutionResult } from '../../../dns/resolver/RecursiveResolver';
import { RRType } from '../../../dns/wire/RRType';
import type { Nat64Prefix } from '../../../nat/nat64/Nat64Prefix';
import { truncateForUdp, negotiatedUdpSize } from '@/network/dns/transport/DnsUdpTransport';

export type DnsZoneEntryType = 'A' | 'AAAA' | 'CNAME';

export type DnsZoneView = 'shadow' | 'public';

export interface DnsZoneEntry {
  readonly hostname: string;
  readonly type?: DnsZoneEntryType;
  readonly ip: string;
  readonly ttl?: number;
}

export interface DnsZone {
  readonly name: string;
  readonly domain: string;
  readonly type: string;
  readonly authoritative: boolean;
  readonly view?: DnsZoneView;
  readonly ttl?: number;
  readonly primaryName?: string;
  readonly contact?: string;
  readonly ipPrimary?: string;
  readonly entries: readonly DnsZoneEntry[];
}

export interface DnsServerInterface {
  readonly iface: string;
  readonly mode: string;
}

export interface FirewallDns64Settings {
  readonly prefix: Nat64Prefix;
  readonly alwaysSynthesize: boolean;
}

export interface FirewallDnsServerDeps {
  resolveExternal(name: string, family: DnsAddressFamily): ResolutionResult;
  reply(iface: string, to: string, port: number, payload: Uint8Array): void;
  dns64On?(iface: string): FirewallDns64Settings | undefined;
  transferTransport?(): ZoneTransferTransport;
}

export function isSecondary(zone: DnsZone): boolean {
  return zone.type === 'secondary' && (zone.ipPrimary ?? '').length > 0;
}

const ZONE_TTL = 86400;
const FORWARDED_FAMILIES: Readonly<Record<number, DnsAddressFamily>> = { [RRType.A]: 'ipv4', [RRType.AAAA]: 'ipv6' };
const SOA_REFRESH = 10800;
const SOA_RETRY = 900;
const SOA_EXPIRE = 604800;
const SOA_MINIMUM = 86400;

function shadowAnswer(local: DnsMessage): DnsMessage {
  const rcode = local.answers.length === 0 ? DnsRcode.NXDOMAIN : local.flags.rcode;
  return { ...local, flags: { ...local.flags, ra: true, rcode }, authorities: [] };
}

function buildZone(zone: DnsZone): Zone | null {
  const domain = zone.domain.replace(/\.$/, '');
  if (domain.length === 0) return null;

  const mname = zone.primaryName && zone.primaryName.length > 0
    ? zone.primaryName : `dns.${domain}`;
  const rname = zone.contact && zone.contact.length > 0
    ? zone.contact.replace('@', '.') : `hostmaster.${domain}`;

  let built: Zone;
  try {
    built = new Zone(domain, makeSoaRecord(domain, ZONE_TTL, {
      mname, rname, serial: 1,
      refresh: SOA_REFRESH, retry: SOA_RETRY,
      expire: SOA_EXPIRE, minimum: SOA_MINIMUM,
    }));
  } catch {
    return null;
  }

  for (const record of zoneRecordsOf(zone)) {
    const converted = legacyRecordToResourceRecord(record);
    if (converted !== null) built.addRecord(converted);
  }
  return built;
}

export class FirewallDnsServer {
  private readonly listeners = new Map<string, DnsServerInterface>();
  private readonly zones = new Map<string, DnsZone>();
  private readonly transfers = new Map<string, ZoneTransferClient>();
  private readonly authorities = new Map<DnsZoneView, AuthoritativeServer>();

  constructor(private readonly deps: FirewallDnsServerDeps) {}

  applyInterface(entry: DnsServerInterface): void {
    this.listeners.set(entry.iface, entry);
  }

  removeInterface(iface: string): void { this.listeners.delete(iface); }

  applyZone(zone: DnsZone): void {
    const previous = this.zones.get(zone.name);
    this.zones.set(zone.name, zone);
    this.authorities.clear();
    if (previous?.domain !== zone.domain || previous?.ipPrimary !== zone.ipPrimary) {
      this.transfers.delete(zone.name);
    }
    if (isSecondary(zone)) void this.transferZone(zone.name);
  }

  removeZone(name: string): void {
    this.zones.delete(name);
    this.transfers.delete(name);
    this.authorities.clear();
  }

  async transferZone(name: string, force = false): Promise<boolean> {
    const client = this.transferClientFor(name);
    if (!client) return false;
    const fetched = await client.refresh(force);
    if (fetched) this.authorities.clear();
    return fetched;
  }

  async transferSecondaryZones(force = false): Promise<void> {
    for (const zone of this.zones.values()) {
      if (isSecondary(zone)) await this.transferZone(zone.name, force);
    }
  }

  transferredZone(name: string): Zone | null {
    return this.transfers.get(name)?.currentZone() ?? null;
  }

  private transferClientFor(name: string): ZoneTransferClient | null {
    const existing = this.transfers.get(name);
    if (existing) return existing;

    const zone = this.zones.get(name);
    if (!zone || !isSecondary(zone) || !this.deps.transferTransport) return null;
    const origin = zone.domain.replace(/\.$/, '');
    const primary = IPAddress.tryParse(zone.ipPrimary ?? '');
    if (origin.length === 0 || !primary) return null;

    const client = new ZoneTransferClient(
      origin, [primary], this.deps.transferTransport());
    this.transfers.set(name, client);
    return client;
  }

  servesOn(iface: string): boolean { return this.listeners.has(iface); }

  listZones(): readonly DnsZone[] { return Object.freeze([...this.zones.values()]); }

  handleUdp(iface: string, packet: IPv4Packet | IPv6Packet, udp: UDPPacket): boolean {
    if (udp.destinationPort !== DNS_PORT || !this.servesOn(iface)) return false;
    if (!(udp.payload instanceof Uint8Array)) return false;

    let query: DnsMessage;
    try {
      query = decodeDnsMessage(udp.payload);
    } catch {
      return false;
    }
    if (query.flags.qr) return false;

    const from = packet.sourceIP.toString();
    const mode = this.listeners.get(iface)?.mode ?? 'recursive';
    const send = (response: DnsMessage): void => {
      this.deps.reply(iface, from, udp.sourcePort, encodeDnsMessage(truncateForUdp(response, negotiatedUdpSize(query))));
    };
    const response = this.reactTo(query, from, mode);
    const dns64 = this.deps.dns64On?.(iface);
    if (dns64 === undefined || query.questions[0]?.qtype !== RRType.AAAA) send(response);
    else void this.synthesized(query, response, mode, dns64, from).then(send);
    return true;
  }

  private async synthesized(
    query: DnsMessage, response: DnsMessage, mode: string, dns64: FirewallDns64Settings, client: string,
  ): Promise<DnsMessage> {
    const question = query.questions[0];
    const native: ResolutionResult = {
      status: 'NOERROR', fromCache: false,
      answers: dns64.alwaysSynthesize ? [] : response.answers,
    };
    const result = await applyDns64([{
      prefix: dns64.prefix, clients: () => true, mapped: () => true,
      exclude: [], recursiveOnly: false, breakDnssec: true, keepsAnswerTtl: true,
    }], {
      client, checkingDisabled: query.flags.cd, dnssecOk: false, recursionDesired: query.flags.rd,
    }, question.qname, native, (qname, qtype) => Promise.resolve(
      resolutionOfMessage(this.respond({ ...query, questions: [{ ...question, qname, qtype }] }, mode))));
    return messageOfResolution(response, result);
  }

  private reactTo(query: DnsMessage, from: string, mode: string): DnsMessage {
    if (isNotify(query)) {
      this.onNotify(query.questions[0]?.qname ?? '', from);
      return makeNotifyAck(query);
    }
    if (isTransferQuery(query)) return refuseTransfer(query);
    return this.respond(query, mode);
  }

  private onNotify(qname: string, from: string): void {
    const origin = qname.replace(/\.$/, '').toLowerCase();
    for (const zone of this.zones.values()) {
      if (!isSecondary(zone)) continue;
      if (zone.domain.replace(/\.$/, '').toLowerCase() !== origin) continue;
      if (zone.ipPrimary !== from) continue;
      void this.transferZone(zone.name);
    }
  }

  private respond(query: DnsMessage, mode: string): DnsMessage {
    if (mode === 'forward-only') return this.forwarded(query);
    if (mode === 'non-recursive') return this.localAuthority('public').answer(query);

    const question = query.questions[0];
    const zone = question === undefined ? undefined : this.zoneServing(question.qname, 'shadow');
    if (zone === undefined) return this.forwarded(query);
    const local = this.localAuthority('shadow').answer(query);
    if (local.flags.rcode === DnsRcode.REFUSED) return this.forwarded(query);
    if (zone.authoritative) return shadowAnswer(local);
    if (local.answers.length === 0) return this.forwarded(query);
    return { ...local, flags: { ...local.flags, aa: false, ra: true }, authorities: [] };
  }

  private zoneServing(qname: string, view: DnsZoneView): DnsZone | undefined {
    const domain = qname.replace(/\.$/, '').toLowerCase();
    return this.zonesOf(view)
      .map(zone => ({ zone, origin: zone.domain.replace(/\.$/, '').toLowerCase() }))
      .filter(({ origin }) => origin.length > 0 && (domain === origin || domain.endsWith(`.${origin}`)))
      .sort((left, right) => right.origin.length - left.origin.length)[0]?.zone;
  }

  private zonesOf(view: DnsZoneView): readonly DnsZone[] {
    return [...this.zones.values()].filter(zone => (zone.view ?? 'shadow') === view);
  }

  private forwarded(query: DnsMessage): DnsMessage {
    const question = query.questions[0];
    const family = question === undefined ? undefined : FORWARDED_FAMILIES[Number(question.qtype)];
    if (family === undefined) return buildLegacyResponseMessage(query, 'NXDOMAIN', []);
    const asked = question.qname.replace(/\.$/, '');
    const resolved = this.deps.resolveExternal(asked.toLowerCase(), family);
    const response = buildLegacyResponseMessage(query, resolved.status, []);
    return messageOfResolution(response, {
      ...resolved,
      answers: resolved.answers.filter(record => record.data.type === question.qtype)
        .map(record => ({ ...record, name: question.qname })),
    });
  }

  private localAuthority(view: DnsZoneView): AuthoritativeServer {
    const known = this.authorities.get(view);
    if (known) return known;
    const store = new ZoneStore();
    for (const zone of this.zonesOf(view)) {
      const built = isSecondary(zone)
        ? this.transfers.get(zone.name)?.currentZone() ?? null
        : buildZone(zone);
      if (!built) continue;
      if (store.getZone(built.origin)) continue;
      store.addZone(built);
    }
    const authority = new AuthoritativeServer(store);
    this.authorities.set(view, authority);
    return authority;
  }
}

export function zoneRecordsOf(zone: DnsZone): readonly DnsRecord[] {
  const domain = zone.domain.replace(/\.$/, '');
  return zone.entries.filter(entry => entry.hostname.length > 0).map(entry => ({
    name: entry.hostname === '@' ? domain : `${entry.hostname}.${domain}`,
    type: entry.type ?? 'A', value: entry.ip, ttl: entry.ttl || (zone.ttl ?? ZONE_TTL),
  }));
}

export { legacyRecordToResourceRecord };
