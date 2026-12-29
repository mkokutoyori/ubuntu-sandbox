import type { ArgumentType } from '@/cli/ArgumentTypes';
import type { CommandHandler, CommandSpec } from '@/cli/CommandTable';
import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';
import { addressMatch, describeRemoteMatch, type Ikev2LocalIdentity, type Ikev2RemoteMatch } from '@/network/ipsec/Ikev2Identity';
import type { IKEv2Profile } from '@/network/ipsec/IPSecTypes';
import { CISCO_ERRORS } from '../cli-utils';

const REMOTE = ['match', 'identity', 'remote'] as const;
const LOCAL = ['identity', 'local'] as const;

const place = (name: string, type: ArgumentType, description: string, optional = false) => ({ name, type, description, ...(optional ? { optional } : {}) });

export interface IdentityForm {
  readonly id: string;
  readonly path: CommandSpec['path'];
  readonly description: string;
  read(args: Record<string, string>): Ikev2RemoteMatch;
}

export const NAMED_IDENTITIES: readonly IdentityForm[] = [
  { id: 'fqdn-domain', path: ['fqdn', 'domain', place('name', 'WORD', 'Domain part of the FQDN')], description: 'Match the domain part of the FQDN',
    read: ({ name }) => ({ kind: 'fqdn', domain: true, value: name }) },
  { id: 'fqdn', path: ['fqdn', place('name', 'WORD', 'FQDN of the peer')], description: 'Fully qualified domain name string',
    read: ({ name }) => ({ kind: 'fqdn', domain: false, value: name }) },
  { id: 'email-domain', path: ['email', 'domain', place('name', 'WORD', 'Domain part of the email identity')], description: 'Match the domain part of the email identity',
    read: ({ name }) => ({ kind: 'email', domain: true, value: name }) },
  { id: 'email', path: ['email', place('name', 'WORD', 'Email identity of the peer')], description: 'Email identity',
    read: ({ name }) => ({ kind: 'email', domain: false, value: name }) },
  { id: 'key-id', path: ['key-id', place('name', 'WORD', 'Opaque string')], description: 'Key-id opaque string', read: ({ name }) => ({ kind: 'key-id', value: name }) },
];

export function hostIdentity(text: string): Ikev2RemoteMatch | null {
  const address = IPAddress.tryParse(text);
  if (address !== null) return { kind: 'address', address, mask: new SubnetMask('255.255.255.255') };
  const prefix = IPv6Address.tryParse(text);
  return prefix === null ? null : { kind: 'prefix', prefix, length: 128 };
}

export function ikev2IdentitySpecs(selected: () => IKEv2Profile | null): CommandSpec[] {
  const base = { modes: ['config-ikev2-profile'], minPrivilege: 15 };

  const remote = (id: string, path: CommandSpec['path'], description: string, read: (args: Record<string, string>) => Ikev2RemoteMatch | null): CommandSpec => {
    const change = (apply: (matches: Ikev2RemoteMatch[], match: Ikev2RemoteMatch) => Ikev2RemoteMatch[]): CommandHandler => (_session, args) => {
      const profile = selected();
      const match = read(args as Record<string, string>);
      if (match === null) return CISCO_ERRORS.INVALID_INPUT;
      if (profile) profile.remoteIdentities = apply(profile.remoteIdentities ?? [], match);
      return '';
    };
    const others = (matches: Ikev2RemoteMatch[], match: Ikev2RemoteMatch) => matches.filter((known) => describeRemoteMatch(known) !== describeRemoteMatch(match));
    return {
      ...base, id: `ikev2-profile-match-${id}`, path: [...REMOTE, ...path], description,
      run: change((matches, match) => [...others(matches, match), match]), undo: change(others),
    };
  };

  const local = (id: string, path: CommandSpec['path'], description: string, read: (args: Record<string, string>) => Ikev2LocalIdentity | null): CommandSpec => ({
    ...base, id: `ikev2-profile-identity-${id}`, path: [...LOCAL, ...path], description, undoOmitsArguments: true,
    run: (_session, args) => {
      const profile = selected();
      const identity = read(args as Record<string, string>);
      if (identity === null) return CISCO_ERRORS.INVALID_INPUT;
      if (profile) profile.identityLocal = identity;
      return '';
    },
    undo: () => { delete selected()?.identityLocal; return ''; },
  });

  return [
    remote('any', ['any'], 'Match any remote identity', () => ({ kind: 'any' })),
    remote('address', ['address', place('address', 'IP_ADDR', 'IPv4 address'), place('mask', 'SUBNET_MASK', 'Specify the mask', true)], 'IP address(es)',
      ({ address, mask }) => addressMatch(new IPAddress(address), mask === undefined ? undefined : new SubnetMask(mask))),
    remote('prefix', ['address', place('prefix', 'IPV6_PREFIX', 'IPv6 address and prefix')], 'IP address(es)', ({ prefix }) => {
      const [address, length] = prefix.split('/');
      const parsed = IPv6Address.tryParse(address);
      return parsed === null ? null : { kind: 'prefix', prefix: parsed, length: Number(length ?? 128) };
    }),
    ...NAMED_IDENTITIES.map((form) => remote(form.id, form.path, form.description, form.read)),
    {
      ...base, id: 'ikev2-profile-match-certificate', path: ['match', 'certificate', place('map', 'WORD', 'Certificate map label')], description: 'Peer certificate attributes',
      run: (_session, { map }) => { const profile = selected(); if (profile) profile.certificateMaps = [...new Set([...(profile.certificateMaps ?? []), map])]; return ''; },
      undo: (_session, { map }) => { const profile = selected(); if (profile) profile.certificateMaps = profile.certificateMaps?.filter((label) => label !== map); return ''; },
    },
    local('address', ['address', place('address', 'IP_ANY', 'IPv4 or IPv6 address')], 'Address', ({ address }) => {
      const parsed = IPAddress.tryParse(address) ?? IPv6Address.tryParse(address);
      return parsed === null ? null : { kind: 'address', address: parsed };
    }),
    local('dn', ['dn'], 'Distinguished Name', () => ({ kind: 'dn' })),
    ...(['fqdn', 'email', 'key-id'] as const).map((kind) => local(kind, [kind, place('value', 'WORD', `${kind} string`)],
      kind === 'fqdn' ? 'Fully Qualified Domain Name' : kind === 'email' ? 'Email address' : 'Use an opaque key identifier', ({ value }) => ({ kind, value }))),
  ];
}
