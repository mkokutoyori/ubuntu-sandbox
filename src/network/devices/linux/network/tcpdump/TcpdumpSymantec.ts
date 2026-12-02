import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines } from './TcpdumpHex';
import { ETHERTYPE_NAMES } from './TcpdumpTokens';

export const SYMANTEC_HEADER_BYTES = 44;

const ETHERTYPE_OFFSET = 6;
const MAX_ETHERNET_LENGTH = 1500;

export interface SymantecMeta {
  readonly cut: boolean;
  readonly etherType: number;
  readonly originalLength: number;
}

export function symantecParse(data: Uint8Array, originalLength: number): SymantecMeta {
  if (data.length < SYMANTEC_HEADER_BYTES) return { cut: true, etherType: 0, originalLength };
  return { cut: false, etherType: (data[ETHERTYPE_OFFSET] << 8) | data[ETHERTYPE_OFFSET + 1], originalLength };
}

function header(meta: SymantecMeta, opt: TcpdumpOptions): string {
  const hex = meta.etherType.toString(16).padStart(4, '0');
  const known = ETHERTYPE_NAMES[meta.etherType];
  let type: string;
  if (meta.etherType <= MAX_ETHERNET_LENGTH) type = `invalid ethertype ${meta.etherType}`;
  else if (opt.quiet) type = known ?? `Unknown Ethertype (0x${hex})`;
  else type = `ethertype ${known ?? 'Unknown'} (0x${hex})`;
  return `${type}, length ${meta.originalLength}: `;
}

export function symantecPrefix(meta: SymantecMeta, opt: TcpdumpOptions): string {
  return opt.linkLevel ? header(meta, opt) : '';
}

export function symantecUnknownLine(meta: SymantecMeta, opt: TcpdumpOptions, payload: readonly number[]): string {
  if (meta.cut) return ' [|symantec]';
  const text = header(meta, opt);
  const suppressed = opt.hex === 'hex' || opt.hex === 'hexascii';
  return suppressed ? text : `${text}${hexAndAsciiLines(Array.from(payload), '\n\t')}`;
}
