import type { AsaDhcp6Parameter } from '../../../network/devices/firewall/vendors/asa/dhcp/AsaDhcp6';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { asaSpec, rest, word, type AsaArgs } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export type AsaDhcp6Statistics = 'client' | 'client pd' | 'server';

export interface AsaDhcp6Host {
  delegation(text: string | undefined, present: boolean): string;
  serve(name: string, present: boolean): string;
  pool(name: string, present: boolean): string;
  parameter(which: AsaDhcp6Parameter, typed: string, present: boolean): string;
  imports(text: string | undefined, present: boolean): string;
  relay(text: string | undefined, present: boolean): string;
  showDevice(): string;
  showPools(name: string | undefined): string;
  showInterfaces(nameif: string | undefined, statistics: boolean): string;
  showStatistics(of: AsaDhcp6Statistics): string;
  clearStatistics(of: AsaDhcp6Statistics): string;
  clearInterfaceStatistics(nameif: string): string;
  showGeneralPrefixes(): string;
  showRelayBindings(): string;
  showRelayStatistics(): string;
  clearRelay(what: 'binding' | 'statistics', address: string | undefined): string;
}

const POOL_MODE = ['config-dhcpv6'] as const;

const PARAMETERS: ReadonlyArray<readonly [AsaDhcp6Parameter, string]> = [
  ['dns-server', 'DNS server provided to the clients'], ['domain-name', 'Domain name provided to the clients'], ['nis address', 'NIS server provided to the clients'],
  ['nis domain-name', 'NIS domain name provided to the clients'], ['nisp address', 'NIS+ server provided to the clients'], ['nisp domain-name', 'NIS+ domain name provided to the clients'],
  ['sip address', 'SIP server provided to the clients'], ['sip domain-name', 'SIP domain name provided to the clients'], ['sntp address', 'SNTP server provided to the clients'],
];

const STATISTICS: ReadonlyArray<readonly [AsaDhcp6Statistics, string]> = [
  ['client', 'DHCPv6 client statistics'], ['client pd', 'Prefix Delegation client statistics'], ['server', 'DHCPv6 server statistics'],
];

