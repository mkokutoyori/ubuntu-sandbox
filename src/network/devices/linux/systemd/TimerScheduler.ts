import { nextElapseOf } from './CalendarSpec';
import type { TimerSettings, TimerValue } from './TimerSettings';

export interface TimerSpec extends TimerSettings {
  unit: string;
  activates: string;
}

export interface TimerEntry {
  unit: string;
  activates: string;
  next: Date | null;
  last: Date | null;
}

export interface TriggeredUnitTimes {
  startedAtMs: number;
  stoppedAtMs: number;
  inactive: boolean;
}

export interface TimerHost {
  zone(): string | undefined;
  bootedAtMs(): number;
  triggeredUnit(name: string): TriggeredUnitTimes;
  readStamp(unit: string): number | null;
  writeStamp(unit: string, atMs: number): void;
  randomDelayMs(unit: string, rangeMs: number, drawnFor: number | null): number;
}

type TimerState = 'waiting' | 'running' | 'elapsed';

interface ArmedTimer {
  readonly spec: TimerSpec;
  state: TimerState;
  activatedAtMs: number;
  activatedAtMonotonic: number;
  bootedAtMonotonic: number;
  lastTriggerMs: number;
  lastTriggerMonotonic: number;
  triggered: TriggeredUnitTimes;
  disabled: Set<TimerValue>;
  nextMonotonic: number | null;
  nextRealtime: number | null;
}

const ONE_TIME_BASES: ReadonlySet<TimerValue['base']> = new Set(['active', 'boot', 'startup']);
const UNIT_BASES: ReadonlySet<TimerValue['base']> = new Set(['unit-active', 'unit-inactive']);
const LATEST_ELAPSE_MS = 8.64e15;

const earliest = (a: number | null, b: number): number => (a === null ? b : Math.min(a, b));

export class TimerScheduler {
  private readonly armed = new Map<string, ArmedTimer>();

  constructor(private readonly host: TimerHost) {}

  arm(spec: TimerSpec, now: Date): void {
    const nowMs = now.getTime();
    const timer: ArmedTimer = {
      spec, state: 'waiting', activatedAtMs: nowMs, activatedAtMonotonic: nowMs, bootedAtMonotonic: this.host.bootedAtMs(),
      lastTriggerMs: spec.persistent ? this.persistedTrigger(spec.unit, nowMs) : 0, lastTriggerMonotonic: 0,
      triggered: this.host.triggeredUnit(spec.activates), disabled: new Set(), nextMonotonic: null, nextRealtime: null,
    };
    this.armed.set(spec.unit, timer);
    this.enterWaiting(timer, nowMs, false);
  }

  disarm(unit: string): void {
    this.armed.delete(unit);
  }

  isArmed(unit: string): boolean {
    return this.armed.has(unit);
  }

  stateOf(unit: string): TimerState | undefined {
    return this.armed.get(unit)?.state;
  }

  due(now: Date): string[] {
    const nowMs = now.getTime();
    const reached = (at: number | null): boolean => at !== null && nowMs >= at;
    return this.fire([...this.armed.values()].filter((timer) => timer.state === 'waiting' && (reached(timer.nextMonotonic) || reached(timer.nextRealtime))), nowMs);
  }

  triggeredUnitChanged(name: string, now: Date): void {
    for (const timer of this.armed.values()) {
      if (timer.spec.activates !== name) continue;
      timer.triggered = this.host.triggeredUnit(name);
      for (const value of timer.spec.values) if (UNIT_BASES.has(value.base)) timer.disabled.delete(value);
      if (timer.state !== 'running' || timer.triggered.inactive) this.enterWaiting(timer, now.getTime(), false);
    }
  }

  clockStepped(deltaMs: number, now: Date): string[] {
    const nowMs = now.getTime();
    const triggered: ArmedTimer[] = [];
    for (const timer of this.armed.values()) {
      this.shiftMonotonicReadings(timer, deltaMs);
      if (timer.state !== 'waiting') continue;
      if (timer.lastTriggerMs > nowMs) timer.lastTriggerMs = nowMs;
      if (timer.spec.onClockChange) triggered.push(timer);
      else this.enterWaiting(timer, nowMs, true);
    }
    return this.fire(triggered, nowMs);
  }

  zoneChanged(now: Date): string[] {
    const nowMs = now.getTime();
    const waiting = [...this.armed.values()].filter((timer) => timer.state === 'waiting');
    for (const timer of waiting) if (!timer.spec.onTimezoneChange) this.enterWaiting(timer, nowMs, false);
    return this.fire(waiting.filter((timer) => timer.spec.onTimezoneChange), nowMs);
  }

  finished(): string[] {
    return [...this.armed.values()].filter((timer) => timer.state === 'elapsed' && !timer.spec.remainAfterElapse && !this.dependsOnUnit(timer))
      .map((timer) => timer.spec.unit);
  }

  nextElapseMs(): number | null {
    let next: number | null = null;
    for (const timer of this.armed.values()) {
      const elapse = this.elapseOf(timer);
      if (elapse !== null) next = earliest(next, elapse);
    }
    return next;
  }

