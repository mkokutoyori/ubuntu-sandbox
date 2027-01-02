import type { CommandSpec, CommandStep } from '../../CommandTable';
import type { AsaOspfTuning } from '../../../network/devices/firewall/vendors/asa/routing/AsaOspfState';
import type { OptionSpec } from '../../OptionBag';
import { ROUTE_MAP, address, asaSpec, choice, mask, number, rest, word, type AsaArgs } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaOspfHost {
  routerOspf(pid: number, present: boolean): string;
  ospfNetwork(network: string, mask: string, area: string, present: boolean): string;
  ospfRouterId(id: string | undefined): string;
  ospfPassive(nameif: string, passive: boolean): string;
  ospfDefaultInformation(args: AsaArgs, present: boolean): string;
  ospfRedistribute(source: string, args: AsaArgs, present: boolean): string;
  ospfAreaAuthentication(area: string, digest: boolean, present: boolean): string;
  readonly areas: AsaOspfAreaHost;
  ospfNeighbor(address: string | undefined, nameif: string | undefined, present: boolean): string;
  ospfSummaryAddress(args: AsaArgs, present: boolean): string;
  ospfAreaDefaultCost(area: string, cost: number | undefined): string;
  ospfDistance(args: AsaArgs, present: boolean): string;
  ospfThrottle(what: 'lsa' | 'spf', typed: readonly [number, number, number] | undefined): string;
  ospfLsaGroup(seconds: number | undefined): string;
  ospfTimers(delaySec: number | undefined, holdSec: number | undefined): string;
  ospfLogging(kind: 'changes' | 'detail' | null): string;
  ospfInterfaceNumber(setting: AsaOspfNumber, value: number | undefined): string;
  ospfFastHello(multiplier: number): string;
  ospfInterfaceTuning(setting: AsaOspfTuning, on: boolean): string;
  ospfAuthenticationKeyChain(name: string): string;
  ospfInterfaceAuthentication(kind: string | undefined, present: boolean): string;
  ospfAuthenticationKey(words: string | undefined): string;
  ospfDigestKey(id: number, words: string | undefined): string;
  showOspf(pid: number | undefined): string;
  showOspfNeighbors(pid: number | undefined, filter: string | undefined): string;
  showOspfInterfaces(pid: number | undefined, filter: string | undefined): string;
  showOspfDatabase(pid: number | undefined, area: string | undefined, section: string | undefined, words: string | undefined): string;
  showOspfBorderRouters(): string;
  clearOspf(pid: number | undefined): string;
  clearOspfCounters(pid: number | undefined): string;
  showOspfVirtualLinks(): string;
  showOspfSummaryAddresses(pid: number | undefined): string;
  showOspfTraffic(pid: number | undefined): string;
  showOspfRequestList(neighbor: string, nameif: string): string;
  showOspfRetransmissionList(neighbor: string, nameif: string): string;
}

export interface AsaOspfAreaHost {
  stub(area: string | undefined, noSummary: boolean, present: boolean): string;
  nssa(area: string | undefined, args: AsaArgs, present: boolean): string;
  range(area: string | undefined, network: string | undefined, mask: string | undefined, hidden: boolean, present: boolean): string;
  filterList(area: string | undefined, list: string | undefined, direction: string | undefined, present: boolean): string;
  virtualLink(area: string | undefined, peer: string | undefined, options: string | undefined, present: boolean): string;
}

export type AsaOspfNumber = 'cost' | 'priority' | 'helloSec' | 'deadSec' | 'retransmitSec' | 'transmitDelaySec';

const MODE = ['config-router-ospf'] as const;
const PID = number('pid', 'Process ID', [1, 65535]);
const AREA = word('area', 'OSPF area ID as a decimal value or in IP address format');

const numeric = (text: string | undefined): number | undefined => (text === undefined ? undefined : Number(text));

