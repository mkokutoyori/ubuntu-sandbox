import { SubnetMask } from '@/network/core/types';
import { classfulMask, networkAddress, uint32ToIp } from '@/network/core/ip';
import {
  BGP_REDISTRIBUTED_SOURCES, type BGPConfig, type BgpConfederation, type BgpDampening, type BgpGracefulRestart, type BgpNeighborCfg, type BgpNetworkStmt, type BgpPathTest, type BgpRedistribution, type BgpRouteDecision,
  BGP_GRACEFUL_RESTART_DEFAULTS,
} from '@/network/bgp/BGPEngine';
import type { BgpAggregate } from '@/network/bgp/aggregation';
import { composeBgpPolicy, type BgpRouteJudge } from '@/network/bgp/neighborPolicy';
import type { BgpNeighbor, BgpProcess, RedistributeSource } from '../../inspection/config/RoutingConfigRepository';
import type { RouteEntry } from '../../Router';
import type { IosRoutePolicies } from '../policy/iosRoutePolicies';
import { isRouteOfType, type RoutePolicyApply, type RoutePolicyRouteInput } from '../policy/RoutePolicy';

export interface IosBgpWorld {
  readonly policies: IosRoutePolicies;
  readonly routes: () => readonly RouteEntry[];
}

const DIRECTED: readonly string[] = ['route-map', 'prefix-list', 'distribute-list', 'filter-list'];
const LONGEST_MULTIHOP = 255;
const DIRECTLY_CONNECTED_TTL = 1;
const OWN_AS_ALLOWED = 3;
const DEFAULT_LENGTH = 0;
const DAMPENING = { halfLifeMin: 15, reuse: 750, suppress: 2000, maxPerHalfLife: 4 } as const;

const wordsOf = (line: string): string[] => line.trim().split(/\s+/).filter(Boolean);

function settingKey([keyword, ...values]: readonly string[]): string {
  if (keyword === 'transport') return `${keyword} ${values[0]}`;
  return DIRECTED.includes(keyword) ? `${keyword} ${(values.at(-1) ?? '').toLowerCase()}` : keyword;
}

export function neighborSettingKey(line: string): string { return settingKey(wordsOf(line).slice(2)); }

export function removesNeighborSetting(typed: readonly string[], line: string): boolean {
  const held = neighborSettingKey(line);
  const [keyword] = typed;
  if (!DIRECTED.includes(keyword)) return held.split(' ')[0] === keyword;
  return typed.length < 2 ? held.startsWith(`${keyword} `) : held === settingKey(typed);
}

export function decisionOfApply(apply: RoutePolicyApply): BgpRouteDecision {
  return {
    localPref: apply.localPreference, weight: apply.weight, med: apply.cost, origin: apply.origin, nextHop: apply.ipNextHop, nextHopIsPeer: apply.nextHopIsPeer,
    communities: apply.communities, communityAdditive: apply.communityAdditive, asPathEdit: apply.asPathEdit,
  };
}

export class IosBgpProjection {
  constructor(private readonly world: IosBgpWorld) {}

