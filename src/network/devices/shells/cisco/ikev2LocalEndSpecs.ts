import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import type { CommandHandler, CommandSpec } from '@/cli/CommandTable';
import { IPAddress, IPv6Address } from '@/network/core/types';
import { ANY_FVRF, describeLocalMatch, type Ikev2LocalCriteria, type Ikev2LocalMatch } from '@/network/ipsec/Ikev2LocalEnd';
import { CISCO_ERRORS } from '../cli-utils';

export interface LocalEndHost {
  criteria(): Ikev2LocalCriteria | null;
  interfaceNamed(text: string): string | null;
}

const LOCAL = ['match', 'address', 'local'] as const;
const ADDRESS: ArgumentSpec = { name: 'address', type: 'IP_ANY', description: 'IPv4 or IPv6 address' };

export function ikev2LocalEndSpecs(mode: 'config-ikev2-profile' | 'config-ikev2-policy', host: () => LocalEndHost): CommandSpec[] {
  const base = { modes: [mode], minPrivilege: 15 };

  const fvrf = (id: string, place: CommandSpec['path'][number], description: string, read: (args: Record<string, string>) => string): CommandSpec => ({
    ...base, id: `${mode}-fvrf-${id}`, path: ['match', 'fvrf', place], description, undoOmitsArguments: true,
    run: (_session, args) => { const criteria = host().criteria(); if (criteria) criteria.fvrf = read(args as Record<string, string>); return ''; },
    undo: () => { delete host().criteria()?.fvrf; return ''; },
  });

  const local = (id: string, path: CommandSpec['path'], description: string, read: (args: Record<string, string>) => Ikev2LocalMatch | null): CommandSpec => {
    const change = (keep: boolean): CommandHandler => (_session, args) => {
      const match = read(args as Record<string, string>);
      if (match === null) return CISCO_ERRORS.INVALID_INPUT;
      const criteria = host().criteria();
      if (criteria === null) return '';
      const others = (criteria.localMatches ?? []).filter((known) => describeLocalMatch(known) !== describeLocalMatch(match));
      criteria.localMatches = keep ? [...others, match] : others;
      return '';
    };
    return { ...base, id: `${mode}-local-${id}`, path: [...LOCAL, ...path], description, run: change(true), undo: change(false) };
  };

  return [
    fvrf('any', 'any', 'Any fvrf', () => ANY_FVRF),
    fvrf('name', { name: 'vrf', type: 'WORD', description: 'fvrf name' }, 'fvrf of the peer', ({ vrf }) => vrf),
    local('address', [ADDRESS], 'Local address', ({ address }) => {
      const parsed = IPAddress.tryParse(address) ?? IPv6Address.tryParse(address);
      return parsed === null ? null : { kind: 'address', address: parsed };
    }),
    ...(mode === 'config-ikev2-profile' ? [local('interface', ['interface', { name: 'name', type: 'INTERFACE', description: 'Local interface' }], 'Local interface', ({ name }) => {
      const known = host().interfaceNamed(name);
      return known === null ? null : { kind: 'interface', name: known };
    })] : []),
  ];
}
