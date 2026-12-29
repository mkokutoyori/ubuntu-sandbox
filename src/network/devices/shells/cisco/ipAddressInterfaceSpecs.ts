import type { ArgumentSpec } from '@/cli/ArgumentTypes';
import type { CommandSpec } from '@/cli/CommandTable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { hostAddressProblem } from '../../router/InterfaceAddressing';

export interface IpAddressHost {
  setPrimaryAddress(address: string, mask: string): string;
  setSecondaryAddress(address: string, mask: string): string;
  clearAddress(): string;
  clearSecondaryAddress(address: string, mask: string): string;
  setNegotiatedAddress(): string;
}

const MODES = ['config-if', 'config-subif'] as const;

const ASSIGNED_FIRST_OCTET = /^(?!0\.|2[4-5]\d\.)/;

const ADRESSE: ArgumentSpec = {
  name: 'adresse', type: 'IP_ADDR', description: 'IP address',
  pattern: ASSIGNED_FIRST_OCTET,
};

const MASQUE: ArgumentSpec = {
  name: 'masque', type: 'IP_ADDR', description: 'IP subnet mask',
  pattern: /^(?!0\.0\.0\.0$)/,
};

const assigned = (args: Readonly<Record<string, string | undefined>>, assign: (address: string, mask: string) => string): string => {
  const [address, mask] = [args.adresse ?? '', args.masque ?? ''];
  return hostAddressProblem(new IPAddress(address), new SubnetMask(mask)) ?? assign(address, mask);
};

export function ipAddressInterfaceSpecs(ctx: () => IpAddressHost): CommandSpec[] {
  return [
    {
      id: 'config-if-ip-address',
      path: ['ip', 'address', ADRESSE, MASQUE],
      description: 'Set the IP address of an interface',
      undoDescription: 'Remove the IP address of an interface',
      modes: MODES, minPrivilege: 15,
      run: (_session, args) =>
        assigned(args, (address, mask) => ctx().setPrimaryAddress(address, mask)),
      undo: () => ctx().clearAddress(),
    },
    {
      id: 'config-if-ip-address-secondary',
      path: ['ip', 'address', ADRESSE, MASQUE, 'secondary'],
      description: 'Set the IP address of an interface',
      undoDescription: 'Remove a secondary IP address',
      modes: MODES, minPrivilege: 15,
      run: (_session, args) =>
        assigned(args, (address, mask) => ctx().setSecondaryAddress(address, mask)),
      undo: (_session, args) =>
        ctx().clearSecondaryAddress(args.adresse ?? '', args.masque ?? ''),
    },
    {
      id: 'config-if-ip-address-nue',
      path: ['ip', 'address'],
      description: 'Set the IP address of an interface',
      undoDescription: 'Remove the IP address of an interface',
      existsOnlyNegated: true,
      modes: MODES, minPrivilege: 15,
      run: () => '% Incomplete command.',
      undo: () => ctx().clearAddress(),
    },
    {
      id: 'config-if-ip-address-negotiated',
      path: ['ip', 'address', 'negotiated'],
      description: 'IP Address negotiated over PPP',
      modes: MODES, minPrivilege: 15,
      run: () => ctx().setNegotiatedAddress(),
    },
  ];
}
