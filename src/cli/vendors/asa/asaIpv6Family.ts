import type { CommandSpec, CommandStep } from '../../CommandTable';
import { asaSpec, number, rest } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export type AsaNdNumber = 'dad attempts' | 'ns-interval' | 'reachable-time' | 'ra-lifetime';

export interface AsaIpv6Host {
  enable(on: boolean): string;
  enableEverywhere(on: boolean): string;
  address(text: string | undefined, present: boolean): string;
  ndFlag(which: 'suppress-ra' | 'managed-config-flag' | 'other-config-flag', on: boolean): string;
  ndNumber(which: AsaNdNumber, value: string | undefined): string;
  raInterval(text: string | undefined): string;
  ndPrefix(text: string, present: boolean): string;
  route(text: string, present: boolean): string;
  neighbor(text: string, present: boolean): string;
  icmp(text: string, present: boolean): string;
  showInterfaces(text: string | undefined): string;
  showRoutes(text: string | undefined): string;
  showNeighbors(text: string | undefined): string;
  showTraffic(): string;
  clearTraffic(): string;
  clearNeighbors(): string;
  showIcmp(): string;
}

const ND_NUMBERS: ReadonlyArray<readonly [AsaNdNumber, string, readonly [number, number]]> = [
  ['dad attempts', 'Number of duplicate address detection attempts', [0, 600]],
  ['ns-interval', 'Interval between neighbor solicitations, in milliseconds', [1000, 3600000]],
  ['reachable-time', 'Reachable time, in milliseconds', [0, 3600000]],
  ['ra-lifetime', 'Router lifetime, in seconds', [0, 9000]],
];

const ND_FLAGS = [
  ['suppress-ra', 'Suppress the router advertisements'], ['managed-config-flag', 'Hosts should use DHCP for address configuration'], ['other-config-flag', 'Hosts should use DHCP for other configuration'],
] as const;

export function asaIpv6Family(host: () => AsaIpv6Host): CommandSpec[] {
  const kept = (id: string, path: readonly CommandStep[], description: string, modes: readonly string[], run: (text: string | undefined, present: boolean) => string): CommandSpec => ({
    ...asaSpec(id, path, description, modes, ({ text }) => run(text, true), ({ text }) => run(text, false)), undoOmitsArguments: false,
  }) as CommandSpec;
  const show = (id: string, what: string, description: string, run: (text: string | undefined) => string, place?: string): CommandSpec =>
    asaSpec(`show-ipv6-${id}`, ['show', 'ipv6', what, ...(place === undefined ? [] : [rest('text', place, [], true)])], description, ASA_ENABLED_MODES, ({ text }) => run(text));
  return [
    asaSpec('ipv6-enable', ['ipv6', 'enable'], 'Enable IPv6 on interface', INTERFACE_MODES, () => host().enable(true), () => host().enable(false)),
    asaSpec('ipv6-enable-transparent', ['ipv6', 'enable'], 'Enable IPv6 on the interfaces', ['config'], () => host().enableEverywhere(true), () => host().enableEverywhere(false)),
    kept('ipv6-address', ['ipv6', 'address', rest('text', 'Address and prefix length, then eui-64 or link-local', [], true)], 'Configure an IPv6 address on the interface', INTERFACE_MODES, (text, present) => host().address(text, present)),
    ...ND_FLAGS.map(([which, description]) => asaSpec(`ipv6-nd-${which}`, ['ipv6', 'nd', which], description, INTERFACE_MODES, () => host().ndFlag(which, true), () => host().ndFlag(which, false))),
    ...ND_NUMBERS.map(([which, description, range]) => asaSpec(`ipv6-nd-${which.replace(' ', '-')}`, ['ipv6', 'nd', ...which.split(' '), number('value', description, range)], description, INTERFACE_MODES,
      ({ value }) => host().ndNumber(which, value), () => host().ndNumber(which, undefined))),
    asaSpec('ipv6-nd-ra-interval', ['ipv6', 'nd', 'ra-interval', rest('text', 'Seconds, or msec and milliseconds')], 'Set the interval of the router advertisements', INTERFACE_MODES, ({ text }) => host().raInterval(text), () => host().raInterval(undefined)),
    kept('ipv6-nd-prefix', ['ipv6', 'nd', 'prefix', rest('text', 'Prefix, lifetimes and flags')], 'Configure an advertised prefix', INTERFACE_MODES, (text, present) => host().ndPrefix(text ?? '', present)),
    kept('ipv6-route', ['ipv6', 'route', rest('text', 'Interface, prefix, gateway and distance')], 'Configure a static IPv6 route', ['config'], (text, present) => host().route(text ?? '', present)),
    kept('ipv6-neighbor', ['ipv6', 'neighbor', rest('text', 'Address, interface and MAC address')], 'Configure a static neighbor', ['config'], (text, present) => host().neighbor(text ?? '', present)),
    kept('ipv6-icmp', ['ipv6', 'icmp', rest('text', 'permit or deny, source, type and interface')], 'Configure access rules for ICMPv6 traffic to the ASA', ['config'], (text, present) => host().icmp(text ?? '', present)),
    show('interface', 'interface', 'Display the IPv6 interfaces', (text) => host().showInterfaces(text), 'brief or an interface name'),
    show('route', 'route', 'Display the IPv6 routing table', (text) => host().showRoutes(text), 'connected, local, static or ospf'),
    show('neighbor', 'neighbor', 'Display the IPv6 neighbor cache', (text) => host().showNeighbors(text), 'Interface name or address'),
    show('traffic', 'traffic', 'Display the IPv6 traffic statistics', () => host().showTraffic()),
    show('icmp', 'icmp', 'Display the ICMPv6 rules', () => host().showIcmp()),
    asaSpec('clear-ipv6-neighbors', ['clear', 'ipv6', 'neighbors'], 'Clear the IPv6 neighbor cache', ASA_ENABLED_MODES, () => host().clearNeighbors()),
    asaSpec('clear-ipv6-traffic', ['clear', 'ipv6', 'traffic'], 'Clear the IPv6 traffic statistics', ASA_ENABLED_MODES, () => host().clearTraffic()),
  ];
}
