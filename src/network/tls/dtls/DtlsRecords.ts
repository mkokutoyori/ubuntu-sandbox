import { concatBytes } from '@/crypto/encoding';
import { CONTENT_TYPE_CODE, CONTENT_TYPE_FROM_CODE, type ContentType } from '../types';
import { TlsDecodeError, TlsReader, TlsWriter } from '../wire/TlsBytes';

export const DTLS_1_2 = 0xfefd;
export const DTLS_1_0 = 0xfeff;
export const DTLS_RECORD_HEADER_BYTES = 13;
const SEQUENCE_SPACE = 2 ** 48;
const REPLAY_WINDOW = 64;

export interface DtlsRecord {
  readonly contentType: ContentType;
  readonly version: number;
  readonly epoch: number;
  readonly sequence: number;
  readonly fragment: Uint8Array;
}

export const recordNumber = ({ epoch, sequence }: Pick<DtlsRecord, 'epoch' | 'sequence'>): number => epoch * SEQUENCE_SPACE + sequence;

export function encodeDtlsRecord({ contentType, version, epoch, sequence, fragment }: DtlsRecord): Uint8Array {
  const header = new TlsWriter().u8(CONTENT_TYPE_CODE[contentType]).u16(version).u16(epoch).u16(Math.floor(sequence / 2 ** 32)).u32(sequence % 2 ** 32).u16(fragment.length);
  return concatBytes([header.toBytes(), fragment]);
}

export function decodeDtlsRecords(datagram: Uint8Array): readonly DtlsRecord[] {
  const reader = new TlsReader(datagram);
  const records: DtlsRecord[] = [];
  try {
    while (!reader.done) {
      const contentType = CONTENT_TYPE_FROM_CODE[reader.u8()];
      if (contentType === undefined) break;
      const version = reader.u16();
      const epoch = reader.u16();
      const sequence = reader.u16() * 2 ** 32 + reader.u32();
      records.push({ contentType, version, epoch, sequence, fragment: reader.bytes(reader.u16()) });
    }
  } catch (failure) {
    if (!(failure instanceof TlsDecodeError)) throw failure;
  }
  return records;
}

export class ReplayWindow {
  private highest = -1;
  private readonly seen = new Set<number>();

  accepts(sequence: number): boolean { return sequence > this.highest - REPLAY_WINDOW && !this.seen.has(sequence); }

  note(sequence: number): void {
    this.seen.add(sequence);
    this.highest = Math.max(this.highest, sequence);
    for (const old of this.seen) if (old <= this.highest - REPLAY_WINDOW) this.seen.delete(old);
  }
}
