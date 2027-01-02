import { SubnetMask } from '@/network/core/types';
import { ipToUint32 } from '@/network/core/ip';
import type { RouteMapClause } from '../../inspection/config/PolicyRepository';
import type { AccessList } from '../ACLEngine';
import { AsPathList } from './AsPathList';
import { CommunityList, communityTyped } from './CommunityList';
import type { IpPrefixListStore } from './IpPrefixList';
import { isRouteOfType, RoutePolicy, type RoutePolicyApply, type RoutePolicyRouteInput } from './RoutePolicy';

export interface IosPolicyWorld {
  accessLists(): readonly AccessList[];
  prefixLists(): IpPrefixListStore;
  routeMap(name: string): readonly RouteMapClause[] | undefined;
  asPathRules(name: string): readonly string[] | undefined;
  communityRules(name: string): { readonly kind: 'standard' | 'expanded'; readonly rules: readonly string[] } | undefined;
  interfaceNamed(words: string): string | undefined;
}

type Criterion = (route: RoutePolicyRouteInput) => boolean;

const HOST_LENGTH = 32;
const MICROSECONDS_PER_DELAY_UNIT = 10;
const EIGRP_WORDS = 5;
const NEVER: Criterion = () => false;

const wordsOf = (line: string): string[] => line.trim().split(/\s+/).filter(Boolean);
const ruleOf = (rule: string): { readonly action: 'permit' | 'deny'; readonly value: string } => {
  const [action, ...value] = wordsOf(rule);
  return { action: action === 'permit' ? 'permit' : 'deny', value: value.join(' ') };
};

function covers(address: string, base: string | undefined, wildcard: string | undefined): boolean {
  if (base === undefined || wildcard === undefined) return true;
  const open = ipToUint32(wildcard);
  return ((ipToUint32(address) & ~open) >>> 0) === ((ipToUint32(base) & ~open) >>> 0);
}

export function accessListAdmitsRoute(list: AccessList, network: string, prefixLength: number): boolean {
  const mask = SubnetMask.fromCIDR(prefixLength).toString();
  const entry = list.entries.find((each) => each.remark === undefined && covers(network, each.srcIP?.toString(), each.srcWildcard?.toString())
    && (list.type === 'standard' || covers(mask, each.dstIP?.toString(), each.dstWildcard?.toString())));
  return entry?.action === 'permit';
}

export class IosRoutePolicies {
  private readonly compiled = new Map<string, { readonly text: string; readonly policy: RoutePolicy }>();

  constructor(private readonly world: IosPolicyWorld) {}

  private accessListNamed(name: string): AccessList | undefined { return this.world.accessLists().find((each) => String(each.id) === name || each.name === name); }

  accessListAdmits(name: string, network: string, prefixLength: number): boolean {
    const list = this.accessListNamed(name);
    return list === undefined || accessListAdmitsRoute(list, network, prefixLength);
  }

  prefixListAdmits(name: string, network: string, prefixLength: number): boolean {
    const list = this.world.prefixLists().get(name);
    return list === undefined || list.evaluate(network, prefixLength) === 'permit';
  }

  asPathListAdmits(name: string, asPath: readonly number[]): boolean {
    const rules = this.world.asPathRules(name);
    if (rules === undefined) return true;
    const list = new AsPathList(name);
    list.replace(rules.map((rule, id) => { const { action, value } = ruleOf(rule); return { id, action, regexp: value }; }));
    return list.evaluate(asPath) === 'permit';
  }

  private communityListAdmits(name: string, communities: readonly string[], exact: boolean): boolean {
    const held = this.world.communityRules(name);
    if (held === undefined) return false;
    const list = new CommunityList(name);
    list.replace(held.rules.map((rule, id) => {
      const { action, value } = ruleOf(rule);
      return { id, action, kind: held.kind, regexp: value, communities: held.kind === 'standard' ? wordsOf(value).map((word) => communityTyped(word) ?? word) : [] };
    }));
    return list.evaluate(communities, exact) === 'permit';
  }

