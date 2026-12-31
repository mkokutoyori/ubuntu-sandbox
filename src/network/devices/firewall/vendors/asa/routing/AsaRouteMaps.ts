import { SubnetMask } from '@/network/core/types';
import type { RoutePolicyApply, RoutePolicyRouteInput, RoutePolicyStore } from '../../../../router/policy/RoutePolicy';
import type { IpPrefixListStore } from '../../../../router/policy/IpPrefixList';
import { communityTyped } from './AsaBgpLists';
import { MICROSECONDS_PER_DELAY_UNIT } from './AsaEigrpState';

export type AsaRouteMapAction = 'permit' | 'deny';

export interface AsaVerifiedHop { readonly address: string; readonly sequence: number; readonly track: number }

export interface AsaRouteMapMatch {
  accessLists: string[];
  prefixLists: string[];
  nextHopLists: string[];
  nextHopPrefixLists: string[];
  ipv6AccessLists: string[];
  ipv6PrefixLists: string[];
  ports: string[];
  metric?: number;
  routeTypes: string[];
  asPathLists: string[];
  communityLists: string[];
  exactCommunities: boolean;
}

export type AsaRouteOrigin = { readonly code: 'igp' | 'egp' | 'incomplete'; readonly asn?: number };

export interface AsaRouteMapSet {
  communities?: { readonly typed: readonly string[]; readonly additive: boolean };
  origin?: AsaRouteOrigin;
  nextHops: string[];
  ipv6NextHops: string[];
  peerNextHop: boolean;
  verified: AsaVerifiedHop[];
  recursive?: string;
  ports: string[];
  discards: boolean;
  adaptive: string[];
  defaultHops: string[];
  discardsUnrouted: boolean;
  dontFragment?: boolean;
  dscp?: string;
  metric?: readonly number[];
  metricType?: 'type-1' | 'type-2';
  localPreference?: number;
  weight?: number;
  prepend: number[];
}

export interface AsaRouteMapClause {
  readonly sequence: number;
  readonly action: AsaRouteMapAction;
  readonly match: AsaRouteMapMatch;
  readonly set: AsaRouteMapSet;
}

export interface RouteMapWorld {
  readonly addressPasses: (acl: string, address: string, mask: string) => boolean;
  readonly ipv6AddressPasses: (acl: string, address: string) => boolean;
  readonly prefixLists: () => IpPrefixListStore;
  readonly nameOf: (port: string) => string | undefined;
  readonly asPathPasses: (list: string, asPath: readonly number[]) => boolean;
  readonly communitiesPass: (list: string, communities: readonly string[], exact: boolean) => boolean;
}

const HOST_MASK = '255.255.255.255';
const HOST_LENGTH = 32;
const EIGRP_WORDS = 5;

const ROUTE_TYPES: Readonly<Record<string, readonly string[]>> = {
  internal: ['intra-area', 'inter-area', 'internal'],
  external: ['external-type1', 'external-type2', 'external'],
  'external type-1': ['external-type1'],
  'external type-2': ['external-type2'],
  'nssa-external': ['nssa-external-type1', 'nssa-external-type2'],
  'nssa-external type-1': ['nssa-external-type1'],
  'nssa-external type-2': ['nssa-external-type2'],
  local: ['local'],
};

const isIpv6 = (address: string): boolean => address.includes(':');

const emptyClause = (sequence: number, action: AsaRouteMapAction): AsaRouteMapClause => ({
  sequence, action,
  match: { accessLists: [], prefixLists: [], nextHopLists: [], nextHopPrefixLists: [], ipv6AccessLists: [], ipv6PrefixLists: [], ports: [], routeTypes: [], asPathLists: [], communityLists: [], exactCommunities: false },
  set: { nextHops: [], ipv6NextHops: [], peerNextHop: false, verified: [], ports: [], discards: false, adaptive: [], defaultHops: [], discardsUnrouted: false, prepend: [] },
});

export const matchesOnlyPackets = ({ match }: AsaRouteMapClause): boolean => match.prefixLists.length + match.nextHopLists.length + match.nextHopPrefixLists.length
  + match.ipv6AccessLists.length + match.ipv6PrefixLists.length + match.ports.length + match.routeTypes.length + match.asPathLists.length + match.communityLists.length === 0 && match.metric === undefined;

