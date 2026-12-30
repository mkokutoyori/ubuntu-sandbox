import { OSPF_DEFAULT_DEAD_INTERVAL, OSPF_DEFAULT_HELLO_INTERVAL, OSPF_DEFAULT_RETRANSMIT_INTERVAL, OSPF_DEFAULT_TRANSMIT_DELAY } from '@/network/ospf/types';
import type { Ospf6Configuration } from '../../../routing/DynamicRoutingTypes';
import { ASA_OSPF_DEFAULT_COST } from './AsaOspfState';

const DEAD_PER_HELLO = 4;
export const ASA_OSPF6_METRIC = 20;
export const ASA_OSPF6_DEFAULT_ROUTE_METRIC = 10;
const REFERENCE_BANDWIDTH_MBIT = 100;

export interface AsaOspf6Prefix { readonly network: string; readonly prefixLength: number }

export interface AsaOspf6Area {
  type?: 'stub' | 'stub no-summary' | 'nssa' | 'nssa no-summary';
  defaultCost?: number;
  readonly ranges: (AsaOspf6Prefix & { readonly advertise: boolean })[];
}

export interface AsaOspf6Redistribution { metric?: number; metricType?: 1 | 2; tag?: number; routeMap?: string }

export class AsaOspf6Process {
  routerId?: string;
  logsAdjacencies = true;
  passiveByDefault = false;
  readonly passive = new Set<string>();
  readonly active = new Set<string>();
  readonly areas = new Map<string, AsaOspf6Area>();
  readonly redistribute = new Map<string, AsaOspf6Redistribution>();
  readonly summaries: (AsaOspf6Prefix & { readonly advertise: boolean; readonly tag: number })[] = [];
  defaultRoute?: { always: boolean; metric?: number; metricType?: 1 | 2; routeMap?: string };

  constructor(readonly pid: number) {}

  area(id: string): AsaOspf6Area {
    const held = this.areas.get(id) ?? { ranges: [] };
    this.areas.set(id, held);
    return held;
  }
}

export interface AsaOspf6Interface {
  area?: { readonly pid: number; readonly id: string };
  cost?: number;
  priority?: number;
  helloSec?: number;
  deadSec?: number;
  retransmitSec?: number;
  transmitDelaySec?: number;
  mtuIgnore?: boolean;
  pointToPoint?: boolean;
}

export type AsaOspf6Number = 'cost' | 'priority' | 'helloSec' | 'deadSec' | 'retransmitSec' | 'transmitDelaySec';

export const OSPF6_NUMBER_WORDS: ReadonlyArray<readonly [AsaOspf6Number, string]> = [
  ['cost', 'cost'], ['priority', 'priority'], ['helloSec', 'hello-interval'], ['deadSec', 'dead-interval'], ['retransmitSec', 'retransmit-interval'], ['transmitDelaySec', 'transmit-delay'],
];

const AREA_TYPES = { stub: ['stub', true], 'stub no-summary': ['stub', false], nssa: ['nssa', true], 'nssa no-summary': ['nssa', false] } as const;

