import type { OspfThrottle } from '@/network/ospf/LsaPacing';
import { nssaWords, type NssaOptions } from '@/network/devices/shells/cisco/ciscoOspfText';
import { inSameSubnet } from '@/network/core/ip';
import type { AsaKeyChains } from './AsaKeyChains';
import { OSPF_DEFAULTS, type OspfArea, type OspfConfiguration, type OspfInterfaceSettings, type RoutedPrefix } from '../../../routing/DynamicRoutingTypes';
import {
  areasEqual, OSPF_DEFAULT_DEAD_INTERVAL, OSPF_DEFAULT_HELLO_INTERVAL, OSPF_DEFAULT_RETRANSMIT_INTERVAL, OSPF_DEFAULT_TRANSMIT_DELAY,
} from '../../../../../ospf/types';
import { redistributedSource, type AsaRunningRouters } from './redistributedSource';

export const ASA_OSPF_DEFAULT_COST = 10;
export const ASA_OSPF_DEFAULT_SPF = Object.freeze({ delaySec: 5, holdSec: 10 });
export const ASA_OSPF_DEFAULT_ORIGINATED_METRIC = 10;
const ASA_OSPF_REDISTRIBUTED_METRIC = 0;
const DEAD_PER_HELLO = 4;
const BACKBONE = '0';
const FAST_HELLO_DEAD_INTERVAL = 1;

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

export interface AsaOspfRange extends RoutedPrefix {
  readonly advertise: boolean;
}

export interface AsaOspfArea {
  authentication?: 'simple' | 'message-digest';
  stub?: 'stub' | 'stub no-summary';
  nssa?: NssaOptions;
  defaultCost?: number;
  ranges?: readonly AsaOspfRange[];
  virtualLinks?: ReadonlyMap<string, AsaOspfAdjacency>;
  filterIn?: string;
  filterOut?: string;
}

export interface AsaOspfSummary extends RoutedPrefix {
  readonly advertise: boolean;
  readonly tag?: number;
}

export interface AsaOspfNeighbor {
  readonly address: string;
  readonly nameif?: string;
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
  routeMap?: string;
}

export type AsaOspfThrottled = 'lsa' | 'spf';

export const STANDARD_THROTTLES: Readonly<Record<AsaOspfThrottled, OspfThrottle>> = { lsa: { initial: 0, hold: 5000, max: 5000 }, spf: { initial: 5000, hold: 10000, max: 10000 } };

const STANDARD_LSA_GROUP_SEC = 240;

export const throttleLines = (throttles: ReadonlyMap<AsaOspfThrottled, OspfThrottle>): string[] => [...throttles].map(([what, { initial, hold, max }]) => ` timers throttle ${what} ${initial} ${hold} ${max}`);

export class AsaOspfProcess {
  routerId?: string;
  readonly networks: AsaOspfNetwork[] = [];
  readonly areas = new Map<string, AsaOspfArea>();
  readonly redistribute = new Map<string, AsaOspfRedistribution>();
  readonly summaries: AsaOspfSummary[] = [];
  readonly neighbors: AsaOspfNeighbor[] = [];
  passiveByDefault = false;
  readonly passive = new Set<string>();
  readonly active = new Set<string>();
  defaultRoute: AsaOspfDefaultRoute | null = null;
  readonly distance: { 'intra-area'?: number; 'inter-area'?: number; external?: number } = {};
  spf: { readonly delaySec: number; readonly holdSec: number } = ASA_OSPF_DEFAULT_SPF;
  readonly throttles = new Map<AsaOspfThrottled, OspfThrottle>();
  lsaGroupSec?: number;
  logsAdjacencies: 'changes' | 'detail' | null = 'changes';

  constructor(readonly pid: number) {}
}

export type AsaOspfAuthentication = 'simple' | 'message-digest' | 'null' | 'key-chain';

export interface AsaOspfAdjacency {
  helloSec?: number;
  deadSec?: number;
  retransmitSec?: number;
  transmitDelaySec?: number;
  authentication?: AsaOspfAuthentication;
  keyChain?: string;
  authenticationKey?: string;
  readonly digestKeys: Map<number, string>;
}

export interface AsaOspfInterface extends AsaOspfAdjacency {
  cost?: number;
  priority?: number;
  helloMultiplier?: number;
  mtuIgnore?: boolean;
  withholdsLsas?: boolean;
  pointToPointNonBroadcast?: boolean;
}

export type AsaOspfTuning = 'mtuIgnore' | 'withholdsLsas' | 'pointToPointNonBroadcast';

export function helloIntervalOf(settings: AsaOspfInterface | undefined): number {
  return settings?.helloSec ?? OSPF_DEFAULT_HELLO_INTERVAL;
}

export function deadIntervalOf(settings: AsaOspfInterface | undefined): number {
  if (settings?.helloMultiplier !== undefined) return FAST_HELLO_DEAD_INTERVAL;
  if (settings?.deadSec !== undefined) return settings.deadSec;
  return settings?.helloSec === undefined ? OSPF_DEFAULT_DEAD_INTERVAL : settings.helloSec * DEAD_PER_HELLO;
}