export class AsaRouteMaps {
  private readonly maps = new Map<string, AsaRouteMapClause[]>();

  constructor(private readonly world: RouteMapWorld) {}

  names(): readonly string[] { return [...this.maps.keys()]; }

  clauses(name: string): readonly AsaRouteMapClause[] | undefined { return this.maps.get(name); }

  ensure(name: string, action: AsaRouteMapAction, sequence: number): AsaRouteMapClause {
    const clauses = this.maps.get(name) ?? [];
    const at = clauses.findIndex((clause) => clause.sequence === sequence);
    if (at >= 0 && clauses[at].action === action) return clauses[at];
    const clause = at < 0 ? emptyClause(sequence, action) : { ...clauses[at], action };
    if (at < 0) clauses.push(clause);
    else clauses[at] = clause;
    this.maps.set(name, clauses.sort((left, right) => left.sequence - right.sequence));
    return clause;
  }

  remove(name: string, sequence: number | undefined): boolean {
    const clauses = this.maps.get(name);
    const kept = sequence === undefined ? [] : clauses?.filter((clause) => clause.sequence !== sequence);
    if (clauses === undefined || kept!.length === clauses.length) return false;
    if (kept!.length === 0) this.maps.delete(name);
    else this.maps.set(name, kept!);
    return true;
  }

  clear(): void { this.maps.clear(); }

  accessListsUsed(): readonly string[] {
    return [...this.maps.values()].flat().flatMap(({ match }) => [...match.accessLists, ...match.nextHopLists, ...match.ipv6AccessLists]);
  }

  install(store: RoutePolicyStore): void {
    for (const held of store.list()) store.remove(held.name);
    for (const [name, clauses] of this.maps) {
      const policy = store.upsert(name);
      for (const clause of clauses) {
        const node = policy.upsertNode(clause.sequence, clause.action);
        node.ifMatch({ criteria: this.criteria(clause.match) });
        node.applySet(this.applied(clause.set));
      }
    }
  }

  private criteria(match: AsaRouteMapMatch): ReadonlyArray<(route: RoutePolicyRouteInput) => boolean> {
    const lists = this.world.prefixLists;
    const passes = (names: readonly string[], address: string, length: number, family: 'ipv4' | 'ipv6' = 'ipv4'): boolean => names.some((name) => lists().get(name, family)?.evaluate(address, length) === 'permit');
    const maskOf = (length: number): string => SubnetMask.fromCIDR(length).toString();
    return [
      (route) => match.accessLists.length + match.prefixLists.length === 0
        || (!isIpv6(route.network) && (match.accessLists.some((acl) => this.world.addressPasses(acl, route.network, maskOf(route.prefixLength))) || passes(match.prefixLists, route.network, route.prefixLength))),
      ({ network, prefixLength }) => match.ipv6AccessLists.length + match.ipv6PrefixLists.length === 0
        || (isIpv6(network) && (match.ipv6AccessLists.some((acl) => this.world.ipv6AddressPasses(acl, network)) || passes(match.ipv6PrefixLists, network, prefixLength, 'ipv6'))),
      ({ nextHop }) => match.nextHopLists.length + match.nextHopPrefixLists.length === 0
        || (nextHop !== undefined && !isIpv6(nextHop) && (match.nextHopLists.some((acl) => this.world.addressPasses(acl, nextHop, HOST_MASK)) || passes(match.nextHopPrefixLists, nextHop, HOST_LENGTH))),
      ({ iface }) => match.ports.length === 0 || (iface !== undefined && match.ports.includes(iface)),
      ({ metric }) => match.metric === undefined || metric === match.metric,
      ({ asPath }) => match.asPathLists.length === 0 || (asPath !== undefined && match.asPathLists.some((list) => this.world.asPathPasses(list, asPath))),
      ({ communities }) => match.communityLists.length === 0 || match.communityLists.some((list) => this.world.communitiesPass(list, communities ?? [], match.exactCommunities)),
      ({ routeType }) => match.routeTypes.length === 0 || match.routeTypes.some((type) => ROUTE_TYPES[type].includes(routeType ?? '')),
    ];
  }

