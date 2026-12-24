import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines } from './TcpdumpHex';
import { ETHERTYPE_NAMES } from './TcpdumpTokens';

export const IPOIB_HEADER_BYTES = 44;

const ETHERTYPE_OFFSET = 40;

export interface IpoibMeta {
  readonly cut: boolean;
  readonly etherType: number;
  readonly originalLength: number;
}

export function ipoibParse(data: Uint8Array, originalLength: number): IpoibMeta {
  if (data.length < IPOIB_HEADER_BYTES || originalLength < IPOIB_HEADER_BYTES) return { cut: true, etherType: 0, originalLength };
  return { cut: false, etherType: (data[ETHERTYPE_OFFSET] << 8) | data[ETHERTYPE_OFFSET + 1], originalLength };
}

function header(meta: IpoibMeta, opt: TcpdumpOptions): string {
  const name = ETHERTYPE_NAMES[meta.etherType] ?? 'Unknown';
  const type = opt.quiet ? name : `${name} (0x${meta.etherType.toString(16).padStart(4, '0')})`;
  return `, ethertype ${type}, length ${meta.originalLength}: `;
}

export function ipoibPrefix(meta: IpoibMeta, opt: TcpdumpOptions): string {
  return opt.linkLevel ? `IPOIB${header(meta, opt)}` : '';
}

export function ipoibUnknownLine(meta: IpoibMeta, opt: TcpdumpOptions, payload: readonly number[]): string {
  if (meta.cut) return ' [|ipoib]';
  const text = `${opt.linkLevel ? ipoibPrefix(meta, opt) : header(meta, opt)}`;
  const suppressed = opt.quiet || opt.hex === 'hex' || opt.hex === 'hexascii';
  return suppressed ? text : `${text}${hexAndAsciiLines(Array.from(payload), '\n\t')}`;
}
