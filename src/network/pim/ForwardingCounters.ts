import { CounterWindow } from '../core/CounterWindow';

const SLICE_MS = 100;
const SECOND_MS = 1_000;
const RECENT_MS = 20_000;

export interface ForwardingRates {
  readonly packetsPerSecond: number;
  readonly kbps: number;
  readonly recentSec: number;
  readonly recentKbps: number;
  readonly lifeKbps: number;
}

export type RefusedPacket = 'wrong-interface' | 'nowhere-to-go';

export class ForwardingCounters {
  packets = 0;
  bytes = 0;
  readonly refused: Record<RefusedPacket, number> = { 'wrong-interface': 0, 'nowhere-to-go': 0 };
  readonly sentOn = new Map<string, number>();
  private recentPackets!: CounterWindow;
  private recentBytes!: CounterWindow;
  private recentRefusals!: CounterWindow;
  private sinceMs = 0;

  constructor(private readonly now: () => number) { this.clear(); }

  clear(): void {
    this.packets = this.bytes = this.refused['wrong-interface'] = this.refused['nowhere-to-go'] = 0;
    this.sentOn.clear();
    [this.recentPackets, this.recentBytes, this.recentRefusals] = [0, 1, 2].map(() => new CounterWindow(this.now, SLICE_MS, RECENT_MS));
    this.sinceMs = this.now();
  }

  forwarded(bytes: number, outgoing: readonly string[]): void {
    this.packets++;
    this.bytes += bytes;
    for (const iface of outgoing) this.sentOn.set(iface, (this.sentOn.get(iface) ?? 0) + 1);
    this.recentPackets.add(1);
    this.recentBytes.add(bytes);
  }

  refuse(reason: RefusedPacket): void {
    this.refused[reason]++;
    this.recentRefusals.add(1);
  }

  get averageSize(): number { return this.packets === 0 ? 0 : Math.round(this.bytes / this.packets); }

  rates(): ForwardingRates {
    const elapsedMs = Math.max(SECOND_MS, this.now() - this.sinceMs);
    const recentMs = Math.min(RECENT_MS, Math.floor(elapsedMs / SECOND_MS) * SECOND_MS);
    const within = (window: CounterWindow, spanMs: number): number => window.total(spanMs - SLICE_MS);
    const kbps = (bytes: number, spanMs: number): number => Math.floor((bytes * 8) / spanMs);
    const forwarded = within(this.recentPackets, SECOND_MS);
    return {
      packetsPerSecond: forwarded > 0 ? forwarded : 0 - within(this.recentRefusals, SECOND_MS),
      kbps: kbps(within(this.recentBytes, SECOND_MS), SECOND_MS), recentSec: recentMs / SECOND_MS, recentKbps: kbps(within(this.recentBytes, recentMs), recentMs), lifeKbps: kbps(this.bytes, elapsedMs),
    };
  }
}
