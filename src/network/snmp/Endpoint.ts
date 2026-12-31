import { addressTextWithoutScope, IPAddress, IPv6Address, IPV6_LOOPBACK, IPV6_UNSPECIFIED } from '../core/types';
import type { DialAddress } from '../tcp/dial';
import { DUAL_STACK, type IpFamily } from '../tcp/TcpStack';

export interface Endpoint {
  readonly address: string;
  readonly iface: string | null;
  readonly port: number | null;
}

export type TransportTarget =
  | { readonly kind: 'udp'; readonly families: readonly IpFamily[]; readonly endpoint: string }
  | { readonly kind: 'other'; readonly domain: string };

export type EndpointHost =
  | { readonly kind: 'address'; readonly address: DialAddress }
  | { readonly kind: 'name'; readonly name: string; readonly scope: string | null }
  | { readonly kind: 'none' };

const MAX_PORT = 0xffff;
const ANY_ADDRESS: Readonly<Record<IpFamily, DialAddress>> = { ipv4: new IPAddress('0.0.0.0'), ipv6: IPV6_UNSPECIFIED };
const LOOPBACK: Readonly<Record<IpFamily, DialAddress>> = { ipv4: new IPAddress('127.0.0.1'), ipv6: IPV6_LOOPBACK };

const UDP_DOMAINS: ReadonlyMap<string, readonly IpFamily[]> = new Map<string, readonly IpFamily[]>([
  ['udp', ['ipv4']], ['udp6', ['ipv6']], ['ipv6', ['ipv6']], ['udpv6', ['ipv6']], ['udpipv6', ['ipv6']],
]);

const OTHER_DOMAINS: ReadonlySet<string> = new Set([
  'tcp', 'tcp6', 'tcpv6', 'tcpipv6', 'unix', 'ipx', 'aal5pvc', 'pvc', 'tls', 'dtls', 'dtlsudp', 'tlstcp', 'ssh', 'callback', 'alias',
]);

export function transportTarget(text: string): TransportTarget {
  const colon = text.indexOf(':');
  const domain = colon < 0 ? '' : text.slice(0, colon).toLowerCase();
  const families = UDP_DOMAINS.get(domain);
  if (families !== undefined) return { kind: 'udp', families, endpoint: text.slice(colon + 1) };
  if (OTHER_DOMAINS.has(domain)) return { kind: 'other', domain };
  if (text.startsWith('/')) return { kind: 'other', domain: 'unix' };
  return { kind: 'udp', families: DUAL_STACK, endpoint: text };
}

function splitAddress(text: string): { address: string; rest: string } | null {
  if (text.startsWith('[')) {
    const end = text.indexOf(']');
    return end < 0 ? null : { address: text.slice(1, end), rest: text.slice(end + 1) };
  }
  if (text.startsWith('@') || (text.startsWith(':') && text[1] !== ':')) return { address: '', rest: text };
  const at = text.indexOf('@');
  const colon = text.indexOf(':');
  const cut = at >= 0 ? at : colon >= 0 && colon === text.lastIndexOf(':') ? colon : text.length;
  return { address: text.slice(0, cut), rest: text.slice(cut) };
}

export function parseEndpoint(text: string): Endpoint | null {
  const port = (digits: string): number | null => (/^\d+$/.test(digits) && Number(digits) <= MAX_PORT ? Number(digits) : null);
  if (/^\d+$/.test(text)) return port(text) === null ? null : { address: '', iface: null, port: port(text) };
  const split = splitAddress(text);
  if (split === null) return null;
  let { rest } = split;
  let iface: string | null = null;
  if (rest.startsWith('@')) {
    const colon = rest.indexOf(':');
    iface = rest.slice(1, colon < 0 ? undefined : colon) || null;
    rest = colon < 0 ? '' : rest.slice(colon);
  }
  if (rest === '') return { address: split.address, iface, port: null };
  const typed = rest.startsWith(':') ? port(rest.slice(1)) : null;
  return typed === null ? null : { address: split.address, iface, port: typed };
}

export function readEndpointHost(text: string, family: IpFamily): EndpointHost {
  if (text === '') return { kind: 'address', address: ANY_ADDRESS[family] };
  const dotted = IPAddress.tryParse(text);
  if (family === 'ipv4') {
    if (dotted !== null) return { kind: 'address', address: dotted };
    return text.includes(':') ? { kind: 'none' } : { kind: 'name', name: text, scope: null };
  }
  const percent = text.indexOf('%');
  const bare = percent < 0 ? text : text.slice(0, percent);
  const scope = percent < 0 ? null : text.slice(percent + 1);
  const literal = bare.includes(':') ? IPv6Address.tryParse(bare) : null;
  if (literal !== null) return { kind: 'address', address: literal.withScopeId(scope) };
  return dotted !== null || bare.includes(':') ? { kind: 'none' } : { kind: 'name', name: bare, scope };
}

export function readPeerHost(text: string, family: IpFamily): EndpointHost {
  const read = readEndpointHost(text, family);
  return read.kind === 'address' && read.address.isUnspecified() ? { kind: 'address', address: LOOPBACK[family] } : read;
}

export function udpPeerText(remote: DialAddress, remotePort: number, local: DialAddress | null, localPort: number): string {
  if (!(remote instanceof IPv6Address)) return `UDP: [${remote}]:${remotePort}->[${local ?? ANY_ADDRESS.ipv4}]:${localPort}`;
  const scope = remote.getScopeId();
  return `UDP/IPv6: [${addressTextWithoutScope(remote)}${scope === null ? '' : `%${scope}`}]:${remotePort}`;
}

export function scopedAddress(address: DialAddress | null, scope: string | null): DialAddress | null {
  return address instanceof IPv6Address && scope !== null ? address.withScopeId(scope) : address;
}

export function scopedToLink(address: DialAddress, link: string): DialAddress {
  return address instanceof IPv6Address && address.isLinkLocal() ? address.withScopeId(link) : address;
}
