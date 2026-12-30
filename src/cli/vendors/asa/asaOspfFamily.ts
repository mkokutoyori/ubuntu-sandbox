import type { CommandSpec, CommandStep } from '../../CommandTable';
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
  ospfAreaStub(area: string, noSummary: boolean, present: boolean): string;
  ospfAreaDefaultCost(area: string, cost: number | undefined): string;
  ospfDistance(args: AsaArgs, present: boolean): string;
  ospfTimers(delaySec: number | undefined, holdSec: number | undefined): string;
  ospfLogging(kind: 'changes' | 'detail' | null): string;
  ospfInterfaceNumber(setting: AsaOspfNumber, value: number | undefined): string;
  ospfInterfaceAuthentication(kind: string | undefined, present: boolean): string;
  ospfAuthenticationKey(words: string | undefined): string;
  ospfDigestKey(id: number, words: string | undefined): string;
  showOspf(pid: number | undefined): string;
  showOspfNeighbors(pid: number | undefined, filter: string | undefined): string;
  showOspfInterfaces(pid: number | undefined, filter: string | undefined): string;
  showOspfDatabase(pid: number | undefined, area: string | undefined, section: string | undefined, words: string | undefined): string;
  showOspfBorderRouters(): string;
  clearOspf(pid: number | undefined): string;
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
      [{ keyword: 'always', description: 'Always advertise default route' }, METRIC, METRIC_TYPE]),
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
      (args) => host().ospfAreaStub(args.area!, args['no-summary'] !== undefined, true),
      (args) => host().ospfAreaStub(args.area!, args['no-summary'] !== undefined, false), [{ keyword: 'no-summary', description: 'Do not send summary LSA into stub area' }]),
    router('area-default-cost', ['area', AREA, 'default-cost', number('cost', 'Stub\'s advertised external route metric', [0, 65535])], 'Set the summary default-cost of a stub area',
      (args) => host().ospfAreaDefaultCost(args.area!, Number(args.cost)), (args) => host().ospfAreaDefaultCost(args.area!, undefined)),
    { ...router('distance', ['distance', 'ospf'], 'OSPF distance', (args) => host().ospfDistance(args, true), (args) => host().ospfDistance(args, false), DISTANCES), requiresOneOption: true } as CommandSpec,
    router('timers-spf', ['timers', 'spf', number('delay', 'Delay between receiving a change to SPF calculation', [1, 65535]), number('hold', 'Hold time between consecutive SPF calculations', [1, 65535])],
      'OSPF SPF timers', (args) => host().ospfTimers(Number(args.delay), Number(args.hold)), () => host().ospfTimers(undefined, undefined)),
    router('log-adj-changes', ['log-adj-changes'], 'Log changes in adjacency state',
      (args) => host().ospfLogging(args.detail === undefined ? 'changes' : 'detail'), (args) => host().ospfLogging(args.detail === undefined ? null : 'changes'),
      [{ keyword: 'detail', description: 'Log all state changes' }]),
    ...INTERFACE_NUMBERS.map(([keyword, setting, help, range]) => asaSpec(`ospf-if-${keyword}`, ['ospf', keyword, number('value', help, range)], help, INTERFACE_MODES,
      (args) => host().ospfInterfaceNumber(setting, Number(args.value)), () => host().ospfInterfaceNumber(setting, undefined))),
    asaSpec('ospf-if-authentication', ['ospf', 'authentication', { ...choice([['message-digest', 'Use message-digest authentication'], ['null', 'Use no authentication']], 'kind'), optional: true }],
      'Enable authentication', INTERFACE_MODES, (args) => host().ospfInterfaceAuthentication(args.kind, true), () => host().ospfInterfaceAuthentication(undefined, false)),
    asaSpec('ospf-if-authentication-key', ['ospf', 'authentication-key', rest('key', 'The OSPF password (key)', [{ keyword: '0', description: 'Specifies an UNENCRYPTED password will follow' }])],
      'Authentication password (key)', INTERFACE_MODES, (args) => host().ospfAuthenticationKey(args.key), () => host().ospfAuthenticationKey(undefined)),
    asaSpec('ospf-if-message-digest-key', ['ospf', 'message-digest-key', number('id', 'Key ID', [1, 255]), 'md5', rest('key', 'The OSPF password (key)', [{ keyword: '0', description: 'Specifies an UNENCRYPTED password will follow' }])],
      'Message digest authentication password (key)', INTERFACE_MODES, (args) => host().ospfDigestKey(Number(args.id), args.key), (args) => host().ospfDigestKey(Number(args.id), undefined)),
    { ...asaSpec('no-ospf-if-message-digest-key', ['ospf', 'message-digest-key', number('id', 'Key ID', [1, 255])],
      'Message digest authentication password (key)', INTERFACE_MODES, () => '', (args) => host().ospfDigestKey(Number(args.id), undefined)), existsOnlyNegated: true } as CommandSpec,
    ...views('any', []),
    ...views('process', [PID]),
    asaSpec('show-ospf-border-routers', ['show', 'ospf', 'border-routers'], 'Border and Boundary Router Information', ASA_ENABLED_MODES, () => host().showOspfBorderRouters()),
    asaSpec('clear-ospf', ['clear', 'ospf', 'process'], 'Reset OSPF process', ASA_ENABLED_MODES, () => host().clearOspf(undefined)),
    asaSpec('clear-ospf-pid', ['clear', 'ospf', PID, 'process'], 'Reset OSPF process', ASA_ENABLED_MODES, (args) => host().clearOspf(Number(args.pid))),
  ];
}
