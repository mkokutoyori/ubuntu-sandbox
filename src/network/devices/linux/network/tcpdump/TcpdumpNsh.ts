import { bitTokens } from './TcpdumpTokens';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const BASE_HEADER_BYTES = 4;
const SERVICE_PATH_HEADER_BYTES = 4;
const WORD_BYTES = 4;
const TRUNCATED = ' [|nsh]';
const INVALID = ' (invalid)';
const FLAG_NAMES: ReadonlyArray<readonly [number, string]> = [[0x2, 'O']];
const METADATA_TYPES: Readonly<Record<number, string>> = { 0: 'reserved', 1: '1', 2: '2', 0x0f: 'experimental' };
const NEXT_PROTOCOLS: Readonly<Record<number, string>> = { 1: 'IPv4', 2: 'IPv6', 3: 'Ethernet', 4: 'NSH', 5: 'MPLS', 0xfe: 'Experiment 1', 0xff: 'Experiment 2' };
const METADATA_TYPE_1 = 1;
const METADATA_TYPE_2 = 2;
const NEXT_IPV4 = 1;
const NEXT_IPV6 = 2;
const NEXT_ETHERNET = 3;

export type NshInnerPrinter = (nextProtocol: number, inner: readonly number[], innerLength: number) => string;

class Reader {
  constructor(readonly bytes: readonly number[]) {}

  u8(at: number): number {
    if (at >= this.bytes.length) throw new LongjmpTruncated();
    return this.bytes[at];
  }

  u16(at: number): number {
    return (this.u8(at) << 8) | this.u8(at + 1);
  }

  u32(at: number): number {
    return ((this.u8(at) << 24) | (this.u8(at + 1) << 16) | (this.u8(at + 2) << 8) | this.u8(at + 3)) >>> 0;
  }

  check(at: number, length: number): void {
    if (length > 0) this.u8(at + length - 1);
  }
}

function hex(value: number, width: number): string {
  return value.toString(16).padStart(width, '0');
}

export function nshText(bytes: readonly number[], length: number, verbose: number, printInner: NshInnerPrinter): string {
  const r = new Reader(bytes);
  let out = '';
  try {
    if (length < BASE_HEADER_BYTES + SERVICE_PATH_HEADER_BYTES) return ` (packet length ${length} < ${BASE_HEADER_BYTES + SERVICE_PATH_HEADER_BYTES})${INVALID}`;
    const base = r.u32(0);
    const version = base >>> 30;
    const words = (base >>> 16) & 0x3f;
    const metadataType = (base >>> 8) & 0x0f;
    const nextProtocol = base & 0xff;
    out += 'NSH, ';
    if (verbose > 1) out += `ver ${version}, `;
    if (version !== 0) return out;
    out += `flags [${bitTokens(FLAG_NAMES, (base >>> 28) & 3, 'none', '')}], `;
    if (verbose > 2) {
      out += `TTL ${(base >>> 22) & 0x3f}, length ${words}, md type ${METADATA_TYPES[metadataType] ?? `unknown (0x${hex(metadataType, 2)})`}, `;
    }
    if (verbose > 1) out += `next-protocol ${NEXT_PROTOCOLS[nextProtocol] ?? `unknown (0x${hex(nextProtocol, 2)})`}, `;
    if (length < words * WORD_BYTES) return `${out} (too many headers for packet length ${length})${INVALID}`;
    out += `service-path-id 0x${hex((r.u8(4) << 16) | (r.u8(5) << 8) | r.u8(6), 6)}, `;
    out += `service-index 0x${r.u8(7).toString(16)}`;
    if (words < 2) return `${out} (less than two headers)${INVALID}`;
    let at = 8;
    let pastHeaders = false;
    if (verbose > 2) {
      if (metadataType === METADATA_TYPE_1) {
        if (words !== 6) return `${out} (invalid length for the MD type)${INVALID}`;
        for (let n = 0; n < words - 2; n++) {
          out += `\n        Context[${String(n).padStart(2, '0')}]: 0x${hex(r.u32(at), 8)}`;
          at += WORD_BYTES;
        }
        pastHeaders = true;
      } else if (metadataType === METADATA_TYPE_2) {
        let n = 0;
        while (n < words - 2) {
          const tlvClass = r.u16(at);
          const tlvType = r.u8(at + 2);
          const tlvLength = r.u8(at + 3) & 0x7f;
          at += 4;
          const padded = Math.ceil(tlvLength / WORD_BYTES) * WORD_BYTES;
          out += `\n        TLV Class ${tlvClass}, Type ${tlvType}, Len ${tlvLength}`;
          n += 1;
          if (words - 2 < n + padded / WORD_BYTES) return `${out} (length too big)${INVALID}`;
          if (tlvLength) {
            let separator = '0x';
            out += '\n            Value: ';
            for (let i = 0; i < tlvLength; i++) {
              out += `${separator}${hex(r.u8(at), 2)}`;
              at += 1;
              separator = ':';
            }
            r.check(at, padded - tlvLength);
            at += padded - tlvLength;
            n += padded / WORD_BYTES;
          }
        }
        pastHeaders = true;
      }
    }
    if (!pastHeaders) {
      r.check(at, (words - 2) * WORD_BYTES);
      at += (words - 2) * WORD_BYTES;
    }
    out += verbose ? '\n    ' : ': ';
    if (nextProtocol !== NEXT_IPV4 && nextProtocol !== NEXT_IPV6 && nextProtocol !== NEXT_ETHERNET) return `${out}ERROR: unknown-next-protocol`;
    return `${out}${printInner(nextProtocol, bytes.slice(at), length - words * WORD_BYTES)}`;
  } catch (error) {
    if (error instanceof Truncated) return `${out}${TRUNCATED}`;
    throw error;
  }
}
