import type { CommandSpec, CommandStep } from '../../CommandTable';
import type { OptionSpec } from '../../OptionBag';
import { ROUTE_MAP, address, asaSpec, choice, number, rest, word, type AsaArgs } from './asaCommandSpec';
import { INTERFACE_MODES } from './asaInterfaceFamily';
import { ASA_ENABLED_MODES } from './asaModes';

type Ospf6Number = 'cost' | 'priority' | 'helloSec' | 'deadSec' | 'retransmitSec' | 'transmitDelaySec';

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
  showProcess(): string;
  showNeighbors(text: string | undefined): string;
  showInterfaces(nameif: string | undefined): string;
  showDatabase(): string;
  clearProcess(): string;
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
    kept(router('area', ['area', AREA, rest('text', 'stub, nssa, default-cost or range')], 'OSPFv3 area parameters', ({ area, text }) => host().area(area ?? '', text ?? '', true), ({ area, text }) => host().area(area ?? '', text ?? '', false))),
    kept(router('summary-prefix', ['summary-prefix', rest('text', 'Prefix, not-advertise, tag')], 'Configure IPv6 address summaries', ({ text }) => host().summary(text ?? '', true), ({ text }) => host().summary(text ?? '', false))),
    ...(['connected', 'static'] as const).map((source) => router(`redistribute-${source}`, ['redistribute', source], `Redistribute ${source} routes`, (args) => host().redistribute(source, args, true), (args) => host().redistribute(source, args, false), [...METRICS, TAG])),
    router('default-information', ['default-information', 'originate'], 'Distribute a default route', (args) => host().defaultInformation(args, true), (args) => host().defaultInformation(args, false), [{ keyword: 'always', description: 'Always advertise default route' }, ...METRICS]),
    kept(onInterface('area', [PID, 'area', AREA], 'Set the OSPFv3 area of the interface', ({ pid, area }) => host().interfaceArea(pid ?? '', area ?? '', true), ({ pid, area }) => host().interfaceArea(pid ?? '', area ?? '', false))),
    ...NUMBERS.map(([keyword, which, description, range]) => onInterface(keyword, [keyword, number('value', description, range)], description, ({ value }) => host().interfaceNumber(which, value), () => host().interfaceNumber(which, undefined))),
    onInterface('mtu-ignore', ['mtu-ignore'], 'Ignore the MTU in DBD packets', () => host().mtuIgnore(true), () => host().mtuIgnore(false)),
    onInterface('point-to-point', ['network', 'point-to-point', 'non-broadcast'], 'Point-to-point network', () => host().pointToPoint(true), () => host().pointToPoint(false)),
    onInterface('broadcast', ['network', 'broadcast'], 'Broadcast network', () => host().pointToPoint(false), () => host().pointToPoint(false)),
    show('process', [], 'OSPFv3 information', () => host().showProcess()),
    show('neighbor', ['neighbor', rest('text', 'detail', [], true)], 'Neighbor list', ({ text }) => host().showNeighbors(text)),
    show('interface', ['interface', word('nameif', 'Name of the interface', true)], 'Interface information', ({ nameif }) => host().showInterfaces(nameif)),
    show('database', ['database'], 'Database summary', () => host().showDatabase()),
    asaSpec('clear-ospf6', ['clear', 'ipv6', 'ospf', 'process'], 'Clear the OSPFv3 process', ASA_ENABLED_MODES, () => host().clearProcess()),
  ];
}
