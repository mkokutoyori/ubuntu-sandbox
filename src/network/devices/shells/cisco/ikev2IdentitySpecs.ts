import type { ArgumentType } from '@/cli/ArgumentTypes';
import type { CommandHandler, CommandSpec } from '@/cli/CommandTable';
import { IPAddress, IPv6Address, SubnetMask } from '@/network/core/types';
import { addressMatch, describeRemoteMatch, type Ikev2LocalIdentity, type Ikev2RemoteMatch } from '@/network/ipsec/Ikev2Identity';
import type { IKEv2Profile } from '@/network/ipsec/IPSecTypes';
import { CISCO_ERRORS } from '../cli-utils';

const REMOTE = ['match', 'identity', 'remote'] as const;
const LOCAL = ['identity', 'local'] as const;

const place = (name: string, type: ArgumentType, description: string, optional = false) => ({ name, type, description, ...(optional ? { optional } : {}) });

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
    remote('fqdn-domain', ['fqdn', 'domain', place('name', 'WORD', 'Domain part of the FQDN')], 'Match the domain part of the FQDN',
      ({ name }) => ({ kind: 'fqdn', domain: true, value: name })),
    remote('fqdn', ['fqdn', place('name', 'WORD', 'FQDN of the peer')], 'Fully qualified domain name string', ({ name }) => ({ kind: 'fqdn', domain: false, value: name })),
    remote('email-domain', ['email', 'domain', place('name', 'WORD', 'Domain part of the email identity')], 'Match the domain part of the email identity',
      ({ name }) => ({ kind: 'email', domain: true, value: name })),
    remote('email', ['email', place('name', 'WORD', 'Email identity of the peer')], 'Email identity', ({ name }) => ({ kind: 'email', domain: false, value: name })),
    remote('key-id', ['key-id', place('name', 'WORD', 'Opaque string')], 'Key-id opaque string', ({ name }) => ({ kind: 'key-id', value: name })),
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