  neighbor(process: BgpProcess, neighbor: BgpNeighbor): Partial<BgpNeighborCfg> {
    const group = neighbor.peerGroup === undefined ? undefined : process.peerGroups.get(neighbor.peerGroup);
    const held = new Map([...group?.attrs ?? [], ...neighbor.attrs].map((line) => [neighborSettingKey(line), wordsOf(line).slice(3)]));
    const has = (key: string): boolean => held.has(key);
    const first = (key: string): string | undefined => held.get(key)?.[0];
    const whole = (key: string): number | undefined => (first(key) === undefined ? undefined : Number(first(key)));
    const timers = held.get('timers')?.map(Number) ?? this.processTimers(process);
    const securityHops = held.get('ttl-security')?.[1];
    return {
      inboundPolicy: this.policy(held, 'in'), outboundPolicy: this.policy(held, 'out'),
      keepaliveSec: timers?.[0], holdTimeSec: timers?.[1], minHoldTimeSec: timers?.[2],
      sendsCommunities: has('send-community') && first('send-community') !== 'extended',
      keepsReceived: has('soft-reconfiguration'), hidesPrivateAs: has('remove-private-as') ? 'removed' : undefined,
      advertisementIntervalSec: whole('advertisement-interval'), prefixLimit: this.prefixLimit(held.get('maximum-prefix')),
      ownAsAllowed: has('allowas-in') ? whole('allowas-in') ?? OWN_AS_ALLOWED : undefined,
      originatesDefault: this.defaultOriginated(held.get('default-originate')),
      localAs: this.localAs(held.get('local-as')),
      unsuppresses: first('unsuppress-map') === undefined ? undefined : this.selecting(first('unsuppress-map')!),
      securityHops: securityHops === undefined ? undefined : Number(securityHops),
      mayBeOffLink: has('ebgp-multihop') || has('disable-connected-check') || Number(securityHops ?? 1) > 1,
      hopLimit: has('ebgp-multihop') ? whole('ebgp-multihop') ?? LONGEST_MULTIHOP : neighbor.remoteAs === process.asn ? undefined : DIRECTLY_CONNECTED_TTL,
      shutdown: has('shutdown'), reflectorClient: has('route-reflector-client'),
      nextHopSelf: has('next-hop-self'), reflectsNextHopSelf: first('next-hop-self') === 'all', weight: whole('weight'), fallsOverWithBfd: has('fall-over'),
    };
  }

  process(process: BgpProcess): Partial<BGPConfig> {
    const options = process.extras.map(wordsOf);
    const has = (...words: readonly string[]): boolean => options.some((typed) => words.every((word, at) => typed[at] === word));
    const clusterId = options.find(([bgp, option]) => bgp === 'bgp' && option === 'cluster-id')?.[2];
    const longest = options.find(([bgp, option]) => bgp === 'bgp' && option === 'maxas-limit')?.[2];
    return {
      networks: process.networks.map((line) => this.network(line)),
      redistribute: process.redistribute.flatMap((entry) => this.redistribution(process, entry)),
      aggregates: options.filter(([keyword]) => keyword === 'aggregate-address').map((words) => this.aggregate(words.slice(1))),
      bestPath: {
        alwaysCompareMed: has('bgp', 'always-compare-med'), deterministicMed: has('bgp', 'deterministic-med'),
        missingMedIsWorst: has('bgp', 'bestpath', 'med', 'missing-as-worst'), prefersOldestExternal: !has('bgp', 'bestpath', 'compare-routerid'),
      },
      clusterId: clusterId === undefined ? undefined : clusterId.includes('.') ? clusterId : uint32ToIp(Number(clusterId)), isolatesClients: has('no', 'bgp', 'client-to-client', 'reflection'),
      confederation: this.confederation(options),
      longestAsPath: longest === undefined ? undefined : Number(longest),
      gracefulRestart: this.gracefulRestart(options),
      dampening: this.dampening(options.find(([bgp, option]) => bgp === 'bgp' && option === 'dampening')),
    };
  }

  private confederation(options: readonly (readonly string[])[]): BgpConfederation | undefined {
    const typed = (keyword: string): readonly number[] => options.filter(([bgp, option, which]) => bgp === 'bgp' && option === 'confederation' && which === keyword).flatMap((words) => words.slice(3).map(Number));
    const identifier = typed('identifier').at(-1);
    return identifier === undefined ? undefined : { identifier, members: typed('peers') };
  }

  private processTimers(process: BgpProcess): readonly number[] | undefined {
    const typed = process.extras.map(wordsOf).filter((words) => words.includes('timers')).at(-1);
    return typed?.filter((word) => /^\d+$/.test(word)).map(Number);
  }

