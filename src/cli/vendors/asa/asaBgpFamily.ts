import type { AsaBgpSelection } from '../../../network/devices/firewall/vendors/asa/routing/AsaBgpState';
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
  bgpIpv6Family(present: boolean): string;
  bgpIpv6Network(prefix: string, routeMap: string | undefined, present: boolean): string;
  bgpIpv6Aggregate(args: AsaArgs, present: boolean): string;
  showBgpIpv6(prefix: string | undefined): string;
  showBgpIpv6Summary(): string;
  showBgpIpv6Neighbors(ip: string | undefined, routes: string | undefined): string;
  leaveAddressFamily(): string;
  bgpNeighbor(ip: string, remoteAs: number, present: boolean): string;
  bgpNeighborSetting(ip: string, setting: AsaBgpNeighborSetting, args: AsaArgs, present: boolean): string;
  bgpNetwork(network: string, mask: string | undefined, routeMap: string | undefined, present: boolean): string;
  bgpSelection(option: AsaBgpSelection, on: boolean): string;
  bgpLongestPath(count: number | undefined): string;
  bgpAggregate(args: AsaArgs, present: boolean): string;
  bgpDistributeList(filter: { readonly acl?: string; readonly prefixList?: string }, direction: 'in' | 'out', source: string | undefined, instance: string | undefined, present: boolean): string;
  bgpRedistribute(source: string, args: AsaArgs, present: boolean): string;
  bgpGracefulRestart(which: 'restartSec' | 'stalePathSec' | undefined, seconds: string | undefined, present: boolean): string;
  bgpDistance(args: AsaArgs | undefined): string;
  showBgp(destination?: string, mask?: string): string;
  showBgpNeighbors(ip: string | undefined, routes: string | undefined): string;
  showBgpSummary(): string;
  clearBgp(scope: string, how: string | undefined): string;
}

export type AsaBgpSwitch = 'logsNeighbors' | 'fastFallover' | 'originatesDefault' | 'redistributesInternal' | 'enforcesFirstAs';
export type AsaBgpNeighborSetting = 'activate' | 'description' | 'shutdown' | 'weight' | 'timers' | 'prefix-list' | 'route-map' | 'fall-over'
  | 'filter-list' | 'distribute-list' | 'password' | 'next-hop-self' | 'ebgp-multihop' | 'default-originate' | 'maximum-prefix' | 'send-community' | 'remove-private-as'
  | 'local-as' | 'advertise-map' | 'advertisement-interval' | 'disable-connected-check' | 'ttl-security' | 'connection-mode' | 'path-mtu-discovery' | 'version' | 'ha-mode';

const PROCESS = ['config-router-bgp'] as const;
const FAMILY = ['config-router-bgp-af'] as const;
const IPV6_FAMILY = ['config-router-bgp-af6'] as const;
const BOTH = [...PROCESS, ...FAMILY];
const AS_NUMBER_MAX = 4294967295;
const ASN = number('asn', 'Autonomous system number', [1, AS_NUMBER_MAX]);
const PEER = address('neighbor', 'Neighbor address');
const IPV6_PEER = word('neighbor', 'Neighbor IPv6 address');
const ROUTES_OF_NEIGHBOR = { ...choice([['advertised-routes', 'Display the routes advertised to a BGP neighbor'], ['policy', 'Display neighbor polices per address-family'],
  ['routes', 'Display routes learned from neighbor']], 'routes'), optional: true };
const TIMERS: readonly ArgumentSpec[] = [
  number('keepalive', 'Keepalive interval', [0, 65535]), number('holdtime', 'Holdtime', [0, 65535]), number('minimum', 'Minimum hold time from neighbor', [0, 65535], true),
];
const FILTER: readonly ArgumentSpec[] = [word('name', 'Name of the filter'), choice([['in', 'Apply to incoming updates'], ['out', 'Apply to outbound updates']], 'direction')];
const METRIC: readonly OptionSpec[] = [
  { keyword: 'metric', description: 'Metric for redistributed routes', argument: number('metric', 'Default metric', [0, AS_NUMBER_MAX]) },
  ROUTE_MAP,
];

