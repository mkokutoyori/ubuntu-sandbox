import type { CommandSpec } from '../../CommandTable';

export const ROUTED_MODE_COMMANDS: readonly string[] = Object.freeze([
  'as-path access-list', 'authentication key eigrp', 'authentication mode eigrp', 'bfd echo', 'bfd interval', 'bfd map', 'bfd slow-timers', 'bfd template', 'bfd-template',
  'community-list', 'crypto ca trustpool import', 'crypto ca trustpool remove', 'crypto ikev1 enable', 'crypto ikev1 policy', 'crypto ikev2 enable', 'crypto ikev2 policy', 'crypto isakmp identity',
  'ddns', 'delay', 'dhcp-client update dns', 'dhcp client update dns', 'dhcprelay', 'group-policy', 'hello-interval eigrp', 'hold-time eigrp', 'igmp', 'ip verify reverse-path',
  'ipv6 dhcp', 'ipv6 dhcprelay', 'ipv6 local pool', 'ipv6 nd prefix', 'ipv6 nd ra-interval', 'ipv6 nd ra-lifetime', 'ipv6 nd suppress-ra', 'ipv6 ospf', 'ipv6 router ospf',
  'management-access', 'match as-path', 'match community', 'match interface', 'match ip address', 'match ip next-hop', 'match ipv6 address', 'match metric', 'match route-type',
  'mroute', 'multicast boundary', 'multicast-routing', 'ospf', 'password-policy', 'pim', 'police', 'policy-route', 'prefix-list', 'rip', 'router',
  'set adaptive-interface cost', 'set as-path', 'set community', 'set default interface', 'set interface', 'set ip default next-hop', 'set ip df', 'set ip next-hop', 'set local-preference',
  'set metric', 'set metric-type', 'set origin', 'set weight', 'sla monitor', 'split-horizon', 'summary-address', 'track rtr', 'tunnel-group-map', 'vpn-addr-assign', 'vpn-sessiondb',
  'export webvpn', 'import webvpn', 'revert webvpn', 'mac-learn flood',
  'clear bfd', 'clear bgp', 'clear crypto ikev1', 'clear crypto ikev2', 'clear crypto ipsec sa', 'clear crypto isakmp', 'clear dhcprelay', 'clear eigrp', 'clear igmp', 'clear ip verify statistics',
  'clear ipv6 dhcp', 'clear ipv6 dhcprelay', 'clear ipv6 neighbors', 'clear ipv6 ospf', 'clear ipv6 prefix-list', 'clear ipv6 traffic', 'clear mfib', 'clear ospf', 'clear pim',
  'show bfd', 'show bgp', 'show crypto ikev1 sa', 'show crypto ikev2 sa', 'show crypto isakmp sa', 'show ddns update', 'show dhcprelay', 'show eigrp', 'show igmp', 'show import webvpn',
  'show ip local pool', 'show ip verify statistics', 'show ipv6 dhcp', 'show ipv6 dhcprelay', 'show ipv6 general-prefix', 'show ipv6 interface', 'show ipv6 local pool', 'show ipv6 neighbor',
  'show ipv6 ospf', 'show ipv6 prefix-list', 'show ipv6 traffic', 'show mfib', 'show mroute', 'show ospf', 'show pim', 'show policy-route', 'show prefix-list', 'show rip', 'show track',
  'show vpn-sessiondb', 'show webvpn',
]);

export const UNBRIDGED_COMMANDS: readonly string[] = Object.freeze([
  'authentication key eigrp', 'authentication mode eigrp', 'bfd', 'ddns', 'dhcp client update dns', 'dhcprelay', 'hello-interval eigrp', 'hold-time eigrp', 'igmp',
  'ipv6 dhcp', 'ipv6 dhcprelay', 'ipv6 ospf', 'multicast boundary', 'ospf', 'pim', 'rip', 'split-horizon', 'summary-address',
]);

const startsWithOne = (commands: readonly string[], { path }: CommandSpec): boolean => {
  const words = path.filter((step): step is string => typeof step === 'string').join(' ');
  return commands.some((command) => words === command || words.startsWith(`${command} `));
};

export const needsItsOwnNetwork = (spec: CommandSpec): boolean => spec.modes.some((mode) => mode === 'config-if') && startsWithOne(UNBRIDGED_COMMANDS, spec);

export const needsTransparentMode = (spec: CommandSpec): boolean => spec.id === 'ipv6-enable-transparent';

export const needsRoutedMode = (spec: CommandSpec): boolean => ['webvpn', 'ipv6-enable'].includes(spec.id) || startsWithOne(ROUTED_MODE_COMMANDS, spec);
