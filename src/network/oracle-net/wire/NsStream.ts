import { binaryStringToBytes, concatBytes } from '@/crypto/encoding';
import { NS_HEADER_SIZE, NsDataFlag, decodeData, encodeData, readNsFrame } from './NsPacket';

const DATA_FLAGS_SIZE = 2;

export class NsPacketStream {
  private pending = new Uint8Array(0);

  push(data: unknown): Uint8Array[] {
    const chunk = data instanceof Uint8Array ? data : binaryStringToBytes(String(data));
    this.pending = concatBytes([this.pending, chunk]);
    const packets: Uint8Array[] = [];
    for (let frame = readNsFrame(this.pending); frame !== null; frame = readNsFrame(this.pending)) {
      packets.push(frame.packet.slice());
      this.pending = this.pending.subarray(frame.consumed);
    }
    return packets;
  }
}

export function encodeDataPackets(payload: Uint8Array, sduSize: number): Uint8Array[] {
  const room = sduSize - NS_HEADER_SIZE - DATA_FLAGS_SIZE;
  const count = Math.max(1, Math.ceil(payload.length / room));
  return Array.from({ length: count }, (_, index) => encodeData(
    payload.subarray(index * room, (index + 1) * room),
    index + 1 < count ? NsDataFlag.MoreDataToCome : NsDataFlag.None,
  ));
}

export class NsDataAssembler {
  private parts: Uint8Array[] = [];

  accept(packet: Uint8Array): Uint8Array | null {
    const body = decodeData(packet);
    if (body === null) return null;
    this.parts.push(body.payload.slice());
    if ((body.dataFlags & NsDataFlag.MoreDataToCome) !== 0) return null;
    const payload = concatBytes(this.parts);
    this.parts = [];
    return payload;
  }
}
