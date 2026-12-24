import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines } from './TcpdumpHex';
import { ETHERTYPE_NAMES } from './TcpdumpTokens';

export const AP1394_HEADER_BYTES = 18;

const ADDRESS_BYTES = 8;

export interface Ap1394Meta {
  readonly cut: boolean;
  readonly source: string;
  readonly destination: string;
  readonly etherType: number;
  readonly originalLength: number;
}

function address(data: Uint8Array, at: number): string {
  return Array.from(data.subarray(at, at + ADDRESS_BYTES), (byte) => byte.toString(16).padStart(2, '0')).join(':');
}

export function ap1394Parse(data: Uint8Array, originalLength: number): Ap1394Meta {
  if (data.length < AP1394_HEADER_BYTES) return { cut: true, source: '', destination: '', etherType: 0, originalLength };
  return {
    cut: false,
    destination: address(data, 0),
    source: address(data, ADDRESS_BYTES),
    etherType: (data[16] << 8) | data[17],
    originalLength,
  };
}

function header(meta: Ap1394Meta, opt: TcpdumpOptions): string {
  const known = ETHERTYPE_NAMES[meta.etherType];
  const hex = meta.etherType.toString(16).padStart(4, '0');
  const type = opt.quiet ? (known ?? `Unknown Ethertype (0x${hex})`) : `ethertype ${known ?? 'Unknown'} (0x${hex})`;
  return `${meta.source} > ${meta.destination}, ${type}, length ${meta.originalLength}: `;
}

export function ap1394Prefix(meta: Ap1394Meta, opt: TcpdumpOptions): string {
  return opt.linkLevel ? header(meta, opt) : '';
}

export function ap1394UnknownLine(meta: Ap1394Meta, opt: TcpdumpOptions, payload: readonly number[]): string {
  if (meta.cut) return ' [|ap1394]';
  const text = header(meta, opt);
  const suppressed = opt.hex === 'hex' || opt.hex === 'hexascii';
  return suppressed ? text : `${text}${hexAndAsciiLines(Array.from(payload), '\n\t')}`;
}
