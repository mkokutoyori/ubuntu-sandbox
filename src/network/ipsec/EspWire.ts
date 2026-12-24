import { hexToBytes } from '@/crypto';
import { u32 } from '@/network/core/WireBytes';
import type { ESPPacket, IPv4Packet } from '@/network/core/types';

const ALIGNMENT_BYTES = 4;
const TRAILER_BYTES = 2;
const NEXT_HEADER_IPV4 = 4;

function trailerBytes(payloadBytes: number): number[] {
  const padLength = (ALIGNMENT_BYTES - ((payloadBytes + TRAILER_BYTES) % ALIGNMENT_BYTES)) % ALIGNMENT_BYTES;
  return [...Array.from({ length: padLength }, (_, index) => index + 1), padLength, NEXT_HEADER_IPV4];
}

export function espPacketBytes(esp: ESPPacket, innerBytes: (packet: IPv4Packet) => number[]): number[] {
  const header = [...u32(esp.spi >>> 0), ...u32(esp.sequenceNumber >>> 0)];
  const icv = esp.icv === undefined ? [] : Array.from(hexToBytes(esp.icv));
  if (esp.ciphertext !== undefined) return [...header, ...Array.from(hexToBytes(esp.ciphertext)), ...icv];
  const inner = innerBytes(esp.innerPacket);
  return [...header, ...inner, ...trailerBytes(inner.length), ...icv];
}