const ENGINE_AUTHENTICATION: Readonly<Record<AsaOspfAuthentication, string>> = {
  simple: 'text', 'message-digest': 'message-digest', null: 'none', 'key-chain': 'message-digest',
};

export interface AsaNamedPort {
  readonly port: string;
  readonly nameif: string;
  readonly area?: string;
  readonly mtu?: number;
  readonly ip?: string;
  readonly mask?: string;
}

const reaches = ({ ip, mask }: AsaNamedPort, address: string): boolean => ip !== undefined && mask !== undefined && inSameSubnet(address, ip, mask);

export function passivePorts(
  process: Pick<AsaOspfProcess, 'passiveByDefault' | 'passive' | 'active'>, ports: readonly AsaNamedPort[],
): readonly string[] {
  return ports.filter(({ nameif }) => (process.passiveByDefault ? !process.active.has(nameif) : process.passive.has(nameif)))
    .map(({ port }) => port);
}

function protectionOf(
  process: AsaOspfProcess, area: string | undefined, settings: AsaOspfAdjacency | undefined, chains: AsaKeyChains,
): Pick<OspfInterfaceSettings, 'authentication' | 'authenticationKey' | 'md5Keys' | 'keyRing'> {
  const authentication = settings?.authentication ?? process.areas.get(areaKey(process, area ?? ''))?.authentication ?? 'null';
  return {
    authentication: ENGINE_AUTHENTICATION[authentication],
    authenticationKey: settings?.authenticationKey ?? '',
    md5Keys: [...(settings?.digestKeys ?? [])].map(([id, key]) => ({ id, key })),
    ...(authentication === 'key-chain' ? { keyRing: chains.ring(settings?.keyChain ?? '') } : {}),
  };
}

function interfaceSettings(
  process: AsaOspfProcess, named: AsaNamedPort, settings: AsaOspfInterface | undefined, chains: AsaKeyChains,
): OspfInterfaceSettings {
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
    networkType: settings?.pointToPointNonBroadcast === true ? 'point-to-point' : 'broadcast',
    ...protectionOf(process, named.area, settings, chains),
    bfd: 'disable',
    mtu: named.mtu,
    mtuIgnore: settings?.mtuIgnore === true,
    helloMultiplier: settings?.helloMultiplier,
    withholdsLsas: settings?.withholdsLsas === true,
    ...(settings?.pointToPointNonBroadcast === true
      ? { staticNeighbors: process.neighbors.filter(({ nameif, address }) => (nameif === undefined ? reaches(named, address) : nameif === named.nameif)).map(({ address }) => address) } : {}),
  };
}

function engineArea(process: AsaOspfProcess, id: string, area: AsaOspfArea, chains: AsaKeyChains): OspfArea {
  const { nssa } = area;
  return {
    id, defaultCost: area.defaultCost,
    type: nssa !== undefined ? 'nssa' : area.stub === undefined ? 'regular' : { stub: 'stub', 'stub no-summary': 'totally-stubby' }[area.stub],
    ...(nssa === undefined ? {} : {
      nssa: {
        noSummary: nssa.noSummary === true, redistributes: nssa.noRedistribution !== true,
        ...(nssa.originatesDefault === true ? { originatesDefault: { metric: nssa.metric, metricType: nssa.metricType } } : {}),
      },
    }),
    ranges: area.ranges,
    virtualLinks: [...area.virtualLinks ?? []].map(([peer, link]) => ({
      peer, helloIntervalSec: link.helloSec, deadIntervalSec: link.deadSec, retransmitIntervalSec: link.retransmitSec, transmitDelaySec: link.transmitDelaySec,
      ...protectionOf(process, BACKBONE, link, chains),
    })),
    ...(area.filterIn === undefined && area.filterOut === undefined ? {} : { prefixFilters: { in: area.filterIn, out: area.filterOut } }),
  };
}

export function areaKey(process: AsaOspfProcess, area: string): string {
  return [...process.areas.keys()].find((known) => areasEqual(known, area)) ?? area;
}

