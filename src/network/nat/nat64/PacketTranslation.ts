import type { TcpSegment } from '../../tcp/types';
import {
  IPAddress, IPv6Address, IP_PROTO_ICMP, IP_PROTO_ICMPV6, createIPv4Packet, createIPv6Packet,
  type ICMPPacket, type ICMPType, type ICMPv6Packet, type ICMPv6Type, type IPv4Packet, type IPv6Packet, type UDPPacket,
} from '@/network/core/types';
import { IPV6_FRAGMENT_HEADER_BYTES, fragmentIPv6, ipv6FragmentCapacity, ipv6FragmentOf, type IPv6FragmentHeader } from '@/network/layers/internet/Ipv6Fragmentation';
import { IPV6_MINIMUM_MTU, icmpv6ErrorLength } from '@/network/core/IcmpErrors';
import { recomputeL4Checksum } from '@/network/nat/rewrite';

const IP_PROTO_TCP = 6;
const IP_PROTO_UDP = 17;
const DF = 0b010;
const DF_LENGTH_THRESHOLD = 1260;
const MTU_PLATEAUS = [65535, 32000, 17914, 8166, 4352, 2002, 1492, 1006, 508, 296, 68];
const HEADER_GROWTH = 20;
const IPV6_HEADER_BYTES = 40;
const ICMP_ERROR_HEADER_BYTES = 8;
const IPV4_HEADER_BYTES = 20;

export type Nat64Protocol = 'tcp' | 'udp' | 'icmp';

export interface Nat64Endpoint { readonly ip: string; readonly port: number }

export interface Nat64NexthopMtu {
  ipv4(destination: IPAddress): number | undefined;
  ipv6(destination: IPv6Address): number | undefined;
}

export interface TranslatedFlow {
  readonly source: Nat64Endpoint;
  readonly destination: Nat64Endpoint;
}

type Payload4 = TcpSegment | UDPPacket | ICMPPacket;
type Payload6 = TcpSegment | UDPPacket | ICMPv6Packet;

interface ErrorMapping<T> { readonly type: T; readonly code: number; readonly pointer?: number }

const V4_UNREACHABLE_TO_V6: Readonly<Record<number, ErrorMapping<ICMPv6Type>>> = {
  0: { type: 'destination-unreachable', code: 0 }, 1: { type: 'destination-unreachable', code: 0 },
  2: { type: 'parameter-problem', code: 1, pointer: 6 }, 3: { type: 'destination-unreachable', code: 4 },
  5: { type: 'destination-unreachable', code: 0 }, 6: { type: 'destination-unreachable', code: 0 },
  7: { type: 'destination-unreachable', code: 0 }, 8: { type: 'destination-unreachable', code: 0 },
  9: { type: 'destination-unreachable', code: 1 }, 10: { type: 'destination-unreachable', code: 1 },
  11: { type: 'destination-unreachable', code: 0 }, 12: { type: 'destination-unreachable', code: 0 },
  13: { type: 'destination-unreachable', code: 1 }, 15: { type: 'destination-unreachable', code: 1 },
};

const V4_POINTER_TO_V6: Readonly<Record<number, number>> = { 0: 0, 1: 1, 2: 4, 3: 4, 8: 7, 9: 6, 12: 8, 13: 8, 14: 8, 15: 8, 16: 24, 17: 24, 18: 24, 19: 24 };
const V6_POINTER_TO_V4: Readonly<Record<number, number>> = { 0: 0, 1: 1, 4: 2, 5: 2, 6: 9, 7: 8 };

const V6_UNREACHABLE_TO_V4: Readonly<Record<number, number>> = { 0: 1, 1: 10, 2: 1, 3: 1, 4: 3 };

export function translatableProtocol(number: number): Nat64Protocol | null {
  if (number === IP_PROTO_TCP) return 'tcp';
  if (number === IP_PROTO_UDP) return 'udp';
  if (number === IP_PROTO_ICMP || number === IP_PROTO_ICMPV6) return 'icmp';
  return null;
}

function dontFragment(payloadLength: number): number {
  return payloadLength + IPV4_HEADER_BYTES > DF_LENGTH_THRESHOLD ? DF : 0;
}

