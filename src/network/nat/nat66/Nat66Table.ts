import { IPv6Address, IP_PROTO_ICMPV6, type IPv6Packet } from '../../core/types';
import { ipv6FromBigInt, ipv6ToBigInt } from '../../core/Ipv6Arithmetic';
import { recomputeL4Checksum } from '../rewrite';
import { Nptv6Mapping } from './Nptv6';

export type Nat66Protocol = 'tcp' | 'udp' | 'sctp';

const PROTOCOL_NUMBER: Readonly<Record<Nat66Protocol, number>> = Object.freeze({ tcp: 6, udp: 17, sctp: 132 });

export interface Nat66Prefix {
  readonly network: bigint;
  readonly length: number;
}

export interface Nat66PortForward {
  readonly protocol: Nat66Protocol;
  readonly externalFrom: number;
  readonly externalTo: number;
  readonly mappedFrom: number;
}

export interface Nat66StaticMapping {
  readonly id: string;
  readonly externalFrom: bigint;
  readonly externalTo: bigint;
  readonly mappedFrom: bigint;
  readonly portForward?: Nat66PortForward;
  readonly sources: readonly Nat66Prefix[];
}

export interface Nat66Pool {
  readonly name: string;
  readonly from: bigint;
  readonly to: bigint;
}

export type Nat66SourceTranslation =
  | { readonly kind: 'address'; readonly address: IPv6Address }
  | { readonly kind: 'pool'; readonly pool: Nat66Pool }
  | { readonly kind: 'prefix'; readonly mapping: Nptv6Mapping };

interface Tuple {
  readonly source: bigint;
  readonly sourcePort: number;
  readonly destination: bigint;
  readonly destinationPort: number;
  readonly protocol: number;
}

const EPHEMERAL_FROM = 1024;
const EPHEMERAL_TO = 65535;

const tupleKey = (tuple: Tuple): string =>
  `${tuple.protocol}|${tuple.source}|${tuple.sourcePort}|${tuple.destination}|${tuple.destinationPort}`;

function portsOf(packet: IPv6Packet): { sourcePort: number; destinationPort: number } {
  const payload = packet.payload as { sourcePort?: number; destinationPort?: number; id?: number; type?: string } | undefined;
  if (payload?.sourcePort !== undefined) return { sourcePort: payload.sourcePort, destinationPort: payload.destinationPort ?? 0 };
  if (payload?.type === 'icmpv6' && payload.id !== undefined) return { sourcePort: payload.id, destinationPort: payload.id };
  return { sourcePort: 0, destinationPort: 0 };
}

function protocolOf(packet: IPv6Packet): number {
  const payload = packet.payload as { type?: string } | undefined;
  return payload?.type === 'icmpv6' ? IP_PROTO_ICMPV6 : packet.nextHeader;
}

function tupleOf(packet: IPv6Packet): Tuple {
  const { sourcePort, destinationPort } = portsOf(packet);
  return {
    source: ipv6ToBigInt(packet.sourceIP), sourcePort,
    destination: ipv6ToBigInt(packet.destinationIP), destinationPort,
    protocol: protocolOf(packet),
  };
}

function reversed(tuple: Tuple): Tuple {
  return {
    source: tuple.destination, sourcePort: tuple.destinationPort,
    destination: tuple.source, destinationPort: tuple.sourcePort,
    protocol: tuple.protocol,
  };
}

function rewritten(packet: IPv6Packet, tuple: Tuple): IPv6Packet {
  const payload = packet.payload as { type?: string; sourcePort?: number; destinationPort?: number; id?: number } | undefined;
  const result: IPv6Packet = {
    ...packet,
    sourceIP: ipv6FromBigInt(tuple.source),
    destinationIP: ipv6FromBigInt(tuple.destination),
  };
  if (payload?.sourcePort !== undefined) {
    result.payload = { ...payload, sourcePort: tuple.sourcePort, destinationPort: tuple.destinationPort };
    recomputeL4Checksum(result);
  } else if (payload?.type === 'icmpv6' && payload.id !== undefined) {
    result.payload = { ...payload, id: tuple.sourcePort };
  }
  return result;
}

function inPrefix(address: bigint, prefix: Nat66Prefix): boolean {
  const shift = BigInt(128 - prefix.length);
  return (address >> shift) === (prefix.network >> shift);
}

export class Nat66Table {
  private readonly mappings = new Map<string, Nat66StaticMapping>();
  private readonly prefixPairs = new Map<string, { inbound: Nptv6Mapping; outbound: Nptv6Mapping }>();
  private readonly ingressSessions = new Map<string, Tuple>();
  private readonly egressSessions = new Map<string, Tuple>();
  private readonly allocated = new Set<string>();
  private translated = 0;

  addMapping(mapping: Nat66StaticMapping): void { this.mappings.set(mapping.id, mapping); }

