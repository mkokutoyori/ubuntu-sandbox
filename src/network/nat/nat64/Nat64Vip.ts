import { IPAddress, type IPv6Address } from '../../core/types';
import { ipv6FromBigInt, ipv6ToBigInt } from '../../core/Ipv6Arithmetic';
import { admitsFlow, type StaticMappingSelector } from '../nat66/StaticMappingSelector';
import type { Nat64DestinationMap } from './Nat64Translator';

const EMBEDDED_BITS = 32n;
const EMBEDDED_MASK = (1n << EMBEDDED_BITS) - 1n;

export type Nat64VipTarget =
  | { readonly kind: 'embedded' }
  | { readonly kind: 'mapped'; readonly from: IPAddress };

export interface Nat64VipDefinition extends StaticMappingSelector {
  readonly name: string;
  readonly target: Nat64VipTarget;
}

export class Nat64Vip implements Nat64DestinationMap {
  constructor(readonly definition: Nat64VipDefinition) {}

  get name(): string { return this.definition.name; }

  admits(source: IPv6Address, destination: IPv6Address, protocol: number, destinationPort: number): boolean {
    return admitsFlow(this.definition, {
      source: ipv6ToBigInt(source), destination: ipv6ToBigInt(destination), protocol, destinationPort,
    });
  }

  contains(address: IPv6Address): boolean {
    const value = ipv6ToBigInt(address);
    return value >= this.definition.externalFrom && value <= this.definition.externalTo;
  }

  extract(address: IPv6Address): IPAddress | null {
    if (!this.contains(address)) return null;
    const value = ipv6ToBigInt(address);
    const { target, externalFrom } = this.definition;
    if (target.kind === 'embedded') return IPAddress.fromUint32(Number(value & EMBEDDED_MASK));
    return IPAddress.fromUint32((target.from.toUint32() + Number(value - externalFrom)) >>> 0);
  }

  synthesize(address: IPAddress): IPv6Address | null {
    const { target, externalFrom } = this.definition;
    const value = target.kind === 'embedded'
      ? ((externalFrom >> EMBEDDED_BITS) << EMBEDDED_BITS) | BigInt(address.toUint32())
      : externalFrom + BigInt(address.toUint32()) - BigInt(target.from.toUint32());
    if (value < externalFrom || value > this.definition.externalTo) return null;
    return ipv6FromBigInt(value);
  }

  mappedPort(port: number): number {
    const forward = this.definition.portForward;
    return forward === undefined ? port : forward.mappedFrom + (port - forward.externalFrom);
  }
}
