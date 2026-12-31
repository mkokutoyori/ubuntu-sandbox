import { IPv6Address, IP_PROTO_ICMPV6, type IPv6Packet } from '../../core/types';
import { ipv6FromBigInt, ipv6ToBigInt } from '../../core/Ipv6Arithmetic';
import { recomputeL4Checksum } from '../rewrite';
import { Nptv6Mapping } from './Nptv6';
import {
  admitsFlow, type ForwardedProtocol, type Ipv6SourcePrefix, type MappedPortForward, type StaticMappingSelector,
} from './StaticMappingSelector';

export type Nat66Protocol = ForwardedProtocol;
export type Nat66Prefix = Ipv6SourcePrefix;
export type Nat66PortForward = MappedPortForward;

export interface Nat66StaticMapping extends StaticMappingSelector {
  readonly id: string;
  readonly mappedFrom: bigint;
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

export interface Nat66Endpoint { readonly address: bigint; readonly port?: number }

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

export function allocatePoolEndpoint(
  pool: Pick<Nat66Pool, 'from' | 'to'>, wanted: number, keepsPort: boolean, isFree: (address: bigint, port: number) => boolean,
): { readonly address: bigint; readonly port: number } | undefined {
  const width = EPHEMERAL_TO - EPHEMERAL_FROM + 1;
  for (let address = pool.from; address <= pool.to; address++) {
    if (keepsPort) {
      if (isFree(address, wanted)) return { address, port: wanted };
      continue;
    }
    for (let offset = 0; offset < width; offset++) {
      const port = wanted >= EPHEMERAL_FROM && offset === 0 ? wanted : EPHEMERAL_FROM + ((wanted + offset) % width);
      if (isFree(address, port)) return { address, port };
    }
  }
  return undefined;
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

  ingress(packet: IPv6Packet, choose?: () => Nat66Endpoint | undefined): IPv6Packet {
    const tuple = tupleOf(packet);
    const known = this.ingressSessions.get(tupleKey(tuple));
    if (known !== undefined) { this.translated++; return rewritten(packet, known); }
    const chosen = choose?.();
    const mapped = chosen === undefined ? this.destinationMapping(packet, tuple) : { ...tuple, destination: chosen.address, destinationPort: chosen.port ?? tuple.destinationPort };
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
      if (!admitsFlow(mapping, tuple)) continue;
      const address = mapping.mappedFrom + (tuple.destination - mapping.externalFrom);
      const forward = mapping.portForward;
      if (forward === undefined) return { ...tuple, destination: address };
      return { ...tuple, destination: address, destinationPort: forward.mappedFrom + (tuple.destinationPort - forward.externalFrom) };
    }
    return undefined;
  }

  private poolTuple(tuple: Tuple, pool: Nat66Pool): Tuple | undefined {
    const held = allocatePoolEndpoint(pool, tuple.sourcePort, tuple.protocol === IP_PROTO_ICMPV6,
      (source, sourcePort) => !this.allocated.has(tupleKey(reversed({ ...tuple, source, sourcePort }))));
    return held === undefined ? undefined : this.reserve({ ...tuple, source: held.address, sourcePort: held.port });
  }

  private reserve(candidate: Tuple): Tuple {
    this.allocated.add(tupleKey(reversed(candidate)));
    return candidate;
  }
}