const SELECTIONS: ReadonlyArray<readonly [words: readonly string[], option: AsaBgpSelection, help: string]> = [
  [['always-compare-med'], 'alwaysCompareMed', 'Allow comparing MED from different neighbors'],
  [['deterministic-med'], 'deterministicMed', 'Pick the best-MED path among paths advertised from the neighboring AS'],
  [['bestpath', 'compare-routerid'], 'comparesRouterId', 'Compare router-id for identical EBGP paths'],
  [['bestpath', 'med', 'missing-as-worst'], 'missingMedIsWorst', 'Treat missing MED as the least preferred one'],
];

const mapOption = (keyword: string, description: string): OptionSpec => ({ keyword, description, argument: word(keyword, 'Name of the route map') });
const AGGREGATE_OPTIONS: readonly OptionSpec[] = [
  { keyword: 'as-set', description: 'Generate AS set path information' }, { keyword: 'summary-only', description: 'Filter more specific routes from updates' },
  mapOption('suppress-map', 'Conditionally filter more specific routes from updates'), mapOption('advertise-map', 'Set condition to advertise attribute'),
  mapOption('attribute-map', 'Set attributes of aggregate'),
];

const DISTRIBUTED_SOURCES = [
  ['bgp', 'Border Gateway Protocol (BGP)'], ['connected', 'Connected'], ['eigrp', 'Enhanced Interior Gateway Routing Protocol (EIGRP)'],
  ['ospf', 'Open Shortest Path First (OSPF)'], ['rip', 'Routing Information Protocol (RIP)'], ['static', 'Static routes'],
] as const;

const CLEAR_WORDS = [
  { keyword: 'ipv4', description: 'Address family' }, { keyword: 'ipv6', description: 'Address family' },
  { keyword: 'in', description: 'Soft reconfig inbound update' }, { keyword: 'out', description: 'Soft reconfig outbound update' }, { keyword: 'soft', description: 'Soft reconfig inbound and outbound updates' },
];

