import { IPv6Address } from './types';
import { u16 } from './WireBytes';

const HEXTET_MASK = 0xffffn;
const IPV6_HEXTETS = 8;
const ALL_ONES = (1n << 128n) - 1n;

export function hostMask128(mask: bigint): bigint {
  return ALL_ONES ^ mask;
}

export function prefixMask128(length: number): bigint {
  return hostMask128((1n << BigInt(128 - length)) - 1n);
}

export function ipv6ToBigInt(address: IPv6Address): bigint {
  return address.getHextets()
    .reduce((accumulated, hextet) => (accumulated << 16n) | BigInt(hextet & 0xffff), 0n);
}

export function ipv6FromBigInt(value: bigint): IPv6Address {
  const hextets: number[] = [];
  for (let shift = 112n; shift >= 0n; shift -= 16n) {
    hextets.push(Number((value >> shift) & HEXTET_MASK));
  }
  return new IPv6Address(hextets);
}

export function ipv6Compare(left: IPv6Address, right: IPv6Address): number {
  const a = ipv6ToBigInt(left);
  const b = ipv6ToBigInt(right);
  return a === b ? 0 : (a < b ? -1 : 1);
}

export function compareIpv6Text(left: string, right: string): number { return ipv6Compare(new IPv6Address(left), new IPv6Address(right)); }

export function ipv6TextToBytes(address: string): number[] { return new IPv6Address(address).getHextets().flatMap(u16); }

export function ipv6TextOfBytes(bytes: readonly number[]): string {
  return new IPv6Address(Array.from({ length: IPV6_HEXTETS }, (_, at) => ((bytes[at * 2] ?? 0) << 8) | (bytes[at * 2 + 1] ?? 0))).toString();
}

export interface Ipv6Prefix {
  readonly address: string;
  readonly prefixLength: number;
}

export function parseIpv6Prefix(value: string): Ipv6Prefix | null {
  const [address, length] = value.split('/');
  if (address === undefined || length === undefined) return null;
  const prefixLength = Number.parseInt(length, 10);
  if (!Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > 128) return null;
  try {
    return { address: new IPv6Address(address).toString(), prefixLength };
  } catch {
    return null;
  }
}
