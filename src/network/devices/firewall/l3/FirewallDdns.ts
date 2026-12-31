import { IP_PROTO_UDP, type IPv4Packet, type UDPPacket } from '../../../core/types';
import { DnsClass, RRType } from '../../../dns/wire/RRType';
import type { DnsMessage } from '../../../dns/wire/DnsMessage';
import { buildLegacyQueryMessage, ptrQName } from '../../../dns/compat/DnsWireCompat';
import { makeARecord, makePtrRecord } from '../../../dns/wire/ResourceRecord';
import { buildUpdateMessage, type DnsUpdateRequest } from '../../../dns/update/DnsUpdate';
import { decodeDnsMessage, encodeDnsMessage } from '../../../dns/wire/DnsMessageCodec';
import { signDnsMessage, tsigKeyFromBase64, TsigAlgorithm } from '../../../dns/tsig/Tsig';
import { DNS_PORT } from './FirewallDnsClient';

export interface DdnsSettings {
  readonly serverIp: string;
  readonly zone?: string;
  readonly ttl: number;
  readonly auth: 'disable' | 'tsig';
  readonly keyName: string;
  readonly key: string;
}

export type DdnsRecord = 'A' | 'PTR';

export interface DdnsOutcome {
  readonly fqdn: string;
  readonly address: string;
  readonly operation: 'add' | 'delete';
  readonly record: DdnsRecord;
  readonly rcode: number | null;
}

export interface FirewallDdnsDeps {
  send(destination: string, sourcePort: number, payload: Uint8Array): boolean;
  now(): number;
}

const EPHEMERAL_BASE = 45000;
const TRANSACTION_SPAN = 0x10000;

export class FirewallDdns {
  private nextId = 1;
  private nextPort = EPHEMERAL_BASE;
  private readonly pending = new Map<number, (response: DnsMessage) => void>();
  private readonly outcomes: DdnsOutcome[] = [];

  constructor(private readonly deps: FirewallDdnsDeps) {}

  register(settings: DdnsSettings, fqdn: string, address: string, ttl: number, records: readonly DdnsRecord[] = ['A']): boolean {
    return records.map((record) => this.update(settings, { fqdn, address, operation: 'add', record, rcode: null }, ttl)).some(Boolean);
  }

  withdraw(settings: DdnsSettings, fqdn: string, address: string, records: readonly DdnsRecord[] = ['A']): boolean {
    return records.map((record) => this.update(settings, { fqdn, address, operation: 'delete', record, rcode: null }, 0)).some(Boolean);
  }

  private update(settings: DdnsSettings, outcome: DdnsOutcome, ttl: number): boolean {
    const { fqdn, address, operation } = outcome;
    const reverse = outcome.record === 'PTR';
    const owner = reverse ? ptrQName(address) : fqdn;
    const record = reverse ? makePtrRecord(owner, ttl, fqdn) : makeARecord(owner, ttl, address);
    const updates: DnsUpdateRequest['updates'] = operation === 'delete' ? [{ kind: 'delete-record', record }]
      : [{ kind: 'delete-rrset', name: owner, type: reverse ? RRType.PTR : RRType.A }, { kind: 'add', record }];
    if (settings.zone !== undefined && !reverse) return this.send(settings, settings.zone, outcome, updates);
    return this.ask(settings, owner, (zone, rcode) => {
      if (zone === undefined) this.outcomes.push({ ...outcome, rcode });
      else this.send(settings, zone, outcome, updates);
    });
  }

  private ask(settings: DdnsSettings, name: string, found: (zone: string | undefined, rcode: number) => void): boolean {
    const id = this.takeId();
    const query = buildLegacyQueryMessage(id, name, 'SOA');
    if (query === null) return false;
    return this.exchange(settings.serverIp, id, encodeDnsMessage(query), ({ answers, authorities, flags }) => {
      found([...answers, ...authorities].find(({ data }) => data.type === RRType.SOA)?.name, flags.rcode);
    });
  }

  results(): readonly DdnsOutcome[] { return this.outcomes; }

  observe(packet: IPv4Packet): boolean {
    if (this.pending.size === 0 || packet.protocol !== IP_PROTO_UDP) return false;
    const udp = packet.payload as UDPPacket | undefined;
    if (udp?.type !== 'udp' || udp.sourcePort !== DNS_PORT || !(udp.payload instanceof Uint8Array)) return false;
    let response: DnsMessage;
    try {
      response = decodeDnsMessage(udp.payload);
    } catch {
      return false;
    }
    const waiting = this.pending.get(response.id);
    if (waiting === undefined) return false;
    this.pending.delete(response.id);
    waiting(response);
    return true;
  }

  private send(
    settings: DdnsSettings, zone: string, outcome: DdnsOutcome, updates: DnsUpdateRequest['updates'],
  ): boolean {
    const id = this.takeId();
    const message = buildUpdateMessage(
      { zone, zoneClass: DnsClass.IN, prerequisites: [], updates }, id);
    const signing = settings.auth === 'tsig' && settings.keyName.length > 0;
    const key = signing
      ? tsigKeyFromBase64(settings.keyName, TsigAlgorithm.HMAC_MD5, settings.key)
      : null;
    if (signing && !key) return false;
    const payload = key
      ? signDnsMessage(message, { key, timeSigned: Math.floor(this.deps.now() / 1000) })
      : encodeDnsMessage(message);
    return this.exchange(settings.serverIp, id, payload, ({ flags }) => { this.outcomes.push({ ...outcome, rcode: flags.rcode }); });
  }

  private takeId(): number {
    const id = this.nextId;
    this.nextId = (this.nextId + 1) % TRANSACTION_SPAN;
    return id;
  }

  private exchange(serverIp: string, id: number, payload: Uint8Array, answered: (response: DnsMessage) => void): boolean {
    const port = this.nextPort;
    this.nextPort = this.nextPort >= 49999 ? EPHEMERAL_BASE : this.nextPort + 1;
    this.pending.set(id, answered);
    const sent = this.deps.send(serverIp, port, payload);
    if (!sent) this.pending.delete(id);
    return sent;
  }
}
