import { IPv6Address } from '@/network/core/types';
import { ipv4ToBytes, u16, u24, u32 } from '@/network/core/WireBytes';
import { onesComplement, pushBytesAsWords, pushPseudoHeader } from '@/network/layers/transport/L4Checksum';
import { fletcherChecksum } from './fletcher';
import { graceTlvBytes } from './GraceLsa';
import type {
  GraceLSA, LSA, LSAHeader, OSPFDDPacket, OSPFLSAckPacket, OSPFLSRequestPacket, OSPFLSUpdatePacket, OSPFPacketHeader,
  OSPFv3ExternalLSA, OSPFv3HelloPacket, OSPFv3InterAreaPrefixLSA, OSPFv3InterAreaRouterLSA, OSPFv3IntraAreaPrefixLSA,
  OSPFv3LinkLSA, OSPFv3NetworkLSA, OSPFv3RouterLSA,
} from './types';
import { normalizeAreaId } from './types';

const OSPF_VERSION_3 = 3;
const OSPF_PROTOCOL_NUMBER = 89;
const HEADER_BYTES = 16;
const LSA_HEADER_BYTES = 20;
const CHECKSUM_OFFSET = 12;
const OPTIONS_MASK = 0xffffff;
const EXTERNAL_TYPE2_BIT = 0x04;
const EXTERNAL_FORWARDING_BIT = 0x02;
const EXTERNAL_TAG_BIT = 0x01;
const PREFIX_WORD_BITS = 32;

export const OSPFV3_UNSPECIFIED = '::';

function ipv6ToBytes(address: string): number[] {
  return new IPv6Address(address).getHextets().flatMap(u16);
}

export function linkStateIdNumber(linkStateId: string): number {
  if (!linkStateId.includes('.')) return Number(linkStateId) >>> 0;
  return ipv4ToBytes(linkStateId).reduce((value, byte) => value * 256 + byte, 0);
}

function prefixBytes(prefix: string, prefixLen: number): number[] {
  return ipv6ToBytes(prefix).slice(0, Math.ceil(prefixLen / PREFIX_WORD_BITS) * 4);
}

function routerBody(lsa: OSPFv3RouterLSA): number[] {
  return [
    lsa.flags & 0xff, ...u24(lsa.options & OPTIONS_MASK),
    ...lsa.links.flatMap((link) => [
      link.type, 0, ...u16(link.metric), ...u32(link.interfaceId >>> 0), ...u32(link.neighborInterfaceId >>> 0),
      ...ipv4ToBytes(link.neighborRouterId),
    ]),
  ];
}

function externalBody(lsa: OSPFv3ExternalLSA): number[] {
  const forwards = lsa.forwardingAddress !== OSPFV3_UNSPECIFIED;
  const flags = (lsa.metricType === 2 ? EXTERNAL_TYPE2_BIT : 0)
    | (forwards ? EXTERNAL_FORWARDING_BIT : 0) | (lsa.externalRouteTag ? EXTERNAL_TAG_BIT : 0);
  return [
    flags, ...u24(lsa.metric), lsa.prefixLen, lsa.prefixOptions, 0, 0, ...prefixBytes(lsa.prefix, lsa.prefixLen),
    ...(forwards ? ipv6ToBytes(lsa.forwardingAddress) : []),
    ...(lsa.externalRouteTag ? u32(lsa.externalRouteTag >>> 0) : []),
  ];
}

function linkBody(lsa: OSPFv3LinkLSA): number[] {
  return [
    lsa.priority & 0xff, ...u24(lsa.options & OPTIONS_MASK), ...ipv6ToBytes(lsa.linkLocalAddress), ...u32(lsa.prefixes.length),
    ...lsa.prefixes.flatMap((entry) => [
      entry.prefixLen, entry.prefixOptions, 0, 0, ...prefixBytes(entry.prefix, entry.prefixLen),
    ]),
  ];
}

function intraAreaPrefixBody(lsa: OSPFv3IntraAreaPrefixLSA): number[] {
  return [
    ...u16(lsa.prefixes.length), ...u16(lsa.referencedLSType), ...u32(linkStateIdNumber(lsa.referencedLSId)),
    ...ipv4ToBytes(lsa.referencedAdvRouter),
    ...lsa.prefixes.flatMap((entry) => [
      entry.prefixLen, entry.prefixOptions, ...u16(entry.metric), ...prefixBytes(entry.prefix, entry.prefixLen),
    ]),
  ];
}

function interAreaPrefixBody(lsa: OSPFv3InterAreaPrefixLSA): number[] {
  return [0, ...u24(lsa.metric), lsa.prefixLen, lsa.prefixOptions, 0, 0, ...prefixBytes(lsa.prefix, lsa.prefixLen)];
}

