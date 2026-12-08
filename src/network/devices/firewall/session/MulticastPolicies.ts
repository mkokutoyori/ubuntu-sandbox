import { IPAddress, type IPv4Packet } from '../../../core/types';

export interface MulticastPolicy {
  readonly id: number;
  readonly enabled: boolean;
  readonly srcIntf: string;
  readonly dstIntf: string;
  readonly srcAddr: readonly string[];
  readonly dstAddr: readonly string[];
  readonly snat: boolean;
  readonly snatIp: string | undefined;
  readonly dnat: string | undefined;
  readonly action: 'accept' | 'deny';
  readonly protocol: number;
  readonly startPort: number;
  readonly endPort: number;
}

export interface MulticastAddressMatcher {
  matches(names: readonly string[], address: string): boolean;
}

export type MulticastVerdict =
  | { readonly kind: 'none' }
  | { readonly kind: 'deny'; readonly policy: MulticastPolicy }
  | { readonly kind: 'accept'; readonly policy: MulticastPolicy };

function destinationPort(packet: IPv4Packet): number | undefined {
  const transport = packet.payload as { type?: string; destinationPort?: number } | null;
  if (transport?.type !== 'tcp' && transport?.type !== 'udp') return undefined;
  return transport.destinationPort;
}

export class MulticastPolicies {
  private readonly policies = new Map<number, MulticastPolicy>();
  private routing = false;

  setRouting(enabled: boolean): void { this.routing = enabled; }
  routingEnabled(): boolean { return this.routing; }
  upsert(policy: MulticastPolicy): void { this.policies.set(policy.id, policy); }
  remove(id: number): boolean { return this.policies.delete(id); }
  list(): readonly MulticastPolicy[] { return [...this.policies.values()].sort((a, b) => a.id - b.id); }

  decide(
    ingress: string, packet: IPv4Packet, addresses: MulticastAddressMatcher,
  ): MulticastVerdict {
    for (const policy of this.list()) {
      if (!policy.enabled || policy.srcIntf !== ingress) continue;
      if (policy.protocol !== 0 && packet.protocol !== policy.protocol) continue;
      if (!this.portsAgree(policy, packet)) continue;
      if (!addresses.matches(policy.srcAddr, packet.sourceIP.toString())) continue;
      if (!addresses.matches(policy.dstAddr, packet.destinationIP.toString())) continue;
      return { kind: policy.action, policy };
    }
    return { kind: 'none' };
  }

  translate(policy: MulticastPolicy, packet: IPv4Packet, egressAddress: string | undefined): IPv4Packet {
    const source = policy.snat ? policy.snatIp ?? egressAddress : undefined;
    return {
      ...packet,
      sourceIP: source === undefined ? packet.sourceIP : new IPAddress(source),
      destinationIP: policy.dnat === undefined ? packet.destinationIP : new IPAddress(policy.dnat),
    };
  }

  private portsAgree(policy: MulticastPolicy, packet: IPv4Packet): boolean {
    if (policy.protocol !== 6 && policy.protocol !== 17) return true;
    const port = destinationPort(packet);
    return port !== undefined && port >= policy.startPort && port <= policy.endPort;
  }
}
