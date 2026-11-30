import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines } from './TcpdumpHex';

export const NFLOG_HEADER_BYTES = 4;
export const NFLOG_FAMILY_INET = 2;
export const NFLOG_FAMILY_INET6 = 10;

const TLV_HEADER_BYTES = 4;
const TLV_PAYLOAD = 9;
const IPV4_ETHERTYPE = 0x0800;
const IPV6_ETHERTYPE = 0x86dd;

export type NflogState = 'ok' | 'short' | 'unknown-version' | 'cut';

export interface NflogMeta {
  readonly state: NflogState;
  readonly version: number;
  readonly resourceId: number;
  readonly family: number;
  readonly headerBytes: number;
  readonly originalLength: number;
}

const FAMILY_NAMES: ReadonlyMap<number, string> = new Map([[NFLOG_FAMILY_INET, 'IPv4'], [NFLOG_FAMILY_INET6, 'IPv6']]);

export function nflogParse(data: Uint8Array, originalLength: number): NflogMeta {
  if (data.length < NFLOG_HEADER_BYTES) {
    return { state: 'short', version: 0, resourceId: 0, family: 0, headerBytes: data.length, originalLength };
  }
  const family = data[0];
  const version = data[1];
  const resourceId = (data[2] << 8) | data[3];
  const base = { version, resourceId, family, originalLength };
  if (version !== 0) return { ...base, state: 'unknown-version', headerBytes: NFLOG_HEADER_BYTES };
  let at = NFLOG_HEADER_BYTES;
  let length = originalLength - NFLOG_HEADER_BYTES;
  let captured = data.length - NFLOG_HEADER_BYTES;
  while (length > 0) {
    if (captured < TLV_HEADER_BYTES) return { ...base, state: 'cut', headerBytes: at };
    let size = data[at] | (data[at + 1] << 8);
    const type = data[at + 2] | (data[at + 3] << 8);
    if (size % 4 !== 0) size += 4 - (size % 4);
    if (size < TLV_HEADER_BYTES || captured < size) return { ...base, state: 'cut', headerBytes: at };
    if (type === TLV_PAYLOAD) {
      at += TLV_HEADER_BYTES;
      break;
    }
    at += size;
    length -= size;
    captured -= size;
  }
  return { ...base, state: 'ok', headerBytes: at };
}

export function nflogEtherType(family: number): number | null {
  if (family === NFLOG_FAMILY_INET) return IPV4_ETHERTYPE;
  return family === NFLOG_FAMILY_INET6 ? IPV6_ETHERTYPE : null;
}

function header(meta: NflogMeta, opt: TcpdumpOptions, length: number): string {
  const name = FAMILY_NAMES.get(meta.family);
  const family = opt.quiet ? `, ${name ?? `Unknown NFLOG (0x${meta.family.toString(16).padStart(2, '0')})`}` : `, family ${name ?? 'Unknown'} (${meta.family})`;
  return `version ${meta.version}, resource ID ${meta.resourceId}${family}, length ${length}: `;
}

export function nflogPrefix(meta: NflogMeta, opt: TcpdumpOptions): string {
  return opt.linkLevel ? header(meta, opt, meta.originalLength) : '';
}

export function nflogRefusal(meta: NflogMeta, opt: TcpdumpOptions): string | null {
  if (meta.state === 'short') return ' [|nflog]';
  if (meta.state === 'unknown-version') return `version ${meta.version} (unknown)`;
  if (meta.state === 'cut') return `${nflogPrefix(meta, opt)} [|nflog]`;
  return null;
}

export function nflogUnknownLine(meta: NflogMeta, opt: TcpdumpOptions, payload: readonly number[]): string {
  const text = opt.linkLevel ? header(meta, opt, meta.originalLength) : header(meta, opt, meta.originalLength - meta.headerBytes + NFLOG_HEADER_BYTES);
  const suppressed = opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii';
  return suppressed ? text : `${text}${hexAndAsciiLines(Array.from(payload), '\n\t')}`;
}
