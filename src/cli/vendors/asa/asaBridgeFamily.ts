import type { CommandSpec } from '../../CommandTable';
import { asaSpec, choice, number, word } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaBridgeHost {
  firewallMode(transparent: boolean): string;
  showFirewall(): string;
  bridgeGroup(group: string | undefined): string;
  showBridgeGroup(group: string): string;
  agingTime(minutes: string | undefined): string;
  staticMac(nameif: string, mac: string, present: boolean): string;
  learning(nameif: string, on: boolean): string;
  flooding(on: boolean): string;
  arpInspection(nameif: string, unknown: string | undefined, present: boolean): string;
  showArpInspection(): string;
  showLearning(): string;
  showMacTable(nameif: string | undefined): string;
  showStaticMacs(): string;
  showMacCount(): string;
  clearMacTable(nameif: string | undefined): string;
}

const GROUP = number('group', 'Bridge group number', [1, 250]);
const NAMEIF = word('nameif', 'Name of the interface');
const ANY_NAMEIF = word('nameif', 'Name of the interface', true);
const MAC = word('mac', 'MAC address, H.H.H');
const UNKNOWN_ARP = { ...choice([['flood', 'Flood non-matching ARP packets out all interfaces'], ['no-flood', 'Drop non-matching packets']], 'unknown'), optional: true };

const keepingArguments = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false });

export function asaBridgeFamily(host: () => AsaBridgeHost): CommandSpec[] {
  return [
    asaSpec('firewall-transparent', ['firewall', 'transparent'], 'Set the firewall mode to transparent', ['config'], () => host().firewallMode(true), () => host().firewallMode(false)),
    asaSpec('show-firewall', ['show', 'firewall'], 'Display the firewall mode', ASA_ENABLED_MODES, () => host().showFirewall()),
    asaSpec('bridge-group', ['bridge-group', GROUP], 'Assign the interface to a bridge group', INTERFACE_MODES, ({ group }) => host().bridgeGroup(group), () => host().bridgeGroup(undefined)),
    asaSpec('show-bridge-group', ['show', 'bridge-group', GROUP], 'Display the bridge group information', ASA_ENABLED_MODES, ({ group }) => host().showBridgeGroup(group ?? '')),
    asaSpec('mac-address-table-aging', ['mac-address-table', 'aging-time', number('minutes', 'Time a MAC address stays in the table, in minutes', [5, 720])], 'Set the MAC address table timeout',
      ['config'], ({ minutes }) => host().agingTime(minutes), () => host().agingTime(undefined)),
    keepingArguments(asaSpec('mac-address-table-static', ['mac-address-table', 'static', NAMEIF, MAC], 'Add a static entry to the MAC address table', ['config'],
      ({ nameif, mac }) => host().staticMac(nameif ?? '', mac ?? '', true), ({ nameif, mac }) => host().staticMac(nameif ?? '', mac ?? '', false))),
    keepingArguments(asaSpec('mac-learn-disable', ['mac-learn', NAMEIF, 'disable'], 'Disable MAC address learning for an interface', ['config'],
      ({ nameif }) => host().learning(nameif ?? '', false), ({ nameif }) => host().learning(nameif ?? '', true))),
    asaSpec('mac-learn-flood', ['mac-learn', 'flood'], 'Flood the non-IP packets to unknown MAC addresses', ['config'], () => host().flooding(true), () => host().flooding(false)),
    keepingArguments(asaSpec('arp-inspection', ['arp-inspection', NAMEIF, 'enable', UNKNOWN_ARP], 'Enable ARP inspection', ['config'],
      ({ nameif, unknown }) => host().arpInspection(nameif ?? '', unknown, true), ({ nameif, unknown }) => host().arpInspection(nameif ?? '', unknown, false))),
    asaSpec('show-arp-inspection', ['show', 'arp-inspection'], 'Display the ARP inspection setting of each interface', ASA_ENABLED_MODES, () => host().showArpInspection()),
    asaSpec('show-mac-learn', ['show', 'mac-learn'], 'Display the MAC learning setting of each interface', ASA_ENABLED_MODES, () => host().showLearning()),
    asaSpec('show-mac-address-table', ['show', 'mac-address-table', ANY_NAMEIF], 'Display the MAC address table', ASA_ENABLED_MODES, ({ nameif }) => host().showMacTable(nameif)),
    asaSpec('show-mac-address-table-count', ['show', 'mac-address-table', 'count'], 'Display the number of dynamic and static entries', ASA_ENABLED_MODES, () => host().showMacCount()),
    asaSpec('show-mac-address-table-static', ['show', 'mac-address-table', 'static'], 'Display the static entries', ASA_ENABLED_MODES, () => host().showStaticMacs()),
    asaSpec('clear-mac-address-table', ['clear', 'mac-address-table', ANY_NAMEIF], 'Clear the dynamic MAC address table entries', ASA_ENABLED_MODES, ({ nameif }) => host().clearMacTable(nameif)),
  ];
}
