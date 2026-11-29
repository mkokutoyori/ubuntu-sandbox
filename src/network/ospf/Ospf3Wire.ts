import { ipv4ToBytes, u16, u32 } from '@/network/core/WireBytes';
import { onesComplement, pushBytesAsWords, pushPseudoHeader } from '@/network/layers/transport/L4Checksum';
import type { OSPFv3HelloPacket } from './types';

const OSPF_VERSION_3 = 3;
const OSPF_PROTOCOL_NUMBER = 89;
const HEADER_BYTES = 16;
const CHECKSUM_OFFSET = 12;
const OPTIONS_MASK = 0xffffff;

function helloBody(hello: OSPFv3HelloPacket): number[] {
  return [
    ...u32(hello.interfaceId >>> 0),
    hello.priority & 0xff, ...u16((hello.options & OPTIONS_MASK) >>> 8), hello.options & 0xff,
    ...u16(hello.helloInterval), ...u16(hello.deadInterval),
    ...ipv4ToBytes(hello.designatedRouter), ...ipv4ToBytes(hello.backupDesignatedRouter),
    ...hello.neighbors.flatMap((neighbor) => ipv4ToBytes(neighbor)),
  ];
}

export function ospfv3HelloBytes(hello: OSPFv3HelloPacket, source: string, destination: string, instanceId = 0): number[] {
  const body = helloBody(hello);
  const length = HEADER_BYTES + body.length;
  const bytes = [
    OSPF_VERSION_3, hello.packetType, ...u16(length), ...ipv4ToBytes(hello.routerId), ...ipv4ToBytes(hello.areaId),
    0, 0, instanceId & 0xff, 0, ...body,
  ];
  const words: number[] = [];
  pushPseudoHeader(words, source, destination, OSPF_PROTOCOL_NUMBER, length);
  pushBytesAsWords(words, bytes);
  const checksum = onesComplement(words);
  bytes[CHECKSUM_OFFSET] = checksum >>> 8;
  bytes[CHECKSUM_OFFSET + 1] = checksum & 0xff;
  return bytes;
}

export function ospfv3HelloWireLength(hello: OSPFv3HelloPacket): number {
  return HEADER_BYTES + helloBody(hello).length;
}
