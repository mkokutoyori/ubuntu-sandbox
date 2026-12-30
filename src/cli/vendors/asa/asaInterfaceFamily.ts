import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaInterfaceHost {
  selectInterface(text: string): string;
  removeInterface(text: string): string;
  nameif(name: string | undefined): string;
  securityLevel(level: string | undefined): string;
  ipAddress(text: string | undefined): string;
  vlan(id: string | undefined): string;
  describe(text: string | undefined): string;
  shutdown(down: boolean): string;
  speed(value: string | undefined): string;
  duplex(value: string | undefined): string;
  managementOnly(reserved: boolean): string;
  mtu(nameif: string, bytes: string | undefined): string;
  staticArp(text: string, present: boolean): string;
  showInterface(text: string | undefined): string;
  showIpAddress(text: string | undefined): string;
  showRoute(text: string | undefined): string;
  showArp(): string;
  clearArp(): string;
  clearInterface(text: string | undefined): string;
  showNames(): string;
}

type Args = Readonly<Record<string, string | undefined>>;

const INTERFACE_MODES = ['config-if', 'config-subif'] as const;

const rest = (name: string, description: string, alternatives: readonly EnumValue[] = [], optional = false): ArgumentSpec => ({
  name, type: 'REST', description, ...(alternatives.length > 0 ? { alternatives, leadingOnly: true } : {}), ...(optional ? { optional: true } : {}),
});

const word = (name: string, description: string, optional = false): ArgumentSpec => ({ name, type: 'WORD', description, ...(optional ? { optional: true } : {}) });

const PHYSICAL: EnumValue = { keyword: 'GigabitEthernet', description: 'GigabitEthernet IEEE 802.3z' };

const TUNNEL: EnumValue = { keyword: 'Tunnel', description: 'Tunnel interface' };

const SHOW_FORMS: readonly EnumValue[] = [
  PHYSICAL,
  TUNNEL,
  { keyword: 'ip', description: 'Display interface IP addresses and status' },
];

const choice = (values: readonly (readonly [string, string])[]): ArgumentSpec => ({
  name: 'value', type: 'ENUM', description: 'Value', values: values.map(([keyword, description]) => ({ keyword, description })),
});

const SPEEDS = [['10', 'Force 10 Mbps operation'], ['100', 'Force 100 Mbps operation'], ['1000', 'Force 1000 Mbps operation'], ['auto', 'Enable AUTO speed configuration']] as const;
const DUPLEXES = [['auto', 'Enable AUTO duplex configuration'], ['full', 'Force full duplex operation'], ['half', 'Force half-duplex operation']] as const;

export function asaInterfaceFamily(host: () => AsaInterfaceHost): CommandSpec[] {
  const spec = (
    id: string, path: readonly CommandStep[], description: string, modes: readonly string[],
    run: (args: Args) => string, undo?: (args: Args) => string,
  ): CommandSpec => ({
    id, path, description, modes, minPrivilege: 15,
    run: (_session: unknown, args: Args) => run(args),
    ...(undo ? { undo: (_session: unknown, args: Args) => undo(args), undoOmitsArguments: true } : {}),
  } as unknown as CommandSpec);

  return [
    { ...spec('interface', ['interface', rest('interface', 'Interface identifier', [PHYSICAL, TUNNEL])], 'Select an interface to configure', ['config'],
      (args) => host().selectInterface(args.interface ?? ''), (args) => host().removeInterface(args.interface ?? '')), undoOmitsArguments: false } as CommandSpec,
    spec('nameif', ['nameif', word('name', 'Name of the interface')], 'Assign name to interface', INTERFACE_MODES,
      (args) => host().nameif(args.name), () => host().nameif(undefined)),
    spec('security-level', ['security-level', word('level', '<0-100>  Security level for the interface')], 'Specify the security level of this interface after this keyword',
      INTERFACE_MODES, (args) => host().securityLevel(args.level), () => host().securityLevel(undefined)),
    spec('ip-address', ['ip', 'address', rest('address', 'IP address and mask', [{ keyword: 'A.B.C.D', description: 'Firewall\'s network interface address' }])],
      'Configure ip addresses', INTERFACE_MODES, (args) => host().ipAddress(args.address), () => host().ipAddress(undefined)),
    spec('vlan', ['vlan', word('id', '<1-4094>  VLAN id')], 'Set the VLAN tag for this interface', ['config-subif'],
      (args) => host().vlan(args.id), () => host().vlan(undefined)),
    spec('interface-description', ['description', rest('text', 'Up to 200 characters describing this interface')], 'Interface specific description', INTERFACE_MODES,
      (args) => host().describe(args.text), () => host().describe(undefined)),
    spec('shutdown', ['shutdown'], 'Shutdown the selected interface', INTERFACE_MODES, () => host().shutdown(true), () => host().shutdown(false)),
    spec('speed', ['speed', choice(SPEEDS)], 'Configure speed operation', ['config-if'], (args) => host().speed(args.value), () => host().speed(undefined)),
    spec('duplex', ['duplex', choice(DUPLEXES)], 'Configure duplex operation', ['config-if'], (args) => host().duplex(args.value), () => host().duplex(undefined)),
    spec('management-only', ['management-only'], 'Dedicate an interface to management. Block thru traffic', INTERFACE_MODES,
      () => host().managementOnly(true), () => host().managementOnly(false)),
    spec('mtu', ['mtu', word('interface', 'Name of the interface'), word('bytes', '<64-9198>  MTU bytes', true)], 'Specify MTU(Maximum Transmission Unit) for an interface', ['config'],
      (args) => host().mtu(args.interface ?? '', args.bytes), (args) => host().mtu(args.interface ?? '', undefined)),
    spec('arp', ['arp', rest('entry', 'Interface name, address and MAC address')], 'Change or view ARP table', ['config'],
      (args) => host().staticArp(args.entry ?? '', true), (args) => host().staticArp(args.entry ?? '', false)),
    spec('show-interface', ['show', 'interface', rest('interface', 'Interface identifier or name', SHOW_FORMS, true)], 'Display the status and statistics of the interfaces', ASA_ENABLED_MODES,
      (args) => host().showInterface(args.interface)),
    spec('show-ip-address', ['show', 'ip', 'address', rest('interface', 'Interface identifier or name', [PHYSICAL, TUNNEL], true)], 'Display interface IP addresses', ASA_ENABLED_MODES,
      (args) => host().showIpAddress(args.interface)),
    spec('show-route', ['show', 'route', rest('filter', 'Interface name or address', [], true)], 'Display the routing table', ASA_ENABLED_MODES, (args) => host().showRoute(args.filter)),
    spec('show-arp', ['show', 'arp'], 'Display the ARP table', ASA_ENABLED_MODES, () => host().showArp()),
    spec('clear-arp', ['clear', 'arp'], 'Clear the ARP table', ASA_ENABLED_MODES, () => host().clearArp()),
    spec('clear-interface', ['clear', 'interface', rest('interface', 'Interface identifier or name', [PHYSICAL], true)], 'Clear interface statistics', ASA_ENABLED_MODES,
      (args) => host().clearInterface(args.interface)),
    spec('show-names', ['show', 'names'], 'Display the names associated with IP addresses', ASA_ENABLED_MODES, () => host().showNames()),
  ];
}
