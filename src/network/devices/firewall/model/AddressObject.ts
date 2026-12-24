import { prefixLengthToMaskUint32, tryIpToUint32, uint32ToIp } from '../../../core/ip';

export type AddressObjectKind =
  | 'host'
  | 'subnet'
  | 'range'
  | 'fqdn'
  | 'wildcard-fqdn'
  | 'wildcard'
  | 'geography'
  | 'dynamic'
  | 'vip'
  | 'mac'
  | 'any';

export type AddressFamily = 'ipv4' | 'ipv6';

export interface AddressObject {
  readonly name: string;
  readonly kind: AddressObjectKind;
  readonly family: AddressFamily;
  readonly value?: string;
  readonly endValue?: string;
  readonly careMask?: string;
  readonly macRanges?: readonly string[];
  readonly cacheTtlSec?: number;
  readonly fqdn?: string;
  readonly countryCode?: string;
  readonly tagFilter?: string;
  readonly natRuleId?: string;
  readonly predefined: boolean;
  readonly tags: readonly string[];
  readonly comment?: string;
}

export interface AddressMatchContext {
  resolveFqdn?: (fqdn: string, cacheTtlSec?: number) => readonly string[];
  countryOf?: (ip: string) => string | undefined;
  addressesWithTags?: (filter: string) => readonly string[];
  observedNames?: (ip: string) => readonly string[];
  wildcardMatches?: (pattern: string, name: string) => boolean;
  sourceMac?: string;
}

export interface AddressObjectOptions {
  comment?: string;
  tags?: readonly string[];
  predefined?: boolean;
  family?: AddressFamily;
}

function build(
  fields: Omit<AddressObject, 'predefined' | 'tags' | 'family'>,
  options: AddressObjectOptions,
): AddressObject {
  return Object.freeze({
    ...fields,
    family: options.family ?? 'ipv4',
    predefined: options.predefined ?? false,
    tags: Object.freeze([...(options.tags ?? [])]),
    comment: options.comment,
  });
}

export function hostAddress(name: string, value: string, options: AddressObjectOptions = {}): AddressObject {
  return build({ name, kind: 'host', value }, options);
}

export function subnetAddress(
  name: string, network: string, mask: string | number, options: AddressObjectOptions = {},
): AddressObject {
  return build({ name, kind: 'subnet', value: network, careMask: normaliseMask(mask) }, options);
}

export function wildcardAddress(
  name: string, network: string, careMask: string, options: AddressObjectOptions = {},
): AddressObject {
  return build({ name, kind: 'wildcard', value: network, careMask }, options);
}

export function addressFromCiscoWildcard(
  name: string, network: string, ciscoWildcard: string, options: AddressObjectOptions = {},
): AddressObject {
  return wildcardAddress(name, network, invertMask(ciscoWildcard), options);
}

export function rangeAddress(
  name: string, from: string, to: string, options: AddressObjectOptions = {},
): AddressObject {
  return build({ name, kind: 'range', value: from, endValue: to }, options);
}

export function fqdnAddress(name: string, fqdn: string, options: AddressObjectOptions = {}): AddressObject {
  return build({ name, kind: 'fqdn', fqdn }, options);
}

export function wildcardFqdnAddress(name: string, pattern: string, options: AddressObjectOptions = {}): AddressObject {
  return build({ name, kind: 'wildcard-fqdn', fqdn: pattern }, options);
}

export function geographyAddress(
  name: string, countryCode: string, options: AddressObjectOptions = {},
): AddressObject {
  return build({ name, kind: 'geography', countryCode }, options);
}

export function dynamicAddress(
  name: string, tagFilter: string, options: AddressObjectOptions = {},
): AddressObject {
  return build({ name, kind: 'dynamic', tagFilter }, options);
}

export function vipAddress(
  name: string, mappedAddress: string, natRuleId: string,
  mappedEndAddress?: string, options: AddressObjectOptions = {},
): AddressObject {
  return build(
    { name, kind: 'vip', value: mappedAddress, endValue: mappedEndAddress, natRuleId },
    options,
  );
}

export function anyAddress(name = 'any'): AddressObject {
  return build({ name, kind: 'any' }, { predefined: true });
}

export function anyAddress6(name = 'all6'): AddressObject {
  return build({ name, kind: 'any' }, { predefined: true, family: 'ipv6' });
}

export function prefixAddress6(
  name: string, prefix: string, prefixLength: number,
  options: AddressObjectOptions = {},
): AddressObject {
  return build(
    { name, kind: 'subnet', value: prefix, careMask: String(prefixLength) },
    { ...options, family: 'ipv6' },
  );
}