const METRIC: OptionSpec = { keyword: 'metric', description: 'OSPF default metric', argument: number('metric', 'OSPF default metric', [0, 16777214]) };
const METRIC_TYPE: OptionSpec = {
  keyword: 'metric-type', description: 'OSPF metric type for default routes',
  argument: choice([['1', 'Set OSPF External Type 1 metrics'], ['2', 'Set OSPF External Type 2 metrics']], 'metric-type'),
};
const TAG: OptionSpec = { keyword: 'tag', description: 'Set tag for routes redistributed into OSPF', argument: number('tag', '32-bit tag value', [0, 4294967295]) };
const SUBNETS: OptionSpec = { keyword: 'subnets', description: 'Consider subnets for redistribution into OSPF' };
const REDISTRIBUTION = [METRIC, METRIC_TYPE, TAG, SUBNETS, ROUTE_MAP];

const externalKind = (keyword: string, argument: string): OptionSpec => ({
  keyword, description: 'Redistribute routes of this external type',
  argument: { ...choice([['1', 'External type 1 routes'], ['2', 'External type 2 routes']], argument), optional: true },
});

export const OSPF_ROUTE_MATCH: readonly OptionSpec[] = [
  { keyword: 'match', description: 'Redistribution of OSPF routes' },
  { keyword: 'internal', description: 'Redistribute OSPF internal routes' },
  externalKind('external', 'external-type'), externalKind('external', 'other-external-type'),
  externalKind('nssa-external', 'nssa-external-type'), externalKind('nssa-external', 'other-nssa-external-type'),
];

const DISTANCES: readonly OptionSpec[] = [
  { keyword: 'intra-area', description: 'Intra-area routes', argument: number('intra-area', 'Distance for intra-area routes', [1, 254]) },
  { keyword: 'inter-area', description: 'Inter-area routes', argument: number('inter-area', 'Distance for inter-area routes', [1, 254]) },
  { keyword: 'external', description: 'External type 5 and type 7 routes', argument: number('external', 'Distance for external routes', [1, 254]) },
];

const INTERFACE_NUMBERS: ReadonlyArray<readonly [keyword: string, setting: AsaOspfNumber, help: string, range: readonly [number, number]]> = [
  ['cost', 'cost', 'Interface cost', [0, 65535]],
  ['priority', 'priority', 'Router priority', [0, 255]],
  ['hello-interval', 'helloSec', 'Time between HELLO packets', [1, 65535]],
  ['dead-interval', 'deadSec', 'Interval after which a neighbor is declared dead', [1, 65535]],
  ['retransmit-interval', 'retransmitSec', 'Time between retransmitting lost link state advertisements', [1, 65535]],
  ['transmit-delay', 'transmitDelaySec', 'Link state transmit delay', [1, 65535]],
];

const DATABASE_SECTIONS: ReadonlyArray<readonly [string, string]> = [
  ['router', 'Router link states'], ['network', 'Network link states'], ['summary', 'Network summary link states'],
  ['asbr-summary', 'ASBR summary link states'], ['external', 'External link states'], ['nssa-external', 'NSSA External link states'],
];

const TUNINGS: ReadonlyArray<readonly [words: readonly string[], setting: AsaOspfTuning, help: string]> = [
  [['mtu-ignore'], 'mtuIgnore', 'Ignores the MTU in DBD packets'],
  [['database-filter', 'all', 'out'], 'withholdsLsas', 'Filter OSPF LSA during synchronization and flooding'],
  [['network', 'point-to-point', 'non-broadcast'], 'pointToPointNonBroadcast', 'Specify OSPF point-to-point non-broadcast network'],
];

const VIRTUAL_LINK_OPTIONS = [
  { keyword: 'authentication', description: 'Enable authentication' }, { keyword: 'authentication-key', description: 'Authentication password (key)' },
  { keyword: 'dead-interval', description: 'Dead router detection time' }, { keyword: 'hello-interval', description: 'Hello packet interval' },
  { keyword: 'message-digest-key', description: 'Message digest authentication key' }, { keyword: 'retransmit-interval', description: 'LSA retransmit interval' },
  { keyword: 'transmit-delay', description: 'LSA transmission delay' },
];

