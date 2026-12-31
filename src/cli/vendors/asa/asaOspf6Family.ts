import type { CommandSpec, CommandStep } from '../../CommandTable';
import type { OptionSpec } from '../../OptionBag';
import { ROUTE_MAP, address, asaSpec, choice, number, rest, word, type AsaArgs } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';
import { OSPF_ROUTE_MATCH } from './asaOspfFamily';

type Ospf6Number = 'cost' | 'priority' | 'helloSec' | 'deadSec' | 'retransmitSec' | 'transmitDelaySec';

type Ospf6Distance = 'any' | 'intra-area' | 'inter-area' | 'external';
type Ospf6Interval = 'arrivalMs' | 'floodMs' | 'lsaGroupSec' | 'retransmissionMs';

export interface AsaOspf6Host {
  router(pid: string, present: boolean): string;
  routerId(id: string | undefined): string;
  logging(on: boolean): string;
  passive(nameif: string | undefined, on: boolean): string;
  area(id: string, text: string, present: boolean): string;
  summary(text: string, present: boolean): string;
  redistribute(source: string, args: AsaArgs, present: boolean): string;
  defaultInformation(args: AsaArgs, present: boolean): string;
  interfaceArea(pid: string, id: string, present: boolean): string;
  interfaceNumber(which: Ospf6Number, value: string | undefined): string;
  mtuIgnore(on: boolean): string;
  pointToPoint(on: boolean): string;
  distance(kind: Ospf6Distance, distance: string | undefined): string;
  forgetDistances(): string;
  interval(which: Ospf6Interval, value: string | undefined): string;
  throttle(what: 'lsa' | 'spf', typed: readonly [number, number, number] | undefined): string;
  encryption(spi: string | undefined, text: string | undefined, present: boolean): string;
  databaseFilter(on: boolean): string;
  neighbor(address: string, text: string | undefined, present: boolean): string;
  showProcess(process: string | undefined): string;
  showNeighbors(process: string | undefined, text: string | undefined): string;
  showInterfaces(process: string | undefined, nameif: string | undefined): string;
  showDatabase(process: string | undefined): string;
  clearProcess(process: string | undefined): string;
}

const MODE = ['config-router-ospf6'] as const;
const PID = number('pid', 'Process ID', [1, 65535]);
const AREA = word('area', 'OSPF area ID as a decimal value or in IP address format');
const METRICS: readonly OptionSpec[] = [
  { keyword: 'metric', description: 'OSPFv3 metric', argument: number('metric', 'OSPFv3 metric', [0, 16777214]) },
  { keyword: 'metric-type', description: 'OSPFv3 external type', argument: choice([['1', 'External type 1'], ['2', 'External type 2']], 'metric-type') },
  ROUTE_MAP,
];
const TAG: OptionSpec = { keyword: 'tag', description: 'Tag of the routes', argument: number('tag', '32-bit tag value', [0, 4294967295]) };
const NUMBERS: ReadonlyArray<readonly [string, Ospf6Number, string, readonly [number, number]]> = [
  ['cost', 'cost', 'Interface cost', [1, 65535]], ['priority', 'priority', 'Router priority', [0, 255]], ['hello-interval', 'helloSec', 'Time between HELLO packets', [1, 65535]],
  ['dead-interval', 'deadSec', 'Interval after which a neighbor is declared dead', [1, 65535]], ['retransmit-interval', 'retransmitSec', 'Time between retransmissions', [1, 65535]], ['transmit-delay', 'transmitDelaySec', 'Link state transmit delay', [1, 65535]],
];

