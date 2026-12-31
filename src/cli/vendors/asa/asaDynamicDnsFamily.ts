import type { ArgumentSpec } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import type { AsaServerUpdates, AsaUpdateInterval } from '@/network/devices/firewall/vendors/asa/ddns/AsaDynamicDns';
import { asaSpec, number, rest, word, type AsaArgs } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaDynamicDnsHost {
  method(name: string, present: boolean): string;
  standard(both: boolean, present: boolean): string;
  interval(typed: AsaUpdateInterval | undefined): string;
  webUrl(url: string | undefined, present: boolean): string;
  webType(text: string | undefined, present: boolean): string;
  association(text: string | undefined, present: boolean): string;
  clientUpdates(server: AsaServerUpdates | undefined): string;
  interfaceClientUpdates(server: AsaServerUpdates | undefined): string;
  showInterfaces(nameif: string | undefined): string;
  showMethods(name: string | undefined): string;
}

const METHOD_MODE = ['config-ddns-method'] as const;

const INTERVAL: readonly ArgumentSpec[] = [
  number('days', 'Days between two update attempts', [0, 364]), number('hours', 'Hours between two update attempts', [0, 23]),
  number('minutes', 'Minutes between two update attempts', [0, 59]), number('seconds', 'Seconds between two update attempts', [0, 59]),
];

const SERVER_UPDATES: ReadonlyArray<readonly [AsaServerUpdates, readonly CommandStep[], string]> = [
  ['unspecified', [], 'Ask the DHCP server to update the PTR record only'],
  ['both', ['server', 'both'], 'Ask the DHCP server to update the A and PTR records'],
  ['none', ['server', 'none'], 'Ask the DHCP server to update no DNS record'],
];

export function asaDynamicDnsFamily(host: () => AsaDynamicDnsHost): CommandSpec[] {
  const kept = (id: string, path: readonly CommandStep[], description: string, modes: readonly string[], run: (args: AsaArgs, present: boolean) => string): CommandSpec => (
    asaSpec(id, path, description, modes, (args) => run(args, true), (args) => run(args, false)));
  const interval = ({ days, hours, minutes, seconds }: AsaArgs): AsaUpdateInterval => ({ days: Number(days), hours: Number(hours), minutes: Number(minutes), seconds: Number(seconds) });
  return [
    { ...kept('ddns-update-method', ['ddns', 'update', 'method', word('name', 'Name of the DDNS update method')], 'Create a method that updates the DNS records', ['config', ...METHOD_MODE],
      ({ name }, present) => host().method(name!, present)), undoOmitsArguments: false } as CommandSpec,
    kept('ddns-method-standard', ['ddns'], 'Update the DNS A record with the IETF method', METHOD_MODE, (_args, present) => host().standard(false, present)),
    kept('ddns-method-standard-both', ['ddns', 'both'], 'Update the DNS A and PTR records with the IETF method', METHOD_MODE, (_args, present) => host().standard(true, present)),
    kept('ddns-method-interval', ['interval', 'maximum', ...INTERVAL], 'Maximum interval between two update attempts', METHOD_MODE, (args, present) => host().interval(present ? interval(args) : undefined)),
    kept('ddns-method-web-url', ['web', 'update-url', word('url', 'https://username:password@provider-domain/path?hostname=<h>&myip=<a>')], 'Configure Update URL for DDNS update', METHOD_MODE,
      ({ url }, present) => host().webUrl(url, present)),
    kept('ddns-method-web-type', ['web', 'update-type', rest('type', 'Addresses to update', [
      { keyword: 'both', description: 'Update the IPv4 address and the latest IPv6 address' }, { keyword: 'ipv4', description: 'Update the IPv4 address' }, { keyword: 'ipv6', description: 'Update the latest IPv6 address' },
    ])], 'Configure the type of update to be sent', METHOD_MODE, ({ type }, present) => host().webType(type, present)),
    kept('interface-ddns-update', ['ddns', 'update', rest('text', 'Name of a DDNS update method', [{ keyword: 'hostname', description: 'Host name used for the updates' }])],
      'Associate a DDNS update method or a host name with the interface', INTERFACE_MODES, ({ text }, present) => host().association(text, present)),
    ...SERVER_UPDATES.flatMap(([server, words, description]) => [
      kept(`dhcp-client-update-dns-${server}`, ['dhcp-client', 'update', 'dns', ...words], description, ['config'], (_args, present) => host().clientUpdates(present ? server : undefined)),
      kept(`interface-dhcp-client-update-dns-${server}`, ['dhcp', 'client', 'update', 'dns', ...words], description, INTERFACE_MODES, (_args, present) => host().interfaceClientUpdates(present ? server : undefined)),
    ]),
    asaSpec('show-ddns-update-interface', ['show', 'ddns', 'update', 'interface', word('nameif', 'Name of the interface', true)], 'Display the DDNS methods assigned to the interfaces', ASA_ENABLED_MODES, ({ nameif }) => host().showInterfaces(nameif)),
    asaSpec('show-ddns-update-method', ['show', 'ddns', 'update', 'method', word('name', 'Name of a DDNS update method', true)], 'Display the DDNS update methods', ASA_ENABLED_MODES, ({ name }) => host().showMethods(name)),
  ];
}
