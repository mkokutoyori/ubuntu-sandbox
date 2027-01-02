import { ipv6FromBigInt, ipv6ToBigInt } from '@/network/core/Ipv6Arithmetic';
import { isValidIPv6 } from '@/network/core/ip';
import { IPv6Address, type IPv6Packet } from '@/network/core/types';
import type { Nat66Endpoint, Nat66SourceTranslation } from '@/network/nat/nat66/Nat66Table';
import type { Nat66Rules } from '../../../nat/FirewallNat66';
import type { PolicyProbe } from '../../../policy/PolicyProbe';
import { flowKeyFromIpv6Packet } from '../../../session/FlowKey';
import type { AsaFirewall } from '../AsaFirewall';
import type { AsaAddress } from '../acl/AsaAddress';
import { asaProtocolNumber } from '../acl/AsaLiterals';
import { ANY_NAME, bodiesOf, type AsaNatRule } from './AsaNatRules';

interface Span6 { readonly from: bigint; readonly to: bigint }
const LAST_ADDRESS = (1n << 128n) - 1n;

export const valueOf6 = (address: string): bigint => ipv6ToBigInt(new IPv6Address(address));

export class AddressSet6 {
  readonly size: bigint;

  constructor(readonly spans: readonly Span6[]) { this.size = spans.reduce((total, { from, to }) => total + to - from + 1n, 0n); }

  static fromBodies(bodies: readonly AsaAddress[]): AddressSet6 {
    return new AddressSet6(bodies.flatMap((body): Span6[] => {
      if (body.kind === 'any' || body.kind === 'any6') return [{ from: 0n, to: LAST_ADDRESS }];
      if (body.kind === 'host' && isValidIPv6(body.address)) return [{ from: valueOf6(body.address), to: valueOf6(body.address) }];
      if (body.kind === 'range' && isValidIPv6(body.first)) return [{ from: valueOf6(body.first), to: valueOf6(body.last) }];
      if (body.kind !== 'prefix') return [];
      const width = 1n << BigInt(128 - body.length);
      const from = (valueOf6(body.prefix) / width) * width;
      return [{ from, to: from + width - 1n }];
    }));
  }

  get everything(): boolean { return this.size === LAST_ADDRESS + 1n; }

  get empty(): boolean { return this.spans.length === 0; }

  has(address: bigint): boolean { return this.spans.some(({ from, to }) => address >= from && address <= to); }

  counterpart(address: bigint, other: AddressSet6): bigint | undefined {
    if (this.everything && other.everything) return address;
    let index = 0n;
    for (const { from, to } of this.spans) {
      if (address >= from && address <= to) { index += address - from; break; }
      index += to - from + 1n;
    }
    if (other.empty) return undefined;
    index %= other.size;
    for (const { from, to } of other.spans) {
      if (index <= to - from) return from + index;
      index -= to - from + 1n;
    }
    return undefined;
  }

  shown(): string {
    return this.spans.map(({ from, to }) => {
      const size = to - from + 1n;
      const bits = size.toString(2).length - 1;
      return size === 1n << BigInt(bits) && from % size === 0n ? `${ipv6FromBigInt(from)}/${128 - bits}` : `${ipv6FromBigInt(from)}-${ipv6FromBigInt(to)}`;
    }).join(', ');
  }
}

export class AsaNat6 implements Nat66Rules {
  private arrival?: { readonly ruleId: string; readonly source: bigint; readonly target: bigint };

  constructor(private readonly fw: AsaFirewall) {}

  setNamed(name: string): AddressSet6 { return AddressSet6.fromBodies(bodiesOf(this.fw.accessPolicy().catalog, name)); }

  mappedOf(rule: AsaNatRule): AddressSet6 {
    if (rule.interfaceIpv6 === true && rule.mapped === undefined && rule.pool === undefined) return this.ownAddress(rule.to);
    if (rule.mapped !== undefined && rule.inlineMapped === true) {
      if (!isValidIPv6(rule.mapped)) return new AddressSet6([]);
      const from = valueOf6(rule.mapped);
      return new AddressSet6([{ from, to: rule.isStatic ? from + this.setNamed(rule.real).size - 1n : from }]);
    }
    const name = rule.mapped ?? rule.pool?.name;
    return name === undefined ? new AddressSet6([]) : this.setNamed(name);
  }

  private ownAddress(nameif: string): AddressSet6 {
    const own = this.fw.getPort(this.fw.portNamed(nameif) ?? '')?.getGlobalIPv6();
    return new AddressSet6(own ? [{ from: ipv6ToBigInt(own), to: ipv6ToBigInt(own) }] : []);
  }

  private rules(): readonly AsaNatRule[] {
    if (this.fw.natRules().size === 0) return [];
    return this.fw.getNatPolicy().ordered().flatMap(({ id }) => this.fw.natRules().get(id) ?? []).filter((rule) => !rule.inactive && this.concerns(rule));
  }

  concerns(rule: AsaNatRule): boolean { return !this.setNamed(rule.real).empty && !this.mappedOf(rule).empty; }

