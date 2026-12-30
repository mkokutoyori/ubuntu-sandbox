import { joinBytes, uint16Bytes } from '../ppp/PppPackets';

const HEADER_BYTES = 6;
const MAGIC = 0x5050;
const MAX_PAYLOAD_BYTES = 0xffff - HEADER_BYTES;

export class FortinetFramingError extends Error {}

export function encodeFortinetFrame(payload: Uint8Array): Uint8Array {
  if (payload.length > MAX_PAYLOAD_BYTES) throw new FortinetFramingError(`frame of ${payload.length} bytes`);
  return joinBytes(uint16Bytes(HEADER_BYTES + payload.length), uint16Bytes(MAGIC), uint16Bytes(payload.length), payload);
}

export class FortinetFrameReader {
  private pending = new Uint8Array(0);

  push(bytes: Uint8Array): readonly Uint8Array[] {
    this.pending = joinBytes(this.pending, bytes) as Uint8Array<ArrayBuffer>;
    const frames: Uint8Array[] = [];
    while (this.pending.length >= HEADER_BYTES) {
      const word = (at: number): number => (this.pending[at] << 8) | this.pending[at + 1];
      const total = word(0);
      if (word(2) !== MAGIC || total !== word(4) + HEADER_BYTES) throw new FortinetFramingError('bad header');
      if (this.pending.length < total) break;
      frames.push(this.pending.slice(HEADER_BYTES, total));
      this.pending = this.pending.slice(total);
    }
    return frames;
  }
}
