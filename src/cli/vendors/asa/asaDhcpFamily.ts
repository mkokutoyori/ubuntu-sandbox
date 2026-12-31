import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaDhcpHost {
  dhcpd(text: string | undefined, present: boolean): string;
  dhcprelay(text: string | undefined, present: boolean): string;
  interfaceRelay(text: string | undefined, present: boolean): string;
  showDhcpd(text: string | undefined): string;
  clearDhcpd(text: string | undefined): string;
  showDhcprelay(text: string | undefined): string;
  clearDhcprelay(): string;
}

type Args = Readonly<Record<string, string | undefined>>;

const forms = (alternatives: readonly EnumValue[]): ArgumentSpec => (
  { name: 'text', type: 'REST', description: 'DHCP setting', alternatives, leadingOnly: true, formsAreExhaustive: true });

const DHCPD: readonly EnumValue[] = [
  { keyword: 'address', description: 'Configure the IP address pool range' },
  { keyword: 'auto_config', description: 'Pass the DNS, WINS and domain values of a DHCP client interface to the clients' },
  { keyword: 'dns', description: 'Configure the DNS servers for DHCP clients' },
  { keyword: 'domain', description: 'Configure the DNS domain name for DHCP clients' },
  { keyword: 'enable', description: 'Enable the DHCP server on an interface' },
  { keyword: 'lease', description: 'Configure the DHCP lease length in seconds' },
  { keyword: 'option', description: 'Configure a DHCP option' },
  { keyword: 'ping_timeout', description: 'Configure the DHCP ping timeout in milliseconds' },
  { keyword: 'reserve-address', description: 'Reserve an address of the pool for a MAC address' },
  { keyword: 'update', description: 'Update the DNS records of the DHCP clients' },
  { keyword: 'wins', description: 'Configure the WINS servers for DHCP clients' },
];

const DHCPRELAY: readonly EnumValue[] = [
  { keyword: 'enable', description: 'Accept DHCP requests on this interface' },
  { keyword: 'information', description: 'Trust the relay agent information of every interface' },
  { keyword: 'server', description: 'Forward DHCP requests to this server' },
  { keyword: 'setroute', description: 'Set the default route in the DHCP reply' },
  { keyword: 'timeout', description: 'Set the DHCP relay timeout in seconds' },
];

const SHOW_DHCPD: readonly EnumValue[] = [
  { keyword: 'binding', description: 'Show dhcpd binding' },
  { keyword: 'state', description: 'Show dhcpd state' },
  { keyword: 'statistics', description: 'Show dhcpd statistics' },
];

export function asaDhcpFamily(host: () => AsaDhcpHost): CommandSpec[] {
  const spec = (
    id: string, path: readonly CommandStep[], description: string, modes: readonly string[], run: (args: Args) => string, undo?: (args: Args) => string,
  ): CommandSpec => ({
    id, path, description, modes, minPrivilege: 15, run: (_session: unknown, args: Args) => run(args),
    ...(undo === undefined ? {} : { undo: (_session: unknown, args: Args) => undo(args) }),
  } as unknown as CommandSpec);
  return [
    spec('dhcpd', ['dhcpd', forms(DHCPD)], 'Configure DHCP Server', ['config'], ({ text }) => host().dhcpd(text, true), ({ text }) => host().dhcpd(text, false)),
    spec('dhcprelay', ['dhcprelay', forms(DHCPRELAY)], 'Configure DHCP Relay Agent', ['config'], ({ text }) => host().dhcprelay(text, true), ({ text }) => host().dhcprelay(text, false)),
    spec('interface-dhcprelay', ['dhcprelay', forms([
      { keyword: 'information', description: 'Trust the relay agent information received on this interface' },
      { keyword: 'server', description: 'Forward the DHCP requests received on this interface to this server' },
    ])], 'Configure DHCP Relay Agent', INTERFACE_MODES, ({ text }) => host().interfaceRelay(text, true), ({ text }) => host().interfaceRelay(text, false)),
    spec('show-dhcpd', ['show', 'dhcpd', forms(SHOW_DHCPD)], 'Display DHCP server information', ASA_ENABLED_MODES, ({ text }) => host().showDhcpd(text)),
    spec('clear-dhcpd', ['clear', 'dhcpd', forms(SHOW_DHCPD.filter(({ keyword }) => keyword !== 'state'))], 'Clear DHCP server bindings or statistics', ASA_ENABLED_MODES, ({ text }) => host().clearDhcpd(text)),
    spec('show-dhcprelay', ['show', 'dhcprelay', forms([
      { keyword: 'state', description: 'Show dhcprelay state' }, { keyword: 'statistics', description: 'Show dhcprelay statistics' },
    ])], 'Display DHCP relay agent information', ASA_ENABLED_MODES, ({ text }) => host().showDhcprelay(text)),
    spec('clear-dhcprelay-statistics', ['clear', 'dhcprelay', 'statistics'], 'Clear the DHCP relay statistics', ASA_ENABLED_MODES, () => host().clearDhcprelay()),
  ];
}
