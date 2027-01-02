import { ArpRateLimiter } from '@/network/arp/ArpRateLimiter';
import { LINK_LOCAL_DEFEND_INTERVAL_MS } from '@/network/dhcp/LinkLocalClaim';
import { inSameSubnet } from '@/network/core/ip';
import type { ARPPacket } from '@/network/core/types';
import type { L3Interface } from '../../../l3/InterfaceTable';

const WHOLE_BOX = 'box';
const UNKNOWN_SENDER = '0.0.0.0';

interface ArpTally { dropped: number; mostQueued: number; collisions: number; defended: number; unresolved: number }

const freshTally = (): ArpTally => ({ dropped: 0, mostQueued: 0, collisions: 0, defended: 0, unresolved: 0 });

export class AsaArpGuard {
  permitsNonconnected = false;
  rateLimit?: number;
  private readonly limiter = new ArpRateLimiter();
  private readonly defendedAt = new Map<string, number>();
  private tally = freshTally();

  refuses(packet: ARPPacket, iface: L3Interface | undefined, nowMs: number): boolean {
    if (this.rateLimit !== undefined && !this.limiter.consume(WHOLE_BOX, this.rateLimit, 1, nowMs).ok) return true;
    const sender = packet.senderIP.toString();
    if (this.permitsNonconnected || sender === UNKNOWN_SENDER || iface?.ip === undefined || iface.mask === undefined) return false;
    return !inSameSubnet(sender, iface.ip, iface.mask);
  }

  awaited(resolved: boolean): void {
    this.tally.mostQueued = 1;
    this.tally.unresolved = 1;
    if (!resolved) this.tally.dropped++;
  }

  collided(iface: string, nowMs: number, defend: () => void): void {
    this.tally.collisions++;
    const last = this.defendedAt.get(iface);
    if (last !== undefined && nowMs - last < LINK_LOCAL_DEFEND_INTERVAL_MS) return;
    this.defendedAt.set(iface, nowMs);
    this.tally.defended++;
    defend();
  }

  clearStatistics(): void { this.tally = freshTally(); }

  clear(): void { this.permitsNonconnected = false; this.rateLimit = undefined; this.limiter.clear(); }

  lines(): string[] {
    return [...(this.permitsNonconnected ? ['arp permit-nonconnected'] : []), ...(this.rateLimit === undefined ? [] : [`arp rate-limit ${this.rateLimit}`])];
  }

  statistics(entries: number): string {
    const { dropped, mostQueued, collisions, defended, unresolved } = this.tally;
    return [
      'Number of ARP entries:', `ASA : ${entries}`, `Dropped blocks in ARP: ${dropped}`, `Maximum Queued blocks: ${mostQueued}`, 'Queued blocks: 0',
      `Interface collision ARPs Received: ${collisions}`, `ARP-defense Gratuitous ARPS sent: ${defended}`, 'Total ARP retries: 0',
      'Unresolved hosts: 0', `Maximum Unresolved hosts: ${unresolved}`,
    ].join('\n');
  }
}
