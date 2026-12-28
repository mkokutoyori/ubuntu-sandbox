import type { HaMemoryFailover, HaPingServerFailover } from './HaTypes';

const MINUTE_MS = 60_000;

export class PingServerPenalty {
  private latched = 0;
  private flipUntil = 0;

  constructor(private readonly now: () => number) {}

  value(): number { return this.latched; }

  flipRemainingMs(): number { return Math.max(0, this.flipUntil - this.now()); }

  observe(config: HaPingServerFailover, primary: boolean, deadMonitorsWeight: number): boolean {
    if (config.interfaces.length === 0) {
      this.reset();
      return false;
    }
    if (this.flipRemainingMs() > 0) return false;
    if (!primary) {
      if (config.resetsSecondary) this.latched = 0;
      return false;
    }
    const before = this.latched;
    this.latched = deadMonitorsWeight >= Math.max(1, config.threshold) ? deadMonitorsWeight : 0;
    return before === 0 && this.latched > 0;
  }

  failedOver(config: HaPingServerFailover): void {
    this.flipUntil = this.now() + config.flipTimeoutMin * MINUTE_MS;
  }

  clearLatched(): void { this.latched = 0; }

  reset(): void {
    this.latched = 0;
    this.flipUntil = 0;
  }
}

export class MemoryExhaustion {
  private exhausted = false;
  private aboveSince: number | null = null;
  private sampledAt = Number.NEGATIVE_INFINITY;
  private flipUntil = 0;

  constructor(private readonly now: () => number) {}

  isExhausted(): boolean { return this.exhausted; }

  observe(config: HaMemoryFailover | null, usedPercent: () => number, conserveThresholdPercent: () => number): void {
    if (config === null) {
      this.reset();
      return;
    }
    const now = this.now();
    if (now - this.sampledAt < config.sampleRateSec * 1000) return;
    this.sampledAt = now;
    if (usedPercent() <= (config.thresholdPercent || conserveThresholdPercent())) {
      this.aboveSince = null;
      this.exhausted = false;
      return;
    }
    this.aboveSince ??= now;
    if (now - this.aboveSince >= config.monitorPeriodSec * 1000 && now >= this.flipUntil) this.exhausted = true;
  }

  failedOver(config: HaMemoryFailover | null): void {
    if (config !== null) this.flipUntil = this.now() + config.flipTimeoutMin * MINUTE_MS;
  }

  reset(): void {
    this.exhausted = false;
    this.aboveSince = null;
    this.sampledAt = Number.NEGATIVE_INFINITY;
    this.flipUntil = 0;
  }
}
