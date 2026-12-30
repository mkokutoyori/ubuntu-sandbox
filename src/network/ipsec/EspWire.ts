import { bytesToHex, hexToBytes } from '@/crypto';
import { u32 } from '@/network/core/WireBytes';
import { createIPv4Packet, IPAddress, type ESPPacket, type IPv4Packet } from '@/network/core/types';

const ALIGNMENT_BYTES = 4;
const TRAILER_BYTES = 2;
const NEXT_HEADER_IPV4 = 4;
const HEADER_BYTES = 8;
const UNKNOWN_ADDRESS = '0.0.0.0';

function trailerBytes(payloadBytes: number): number[] {
  const padLength = (ALIGNMENT_BYTES - ((payloadBytes + TRAILER_BYTES) % ALIGNMENT_BYTES)) % ALIGNMENT_BYTES;
  return [...Array.from({ length: padLength }, (_, index) => index + 1), padLength, NEXT_HEADER_IPV4];
}

export function espPacketOfBytes(bytes: Uint8Array): ESPPacket | null {
  if (bytes.length < HEADER_BYTES) return null;
  const header = new DataView(bytes.buffer, bytes.byteOffset, HEADER_BYTES);
  const unknown = new IPAddress(UNKNOWN_ADDRESS);
  return {
    type: 'esp', spi: header.getUint32(0), sequenceNumber: header.getUint32(4),
    innerPacket: createIPv4Packet(unknown, unknown, 0, 0, { type: 'esp-encrypted' }, 0),
    ciphertext: bytesToHex(bytes.subarray(HEADER_BYTES)),
  };
}

export function espPacketBytes(esp: ESPPacket, innerBytes: (packet: IPv4Packet) => number[]): number[] {
  const header = [...u32(esp.spi >>> 0), ...u32(esp.sequenceNumber >>> 0)];
  const icv = esp.icv === undefined ? [] : Array.from(hexToBytes(esp.icv));
  if (esp.ciphertext !== undefined) return [...header, ...Array.from(hexToBytes(esp.ciphertext)), ...icv];
  const inner = innerBytes(esp.innerPacket);
  return [...header, ...inner, ...trailerBytes(inner.length), ...icv];
}
