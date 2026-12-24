import type { TcpdumpOptions } from './TcpdumpCli';
import { hexAndAsciiLines } from './TcpdumpHex';

export const IPNET_HEADER_BYTES = 24;

const FAMILY_INET = 2;
const FAMILY_INET6 = 26;
const FAMILIES: Readonly<Record<number, string>> = { [FAMILY_INET]: 'IPv4', [FAMILY_INET6]: 'IPv6' };

export interface IpnetMeta {
  readonly cut: boolean;
  readonly family: number;
  readonly sourceZone: number;
  readonly destinationZone: number;
  readonly originalLength: number;
}

export function ipnetParse(data: Uint8Array, originalLength: number): IpnetMeta {
  if (data.length < IPNET_HEADER_BYTES) return { cut: true, family: 0, sourceZone: 0, destinationZone: 0, originalLength };
  const word = (at: number): number => ((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3]) >>> 0;
  return { cut: false, family: data[1], sourceZone: word(16), destinationZone: word(20), originalLength };
}

export function ipnetEtherType(meta: IpnetMeta): number {
  return meta.family === FAMILY_INET ? 0x0800 : meta.family === FAMILY_INET6 ? 0x86dd : 0;
}

function header(meta: IpnetMeta, opt: TcpdumpOptions): string {
  const name = FAMILIES[meta.family];
  const family = opt.quiet ? (name ?? `Unknown Ethertype (0x${meta.family.toString(16).padStart(4, '0')})`) : `family ${name ?? 'Unknown'} (${meta.family})`;
  return `${meta.sourceZone} > ${meta.destinationZone}, ${family}, length ${meta.originalLength}: `;
}

export function ipnetPrefix(meta: IpnetMeta, opt: TcpdumpOptions): string {
  return opt.linkLevel ? header(meta, opt) : '';
}

export function ipnetUnknownLine(meta: IpnetMeta, opt: TcpdumpOptions, payload: readonly number[]): string {
  if (meta.cut) return ' [|ipnet]';
  const text = header(meta, opt);
  const suppressed = opt.hex === 'hex' || opt.hex === 'hexascii';
  return suppressed ? text : `${text}${hexAndAsciiLines(Array.from(payload), '\n\t')}`;
}
