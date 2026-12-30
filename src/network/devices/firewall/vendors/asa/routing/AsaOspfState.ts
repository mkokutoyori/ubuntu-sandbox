import { OSPF_DEFAULTS, type OspfConfiguration, type OspfInterfaceSettings } from '../../../routing/DynamicRoutingTypes';
import {
  areasEqual, OSPF_DEFAULT_DEAD_INTERVAL, OSPF_DEFAULT_HELLO_INTERVAL, OSPF_DEFAULT_RETRANSMIT_INTERVAL, OSPF_DEFAULT_TRANSMIT_DELAY,
} from '../../../../../ospf/types';
import { redistributedSource, type AsaRunningRouters } from './redistributedSource';

export const ASA_OSPF_DEFAULT_COST = 10;
export const ASA_OSPF_DEFAULT_SPF = Object.freeze({ delaySec: 5, holdSec: 10 });
export const ASA_OSPF_DEFAULT_ORIGINATED_METRIC = 10;
const ASA_OSPF_REDISTRIBUTED_METRIC = 0;
const DEAD_PER_HELLO = 4;

export type AsaMetricType = 1 | 2;

export type AsaOspfRouteMatch = 'internal' | 'external 1' | 'external 2' | 'nssa-external 1' | 'nssa-external 2';

const ROUTE_TYPES: Readonly<Record<AsaOspfRouteMatch, readonly string[]>> = {
  internal: ['intra-area', 'inter-area'],
  'external 1': ['external-type1'],
  'external 2': ['external-type2'],
  'nssa-external 1': ['nssa-external-type1'],
  'nssa-external 2': ['nssa-external-type2'],
};

const MATCHED_BY_DEFAULT: readonly AsaOspfRouteMatch[] = ['internal', 'external 1', 'external 2'];

export interface AsaOspfMatchable {
  routeMap?: string;
  match?: readonly AsaOspfRouteMatch[];
}

export function routeTypesMatched(entry: AsaOspfMatchable): readonly string[] {
  return (entry.match ?? MATCHED_BY_DEFAULT).flatMap((each) => ROUTE_TYPES[each]);
}

export interface AsaOspfRedistribution extends AsaOspfMatchable {
  metric?: number;
  metricType?: AsaMetricType;
  tag?: number;
  subnets?: boolean;
}

export interface AsaOspfArea {
  authentication?: 'simple' | 'message-digest';
  stub?: 'stub' | 'stub no-summary';
  defaultCost?: number;
}

export interface AsaOspfNetwork {
  readonly network: string;
  readonly mask: string;
  readonly area: string;
}

export interface AsaOspfDefaultRoute {
  always?: boolean;
  metric?: number;
  metricType?: AsaMetricType;
}

export class AsaOspfProcess {
  routerId?: string;
  readonly networks: AsaOspfNetwork[] = [];
  readonly areas = new Map<string, AsaOspfArea>();
  readonly redistribute = new Map<string, AsaOspfRedistribution>();
  passiveByDefault = false;
  readonly passive = new Set<string>();
  readonly active = new Set<string>();
  defaultRoute: AsaOspfDefaultRoute | null = null;
  readonly distance: { 'intra-area'?: number; 'inter-area'?: number; external?: number } = {};
  spf: { readonly delaySec: number; readonly holdSec: number } = ASA_OSPF_DEFAULT_SPF;
  logsAdjacencies: 'changes' | 'detail' | null = 'changes';

  constructor(readonly pid: number) {}
}

export interface AsaOspfInterface {
  cost?: number;
  priority?: number;
  helloSec?: number;
  deadSec?: number;
  retransmitSec?: number;
  transmitDelaySec?: number;
  authentication?: 'simple' | 'message-digest' | 'null';
  authenticationKey?: string;
  readonly digestKeys: Map<number, string>;
}

export function helloIntervalOf(settings: AsaOspfInterface | undefined): number {
  return settings?.helloSec ?? OSPF_DEFAULT_HELLO_INTERVAL;
}

export function deadIntervalOf(settings: AsaOspfInterface | undefined): number {
  if (settings?.deadSec !== undefined) return settings.deadSec;
  return settings?.helloSec === undefined ? OSPF_DEFAULT_DEAD_INTERVAL : settings.helloSec * DEAD_PER_HELLO;
}

