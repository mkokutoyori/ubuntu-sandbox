import type { IPv4Packet } from '../../../core/types';
import type { ServiceProbe } from '../model/ServiceObject';

export interface InterfacePolicy {
  readonly id: number;
  readonly enabled: boolean;
  readonly logTraffic: 'all' | 'utm' | 'disable';
  readonly iface: string;
  readonly srcAddr: readonly string[];
  readonly dstAddr: readonly string[];
  readonly service: readonly string[];
  readonly applicationList: string | undefined;
  readonly ipsSensor: string | undefined;
  readonly antivirusProfile: string | undefined;
  readonly webFilterProfile: string | undefined;
}

export interface InterfacePolicyMatcher {
  addresses(names: readonly string[], address: string): boolean;
  services(names: readonly string[], probe: ServiceProbe): boolean;
}

export function serviceProbeOfPacket(packet: IPv4Packet): ServiceProbe {
  const transport = packet.payload as {
    type?: string; sourcePort?: number; destinationPort?: number; icmpType?: number; code?: number;
  } | null;
  if (transport?.type === 'tcp' || transport?.type === 'udp') {
    return { protocol: packet.protocol, sourcePort: transport.sourcePort, destPort: transport.destinationPort };
  }
  return { protocol: packet.protocol };
}

export class InterfacePolicies {
  private readonly policies = new Map<number, InterfacePolicy>();

  upsert(policy: InterfacePolicy): void { this.policies.set(policy.id, policy); }
  remove(id: number): boolean { return this.policies.delete(id); }

  selecting(iface: string, packet: IPv4Packet, matcher: InterfacePolicyMatcher): readonly InterfacePolicy[] {
    const probe = serviceProbeOfPacket(packet);
    return [...this.policies.values()]
      .sort((a, b) => a.id - b.id)
      .filter(policy => policy.enabled && policy.iface === iface
        && matcher.addresses(policy.srcAddr, packet.sourceIP.toString())
        && matcher.addresses(policy.dstAddr, packet.destinationIP.toString())
        && matcher.services(policy.service, probe));
  }
}
