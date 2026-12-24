import { internetChecksum, onesComplement, pushBytesAsWords, pushPseudoHeader } from '@/network/layers/transport/L4Checksum';
export { u16, u32 } from '@/network/core/WireBytes';
import { u16, u32 } from '@/network/core/WireBytes';
import { encodeTcpOptions } from '@/network/tcp/TcpOptionsCodec';
import type { TcpOption } from '@/network/tcp/types';

const TCP_HEADER_BYTES = 20;
const KIND = { end: 0 } as const;
const IP_PROTO_ICMP = 1;
const IP_PROTO_TCP = 6;
const IP_PROTO_UDP = 17;
const IP_PROTO_ICMPV6 = 58;

export function transportChecksum(
  sourceIp: string, destinationIp: string, protocol: number, segment: readonly number[],
): number {
  const words: number[] = [];
  pushPseudoHeader(words, sourceIp, destinationIp, protocol, segment.length);
  pushBytesAsWords(words, segment as number[]);
  return onesComplement(words);
}

export interface TcpWireInput {
  readonly sourcePort: number;
  readonly destinationPort: number;
  readonly sequence: number;
  readonly acknowledgement: number;
  readonly dataOffset: number;
  readonly flagBits: number;
  readonly window: number;
  readonly urgentPointer: number;
  readonly options: readonly TcpOption[];
  readonly payload: readonly number[];
}

export function tcpWireBytes(
  input: TcpWireInput, sourceIp: string, destinationIp: string, corruptChecksum: boolean,
): number[] {
  const options = encodeTcpOptions(input.options);
  while (options.length < (input.dataOffset - 5) * 4) options.push(KIND.end);
  const headerWords = 5 + options.length / 4;
  const build = (checksum: number): number[] => [
    ...u16(input.sourcePort), ...u16(input.destinationPort),
    ...u32(input.sequence >>> 0), ...u32(input.acknowledgement >>> 0),
    headerWords << 4, input.flagBits,
    ...u16(input.window & 0xffff), ...u16(checksum), ...u16(input.urgentPointer & 0xffff),
    ...options, ...input.payload,
  ];
  const real = transportChecksum(sourceIp, destinationIp, IP_PROTO_TCP, build(0));
  return build(corruptChecksum ? (real - 1) & 0xffff : real);
}

export function udpWireBytes(
  sourcePort: number, destinationPort: number, length: number, payload: readonly number[],
  sourceIp: string, destinationIp: string, checksumPresent: boolean, corruptChecksum: boolean,
  protocol: number = IP_PROTO_UDP,
): number[] {
  const build = (checksum: number): number[] => [
    ...u16(sourcePort), ...u16(destinationPort), ...u16(length), ...u16(checksum), ...payload,
  ];
  if (!checksumPresent) return build(0);
  const real = transportChecksum(sourceIp, destinationIp, protocol, build(0));
  const value = real === 0 ? 0xffff : real;
  return build(corruptChecksum ? (value - 1) & 0xffff || 0xffff : value);
}

export interface IcmpWireInput {
  readonly type: number;
  readonly code: number;
  readonly id: number;
  readonly sequence: number;
  readonly mtu?: number;
  readonly pointer?: number;
  readonly gateway?: readonly number[];
  readonly timestamps?: { readonly originate: number; readonly receive: number; readonly transmit: number };
  readonly quoted?: readonly number[];
  readonly quotedWords?: number;
  readonly data?: readonly number[];
  readonly dataSize: number;
}

const QUOTING_TYPES = new Set([3, 4, 5, 11, 12]);

export function icmpWireBytes(input: IcmpWireInput): number[] {
  let rest: number[];
  if (input.type === 3 || input.type === 4 || input.type === 11) {
    rest = [0, (input.quotedWords ?? 0) & 0xff, ...u16(input.type === 3 && input.code === 4 ? (input.mtu ?? 0) & 0xffff : 0)];
  } else if (input.type === 12) {
    rest = [(input.pointer ?? 0) & 0xff, (input.quotedWords ?? 0) & 0xff, 0, 0];
  } else if (input.type === 5) {
    rest = [...(input.gateway ?? [0, 0, 0, 0])];
  } else {
    rest = [...u16(input.id & 0xffff), ...u16(input.sequence & 0xffff)];
  }
  let body: number[];
  if (input.timestamps) {
    body = [...u32(input.timestamps.originate), ...u32(input.timestamps.receive), ...u32(input.timestamps.transmit)];
  } else if (QUOTING_TYPES.has(input.type) && input.quoted !== undefined) {
    body = [...input.quoted];
  } else if (input.data !== undefined && input.data.length === input.dataSize) {
    body = [...input.data];
  } else {
    body = Array.from({ length: input.dataSize }, (_, i) => i & 0xff);
  }
  const message = [input.type, input.code & 0xff, 0, 0, ...rest, ...body];
  const checksum = internetChecksum(message);
  message[2] = checksum >> 8;
  message[3] = checksum & 0xff;
  return message;
}

export function icmpv6WireBytes(
  type: number, code: number, rest: readonly number[], sourceIp: string, destinationIp: string,
): number[] {
  const message = [type, code & 0xff, 0, 0, ...rest];
  const checksum = transportChecksum(sourceIp, destinationIp, IP_PROTO_ICMPV6, message);
  message[2] = checksum >> 8;
  message[3] = checksum & 0xff;
  return message;
}

export function ipv4HeaderChecksumStamped(header: number[]): number[] {
  header[10] = 0;
  header[11] = 0;
  const checksum = internetChecksum(header);
  header[10] = checksum >> 8;
  header[11] = checksum & 0xff;
  return header;
}

export const WIRE_PROTOCOLS = { icmp: IP_PROTO_ICMP, tcp: IP_PROTO_TCP, udp: IP_PROTO_UDP, icmpv6: IP_PROTO_ICMPV6 } as const;
