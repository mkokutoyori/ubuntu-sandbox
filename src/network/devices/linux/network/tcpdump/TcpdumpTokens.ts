import { IPv6Address } from '@/network/core/types';

export type BitToken = readonly [number, string];

export function bitTokens(tokens: readonly BitToken[], value: number, none = 'none'): string {
  const found = tokens.filter(([bit]) => bit !== 0 && (value & bit) === bit).map(([, name]) => name);
  return found.length === 0 ? none : found.join(', ');
}

export function ipv6Text(bytes: readonly number[], at: number): string {
  const hextets: number[] = [];
  for (let i = 0; i < 16; i += 2) hextets.push(((bytes[at + i] ?? 0) << 8) | (bytes[at + i + 1] ?? 0));
  return new IPv6Address(hextets).toString().replace(/%.*$/, '');
}
