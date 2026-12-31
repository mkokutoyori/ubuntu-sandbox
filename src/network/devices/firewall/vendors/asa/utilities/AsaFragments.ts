import { fragmentKey, isIPv4Fragment, IPV4_FLAG_MF } from '@/network/core/Ipv4Fragmentation';
import type { IPv4Packet } from '@/network/core/types';

export interface FragmentLimits { readonly size: number; readonly chain: number; readonly timeout: number; readonly reassembly: 'virtual' | 'full' }

export const DEFAULT_FRAGMENT_LIMITS: FragmentLimits = { size: 200, chain: 24, timeout: 5, reassembly: 'virtual' };
export const FRAGMENT_DROPS = ['size', 'timeout', 'chain', 'threshold'] as const;
export type FragmentDrop = typeof FRAGMENT_DROPS[number];

interface Chain { readonly first: IPv4Packet; readonly startedMs: number; count: number; bytes: number; total?: number }

export interface FragmentStatistics { readonly queued: number; readonly assembled: number; readonly drops: Readonly<Record<FragmentDrop, number>> }

class InterfaceFragments {
  readonly chains = new Map<string, Chain>();
  readonly drops: Record<FragmentDrop, number> = { size: 0, timeout: 0, chain: 0, threshold: 0 };
  assembled = 0;

  get queued(): number { return [...this.chains.values()].reduce((sum, { count }) => sum + count, 0); }
}

export class AsaFragments {
  private readonly interfaces = new Map<string, InterfaceFragments>();

  constructor(private readonly limitsOf: (iface: string) => FragmentLimits, private readonly now: () => number, private readonly abandon: (fragment: IPv4Packet) => void) {}

  private on(iface: string): InterfaceFragments {
    const held = this.interfaces.get(iface) ?? new InterfaceFragments();
    this.interfaces.set(iface, held);
    return held;
  }

  admits(iface: string, packet: IPv4Packet): boolean {
    if (!isIPv4Fragment(packet)) return true;
    const here = this.on(iface);
    const { size, chain: longest, timeout } = this.limitsOf(iface);
    this.expire(here, timeout);
    const key = fragmentKey(packet);
    const known = here.chains.get(key);
    const refusal = this.refusal(here.queued, known, size, longest);
    if (refusal !== undefined) {
      here.drops[refusal]++;
      if (refusal === 'chain') { here.chains.delete(key); this.abandon(packet); }
      return false;
    }
    const chain = known ?? { first: packet, startedMs: this.now(), count: 0, bytes: 0 };
    const payload = packet.totalLength - packet.ihl * 4;
    chain.count++;
    chain.bytes += payload;
    if ((packet.flags & IPV4_FLAG_MF) === 0) chain.total = packet.fragmentOffset * 8 + payload;
    if (chain.total !== undefined && chain.bytes >= chain.total) { here.chains.delete(key); here.assembled++; } else here.chains.set(key, chain);
    return true;
  }

  private refusal(queued: number, known: Chain | undefined, size: number, longest: number): FragmentDrop | undefined {
    if (queued >= size) return 'size';
    if (known === undefined && queued >= Math.floor((size * 2) / 3) && size > 2) return 'threshold';
    return (known?.count ?? 0) >= longest ? 'chain' : undefined;
  }

  private expire(here: InterfaceFragments, timeoutSec: number): void {
    for (const [key, { startedMs, first, count }] of here.chains) {
      if (this.now() - startedMs < timeoutSec * 1000) continue;
      here.chains.delete(key);
      here.drops.timeout += count;
      this.abandon(first);
    }
  }

  statistics(iface: string): FragmentStatistics {
    const here = this.on(iface);
    this.expire(here, this.limitsOf(iface).timeout);
    return { queued: here.queued, assembled: here.assembled, drops: here.drops };
  }

  clearStatistics(): void { this.interfaces.clear(); }
}
