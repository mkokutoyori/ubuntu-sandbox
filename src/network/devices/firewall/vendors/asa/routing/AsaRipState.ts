import type { RIPVersion } from '../../../../../rip/RIPEngine';
import type { NamedRouteFilter, RipConfiguration } from '../../../routing/DynamicRoutingTypes';
import { distributionLine, distributionsOf, routedNetworkLine, type AsaRouteDistribution, type AsaRoutedNetwork } from './AsaEigrpState';
import { matchWords, routeMapWords, passiveLines, passivePorts, type AsaNamedPort, type AsaOspfMatchable } from './AsaOspfState';
import { redistributedSource, type AsaRunningRouters } from './redistributedSource';

const LEAST_METRIC = 1;
const SENT_BY_DEFAULT: readonly RIPVersion[] = [1];
const ACCEPTED_BY_DEFAULT: readonly RIPVersion[] = [1, 2];

export interface AsaRipRedistribution extends AsaOspfMatchable {
  metric?: number | 'transparent';
}

export class AsaRipProcess {
  readonly networks: AsaRoutedNetwork[] = [];
  version?: RIPVersion;
  autoSummary = true;
  passiveByDefault = false;
  readonly passive = new Set<string>();
  readonly active = new Set<string>();
  originatesDefault = false;
  defaultRouteMap?: string;
  readonly distributions: AsaRouteDistribution[] = [];
  readonly redistribute = new Map<string, AsaRipRedistribution>();
}

export interface AsaRipInterface {
  send?: readonly RIPVersion[];
  receive?: readonly RIPVersion[];
  mode?: 'text' | 'md5';
  key?: { readonly id: number; readonly key: string };
}

export function ripConfigurationOf(
  process: AsaRipProcess, ports: readonly AsaNamedPort[], settings: ReadonlyMap<string, AsaRipInterface>,
  running: AsaRunningRouters, filterNamed: (acl: string) => NamedRouteFilter,
): RipConfiguration {
  const typed = process.version === undefined ? undefined : [process.version];
  return {
    enabled: true,
    version: process.version ?? 1,
    networks: process.networks.map(({ network, mask }) => ({ prefix: network, mask })),
    passiveInterfaces: passivePorts(process, ports),
    defaultInformationOriginate: process.originatesDefault,
    defaultRouteMap: process.defaultRouteMap,
    distributions: distributionsOf(process.distributions, ports, filterNamed),
    autoSummary: process.autoSummary,
    addsHopOnReceipt: false,
    interfaces: ports.map(({ port }) => {
      const held = settings.get(port);
      return {
        name: port,
        sendVersion: held?.send ?? typed ?? SENT_BY_DEFAULT,
        receiveVersion: held?.receive ?? typed ?? ACCEPTED_BY_DEFAULT,
        ...(held?.key === undefined ? {} : { authMode: held.mode ?? 'text', authKey: held.key }),
      };
    }),
    redistribute: [...process.redistribute].flatMap(([from, entry]) => redistributedSource(from, entry, running).map((source) => ({
      ...source,
      metric: typeof entry.metric === 'number' ? Math.max(entry.metric, LEAST_METRIC) : LEAST_METRIC,
      keepsMetric: entry.metric === 'transparent',
    }))),
  };
}

const metricWords = (metric: AsaRipRedistribution['metric']): readonly string[] => {
  if (metric === undefined) return [];
  return metric === 'transparent' ? ['metric transparent'] : [`metric ${metric}`];
};

export function ripRouterLines(process: AsaRipProcess): string[] {
  return [
    'router rip',
    ...process.networks.map(routedNetworkLine),
    ...passiveLines(process),
    ...[...process.redistribute].map(([from, entry]) => [` redistribute ${from}`, ...matchWords(entry), ...metricWords(entry.metric), ...routeMapWords(entry)].join(' ')),
    ...(process.originatesDefault ? [` default-information originate${process.defaultRouteMap === undefined ? '' : ` route-map ${process.defaultRouteMap}`}`] : []),
    ...process.distributions.map(distributionLine),
    ...(process.version === undefined ? [] : [` version ${process.version}`]),
    ...(process.autoSummary ? [] : [' no auto-summary']),
    '!',
  ];
}

export function ripInterfaceLines(settings: AsaRipInterface | undefined): string[] {
  if (settings === undefined) return [];
  return [
    ...(settings.send === undefined ? [] : [` rip send version ${settings.send.join(' ')}`]),
    ...(settings.receive === undefined ? [] : [` rip receive version ${settings.receive.join(' ')}`]),
    ...(settings.mode === undefined ? [] : [` rip authentication mode ${settings.mode}`]),
    ...(settings.key === undefined ? [] : [` rip authentication key ${settings.key.key} key_id ${settings.key.id}`]),
  ];
}