export function rangeAddress6(
  name: string, from: string, to: string, options: AddressObjectOptions = {},
): AddressObject {
  return build({ name, kind: 'range', value: from, endValue: to },
    { ...options, family: 'ipv6' });
}

export function familyOf(candidate: string): AddressFamily {
  return candidate.includes(':') ? 'ipv6' : 'ipv4';
}

export function macAddress(name: string, ranges: readonly string[], options: AddressObjectOptions = {}): AddressObject {
  return build({ name, kind: 'mac', macRanges: Object.freeze([...ranges]) }, options);
}

function macToNumber(text: string): number | undefined {
  const digits = text.toLowerCase().replace(/[:\-.]/g, '');
  return /^[0-9a-f]{12}$/.test(digits) ? Number.parseInt(digits, 16) : undefined;
}

export function isMacRange(text: string): boolean {
  const [first, second, ...rest] = text.split(/-(?=[0-9a-fA-F]{2}:)/);
  return rest.length === 0 && macToNumber(first) !== undefined
    && (second === undefined || macToNumber(second) !== undefined);
}

function matchesMacRanges(ranges: readonly string[], mac: string | undefined): boolean {
  const value = mac === undefined ? undefined : macToNumber(mac);
  if (value === undefined) return false;
  return ranges.some(range => {
    const [first, second] = range.split(/-(?=[0-9a-fA-F]{2}:)/);
    const low = macToNumber(first);
    const high = macToNumber(second ?? first);
    return low !== undefined && high !== undefined && value >= low && value <= high;
  });
}

export function literalAddress(text: string): AddressObject | undefined {
  const [first, second, ...rest] = text.split('-');
  if (rest.length === 0 && second !== undefined && tryIpToUint32(first) !== null
    && tryIpToUint32(second) !== null) {
    return rangeAddress(text, first, second);
  }
  const [network, length, ...extra] = text.split('/');
  if (extra.length > 0 || tryIpToUint32(network) === null) return undefined;
  if (length === undefined) return hostAddress(text, network);
  const prefix = Number(length);
  return Number.isInteger(prefix) && prefix >= 0 && prefix <= 32
    ? subnetAddress(text, network, prefix) : undefined;
}

export function addressObjectMatches(
  object: AddressObject, candidate: string, context: AddressMatchContext,
): boolean {
  if (object.kind !== 'wildcard-fqdn' && !(object.kind === 'any' && object.family === 'ipv4') && object.family !== familyOf(candidate)) return false;
  if (object.kind === 'any') return true;
  if (object.family === 'ipv6' && object.kind !== 'wildcard-fqdn') return matchesIpv6(object, candidate);

  switch (object.kind) {
    case 'mac':
      return matchesMacRanges(object.macRanges ?? [], context.sourceMac);
    case 'host':
      return sameAddress(candidate, object.value);
    case 'vip':
      return object.endValue === undefined
        ? sameAddress(candidate, object.value)
        : matchesRange(candidate, object.value, object.endValue);
    case 'subnet':
    case 'wildcard':
      return matchesCareMask(candidate, object.value, object.careMask);
    case 'range':
      return matchesRange(candidate, object.value, object.endValue);
    case 'fqdn':
      return matchesResolved(candidate, object.fqdn, context.resolveFqdn, object.cacheTtlSec);
    case 'wildcard-fqdn':
      return object.fqdn !== undefined && (context.observedNames?.(candidate) ?? [])
        .some(name => context.wildcardMatches?.(object.fqdn!, name) === true);
    case 'geography':
      return object.countryCode !== undefined
        && context.countryOf?.(candidate) === object.countryCode;
    case 'dynamic':
      return object.tagFilter !== undefined
        && (context.addressesWithTags?.(object.tagFilter) ?? []).some(a => sameAddress(candidate, a));
    default:
      return false;
  }
}

function matchesIpv6(object: AddressObject, candidate: string): boolean {
  const value = tryIpv6ToBits(candidate);
  if (value === null) return false;

  switch (object.kind) {
    case 'host':
      return sameIpv6(value, object.value);
    case 'subnet':
      return withinIpv6Prefix(value, object.value, object.careMask);
    case 'range':
      return withinIpv6Range(value, object.value, object.endValue);
    case 'vip':
      return object.endValue === undefined
        ? sameIpv6(value, object.value)
        : withinIpv6Range(value, object.value, object.endValue);
    default:
      return false;
  }
}