  private at(nameif: string, port: string): boolean { return nameif === ANY_NAME || this.fw.portNamed(nameif) === port; }

  private destinationSets({ destination, from }: AsaNatRule): { readonly mapped: AddressSet6; readonly real: AddressSet6 } | undefined {
    return destination === undefined ? undefined : { mapped: destination.mapped === undefined ? this.ownAddress(from) : this.setNamed(destination.mapped), real: this.setNamed(destination.real) };
  }

  destinationOf(ingress: string, packet: IPv6Packet): Nat66Endpoint | undefined {
    this.arrival = undefined;
    const [source, target] = [ipv6ToBigInt(packet.sourceIP), ipv6ToBigInt(packet.destinationIP)];
    const flow = flowKeyFromIpv6Packet(packet);
    for (const rule of this.rules()) {
      const remote = this.destinationSets(rule);
      const real = this.setNamed(rule.real);
      if (remote !== undefined && this.at(rule.from, ingress) && real.has(source) && remote.mapped.has(target)) return this.aimed(rule, source, remote.mapped.counterpart(target, remote.real));
      if (!rule.isStatic || rule.unidirectional || !this.at(rule.to, ingress) || (remote !== undefined && !remote.real.has(source))) continue;
      const mapped = this.mappedOf(rule);
      const { portMap } = rule;
      if (!mapped.has(target) || (portMap !== undefined && (asaProtocolNumber(portMap.protocol) !== flow.protocol || portMap.mapped !== flow.destPort))) continue;
      this.fw.getNatPolicy().byId(rule.id)!.reverseHitCount++;
      return this.endpoint(mapped.counterpart(target, real), portMap?.real);
    }
    return undefined;
  }

  private aimed(rule: AsaNatRule, source: bigint, target: bigint | undefined): Nat66Endpoint | undefined {
    if (target !== undefined) this.arrival = { ruleId: rule.id, source, target };
    return this.endpoint(target);
  }

  private aimedAt({ id, destination }: AsaNatRule, remote: AddressSet6, source: bigint, target: bigint): boolean {
    if (destination!.mapped === destination!.real) return remote.has(target);
    return this.arrival?.ruleId === id && this.arrival.source === source && this.arrival.target === target;
  }

  private endpoint(address: bigint | undefined, port?: number): Nat66Endpoint | undefined { return address === undefined ? undefined : { address, port }; }

  sourceOf(probe: PolicyProbe, packet: IPv6Packet): Nat66SourceTranslation | undefined {
    const { ingressInterface, egressInterface, sourceIP, destIP } = probe;
    if (this.fw.getSessionTable().lookup(flowKeyFromIpv6Packet(packet))?.direction === 's2c') return undefined;
    const [source, target] = [valueOf6(sourceIP), valueOf6(destIP)];
    for (const rule of this.rules()) {
      const remote = this.destinationSets(rule);
      const real = this.setNamed(rule.real);
      if (remote !== undefined && this.at(rule.to, ingressInterface) && this.at(rule.from, egressInterface) && remote.real.has(source) && real.has(target)) {
        return this.fixed(source, remote.real.counterpart(source, remote.mapped));
      }
      if (rule.portMap !== undefined || !this.at(rule.from, ingressInterface) || !this.at(rule.to, egressInterface) || !real.has(source) || (remote !== undefined && !this.aimedAt(rule, remote.real, source, target))) continue;
      this.fw.getNatPolicy().byId(rule.id)!.hitCount++;
      const mapped = this.mappedOf(rule);
      if (rule.isStatic) return this.fixed(source, real.counterpart(source, mapped));
      const { from, to } = mapped.spans[0];
      return { kind: 'pool', pool: { name: rule.id, from, to } };
    }
    return undefined;
  }

  private fixed(source: bigint, mapped: bigint | undefined): Nat66SourceTranslation | undefined {
    return mapped === undefined || mapped === source ? undefined : { kind: 'address', address: ipv6FromBigInt(mapped) };
  }

  crosses64(ingress: string, target: IPv6Address): boolean { return this.fw.nat64Rules.serves(ingress, target); }

  pools64(ingress: string, packet: IPv6Packet): readonly string[] { return this.fw.nat64Rules.poolsFor(ingress, packet); }

  pools46(probe: PolicyProbe): readonly string[] { return this.fw.nat64Rules.clientPoolsFor(probe); }

  answersFor(iface: string, target: IPv6Address): boolean {
    if (this.fw.nat64Rules.serves(iface, target)) return true;
    const address = ipv6ToBigInt(target);
    const held = (set: AddressSet6): boolean => !set.everything && set.has(address);
    return this.rules().some((rule) => !rule.noProxyArp && ((this.at(rule.to, iface) && held(this.mappedOf(rule)) && rule.mapped !== rule.real)
      || (rule.destination !== undefined && rule.destination.mapped !== rule.destination.real && this.at(rule.from, iface) && held(this.destinationSets(rule)!.mapped))));
  }
}
