import { ipv6ToBigInt, parseIpv6Prefix } from '@/network/core/Ipv6Arithmetic';
import { isValidIPv6, uint32ToIp } from '@/network/core/ip';
import { IPAddress, type IPv6Address, type IPv6Packet } from '@/network/core/types';
import { Nat64Vip, type Nat64VipDefinition } from '@/network/nat/nat64/Nat64Vip';
import type { Nat46VipDefinition } from '@/network/nat/nat46/Nat46Vip';
import type { PolicyProbe } from '../../../policy/PolicyProbe';
import { makeIpPool } from '../../../nat/IpPool';
import type { AddressSet } from '../../../nat/AddressSpan';
import type { AsaFirewall } from '../AsaFirewall';
import { ANY_NAME, bodiesOf, spansOf, type AsaNatRule } from './AsaNatRules';
import type { AsaAddress } from '../acl/AsaAddress';
import { AddressSet6 } from './AsaNat6';

const EMBEDDED_BITS = 32n;
const FIRST_PORT = 1024;
const LAST_PORT = 65535;

interface MappedPrefix { readonly from: bigint; readonly embeds: boolean }

export class AsaNat64 {
  private served: { readonly rule: AsaNatRule; readonly vip: Nat64Vip }[] = [];
  private pools: AsaNatRule[] = [];

  constructor(private readonly fw: AsaFirewall) {}

  private installed = '';

  private real4(rule: AsaNatRule): AddressSet { return this.fw.natCompiler().addressesOf(rule.real); }

  mappedPrefix(rule: Pick<AsaNatRule, 'mapped' | 'inlineMapped' | 'netToNet'>): MappedPrefix | undefined {
    if (rule.mapped === undefined) return undefined;
    const typed = rule.inlineMapped === true ? parseIpv6Prefix(rule.mapped) : null;
    const bodies: readonly AsaAddress[] = rule.inlineMapped !== true ? bodiesOf(this.fw.accessPolicy().catalog, rule.mapped)
      : typed !== null ? [{ kind: 'prefix', prefix: typed.address, length: typed.prefixLength }] : isValidIPv6(rule.mapped) ? [{ kind: 'host', address: rule.mapped }] : [];
    const [body] = bodies;
    if (bodies.length !== 1 || (rule.netToNet !== true && (body.kind !== 'prefix' || body.length !== 96))) return undefined;
    const { spans: [span] } = AddressSet6.fromBodies(bodies);
    if (span === undefined) return undefined;
    return { from: span.from, embeds: rule.netToNet !== true };
  }

  private definitionsOf(rule: AsaNatRule): Nat64VipDefinition[] {
    const mapped = this.mappedPrefix(rule);
    const { spans } = this.real4(rule);
    if (!rule.isStatic || rule.real === ANY_NAME || mapped === undefined || spans.length !== 1) return [];
    const [{ from, to }] = spans;
    const first = mapped.embeds ? ((mapped.from >> EMBEDDED_BITS) << EMBEDDED_BITS) + BigInt(from) : mapped.from;
    return [{ name: rule.id, externalFrom: first, externalTo: first + BigInt(to - from), sources: [], target: mapped.embeds ? { kind: 'embedded' } : { kind: 'mapped', from: IPAddress.fromUint32(from) } }];
  }

  isPublished(rule: AsaNatRule): boolean { return this.publicationOf(rule) !== undefined; }

  private publicationOf(rule: AsaNatRule): Nat46VipDefinition | undefined {
    if (!rule.isStatic || rule.usesInterface || rule.real === ANY_NAME || this.real4(rule).size > 0) return undefined;
    const { spans } = this.fw.nat6.setNamed(rule.real);
    const span = this.poolSpan(rule);
    if (spans.length !== 1 || span === undefined) return undefined;
    const [from, to] = [BigInt(new IPAddress(span.from).toUint32()), BigInt(new IPAddress(span.to).toUint32())];
    if (spans[0].to - spans[0].from !== to - from) return undefined;
    return { name: rule.id, externalFrom: from, externalTo: to, mappedFrom: spans[0].from, interfaces: rule.to === ANY_NAME ? [] : [rule.to], followsNat44: false, admitsSource: () => true };
  }

  isPool(rule: AsaNatRule): boolean {
    return (!rule.isStatic || this.isPublished(rule)) && rule.interfaceIpv6 !== true && !this.fw.nat6.setNamed(rule.real).empty && this.real4(rule).size === 0 && this.poolSpan(rule) !== undefined;
  }

