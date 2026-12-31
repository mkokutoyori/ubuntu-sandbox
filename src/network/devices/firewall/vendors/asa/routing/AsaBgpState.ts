import type { BgpPrefixLimit } from '@/network/bgp/BGPEngine';
import { BGP_DEFAULTS, type BgpAggregation, type BgpAggregationSettings, type BgpConfiguration, type BgpIpv6Aggregation, type NamedRouteFilter } from '../../../routing/DynamicRoutingTypes';
import type { AsaRoutedNetwork } from './AsaEigrpState';
import type { BgpConnectionMode, BgpLocalAs } from '@/network/bgp/neighborOptions';
import { BGP_GRACEFUL_RESTART_DEFAULTS } from '@/network/bgp/BGPEngine';
import { matchWords, routeMapWords, routeTypesMatched, type AsaOspfMatchable } from './AsaOspfState';
import { redistributedSource, type AsaRunningRouters } from './redistributedSource';

const LONGEST_MULTIHOP = 255;

export interface AsaBgpTimers {
  readonly keepaliveSec: number;
  readonly holdSec: number;
  readonly minHoldSec?: number;
}

export type AsaBgpFilter = 'prefix-list' | 'route-map' | 'filter-list' | 'distribute-list';

export interface AsaBgpPrefixLimit extends BgpPrefixLimit {
  readonly threshold?: number;
}

export interface AsaBgpDistribution {
  readonly acl?: string;
  readonly prefixList?: string;
  readonly direction: 'in' | 'out';
  readonly source?: string;
}

export type AsaBgpSelection = 'alwaysCompareMed' | 'missingMedIsWorst' | 'comparesRouterId' | 'deterministicMed';

export interface AsaBgpLocalAs { readonly asn: number; readonly how: '' | 'no-prepend' | 'no-prepend replace-as' | 'no-prepend replace-as dual-as' }

export interface AsaBgpConditional { readonly advertiseMap: string; readonly kind: 'exist-map' | 'non-exist-map'; readonly watchedMap: string; readonly checksAllPaths: boolean }

export interface AsaBgpNeighbor {
  readonly remoteAs: number;
  activated: boolean;
  description?: string;
  shutdown?: true;
  fallsOver?: true;
  weight?: number;
  timers?: AsaBgpTimers;
  password?: string;
  nextHopSelf?: true;
  multihop?: number | true;
  prefixLimit?: AsaBgpPrefixLimit;
  originatesDefault?: { readonly routeMap?: string };
  sendsCommunities?: true;
  hidesPrivateAs?: 'all' | 'all replace-as' | '';
  localAs?: AsaBgpLocalAs;
  conditional?: AsaBgpConditional;
  advertisementInterval?: number;
  ignoresAttachment?: true;
  securityHops?: number;
  connectionMode?: BgpConnectionMode;
  ignoresPathMtu?: true;
  version?: 4;
  gracefulRestart?: 'enabled' | 'disabled';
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

export class AsaBgpIpv6Family {
  readonly neighbors = new Map<string, AsaBgpNeighbor>();
  readonly networks: { readonly network: string; readonly prefixLength: number; readonly routeMap?: string }[] = [];
  readonly aggregates: BgpIpv6Aggregation[] = [];
  readonly redistribute = new Map<string, AsaBgpRedistribution>();
}

export class AsaBgpProcess {
  ipv6?: AsaBgpIpv6Family;
  routerId?: string;
  logsNeighbors = true;
  fastFallover = true;
  gracefulRestart?: { restartSec?: number; stalePathSec?: number };
  localPreference?: number;
  timers?: AsaBgpTimers;
  servesIpv4 = false;
  readonly neighbors = new Map<string, AsaBgpNeighbor>();
  readonly networks: AsaRoutedNetwork[] = [];
  readonly networkMaps = new Map<string, string>();
  readonly aggregates: BgpAggregation[] = [];
  readonly distributions: AsaBgpDistribution[] = [];
  readonly selection = new Set<AsaBgpSelection>();
  enforcesFirstAs = true;
  longestAsPath?: number;
  readonly redistribute = new Map<string, AsaBgpRedistribution>();
  originatesDefault = false;
  redistributesInternal = true;
  distance?: AsaBgpDistance;