function sameIpv6(value: bigint, other: string | undefined): boolean {
  const compared = other === undefined ? null : tryIpv6ToBits(other);
  return compared !== null && compared === value;
}

function withinIpv6Prefix(
  value: bigint, prefix: string | undefined, length: string | undefined,
): boolean {
  if (prefix === undefined || length === undefined) return false;
  const base = tryIpv6ToBits(prefix);
  const bits = Number.parseInt(length, 10);
  if (base === null || !Number.isInteger(bits) || bits < 0 || bits > 128) return false;
  const mask = bits === 0
    ? 0n
    : ((1n << BigInt(bits)) - 1n) << BigInt(128 - bits);
  return (value & mask) === (base & mask);
}

function withinIpv6Range(
  value: bigint, from: string | undefined, to: string | undefined,
): boolean {
  if (from === undefined || to === undefined) return false;
  const low = tryIpv6ToBits(from);
  const high = tryIpv6ToBits(to);
  if (low === null || high === null || low > high) return false;
  return value >= low && value <= high;
}

export function tryIpv6ToBits(value: string): bigint | null {
  const text = value.split('%')[0]?.trim() ?? '';
  if (!text.includes(':')) return null;
  const halves = text.split('::');
  if (halves.length > 2) return null;

  const expand = (part: string): string[] =>
    part.length === 0 ? [] : part.split(':');
  const head = expand(halves[0] ?? '');
  const tail = halves.length === 2 ? expand(halves[1] ?? '') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 0 : missing !== 0) return null;

  const groups = halves.length === 2
    ? [...head, ...Array<string>(missing).fill('0'), ...tail]
    : head;
  if (groups.length !== 8) return null;

  let bits = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    bits = (bits << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return bits;
}

function sameAddress(candidate: string, value: string | undefined): boolean {
  if (value === undefined) return false;
  const a = tryIpToUint32(candidate);
  const b = tryIpToUint32(value);
  return a !== null && b !== null && a === b;
}

function matchesCareMask(
  candidate: string, network: string | undefined, careMask: string | undefined,
): boolean {
  if (network === undefined || careMask === undefined) return false;
  const value = tryIpToUint32(candidate);
  const base = tryIpToUint32(network);
  const care = tryIpToUint32(careMask);
  if (value === null || base === null || care === null) return false;
  return ((value & care) >>> 0) === ((base & care) >>> 0);
}

export function matchesRange(candidate: string, from: string | undefined, to: string | undefined): boolean {
  if (from === undefined || to === undefined) return false;
  const value = tryIpToUint32(candidate);
  const low = tryIpToUint32(from);
  const high = tryIpToUint32(to);
  if (value === null || low === null || high === null) return false;
  if (low > high) return false;
  return value >= low && value <= high;
}

function matchesResolved(
  candidate: string, fqdn: string | undefined, resolve: AddressMatchContext['resolveFqdn'],
  cacheTtlSec: number | undefined,
): boolean {
  if (fqdn === undefined || resolve === undefined) return false;
  return resolve(fqdn, cacheTtlSec).some(address => sameAddress(candidate, address));
}

function normaliseMask(mask: string | number): string {
  if (typeof mask === 'number') return uint32ToIp(prefixLengthToMaskUint32(mask));
  return mask;
}

function invertMask(mask: string): string {
  const value = tryIpToUint32(mask);
  if (value === null) return mask;
  return uint32ToIp((~value) >>> 0);
}

export const ANY_IPV4_RANGE = '0.0.0.0-255.255.255.255';

export function ipv4RangeText(network: string, mask: string): string {
  const base = tryIpToUint32(network);
  const bits = tryIpToUint32(mask);
  if (base === null || bits === null) return ANY_IPV4_RANGE;
  const first = (base & bits) >>> 0;
  return `${uint32ToIp(first)}-${uint32ToIp((first | (~bits >>> 0)) >>> 0)}`;
}

export function ipv4RangeOf(address: AddressObject): string | undefined {
  if (address.family === 'ipv6') return undefined;
  if (address.kind === 'any') return ANY_IPV4_RANGE;
  if (address.value === undefined) return undefined;
  if (address.kind === 'subnet') return ipv4RangeText(address.value, address.careMask ?? '255.255.255.255');
  if (address.kind === 'range' || address.kind === 'vip') return `${address.value}-${address.endValue ?? address.value}`;
  return address.kind === 'host' ? `${address.value}-${address.value}` : undefined;
}
