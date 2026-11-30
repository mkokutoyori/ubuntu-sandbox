import { IPv6Address } from '@/network/core/types';

export const ETHERTYPE_NAMES: Readonly<Record<number, string>> = {
  0x00fe: 'GRE-OSI', 0x0200: 'PUP', 0x0500: 'Sprite', 0x0600: 'NS', 0x0707: 'GeoNet (old)', 0x0800: 'IPv4', 0x0806: 'ARP', 0x1000: 'Trail',
  0x1111: 'CALM FAST', 0x6001: 'MOP DL', 0x6002: 'MOP RC', 0x6003: 'DN', 0x6004: 'LAT', 0x6007: 'SCA', 0x6558: 'TEB', 0x8035: 'Reverse ARP',
  0x8038: 'Lanbridge', 0x803c: 'DEC DNS', 0x803e: 'DEC DTS', 0x805b: 'VEXP', 0x805c: 'VPROD', 0x809b: 'Appletalk', 0x80f3: 'Appletalk ARP',
  0x8100: '802.1Q', 0x8137: 'IPX', 0x86dc: 'unknown', 0x86dd: 'IPv6', 0x8808: 'MPCP', 0x8809: 'Slow Protocols', 0x880b: 'PPP',
  0x8847: 'MPLS unicast', 0x8848: 'MPLS multicast', 0x8863: 'PPPoE D', 0x8864: 'PPPoE S', 0x886f: 'MS NLB heartbeat', 0x8870: 'Jumbo',
  0x888e: 'EAPOL', 0x8899: 'Realtek protocols', 0x88a2: 'AoE', 0x88a8: '802.1Q-QinQ', 0x88ca: 'TIPC', 0x88cc: 'LLDP', 0x88e5: '802.1AE MACsec',
  0x88f7: 'PTP', 0x8902: 'CFM', 0x893a: 'IEEE1905.1', 0x8947: 'GeoNet', 0x894f: 'NSH', 0x9000: 'Loopback', 0x9100: '802.1Q-9100',
  0x9200: '802.1Q-9200', 0xabcd: 'CFM (old)', 0xd28b: 'Arista Vendor Specific Protocol', 0xfefe: 'OSI',
};

export type BitToken = readonly [number, string];

export function bitTokens(tokens: readonly BitToken[], value: number, none = 'none', separator = ', '): string {
  const found = tokens.filter(([bit]) => bit !== 0 && ((value & bit) >>> 0) === bit >>> 0).map(([, name]) => name);
  return found.length === 0 ? none : found.join(separator);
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

export function fixedText(value: number, decimals: number): string {
  const scale = 2 ** 24;
  const scaled = value * scale;
  if (!Number.isInteger(scaled) || value < 0) return value.toFixed(decimals);
  const numerator = BigInt(scaled) * BigInt(10) ** BigInt(decimals);
  const denominator = BigInt(scale);
  let quotient = numerator / denominator;
  const twice = (numerator % denominator) * BigInt(2);
  if (twice > denominator || (twice === denominator && quotient % BigInt(2) === BigInt(1))) quotient += BigInt(1);
  const digits = quotient.toString().padStart(decimals + 1, '0');
  return decimals === 0 ? digits : `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}

export function maskToPrefixLength(mask: number): number {
  for (let prefix = 32; prefix >= 0; prefix--) {
    const candidate = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    if (candidate === mask) return prefix;
  }
  return -1;
}