const INTERVALS: ReadonlyArray<readonly [path: readonly string[], which: Ospf6Interval, description: string, range: readonly [number, number]]> = [
  [['lsa', 'arrival'], 'arrivalMs', 'Minimum interval in accepting the same LSA, in milliseconds', [0, 600000]],
  [['pacing', 'flood'], 'floodMs', 'OSPFv3 flood pacing timer, in milliseconds', [5, 100]],
  [['pacing', 'lsa-group'], 'lsaGroupSec', 'OSPFv3 LSA group pacing timer, in seconds', [10, 1800]],
  [['pacing', 'retransmission'], 'retransmissionMs', 'OSPFv3 retransmission pacing timer, in milliseconds', [5, 200]],
];
const THROTTLED = [['lsa', 'OSPFv3 LSA throttle timers'], ['spf', 'OSPFv3 SPF throttle timers']] as const;
const THROTTLE_PLACES = [
  number('initial', 'Delay of the first occurrence, in milliseconds', [0, 600000]), number('hold', 'Minimum delay between two occurrences, in milliseconds', [1, 600000]), number('max', 'Maximum delay, in milliseconds', [1, 600000]),
];
const DISTANCES = [['external', 'External type 5 and type 7 routes'], ['inter-area', 'Inter-area routes'], ['intra-area', 'Intra-area routes']] as const;
const DISTANCE = number('distance', 'Administrative distance', [10, 254]);