  removeMapping(id: string): void {
    this.mappings.delete(id);
    this.ingressSessions.clear();
    this.egressSessions.clear();
    this.allocated.clear();
  }

  addPrefixPair(id: string, internal: Nptv6Mapping['from'], external: Nptv6Mapping['from']): void {
    this.prefixPairs.set(id, {
      inbound: new Nptv6Mapping(external, internal),
      outbound: new Nptv6Mapping(internal, external),
    });
  }

  removePrefixPair(id: string): void { this.prefixPairs.delete(id); }

  translations(): number { return this.translated; }

  sessions(): number { return this.ingressSessions.size; }

  clear(): void {
    this.ingressSessions.clear();
    this.egressSessions.clear();
    this.allocated.clear();
  }

  ingress(packet: IPv6Packet): IPv6Packet {
    const tuple = tupleOf(packet);
    const known = this.ingressSessions.get(tupleKey(tuple));
    if (known !== undefined) { this.translated++; return rewritten(packet, known); }
    const mapped = this.destinationMapping(packet, tuple);
    if (mapped !== undefined) {
      this.ingressSessions.set(tupleKey(tuple), mapped);
      this.egressSessions.set(tupleKey(reversed(mapped)), reversed(tuple));
      this.translated++;
      return rewritten(packet, mapped);
    }
    for (const pair of this.prefixPairs.values()) {
      if (!pair.inbound.matches(packet.destinationIP)) continue;
      const address = pair.inbound.map(packet.destinationIP);
      if (address === null) return packet;
      this.translated++;
      return { ...packet, destinationIP: address };
    }
    return packet;
  }

  egress(packet: IPv6Packet, choose?: () => Nat66SourceTranslation | undefined): IPv6Packet {
    const tuple = tupleOf(packet);
    const known = this.egressSessions.get(tupleKey(tuple));
    if (known !== undefined) { this.translated++; return rewritten(packet, known); }
    const translation = choose?.();
    if (translation === undefined) return packet;
    if (translation.kind === 'prefix') {
      const address = translation.mapping.matches(packet.sourceIP) ? translation.mapping.map(packet.sourceIP) : null;
      if (address === null) return packet;
      this.translated++;
      return { ...packet, sourceIP: address };
    }
    const mapped = translation.kind === 'address'
      ? { ...tuple, source: ipv6ToBigInt(translation.address) }
      : this.poolTuple(tuple, translation.pool);
    if (mapped === undefined) return packet;
    this.egressSessions.set(tupleKey(tuple), mapped);
    this.ingressSessions.set(tupleKey(reversed(mapped)), reversed(tuple));
    this.translated++;
    return rewritten(packet, mapped);
  }

  private destinationMapping(packet: IPv6Packet, tuple: Tuple): Tuple | undefined {
    for (const mapping of this.mappings.values()) {
      if (tuple.destination < mapping.externalFrom || tuple.destination > mapping.externalTo) continue;
      if (mapping.sources.length > 0 && !mapping.sources.some(prefix => inPrefix(tuple.source, prefix))) continue;
      const address = mapping.mappedFrom + (tuple.destination - mapping.externalFrom);
      const forward = mapping.portForward;
      if (forward === undefined) return { ...tuple, destination: address };
      if (tuple.protocol !== PROTOCOL_NUMBER[forward.protocol]) continue;
      if (tuple.destinationPort < forward.externalFrom || tuple.destinationPort > forward.externalTo) continue;
      return { ...tuple, destination: address, destinationPort: forward.mappedFrom + (tuple.destinationPort - forward.externalFrom) };
    }
    return undefined;
  }

  private poolTuple(tuple: Tuple, pool: Nat66Pool): Tuple | undefined {
    const echo = tuple.protocol === IP_PROTO_ICMPV6;
    for (let address = pool.from; address <= pool.to; address++) {
      if (echo) {
        const candidate = { ...tuple, source: address };
        if (!this.allocated.has(tupleKey(reversed(candidate)))) return this.reserve(candidate);
        continue;
      }
      for (let offset = 0; offset <= EPHEMERAL_TO - EPHEMERAL_FROM; offset++) {
        const port = tuple.sourcePort >= EPHEMERAL_FROM && offset === 0
          ? tuple.sourcePort
          : EPHEMERAL_FROM + ((tuple.sourcePort + offset) % (EPHEMERAL_TO - EPHEMERAL_FROM + 1));
        const candidate = { ...tuple, source: address, sourcePort: port };
        if (!this.allocated.has(tupleKey(reversed(candidate)))) return this.reserve(candidate);
      }
    }
    return undefined;
  }

  private reserve(candidate: Tuple): Tuple {
    this.allocated.add(tupleKey(reversed(candidate)));
    return candidate;
  }
}