function lsaBody(lsa: LSA): number[] {
  switch (lsa.lsType) {
    case 0x2001: return routerBody(lsa);
    case 0x2002: return [0, ...u24(lsa.options & OPTIONS_MASK), ...(lsa as OSPFv3NetworkLSA).attachedRouters.flatMap(ipv4ToBytes)];
    case 0x2003: return interAreaPrefixBody(lsa);
    case 0x2004: {
      const { options, metric, destinationRouterId } = lsa as OSPFv3InterAreaRouterLSA;
      return [0, ...u24(options & OPTIONS_MASK), 0, ...u24(metric), ...ipv4ToBytes(destinationRouterId)];
    }
    case 0x4005: case 0x2007: return externalBody(lsa);
    case 0x0008: return linkBody(lsa);
    case 0x000b: return graceTlvBytes(lsa as GraceLSA);
    case 0x2009: return intraAreaPrefixBody(lsa);
    default: return [];
  }
}

function lsaHeaderBytes(header: LSAHeader, length: number, checksum: number): number[] {
  return [
    ...u16(header.lsAge), ...u16(header.lsType), ...u32(linkStateIdNumber(header.linkStateId)),
    ...ipv4ToBytes(header.advertisingRouter), ...u32(header.lsSequenceNumber >>> 0), ...u16(checksum), ...u16(length),
  ];
}

export function ospfv3LsaLength(lsa: LSA): number {
  return LSA_HEADER_BYTES + lsaBody(lsa).length;
}

export function computeOSPFv3LSAChecksum(lsa: LSA): number {
  const body = lsaBody(lsa);
  return fletcherChecksum([...lsaHeaderBytes(lsa, LSA_HEADER_BYTES + body.length, 0).slice(2), ...body]);
}

export function verifyOSPFv3LSAChecksum(lsa: LSA): boolean {
  return lsa.checksum !== 0 && lsa.checksum === computeOSPFv3LSAChecksum(lsa);
}

function lsaBytes(lsa: LSA): number[] {
  const body = lsaBody(lsa);
  return [...lsaHeaderBytes(lsa, LSA_HEADER_BYTES + body.length, lsa.checksum), ...body];
}

function headerOnlyBytes(header: LSAHeader): number[] {
  return lsaHeaderBytes(header, header.length, header.checksum);
}

function helloBody(hello: OSPFv3HelloPacket): number[] {
  return [
    ...u32(hello.interfaceId >>> 0),
    hello.priority & 0xff, ...u24(hello.options & OPTIONS_MASK),
    ...u16(hello.helloInterval), ...u16(hello.deadInterval),
    ...ipv4ToBytes(hello.designatedRouter), ...ipv4ToBytes(hello.backupDesignatedRouter),
    ...hello.neighbors.flatMap((neighbor) => ipv4ToBytes(neighbor)),
  ];
}

function databaseDescriptionBody(dd: OSPFDDPacket): number[] {
  return [
    0, ...u24(dd.options & OPTIONS_MASK), ...u16(dd.interfaceMTU), 0, dd.flags & 0xff, ...u32(dd.ddSequenceNumber >>> 0),
    ...dd.lsaHeaders.flatMap(headerOnlyBytes),
  ];
}

function requestBody(request: OSPFLSRequestPacket): number[] {
  return request.requests.flatMap((entry) => [
    0, 0, ...u16(entry.lsType), ...u32(linkStateIdNumber(entry.linkStateId)), ...ipv4ToBytes(entry.advertisingRouter),
  ]);
}

function bodyOf(packet: OSPFPacketHeader): number[] {
  switch (packet.packetType) {
    case 1: return helloBody(packet as OSPFv3HelloPacket);
    case 2: return databaseDescriptionBody(packet as OSPFDDPacket);
    case 3: return requestBody(packet as OSPFLSRequestPacket);
    case 4: {
      const { lsas } = packet as OSPFLSUpdatePacket;
      return [...u32(lsas.length), ...lsas.flatMap(lsaBytes)];
    }
    case 5: return (packet as OSPFLSAckPacket).lsaHeaders.flatMap(headerOnlyBytes);
  }
}

export function ospfv3PacketBytes(packet: OSPFPacketHeader, source: string, destination: string): number[] {
  const body = bodyOf(packet);
  const length = HEADER_BYTES + body.length;
  const bytes = [
    OSPF_VERSION_3, packet.packetType, ...u16(length), ...ipv4ToBytes(packet.routerId), ...ipv4ToBytes(normalizeAreaId(packet.areaId)),
    0, 0, (packet.instanceId ?? 0) & 0xff, 0, ...body,
  ];
  const words: number[] = [];
  pushPseudoHeader(words, source, destination, OSPF_PROTOCOL_NUMBER, length);
  pushBytesAsWords(words, bytes);
  const checksum = onesComplement(words);
  bytes[CHECKSUM_OFFSET] = checksum >>> 8;
  bytes[CHECKSUM_OFFSET + 1] = checksum & 0xff;
  return bytes;
}

export function ospfv3WireLength(packet: OSPFPacketHeader): number {
  return HEADER_BYTES + bodyOf(packet).length;
}
