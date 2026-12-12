import type { FirewallLogStore } from './FirewallLogStore';
import { typesOfLogFile, type LogDisk, type LogFilePrefix, type RolledLogFile } from './LogDisk';
import type { IScheduler } from '@/events/Scheduler';

const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;
const CHECK_PERIOD_MS = MS_PER_MINUTE;
const LOG_FILE_PREFIXES: readonly LogFilePrefix[] = ['tlog', 'elog'];

export interface LogRollingPolicy {
  readonly maxFileBytes: number;
  readonly schedule: 'daily' | 'weekly';
  readonly rollMinutes: number;
  readonly maximumAgeDays: number;
}

export const DEFAULT_LOG_ROLLING: LogRollingPolicy = Object.freeze({
  maxFileBytes: 20 * 1024 * 1024, schedule: 'daily', rollMinutes: 0, maximumAgeDays: 7,
});

export interface LogRollerDeps {
  readonly store: () => FirewallLogStore;
  readonly disk: () => LogDisk;
  readonly now: () => number;
  readonly scheduler: () => IScheduler;
}

export function parseRollTime(text: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  return match === null ? 0 : Number(match[1]) * 60 + Number(match[2]);
}

export function currentLogFile(store: FirewallLogStore, prefix: LogFilePrefix): RolledLogFile | undefined {
  let bytes = 0;
  let at: number | null = null;
  for (const type of typesOfLogFile(prefix)) {
    bytes += store.usedBytes({ type });
    const newest = store.newestAt({ type });
    if (newest !== null && (at === null || newest > at)) at = newest;
  }
  return at === null ? undefined : { prefix, bytes, at };
}

export class LogRoller {
  private policy: LogRollingPolicy = DEFAULT_LOG_ROLLING;
  private timer: ReturnType<IScheduler['setInterval']> | null = null;
  private lastRolledDay: number | null = null;

  constructor(private readonly deps: LogRollerDeps) {}

  apply(policy: LogRollingPolicy): void {
    this.policy = policy;
    this.lastRolledDay ??= Math.floor(this.deps.now() / MS_PER_DAY);
    if (this.timer === null) {
      this.timer = this.deps.scheduler().setInterval(() => { this.tick(); }, CHECK_PERIOD_MS);
    }
    this.onAppend();
  }

  onAppend(): void {
    const store = this.deps.store();
    for (const prefix of LOG_FILE_PREFIXES) {
      const current = currentLogFile(store, prefix);
      if (current !== undefined && current.bytes >= this.policy.maxFileBytes) this.roll(prefix);
    }
  }

  tick(): void {
    const now = this.deps.now();
    const day = Math.floor(now / MS_PER_DAY);
    const minutes = Math.floor((now % MS_PER_DAY) / MS_PER_MINUTE);
    const period = this.policy.schedule === 'weekly' ? 7 : 1;
    this.lastRolledDay ??= day;
    if (minutes >= this.policy.rollMinutes && day - this.lastRolledDay >= period) {
      this.rollNow();
      this.lastRolledDay = day;
    }
    this.deps.disk().purgeOlderThan(now - this.policy.maximumAgeDays * MS_PER_DAY);
  }

  rollNow(): void {
    for (const prefix of LOG_FILE_PREFIXES) this.roll(prefix);
  }

  private roll(prefix: LogFilePrefix): void {
    const store = this.deps.store();
    const current = currentLogFile(store, prefix);
    if (current === undefined) return;
    this.deps.disk().roll(prefix, current.bytes, current.at, this.deps.now());
    for (const type of typesOfLogFile(prefix)) store.deleteMatching({ type });
  }
}
