import { ipToUint32, isValidIPv4, isValidIPv6, isValidSubnetMask, networkAddress } from '../../../../../core/ip';
import { anyAddress6, hostAddress, prefixAddress6, rangeAddress, rangeAddress6, subnetAddress, fqdnAddress, type AddressObject } from '../../../model/AddressObject';
import type { WordCursor } from './WordCursor';

export type AsaAddress =
  | { readonly kind: 'any' | 'any4' | 'any6' }
  | { readonly kind: 'host'; readonly address: string }
  | { readonly kind: 'subnet'; readonly network: string; readonly mask: string }
  | { readonly kind: 'prefix'; readonly prefix: string; readonly length: number }
  | { readonly kind: 'range'; readonly first: string; readonly last: string }
  | { readonly kind: 'fqdn'; readonly name: string; readonly family?: 'v4' | 'v6' }
  | { readonly kind: 'object' | 'object-group' | 'interface'; readonly name: string };

const EVERY_ADDRESS = [0, 2 ** 32 - 1] as const;
const NO_ADDRESS = [1, 0] as const;

export function addressBounds(address: AsaAddress): readonly [number, number] {
  if (address.kind === 'any4' || address.kind === 'any') return EVERY_ADDRESS;
  if (address.kind === 'host' && address.address.includes(':')) return NO_ADDRESS;
  if (address.kind === 'host') return [ipToUint32(address.address), ipToUint32(address.address)];
  if (address.kind !== 'subnet') return NO_ADDRESS;
  const first = ipToUint32(networkAddress(address.network, address.mask));
  return [first, first + (2 ** 32 - 1 - ipToUint32(address.mask))];
}

export type AsaNameResolver = (word: string) => string;

const VERBATIM: AsaNameResolver = (word) => word;

function ipv6Prefix(word: string): AsaAddress | undefined {
  const [prefix, length, ...rest] = word.split('/');
  if (rest.length > 0 || length === undefined || !isValidIPv6(prefix) || !/^\d{1,3}$/.test(length) || Number(length) > 128) return undefined;
  return { kind: 'prefix', prefix, length: Number(length) };
}

export function parseHost(words: WordCursor, named: AsaNameResolver = VERBATIM): AsaAddress {
  return {
    kind: 'host',
    address: words.require((word) => {
      const address = named(word);
      return isValidIPv4(address) || isValidIPv6(address) ? address : undefined;
    }),
  };
}

export function parseNetwork(words: WordCursor, named: AsaNameResolver = VERBATIM): AsaAddress {
  const network = words.require((word) => {
    const address = named(word);
    return isValidIPv4(address) || ipv6Prefix(address) !== undefined ? address : undefined;
  });
  const prefix = ipv6Prefix(network);
  if (prefix !== undefined) return prefix;
  return { kind: 'subnet', network, mask: words.require((word) => (isValidSubnetMask(word) ? word : undefined)) };
}

export function parseRange(words: WordCursor): AsaAddress {
  const address = (word: string): string | undefined => (isValidIPv4(word) || isValidIPv6(word) ? word : undefined);
  return { kind: 'range', first: words.require(address), last: words.require(address) };
}

export function parseAclAddress(words: WordCursor, named: AsaNameResolver = VERBATIM): AsaAddress {
  for (const kind of ['any', 'any4', 'any6'] as const) if (words.accept(kind)) return { kind };
  if (words.accept('host')) return parseHost(words, named);
  for (const kind of ['object', 'object-group', 'interface'] as const) {
    if (words.accept(kind)) return { kind, name: words.take() };
  }
  return parseNetwork(words, named);
}

export function renderAddress(address: AsaAddress): string {
  switch (address.kind) {
    case 'any': case 'any4': case 'any6': return address.kind;
    case 'host': return `host ${address.address}`;
    case 'subnet': return `${address.network} ${address.mask}`;
    case 'prefix': return `${address.prefix}/${address.length}`;
    case 'range': return `range ${address.first} ${address.last}`;
    case 'fqdn': return `fqdn ${address.family === undefined ? '' : `${address.family} `}${address.name}`;
    default: return `${address.kind} ${address.name}`;
  }
}

export function renderObjectBody(address: AsaAddress): string {
  return address.kind === 'subnet' || address.kind === 'prefix' ? `subnet ${renderAddress(address)}` : renderAddress(address);
}

export function addressObjectFor(name: string, address: AsaAddress, predefined = false): AddressObject | undefined {
  const options = { predefined };
  switch (address.kind) {
    case 'any4': return subnetAddress(name, '0.0.0.0', '0.0.0.0', options);
    case 'any6': return anyAddress6(name);
    case 'host': return hostAddress(name, address.address, { ...options, family: isValidIPv6(address.address) ? 'ipv6' : 'ipv4' });
    case 'subnet': return subnetAddress(name, address.network, address.mask, options);
    case 'prefix': return prefixAddress6(name, address.prefix, address.length, options);
    case 'range': return isValidIPv6(address.first)
      ? rangeAddress6(name, address.first, address.last, options) : rangeAddress(name, address.first, address.last, options);
    case 'fqdn': return fqdnAddress(name, address.name, options);
    default: return undefined;
  }
}