export function asaBgpFamily(host: () => AsaBgpHost): CommandSpec[] {
  const spec = (modes: readonly string[]) => (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string, undo?: (args: AsaArgs) => string, options?: readonly OptionSpec[]) =>
    asaSpec(`bgp-${id}`, path, description, modes, run, undo, options);
  const process = spec(PROCESS);
  const family = spec(FAMILY);
  const toggle = (declare: typeof process, id: string, path: readonly CommandStep[], setting: AsaBgpSwitch, description: string) =>
    declare(id, path, description, () => host().bgpSwitch(setting, true), () => host().bgpSwitch(setting, false));
  const ipv6 = spec(IPV6_FAMILY);
  const settingOf = (declare: typeof family, peer: ArgumentSpec, prefix: string) => (setting: AsaBgpNeighborSetting, places: readonly CommandStep[], description: string, options?: readonly OptionSpec[], words: readonly string[] = [setting]) =>
    declare(`${prefix}neighbor-${setting}`, ['neighbor', peer, ...words, ...places], description,
      (args) => host().bgpNeighborSetting(args.neighbor!, setting, args, true), (args) => host().bgpNeighborSetting(args.neighbor ?? '', setting, args, false), options);
  const neighbor = settingOf(family, PEER, '');
  const shared = (declare: typeof family, peer: ArgumentSpec, prefix: string): CommandSpec[] => {
    const setting = settingOf(declare, peer, prefix);
    return [
      declare(`${prefix}neighbor`, ['neighbor', peer, 'remote-as', ASN], 'Specify a BGP neighbor',
        (args) => host().bgpNeighbor(args.neighbor!, Number(args.asn), true), (args) => host().bgpNeighbor(args.neighbor ?? '', Number(args.asn), false)),
      setting('activate', [], 'Enable the address family for this neighbor'),
      setting('description', [rest('text', 'Up to 80 characters describing this neighbor')], 'Neighbor specific description'),
      setting('shutdown', [], 'Administratively shut down this neighbor'),
      setting('weight', [number('weight', 'Default weight', [0, 65535])], 'Set default weight for routes from this neighbor'),
      setting('timers', TIMERS, 'BGP per neighbor timers'),
      setting('filter-list', FILTER, 'Establish BGP filters'),
      setting('password', [rest('text', 'The password')], 'Set a password'),
      setting('next-hop-self', [], 'Disable the next hop calculation for this neighbor'),
      setting('ebgp-multihop', [number('ttl', 'Maximum hop count', [1, 255], true)], 'Allow EBGP neighbors not on directly connected networks'),
      setting('send-community', [], 'Send Community attribute to this neighbor'),
      setting('remove-private-as', [], 'Remove private AS number from outbound updates', [
        { keyword: 'all', description: 'Remove all private AS numbers' }, { keyword: 'replace-as', description: 'Replace all private AS numbers with local AS' },
      ]),
      setting('maximum-prefix', [number('maximum', 'Maximum no. of prefix limit', [1, AS_NUMBER_MAX]), number('threshold', 'Threshold value (%) at which to generate a warning msg', [1, 100], true)],
        'Maximum number of prefixes accepted from this peer', [
          { keyword: 'restart', description: 'Restart bgp connection after limit is exceeded', argument: number('restart', 'Restart interval in minutes', [1, 65535]) },
          { keyword: 'warning-only', description: 'Only give warning message when limit is exceeded' },
        ]),
      setting('local-as', [number('local-as', 'Autonomous system number', [1, 65535])], 'Specify a local-as number', [
        { keyword: 'no-prepend', description: 'Do not prepend local-as to updates from ebgp peers' }, { keyword: 'replace-as', description: 'Replace real AS with local AS in the EBGP updates' },
        { keyword: 'dual-as', description: 'Accept either real AS or local AS from the ebgp peer' },
      ]),
      setting('advertise-map', [word('advertised', 'Name of the route map to advertise'), choice([['exist-map', 'Advertise when a prefix matches the map'], ['non-exist-map', 'Advertise when no prefix matches the map']], 'kind'), word('watched', 'Name of the route map to compare with the table')],
        'Specify route-map for conditional advertisement', [{ keyword: 'check-all-paths', description: 'Check all the paths of the table' }]),
      setting('advertisement-interval', [number('seconds', 'Time in seconds', [0, 600])], 'Minimum interval between sending BGP routing updates'),
      setting('disable-connected-check', [], 'One-hop away EBGP peer using loopback address'),
      setting('ttl-security', [number('hops', 'Maximum number of hops allowed', [1, 254])], 'BGP ttl security check', undefined, ['ttl-security', 'hops']),
      setting('connection-mode', [choice([['active', 'Actively establish the TCP session'], ['passive', 'Passively establish the TCP session']], 'mode')], 'Specify passive or active connection', undefined, ['transport', 'connection-mode']),
      setting('path-mtu-discovery', [], 'Enable transport path MTU discovery', [{ keyword: 'disable', description: 'Disable path MTU discovery' }], ['transport', 'path-mtu-discovery']),
      setting('version', [number('version', 'Neighbor BGP version', [4, 4])], 'Set the BGP version to match a neighbor'),
      setting('fall-over', [choice([['bfd', 'Use BFD to detect the failure']], 'bfd')], 'Session fall on peer route lost'),
      setting('prefix-list', FILTER, 'Filter updates to/from this neighbor'),
      setting('route-map', FILTER, 'Apply route map to neighbor'),
      setting('default-originate', [], 'Originate default route to this neighbor', [ROUTE_MAP]),
    ];
  };
  const redistributionOf = (declare: typeof family, prefix: string) => (source: string, path: readonly CommandStep[], description: string, options: readonly OptionSpec[] = METRIC) =>
    declare(`${prefix}redistribute-${source}`, ['redistribute', source, ...path], description,
      (args) => host().bgpRedistribute(source, args, true), (args) => host().bgpRedistribute(source, args, false), options);
  const redistribution = redistributionOf(family, '');
  const ipv6Redistribution = redistributionOf(ipv6, 'ipv6-');
  const distribution = (id: string, lead: readonly CommandStep[], filter: (args: AsaArgs) => { readonly acl?: string; readonly prefixList?: string }) => {
    const apply = (args: AsaArgs, present: boolean): string => host().bgpDistributeList(filter(args), args.direction as 'in' | 'out', args.source, args.instance, present);
    return { ...family(id, ['distribute-list', ...lead, choice([['in', 'Filter incoming routing updates'], ['out', 'Filter outgoing routing updates']], 'direction'),
      { ...choice(DISTRIBUTED_SOURCES, 'source'), optional: true }, number('instance', 'Process or autonomous system number', [1, AS_NUMBER_MAX], true)],
    'Filter networks in routing updates', (args) => apply(args, true), (args) => apply(args, false)), undoOmitsArguments: false } as CommandSpec;
  };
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
    settingOf(family, PEER, '')('ha-mode', [], 'Graceful-restart capability of the neighbor', [{ keyword: 'disable', description: 'Disable graceful-restart' }], ['ha-mode', 'graceful-restart']),
    process('graceful-restart', ['bgp', 'graceful-restart'], 'Graceful restart capability parameters', () => host().bgpGracefulRestart(undefined, undefined, true), () => host().bgpGracefulRestart(undefined, undefined, false)),
    ...([['restart-time', 'restartSec', 'Set the max time needed to restart and come back up'], ['stalepath-time', 'stalePathSec', 'Set the max time to hold onto restarting peer stale paths']] as const).map(([keyword, which, description]) =>
      process(`graceful-restart-${keyword}`, ['bgp', 'graceful-restart', keyword, number('seconds', 'Delay value (seconds)', [1, 3600])], description, ({ seconds }) => host().bgpGracefulRestart(which, seconds, true), () => host().bgpGracefulRestart(which, undefined, false))),
    neighbor('distribute-list', FILTER, 'Filter updates to/from this neighbor'),
    ...shared(family, PEER, ''),
    ...SELECTIONS.map(([words, option, help]) => process(words.join('-'), ['bgp', ...words], help, () => host().bgpSelection(option, true), () => host().bgpSelection(option, false))),
    toggle(process, 'enforce-first-as', ['bgp', 'enforce-first-as'], 'enforcesFirstAs', 'Enforce the first AS for EBGP routes(default)'),
    process('maxas-limit', ['bgp', 'maxas-limit', number('count', 'Number of ASes in the AS-PATH attribute', [1, 254])], 'Allow AS-PATH attribute from any neighbor imposing a limit on number of ASes',
      (args) => host().bgpLongestPath(Number(args.count)), () => host().bgpLongestPath(undefined)),
    family('aggregate-address', ['aggregate-address', address('network', 'Aggregate address'), mask('mask', 'Aggregate mask')], 'Configure BGP aggregate entries',
      (args) => host().bgpAggregate(args, true), (args) => host().bgpAggregate(args, false), AGGREGATE_OPTIONS),
    distribution('distribute-list', [word('acl', 'Access list name')], ({ acl }) => ({ acl })),
    distribution('distribute-list-prefix', ['prefix', word('list', 'Name of an IP prefix-list')], ({ list }) => ({ prefixList: list })),
    family('network', ['network', address('network', 'Network number')], 'Specify a network to announce via BGP',
      (args) => host().bgpNetwork(args.network!, args.mask, args['route-map'], true), (args) => host().bgpNetwork(args.network ?? '', args.mask, undefined, false),
      [{ keyword: 'mask', description: 'Network mask', argument: mask('mask', 'Network mask') }, ROUTE_MAP]),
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
    asaSpec('show-bgp-entry', ['show', 'bgp', address('destination', 'IP prefix or address'), mask('mask', 'Network mask', true)], 'BGP routing table entry', ASA_ENABLED_MODES,
      (args) => host().showBgp(args.destination, args.mask)),
    asaSpec('show-bgp-neighbors', ['show', 'bgp', 'neighbors'], 'Detailed information on TCP and BGP neighbor connections', ASA_ENABLED_MODES, () => host().showBgpNeighbors(undefined, undefined)),
    asaSpec('show-bgp-neighbor', ['show', 'bgp', 'neighbors', PEER, ROUTES_OF_NEIGHBOR], 'Information on one neighbor', ASA_ENABLED_MODES, (args) => host().showBgpNeighbors(args.neighbor, args.routes)),
    asaSpec('show-bgp-summary', ['show', 'bgp', 'summary'], 'Summary of BGP neighbor status', ASA_ENABLED_MODES, () => host().showBgpSummary()),
    process('address-family-ipv6', ['address-family', 'ipv6'], 'IPv6 address family', () => host().bgpIpv6Family(true), () => host().bgpIpv6Family(false),
      [{ keyword: 'unicast', description: 'Address family modifier' }]),
    ipv6('ipv6-exit-address-family', ['exit-address-family'], 'Exit from address family configuration mode', () => host().leaveAddressFamily()),
    ...shared(ipv6, IPV6_PEER, 'ipv6-'),
    ipv6('ipv6-network', ['network', word('prefix', 'IPv6 prefix and length')], 'Specify a network to announce via BGP', (args) => host().bgpIpv6Network(args.prefix!, args['route-map'], true),
      (args) => host().bgpIpv6Network(args.prefix ?? '', undefined, false), [ROUTE_MAP]),
    ipv6('ipv6-aggregate-address', ['aggregate-address', word('prefix', 'Aggregate prefix and length')], 'Configure BGP aggregate entries',
      (args) => host().bgpIpv6Aggregate(args, true), (args) => host().bgpIpv6Aggregate(args, false), AGGREGATE_OPTIONS),
    ...(['connected', 'static'] as const).map((source) => ipv6Redistribution(source, [], source === 'connected' ? 'Connected' : 'Static routes')),
    ipv6Redistribution('ospf', [number('source-pid', 'Process ID', [1, 65535])], 'Open Shortest Path First (OSPF)', [...OSPF_ROUTE_MATCH, ...METRIC]),
    asaSpec('show-bgp-ipv6', ['show', 'bgp', 'ipv6', 'unicast'], 'IPv6 BGP routing table', ASA_ENABLED_MODES, () => host().showBgpIpv6(undefined)),
    asaSpec('show-bgp-ipv6-entry', ['show', 'bgp', 'ipv6', 'unicast', word('prefix', 'IPv6 prefix and length')], 'IPv6 BGP routing table entry', ASA_ENABLED_MODES, (args) => host().showBgpIpv6(args.prefix)),
    asaSpec('show-bgp-ipv6-summary', ['show', 'bgp', 'ipv6', 'unicast', 'summary'], 'Summary of BGP neighbor status', ASA_ENABLED_MODES, () => host().showBgpIpv6Summary()),
    asaSpec('show-bgp-ipv6-neighbors', ['show', 'bgp', 'ipv6', 'unicast', 'neighbors', { ...IPV6_PEER, optional: true }, ROUTES_OF_NEIGHBOR], 'Detailed information on BGP neighbor connections', ASA_ENABLED_MODES,
      (args) => host().showBgpIpv6Neighbors(args.neighbor, args.routes)),
    asaSpec('clear-bgp', ['clear', 'bgp', word('scope', '*, external, an AS number or a neighbor address'), rest('how', 'ipv4 unicast or ipv6 unicast, then soft, in or out', CLEAR_WORDS, true)], 'Reset BGP connections', ASA_ENABLED_MODES,
      (args) => host().clearBgp(args.scope!, args.how)),
  ];
}
