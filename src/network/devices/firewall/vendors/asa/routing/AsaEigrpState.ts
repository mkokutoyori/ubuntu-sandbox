import { SubnetMask } from '@/network/core/types';
import { EIGRP_DEFAULTS, type EigrpConfiguration, type NamedRouteFilter, type RouteDistribution } from '../../../routing/DynamicRoutingTypes';
import { matchWords, routeMapWords, passiveLines, passivePorts, type AsaNamedPort, type AsaOspfMatchable } from './AsaOspfState';
import { redistributedSource, type AsaRunningRouters } from './redistributedSource';

export const MICROSECONDS_PER_DELAY_UNIT = 10;

export interface AsaEigrpMetric {
  readonly bandwidth: number;
  readonly delay: number;
  readonly reliability: number;
  readonly load: number;
  readonly mtu: number;
}

export interface AsaEigrpRedistribution extends AsaOspfMatchable {
  metric?: AsaEigrpMetric;
}

export interface AsaRoutedNetwork {
  readonly network: string;
  readonly mask: string;
  readonly maskTyped: boolean;
}

export const ASA_EIGRP_STUB_OPTIONS = ['receive-only', 'connected', 'redistributed', 'static', 'summary'] as const;
export type AsaEigrpStubOption = typeof ASA_EIGRP_STUB_OPTIONS[number];

export interface AsaEigrpNeighbor {
  readonly address: string;
  readonly nameif: string;
}

export interface AsaRouteDistribution {
  readonly acl: string;
  readonly direction: 'in' | 'out';
  readonly nameif?: string;
  readonly source?: string;
}

export function distributionLine({ acl, direction, nameif, source }: AsaRouteDistribution): string {
  return ` distribute-list ${acl} ${direction}${nameif === undefined ? '' : ` interface ${nameif}`}${source === undefined ? '' : ` ${source}`}`;
}

export function distributionsOf(held: readonly AsaRouteDistribution[], ports: readonly AsaNamedPort[], filterNamed: (acl: string) => NamedRouteFilter): RouteDistribution[] {
  return held.map(({ acl, direction, nameif, source }) => ({
    direction, filter: filterNamed(acl), source: source?.split(' ')[0],
    iface: nameif === undefined ? undefined : ports.find((each) => each.nameif === nameif)?.port ?? '',
  }));
}

export class AsaEigrpProcess {
  routerId?: string;
  readonly networks: AsaRoutedNetwork[] = [];
  passiveByDefault = false;
  readonly passive = new Set<string>();
  readonly active = new Set<string>();
  autoSummary = true;
  logsNeighbors = true;
  defaultMetric?: AsaEigrpMetric;
  distance?: { readonly internal: number; readonly external: number };
  readonly refusedDefaults = new Set<'in' | 'out'>();
  readonly redistribute = new Map<string, AsaEigrpRedistribution>();
  stub?: readonly AsaEigrpStubOption[];
  readonly neighbors: AsaEigrpNeighbor[] = [];
  readonly distributions: AsaRouteDistribution[] = [];
  readonly defaultLists = new Map<'in' | 'out', string>();
  neighborWarnings: number | boolean = true;

  constructor(readonly asn: number) {}
}

export interface AsaEigrpInterface {
  helloSec?: number;
  holdSec?: number;
  splitHorizon?: false;
  digests?: true;
  key?: { readonly id: number; readonly key: string };
  summaries?: readonly AsaEigrpSummary[];
}

export interface AsaEigrpSummary {
  readonly network: string;
  readonly mask: string;
  readonly distance?: number;
}

export type AsaEigrpInterfaces = ReadonlyMap<string, ReadonlyMap<number, AsaEigrpInterface>>;

const seedOf = (metric: AsaEigrpMetric | undefined) => (metric === undefined ? undefined
  : { bandwidthKbps: metric.bandwidth, delayUsec: metric.delay * MICROSECONDS_PER_DELAY_UNIT });

