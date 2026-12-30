import { BGP_DEFAULTS, type BgpConfiguration } from '../../../routing/DynamicRoutingTypes';
import type { AsaRoutedNetwork } from './AsaEigrpState';
import { matchWords, routeMapWords, type AsaOspfMatchable } from './AsaOspfState';
import { redistributedSource, type AsaRunningRouters } from './redistributedSource';

export interface AsaBgpTimers {
  readonly keepaliveSec: number;
  readonly holdSec: number;
  readonly minHoldSec?: number;
}

export type AsaBgpFilter = 'prefix-list' | 'route-map';

export interface AsaBgpNeighbor {
  readonly remoteAs: number;
  activated: boolean;
  description?: string;
  shutdown?: true;
  fallsOver?: true;
  weight?: number;
  timers?: AsaBgpTimers;
  readonly filters: Partial<Record<`${AsaBgpFilter} ${'in' | 'out'}`, string>>;
}

export interface AsaBgpRedistribution extends AsaOspfMatchable {
  metric?: number;
}

export interface AsaBgpDistance {
  readonly external: number;
  readonly internal: number;
  readonly local: number;
}

export class AsaBgpProcess {
  routerId?: string;
  logsNeighbors = true;
  fastFallover = true;
  localPreference?: number;
  timers?: AsaBgpTimers;
  servesIpv4 = false;
  readonly neighbors = new Map<string, AsaBgpNeighbor>();
  readonly networks: AsaRoutedNetwork[] = [];
  readonly redistribute = new Map<string, AsaBgpRedistribution>();
  originatesDefault = false;
  redistributesInternal = true;
  distance?: AsaBgpDistance;

  constructor(readonly asn: number) {}
}

export function bgpConfigurationOf(process: AsaBgpProcess, running: AsaRunningRouters): BgpConfiguration {
  return {
    ...BGP_DEFAULTS,
    enabled: true,
    asn: process.asn,
    routerId: process.routerId ?? '',
    defaultLocalPreference: process.localPreference,
    fastExternalFailover: process.fastFallover,
    originatesDefault: process.originatesDefault,
    distance: process.distance,
    networks: process.networks.map(({ network, mask }) => ({ prefix: network, mask })),
    neighbours: [...process.neighbors].map(([ip, neighbor]) => {
      const timers = neighbor.timers ?? process.timers;
      return {
        ip, remoteAs: neighbor.remoteAs, activated: neighbor.activated, weight: neighbor.weight, shutdown: neighbor.shutdown === true, bfd: neighbor.fallsOver === true, description: neighbor.description,
        keepaliveSec: timers?.keepaliveSec, holdTimeSec: timers?.holdSec, minHoldTimeSec: timers?.minHoldSec,
        prefixListIn: neighbor.filters['prefix-list in'], prefixListOut: neighbor.filters['prefix-list out'],
        routeMapIn: neighbor.filters['route-map in'], routeMapOut: neighbor.filters['route-map out'],
      };
    }),
    redistribute: [...process.redistribute].flatMap(([from, entry]) =>
      redistributedSource(from, entry, running).map((source) => ({ ...source, metric: entry.metric }))),
  };
}

const timerWords = ({ keepaliveSec, holdSec, minHoldSec }: AsaBgpTimers): string => [keepaliveSec, holdSec, ...(minHoldSec === undefined ? [] : [minHoldSec])].join(' ');

function neighborLines([ip, neighbor]: readonly [string, AsaBgpNeighbor]): string[] {
  const lead = `  neighbor ${ip}`;
  return [
    `${lead} remote-as ${neighbor.remoteAs}`,
    ...(neighbor.description === undefined ? [] : [`${lead} description ${neighbor.description}`]),
    ...(neighbor.shutdown === undefined ? [] : [`${lead} shutdown`]),
    ...(neighbor.timers === undefined ? [] : [`${lead} timers ${timerWords(neighbor.timers)}`]),
    neighbor.activated ? `${lead} activate` : `  no neighbor ${ip} activate`,
    ...(neighbor.weight === undefined ? [] : [`${lead} weight ${neighbor.weight}`]),
    ...(neighbor.fallsOver === undefined ? [] : [`${lead} fall-over bfd`]),
    ...Object.entries(neighbor.filters).map(([key, name]) => `${lead} ${key.split(' ')[0]} ${name} ${key.split(' ')[1]}`),
  ];
}

function addressFamilyLines(process: AsaBgpProcess): string[] {
  const { distance } = process;
  return [
    ' address-family ipv4 unicast',
    ...[...process.neighbors].flatMap(neighborLines),
    ...process.networks.map(({ network, mask, maskTyped }) => `  network ${network}${maskTyped ? ` mask ${mask}` : ''}`),
    ...[...process.redistribute].map(([from, entry]) => [`  redistribute ${from}`, ...matchWords(entry), ...(entry.metric === undefined ? [] : [`metric ${entry.metric}`]), ...routeMapWords(entry)].join(' ')),
    ...(process.originatesDefault ? ['  default-information originate'] : []),
    ...(process.redistributesInternal ? [] : ['  no bgp redistribute-internal']),
    ...(distance === undefined ? [] : [`  distance bgp ${distance.external} ${distance.internal} ${distance.local}`]),
    '  no auto-summary',
    '  no synchronization',
    ' exit-address-family',
  ];
}

export function bgpRouterLines(process: AsaBgpProcess): string[] {
  return [
    `router bgp ${process.asn}`,
    process.logsNeighbors ? ' bgp log-neighbor-changes' : ' no bgp log-neighbor-changes',
    ...(process.routerId === undefined ? [] : [` bgp router-id ${process.routerId}`]),
    ...(process.localPreference === undefined ? [] : [` bgp default local-preference ${process.localPreference}`]),
    ...(process.fastFallover ? [] : [' no bgp fast-external-fallover']),
    ...(process.timers === undefined ? [] : [` timers bgp ${timerWords(process.timers)}`]),
    ...(process.servesIpv4 ? addressFamilyLines(process) : []),
    '!',
  ];
}
