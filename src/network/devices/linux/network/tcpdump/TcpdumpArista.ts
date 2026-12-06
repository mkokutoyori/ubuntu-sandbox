import { hexAndAsciiLines } from './TcpdumpHex';
import { Truncated } from './TcpdumpTruncated';

export const ARISTA_ETHERTYPE = 0xd28b;

const SUBTYPE_TIMESTAMP = 0x0001;
const FORMAT_64_BIT = 1;
const FORMAT_48_BIT = 2;
const NANOSECONDS = 1_000_000_000;
const TIMESCALES: Readonly<Record<number, string>> = { 0: 'TAI', 1: 'UTC' };
const FORMATS: Readonly<Record<number, string>> = { 1: '64-bit', 2: '48-bit' };
const HARDWARE: Readonly<Record<number, string>> = { 0: 'R/R2', 1: 'R3' };

export interface AristaMeta {
  readonly status: 'ok' | 'unknown' | 'cut' | 'short';
  readonly text: string;
  readonly consumed: number;
  readonly payload: readonly number[];
  readonly originalLength: number;
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function dateText(seconds: number, nanoseconds: number): string {
  const date = new Date((seconds + Math.floor(nanoseconds / NANOSECONDS)) * 1000);
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`;
  const time = `${pad(date.getUTCHours(), 2)}:${pad(date.getUTCMinutes(), 2)}:${pad(date.getUTCSeconds(), 2)}`;
  return `${day} ${time}.${pad(nanoseconds % NANOSECONDS, 9)}`;
}

export function aristaParse(after: readonly number[], originalLength: number): AristaMeta {
  const byte = (index: number): number => {
    if (index >= after.length) throw new Truncated();
    return after[index];
  };
  const word = (index: number): number => (byte(index) << 8) | byte(index + 1);
  const long = (index: number): number => ((byte(index) << 24) | (byte(index + 1) << 16) | (byte(index + 2) << 8) | byte(index + 3)) >>> 0;
  if (after.length < 2) return { status: 'short', text: '', consumed: -1, payload: after, originalLength };
  let text = '';
  try {
    const subtype = word(0);
    text += `SubType ${subtype === SUBTYPE_TIMESTAMP ? 'Timestamp' : 'Unknown'} (0x${subtype.toString(16).padStart(4, '0')}), `;
    if (subtype !== SUBTYPE_TIMESTAMP) return { status: 'unknown', text, consumed: -1, payload: after, originalLength };
    const timescale = byte(2);
    text += `Timescale ${TIMESCALES[timescale] ?? 'Unknown'} (${timescale}), `;
    const format = byte(3) >> 4;
    const hardware = byte(3) & 0x0f;
    text += `Format ${FORMATS[format] ?? 'Unknown'} (${format}), HwInfo ${HARDWARE[hardware] ?? 'Unknown'} (${hardware}), Timestamp `;
    let consumed = 4;
    if (format === FORMAT_64_BIT) {
      text += dateText(long(4), long(8));
      consumed += 8;
    } else if (format === FORMAT_48_BIT) {
      const nanoseconds = long(6);
      text += `${word(4) + Math.floor(nanoseconds / NANOSECONDS)}.${pad(nanoseconds % NANOSECONDS, 9)}`;
      consumed += 6;
    } else {
      return { status: 'unknown', text, consumed: -1, payload: after, originalLength };
    }
    return { status: 'ok', text: `${text}: `, consumed, payload: after, originalLength };
  } catch (error) {
    if (error instanceof Truncated) return { status: 'cut', text, consumed: -1, payload: after, originalLength };
    throw error;
  }
}

export function aristaHeader(meta: AristaMeta, quiet: boolean): string {
  const type = quiet ? 'Arista Vendor Specific Protocol' : 'ethertype Arista Vendor Specific Protocol (0xd28b)';
  return `${type}, length ${meta.originalLength}: ${meta.text}`;
}

export function aristaRefusal(meta: AristaMeta, quiet: boolean, linkLevel: boolean, addresses: string, hexSuppressed: boolean): string | null {
  if (meta.status === 'ok') return null;
  const leading = linkLevel ? addresses : '';
  if (meta.status === 'short') return `${leading}[|arista]`;
  if (meta.status === 'cut') return `${leading}${aristaHeader(meta, quiet)} [|arista]`;
  const type = quiet ? 'Arista Vendor Specific Protocol' : 'ethertype Arista Vendor Specific Protocol (0xd28b)';
  const again = linkLevel ? '' : `${addresses}${type}, length ${meta.originalLength}: `;
  return `${leading}${aristaHeader(meta, quiet)}${again}${hexSuppressed ? '' : hexAndAsciiLines(meta.payload, '\n\t')}`;
}

export function aristaRemovedBytes(meta: AristaMeta): number {
  return 2 + meta.consumed;
}