  constructor(readonly asn: number) {}
}

export const networkKey = ({ network, mask }: Pick<AsaRoutedNetwork, 'network' | 'mask'>): string => `${network} ${mask}`;

interface AsaRouteFilters {
  readonly byAccessList: (name: string) => NamedRouteFilter;
  readonly byPrefixList: (name: string) => NamedRouteFilter;
}

const HIDDEN_AS: Readonly<Record<NonNullable<AsaBgpNeighbor['hidesPrivateAs']>, 'removed' | 'replaced'>> = { '': 'removed', all: 'removed', 'all replace-as': 'replaced' };

export function bgpAccessLists({ distributions, neighbors }: AsaBgpProcess): readonly string[] {
  return [...distributions.map(({ acl }) => acl), ...[...neighbors.values()].flatMap(({ filters }) => [filters['distribute-list in'], filters['distribute-list out']])]
    .filter((acl): acl is string => acl !== undefined);
}

const EXTERNAL_ADVERTISEMENT_SEC = 30;

function localAsOf({ localAs }: AsaBgpNeighbor): BgpLocalAs | undefined {
  if (localAs === undefined) return undefined;
  const { asn, how } = localAs;
  return { asn, prependsInbound: how === '', replacesOwn: how.includes('replace-as'), alsoOwn: how.includes('dual-as') };
}

const requiresAttachment = ({ multihop, securityHops, ignoresAttachment }: AsaBgpNeighbor): boolean =>
  ignoresAttachment !== true && (multihop === undefined || multihop === 1) && (securityHops === undefined || securityHops === 1);

export const advertisementIntervalOf = ({ advertisementInterval, remoteAs }: AsaBgpNeighbor, asn: number): number => advertisementInterval ?? (remoteAs === asn ? 0 : EXTERNAL_ADVERTISEMENT_SEC);

const REFERENCE_TIMERS: AsaBgpTimers = { keepaliveSec: 60, holdSec: 180 };

export function bgpConfigurationOf(process: AsaBgpProcess, running: AsaRunningRouters, filters: AsaRouteFilters): BgpConfiguration {
  const distribution = (direction: 'in' | 'out', source?: string): NamedRouteFilter | undefined => {
    const held = process.distributions.find((each) => each.direction === direction && each.source === source);
    if (held === undefined) return undefined;
    return held.prefixList === undefined ? filters.byAccessList(held.acl!) : filters.byPrefixList(held.prefixList);
  };
  const filtered = (acl: string | undefined): NamedRouteFilter | undefined => (acl === undefined ? undefined : filters.byAccessList(acl));
  return {
    ...BGP_DEFAULTS,
    enabled: true,
    asn: process.asn,
    routerId: process.routerId ?? '',
    defaultLocalPreference: process.localPreference,
    fastExternalFailover: process.fastFallover,
    ...(process.gracefulRestart === undefined ? {} : { gracefulRestart: {
      ...BGP_GRACEFUL_RESTART_DEFAULTS, ...(process.gracefulRestart.restartSec === undefined ? {} : { restartTimeSec: process.gracefulRestart.restartSec }),
      ...(process.gracefulRestart.stalePathSec === undefined ? {} : { stalePathTimeSec: process.gracefulRestart.stalePathSec }),
    } }),
    originatesDefault: process.originatesDefault,
    distance: process.distance,
    networks: process.networks.map(({ network, mask }) => ({ prefix: network, mask, routeMap: process.networkMaps.get(networkKey({ network, mask })) })),
    aggregates: process.aggregates,
    bestPath: {
      alwaysCompareMed: process.selection.has('alwaysCompareMed'), missingMedIsWorst: process.selection.has('missingMedIsWorst'),
      deterministicMed: process.selection.has('deterministicMed'), prefersOldestExternal: !process.selection.has('comparesRouterId'),
    },
    enforcesFirstAs: process.enforcesFirstAs,
    longestAsPath: process.longestAsPath,
    honoursNextHop: true,
    distributeIn: distribution('in'),
    distributeOut: distribution('out'),
    ipv6: process.ipv6 === undefined ? undefined : {
      networks: process.ipv6.networks,
      aggregates: process.ipv6.aggregates,
      redistribute: [...process.ipv6.redistribute].map(([from, entry]) => {
        const [source, instance] = from.split(' ');
        return { source, metric: entry.metric, routeMap: entry.routeMap, ...(instance === undefined ? {} : { processId: Number(instance), match: routeTypesMatched(entry) }) };
      }),
    },
    neighbours: [...process.neighbors, ...process.ipv6?.neighbors ?? []].map(([ip, neighbor]) => {
      const timers = neighbor.timers ?? process.timers ?? REFERENCE_TIMERS;
      return {
        ip, ipv6: ip.includes(':') ? true : undefined, remoteAs: neighbor.remoteAs, activated: neighbor.activated, weight: neighbor.weight, shutdown: neighbor.shutdown === true, bfd: neighbor.fallsOver === true, description: neighbor.description,
        keepaliveSec: timers.keepaliveSec, holdTimeSec: timers.holdSec, minHoldTimeSec: timers.minHoldSec,
        prefixListIn: neighbor.filters['prefix-list in'], prefixListOut: neighbor.filters['prefix-list out'],
        asPathListIn: neighbor.filters['filter-list in'], asPathListOut: neighbor.filters['filter-list out'],
        distributeIn: filtered(neighbor.filters['distribute-list in']), distributeOut: filtered(neighbor.filters['distribute-list out']),
        password: neighbor.password, nextHopSelf: neighbor.nextHopSelf === true, connectedOnly: requiresAttachment(neighbor),
        advertisementIntervalSec: advertisementIntervalOf(neighbor, process.asn), localAs: localAsOf(neighbor), securityHops: neighbor.securityHops, connectionMode: neighbor.connectionMode,
        discoversPathMtu: neighbor.ignoresPathMtu !== true, gracefulRestart: neighbor.gracefulRestart === undefined ? undefined : neighbor.gracefulRestart === 'enabled',
        conditional: neighbor.conditional === undefined ? undefined : {
          advertiseMap: neighbor.conditional.advertiseMap, watchedMap: neighbor.conditional.watchedMap, whenMissing: neighbor.conditional.kind === 'non-exist-map', everyPath: neighbor.conditional.checksAllPaths,
        },
        hopLimit: neighbor.multihop === undefined ? undefined : neighbor.multihop === true ? LONGEST_MULTIHOP : neighbor.multihop,
        prefixLimit: neighbor.prefixLimit, originatesDefault: neighbor.originatesDefault, sendsCommunities: neighbor.sendsCommunities === true,
        hidesPrivateAs: neighbor.hidesPrivateAs === undefined ? undefined : HIDDEN_AS[neighbor.hidesPrivateAs],
        routeMapIn: neighbor.filters['route-map in'], routeMapOut: neighbor.filters['route-map out'],
      };
    }),
    redistribute: [...process.redistribute].flatMap(([from, entry]) =>
      redistributedSource(from, entry, running).map((source) => ({ ...source, metric: entry.metric, distributeOut: distribution('out', from) }))),
  };
}

const timerWords = ({ keepaliveSec, holdSec, minHoldSec }: AsaBgpTimers): string => [keepaliveSec, holdSec, ...(minHoldSec === undefined ? [] : [minHoldSec])].join(' ');

const prefixLimitWords = ({ maximum, threshold, restartMin, warningOnly }: AsaBgpPrefixLimit): string => [
  maximum, ...(threshold === undefined ? [] : [threshold]), ...(restartMin === undefined ? [] : [`restart ${restartMin}`]), ...(warningOnly ? ['warning-only'] : []),
].join(' ');

const aggregateWords = (destination: string, aggregate: BgpAggregationSettings): string => [
  destination, ...(aggregate.asSet ? ['as-set'] : []), ...(aggregate.summaryOnly ? ['summary-only'] : []),
  ...(aggregate.suppressMap === undefined ? [] : [`suppress-map ${aggregate.suppressMap}`]), ...(aggregate.advertiseMap === undefined ? [] : [`advertise-map ${aggregate.advertiseMap}`]),
  ...(aggregate.attributeMap === undefined ? [] : [`attribute-map ${aggregate.attributeMap}`]),
].join(' ');

const distributionWords = ({ acl, prefixList, direction, source }: AsaBgpDistribution): string =>
  `${acl ?? `prefix ${prefixList}`} ${direction}${source === undefined ? '' : ` ${source}`}`;

const SELECTION_LINES: Readonly<Record<AsaBgpSelection, string>> = {
  alwaysCompareMed: ' bgp always-compare-med', deterministicMed: ' bgp deterministic-med', comparesRouterId: ' bgp bestpath compare-routerid', missingMedIsWorst: ' bgp bestpath med missing-as-worst',
};

function neighborLines([ip, neighbor]: readonly [string, AsaBgpNeighbor]): string[] {
  const lead = `  neighbor ${ip}`;
  return [
    `${lead} remote-as ${neighbor.remoteAs}`,
    ...(neighbor.description === undefined ? [] : [`${lead} description ${neighbor.description}`]),
    ...(neighbor.shutdown === undefined ? [] : [`${lead} shutdown`]),
    ...(neighbor.timers === undefined ? [] : [`${lead} timers ${timerWords(neighbor.timers)}`]),
    neighbor.activated ? `${lead} activate` : `  no neighbor ${ip} activate`,
    ...(neighbor.password === undefined ? [] : [`${lead} password ${neighbor.password}`]),
    ...(neighbor.multihop === undefined ? [] : [`${lead} ebgp-multihop${neighbor.multihop === true ? '' : ` ${neighbor.multihop}`}`]),
    ...(neighbor.nextHopSelf === undefined ? [] : [`${lead} next-hop-self`]),
    ...(neighbor.sendsCommunities === undefined ? [] : [`${lead} send-community`]),
    ...(neighbor.originatesDefault === undefined ? [] : [`${lead} default-originate${neighbor.originatesDefault.routeMap === undefined ? '' : ` route-map ${neighbor.originatesDefault.routeMap}`}`]),
    ...(neighbor.hidesPrivateAs === undefined ? [] : [`${lead} remove-private-as${neighbor.hidesPrivateAs === '' ? '' : ` ${neighbor.hidesPrivateAs}`}`]),
    ...(neighbor.prefixLimit === undefined ? [] : [`${lead} maximum-prefix ${prefixLimitWords(neighbor.prefixLimit)}`]),
    ...(neighbor.weight === undefined ? [] : [`${lead} weight ${neighbor.weight}`]),
    ...(neighbor.localAs === undefined ? [] : [`${lead} local-as ${neighbor.localAs.asn}${neighbor.localAs.how === '' ? '' : ` ${neighbor.localAs.how}`}`]),
    ...(neighbor.conditional === undefined ? [] : [`${lead} advertise-map ${neighbor.conditional.advertiseMap} ${neighbor.conditional.kind} ${neighbor.conditional.watchedMap}${neighbor.conditional.checksAllPaths ? ' check-all-paths' : ''}`]),
    ...(neighbor.advertisementInterval === undefined ? [] : [`${lead} advertisement-interval ${neighbor.advertisementInterval}`]),
    ...(neighbor.ignoresAttachment === undefined ? [] : [`${lead} disable-connected-check`]),
    ...(neighbor.securityHops === undefined ? [] : [`${lead} ttl-security hops ${neighbor.securityHops}`]),
    ...(neighbor.connectionMode === undefined ? [] : [`${lead} transport connection-mode ${neighbor.connectionMode}`]),
    ...(neighbor.ignoresPathMtu === undefined ? [] : [`${lead} transport path-mtu-discovery disable`]),
    ...(neighbor.version === undefined ? [] : [`${lead} version ${neighbor.version}`]),
    ...(neighbor.gracefulRestart === undefined ? [] : [`${lead} ha-mode graceful-restart${neighbor.gracefulRestart === 'disabled' ? ' disable' : ''}`]),
    ...(neighbor.fallsOver === undefined ? [] : [`${lead} fall-over bfd`]),
    ...Object.entries(neighbor.filters).map(([key, name]) => `${lead} ${key.split(' ')[0]} ${name} ${key.split(' ')[1]}`),
  ];
}

function addressFamilyLines(process: AsaBgpProcess): string[] {
  const { distance } = process;
  return [
    ' address-family ipv4 unicast',
    ...[...process.neighbors].flatMap(neighborLines),
    ...process.networks.map(({ network, mask, maskTyped }) => {
      const map = process.networkMaps.get(networkKey({ network, mask }));
      return `  network ${network}${maskTyped ? ` mask ${mask}` : ''}${map === undefined ? '' : ` route-map ${map}`}`;
    }),
    ...process.aggregates.map((aggregate) => `  aggregate-address ${aggregateWords(`${aggregate.prefix} ${aggregate.mask}`, aggregate)}`),
    ...process.distributions.map((distribution) => `  distribute-list ${distributionWords(distribution)}`),
    ...[...process.redistribute].map(redistributionLine),
    ...(process.originatesDefault ? ['  default-information originate'] : []),
    ...(process.redistributesInternal ? [] : ['  no bgp redistribute-internal']),
    ...(distance === undefined ? [] : [`  distance bgp ${distance.external} ${distance.internal} ${distance.local}`]),
    '  no auto-summary',
    '  no synchronization',
    ' exit-address-family',
  ];
}

function ipv6FamilyLines({ neighbors, networks, aggregates, redistribute }: AsaBgpIpv6Family): string[] {
  return [
    ' address-family ipv6 unicast',
    ...[...neighbors].flatMap(neighborLines),
    ...networks.map(({ network, prefixLength, routeMap }) => `  network ${network}/${prefixLength}${routeMap === undefined ? '' : ` route-map ${routeMap}`}`),
    ...aggregates.map((aggregate) => `  aggregate-address ${aggregateWords(`${aggregate.network}/${aggregate.prefixLength}`, aggregate)}`),
    ...[...redistribute].map(redistributionLine),
    ' exit-address-family',
  ];
}

const redistributionLine = ([from, entry]: readonly [string, AsaBgpRedistribution]): string =>
  [`  redistribute ${from}`, ...matchWords(entry), ...(entry.metric === undefined ? [] : [`metric ${entry.metric}`]), ...routeMapWords(entry)].join(' ');

function gracefulRestartLines({ gracefulRestart }: AsaBgpProcess): string[] {
  if (gracefulRestart === undefined) return [];
  const { restartSec, stalePathSec } = gracefulRestart;
  return [
    ' bgp graceful-restart', ...(restartSec === undefined ? [] : [` bgp graceful-restart restart-time ${restartSec}`]), ...(stalePathSec === undefined ? [] : [` bgp graceful-restart stalepath-time ${stalePathSec}`]),
  ];
}

export function bgpRouterLines(process: AsaBgpProcess): string[] {
  return [
    `router bgp ${process.asn}`,
    process.logsNeighbors ? ' bgp log-neighbor-changes' : ' no bgp log-neighbor-changes',
    ...(process.routerId === undefined ? [] : [` bgp router-id ${process.routerId}`]),
    ...(process.localPreference === undefined ? [] : [` bgp default local-preference ${process.localPreference}`]),
    ...[...process.selection].map((option) => SELECTION_LINES[option]),
    ...(process.enforcesFirstAs ? [] : [' no bgp enforce-first-as']),
    ...(process.longestAsPath === undefined ? [] : [` bgp maxas-limit ${process.longestAsPath}`]),
    ...(process.fastFallover ? [] : [' no bgp fast-external-fallover']),
    ...gracefulRestartLines(process),
    ...(process.timers === undefined ? [] : [` timers bgp ${timerWords(process.timers)}`]),
    ...(process.servesIpv4 ? addressFamilyLines(process) : []),
    ...(process.ipv6 === undefined ? [] : ipv6FamilyLines(process.ipv6)),
    '!',
  ];
}