const ENGINE_AUTHENTICATION: Readonly<Record<NonNullable<AsaOspfInterface['authentication']>, string>> = {
  simple: 'text', 'message-digest': 'message-digest', null: 'none',
};

export interface AsaNamedPort {
  readonly port: string;
  readonly nameif: string;
  readonly area?: string;
}

export function passivePorts(
  process: Pick<AsaOspfProcess, 'passiveByDefault' | 'passive' | 'active'>, ports: readonly AsaNamedPort[],
): readonly string[] {
  return ports.filter(({ nameif }) => (process.passiveByDefault ? !process.active.has(nameif) : process.passive.has(nameif)))
    .map(({ port }) => port);
}

function interfaceSettings(
  process: AsaOspfProcess, named: AsaNamedPort, settings: AsaOspfInterface | undefined,
): OspfInterfaceSettings {
  const authentication = settings?.authentication ?? process.areas.get(named.area ?? '')?.authentication ?? 'null';
  return {
    name: named.port,
    iface: named.port,
    cost: settings?.cost ?? ASA_OSPF_DEFAULT_COST,
    costExplicit: true,
    helloIntervalSec: helloIntervalOf(settings),
    deadIntervalSec: deadIntervalOf(settings),
    retransmitIntervalSec: settings?.retransmitSec ?? OSPF_DEFAULT_RETRANSMIT_INTERVAL,
    transmitDelaySec: settings?.transmitDelaySec ?? OSPF_DEFAULT_TRANSMIT_DELAY,
    priority: settings?.priority ?? 1,
    networkType: 'broadcast',
    authentication: ENGINE_AUTHENTICATION[authentication],
    authenticationKey: settings?.authenticationKey ?? '',
    md5Keys: [...(settings?.digestKeys ?? [])].map(([id, key]) => ({ id, key })),
    bfd: 'disable',
  };
}

export function areaKey(process: AsaOspfProcess, area: string): string {
  return [...process.areas.keys()].find((known) => areasEqual(known, area)) ?? area;
}

export function ospfConfigurationOf(
  process: AsaOspfProcess, ports: readonly AsaNamedPort[], settings: ReadonlyMap<string, AsaOspfInterface>,
  running: AsaRunningRouters,
): OspfConfiguration {
  return {
    ...OSPF_DEFAULTS,
    enabled: true,
    routerId: process.routerId ?? '',
    routerIdWaitsForRestart: true,
    electsAmongNetworks: true,
    abrType: 'cisco',
    spfThrottle: process.spf,
    areas: [...process.areas].map(([id, area]) => ({
      id, defaultCost: area.defaultCost,
      type: area.stub === undefined ? 'regular' : { stub: 'stub', 'stub no-summary': 'totally-stubby' }[area.stub],
    })),
    networks: process.networks.map((entry) => ({ id: `${entry.network} ${entry.mask}`, prefix: entry.network, mask: entry.mask, area: areaKey(process, entry.area) })),
    interfaces: ports.map((named) => interfaceSettings(process, named, settings.get(named.port))),
    passiveInterfaces: passivePorts(process, ports),
    defaultInformation: process.defaultRoute === null ? 'disable' : process.defaultRoute.always === true ? 'always' : 'enable',
    defaultRoute: { metric: process.defaultRoute?.metric ?? ASA_OSPF_DEFAULT_ORIGINATED_METRIC, metricType: process.defaultRoute?.metricType ?? 2 },
    defaultMetric: ASA_OSPF_REDISTRIBUTED_METRIC,
    distance: { intraArea: process.distance['intra-area'], interArea: process.distance['inter-area'], external: process.distance.external },
    redistribute: [...process.redistribute].flatMap(([from, entry]) => redistributedSource(from, entry, running).map((source) => ({
      ...source, metric: entry.metric ?? ASA_OSPF_REDISTRIBUTED_METRIC, metricType: entry.metricType ?? 2, tag: entry.tag,
      classfulOnly: entry.subnets !== true,
    }))),
  };
}

