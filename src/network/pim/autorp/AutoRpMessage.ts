import { ipToUint32, uint32ToIp } from '@/network/core/ip';
import type { IPv4Packet, UDPPacket } from '@/network/core/types';
import { buildUdpOverIpv4 } from '@/network/layers/transport/UdpEgress';

export const AUTO_RP_PORT = 496;
export const AUTO_RP_ANNOUNCE_GROUP = '224.0.1.39';
export const AUTO_RP_DISCOVERY_GROUP = '224.0.1.40';

const TYPE = { announce: 0x11, discovery: 0x12 } as const;
const UDP_HEADER_BYTES = 8;
const HEADER_BYTES = 8;
const CANDIDATE_BYTES = 6;
const RANGE_BYTES = 6;
const BOTH_VERSIONS = 0x03;
const DENIED = 0x01;
const BIDIRECTIONAL = 0x02;

export interface AutoRpRange {
  readonly address: string;
  readonly maskBits: number;
  readonly denied?: boolean;
  readonly bidirectional?: boolean;
}

export interface AutoRpCandidate { readonly address: string; readonly ranges: readonly AutoRpRange[] }

export interface AutoRpMessage {
  readonly kind: keyof typeof TYPE;
  readonly holdtimeSec: number;
  readonly candidates: readonly AutoRpCandidate[];
}

const octets = (address: string): number[] => { const value = ipToUint32(address); return [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]; };

export function encodeAutoRp({ kind, holdtimeSec, candidates }: AutoRpMessage): Uint8Array {
  return new Uint8Array([
    TYPE[kind], candidates.length, holdtimeSec >> 8, holdtimeSec & 0xff, 0, 0, 0, 0,
    ...candidates.flatMap(({ address, ranges }) => [...octets(address), BOTH_VERSIONS, ranges.length,
      ...ranges.flatMap((range) => [(range.denied ? DENIED : 0) | (range.bidirectional ? BIDIRECTIONAL : 0), range.maskBits, ...octets(range.address)])]),
  ]);
}

export function decodeAutoRp(bytes: Uint8Array): AutoRpMessage | null {
  const kind = bytes[0] === TYPE.announce ? 'announce' : bytes[0] === TYPE.discovery ? 'discovery' : null;
  if (kind === null || bytes.length < HEADER_BYTES) return null;
  const dotted = (at: number): string => uint32ToIp(((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0);
  const candidates: AutoRpCandidate[] = [];
  let at = HEADER_BYTES;
  for (let left = bytes[1]; left > 0; left--) {
    const ranges = bytes[at + CANDIDATE_BYTES - 1];
    const end = at + CANDIDATE_BYTES + ranges * RANGE_BYTES;
    if (ranges === undefined || end > bytes.length) return null;
    candidates.push({
      address: dotted(at),
      ranges: Array.from({ length: ranges }, (_, index) => at + CANDIDATE_BYTES + index * RANGE_BYTES).map((from) => ({
        address: dotted(from + 2), maskBits: bytes[from + 1], ...(bytes[from] & DENIED ? { denied: true } : {}), ...(bytes[from] & BIDIRECTIONAL ? { bidirectional: true } : {}),
      })),
    });
    at = end;
  }
  return { kind, holdtimeSec: (bytes[2] << 8) | bytes[3], candidates };
}

export function isAutoRpGroup(group: string): boolean { return group === AUTO_RP_ANNOUNCE_GROUP || group === AUTO_RP_DISCOVERY_GROUP; }

export function autoRpMessageOf(packet: IPv4Packet): AutoRpMessage | null {
  const datagram = packet.payload as UDPPacket | undefined;
  if (datagram?.type !== 'udp' || datagram.destinationPort !== AUTO_RP_PORT || !(datagram.payload instanceof Uint8Array)) return null;
  return decodeAutoRp(datagram.payload);
}

export function keepingRanges(packet: IPv4Packet, admits: (range: AutoRpRange) => boolean): IPv4Packet | undefined {
  const message = autoRpMessageOf(packet);
  if (message === null) return undefined;
  const candidates = message.candidates.map((candidate) => ({ ...candidate, ranges: candidate.ranges.filter(admits) })).filter(({ ranges }) => ranges.length > 0);
  if (candidates.length === 0) return undefined;
  const payload = encodeAutoRp({ ...message, candidates });
  if (payload.length === (packet.payload as UDPPacket).length - UDP_HEADER_BYTES) return packet;
  const { sourcePort, destinationPort } = packet.payload as UDPPacket;
  return buildUdpOverIpv4(packet.sourceIP, { destination: packet.destinationIP, destinationPort, sourcePort, payload, payloadBytes: payload.length, ttl: packet.ttl, tos: packet.tos });
}