  judge(name: string, route: RoutePolicyRouteInput): RoutePolicyApply | null {
    const policy = this.policyNamed(name);
    if (policy === undefined) return null;
    const verdict = policy.evaluate({ asPath: [], communities: [], ...route }, this.world.prefixLists());
    return verdict.action === 'deny' ? null : verdict.apply ?? {};
  }

  private policyNamed(name: string): RoutePolicy | undefined {
    const clauses = this.world.routeMap(name);
    if (clauses === undefined) return undefined;
    const text = JSON.stringify(clauses);
    const held = this.compiled.get(name);
    if (held?.text === text) return held.policy;
    const policy = new RoutePolicy(name);
    for (const clause of clauses) {
      const node = policy.upsertNode(clause.seq, clause.action);
      node.ifMatch({ criteria: clause.match.map((line) => this.criterionOf(wordsOf(line))) });
      node.applySet(Object.assign({}, ...clause.set.map((line) => effectOf(wordsOf(line)))));
    }
    this.compiled.set(name, { text, policy });
    return policy;
  }

  private criterionOf(words: readonly string[]): Criterion {
    const [first, second, ...rest] = words;
    const values = words.slice(1);
    switch (first) {
      case 'as-path': return ({ asPath }) => values.some((list) => this.world.asPathRules(list) !== undefined && this.asPathListAdmits(list, asPath ?? []));
      case 'community': {
        const exact = values.at(-1) === 'exact-match';
        const lists = exact ? values.slice(0, -1) : values;
        return ({ communities }) => lists.some((list) => this.communityListAdmits(list, communities ?? [], exact));
      }
      case 'interface': return ({ iface }) => iface !== undefined && this.world.interfaceNamed(values.join(' ')) === iface;
      case 'metric': return ({ metric }) => metric === Number(second);
      case 'tag': return ({ tag }) => values.some((value) => Number(value) === tag);
      case 'route-type': return ({ routeType }) => isRouteOfType(values.join(' '), routeType);
      case 'ip': return second === 'address' ? ({ network, prefixLength }) => this.addressAdmitted(rest, network, prefixLength)
        : second === 'next-hop' ? ({ nextHop }) => nextHop !== undefined && this.addressAdmitted(rest, nextHop, HOST_LENGTH) : NEVER;
      default: return NEVER;
    }
  }

  private addressAdmitted(words: readonly string[], address: string, prefixLength: number): boolean {
    if (words[0] === 'prefix-list') return words.slice(1).some((list) => this.world.prefixLists().get(list)?.evaluate(address, prefixLength) === 'permit');
    return words.some((name) => { const list = this.accessListNamed(name); return list !== undefined && accessListAdmitsRoute(list, address, prefixLength); });
  }
}

function effectOf([first, second, ...rest]: readonly string[]): RoutePolicyApply {
  switch (first) {
    case 'as-path': return second === 'prepend' ? { asPathEdit: { action: 'prepend', asns: rest.map(Number) } } : {};
    case 'community': {
      const typed = [second, ...rest].filter((word) => word !== 'additive' && word !== 'none');
      return { communities: typed.map((word) => communityTyped(word) ?? word), communityAdditive: rest.includes('additive') };
    }
    case 'local-preference': return { localPreference: Number(second) };
    case 'weight': return { weight: Number(second) };
    case 'tag': return { tag: Number(second) };
    case 'origin': return { origin: second as RoutePolicyApply['origin'] };
    case 'metric-type': return second === 'type-1' || second === 'type-2' ? { metricType: second } : {};
    case 'metric': return rest.length === EIGRP_WORDS - 1 ? { eigrpMetric: { bandwidthKbps: Number(second), delayUsec: Number(rest[0]) * MICROSECONDS_PER_DELAY_UNIT } }
      : /^\d+$/.test(second) ? { cost: Number(second) } : {};
    case 'ip': return second !== 'next-hop' ? {} : rest[0] === 'peer-address' || rest[0] === 'self' ? { nextHopIsPeer: true } : { ipNextHop: rest[0] };
    default: return {};
  }
}