export function rewriteToIpv4(packet: IPv6Packet, flow: TranslatedFlow): IPv4Packet {
  const inner = packet.payload as Payload6;
  const payload = inner.type === 'icmpv6'
    ? {
      type: 'icmp', icmpType: inner.icmpType as ICMPType, code: 0, id: flow.source.port,
      sequence: inner.sequence ?? 0, dataSize: inner.dataSize ?? 56,
    } as ICMPPacket
    : { ...inner, sourcePort: flow.source.port, destinationPort: flow.destination.port };
  const out = createIPv4Packet(new IPAddress(flow.source.ip), new IPAddress(flow.destination.ip),
    packet.nextHeader === IP_PROTO_ICMPV6 ? IP_PROTO_ICMP : packet.nextHeader, packet.hopLimit, payload, packet.payloadLength,
    { tos: packet.trafficClass, flags: dontFragment(packet.payloadLength) });
  recomputeL4Checksum(out);
  return out;
}

export function rewriteToIpv6(packet: IPv4Packet, flow: TranslatedFlow): IPv6Packet {
  const inner = packet.payload as Payload4;
  const payload = inner.type === 'icmp'
    ? {
      type: 'icmpv6', icmpType: inner.icmpType as ICMPv6Type, code: 0, id: flow.destination.port,
      sequence: inner.sequence, dataSize: inner.dataSize,
    } as ICMPv6Packet
    : { ...inner, sourcePort: flow.source.port, destinationPort: flow.destination.port };
  const out = createIPv6Packet(new IPv6Address(flow.source.ip), new IPv6Address(flow.destination.ip),
    packet.protocol === IP_PROTO_ICMP ? IP_PROTO_ICMPV6 : packet.protocol, packet.ttl, payload,
    packet.totalLength - packet.ihl * 4, { trafficClass: packet.tos });
  recomputeL4Checksum(out);
  return out;
}

interface ErrorEnvelope<Address> { readonly from: Address; readonly to: Address }

export function wrapIpv4Error(packet: IPv6Packet, kind: Ipv4ErrorKind, original: IPv4Packet, envelope: ErrorEnvelope<IPAddress>): IPv4Packet {
  const payload: ICMPPacket = {
    type: 'icmp', icmpType: kind.type, code: kind.code, id: 0, sequence: 0, dataSize: 0,
    originalPacket: original, ...(kind.mtu === undefined ? {} : { mtu: kind.mtu }),
    ...(kind.pointer === undefined ? {} : { pointer: kind.pointer }),
  };
  const length = ICMP_ERROR_HEADER_BYTES + original.totalLength;
  return createIPv4Packet(envelope.from, envelope.to, IP_PROTO_ICMP, packet.hopLimit, payload, length,
    { tos: packet.trafficClass, flags: dontFragment(length) });
}

export function wrapIpv6Error(packet: IPv4Packet, kind: Ipv6ErrorKind, original: IPv6Packet, envelope: ErrorEnvelope<IPv6Address>): IPv6Packet {
  const payload: ICMPv6Packet = {
    type: 'icmpv6', icmpType: kind.type, code: kind.code, invokingPacket: original,
    ...(kind.mtu === undefined ? {} : { mtu: kind.mtu }),
    ...(kind.pointer === undefined ? {} : { pointer: kind.pointer }),
  };
  return createIPv6Packet(envelope.from, envelope.to, IP_PROTO_ICMPV6, packet.ttl, payload, icmpv6ErrorLength(original),
    { trafficClass: packet.tos });
}

export interface Ipv4ErrorKind { readonly type: ICMPType; readonly code: number; readonly mtu?: number; readonly pointer?: number }
export interface Ipv6ErrorKind { readonly type: ICMPv6Type; readonly code: number; readonly mtu?: number; readonly pointer?: number }