  private applied(set: AsaRouteMapSet): RoutePolicyApply {
    const [first, delay] = set.metric ?? [];
    return {
      ...(set.metric === undefined ? {} : set.metric.length === EIGRP_WORDS
        ? { eigrpMetric: { bandwidthKbps: first, delayUsec: delay * MICROSECONDS_PER_DELAY_UNIT } } : { cost: first }),
      ...(set.metricType === undefined ? {} : { metricType: set.metricType }),
      ...(set.localPreference === undefined ? {} : { localPreference: set.localPreference }),
      ...(set.weight === undefined ? {} : { weight: set.weight }),
      ...(set.origin === undefined ? {} : { origin: set.origin.code }),
      ...(set.communities === undefined ? {} : { communities: set.communities.typed.map((word) => communityTyped(word) ?? word), communityAdditive: set.communities.additive }),
      ...(set.nextHops.length === 0 ? {} : { ipNextHop: set.nextHops[0] }), ...(set.ipv6NextHops.length === 0 ? {} : { ipv6NextHop: set.ipv6NextHops[0] }), ...(set.peerNextHop ? { nextHopIsPeer: true } : {}),
      ...(set.prepend.length === 0 ? {} : { asPathEdit: { action: 'prepend' as const, asns: set.prepend } }),
    };
  }

  matchLines({ match }: AsaRouteMapClause): string[] {
    const listed = (words: string, names: readonly string[]): string[] => (names.length === 0 ? [] : [`${words} ${names.join(' ')}`]);
    return [
      ...listed('as-path', match.asPathLists), ...listed('community', [...match.communityLists, ...(match.exactCommunities ? ['exact'] : [])]),
      ...listed('ip address', match.accessLists), ...listed('ip address prefix-list', match.prefixLists),
      ...listed('ip next-hop', match.nextHopLists), ...listed('ip next-hop prefix-list', match.nextHopPrefixLists),
      ...listed('ipv6 address', match.ipv6AccessLists), ...listed('ipv6 address prefix-list', match.ipv6PrefixLists),
      ...listed('interface', this.named(match.ports)), ...(match.metric === undefined ? [] : [`metric ${match.metric}`]), ...match.routeTypes.map((type) => `route-type ${type}`),
    ];
  }

  setLines({ set }: AsaRouteMapClause): string[] {
    const listed = (words: string, values: readonly (string | number)[]): string[] => (values.length === 0 ? [] : [`${words} ${values.join(' ')}`]);
    const given = (words: string, value: string | number | undefined): string[] => (value === undefined ? [] : [`${words} ${value}`]);
    return [
      ...listed('metric', set.metric ?? []), ...given('metric-type', set.metricType), ...given('local-preference', set.localPreference), ...given('weight', set.weight),
      ...given('origin', set.origin === undefined ? undefined : `${set.origin.code}${set.origin.asn === undefined ? '' : ` ${set.origin.asn}`}`),
      ...given('community', set.communities === undefined ? undefined : [...(set.communities.typed.length === 0 ? ['none'] : set.communities.typed), ...(set.communities.additive ? ['additive'] : [])].join(' ')),
      ...listed('as-path prepend', set.prepend), ...listed('ip next-hop', [...set.nextHops, ...(set.peerNextHop ? ['peer-address'] : [])]), ...listed('ipv6 next-hop', set.ipv6NextHops),
      ...set.verified.map(({ address, sequence, track }) => `ip next-hop verify-availability ${address} ${sequence} track ${track}`),
      ...given('ip next-hop recursive', set.recursive), ...listed('interface', [...this.named(set.ports), ...(set.discards ? ['Null0'] : [])]),
      ...listed('adaptive-interface cost', this.named(set.adaptive)), ...listed('ip default next-hop', set.defaultHops), ...(set.discardsUnrouted ? ['default interface Null0'] : []),
      ...given('ip df', set.dontFragment === undefined ? undefined : Number(set.dontFragment)), ...given('ip dscp', set.dscp),
    ];
  }

  private named(ports: readonly string[]): string[] { return ports.flatMap((port) => this.world.nameOf(port) ?? []); }

  lines(): string[] {
    return [...this.maps].flatMap(([name, clauses]) => clauses.flatMap((clause) => [
      `route-map ${name} ${clause.action} ${clause.sequence}`, ...this.matchLines(clause).map((line) => ` match ${line}`), ...this.setLines(clause).map((line) => ` set ${line}`),
    ])).concat(this.maps.size === 0 ? [] : ['!']);
  }
}
