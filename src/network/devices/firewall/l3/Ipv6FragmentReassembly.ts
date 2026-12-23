import type { IScheduler, TimerHandle } from '@/events/Scheduler';
import type { IPv6Packet } from '../../../core/types';
import { IPv6Reassembler, IPV6_REASSEMBLY_TIMEOUT_MS } from '../../../layers/internet/Ipv6Fragmentation';

const HIGH_THRESHOLD_BYTES = 4 * 1024 * 1024;

export class Ipv6FragmentReassembly {
  private readonly engine = new IPv6Reassembler({ highThresholdBytes: () => HIGH_THRESHOLD_BYTES });
  private readonly timers = new Map<string, TimerHandle>();

  constructor(private readonly scheduler: () => IScheduler) {}

  accept(ingress: string, packet: IPv6Packet): IPv6Packet | null {
    const outcome = this.engine.add(packet, ingress);
    switch (outcome.kind) {
      case 'passthrough':
      case 'atomic':
        return outcome.packet;
      case 'complete':
        this.disarm(outcome.key);
        return outcome.packet;
      case 'discarded':
        this.disarm(outcome.key);
        return null;
      case 'queued':
      case 'malformed':
        if (outcome.created) this.arm(outcome.key);
        return null;
      default:
        return null;
    }
  }

  private arm(key: string): void {
    this.timers.set(key, this.scheduler().setTimeout(() => {
      this.timers.delete(key);
      this.engine.expire(key);
    }, IPV6_REASSEMBLY_TIMEOUT_MS));
  }

  private disarm(key: string): void {
    const timer = this.timers.get(key);
    if (timer === undefined) return;
    this.scheduler().clear(timer);
    this.timers.delete(key);
  }
}
