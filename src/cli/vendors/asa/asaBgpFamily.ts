import type { ArgumentSpec } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import type { OptionSpec } from '../../OptionBag';
import { ROUTE_MAP, address, asaSpec, choice, mask, number, rest, word, type AsaArgs } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';
import { OSPF_ROUTE_MATCH } from './asaOspfFamily';

export interface AsaBgpHost {
  routerBgp(asn: number, present: boolean): string;
  bgpRouterId(id: string | undefined): string;
  bgpSwitch(setting: AsaBgpSwitch, on: boolean): string;
  bgpLocalPreference(preference: number | undefined): string;
  bgpTimers(args: AsaArgs | undefined): string;
  bgpAddressFamily(present: boolean): string;
  leaveAddressFamily(): string;
  bgpNeighbor(ip: string, remoteAs: number, present: boolean): string;
  bgpNeighborSetting(ip: string, setting: AsaBgpNeighborSetting, args: AsaArgs, present: boolean): string;
  bgpNetwork(network: string, mask: string | undefined, present: boolean): string;
  bgpRedistribute(source: string, args: AsaArgs, present: boolean): string;
  bgpDistance(args: AsaArgs | undefined): string;
  showBgp(): string;
  showBgpSummary(): string;
  clearBgp(scope: string): string;
}

export type AsaBgpSwitch = 'logsNeighbors' | 'fastFallover' | 'originatesDefault' | 'redistributesInternal';
export type AsaBgpNeighborSetting = 'activate' | 'description' | 'shutdown' | 'weight' | 'timers' | 'prefix-list' | 'route-map' | 'fall-over';

const PROCESS = ['config-router-bgp'] as const;
const FAMILY = ['config-router-bgp-af'] as const;
const BOTH = [...PROCESS, ...FAMILY];
const AS_NUMBER_MAX = 4294967295;
const ASN = number('asn', 'Autonomous system number', [1, AS_NUMBER_MAX]);
const PEER = address('neighbor', 'Neighbor address');
const TIMERS: readonly ArgumentSpec[] = [
  number('keepalive', 'Keepalive interval', [0, 65535]), number('holdtime', 'Holdtime', [0, 65535]), number('minimum', 'Minimum hold time from neighbor', [0, 65535], true),
];
const FILTER: readonly ArgumentSpec[] = [word('name', 'Name of the filter'), choice([['in', 'Apply to incoming updates'], ['out', 'Apply to outbound updates']], 'direction')];
const METRIC: readonly OptionSpec[] = [
  { keyword: 'metric', description: 'Metric for redistributed routes', argument: number('metric', 'Default metric', [0, AS_NUMBER_MAX]) },
  ROUTE_MAP,
];