export function eigrpConfigurationOf(process: AsaEigrpProcess, ports: readonly AsaNamedPort[], settings: AsaEigrpInterfaces, running: AsaRunningRouters,
  filterNamed: (acl: string) => NamedRouteFilter): EigrpConfiguration {
  const { stub, defaultLists } = process;
  return {
    enabled: true,
    asn: process.asn,
    routerId: process.routerId,
    networks: process.networks.map(({ network, mask }) => ({ prefix: network, mask })),
    passiveInterfaces: passivePorts(process, ports),
    autoSummary: process.autoSummary,
    distance: process.distance ?? EIGRP_DEFAULTS.distance,
    defaultInformation: {
      accepts: !process.refusedDefaults.has('in'), advertises: !process.refusedDefaults.has('out'),
      ...(defaultLists.size === 0 ? {} : { admits: (direction, network, prefixLength) => {
        const list = prefixLength === 0 ? defaultLists.get(direction) : undefined;
        return list === undefined || filterNamed(list).permits(network, SubnetMask.fromCIDR(prefixLength).toString());
      } }),
    },
    distributions: distributionsOf(process.distributions, ports, filterNamed),
    staticNeighbors: process.neighbors.flatMap(({ address, nameif }) => ports.filter((each) => each.nameif === nameif).map(({ port }) => ({ address, iface: port }))),
    ...(stub === undefined ? {} : { stub: {
      receiveOnly: stub.includes('receive-only'), connected: stub.includes('connected') || stub.length === 0, staticRoutes: stub.includes('static') || stub.length === 0,
      summary: stub.includes('summary'), redistributed: stub.includes('redistributed'),
    } }),
    defaultMetric: seedOf(process.defaultMetric),
    redistribute: [...process.redistribute].flatMap(([from, entry]) =>
      redistributedSource(from, entry, running).map((source) => ({ ...source, metric: seedOf(entry.metric) }))),
    interfaces: ports.map(({ port }) => {
      const held = settings.get(port)?.get(process.asn);
      return {
        name: port, helloSec: held?.helloSec, holdSec: held?.holdSec, splitHorizon: held?.splitHorizon !== false, summaries: held?.summaries,
        ...(held?.digests === true ? { authentication: { key: held.key } } : {}),
      };
    }),
  };
}

const metricWords = ({ bandwidth, delay, reliability, load, mtu }: AsaEigrpMetric): string => [bandwidth, delay, reliability, load, mtu].join(' ');

export function routedNetworkLine({ network, mask, maskTyped }: AsaRoutedNetwork): string {
  return ` network ${network}${maskTyped ? ` ${mask}` : ''}`;
}

export function eigrpRouterLines(process: AsaEigrpProcess): string[] {
  return [
    `router eigrp ${process.asn}`,
    ...(process.autoSummary ? [] : [' no auto-summary']),
    ...(process.routerId === undefined ? [] : [` eigrp router-id ${process.routerId}`]),
    ...(process.logsNeighbors ? [] : [' no eigrp log-neighbor-changes']),
    ...(process.neighborWarnings === true ? [] : [process.neighborWarnings === false ? ' no eigrp log-neighbor-warnings' : ` eigrp log-neighbor-warnings ${process.neighborWarnings}`]),
    ...(process.stub === undefined ? [] : [[' eigrp stub', ...process.stub].join(' ')]),
    ...process.networks.map(routedNetworkLine),
    ...process.neighbors.map(({ address, nameif }) => ` neighbor ${address} interface ${nameif}`),
    ...process.distributions.map(distributionLine),
    ...passiveLines(process),
    ...(process.defaultMetric === undefined ? [] : [` default-metric ${metricWords(process.defaultMetric)}`]),
    ...(process.distance === undefined ? [] : [` distance eigrp ${process.distance.internal} ${process.distance.external}`]),
    ...[...process.refusedDefaults].map((direction) => ` no default-information ${direction}`),
    ...[...process.defaultLists].map(([direction, acl]) => ` default-information ${direction} ${acl}`),
    ...[...process.redistribute].map(([from, entry]) => [
      ` redistribute ${from}`, ...matchWords(entry), ...(entry.metric === undefined ? [] : [`metric ${metricWords(entry.metric)}`]), ...routeMapWords(entry),
    ].join(' ')),
    '!',
  ];
}

export function eigrpInterfaceLines(settings: ReadonlyMap<number, AsaEigrpInterface> | undefined): string[] {
  return [...(settings ?? [])].flatMap(([asn, held]) => [
    ...(held.helloSec === undefined ? [] : [` hello-interval eigrp ${asn} ${held.helloSec}`]),
    ...(held.holdSec === undefined ? [] : [` hold-time eigrp ${asn} ${held.holdSec}`]),
    ...(held.splitHorizon === undefined ? [] : [` no split-horizon eigrp ${asn}`]),
    ...(held.key === undefined ? [] : [` authentication key eigrp ${asn} ${held.key.key} key-id ${held.key.id}`]),
    ...(held.digests === undefined ? [] : [` authentication mode eigrp ${asn} md5`]),
    ...(held.summaries ?? []).map(({ network, mask, distance }) => ` summary-address eigrp ${asn} ${network} ${mask}${distance === undefined ? '' : ` ${distance}`}`),
  ]);
}