export function asaDhcp6Family(host: () => AsaDhcp6Host): CommandSpec[] {
  const kept = (id: string, path: readonly CommandStep[], description: string, modes: readonly string[], run: (args: AsaArgs, present: boolean) => string): CommandSpec => ({
    ...asaSpec(id, path, description, modes, (args) => run(args, true), (args) => run(args, false)), undoOmitsArguments: false,
  }) as CommandSpec;
  const view = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string): CommandSpec => asaSpec(id, path, description, ASA_ENABLED_MODES, run);
  const nameif = word('nameif', 'Name of the interface');
  return [
    kept('ipv6-dhcp-client-pd', ['ipv6', 'dhcp', 'client', 'pd', rest('text', 'Name of the delegated prefix', [{ keyword: 'hint', description: 'Prefix and length asked to the server' }])],
      'Enable the DHCPv6 Prefix Delegation client', INTERFACE_MODES, ({ text }, present) => host().delegation(text, present)),
    kept('ipv6-dhcp-server', ['ipv6', 'dhcp', 'server', word('pool', 'Name of the DHCPv6 pool')], 'Enable the DHCPv6 stateless server', INTERFACE_MODES, ({ pool }, present) => host().serve(pool!, present)),
    kept('ipv6-dhcp-pool', ['ipv6', 'dhcp', 'pool', word('pool', 'Name of the DHCPv6 pool')], 'Configure a DHCPv6 pool', ['config', ...POOL_MODE], ({ pool }, present) => host().pool(pool!, present)),
    ...PARAMETERS.map(([which, description]) => kept(`ipv6-dhcp-pool-${which.replace(' ', '-')}`, [...which.split(' '), word('value', which.endsWith('domain-name') ? 'Domain name' : 'IPv6 address')], description, POOL_MODE,
      ({ value }, present) => host().parameter(which, value!, present))),
    kept('ipv6-dhcp-pool-import', ['import', rest('text', 'Parameters received by the Prefix Delegation client', [
      ...PARAMETERS.slice(0, 2).map(([keyword, description]) => ({ keyword, description })),
      { keyword: 'nis', description: 'address or domain-name of the NIS service' }, { keyword: 'nisp', description: 'address or domain-name of the NIS+ service' },
      { keyword: 'sip', description: 'address or domain-name of the SIP service' }, { keyword: 'sntp', description: 'address of the SNTP server' },
    ])], 'Provide parameters obtained from the DHCPv6 server', POOL_MODE, ({ text }, present) => host().imports(text, present)),
    kept('ipv6-dhcprelay', ['ipv6', 'dhcprelay', rest('text', 'DHCPv6 relay setting', [
      { keyword: 'enable', description: 'Enable the DHCPv6 relay service on an interface' }, { keyword: 'server', description: 'Forward the client messages to this server' },
      { keyword: 'timeout', description: 'Time allowed for the responses of the server, in seconds' },
    ])], 'Configure the DHCPv6 relay agent', ['config'], ({ text }, present) => host().relay(text, present)),
    view('show-ipv6-dhcp', ['show', 'ipv6', 'dhcp'], 'Display the DHCPv6 unique identifier', () => host().showDevice()),
    view('show-ipv6-dhcp-pool', ['show', 'ipv6', 'dhcp', 'pool', word('pool', 'Name of the DHCPv6 pool', true)], 'Display the DHCPv6 pools', ({ pool }) => host().showPools(pool)),
    view('show-ipv6-dhcp-interface', ['show', 'ipv6', 'dhcp', 'interface', { ...nameif, optional: true }], 'Display the DHCPv6 interfaces', (args) => host().showInterfaces(args.nameif, false)),
    view('show-ipv6-dhcp-interface-statistics', ['show', 'ipv6', 'dhcp', 'interface', nameif, 'statistics'], 'Display the DHCPv6 messages of an interface', (args) => host().showInterfaces(args.nameif, true)),
    ...STATISTICS.flatMap(([of, description]) => [
      view(`show-ipv6-dhcp-${of.replace(' ', '-')}`, ['show', 'ipv6', 'dhcp', ...of.split(' '), 'statistics'], `Display the ${description}`, () => host().showStatistics(of)),
      view(`clear-ipv6-dhcp-${of.replace(' ', '-')}`, ['clear', 'ipv6', 'dhcp', ...of.split(' '), 'statistics'], `Clear the ${description}`, () => host().clearStatistics(of)),
    ]),
    view('clear-ipv6-dhcp-interface', ['clear', 'ipv6', 'dhcp', 'interface', nameif, 'statistics'], 'Clear the DHCPv6 statistics of an interface', (args) => host().clearInterfaceStatistics(args.nameif!)),
    view('show-ipv6-general-prefix', ['show', 'ipv6', 'general-prefix'], 'Display the delegated prefixes', () => host().showGeneralPrefixes()),
    view('show-ipv6-dhcprelay-binding', ['show', 'ipv6', 'dhcprelay', 'binding'], 'Display the DHCPv6 relay bindings', () => host().showRelayBindings()),
    view('show-ipv6-dhcprelay-statistics', ['show', 'ipv6', 'dhcprelay', 'statistics'], 'Display the DHCPv6 relay statistics', () => host().showRelayStatistics()),
    view('clear-ipv6-dhcprelay-binding', ['clear', 'ipv6', 'dhcprelay', 'binding', word('address', 'Address of the client', true)], 'Clear the DHCPv6 relay bindings', ({ address }) => host().clearRelay('binding', address)),
    view('clear-ipv6-dhcprelay-statistics', ['clear', 'ipv6', 'dhcprelay', 'statistics'], 'Clear the DHCPv6 relay statistics', () => host().clearRelay('statistics', undefined)),
  ];
}
