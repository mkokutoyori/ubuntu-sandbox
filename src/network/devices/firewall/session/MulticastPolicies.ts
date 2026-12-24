import { IPAddress, type IPv4Packet } from '../../../core/types';

const MEMBERSHIP_INTERVAL_MS = 260_000;

export interface MulticastAddress {
  readonly name: string;
  readonly from: number;
  readonly to: number;
}

const toUint32 = (address: string): number => new IPAddress(address).toUint32();

export const PREDEFINED_MULTICAST_ADDRESSES: readonly { readonly name: string; readonly start: string; readonly end: string }[] = [
  { name: 'all', start: '224.0.0.0', end: '239.255.255.255' },
  { name: 'all_hosts', start: '224.0.0.1', end: '224.0.0.1' },
  { name: 'all_routers', start: '224.0.0.2', end: '224.0.0.2' },
  { name: 'Bonjour', start: '224.0.0.251', end: '224.0.0.251' },
  { name: 'EIGRP', start: '224.0.0.10', end: '224.0.0.10' },
  { name: 'OSPF', start: '224.0.0.5', end: '224.0.0.6' },
];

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
  source(names: readonly string[], address: string): boolean;
  destination(names: readonly string[], address: string): boolean;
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
  private readonly members = new Map<string, number>();
  private readonly addresses = new Map<string, MulticastAddress>(
    PREDEFINED_MULTICAST_ADDRESSES.map(entry => [entry.name, { name: entry.name, from: toUint32(entry.start), to: toUint32(entry.end) }]));

  upsertAddress(name: string, start: string, end: string): void {
    this.addresses.set(name, { name, from: toUint32(start), to: toUint32(end) });
  }

  removeAddress(name: string): void { this.addresses.delete(name); }

  addressContains(names: readonly string[], address: string): boolean {
    const value = toUint32(address);
    return names.some(name => {
      const entry = this.addresses.get(name);
      return entry !== undefined && value >= entry.from && value <= entry.to;
    });
  }

  setRouting(enabled: boolean): void { this.routing = enabled; }

  noteReport(iface: string, group: string, nowMs: number): void {
    this.members.set(`${iface}|${group}`, nowMs + MEMBERSHIP_INTERVAL_MS);
  }

  noteLeave(iface: string, group: string): void {
    this.members.delete(`${iface}|${group}`);
  }

  hasMember(iface: string, group: string, nowMs: number): boolean {
    const until = this.members.get(`${iface}|${group}`);
    return until !== undefined && until > nowMs;
  }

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
      if (!addresses.source(policy.srcAddr, packet.sourceIP.toString())) continue;
      if (!addresses.destination(policy.dstAddr, packet.destinationIP.toString())) continue;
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