export function asaOspf6Family(host: () => AsaOspf6Host): CommandSpec[] {
  const kept = (spec: CommandSpec): CommandSpec => ({ ...spec, undoOmitsArguments: false }) as CommandSpec;
  const router = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string, undo: (args: AsaArgs) => string, options?: readonly OptionSpec[]): CommandSpec =>
    asaSpec(`ospf6-${id}`, path, description, MODE, run, undo, options);
  const onInterface = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string, undo: (args: AsaArgs) => string): CommandSpec =>
    asaSpec(`ospf6-if-${id}`, ['ipv6', 'ospf', ...path], description, INTERFACE_MODES, run, undo);
  const show = (id: string, path: readonly CommandStep[], description: string, run: (args: AsaArgs) => string): CommandSpec => asaSpec(`show-ospf6-${id}`, ['show', 'ipv6', 'ospf', ...path], description, ASA_ENABLED_MODES, run);
  return [
    kept(asaSpec('ipv6-router-ospf', ['ipv6', 'router', 'ospf', PID], 'Open Shortest Path First version 3 (OSPFv3)', ['config'], ({ pid }) => host().router(pid ?? '', true), ({ pid }) => host().router(pid ?? '', false))),
    router('router-id', ['router-id', address('id', 'OSPFv3 router-id in IP address format')], 'router-id for this OSPFv3 process', ({ id }) => host().routerId(id), () => host().routerId(undefined)),
    router('log', ['log-adjacency-changes'], 'Log changes in adjacency state', () => host().logging(true), () => host().logging(false)),
    kept(router('passive', ['passive-interface', word('nameif', 'Name of the interface, or default', true)], 'Suppress routing updates on an interface', ({ nameif }) => host().passive(nameif, true), ({ nameif }) => host().passive(nameif, false))),
    kept(router('area', ['area', AREA, rest('text', 'stub, nssa, default-cost, range or virtual-link')], 'OSPFv3 area parameters', ({ area, text }) => host().area(area ?? '', text ?? '', true), ({ area, text }) => host().area(area ?? '', text ?? '', false))),
    kept(router('summary-prefix', ['summary-prefix', rest('text', 'Prefix, not-advertise, tag')], 'Configure IPv6 address summaries', ({ text }) => host().summary(text ?? '', true), ({ text }) => host().summary(text ?? '', false))),
    ...(['connected', 'static'] as const).map((source) => router(`redistribute-${source}`, ['redistribute', source], `Redistribute ${source} routes`, (args) => host().redistribute(source, args, true), (args) => host().redistribute(source, args, false), [...METRICS, TAG])),
    router('redistribute-ospf', ['redistribute', 'ospf', number('source-pid', 'Process ID', [1, 65535])], 'Redistribute the routes of another OSPFv3 process',
      (args) => host().redistribute(`ospf ${args['source-pid']}`, args, true), (args) => host().redistribute(`ospf ${args['source-pid']}`, args, false),
      [{ keyword: 'include-connected', description: 'Include the connected prefixes of the interfaces of the source' }, ...OSPF_ROUTE_MATCH, ...METRICS, TAG]),
    router('distance', ['distance', DISTANCE], 'Administrative distance', ({ distance }) => host().distance('any', distance), ({ distance }) => (distance === undefined ? host().forgetDistances() : host().distance('any', undefined))),
    ...DISTANCES.map(([kind, description]) => router(`distance-${kind}`, ['distance', 'ospf', kind, DISTANCE], description, ({ distance }) => host().distance(kind, distance), () => host().distance(kind, undefined))),
    ...INTERVALS.map(([path, which, description, range]) => router(`timers-${path.join('-')}`, ['timers', ...path, number('value', description, range)], description, ({ value }) => host().interval(which, value), () => host().interval(which, undefined))),
    ...THROTTLED.map(([what, description]) => router(`timers-throttle-${what}`, ['timers', 'throttle', what, ...THROTTLE_PLACES], description,
      ({ initial, hold, max }) => host().throttle(what, [Number(initial), Number(hold), Number(max)]), () => host().throttle(what, undefined))),
    router('default-information', ['default-information', 'originate'], 'Distribute a default route', (args) => host().defaultInformation(args, true), (args) => host().defaultInformation(args, false), [{ keyword: 'always', description: 'Always advertise default route' }, ...METRICS]),
    kept(onInterface('area', [PID, 'area', AREA], 'Set the OSPFv3 area of the interface', ({ pid, area }) => host().interfaceArea(pid ?? '', area ?? '', true), ({ pid, area }) => host().interfaceArea(pid ?? '', area ?? '', false))),
    ...NUMBERS.map(([keyword, which, description, range]) => onInterface(keyword, [keyword, number('value', description, range)], description, ({ value }) => host().interfaceNumber(which, value), () => host().interfaceNumber(which, undefined))),
    kept(onInterface('neighbor', ['neighbor', word('address', 'Link-local IPv6 address of the neighbor'), rest('text', 'priority, poll-interval or cost', [], true)], 'Specify a neighbor router',
      ({ address: typed, text }) => host().neighbor(typed ?? '', text, true), ({ address: typed, text }) => host().neighbor(typed ?? '', text, false))),
    onInterface('encryption', ['encryption', 'ipsec', 'spi', number('spi', 'Security policy index', [256, 4294967295]), 'esp', rest('text', 'null, des, 3des or aes-cdc with its key, then md5 or sha1 with its key')], 'Specify the encryption of the interface',
      ({ spi, text }) => host().encryption(spi, text, true), () => host().encryption(undefined, undefined, false)),
    onInterface('encryption-null', ['encryption', 'null'], 'Use no encryption', () => host().encryption(undefined, undefined, true), () => host().encryption(undefined, undefined, false)),
    onInterface('database-filter', ['database-filter', 'all', 'out'], 'Filter the outgoing LSAs of the interface', () => host().databaseFilter(true), () => host().databaseFilter(false)),
    onInterface('mtu-ignore', ['mtu-ignore'], 'Ignore the MTU in DBD packets', () => host().mtuIgnore(true), () => host().mtuIgnore(false)),
    onInterface('point-to-point', ['network', 'point-to-point', 'non-broadcast'], 'Point-to-point network', () => host().pointToPoint(true), () => host().pointToPoint(false)),
    onInterface('broadcast', ['network', 'broadcast'], 'Broadcast network', () => host().pointToPoint(false), () => host().pointToPoint(false)),
    ...([['', []], ['process-', [PID]]] as const).flatMap(([prefix, lead]) => [
      show(`${prefix}process`, lead, 'OSPFv3 information', ({ pid }) => host().showProcess(pid)),
      show(`${prefix}neighbor`, [...lead, 'neighbor', rest('text', 'detail', [], true)], 'Neighbor list', ({ pid, text }) => host().showNeighbors(pid, text)),
      show(`${prefix}interface`, [...lead, 'interface', word('nameif', 'Name of the interface', true)], 'Interface information', ({ pid, nameif }) => host().showInterfaces(pid, nameif)),
      show(`${prefix}database`, [...lead, 'database'], 'Database summary', ({ pid }) => host().showDatabase(pid)),
      asaSpec(`clear-ospf6-${prefix}`, ['clear', 'ipv6', 'ospf', ...lead, 'process'], 'Clear the OSPFv3 process', ASA_ENABLED_MODES, ({ pid }) => host().clearProcess(pid)),
    ]),
  ];
}
