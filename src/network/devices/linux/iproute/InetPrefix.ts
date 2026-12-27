import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';
import { strtolWhole } from '@/network/core/CRuntime';
import { failure } from './IprouteFailure';

export type InetFamily = 'inet' | 'inet6';
export type AddressFamily = 'any' | InetFamily | 'link' | 'mpls' | 'bridge';

export type InetAddress =
  | { readonly family: 'inet'; readonly address: IPAddress }
  | { readonly family: 'inet6'; readonly address: IPv6Address };

export interface InetPrefix {
  readonly family: AddressFamily;
  readonly address: IPAddress | IPv6Address | null;
  readonly bits: number;
  readonly lengthGiven: boolean;
}

const ANYTHING: ReadonlySet<string> = new Set(['default', 'any', 'all']);
const FAMILY_WORDS: readonly AddressFamily[] = ['inet', 'inet6', 'link', 'mpls', 'bridge'];

export const familyOf = (word: string): AddressFamily => FAMILY_WORDS.find((family) => family === word) ?? 'any';
export const familyBits = (family: AddressFamily): number => (family === 'inet6' ? 128 : 32);
const familyText = (family: AddressFamily): string => (family === 'any' ? 'any valid' : family);

function legacyIpv4(text: string): IPAddress | null {
  const parts = text.split('.');
  if (parts.length > 4) return null;
  const octets = parts.map((part) => (/^\d/.test(part) ? strtolWhole(part, 0) : null));
  if (octets.some((octet) => octet === null || octet < 0 || octet > 255)) return null;
  return IPAddress.tryParse([...octets, 0, 0, 0].slice(0, 4).join('.'));
}

export function parseInetAddress(text: string, family: AddressFamily = 'any'): InetAddress | null {
  if (text.includes(':')) {
    if (family !== 'any' && family !== 'inet6') return null;
    const address = text.includes('%') ? null : IPv6Address.tryParse(text);
    return address === null ? null : { family: 'inet6', address };
  }
  if (family !== 'any' && family !== 'inet') return null;
  const address = legacyIpv4(text);
  return address === null ? null : { family: 'inet', address };
}

function netmaskBits(text: string): number | null {
  const plain = strtolWhole(text, 0);
  if (plain !== null) return plain;
  const dotted = parseInetAddress(text, 'inet');
  if (dotted === null || dotted.family !== 'inet') return null;
  try {
    return new SubnetMask(dotted.address.toString()).toCIDR();
  } catch {
    return null;
  }
}

export function parseInetPrefix(text: string, family: AddressFamily = 'any'): InetPrefix | null {
  const slash = text.indexOf('/');
  const host = slash < 0 ? text : text.slice(0, slash);
  if (ANYTHING.has(host)) {
    return slash < 0 ? { family, address: null, bits: 0, lengthGiven: host === 'default' } : null;
  }
  const parsed = parseInetAddress(host, family);
  if (parsed === null) return null;
  const limit = familyBits(parsed.family);
  if (slash < 0) return { ...parsed, bits: limit, lengthGiven: false };
  const bits = netmaskBits(text.slice(slash + 1));
  return bits === null || bits < 0 || bits > limit ? null : { ...parsed, bits, lengthGiven: true };
}

export function expectAddress(text: string, family: AddressFamily): InetPrefix {
  const wanted = ANYTHING.has(text) ? parseInetPrefix(text, family) : parseInetAddress(text, family);
  if (wanted === null) throw failure(`Error: ${familyText(family)} address is expected rather than "${text}".`);
  return 'bits' in wanted ? wanted : { ...wanted, bits: familyBits(wanted.family), lengthGiven: false };
}

export function expectPrefix(text: string, family: AddressFamily): InetPrefix {
  if (family === 'link') throw failure(`Error: "${text}" may be inet prefix, but it is not allowed in this context.`);
  const prefix = parseInetPrefix(text, family);
  if (prefix === null) throw failure(`Error: ${familyText(family)} prefix is expected rather than "${text}".`);
  return prefix;
}

export function expectIpv4(text: string): IPAddress {
  const parsed = parseInetAddress(text, 'inet');
  if (parsed === null || parsed.family !== 'inet') throw failure(`Error: an IP address is expected rather than "${text}"`);
  return parsed.address;
}

function addressBits(address: IPAddress | IPv6Address): string {
  if (address instanceof IPAddress) return address.getOctets().map((octet) => octet.toString(2).padStart(8, '0')).join('');
  return address.getHextets().map((hextet) => hextet.toString(2).padStart(16, '0')).join('');
}

export function prefixCovers(prefix: InetPrefix, text: string): boolean {
  if (prefix.address === null) return true;
  const candidate = parseInetAddress(text);
  return candidate !== null && candidate.family === prefix.family
    && addressBits(candidate.address).slice(0, prefix.bits) === addressBits(prefix.address).slice(0, prefix.bits);
}

export function hasHostBits(prefix: InetPrefix): boolean {
  return prefix.address !== null && addressBits(prefix.address).slice(prefix.bits).includes('1');
}
