import { IPAddress, IPv6Address, SubnetMask } from '../core/types';

export type Ikev2IdentityKind = 'address' | 'fqdn' | 'email' | 'dn' | 'key-id';

export interface Ikev2Identity {
  readonly kind: Ikev2IdentityKind;
  readonly value: string;
}

export type Ikev2LocalIdentity =
  | { readonly kind: 'address'; readonly address: IPAddress | IPv6Address }
  | { readonly kind: 'fqdn' | 'email' | 'key-id'; readonly value: string }
  | { readonly kind: 'dn' };

export type Ikev2RemoteMatch =
  | { readonly kind: 'any' }
  | { readonly kind: 'address'; readonly address: IPAddress; readonly mask: SubnetMask }
  | { readonly kind: 'prefix'; readonly prefix: IPv6Address; readonly length: number }
  | { readonly kind: 'fqdn' | 'email'; readonly domain: boolean; readonly value: string }
  | { readonly kind: 'key-id'; readonly value: string };

const ANY_ADDRESS = '0.0.0.0';
const HOST_MASK = new SubnetMask('255.255.255.255');
const ANY_MASK = new SubnetMask(ANY_ADDRESS);

export function addressMatch(address: IPAddress, mask?: SubnetMask): Ikev2RemoteMatch {
  return { kind: 'address', address, mask: mask ?? (address.toString() === ANY_ADDRESS ? ANY_MASK : HOST_MASK) };
}

export function ikev2IdentityOf(value: string, kind?: Ikev2IdentityKind): Ikev2Identity {
  if (kind !== undefined) return { kind, value };
  if (IPAddress.tryParse(value) !== null || IPv6Address.tryParse(value) !== null) return { kind: 'address', value };
  if (value.includes('=')) return { kind: 'dn', value };
  return { kind: value.includes('@') ? 'email' : 'fqdn', value };
}

export function describeLocalIdentity(identity: Ikev2LocalIdentity): string {
  if (identity.kind === 'dn') return 'dn';
  return `${identity.kind} ${identity.kind === 'address' ? identity.address : identity.value}`;
}

export function describeRemoteMatch(match: Ikev2RemoteMatch): string {
  switch (match.kind) {
    case 'any': return 'any';
    case 'address': return `address ${match.address} ${match.mask}`;
    case 'prefix': return `address ${match.prefix}/${match.length}`;
    case 'key-id': return `key-id ${match.value}`;
    default: return `${match.kind} ${match.domain ? 'domain ' : ''}${match.value}`;
  }
}

export function remoteMatchLine(match: Ikev2RemoteMatch): string {
  return match.kind === 'address' && match.address.toString() === ANY_ADDRESS && match.mask.toString() === ANY_ADDRESS
    ? `address ${ANY_ADDRESS}` : describeRemoteMatch(match);
}

const domainOf = (kind: 'fqdn' | 'email', value: string): string => value.slice(value.indexOf(kind === 'fqdn' ? '.' : '@') + 1);

export function remoteMatches(match: Ikev2RemoteMatch, identity: Ikev2Identity): boolean {
  if (match.kind === 'any') return true;
  if (match.kind === 'address') {
    const address = identity.kind === 'address' ? IPAddress.tryParse(identity.value) : null;
    return address !== null && address.isInSameSubnet(match.address, match.mask);
  }
  if (match.kind === 'prefix') {
    const address = identity.kind === 'address' ? IPv6Address.tryParse(identity.value) : null;
    return address !== null && address.isInSameSubnet(match.prefix, match.length);
  }
  if (identity.kind !== match.kind) return false;
  if (match.kind === 'key-id') return identity.value === match.value;
  const presented = match.domain ? domainOf(match.kind, identity.value) : identity.value;
  return presented.toLowerCase() === match.value.toLowerCase();
}
