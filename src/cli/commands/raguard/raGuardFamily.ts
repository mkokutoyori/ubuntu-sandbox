import type { ArgumentSpec } from '../../ArgumentTypes';
import type { CommandSpec } from '../../CommandTable';

export const RA_GUARD_MODE = 'config-ra-guard';

export type RaGuardVlanAction = 'add' | 'except' | 'remove' | 'all' | 'none';

export interface RaGuardHost {
  enterPolicy(name: string): string;
  removePolicy(name: string): string;
  setDeviceRole(role: 'host' | 'monitor' | 'router'): string;
  setTrustedPort(trusted: boolean): string;
  attach(policy: string | null, action: RaGuardVlanAction | null, vlans: string | null): string;
  detach(): string;
  showPolicy(name: string | undefined): string;
}

const NAME: ArgumentSpec = { name: 'name', type: 'WORD', description: 'IPv6 RA guard policy name' };

export function raGuardFamily(host: () => RaGuardHost): CommandSpec[] {
  const config = { modes: ['config'], minPrivilege: 15 };
  const policy = { modes: [RA_GUARD_MODE], minPrivilege: 15 };
  const iface = { modes: ['config-if'], minPrivilege: 15 };
  const show = { modes: ['user', 'privileged'], minPrivilege: 1 };
  const vlanList: ArgumentSpec = { name: 'vlans', type: 'WORD', literal: 'vlan-list', description: 'VLAN numbers, for example 1-100,200,300-400' };

  return [
    {
      ...config, id: 'ipv6-nd-raguard-policy', path: ['ipv6', 'nd', 'raguard', 'policy', NAME],
      description: 'Define an RA guard policy name', undoDescription: 'Remove an RA guard policy',
      run: (_s, args) => host().enterPolicy(args.name),
      undo: (_s, args) => host().removePolicy(args.name),
    },
    {
      ...policy, id: 'ra-guard-device-role', path: ['device-role', {
        name: 'role', type: 'ENUM', description: 'Role of the device attached to the port',
        values: [
          { keyword: 'host', description: 'Sets the role of the device to host' },
          { keyword: 'monitor', description: 'Sets the role of the device to monitor' },
          { keyword: 'router', description: 'Sets the role of the device to router' },
        ],
      }],
      description: 'Specify the role of the device attached to the port',
      run: (_s, args) => host().setDeviceRole(args.role as 'host' | 'monitor' | 'router'),
    },
    {
      ...policy, id: 'ra-guard-trusted-port', path: ['trusted-port'],
      description: 'Configure a port to become a trusted port', undoDescription: 'Make the port untrusted',
      run: () => host().setTrustedPort(true),
      undo: () => host().setTrustedPort(false),
    },
    {
      ...iface, id: 'ipv6-nd-raguard-attach', path: ['ipv6', 'nd', 'raguard', 'attach-policy'],
      description: 'Apply the IPv6 RA guard feature on the interface, device role host',
      undoDescription: 'Remove the IPv6 RA guard feature from the interface',
      run: () => host().attach(null, null, null),
      undo: () => host().detach(),
    },
    {
      ...iface, id: 'ipv6-nd-raguard-attach-policy', path: ['ipv6', 'nd', 'raguard', 'attach-policy', NAME],
      description: 'Apply an IPv6 RA guard policy on the interface', undoDescription: 'Remove the IPv6 RA guard feature from the interface',
      run: (_s, args) => host().attach(args.name, null, null),
      undo: () => host().detach(),
    },
    {
      ...iface, id: 'ipv6-nd-raguard-attach-vlan', path: ['ipv6', 'nd', 'raguard', 'attach-policy', NAME, 'vlan', {
        name: 'action', type: 'ENUM', description: 'Which VLANs are inspected',
        values: [
          { keyword: 'add', description: 'Adds a VLAN to be inspected' },
          { keyword: 'all', description: 'ND traffic from all VLANs on the port is inspected' },
          { keyword: 'except', description: 'All VLANs are inspected except the ones specified' },
          { keyword: 'none', description: 'No VLANs are inspected' },
          { keyword: 'remove', description: 'Removes the specified VLAN from RA guard inspection' },
        ],
      }, { ...vlanList, optional: true }],
      description: 'Apply the policy to a set of VLANs',
      run: (_s, args) => {
        const action = args.action as RaGuardVlanAction;
        const listed = action === 'add' || action === 'except' || action === 'remove';
        if (listed !== (args.vlans !== undefined)) return '% Incomplete command.';
        return host().attach(args.name, action, args.vlans ?? null);
      },
    },
    {
      ...show, id: 'show-ipv6-nd-raguard-policy', path: ['show', 'ipv6', 'nd', 'raguard', 'policy', { ...NAME, optional: true }],
      description: 'Display an RA guard policy and the interfaces it is applied on',
      run: (_s, args) => host().showPolicy(args.name),
    },
  ];
}