  entries(): TimerEntry[] {
    const dated = (ms: number | null): Date | null => (ms === null ? null : new Date(ms));
    return [...this.armed.values()]
      .map((timer) => ({ unit: timer.spec.unit, activates: timer.spec.activates, next: dated(this.elapseOf(timer)), last: dated(timer.lastTriggerMs || null) }))
      .sort((a, b) => (a.next?.getTime() ?? Infinity) - (b.next?.getTime() ?? Infinity) || (a.unit < b.unit ? -1 : 1));
  }

  private elapseOf(timer: ArmedTimer): number | null {
    if (timer.nextMonotonic === null) return timer.nextRealtime;
    return earliest(timer.nextRealtime, timer.nextMonotonic);
  }

  private fire(timers: readonly ArmedTimer[], nowMs: number): string[] {
    for (const timer of timers) {
      timer.lastTriggerMs = nowMs;
      timer.lastTriggerMonotonic = nowMs;
      if (timer.spec.persistent) this.host.writeStamp(timer.spec.unit, nowMs);
      timer.state = 'running';
      timer.nextMonotonic = null;
      timer.nextRealtime = null;
    }
    return timers.map((timer) => timer.spec.activates);
  }

  private persistedTrigger(unit: string, nowMs: number): number {
    const stamp = this.host.readStamp(unit);
    if (stamp === null) {
      this.host.writeStamp(unit, nowMs);
      return 0;
    }
    return stamp < nowMs ? stamp : 0;
  }

  private shiftMonotonicReadings(timer: ArmedTimer, deltaMs: number): void {
    timer.activatedAtMonotonic += deltaMs;
    timer.bootedAtMonotonic += deltaMs;
    if (timer.lastTriggerMonotonic > 0) timer.lastTriggerMonotonic += deltaMs;
    if (timer.nextMonotonic !== null) timer.nextMonotonic += deltaMs;
    const { startedAtMs, stoppedAtMs, inactive } = timer.triggered;
    timer.triggered = { startedAtMs: startedAtMs > 0 ? startedAtMs + deltaMs : 0, stoppedAtMs: stoppedAtMs > 0 ? stoppedAtMs + deltaMs : 0, inactive };
  }

  private dependsOnUnit(timer: ArmedTimer): boolean {
    return timer.spec.values.some((value) => UNIT_BASES.has(value.base));
  }

  private enterWaiting(timer: ArmedTimer, nowMs: number, timeChanged: boolean): void {
    timer.nextMonotonic = null;
    timer.nextRealtime = null;
    for (const value of timer.spec.values) {
      if (timer.disabled.has(value)) continue;
      if (value.base === 'calendar') {
        const elapse = this.calendarElapse(timer, value.expression);
        if (elapse !== null) timer.nextRealtime = earliest(timer.nextRealtime, elapse);
        continue;
      }
      const base = this.monotonicBase(timer, value.base);
      if (base <= 0) continue;
      const elapse = Math.min(base + value.usec / 1000, LATEST_ELAPSE_MS);
      if (timer.lastTriggerMs > 0 && !timeChanged && (elapse < nowMs || timer.lastTriggerMonotonic >= elapse) && ONE_TIME_BASES.has(value.base)) {
        timer.disabled.add(value);
        continue;
      }
      timer.nextMonotonic = earliest(timer.nextMonotonic, elapse);
    }
    const waits = timer.nextMonotonic !== null || timer.nextRealtime !== null || timer.spec.onClockChange || timer.spec.onTimezoneChange;
    timer.state = waits ? 'waiting' : 'elapsed';
    if (timer.nextMonotonic !== null) timer.nextMonotonic = Math.ceil(this.delayed(timer, timer.nextMonotonic));
    if (timer.nextRealtime !== null) timer.nextRealtime = Math.ceil(this.delayed(timer, timer.nextRealtime));
  }

  private calendarElapse(timer: ArmedTimer, expression: string): number | null {
    const since = timer.lastTriggerMs > 0 ? timer.lastTriggerMs : timer.activatedAtMs;
    const elapse = nextElapseOf(expression, new Date(since), this.host.zone());
    return elapse === null ? null : Math.max(elapse.getTime(), timer.bootedAtMonotonic);
  }

  private monotonicBase(timer: ArmedTimer, base: Exclude<TimerValue['base'], 'calendar'>): number {
    switch (base) {
      case 'active': return timer.activatedAtMonotonic;
      case 'boot':
      case 'startup': return timer.bootedAtMonotonic;
      case 'unit-active': return Math.max(timer.triggered.startedAtMs, timer.lastTriggerMonotonic);
      case 'unit-inactive': return Math.max(timer.triggered.stoppedAtMs, timer.lastTriggerMonotonic);
    }
  }

  private delayed(timer: ArmedTimer, elapse: number): number {
    const rangeMs = timer.spec.randomizedDelayUsec / 1000;
    if (rangeMs <= 0) return elapse;
    const drawnFor = timer.spec.fixedRandomDelay ? null : elapse;
    return Math.min(elapse + this.host.randomDelayMs(timer.spec.unit, rangeMs, drawnFor), LATEST_ELAPSE_MS);
  }
}
