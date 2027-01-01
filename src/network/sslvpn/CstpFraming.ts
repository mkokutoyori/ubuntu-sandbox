import { joinBytes, uint16Bytes } from '../ppp/PppPackets';

export const CSTP_PACKET = { data: 0, dpdRequest: 3, dpdResponse: 4, disconnect: 5, keepalive: 7, compressed: 8, terminate: 9 } as const;

const MAGIC = [0x53, 0x54, 0x46, 1];
const HEADER_BYTES = 8;

export interface CstpPacket { readonly type: number; readonly payload: Uint8Array }

export class CstpFramingError extends Error {}

export function encodeCstpPacket(type: number, payload: Uint8Array = new Uint8Array(0)): Uint8Array {
  return joinBytes(Uint8Array.from(MAGIC), uint16Bytes(payload.length), Uint8Array.from([type, 0]), payload);
}

export class CstpPacketReader {
  private pending = new Uint8Array(0);

  push(bytes: Uint8Array): readonly CstpPacket[] {
    this.pending = joinBytes(this.pending, bytes) as Uint8Array<ArrayBuffer>;
    const packets: CstpPacket[] = [];
    while (this.pending.length >= HEADER_BYTES) {
      if (MAGIC.some((byte, at) => this.pending[at] !== byte) || this.pending[7] !== 0) throw new CstpFramingError([...this.pending.subarray(0, HEADER_BYTES)].map((byte) => byte.toString(16).padStart(2, '0')).join(' '));
      const total = HEADER_BYTES + ((this.pending[4] << 8) | this.pending[5]);
      if (this.pending.length < total) break;
      packets.push({ type: this.pending[6], payload: this.pending.slice(HEADER_BYTES, total) });
      this.pending = this.pending.slice(total);
    }
    return packets;
  }
}
