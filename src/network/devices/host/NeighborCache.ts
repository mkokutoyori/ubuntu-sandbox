import type { MACAddress } from '../../core/types';
import type { IScheduler, TimerHandle } from '../../../events/Scheduler';

export type NeighborState =
  | 'incomplete' | 'reachable' | 'stale' | 'delay' | 'probe' | 'permanent';

export interface NeighborCacheEntry {
  mac: MACAddress;
  iface: string;
  state: NeighborState;
  isRouter: boolean;
  timestamp: number;
}

export const NDP_REACHABLE_TIME_MS = 30_000;
export const NDP_DELAY_FIRST_PROBE_MS = 5_000;
export const NDP_RETRANS_TIMER_MS = 1_000;
export const NDP_MAX_UNICAST_SOLICIT = 3;
export const NDP_MAX_MULTICAST_SOLICIT = 3;

export interface NeighborParameters {
  readonly reachableTimeMs: number;
  readonly retransTimerMs: number;
}

export const DEFAULT_NEIGHBOR_PARAMETERS: NeighborParameters = {
  reachableTimeMs: NDP_REACHABLE_TIME_MS,
  retransTimerMs: NDP_RETRANS_TIMER_MS,
};

export interface NeighborCacheHooks {
  parameters?: (iface: string) => NeighborParameters;
  sendUnicastSolicit?: (ip: string, entry: NeighborCacheEntry) => void;
  onLearned?: (ip: string, entry: NeighborCacheEntry) => void;
  onUnreachable?: (ip: string) => void;
}

export class NeighborCache implements Iterable<[string, NeighborCacheEntry]> {
  private readonly entries = new Map<string, NeighborCacheEntry>();
  private readonly timers = new Map<string, TimerHandle>();

  constructor(
    private readonly scheduler: () => IScheduler,
    private readonly hooks: NeighborCacheHooks = {},
  ) {}

  get size(): number {
    return this.entries.size;
  }

  [Symbol.iterator](): IterableIterator<[string, NeighborCacheEntry]> {
    return this.aged()[Symbol.iterator]();
  }

  get(ip: string): NeighborCacheEntry | undefined {
    const entry = this.entries.get(ip);
    if (entry) this.age(entry);
    return entry;
  }

  private age(entry: NeighborCacheEntry): void {
    if (entry.state === 'reachable' && this.now() - entry.timestamp > this.parametersOf(entry).reachableTimeMs) entry.state = 'stale';
  }

  private aged(): Map<string, NeighborCacheEntry> {
    for (const entry of this.entries.values()) this.age(entry);
    return this.entries;
  }

  has(ip: string): boolean {
    return this.entries.has(ip);
  }

  snapshot(): Map<string, NeighborCacheEntry> {
    const copy = new Map<string, NeighborCacheEntry>();
    for (const [k, v] of this.aged()) copy.set(k, { ...v });
    return copy;
  }

  internalMap(): Map<string, NeighborCacheEntry> {
    return this.aged();
  }

  learnFromSource(ip: string, mac: MACAddress, iface: string, isRouter: boolean): void {
    const existing = this.entries.get(ip);
    if (existing?.state === 'permanent') return;
    if (existing && existing.mac.equals(mac)) {
      existing.iface = iface;
      if (isRouter) existing.isRouter = true;
      return;
    }
    this.setEntry(ip, {
      mac, iface,
      state: 'stale',
      isRouter: isRouter || (existing?.isRouter ?? false),
      timestamp: this.now(),
    });
  }

  learnFromAdvertisement(
    ip: string,
    mac: MACAddress,
    iface: string,
    flags: { solicited: boolean; isRouter: boolean; override: boolean },
  ): void {
    const existing = this.entries.get(ip);
    if (existing?.state === 'permanent') return;
    if (existing && !flags.override && !existing.mac.equals(mac)) {
      if (existing.state === 'reachable') existing.state = 'stale';
      return;
    }
    this.setEntry(ip, {
      mac, iface,
      state: flags.solicited ? 'reachable' : 'stale',
      isRouter: flags.isRouter,
      timestamp: this.now(),
    });
  }

  confirmReachability(ip: string): void {
    const entry = this.entries.get(ip);
    if (!entry || entry.state === 'permanent') return;
    entry.state = 'reachable';
    entry.timestamp = this.now();
    this.cancelTimer(ip);
  }

  markUsed(ip: string): NeighborCacheEntry | undefined {
    const entry = this.get(ip);
    if (!entry || entry.state === 'permanent') return entry;
    if (entry.state === 'stale') this.enterDelay(ip, entry);
    return entry;
  }

  setStatic(ip: string, mac: MACAddress, iface: string, isRouter = false): void {
    this.setEntry(ip, { mac, iface, state: 'permanent', isRouter, timestamp: this.now() });
  }

  remove(ip: string): boolean {
    this.cancelTimer(ip);
    return this.entries.delete(ip);
  }

  clear(): void {
    for (const ip of this.timers.keys()) this.cancelTimer(ip);
    this.entries.clear();
  }

  stop(): void {
    for (const handle of this.timers.values()) this.scheduler().clear(handle);
    this.timers.clear();
  }

  private enterDelay(ip: string, entry: NeighborCacheEntry): void {
    entry.state = 'delay';
    this.armTimer(ip, NDP_DELAY_FIRST_PROBE_MS, () => this.enterProbe(ip));
  }

  private enterProbe(ip: string): void {
    const entry = this.entries.get(ip);
    if (!entry || entry.state !== 'delay') return;
    entry.state = 'probe';
    this.probe(ip, 1);
  }

  private probe(ip: string, attempt: number): void {
    const entry = this.entries.get(ip);
    if (!entry || entry.state !== 'probe') return;
    if (attempt > NDP_MAX_UNICAST_SOLICIT) {
      this.remove(ip);
      this.hooks.onUnreachable?.(ip);
      return;
    }
    this.hooks.sendUnicastSolicit?.(ip, entry);
    this.armTimer(ip, this.parametersOf(entry).retransTimerMs, () => this.probe(ip, attempt + 1));
  }

  private parametersOf(entry: NeighborCacheEntry): NeighborParameters {
    return this.hooks.parameters?.(entry.iface) ?? DEFAULT_NEIGHBOR_PARAMETERS;
  }

  private setEntry(ip: string, entry: NeighborCacheEntry): void {
    this.cancelTimer(ip);
    this.entries.set(ip, entry);
    this.hooks.onLearned?.(ip, entry);
  }

  private armTimer(ip: string, delayMs: number, fn: () => void): void {
    this.cancelTimer(ip);
    this.timers.set(ip, this.scheduler().setTimeout(() => {
      this.timers.delete(ip);
      fn();
    }, delayMs));
  }

  private cancelTimer(ip: string): void {
    const handle = this.timers.get(ip);
    if (handle !== undefined) {
      this.scheduler().clear(handle);
      this.timers.delete(ip);
    }
  }

  private now(): number {
    return this.scheduler().now();
  }

  /**
   * The clock this cache stamps its entries with. A view that computed
   * an age from the wall clock reported the epoch instead of an age.
   */
  nowMs(): number {
    return this.now();
  }
}
