import { u16, u32 } from '@/network/core/WireBytes';
import { internetChecksum } from '@/network/layers/transport/L4Checksum';
import type { GrePacket } from './types';

const FLAG_CHECKSUM = 0x8000;
const FLAG_KEY = 0x2000;
const FLAG_SEQUENCE = 0x1000;
const VERSION_MASK = 0x0007;
const CHECKSUM_OFFSET = 4;

export function greBytes(gre: GrePacket, innerBytes: readonly number[]): number[] {
  const flags = (gre.checksumPresent ? FLAG_CHECKSUM : 0) | (gre.keyPresent ? FLAG_KEY : 0)
    | (gre.sequencePresent ? FLAG_SEQUENCE : 0) | (gre.version & VERSION_MASK);
  const bytes = [
    ...u16(flags), ...u16(gre.protocolType),
    ...(gre.checksumPresent ? [0, 0, 0, 0] : []),
    ...(gre.keyPresent && gre.key !== null ? u32(gre.key >>> 0) : []),
    ...(gre.sequencePresent && gre.sequence !== null ? u32(gre.sequence >>> 0) : []),
    ...innerBytes,
  ];
  if (gre.checksumPresent) {
    const checksum = internetChecksum(bytes);
    bytes[CHECKSUM_OFFSET] = checksum >>> 8;
    bytes[CHECKSUM_OFFSET + 1] = checksum & 0xff;
  }
  return bytes;
}
