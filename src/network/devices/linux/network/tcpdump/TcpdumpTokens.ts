import { IPv6Address } from '@/network/core/types';

export const ETHERTYPE_NAMES: Readonly<Record<number, string>> = {
  0x0800: 'IPv4', 0x0806: 'ARP', 0x86dd: 'IPv6', 0x8847: 'MPLS unicast', 0x6558: 'Transparent Ethernet bridging',
  0x880b: 'PPP', 0x86dc: 'unknown',
};

export type BitToken = readonly [number, string];

export function bitTokens(tokens: readonly BitToken[], value: number, none = 'none'): string {
  const found = tokens.filter(([bit]) => bit !== 0 && (value & bit) === bit).map(([, name]) => name);
  return found.length === 0 ? none : found.join(', ');
}

function leadingZeroRun(hextets: readonly number[]): number {
  let run = 0;
  while (run < hextets.length && hextets[run] === 0) run++;
  return run;
}

export function ipv6Text(bytes: readonly number[], at: number): string {
  const hextets: number[] = [];
  for (let i = 0; i < 16; i += 2) hextets.push(((bytes[at + i] ?? 0) << 8) | (bytes[at + i + 1] ?? 0));
  const leading = leadingZeroRun(hextets);
  const middle = hextets.slice(leading).findIndex((word) => word === 0);
  const longestElsewhere = middle === -1 ? 0 : (() => {
    let best = 0;
    let current = 0;
    for (const word of hextets.slice(leading)) {
      current = word === 0 ? current + 1 : 0;
      best = Math.max(best, current);
    }
    return best;
  })();
  const embeddedIpv4 = leading >= longestElsewhere && (leading === 6 || (leading === 5 && hextets[5] === 0xffff));
  if (embeddedIpv4) {
    const dotted = [12, 13, 14, 15].map((i) => bytes[at + i] ?? 0).join('.');
    return leading === 6 ? `::${dotted}` : `::ffff:${dotted}`;
  }
  return new IPv6Address(hextets).toString().replace(/%.*$/, '');
}