  private dampening(words: readonly string[] | undefined): BgpDampening | undefined {
    if (words === undefined || words[2] === 'route-map') return undefined;
    const [halfLife = DAMPENING.halfLifeMin, reuseLimit = DAMPENING.reuse, suppressLimit = DAMPENING.suppress, maxSuppressMin = DAMPENING.maxPerHalfLife * halfLife] = words.slice(2).map(Number);
    return { reuseLimit, suppressLimit, maxSuppressMin, reachabilityHalfLifeMin: halfLife, unreachabilityHalfLifeMin: halfLife };
  }

  private gracefulRestart(options: readonly (readonly string[])[]): BgpGracefulRestart | undefined {
    const typed = options.filter(([bgp, option]) => bgp === 'bgp' && option === 'graceful-restart');
    if (typed.length === 0) return undefined;
    const seconds = (keyword: string): number | undefined => { const value = typed.find((words) => words[2] === keyword)?.[3]; return value === undefined ? undefined : Number(value); };
    return {
      ...BGP_GRACEFUL_RESTART_DEFAULTS, restartTimeSec: seconds('restart-time') ?? BGP_GRACEFUL_RESTART_DEFAULTS.restartTimeSec,
      stalePathTimeSec: seconds('stalepath-time') ?? BGP_GRACEFUL_RESTART_DEFAULTS.stalePathTimeSec,
    };
  }

  private judging(map: string): BgpRouteJudge {
    return (network, prefixLength, asPath, communities) => this.judge(map, { network, prefixLength, asPath, communities });
  }

  private judge(map: string, route: RoutePolicyRouteInput): BgpRouteDecision | null {
    const applied = this.world.policies.judge(map, route);
    return applied === null ? null : decisionOfApply(applied);
  }

  private selecting(map: string): BgpPathTest {
    return (network, prefixLength, asPath, communities) => this.judge(map, { network, prefixLength, asPath, communities }) !== null;
  }

  private policy(held: ReadonlyMap<string, readonly string[]>, direction: 'in' | 'out'): BgpNeighborCfg['inboundPolicy'] {
    const { policies } = this.world;
    const listed = (keyword: string, test: (name: string) => BgpPathTest): BgpPathTest | undefined => {
      const name = held.get(`${keyword} ${direction}`)?.[0];
      return name === undefined ? undefined : test(name);
    };
    const map = held.get(`route-map ${direction}`)?.[0];
    return composeBgpPolicy({
      admits: [
        listed('distribute-list', (name) => (network, length) => policies.accessListAdmits(name, network, length)),
        listed('prefix-list', (name) => (network, length) => policies.prefixListAdmits(name, network, length)),
        listed('filter-list', (name) => (_network, _length, asPath) => policies.asPathListAdmits(name, asPath)),
      ],
      ...(map === undefined ? {} : { judge: this.judging(map) }),
    });
  }

  private prefixLimit(words: readonly string[] | undefined): BgpNeighborCfg['prefixLimit'] {
    if (words === undefined) return undefined;
    const restart = words.indexOf('restart');
    return { maximum: Number(words[0]), warningOnly: words.includes('warning-only'), ...(restart < 0 ? {} : { restartMin: Number(words[restart + 1]) }) };
  }

  private localAs(words: readonly string[] | undefined): BgpNeighborCfg['localAs'] {
    if (words === undefined) return undefined;
    return { asn: Number(words[0]), prependsInbound: !words.includes('no-prepend'), replacesOwn: words.includes('replace-as'), alsoOwn: words.includes('dual-as') };
  }

  private defaultOriginated(words: readonly string[] | undefined): BgpNeighborCfg['originatesDefault'] {
    if (words === undefined) return undefined;
    const map = words[1];
    if (map === undefined) return () => ({});
    return () => this.world.routes().map((route) => this.judge(map, factsOf(route))).find((decision) => decision !== null) ?? null;
  }

  private network(line: string): BgpNetworkStmt {
    const [network, ...rest] = wordsOf(line);
    const mask = rest[rest.indexOf('mask') + 1];
    const typed = { network, mask: rest.includes('mask') ? mask : classfulMask(network) };
    const map = rest.includes('route-map') ? rest[rest.indexOf('route-map') + 1] : undefined;
    return map === undefined ? typed : { ...typed, decide: () => this.judge(map, { network, prefixLength: new SubnetMask(typed.mask).toCIDR() }) };
  }