export function ospf6ConfigurationOf(
  process: AsaOspf6Process, interfaces: ReadonlyMap<string, AsaOspf6Interface>, ports: readonly { readonly port: string; readonly nameif: string; readonly mtu: number }[],
): Ospf6Configuration {
  const active = ports.flatMap(({ port, nameif, mtu }) => { const settings = interfaces.get(port); return settings?.area?.pid === process.pid ? [{ port, nameif, mtu, settings, area: settings.area.id }] : []; });
  const areas = new Set([...process.areas.keys(), ...active.map(({ area }) => area)]);
  return {
    routerId: process.routerId ?? '0.0.0.0', abrType: 'cisco', referenceBandwidthMbit: REFERENCE_BANDWIDTH_MBIT, spfDelaySec: 5, spfHoldSec: 10, bfd: false, logNeighbourChanges: process.logsAdjacencies,
    areas: [...areas].map((id) => {
      const held = process.areas.get(id);
      const [type, summary] = held?.type === undefined ? ['regular', true] as const : AREA_TYPES[held.type];
      return { id, type, summary, defaultCost: held?.defaultCost ?? 1, nssaRedistributes: true, ranges: held?.ranges ?? [], virtualLinks: [] };
    }),
    interfaces: active.map(({ port, mtu, settings, area }) => ({
      name: port, iface: port, area, enabled: true, cost: settings.cost ?? ASA_OSPF_DEFAULT_COST, priority: settings.priority ?? 1, networkType: settings.pointToPoint === true ? 'point-to-point' : 'broadcast',
      mtu, mtuIgnore: settings.mtuIgnore === true, bfd: 'disable', neighbors: [],
      helloIntervalSec: settings.helloSec ?? OSPF_DEFAULT_HELLO_INTERVAL, deadIntervalSec: settings.deadSec ?? (settings.helloSec === undefined ? OSPF_DEFAULT_DEAD_INTERVAL : settings.helloSec * DEAD_PER_HELLO),
      retransmitIntervalSec: settings.retransmitSec ?? OSPF_DEFAULT_RETRANSMIT_INTERVAL, transmitDelaySec: settings.transmitDelaySec ?? OSPF_DEFAULT_TRANSMIT_DELAY,
    })),
    passiveInterfaces: active.filter(({ nameif }) => (process.passiveByDefault ? !process.active.has(nameif) : process.passive.has(nameif))).map(({ port }) => port),
    defaultInformation: {
      mode: process.defaultRoute === undefined ? 'disable' : process.defaultRoute.always ? 'always' : 'enable', metric: process.defaultRoute?.metric ?? ASA_OSPF6_DEFAULT_ROUTE_METRIC,
      metricType: process.defaultRoute?.metricType ?? 2, routeMap: process.defaultRoute?.routeMap,
    },
    defaultMetric: ASA_OSPF6_METRIC,
    redistribute: [...process.redistribute].map(([source, entry]) => ({ source, metric: entry.metric ?? ASA_OSPF6_METRIC, metricType: entry.metricType ?? 2, routeMap: entry.routeMap, ...(entry.tag === undefined ? {} : { tag: entry.tag }) })),
    summaries: process.summaries,
  };
}

const optional = (words: string, value: string | number | undefined): string[] => (value === undefined ? [] : [`${words} ${value}`]);

export function ospf6RouterLines(process: AsaOspf6Process): string[] {
  const names = (set: ReadonlySet<string>, words: string): string[] => [...set].map((nameif) => ` ${words} ${nameif}`);
  return [
    `ipv6 router ospf ${process.pid}`, ...optional(' router-id', process.routerId),
    ...[...process.areas].flatMap(([id, { type, defaultCost, ranges }]) => [
      ...optional(` area ${id}`, type), ...optional(` area ${id} default-cost`, defaultCost),
      ...ranges.map(({ network, prefixLength, advertise }) => ` area ${id} range ${network}/${prefixLength}${advertise ? '' : ' not-advertise'}`),
    ]),
    ...(process.passiveByDefault ? [' passive-interface default', ...names(process.active, 'no passive-interface')] : names(process.passive, 'passive-interface')),
    process.logsAdjacencies ? ' log-adjacency-changes' : ' no log-adjacency-changes',
    ...[...process.redistribute].map(([source, { metric, metricType, tag, routeMap }]) => [` redistribute ${source}`, ...optional('metric', metric), ...optional('metric-type', metricType), ...optional('tag', tag), ...optional('route-map', routeMap)].join(' ')),
    ...process.summaries.map(({ network, prefixLength, advertise, tag }) => ` summary-prefix ${network}/${prefixLength}${advertise ? '' : ' not-advertise'}${tag === 0 ? '' : ` tag ${tag}`}`),
    ...(process.defaultRoute === undefined ? [] : [[' default-information originate', ...(process.defaultRoute.always ? ['always'] : []), ...optional('metric', process.defaultRoute.metric), ...optional('metric-type', process.defaultRoute.metricType), ...optional('route-map', process.defaultRoute.routeMap)].join(' ')]),
    '!',
  ];
}

export function ospf6InterfaceLines(settings: AsaOspf6Interface | undefined): string[] {
  if (settings === undefined) return [];
  return [
    ...OSPF6_NUMBER_WORDS.flatMap(([field, words]) => optional(` ipv6 ospf ${words}`, settings[field])),
    ...(settings.mtuIgnore === true ? [' ipv6 ospf mtu-ignore'] : []), ...(settings.pointToPoint === true ? [' ipv6 ospf network point-to-point non-broadcast'] : []),
    ...(settings.area === undefined ? [] : [` ipv6 ospf ${settings.area.pid} area ${settings.area.id}`]),
  ];
}