export function ospfRouterLines(process: AsaOspfProcess): string[] {
  const { distance, defaultRoute, spf } = process;
  const distances = (['intra-area', 'inter-area', 'external'] as const).flatMap((kind) => (distance[kind] === undefined ? [] : [`${kind} ${distance[kind]}`]));
  return [
    `router ospf ${process.pid}`,
    ...(process.routerId === undefined ? [] : [` router-id ${process.routerId}`]),
    ...process.networks.map((entry) => ` network ${entry.network} ${entry.mask} area ${entry.area}`),
    ...[...process.areas].flatMap(([id, area]) => [
      ...(area.authentication === undefined ? [] : [` area ${id} authentication${area.authentication === 'message-digest' ? ' message-digest' : ''}`]),
      ...(area.stub === undefined ? [] : [` area ${id} ${area.stub}`]),
      ...(area.defaultCost === undefined ? [] : [` area ${id} default-cost ${area.defaultCost}`]),
    ]),
    ...passiveLines(process),
    ...(spf.delaySec === ASA_OSPF_DEFAULT_SPF.delaySec && spf.holdSec === ASA_OSPF_DEFAULT_SPF.holdSec ? [] : [` timers spf ${spf.delaySec} ${spf.holdSec}`]),
    ...(distances.length === 0 ? [] : [` distance ospf ${distances.join(' ')}`]),
    ...(process.logsAdjacencies === null ? [] : [` log-adj-changes${process.logsAdjacencies === 'detail' ? ' detail' : ''}`]),
    ...[...process.redistribute].map(([from, entry]) => [
      ` redistribute ${from}`, ...matchWords(entry),
      ...(entry.metric === undefined ? [] : [`metric ${entry.metric}`]),
      ...(entry.metricType === undefined ? [] : [`metric-type ${entry.metricType}`]),
      ...(entry.tag === undefined ? [] : [`tag ${entry.tag}`]),
      ...(entry.subnets === true ? ['subnets'] : []), ...routeMapWords(entry),
    ].join(' ')),
    ...(defaultRoute === null ? [] : [[
      ' default-information originate', ...(defaultRoute.always === true ? ['always'] : []),
      ...(defaultRoute.metric === undefined ? [] : [`metric ${defaultRoute.metric}`]),
      ...(defaultRoute.metricType === undefined ? [] : [`metric-type ${defaultRoute.metricType}`]),
    ].join(' ')]),
    '!',
  ];
}

export function routeMapWords(entry: AsaOspfMatchable): string[] { return entry.routeMap === undefined ? [] : [`route-map ${entry.routeMap}`]; }

export function matchWords(entry: AsaOspfMatchable): string[] {
  return entry.match === undefined ? [] : ['match', ...entry.match];
}

export function passiveLines(process: Pick<AsaOspfProcess, 'passiveByDefault' | 'passive' | 'active'>): string[] {
  if (!process.passiveByDefault) return [...process.passive].map((nameif) => ` passive-interface ${nameif}`);
  return [' passive-interface default', ...[...process.active].map((nameif) => ` no passive-interface ${nameif}`)];
}

export function ospfInterfaceLines(settings: AsaOspfInterface | undefined): string[] {
  if (settings === undefined) return [];
  const { authentication } = settings;
  return [
    ...(settings.cost === undefined ? [] : [` ospf cost ${settings.cost}`]),
    ...(settings.priority === undefined ? [] : [` ospf priority ${settings.priority}`]),
    ...(settings.helloSec === undefined ? [] : [` ospf hello-interval ${settings.helloSec}`]),
    ...(settings.deadSec === undefined ? [] : [` ospf dead-interval ${settings.deadSec}`]),
    ...(settings.retransmitSec === undefined ? [] : [` ospf retransmit-interval ${settings.retransmitSec}`]),
    ...(settings.transmitDelaySec === undefined ? [] : [` ospf transmit-delay ${settings.transmitDelaySec}`]),
    ...(settings.authenticationKey === undefined ? [] : [` ospf authentication-key ${settings.authenticationKey}`]),
    ...[...settings.digestKeys].map(([id, key]) => ` ospf message-digest-key ${id} md5 ${key}`),
    ...(authentication === undefined ? [] : [` ospf authentication${authentication === 'simple' ? '' : ` ${authentication}`}`]),
  ];
}
