import { IPv6Address, type IPv6Packet } from '@/network/core/types';
import { ipv6ToBigInt } from '@/network/core/Ipv6Arithmetic';
import { Nat66Table, type Nat66Endpoint, type Nat66SourceTranslation, type Nat66StaticMapping } from '@/network/nat/nat66/Nat66Table';
import { Nptv6Mapping, type Nptv6Prefix } from '@/network/nat/nat66/Nptv6';
import type { PolicyDecision } from '../policy/PolicyEvaluator';
import type { PolicyProbe } from '../policy/PolicyProbe';

export type Nat66PoolDefinition =
  | { readonly kind: 'overload'; readonly from: string; readonly to: string }
  | { readonly kind: 'nptv6'; readonly internal: Nptv6Prefix; readonly external: Nptv6Prefix };

export type CentralNatFamily = 'nat66' | 'nat64' | 'nat46';

export interface Nat66CentralRule {
  readonly id: string;
  readonly position: number;
  readonly enabled: boolean;
  readonly translate: boolean;
  readonly sourceInterfaces: readonly string[];
  readonly destinationInterfaces: readonly string[];
  readonly originalAddresses: readonly string[];
  readonly destinationAddresses: readonly string[];
  readonly protocol: number;
  readonly pools: readonly string[];
  readonly family: CentralNatFamily;
  readonly destinationPort: number;
}

export interface Nat66Rules {
  destinationOf(ingress: string, packet: IPv6Packet): Nat66Endpoint | undefined;
  sourceOf(probe: PolicyProbe, packet: IPv6Packet): Nat66SourceTranslation | undefined;
  answersFor(iface: string, target: IPv6Address): boolean;
  crosses64(ingress: string, target: IPv6Address): boolean;
  pools64(ingress: string, packet: IPv6Packet): readonly string[];
  pools46(probe: PolicyProbe): readonly string[];
}

export interface FirewallNat66Deps {
  rules(): Nat66Rules | undefined;
  decide(probe: PolicyProbe): PolicyDecision;
  centralNat(probe: PolicyProbe): boolean;
  matchesAddress(names: readonly string[], address: string): boolean;
  interfaceAddress(iface: string): IPv6Address | undefined;
}

export class FirewallNat66 {
  private readonly table = new Nat66Table();
  private readonly pools = new Map<string, Nat66PoolDefinition>();
  private readonly centralRules: Nat66CentralRule[] = [];

  constructor(private readonly deps: FirewallNat66Deps) {}

  statistics(): { translations: number; sessions: number } {
    return { translations: this.table.translations(), sessions: this.table.sessions() };
  }

  setMapping(mapping: Nat66StaticMapping): void { this.table.addMapping(mapping); }

  removeMapping(id: string): void { this.table.removeMapping(id); }

  setPool(name: string, definition: Nat66PoolDefinition): void {
    this.removePool(name);
    this.pools.set(name, definition);
    if (definition.kind === 'nptv6') this.table.addPrefixPair(name, definition.internal, definition.external);
  }

  removePool(name: string): void {
    this.pools.delete(name);
    this.table.removePrefixPair(name);
  }

  setCentralRule(rule: Nat66CentralRule): void {
    this.removeCentralRule(rule.id);
    const at = rule.position < 0 ? this.centralRules.length : Math.min(rule.position, this.centralRules.length);
    this.centralRules.splice(at, 0, rule);
  }

  removeCentralRule(id: string): void {
    const at = this.centralRules.findIndex(rule => rule.id === id);
    if (at >= 0) this.centralRules.splice(at, 1);
  }

  ingress(packet: IPv6Packet, iface: string): IPv6Packet {
    const rules = this.deps.rules();
    return this.table.ingress(packet, rules === undefined ? undefined : () => rules.destinationOf(iface, packet));
  }

  answersFor(iface: string, target: IPv6Address): boolean { return this.deps.rules()?.answersFor(iface, target) === true; }

  egress(probe: PolicyProbe, packet: IPv6Packet): IPv6Packet {
    return this.table.egress(packet, () => this.choose(probe, packet));
  }

  crossFamilyPoolsFor(family: 'nat64' | 'nat46', probe: PolicyProbe): readonly string[] {
    const central = this.centralRules.find(rule => rule.family === family && this.centralMatches(rule, probe));
    return central?.translate === true ? central.pools : [];
  }

  private choose(probe: PolicyProbe, packet: IPv6Packet): Nat66SourceTranslation | undefined {
    const rules = this.deps.rules();
    if (rules !== undefined) return rules.sourceOf(probe, packet);
    const decision = this.deps.decide(probe);
    if (decision.action !== 'allow') return undefined;
    if (this.deps.centralNat(probe)) {
      const central = this.centralRules.find(rule => rule.family === 'nat66' && this.centralMatches(rule, probe));
      return central === undefined || !central.translate ? undefined : this.translationFor(central.pools, probe);
    }
    const rule = decision.rule;
    if (rule?.natEnabled !== true) return undefined;
    return this.translationFor(rule.natPool6 ?? [], probe);
  }

  private centralMatches(rule: Nat66CentralRule, probe: PolicyProbe): boolean {
    const names = (list: readonly string[], value: string): boolean => list.length === 0 || list.includes('any') || list.includes(value);
    return rule.enabled
      && names(rule.sourceInterfaces, probe.ingressInterface)
      && names(rule.destinationInterfaces, probe.egressInterface)
      && (rule.protocol === 0 || rule.protocol === probe.protocol)
      && (rule.destinationPort === 0 || rule.destinationPort === probe.destPort)
      && this.deps.matchesAddress(rule.originalAddresses, probe.sourceIP)
      && this.deps.matchesAddress(rule.destinationAddresses, probe.destIP);
  }

  private translationFor(poolNames: readonly string[], probe: PolicyProbe): Nat66SourceTranslation | undefined {
    for (const name of poolNames) {
      const pool = this.pools.get(name);
      if (pool === undefined) continue;
      if (pool.kind === 'nptv6') return { kind: 'prefix', mapping: new Nptv6Mapping(pool.internal, pool.external) };
      return { kind: 'pool', pool: { name, from: ipv6ToBigInt(new IPv6Address(pool.from)), to: ipv6ToBigInt(new IPv6Address(pool.to)) } };
    }
    if (poolNames.length > 0) return undefined;
    const address = this.deps.interfaceAddress(probe.egressInterface);
    return address === undefined ? undefined : { kind: 'address', address };
  }
}