export function icmpErrorToIpv4(
  nexthop: Nat64NexthopMtu | undefined, icmp: ICMPv6Packet, v6Hop: IPv6Address | undefined, v4Sender: IPAddress): Ipv4ErrorKind | null {
  if (icmp.icmpType === 'packet-too-big') {
    const v4Mtu = nexthop?.ipv4(v4Sender);
    const v6Mtu = v6Hop === undefined ? undefined : nexthop?.ipv6(v6Hop);
    const candidates = [(icmp.mtu ?? IPV6_MINIMUM_MTU) - HEADER_GROWTH];
    if (v4Mtu !== undefined) candidates.push(v4Mtu);
    if (v6Mtu !== undefined) candidates.push(v6Mtu - HEADER_GROWTH);
    return { type: 'destination-unreachable', code: 4, mtu: Math.min(...candidates) };
  }
  if (icmp.icmpType === 'time-exceeded') return { type: 'time-exceeded', code: icmp.code };
  if (icmp.icmpType === 'destination-unreachable') {
    const code = V6_UNREACHABLE_TO_V4[icmp.code];
    return code === undefined ? null : { type: 'destination-unreachable', code };
  }
  if (icmp.icmpType === 'parameter-problem' && icmp.code === 1) return { type: 'destination-unreachable', code: 2 };
  if (icmp.icmpType === 'parameter-problem' && icmp.code === 0) {
    const pointer = V6_POINTER_TO_V4[icmp.pointer ?? -1];
    return pointer === undefined ? null : { type: 'parameter-problem', code: 0, pointer };
  }
  return null;
}

export function icmpErrorToIpv6(
  nexthop: Nat64NexthopMtu | undefined, icmp: ICMPPacket, v4Hop: IPAddress | undefined, v6Host: IPv6Address): Ipv6ErrorKind | null {
  if (icmp.icmpType === 'time-exceeded') return { type: 'time-exceeded', code: icmp.code };
  if (icmp.icmpType === 'parameter-problem') {
    const pointer = V4_POINTER_TO_V6[icmp.pointer ?? -1];
    return (icmp.code === 0 || icmp.code === 2) && pointer !== undefined ? { type: 'parameter-problem', code: 0, pointer } : null;
  }
  if (icmp.icmpType !== 'destination-unreachable') return null;
  if (icmp.code === 4) {
    const known = icmp.mtu !== undefined && icmp.mtu > 0 ? icmp.mtu : plateauBelow(icmp.originalPacket?.totalLength ?? 0);
    const v4Mtu = v4Hop === undefined ? undefined : nexthop?.ipv4(v4Hop);
    const candidates = [known + HEADER_GROWTH];
    if (v6Host !== undefined) {
      const v6Mtu = nexthop?.ipv6(v6Host);
      if (v6Mtu !== undefined) candidates.push(v6Mtu);
    }
    if (v4Mtu !== undefined) candidates.push(v4Mtu + HEADER_GROWTH);
    return { type: 'packet-too-big', code: 0, mtu: Math.max(IPV6_MINIMUM_MTU, Math.min(...candidates)) };
  }
  return V4_UNREACHABLE_TO_V6[icmp.code] ?? null;
}

function plateauBelow(totalLength: number): number {
  return MTU_PLATEAUS.find((plateau) => plateau < totalLength && plateau >= IPV6_MINIMUM_MTU) ?? IPV6_MINIMUM_MTU;
}

export function fitToIpv6Path(original: IPv4Packet, translated: IPv6Packet, mtu: number | undefined): IPv6Packet[] {
  if (mtu === undefined || IPV6_HEADER_BYTES + translated.payloadLength <= mtu) return [translated];
  const header = ipv6FragmentOf(translated);
  if (header !== null) return refragment(translated, header, mtu);
  if ((original.flags & DF) !== 0) return [translated];
  return fragmentIPv6(translated, mtu, () => original.identification);
}

function refragment(packet: IPv6Packet, header: IPv6FragmentHeader, mtu: number): IPv6Packet[] {
  const capacity = ipv6FragmentCapacity(mtu);
  if (capacity <= 0) return [packet];
  const pieces: IPv6Packet[] = [];
  for (let start = 0; start < header.length; start += capacity) {
    const length = Math.min(capacity, header.length - start);
    const piece: IPv6FragmentHeader = {
      ...header, length,
      fragmentOffset: header.fragmentOffset + start / 8,
      moreFragments: start + length < header.length ? true : header.moreFragments,
      payload: start === 0 ? header.payload : { type: 'ipv6-fragment-data', length },
    };
    pieces.push({ ...packet, payloadLength: IPV6_FRAGMENT_HEADER_BYTES + length, payload: piece });
  }
  return pieces;
}
