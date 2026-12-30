import { EIGRP_DEFAULTS, type EigrpConfiguration } from '../../../routing/DynamicRoutingTypes';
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

  constructor(readonly asn: number) {}
}

export interface AsaEigrpInterface {
  helloSec?: number;
  holdSec?: number;
  splitHorizon?: false;
  digests?: true;
  key?: { readonly id: number; readonly key: string };
}

export type AsaEigrpInterfaces = ReadonlyMap<string, ReadonlyMap<number, AsaEigrpInterface>>;

const seedOf = (metric: AsaEigrpMetric | undefined) => (metric === undefined ? undefined
  : { bandwidthKbps: metric.bandwidth, delayUsec: metric.delay * MICROSECONDS_PER_DELAY_UNIT });

export function eigrpConfigurationOf(process: AsaEigrpProcess, ports: readonly AsaNamedPort[], settings: AsaEigrpInterfaces, running: AsaRunningRouters): EigrpConfiguration {
  return {
    enabled: true,
    asn: process.asn,
    routerId: process.routerId,
    networks: process.networks.map(({ network, mask }) => ({ prefix: network, mask })),
    passiveInterfaces: passivePorts(process, ports),
    autoSummary: process.autoSummary,
    distance: process.distance ?? EIGRP_DEFAULTS.distance,
    defaultInformation: { accepts: !process.refusedDefaults.has('in'), advertises: !process.refusedDefaults.has('out') },
    defaultMetric: seedOf(process.defaultMetric),
    redistribute: [...process.redistribute].flatMap(([from, entry]) =>
      redistributedSource(from, entry, running).map((source) => ({ ...source, metric: seedOf(entry.metric) }))),
    interfaces: ports.map(({ port }) => {
      const held = settings.get(port)?.get(process.asn);
      return {
        name: port, helloSec: held?.helloSec, holdSec: held?.holdSec, splitHorizon: held?.splitHorizon !== false,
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
    ...process.networks.map(routedNetworkLine),
    ...passiveLines(process),
    ...(process.defaultMetric === undefined ? [] : [` default-metric ${metricWords(process.defaultMetric)}`]),
    ...(process.distance === undefined ? [] : [` distance eigrp ${process.distance.internal} ${process.distance.external}`]),
    ...[...process.refusedDefaults].map((direction) => ` no default-information ${direction}`),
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
  ]);
}
