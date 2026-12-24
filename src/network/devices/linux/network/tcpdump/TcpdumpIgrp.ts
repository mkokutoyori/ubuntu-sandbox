export const IGRP_PROTOCOL = 9;
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const HEADER_BYTES = 12;
const ENTRY_BYTES = 14;
const INVALID = ' (invalid)';
const TRUNCATED = ' [|igrp]';
const OPERATIONS: Readonly<Record<number, string>> = { 1: 'update', 2: 'request' };

function entryText(bytes: readonly number[], at: number): string {
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  const delay = (byteAt(at + 3) << 16) | (byteAt(at + 4) << 8) | byteAt(at + 5);
  const bandwidth = (byteAt(at + 6) << 16) | (byteAt(at + 7) << 8) | byteAt(at + 8);
  const metric = Math.min(bandwidth + delay, 0xffffff);
  const mtu = (byteAt(at + 9) << 8) | byteAt(at + 10);
  const reliability = byteAt(at + 11);
  const load = byteAt(at + 12);
  const hops = byteAt(at + 13);
  return ` d=${10 * delay} b=${bandwidth === 0 ? 0 : Math.floor(10000000 / bandwidth)} r=${reliability} l=${load} M=${metric} mtu=${mtu} in ${hops} hops`;
}

export function igrpText(bytes: readonly number[], length: number, verbose: number): string {
  let text = 'igrp:';
  const byteAt = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  const u16 = (index: number): number => (byteAt(index) << 8) | byteAt(index + 1);
  try {
    let interior = u16(4);
    let system = u16(6);
    let exterior = u16(8);
    const vop = byteAt(0);
    const operation = OPERATIONS[vop & 0x0f] ?? `op-#${vop & 0x0f}`;
    text += ` ${operation} V${(vop & 0xf0) >> 4} edit=${byteAt(1)} AS=${u16(2)} (${interior}/${system}/${exterior})`;
    const checksum = u16(10);
    if (verbose) text += ` checksum=0x${checksum.toString(16).padStart(4, '0')}`;
    let left = (length - HEADER_BYTES) >>> 0;
    let at = HEADER_BYTES;
    while (left >= ENTRY_BYTES) {
      const net = `${byteAt(at)}.${byteAt(at + 1)}.${byteAt(at + 2)}`;
      if (interior > 0) {
        text += ` *.${net}`;
        interior--;
      } else if (system > 0) {
        text += ` ${net}.0`;
        system--;
      } else if (exterior > 0) {
        text += ` X${net}.0`;
        exterior--;
      } else {
        text += ` [extra bytes ${left}]`;
        break;
      }
      text += entryText(bytes, at);
      at += ENTRY_BYTES;
      left -= ENTRY_BYTES;
    }
    if (interior || system || exterior || left) text += INVALID;
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}