export const OSPF_THROTTLED = [['lsa', 'LSA throttle timers'], ['spf', 'SPF throttle timers']] as const;
export const THROTTLE_PLACES = [
  number('initial', 'Delay of the first occurrence, in milliseconds', [0, 600000]), number('hold', 'Minimum delay between two occurrences, in milliseconds', [1, 600000]), number('max', 'Maximum delay, in milliseconds', [1, 600000]),
];

export function asaOspfFamily(host: () => AsaOspfHost): CommandSpec[] {
  const router = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string, undo?: (args: AsaArgs) => string, options?: readonly OptionSpec[]) =>
    asaSpec(`ospf-${id}`, path, description, MODE, run, undo, options);
  const redistribution = (source: string, path: readonly CommandStep[], description: string, options: readonly OptionSpec[]) =>
    router(`redistribute-${source}`, ['redistribute', source, ...path], description,
      (args) => host().ospfRedistribute(source, args, true), (args) => host().ospfRedistribute(source, args, false), options);
  const views = (prefix: 'any' | 'process', lead: readonly CommandStep[]): CommandSpec[] => {
    const show = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string) =>
      asaSpec(`show-ospf-${prefix}-${id}`, ['show', 'ospf', ...lead, ...path], description, ASA_ENABLED_MODES, run);
    const database = (id: string, area: readonly CommandStep[]) => [
      show(`${id}`, [...area, 'database', rest('selection', 'Link state ID, self-originate or adv-router', [], true)], 'Database summary',
        (args) => host().showOspfDatabase(numeric(args.pid), args.area, undefined, args.selection)),
      ...DATABASE_SECTIONS.map(([section, help]) => show(`${id}-${section}`, [...area, 'database', section, rest('selection', 'Link state ID, self-originate or adv-router', [], true)], help,
        (args) => host().showOspfDatabase(numeric(args.pid), args.area, section, args.selection))),
    ];
    return [
      show('process', [], 'OSPF information', (args) => host().showOspf(numeric(args.pid))),
      show('neighbor', ['neighbor', rest('filter', 'Interface name, neighbor ID or detail', [{ keyword: 'detail', description: 'Detail of all neighbors' }], true)], 'Neighbor list',
        (args) => host().showOspfNeighbors(numeric(args.pid), args.filter)),
      show('interface', ['interface', rest('filter', 'Interface name or brief', [{ keyword: 'brief', description: 'Summary of the interfaces' }], true)], 'Interface information',
        (args) => host().showOspfInterfaces(numeric(args.pid), args.filter)),
      show('summary-address', ['summary-address'], 'Summary-address redistribution information', (args) => host().showOspfSummaryAddresses(numeric(args.pid))),
      show('traffic', ['traffic'], 'Traffic related statistics', (args) => host().showOspfTraffic(numeric(args.pid))),
      ...database('database', []),
      ...(prefix === 'process' ? database('area-database', [AREA]) : []),
    ];
  };
  return [
    asaSpec('router-ospf', ['router', 'ospf', PID], 'Open Shortest Path First (OSPF)', ['config'],
      (args) => host().routerOspf(Number(args.pid), true), (args) => (args.pid === undefined ? host().routerOspf(NaN, false) : host().routerOspf(Number(args.pid), false))),
    router('network', ['network', address('network', 'Network number'), mask('mask', 'Network mask'), 'area', AREA], 'Add/remove interfaces to/from OSPF routing process',
      (args) => host().ospfNetwork(args.network!, args.mask!, args.area!, true), (args) => host().ospfNetwork(args.network ?? '', args.mask ?? '', args.area ?? '', false)),
    router('router-id', ['router-id', address('id', 'OSPF router-id in IP address format')], 'router-id for this OSPF process',
      (args) => host().ospfRouterId(args.id), () => host().ospfRouterId(undefined)),
    router('passive-interface', ['passive-interface', word('interface', 'Name of interface, or default')], 'Suppress routing updates on an interface',
      (args) => host().ospfPassive(args.interface!, true), (args) => host().ospfPassive(args.interface ?? '', false)),
    router('default-information', ['default-information', 'originate'], 'Distribution of default information',
      (args) => host().ospfDefaultInformation(args, true), (args) => host().ospfDefaultInformation(args, false),
      [{ keyword: 'always', description: 'Always advertise default route' }, METRIC, METRIC_TYPE, ROUTE_MAP]),
    redistribution('connected', [], 'Connected', REDISTRIBUTION),
    redistribution('static', [], 'Static routes', REDISTRIBUTION),
    redistribution('rip', [], 'Routing Information Protocol (RIP)', REDISTRIBUTION),
    redistribution('eigrp', [number('source-pid', 'Autonomous system number', [1, 65535])], 'Enhanced Interior Gateway Routing Protocol (EIGRP)', REDISTRIBUTION),
    redistribution('bgp', [number('source-pid', 'Autonomous system number', [1, 4294967295])], 'Border Gateway Protocol (BGP)', REDISTRIBUTION),
    redistribution('ospf', [number('source-pid', 'Process ID', [1, 65535])], 'Open Shortest Path First (OSPF)', [...OSPF_ROUTE_MATCH, ...REDISTRIBUTION]),
    router('area-authentication', ['area', AREA, 'authentication'], 'Enable authentication',
      (args) => host().ospfAreaAuthentication(args.area!, args['message-digest'] !== undefined, true),
      (args) => host().ospfAreaAuthentication(args.area!, false, false), [{ keyword: 'message-digest', description: 'Use message-digest authentication' }]),
    router('area-stub', ['area', AREA, 'stub'], 'Specify a stub area',
      (args) => host().areas.stub(args.area, args['no-summary'] !== undefined, true),
      (args) => host().areas.stub(args.area, args['no-summary'] !== undefined, false), [{ keyword: 'no-summary', description: 'Do not send summary LSA into stub area' }]),
    router('area-default-cost', ['area', AREA, 'default-cost', number('cost', 'Stub\'s advertised external route metric', [0, 65535])], 'Set the summary default-cost of a stub area',
      (args) => host().ospfAreaDefaultCost(args.area!, Number(args.cost)), (args) => host().ospfAreaDefaultCost(args.area!, undefined)),
    router('area-nssa', ['area', AREA, 'nssa'], 'Specify a NSSA area', (args) => host().areas.nssa(args.area, args, true), (args) => host().areas.nssa(args.area, args, false), [
      { keyword: 'no-redistribution', description: 'No redistribution into this NSSA area' },
      { keyword: 'default-information-originate', description: 'Originate Type 7 default into NSSA area' }, METRIC_TYPE, METRIC,
      { keyword: 'no-summary', description: 'Do not send summary LSA into NSSA' },
    ]),
    router('area-range', ['area', AREA, 'range', address('network', 'IP address to match'), mask('mask', 'IP mask for address'), { ...choice([
      ['advertise', 'Advertise this range (default)'], ['not-advertise', 'DoNotAdvertise this range']], 'status'), optional: true }], 'Summarize routes matching address/mask (border routers only)',
      (args) => host().areas.range(args.area, args.network, args.mask, args.status === 'not-advertise', true),
      (args) => host().areas.range(args.area, args.network, args.mask, args.status === 'not-advertise', false)),
    router('area-filter-list', ['area', AREA, 'filter-list', 'prefix', word('list', 'Name of an IP prefix-list'), choice([
      ['in', 'Filter networks sent to this area'], ['out', 'Filter networks sent from this area']], 'direction')], 'Filter networks between OSPF areas',
      (args) => host().areas.filterList(args.area, args.list, args.direction, true), (args) => host().areas.filterList(args.area, args.list, args.direction, false)),
    router('area-virtual-link', ['area', AREA, 'virtual-link', address('peer', 'ID (IP addr) associated with virtual link neighbor'), rest('options', 'Options', VIRTUAL_LINK_OPTIONS, true)],
      'Define a virtual link and its parameters',
      (args) => host().areas.virtualLink(args.area, args.peer, args.options, true), (args) => host().areas.virtualLink(args.area, args.peer, args.options, false)),
    router('neighbor', ['neighbor', address('address', 'Neighbor address')], 'Specify a neighbor router',
      (args) => host().ospfNeighbor(args.address, args.interface, true), (args) => host().ospfNeighbor(args.address, args.interface, false),
      [{ keyword: 'interface', description: 'Interface through which the neighbor is reached', argument: word('interface', 'Name of the interface') }]),
    router('summary-address', ['summary-address', address('network', 'IP summary address'), mask('mask', 'Summary mask')], 'Configure IP address summaries',
      (args) => host().ospfSummaryAddress(args, true), (args) => host().ospfSummaryAddress(args, false),
      [{ keyword: 'not-advertise', description: 'Do not advertise when translating OSPF type-7 LSA' }, { ...TAG, description: 'Set tag' }]),
    { ...router('distance', ['distance', 'ospf'], 'OSPF distance', (args) => host().ospfDistance(args, true), (args) => host().ospfDistance(args, false), DISTANCES), requiresOneOption: true } as CommandSpec,
    router('timers-spf', ['timers', 'spf', number('delay', 'Delay between receiving a change to SPF calculation', [1, 65535]), number('hold', 'Hold time between consecutive SPF calculations', [1, 65535])],
      'OSPF SPF timers', (args) => host().ospfTimers(Number(args.delay), Number(args.hold)), () => host().ospfTimers(undefined, undefined)),
    router('timers-lsa-group-pacing', ['timers', 'lsa-group-pacing', number('seconds', 'Interval between group of LSA being refreshed or maxaged', [10, 1800])],
      'OSPF LSA group pacing timer', (args) => host().ospfLsaGroup(Number(args.seconds)), () => host().ospfLsaGroup(undefined)),
    ...OSPF_THROTTLED.map(([what, description]) => router(`timers-throttle-${what}`, ['timers', 'throttle', what, ...THROTTLE_PLACES], description,
      ({ initial, hold, max }) => host().ospfThrottle(what, [Number(initial), Number(hold), Number(max)]), () => host().ospfThrottle(what, undefined))),
    router('log-adj-changes', ['log-adj-changes'], 'Log changes in adjacency state',
      (args) => host().ospfLogging(args.detail === undefined ? 'changes' : 'detail'), (args) => host().ospfLogging(args.detail === undefined ? null : 'changes'),
      [{ keyword: 'detail', description: 'Log all state changes' }]),
    ...INTERFACE_NUMBERS.map(([keyword, setting, help, range]) => asaSpec(`ospf-if-${keyword}`, ['ospf', keyword, number('value', help, range)], help, INTERFACE_MODES,
      (args) => host().ospfInterfaceNumber(setting, Number(args.value)), () => host().ospfInterfaceNumber(setting, undefined))),
    asaSpec('ospf-if-authentication', ['ospf', 'authentication', { ...choice([['message-digest', 'Use message-digest authentication'], ['null', 'Use no authentication']], 'kind'), optional: true }],
      'Enable authentication', INTERFACE_MODES, (args) => host().ospfInterfaceAuthentication(args.kind, true), () => host().ospfInterfaceAuthentication(undefined, false)),
    asaSpec('ospf-if-fast-hello', ['ospf', 'dead-interval', 'minimal', 'hello-multiplier', number('multiplier', 'Number of Hellos sent within 1 second', [3, 20])], 'Set to 1 second',
      INTERFACE_MODES, (args) => host().ospfFastHello(Number(args.multiplier)), () => host().ospfInterfaceNumber('deadSec', undefined)),
    ...TUNINGS.map(([words, setting, help]) => asaSpec(`ospf-if-${words[0]}`, ['ospf', ...words], help, INTERFACE_MODES,
      () => host().ospfInterfaceTuning(setting, true), () => host().ospfInterfaceTuning(setting, false))),
    asaSpec('ospf-if-authentication-key-chain', ['ospf', 'authentication', 'key-chain', word('name', 'Name of the key chain')], 'Use a key-chain for authentication', INTERFACE_MODES,
      (args) => host().ospfAuthenticationKeyChain(args.name!), () => host().ospfInterfaceAuthentication(undefined, false)),
    asaSpec('ospf-if-authentication-key', ['ospf', 'authentication-key', rest('key', 'The OSPF password (key)', [{ keyword: '0', description: 'Specifies an UNENCRYPTED password will follow' }])],
      'Authentication password (key)', INTERFACE_MODES, (args) => host().ospfAuthenticationKey(args.key), () => host().ospfAuthenticationKey(undefined)),
    asaSpec('ospf-if-message-digest-key', ['ospf', 'message-digest-key', number('id', 'Key ID', [1, 255]), 'md5', rest('key', 'The OSPF password (key)', [{ keyword: '0', description: 'Specifies an UNENCRYPTED password will follow' }])],
      'Message digest authentication password (key)', INTERFACE_MODES, (args) => host().ospfDigestKey(Number(args.id), args.key), (args) => host().ospfDigestKey(Number(args.id), undefined)),
    { ...asaSpec('no-ospf-if-message-digest-key', ['ospf', 'message-digest-key', number('id', 'Key ID', [1, 255])],
      'Message digest authentication password (key)', INTERFACE_MODES, () => '', (args) => host().ospfDigestKey(Number(args.id), undefined)), existsOnlyNegated: true } as CommandSpec,
    ...views('any', []),
    ...views('process', [PID]),
    asaSpec('show-ospf-border-routers', ['show', 'ospf', 'border-routers'], 'Border and Boundary Router Information', ASA_ENABLED_MODES, () => host().showOspfBorderRouters()),
    asaSpec('show-ospf-virtual-links', ['show', 'ospf', 'virtual-links'], 'Virtual link information', ASA_ENABLED_MODES, () => host().showOspfVirtualLinks()),
    asaSpec('show-ospf-request-list', ['show', 'ospf', 'request-list', address('neighbor', 'Neighbor router ID'), word('interface', 'Name of the interface')], 'Link state request list', ASA_ENABLED_MODES,
      (args) => host().showOspfRequestList(args.neighbor!, args.interface!)),
    asaSpec('show-ospf-retransmission-list', ['show', 'ospf', 'retransmission-list', address('neighbor', 'Neighbor router ID'), word('interface', 'Name of the interface')], 'Link state retransmission list',
      ASA_ENABLED_MODES, (args) => host().showOspfRetransmissionList(args.neighbor!, args.interface!)),
    asaSpec('clear-ospf-counters', ['clear', 'ospf', 'counters'], 'OSPF counters', ASA_ENABLED_MODES, () => host().clearOspfCounters(undefined)),
    asaSpec('clear-ospf-pid-counters', ['clear', 'ospf', PID, 'counters'], 'OSPF counters', ASA_ENABLED_MODES, (args) => host().clearOspfCounters(Number(args.pid))),
    asaSpec('clear-ospf', ['clear', 'ospf', 'process'], 'Reset OSPF process', ASA_ENABLED_MODES, () => host().clearOspf(undefined)),
    asaSpec('clear-ospf-pid', ['clear', 'ospf', PID, 'process'], 'Reset OSPF process', ASA_ENABLED_MODES, (args) => host().clearOspf(Number(args.pid))),
  ];
}
