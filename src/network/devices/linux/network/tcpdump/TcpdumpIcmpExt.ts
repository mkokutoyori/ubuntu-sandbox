import { hexPrintLines } from './TcpdumpHex';
import { internetChecksum } from '@/network/layers/transport/L4Checksum';
import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';

const EXTENSION_AT = 136;
const OBJECT_HEADER_BYTES = 4;
const SUPPORTED_VERSION = 2;
const MPLS_CLASS = 1;
const TRUNCATED = ' [|icmp]';
const OBJECT_NAMES: Readonly<Record<number, string>> = { 1: 'MPLS Stack Entry', 2: 'Interface Identification' };
const MULTIPART_TYPES = new Set([3, 11, 12]);

function u8(bytes: readonly number[], at: number): number {
  if (at >= bytes.length) throw new LongjmpTruncated();
  return bytes[at];
}

function u16(bytes: readonly number[], at: number): number {
  return (u8(bytes, at) << 8) | u8(bytes, at + 1);
}

function u32(bytes: readonly number[], at: number): number {
  return ((u8(bytes, at) << 24) | (u8(bytes, at + 1) << 16) | (u8(bytes, at + 2) << 8) | u8(bytes, at + 3)) >>> 0;
}

function dump(bytes: readonly number[], at: number, length: number): string {
  if (length > 0) u8(bytes, at + length - 1);
  return hexPrintLines(bytes.slice(at, at + length), '\n\t    ');
}

export function icmpExtensionText(icmp: readonly number[], length: number, verbose: number): string {
  if (verbose < 1 || length <= EXTENSION_AT || !MULTIPART_TYPES.has(icmp[0])) return '';
  let text = '';
  try {
    const held = icmp.slice(EXTENSION_AT, length);
    if (u8(icmp, 5) === 0 && held.length === length - EXTENSION_AT && internetChecksum(held) !== 0) return '';
    const version = u8(icmp, EXTENSION_AT) >> 4;
    text += `\n\tICMP Multi-Part extension v${version}`;
    if (version !== SUPPORTED_VERSION) return `${text} packet not supported`;
    let left = length - EXTENSION_AT;
    if (held.length === left) text += `, checksum 0x${u16(icmp, EXTENSION_AT + 2).toString(16).padStart(4, '0')} (${internetChecksum(held) !== 0 ? 'in' : ''}correct), length ${left}`;
    left -= 4;
    let at = EXTENSION_AT + 4;
    while (left > OBJECT_HEADER_BYTES) {
      if (at + OBJECT_HEADER_BYTES > icmp.length) throw new Truncated();
      const objectLength = u16(icmp, at);
      const objectClass = u8(icmp, at + 2);
      const classType = u8(icmp, at + 3);
      at += OBJECT_HEADER_BYTES;
      text += `\n\t  ${OBJECT_NAMES[objectClass] ?? 'unknown'} Object (${objectClass}), Class-Type: ${classType}, length ${objectLength}`;
      left -= OBJECT_HEADER_BYTES;
      if (objectClass === 0 || objectLength < OBJECT_HEADER_BYTES) return text;
      const valueLength = objectLength - OBJECT_HEADER_BYTES;
      if (objectClass === MPLS_CLASS && classType === 1) {
        const entry = u32(icmp, at);
        text += `\n\t    label ${entry >>> 12}, tc ${(entry >>> 9) & 0x7}${(entry >>> 8) & 1 ? ', [S]' : ''}, ttl ${entry & 0xff}`;
      } else {
        text += dump(icmp, at, valueLength);
      }
      if (left < valueLength) break;
      left -= valueLength;
      at += valueLength;
    }
  } catch (error) {
    if (error instanceof Truncated) return text + TRUNCATED;
    throw error;
  }
  return text;
}