export function ospfConfigurationOf(
  process: AsaOspfProcess, ports: readonly AsaNamedPort[], settings: ReadonlyMap<string, AsaOspfInterface>,
  running: AsaRunningRouters, chains: AsaKeyChains,
): OspfConfiguration {
  return {
    ...OSPF_DEFAULTS,
    enabled: true,
    routerId: process.routerId ?? '',
    routerIdWaitsForRestart: true,
    electsAmongNetworks: true,
    abrType: 'cisco',
    spfThrottle: process.spf,
    pacing: { lsaGroupSec: process.lsaGroupSec ?? STANDARD_LSA_GROUP_SEC, lsaThrottle: process.throttles.get('lsa') ?? STANDARD_THROTTLES.lsa, spfThrottle: process.throttles.get('spf') },
    areas: [...process.areas].map(([id, area]) => engineArea(process, id, area, chains)),
    summaries: process.summaries.map(({ prefix, mask, advertise, tag }) => ({ network: prefix, mask, advertise, tag })),
    networks: process.networks.map((entry) => ({ id: `${entry.network} ${entry.mask}`, prefix: entry.network, mask: entry.mask, area: areaKey(process, entry.area) })),
    interfaces: ports.map((named) => interfaceSettings(process, named, settings.get(named.port), chains)),
    passiveInterfaces: passivePorts(process, ports),
    defaultInformation: process.defaultRoute === null ? 'disable' : process.defaultRoute.always === true ? 'always' : 'enable',
    defaultRoute: { metric: process.defaultRoute?.metric ?? ASA_OSPF_DEFAULT_ORIGINATED_METRIC, metricType: process.defaultRoute?.metricType ?? 2, routeMap: process.defaultRoute?.routeMap },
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
      ...(area.nssa === undefined ? [] : [[` area ${id} nssa`, ...nssaWords(area.nssa)].join(' ')]),
      ...(area.defaultCost === undefined ? [] : [` area ${id} default-cost ${area.defaultCost}`]),
      ...(area.ranges ?? []).map((range) => ` area ${id} range ${range.prefix} ${range.mask}${range.advertise ? '' : ' not-advertise'}`),
      ...[...area.virtualLinks ?? []].flatMap(([peer, link]) => virtualLinkLines(` area ${id} virtual-link ${peer}`, link)),
      ...(['in', 'out'] as const).flatMap((direction) => {
        const list = direction === 'in' ? area.filterIn : area.filterOut;
        return list === undefined ? [] : [` area ${id} filter-list prefix ${list} ${direction}`];
      }),
    ]),
    ...process.neighbors.map(({ address, nameif }) => ` neighbor ${address}${nameif === undefined ? '' : ` interface ${nameif}`}`),
    ...process.summaries.map((entry) => ` summary-address ${entry.prefix} ${entry.mask}${entry.advertise ? '' : ' not-advertise'}${entry.tag === undefined ? '' : ` tag ${entry.tag}`}`),
    ...passiveLines(process),
    ...(spf.delaySec === ASA_OSPF_DEFAULT_SPF.delaySec && spf.holdSec === ASA_OSPF_DEFAULT_SPF.holdSec ? [] : [` timers spf ${spf.delaySec} ${spf.holdSec}`]),
    ...throttleLines(process.throttles), ...(process.lsaGroupSec === undefined ? [] : [` timers lsa-group-pacing ${process.lsaGroupSec}`]),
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
      ...routeMapWords(defaultRoute),
    ].join(' ')]),
    '!',
  ];
}

const authenticationWords = ({ authentication, keyChain }: AsaOspfAdjacency): string =>
  `authentication${authentication === 'simple' ? '' : ` ${authentication}`}${authentication === 'key-chain' ? ` ${keyChain}` : ''}`;

function virtualLinkLines(head: string, link: AsaOspfAdjacency): string[] {
  const options = [
    ...(link.authentication === undefined ? [] : [authenticationWords(link)]),
    ...(link.helloSec === undefined ? [] : [`hello-interval ${link.helloSec}`]), ...(link.retransmitSec === undefined ? [] : [`retransmit-interval ${link.retransmitSec}`]),
    ...(link.transmitDelaySec === undefined ? [] : [`transmit-delay ${link.transmitDelaySec}`]), ...(link.deadSec === undefined ? [] : [`dead-interval ${link.deadSec}`]),
  ];
  return [
    [head, ...options].join(' '), ...(link.authenticationKey === undefined ? [] : [`${head} authentication-key ${link.authenticationKey}`]),
    ...[...link.digestKeys].map(([id, key]) => `${head} message-digest-key ${id} md5 ${key}`),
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
  return [
    ...(settings.cost === undefined ? [] : [` ospf cost ${settings.cost}`]),
    ...(settings.priority === undefined ? [] : [` ospf priority ${settings.priority}`]),
    ...(settings.helloSec === undefined ? [] : [` ospf hello-interval ${settings.helloSec}`]),
    ...(settings.helloMultiplier === undefined ? [] : [` ospf dead-interval minimal hello-multiplier ${settings.helloMultiplier}`]),
    ...(settings.deadSec === undefined ? [] : [` ospf dead-interval ${settings.deadSec}`]),
    ...(settings.retransmitSec === undefined ? [] : [` ospf retransmit-interval ${settings.retransmitSec}`]),
    ...(settings.transmitDelaySec === undefined ? [] : [` ospf transmit-delay ${settings.transmitDelaySec}`]),
    ...(settings.authenticationKey === undefined ? [] : [` ospf authentication-key ${settings.authenticationKey}`]),
    ...[...settings.digestKeys].map(([id, key]) => ` ospf message-digest-key ${id} md5 ${key}`),
    ...(settings.authentication === undefined ? [] : [` ospf ${authenticationWords(settings)}`]),
    ...(settings.pointToPointNonBroadcast === true ? [' ospf network point-to-point non-broadcast'] : []),
    ...(settings.mtuIgnore === true ? [' ospf mtu-ignore'] : []),
    ...(settings.withholdsLsas === true ? [' ospf database-filter all out'] : []),
  ];
}
