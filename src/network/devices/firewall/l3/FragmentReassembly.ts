import type { IPv4Packet } from '../../../core/types';
import {
  IPV4_MAX_TOTAL_LENGTH, IPv4Reassembler, REASSEMBLY_TIMEOUT_MS, fragmentKey, isIPv4Fragment,
} from '../../../core/Ipv4Fragmentation';

export const DEFAULT_FRAGMENT_MEM_MB = 32;
export const MIN_FRAGMENT_MEM_MB = 32;
export const MAX_FRAGMENT_MEM_MB = 2047;
const BYTES_PER_MB = 1024 * 1024;

export { REASSEMBLY_TIMEOUT_MS };

export interface ReassemblyCounters {
  readonly reasmTimeout: number;
  readonly reasmReqds: number;
  readonly reasmOKs: number;
  readonly reasmFails: number;
}

export interface FragmentLimits {
  readonly size: number;
  readonly chain: number;
  readonly timeoutMs: number;
  readonly coalesces: boolean;
}

export const FRAGMENT_DISCARDS = ['size', 'timeout', 'chain', 'threshold', 'small', 'length', 'overlap'] as const;
export type FragmentDiscard = typeof FRAGMENT_DISCARDS[number];

export interface FragmentWatcher {
  limitsOf(ingressPort: string): FragmentLimits | undefined;
  discarded(cause: FragmentDiscard, packet: IPv4Packet, ingressPort: string, limits: FragmentLimits): void;
  assembled(ingressPort: string): void;
}

const SMALLEST_OFFSET_BYTES = 16;

interface HeldSet {
  bytes: number;
  count: number;
  readonly ingressPort?: string;
  firstSeenMs: number;
}

export class FragmentReassembly {
  private readonly held = new Map<string, HeldSet>();
  private readonly engine: IPv4Reassembler;
  private thresholdBytes = DEFAULT_FRAGMENT_MEM_MB * BYTES_PER_MB;
  private thresholdMb = DEFAULT_FRAGMENT_MEM_MB;
  private heldBytes = 0;
  private reasmReqds = 0;
  private reasmOKs = 0;
  private reasmFails = 0;

  private watcher?: FragmentWatcher;
  private onTimeout?: (firstFragment: IPv4Packet, ingressPort: string) => void;

  constructor() {
    this.engine = new IPv4Reassembler((firstFragment, ingressPort) => {
      if (firstFragment) this.release(fragmentKey(firstFragment));
      this.reasmFails++;
      const limits = ingressPort === undefined ? undefined : this.watcher?.limitsOf(ingressPort);
      if (firstFragment && ingressPort && limits) this.watcher?.discarded('timeout', firstFragment, ingressPort, limits);
      if (firstFragment && ingressPort) this.onTimeout?.(firstFragment, ingressPort);
    });
  }

  setTimeoutHandler(
    handler: (firstFragment: IPv4Packet, ingressPort: string) => void,
  ): void {
    this.onTimeout = handler;
  }

  watchWith(watcher: FragmentWatcher): void { this.watcher = watcher; }

  queuedOn(ingressPort: string, nowMs: number): number {
    this.engine.purgeExpired(nowMs);
    return [...this.held.values()].reduce((total, set) => total + (set.ingressPort === ingressPort ? set.count : 0), 0);
  }

  forgetQueue(ingressPort: string): void {
    for (const [key, set] of [...this.held]) if (set.ingressPort === ingressPort) this.discardSet(key);
  }

  private discardSet(key: string): void {
    this.release(key);
    this.engine.forget(key);
  }

  private refusalOf(packet: IPv4Packet, ingressPort: string, limits: FragmentLimits): FragmentDiscard | undefined {
    const offset = packet.fragmentOffset * 8;
    const queued = [...this.held.values()].reduce((total, set) => total + (set.ingressPort === ingressPort ? set.count : 0), 0);
    const set = this.held.get(fragmentKey(packet));
    if (offset > 0 && offset < SMALLEST_OFFSET_BYTES) return 'small';
    if (offset + packet.totalLength > IPV4_MAX_TOTAL_LENGTH) return 'length';
    if (limits.chain === 1 || (set?.count ?? 0) >= limits.chain) return 'chain';
    if (this.engine.holdsSamePart(packet) || this.engine.overlaps(packet)) return 'overlap';
    if (queued >= limits.size) return 'size';
    return set === undefined && queued * 3 >= limits.size * 2 ? 'threshold' : undefined;
  }

  setThresholdMegabytes(megabytes: number): void {
    this.thresholdMb = megabytes;
    this.thresholdBytes = megabytes * BYTES_PER_MB;
    this.enforceThreshold();
  }

  getThresholdMegabytes(): number { return this.thresholdMb; }

  bytesHeld(): number { return this.heldBytes; }

  counters(): ReassemblyCounters {
    return Object.freeze({
      reasmTimeout: REASSEMBLY_TIMEOUT_MS / 1000,
      reasmReqds: this.reasmReqds,
      reasmOKs: this.reasmOKs,
      reasmFails: this.reasmFails,
    });
  }

  overlaps(packet: IPv4Packet): boolean {
    return this.engine.overlaps(packet);
  }

  accept(packet: IPv4Packet, nowMs: number, ingressPort?: string): IPv4Packet | null {
    this.engine.purgeExpired(nowMs);
    if (!isIPv4Fragment(packet)) return packet;

    this.reasmReqds++;
    const limits = ingressPort === undefined ? undefined : this.watcher?.limitsOf(ingressPort);
    const refusal = limits === undefined ? undefined : this.refusalOf(packet, ingressPort!, limits);
    if (refusal !== undefined) {
      if (refusal === 'chain' || refusal === 'overlap') this.discardSet(fragmentKey(packet));
      this.reasmFails++;
      this.watcher?.discarded(refusal, packet, ingressPort!, limits!);
      return null;
    }
    this.remember(packet, nowMs, ingressPort);
    this.enforceThreshold();

    const key = fragmentKey(packet);
    if (!this.held.has(key)) return null;

    const whole = this.engine.add(packet, nowMs, ingressPort, limits?.timeoutMs);
    if (whole === null) return null;
    this.release(key);
    this.reasmOKs++;
    if (limits === undefined) return whole;
    this.watcher?.assembled(ingressPort!);
    return limits.coalesces ? { ...whole, largestFragmentBytes: undefined } : whole;
  }

  private remember(packet: IPv4Packet, nowMs: number, ingressPort?: string): void {
    const key = fragmentKey(packet);
    const set = this.held.get(key);
    const bytes = packet.totalLength;
    this.heldBytes += bytes;
    if (set) { set.bytes += bytes; set.count++; }
    else this.held.set(key, { bytes, count: 1, ingressPort, firstSeenMs: nowMs });
  }

  private release(key: string): void {
    const set = this.held.get(key);
    if (!set) return;
    this.heldBytes -= set.bytes;
    this.held.delete(key);
  }

  private enforceThreshold(): void {
    while (this.heldBytes > this.thresholdBytes && this.held.size > 0) {
      const oldestKey = this.held.keys().next().value as string;
      this.release(oldestKey);
      this.engine.forget(oldestKey);
      this.reasmFails++;
    }
  }
}
