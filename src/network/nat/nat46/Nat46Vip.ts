import type { IPAddress, IPv6Address } from '@/network/core/types';
import { ipv6FromBigInt } from '@/network/core/Ipv6Arithmetic';
import { admitsFlow, type StaticMappingSelector } from '../nat66/StaticMappingSelector';

export interface Nat46VipDefinition extends Omit<StaticMappingSelector, 'sources'> {
  readonly name: string;
  readonly mappedFrom: bigint;
  readonly interfaces: readonly string[];
  readonly followsNat44: boolean;
  admitsSource(address: string): boolean;
}

export interface Nat46Target {
  readonly address: IPv6Address;
  readonly port: number;
}

export interface Nat46Arrival {
  readonly from: readonly string[];
  readonly source: IPAddress;
  readonly destination: IPAddress;
  readonly protocol: number;
  readonly destinationPort: number;
}

export class Nat46Vip {
  constructor(readonly definition: Nat46VipDefinition) {}

  get name(): string { return this.definition.name; }

  serves(arrival: Nat46Arrival): boolean {
    const { interfaces, followsNat44 } = this.definition;
    const { source, destination, protocol, destinationPort } = arrival;
    if (!admitsFlow({ ...this.definition, sources: [] },
      { source: BigInt(source.toUint32()), destination: BigInt(destination.toUint32()), protocol, destinationPort })) return false;
    return followsNat44 || ((interfaces.length === 0 || interfaces.some(name => arrival.from.includes(name)))
      && this.definition.admitsSource(source.toString()));
  }

  target(destination: IPAddress, port: number): Nat46Target {
    const { mappedFrom, externalFrom, portForward } = this.definition;
    return {
      address: ipv6FromBigInt(mappedFrom + BigInt(destination.toUint32()) - externalFrom),
      port: portForward === undefined ? port : portForward.mappedFrom + (port - portForward.externalFrom),
    };
  }
}
