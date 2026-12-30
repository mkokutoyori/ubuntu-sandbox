/**
 * Canonical dotted-quad IPv4 arithmetic.
 *
 * Before this module, every routing engine carried its own private copy of
 * the string-IP <-> uint32 conversion (OSPFEngine.ipToNumber, EIGRP toNum,
 * BGP sameNet's inline `num`, pim/types ipToUint32, CiscoOspfCommands
 * ipToNumber, plus an inline arrow in the OSPF DR election) — six
 * implementations with subtly different validation semantics. These helpers
 * are the single source of truth; `IPAddress.toUint32()` (core/types.ts)
 * remains the object-oriented equivalent for parsed addresses.
 */

/**
 * Convert a dotted-quad string to an unsigned 32-bit integer.
 * Fast path: assumes a well-formed "a.b.c.d" input (use {@link tryIpToUint32}
 * when the input comes from user/CLI data and may be malformed).
 */
export function ipToUint32(ip: string): number {
  const p = ip.split('.');
  return (((+p[0]) << 24) | ((+p[1]) << 16) | ((+p[2]) << 8) | (+p[3])) >>> 0;
}

/** Validating variant: returns null unless `ip` is a well-formed dotted quad. */
export function tryIpToUint32(ip: string): number | null {
  const p = ip.split('.');
  if (p.length !== 4) return null;
  let value = 0;
  for (const part of p) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (n > 255) return null;
    value = ((value << 8) | n) >>> 0;
  }
  return value;
}

/** Convert an unsigned 32-bit integer back to its dotted-quad string. */
export function uint32ToIp(num: number): string {
  return [
    (num >>> 24) & 0xff,
    (num >>> 16) & 0xff,
    (num >>> 8) & 0xff,
    num & 0xff,
  ].join('.');
}

/** Network mask (uint32) for a CIDR prefix length (0-32). */
export function prefixLengthToMaskUint32(bits: number): number {
  if (bits <= 0) return 0;
  if (bits >= 32) return 0xffffffff;
  return (0xffffffff << (32 - bits)) >>> 0;
}

/** Network address of `ip` under a dotted-quad `mask` (e.g. 255.255.255.0). */
export function networkAddress(ip: string, mask: string): string {
  return uint32ToIp((ipToUint32(ip) & ipToUint32(mask)) >>> 0);
}

/** True when both addresses share the subnet defined by a dotted-quad mask. */
export function inSameSubnet(ip1: string, ip2: string, mask: string): boolean {
  const m = ipToUint32(mask);
  return (ipToUint32(ip1) & m) === (ipToUint32(ip2) & m);
}

/**
 * Cisco wildcard (inverse mask) match: a 0 bit must match, a 1 bit is
 * "don't care" — the semantics of `network <net> <wildcard>` statements.
 */
export function wildcardMatches(ip: string, network: string, wildcard: string): boolean {
  const care = (~ipToUint32(wildcard)) >>> 0;
  return (ipToUint32(ip) & care) === (ipToUint32(network) & care);
}

export function broadcastAddress(ip: string, prefixLength: number): string | null {
  if (prefixLength >= 31) return null;
  const value = tryIpToUint32(ip);
  if (value === null) return null;
  const hostMask = (~prefixLengthToMaskUint32(prefixLength)) >>> 0;
  return uint32ToIp((value | hostMask) >>> 0);
}

/** Canonical IPv4 literal validation (four decimal octets, each 0-255). */
export function isValidIPv4(ip: string): boolean {
  return tryIpToUint32(ip) !== null;
}

/**
 * La longueur d'un prefixe `A.B.C.D/L` ou `X:X::X/L`, ou `null`.
 *
 * La coupe est cherchee au DERNIER `/`, un litteral IPv6 n'en portant
 * pas et un nom de zone non plus. L'adresse est confiee au validateur de
 * sa famille plutot que redite en expression reguliere : une seconde
 * ecriture de « qu'est-ce qu'une adresse » finirait par accepter ce que
 * la premiere refuse.
 */
export function cidrPrefixLength(cidr: string, v6 = false): number | null {
  const coupe = cidr.lastIndexOf('/');
  if (coupe < 0) return null;
  const adresse = cidr.slice(0, coupe);
  const brut = cidr.slice(coupe + 1);
  if (!/^\d+$/.test(brut)) return null;
  const longueur = Number(brut);
  if (longueur < 0 || longueur > (v6 ? 128 : 32)) return null;
  return (v6 ? isValidIPv6(adresse) : isValidIPv4(adresse)) ? longueur : null;
}

export function isValidSubnetMask(mask: string): boolean {
  const v = tryIpToUint32(mask);
  if (v === null) return false;
  const inverted = (~v) >>> 0;
  return ((inverted + 1) & inverted) === 0;
}

/**
 * RFC 1112 §6.4 — map an IPv4 multicast group to its Ethernet MAC:
 * 01:00:5e + the low-order 23 bits of the group address.
 */
export function ipv4MulticastToMac(group: string): string {
  const parts = group.split('.').map(Number);
  if (parts.length !== 4) return '01:00:5e:00:00:00';
  const b1 = parts[1] & 0x7f;
  const b2 = parts[2] & 0xff;
  const b3 = parts[3] & 0xff;
  return `01:00:5e:${b1.toString(16).padStart(2, '0')}:${b2.toString(16).padStart(2, '0')}:${b3.toString(16).padStart(2, '0')}`;
}

/** True for the IPv4 multicast range 224.0.0.0/4. */
export function isMulticastIpv4(ip: string): boolean {
  const first = parseInt(ip.split('.')[0], 10);
  return first >= 224 && first <= 239;
}

/** Structural IPv6 validation per RFC 4291 §2.2 (single `::`, embedded IPv4 tail, `%zone`). */
export function isValidIPv6(s: string): boolean {
  if (!s.includes(':')) return false;
  const addr = s.split('%')[0];
  if (addr.length === 0) return false;
  const doubleColons = addr.split('::').length - 1;
  if (doubleColons > 1) return false;

  const [head, tail = ''] = addr.split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = tail === '' ? [] : tail.split(':');
  const groups = [...headGroups, ...tailGroups];

  let count = 0;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i];
    const isLast = i === groups.length - 1;
    if (isLast && group.includes('.')) {
      if (!isValidIPv4(group)) return false;
      count += 2;
      continue;
    }
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return false;
    count += 1;
  }

  // '::' must stand for at least one zero group.
  return doubleColons === 1 ? count <= 7 : count === 8;
}

export function classfulMask(ip: string): string {
  const first = parseInt(ip.split('.')[0], 10);
  if (first < 128) return '255.0.0.0';
  if (first < 192) return '255.255.0.0';
  return '255.255.255.0';
}

export function subnetsOfRange(first: string, last: string): readonly { readonly network: string; readonly mask: string }[] {
  const subnets: { network: string; mask: string }[] = [];
  const end = ipToUint32(last);
  for (let start = ipToUint32(first); start <= end;) {
    let size = 1;
    while (size < 2 ** 32 && start % (size * 2) === 0 && start + size * 2 - 1 <= end) size *= 2;
    subnets.push({ network: uint32ToIp(start), mask: uint32ToIp((2 ** 32 - size) >>> 0) });
    start += size;
  }
  return subnets;
}