  private poolSpan({ mapped, inlineMapped, pool, usesInterface, to }: AsaNatRule): { readonly from: string; readonly to: string } | undefined {
    if (inlineMapped === true) return isValidIPv6(mapped!) ? undefined : { from: mapped!, to: mapped! };
    const name = mapped ?? pool?.name;
    if (name === undefined) {
      const own = usesInterface ? this.fw.getInterfaceTable().get(this.fw.portNamed(to) ?? '')?.ip : undefined;
      return own === undefined ? undefined : { from: own, to: own };
    }
    const span = bodiesOf(this.fw.accessPolicy().catalog, name).flatMap((body) => spansOf(body).spans)[0];
    return span === undefined ? undefined : { from: uint32ToIp(span.from), to: uint32ToIp(span.to) };
  }

  isEmbedding(rule: AsaNatRule): boolean { return this.definitionsOf(rule).length > 0; }

  refresh(): void {
    const rules = this.fw.getNatPolicy().ordered().flatMap(({ id }) => this.fw.natRules().get(id) ?? []).filter(({ inactive }) => !inactive);
    const served = rules.flatMap((rule) => this.definitionsOf(rule).map((definition) => ({ rule, vip: new Nat64Vip(definition) })));
    const pools = rules.filter((rule) => this.isPool(rule)).map((rule) => ({ rule, span: this.poolSpan(rule)! }));
    const wanted = [...served.map(({ vip: { definition } }) => `${definition.name} ${definition.externalFrom} ${definition.externalTo} ${definition.target.kind}`), ...pools.map(({ rule, span }) => `${rule.id} ${span.from} ${span.to}`)].join('|');
    if (wanted !== this.installed) {
      for (const { id } of this.pools) this.fw.removeNat46Vip(id);
      for (const { rule } of this.served) this.fw.removeNat46Pool(rule.id);
      for (const { rule } of this.served) this.fw.removeNat64Vip(rule.id);
      for (const { id } of this.pools) this.fw.removeIpPool(id);
      for (const { rule, vip } of served) {
        this.fw.applyNat64Vip(vip.definition, { ruleId: rule.id, addRoute: false });
        this.fw.applyNat46Pool({
          name: rule.id, from: vip.definition.externalFrom, to: vip.definition.externalTo,
          sourceFor: (client) => { const embedded = this.realHolds(rule, client) ? vip.synthesize(client) : null; return embedded === null ? undefined : ipv6ToBigInt(embedded); },
        }, { addRoute: false });
      }
      for (const { rule } of pools) {
        const published = this.publicationOf(rule);
        if (published !== undefined) this.fw.applyNat46Vip(published, { ruleId: rule.id, addRoute: false });
      }
      for (const { rule, span } of pools) {
        this.fw.setIpPool(makeIpPool({ name: rule.id, startIP: span.from, endIP: span.to, nat64: true, addNat64Route: false, arpReply: !rule.usesInterface, startPort: FIRST_PORT, endPort: LAST_PORT }));
      }
    }
    this.installed = wanted;
    this.served = served;
    this.pools = pools.map(({ rule }) => rule);
  }

  private realHolds(rule: AsaNatRule, client: IPAddress): boolean { return this.real4(rule).has(client.toString()); }

  clientPoolsFor({ ingressInterface, egressInterface, sourceIP }: PolicyProbe): readonly string[] {
    const chosen = this.served.find(({ rule }) => this.at(rule.from, ingressInterface) && this.at(rule.to, egressInterface) && this.real4(rule).has(sourceIP));
    if (chosen === undefined) return [];
    this.fw.getNatPolicy().byId(chosen.rule.id)!.hitCount++;
    return [chosen.rule.id];
  }

  serves(ingress: string, destination: IPv6Address): boolean { return this.vipFor(ingress, destination) !== undefined; }

  private vipFor(ingress: string, destination: IPv6Address): { readonly rule: AsaNatRule; readonly vip: Nat64Vip } | undefined {
    return this.served.find(({ rule, vip }) => vip.contains(destination) && this.at(rule.to, ingress));
  }

  private at(nameif: string, port: string): boolean { return nameif === ANY_NAME || this.fw.portNamed(nameif) === port; }

  poolsFor(ingress: string, packet: IPv6Packet): readonly string[] {
    const held = this.vipFor(ingress, packet.destinationIP);
    const target = held?.vip.extract(packet.destinationIP);
    const egress = target == null ? undefined : this.fw.egressInterfaceOf(target.toString());
    if (held === undefined || egress === undefined || !this.at(held.rule.from, egress)) return [];
    const source = ipv6ToBigInt(packet.sourceIP);
    const chosen = this.pools.find((rule) => this.at(rule.from, ingress) && this.at(rule.to, egress) && this.fw.nat6.setNamed(rule.real).has(source));
    if (chosen === undefined) return [];
    for (const { id } of [held.rule, chosen]) this.fw.getNatPolicy().byId(id)!.hitCount++;
    return [chosen.id];
  }
}