export function asaBgpFamily(host: () => AsaBgpHost): CommandSpec[] {
  const spec = (modes: readonly string[]) => (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string, undo?: (args: AsaArgs) => string, options?: readonly OptionSpec[]) =>
    asaSpec(`bgp-${id}`, path, description, modes, run, undo, options);
  const process = spec(PROCESS);
  const family = spec(FAMILY);
  const toggle = (declare: typeof process, id: string, path: readonly CommandStep[], setting: AsaBgpSwitch, description: string) =>
    declare(id, path, description, () => host().bgpSwitch(setting, true), () => host().bgpSwitch(setting, false));
  const neighbor = (setting: AsaBgpNeighborSetting, places: readonly ArgumentSpec[], description: string) =>
    family(`neighbor-${setting}`, ['neighbor', PEER, setting, ...places], description,
      (args) => host().bgpNeighborSetting(args.neighbor!, setting, args, true), (args) => host().bgpNeighborSetting(args.neighbor ?? '', setting, args, false));
  const redistribution = (source: string, path: readonly CommandStep[], description: string, options: readonly OptionSpec[] = METRIC) =>
    family(`redistribute-${source}`, ['redistribute', source, ...path], description,
      (args) => host().bgpRedistribute(source, args, true), (args) => host().bgpRedistribute(source, args, false), options);
  return [
    asaSpec('router-bgp', ['router', 'bgp', ASN], 'Border Gateway Protocol (BGP)', ['config'],
      (args) => host().routerBgp(Number(args.asn), true), (args) => host().routerBgp(Number(args.asn), false)),
    spec(BOTH)('router-id', ['bgp', 'router-id', address('id', 'Manually configured router identifier')], 'Override configured router identifier',
      (args) => host().bgpRouterId(args.id), () => host().bgpRouterId(undefined)),
    toggle(process, 'log-neighbor-changes', ['bgp', 'log-neighbor-changes'], 'logsNeighbors', 'Log neighbor up/down and reset reason'),
    toggle(process, 'fast-external-fallover', ['bgp', 'fast-external-fallover'], 'fastFallover', 'Immediately reset session if a link to a directly connected external peer goes down'),
    process('local-preference', ['bgp', 'default', 'local-preference', number('preference', 'Default local preference', [0, AS_NUMBER_MAX])], 'Local preference (higher=more preferred)',
      (args) => host().bgpLocalPreference(Number(args.preference)), () => host().bgpLocalPreference(undefined)),
    process('timers', ['timers', 'bgp', ...TIMERS], 'Adjust routing timers', (args) => host().bgpTimers(args), () => host().bgpTimers(undefined)),
    process('address-family', ['address-family', 'ipv4'], 'Address family', () => host().bgpAddressFamily(true), () => host().bgpAddressFamily(false),
      [{ keyword: 'unicast', description: 'Address family modifier' }]),
    family('exit-address-family', ['exit-address-family'], 'Exit from address family configuration mode', () => host().leaveAddressFamily()),
    family('neighbor', ['neighbor', PEER, 'remote-as', ASN], 'Specify a BGP neighbor',
      (args) => host().bgpNeighbor(args.neighbor!, Number(args.asn), true), (args) => host().bgpNeighbor(args.neighbor ?? '', Number(args.asn), false)),
    neighbor('activate', [], 'Enable the address family for this neighbor'),
    neighbor('description', [rest('text', 'Up to 80 characters describing this neighbor')], 'Neighbor specific description'),
    neighbor('shutdown', [], 'Administratively shut down this neighbor'),
    neighbor('weight', [number('weight', 'Default weight', [0, 65535])], 'Set default weight for routes from this neighbor'),
    neighbor('timers', TIMERS, 'BGP per neighbor timers'),
    neighbor('fall-over', [choice([['bfd', 'Use BFD to detect the failure']], 'bfd')], 'Session fall on peer route lost'),
    neighbor('prefix-list', FILTER, 'Filter updates to/from this neighbor'),
    neighbor('route-map', FILTER, 'Apply route map to neighbor'),
    family('network', ['network', address('network', 'Network number')], 'Specify a network to announce via BGP',
      (args) => host().bgpNetwork(args.network!, args.mask, true), (args) => host().bgpNetwork(args.network ?? '', args.mask, false),
      [{ keyword: 'mask', description: 'Network mask', argument: mask('mask', 'Network mask') }]),
    redistribution('connected', [], 'Connected'),
    redistribution('static', [], 'Static routes'),
    redistribution('rip', [], 'Routing Information Protocol (RIP)'),
    redistribution('eigrp', [number('source-pid', 'Autonomous system number', [1, 65535])], 'Enhanced Interior Gateway Routing Protocol (EIGRP)'),
    redistribution('ospf', [number('source-pid', 'Process ID', [1, 65535])], 'Open Shortest Path First (OSPF)', [...OSPF_ROUTE_MATCH, ...METRIC]),
    toggle(family, 'default-information', ['default-information', 'originate'], 'originatesDefault', 'Distribute a default route'),
    toggle(family, 'redistribute-internal', ['bgp', 'redistribute-internal'], 'redistributesInternal', 'Allow redistribution of iBGP into IGPs (dangerous)'),
    family('distance', ['distance', 'bgp', number('external', 'Distance for routes external to the AS', [1, 255]), number('internal', 'Distance for routes internal to the AS', [1, 255]), number('local', 'Distance for local routes', [1, 255])],
      'BGP distance', (args) => host().bgpDistance(args), () => host().bgpDistance(undefined)),
    ...(['auto-summary', 'synchronization'] as const).map((keyword) => ({
      ...family(keyword, [keyword], keyword === 'auto-summary' ? 'Enable automatic network number summarization' : 'Perform IGP synchronization', () => '', () => ''), existsOnlyNegated: true,
    })),
    asaSpec('show-bgp', ['show', 'bgp'], 'BGP information', ASA_ENABLED_MODES, () => host().showBgp()),
    asaSpec('show-bgp-summary', ['show', 'bgp', 'summary'], 'Summary of BGP neighbor status', ASA_ENABLED_MODES, () => host().showBgpSummary()),
    asaSpec('clear-bgp', ['clear', 'bgp', word('scope', '*, external, an AS number or a neighbor address')], 'Reset BGP connections', ASA_ENABLED_MODES, (args) => host().clearBgp(args.scope!)),
  ];
}
