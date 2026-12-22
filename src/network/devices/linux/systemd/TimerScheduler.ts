import { nextElapseOf } from './CalendarSpec';

export interface TimerSpec {
  unit: string;
  activates: string;
  onActiveSec?: number;
  onBootSec?: number;
  onUnitActiveSec?: number;
  onCalendar?: string;
  persistent?: boolean;
}

export interface TimerEntry {
  unit: string;
  activates: string;
  next: Date | null;
  last: Date | null;
}

interface ArmedTimer {
  spec: TimerSpec;
  next: Date | null;
  last: Date | null;
}

export class TimerScheduler {
  private readonly armed = new Map<string, ArmedTimer>();

  constructor(private readonly zone: () => string | undefined = () => undefined) {}

  arm(spec: TimerSpec, now: Date): void {
    this.armed.set(spec.unit, { spec, next: this.initialElapse(spec, now), last: null });
  }

  rearmCalendars(now: Date): string[] {
    const caughtUp: string[] = [];
    for (const timer of this.armed.values()) {
      const { spec } = timer;
      const hasSpan = spec.onActiveSec !== undefined || spec.onBootSec !== undefined || spec.onUnitActiveSec !== undefined;
      if (spec.onCalendar === undefined || hasSpan) continue;
      if (spec.persistent === true && timer.next !== null && timer.next.getTime() <= now.getTime()) {
        caughtUp.push(spec.activates);
        timer.last = timer.next;
      }
      timer.next = nextElapseOf(spec.onCalendar, now, this.zone());
    }
    return caughtUp;
  }

  disarm(unit: string): void {
    this.armed.delete(unit);
  }

  isArmed(unit: string): boolean {
    return this.armed.has(unit);
  }

  due(now: Date): string[] {
    const fired: string[] = [];
    for (const timer of this.armed.values()) {
      if (timer.next === null || now.getTime() < timer.next.getTime()) continue;
      fired.push(timer.spec.activates);
      timer.last = now;
      timer.next = this.nextElapse(timer.spec, now);
    }
    return fired;
  }

  entries(): TimerEntry[] {
    return [...this.armed.values()]
      .map((t) => ({ unit: t.spec.unit, activates: t.spec.activates, next: t.next, last: t.last }))
      .sort((a, b) => (a.next?.getTime() ?? Infinity) - (b.next?.getTime() ?? Infinity) || a.unit.localeCompare(b.unit));
  }

  private initialElapse(spec: TimerSpec, now: Date): Date | null {
    const candidates: number[] = [];
    const span = spec.onActiveSec ?? spec.onBootSec ?? spec.onUnitActiveSec;
    if (span !== undefined) candidates.push(now.getTime() + span * 1000);
    const calendar = nextElapseOf(spec.onCalendar, now, this.zone());
    if (calendar !== null) candidates.push(calendar.getTime());
    return candidates.length > 0 ? new Date(Math.min(...candidates)) : null;
  }

  private nextElapse(spec: TimerSpec, firedAt: Date): Date | null {
    const candidates: number[] = [];
    if (spec.onUnitActiveSec !== undefined) {
      candidates.push(firedAt.getTime() + spec.onUnitActiveSec * 1000);
    }
    const calendar = nextElapseOf(spec.onCalendar, firedAt, this.zone());
    if (calendar !== null) candidates.push(calendar.getTime());
    return candidates.length > 0 ? new Date(Math.min(...candidates)) : null;
  }
}