  private aggregate([address, mask, ...options]: readonly string[]): BgpAggregate {
    const network = networkAddress(address, mask);
    const map = (keyword: string): string | undefined => (options.includes(keyword) ? options[options.indexOf(keyword) + 1] : undefined);
    const [suppressMap, advertiseMap, attributeMap] = [map('suppress-map'), map('advertise-map'), map('attribute-map')];
    return {
      network, mask, asSet: options.includes('as-set'), summaryOnly: options.includes('summary-only'),
      ...(suppressMap === undefined ? {} : { suppresses: this.selecting(suppressMap) }), ...(advertiseMap === undefined ? {} : { contributes: this.selecting(advertiseMap) }),
      ...(attributeMap === undefined ? {} : { attributes: this.judge(attributeMap, { network, prefixLength: new SubnetMask(mask).toCIDR() }) ?? {} }),
    };
  }

  private redistribution(process: BgpProcess, entry: RedistributeSource): BgpRedistribution[] {
    const source = BGP_REDISTRIBUTED_SOURCES.find((candidate) => candidate === entry.protocol);
    if (source === undefined) return [];
    const { routeMap } = entry;
    const matched = matchedTypes(entry.tail ?? []);
    const routeTo = (network: string, prefixLength: number): RouteEntry | undefined => this.world.routes().find((route) => (route.type === source || (source === 'static' && route.type === 'default'))
      && route.network.toString() === network && route.mask.toCIDR() === prefixLength);
    const seed = (route: RouteEntry | undefined): number | undefined => {
      if (entry.metric !== undefined) return entry.metric[0];
      if (source === 'connected') return 0;
      return process.defaultMetric ?? (source === 'static' ? 0 : route?.metric);
    };
    return [{
      source, includesDefault: process.originatesDefault === true,
      accepts: (network, prefixLength) => {
        if (prefixLength === DEFAULT_LENGTH && process.originatesDefault !== true) return false;
        const route = routeTo(network, prefixLength);
        if (source === 'ospf' && !matched.some((type) => isRouteOfType(type, route?.routeType))) return false;
        return routeMap === undefined || this.world.policies.judge(routeMap, factsOf(route, { network, prefixLength })) !== null;
      },
      decisionOf: (network, mask) => {
        const prefixLength = new SubnetMask(mask).toCIDR();
        const route = routeTo(network, prefixLength);
        const applied = routeMap === undefined ? {} : this.world.policies.judge(routeMap, factsOf(route, { network, prefixLength })) ?? {};
        return { ...decisionOfApply(applied), med: applied.cost ?? seed(route) };
      },
    }];
  }
}

const OSPF_MATCHED_BY_DEFAULT: readonly string[] = ['internal'];

function matchedTypes(tail: readonly string[]): readonly string[] {
  const kinds: string[] = [];
  for (const word of tail.map((each) => each.toLowerCase())) {
    if (word === 'internal' || word === 'external' || word === 'nssa-external') kinds.push(word);
    else if ((word === '1' || word === '2') && kinds.length > 0) {
      const [kind, type] = kinds.at(-1)!.split(' ');
      if (type === undefined) kinds.pop();
      kinds.push(`${kind} type-${word}`);
    }
  }
  return kinds.length === 0 ? OSPF_MATCHED_BY_DEFAULT : kinds;
}

function factsOf(route: RouteEntry | undefined, prefix?: { readonly network: string; readonly prefixLength: number }): RoutePolicyRouteInput {
  return {
    network: prefix?.network ?? route!.network.toString(), prefixLength: prefix?.prefixLength ?? route!.mask.toCIDR(),
    nextHop: route?.nextHop?.toString(), iface: route?.iface, metric: route?.metric, routeType: route?.routeType, tag: route?.tag,
  };
}
