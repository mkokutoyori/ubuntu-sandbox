import { IPv6Address, type IPv6Packet } from '@/network/core/types';
import { ipv6ToBigInt } from '@/network/core/Ipv6Arithmetic';
import { Nat66Table, type Nat66SourceTranslation, type Nat66StaticMapping } from '@/network/nat/nat66/Nat66Table';
import { Nptv6Mapping, type Nptv6Prefix } from '@/network/nat/nat66/Nptv6';
import type { PolicyDecision } from '../policy/PolicyEvaluator';
import type { PolicyProbe } from '../policy/PolicyProbe';

export type Nat66PoolDefinition =
  | { readonly kind: 'overload'; readonly from: string; readonly to: string }
  | { readonly kind: 'nptv6'; readonly internal: Nptv6Prefix; readonly external: Nptv6Prefix };

export interface FirewallNat66Deps {
  decide(probe: PolicyProbe): PolicyDecision;
  interfaceAddress(iface: string): IPv6Address | undefined;
}

export class FirewallNat66 {
  private readonly table = new Nat66Table();
  private readonly pools = new Map<string, Nat66PoolDefinition>();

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

  ingress(packet: IPv6Packet): IPv6Packet { return this.table.ingress(packet); }

  egress(probe: PolicyProbe, packet: IPv6Packet): IPv6Packet {
    return this.table.egress(packet, () => this.choose(probe));
  }

  private choose(probe: PolicyProbe): Nat66SourceTranslation | undefined {
    const decision = this.deps.decide(probe);
    const rule = decision.rule;
    if (decision.action !== 'allow' || rule?.natEnabled !== true) return undefined;
    for (const name of rule.natPool6 ?? []) {
      const pool = this.pools.get(name);
      if (pool === undefined) continue;
      if (pool.kind === 'nptv6') return { kind: 'prefix', mapping: new Nptv6Mapping(pool.internal, pool.external) };
      return { kind: 'pool', pool: { name, from: ipv6ToBigInt(new IPv6Address(pool.from)), to: ipv6ToBigInt(new IPv6Address(pool.to)) } };
    }
    if ((rule.natPool6 ?? []).length > 0) return undefined;
    const address = this.deps.interfaceAddress(probe.egressInterface);
    return address === undefined ? undefined : { kind: 'address', address };
  }
}
