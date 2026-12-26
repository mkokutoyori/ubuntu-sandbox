import { IPAddress, IPv6Address, SubnetMask } from '../../../core/types';

const LOOKS_LIKE_IPV4 = /^[0-9./]+$/;
const LOOKS_LIKE_IPV6 = /^[a-fA-F0-9:./]+$/;
const DOTTED_QUAD = /^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/;
const GROUPS = /^(?:[0-9a-fA-F]{0,4}:)+(?:[0-9a-fA-F]{0,4}|\d{1,3}(?:\.\d{1,3}){3})$/;

function ipv4Of(text: string): IPAddress | null {
  return DOTTED_QUAD.test(text) ? IPAddress.tryParse(text) : null;
}

function ipv6Of(text: string): IPv6Address | null {
  if (!GROUPS.test(text) || /:::/.test(text) || (/^:[^:]/.test(text)) || (/[^:]:$/.test(text))) return null;
  const dotted = /[\d.]+$/.exec(text)?.[0] ?? '';
  if (dotted.includes('.') && ipv4Of(dotted) === null) return null;
  return IPv6Address.tryParse(text);
}

const isCidr = (mask: string, v6: boolean): boolean => /^[0-9]+$/.test(mask) && Number(mask) <= (v6 ? 128 : 32);

function isDottedQuad(text: string, v6: boolean): boolean {
  if (v6 || !/^[0-9]+\.[0-9.]+$/.test(text)) return false;
  const quads = text.split('.');
  return quads.length === 4 && quads.every((quad) => quad !== '' && Number(quad) <= 255);
}

const isNetmask = (mask: string, v6: boolean): boolean => isCidr(mask, v6) || isDottedQuad(mask, v6);

export function isIpv6Text(address: string): boolean {
  if (address.length > 43 || !LOOKS_LIKE_IPV6.test(address)) return false;
  const [host, mask, ...rest] = address.split('/');
  return ipv6Of(host) !== null && rest.length === 0 && (mask === undefined || isCidr(mask, true));
}

export function isIpv4Text(address: string): boolean {
  if (address.length > 31 || !LOOKS_LIKE_IPV4.test(address)) return false;
  const [host, mask, ...rest] = address.split('/');
  return ipv4Of(host) !== null && rest.length === 0 && (mask === undefined || isNetmask(mask, false));
}

export const isAddressText = (address: string): boolean => isIpv4Text(address) || isIpv6Text(address);

function maskOf(mask: string): SubnetMask {
  return isCidr(mask, false) ? SubnetMask.fromCIDR(Number(mask)) : new SubnetMask(mask);
}

function prefixOf(mask: string): string {
  const octets = mask.split('.').map(Number);
  const bits = octets.map((octet) => octet.toString(2).padStart(8, '0')).join('');
  return /^1*0*$/.test(bits) ? String(bits.replace(/0+$/, '').length) : mask;
}

function ipv4Network(host: string, mask: string): string {
  const octets = (isDottedQuad(mask, false) ? mask : maskOf(mask).toString()).split('.').map(Number);
  return host.split('.').map((octet, index) => Number(octet) & octets[index]).join('.');
}

export function ipv6Text(address: IPv6Address): string {
  const groups = address.getHextets();
  const embedded = groups.slice(0, 5).every((group) => group === 0) && (groups[5] === 0xffff || (groups[5] === 0 && groups[6] !== 0));
  if (!embedded) return address.toString();
  const tail = [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff].join('.');
  return groups[5] === 0 ? `::${tail}` : `::ffff:${tail}`;
}

export interface NormalizedAddress {
  readonly address: string;
  readonly changed: boolean;
}

export function normalizeAddress(original: string, v6: boolean): NormalizedAddress {
  const [host, given] = original.split('/');
  let mask: string | undefined = given;
  if (v6 ? mask === '128' : mask === '32' || mask === '255.255.255.255') mask = undefined;
  if (!v6 && mask !== undefined && isDottedQuad(mask, v6)) mask = prefixOf(mask);
  const parsed = v6 ? ipv6Of(host) : ipv4Of(host);
  if (parsed === null) throw new Error(`Invalid address '${original}'`);
  const canonical = v6 ? ipv6Text(parsed as IPv6Address) : String(parsed);
  let changed = canonical !== host;
  if (mask === undefined) return { address: canonical, changed };
  if (v6) return { address: `${canonical}/${mask}`, changed };
  const network = ipv4Network(canonical, mask);
  if (network !== canonical) changed = true;
  return { address: `${network}/${mask}`, changed };
}

export function isInNetwork(tested: string, network: string, v6: boolean): boolean {
  const [networkHost, mask, ...rest] = network.split('/');
  if (mask === undefined || rest.length > 0 || !isNetmask(mask, v6)) throw new Error(`Invalid network '${network}'`);
  if (networkHost === '0.0.0.0' || networkHost === '::') return true;
  const host = tested.split('/')[0];
  if (host === '0.0.0.0' || host === '::') return true;
  if (!v6) return ipv4Network(networkHost, mask) === ipv4Network(host, mask);
  const [expected, actual] = [ipv6Of(networkHost), ipv6Of(host)];
  if (expected === null || actual === null) throw new Error(`Invalid address '${tested}'`);
  return actual.isInSameSubnet(expected, Number(mask));
}
