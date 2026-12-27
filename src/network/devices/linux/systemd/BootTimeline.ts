import { PathClock } from '@/network/core/time/PathClock';
import { formatTimespan, USEC_PER_MSEC } from './SystemdTime';

export interface BootClock {
  reach(elapsedMs: number): void;
  end(): void;
}

export interface BootTimestamps {
  readonly userspaceMs: number;
  readonly finishMs: number;
}

export function passingClock(): BootClock {
  let elapsed = 0;
  return {
    reach: (elapsedMs) => {
      PathClock.wait(elapsedMs - elapsed);
      elapsed = elapsedMs;
    },
    end: () => undefined,
  };
}

export function replayedClock(durationMs: number, shift: (byMs: number) => void): BootClock {
  return { reach: (elapsedMs) => shift(elapsedMs - durationMs), end: () => shift(0) };
}

export function startupMessage({ userspaceMs, finishMs }: BootTimestamps, bootedMs: number): string {
  const span = (ms: number): string => formatTimespan(Math.round(ms * USEC_PER_MSEC), USEC_PER_MSEC);
  return `Startup finished in ${span(userspaceMs - bootedMs)} (kernel) + ${span(finishMs - userspaceMs)} (userspace) = ${span(finishMs - bootedMs)}.`;
}

export interface BootPlan {
  readonly startsAt: ReadonlyMap<string, number>;
  readonly endsAt: ReadonlyMap<string, number>;
  readonly durationMs: number;
}

export function planBoot(units: readonly string[], predecessors: ReadonlyMap<string, ReadonlySet<string>>, readingMs: (unit: string) => number): BootPlan {
  const startsAt = new Map<string, number>();
  const endsAt = new Map<string, number>();
  let diskIsFreeAt = 0;
  let nowMs = 0;
  const isOver = (unit: string): boolean => (endsAt.get(unit) ?? Infinity) <= nowMs;
  while (startsAt.size < units.length) {
    const released = units.filter((unit) => !startsAt.has(unit) && [...predecessors.get(unit) ?? []].every(isOver));
    for (const unit of released) {
      startsAt.set(unit, nowMs);
      const reading = readingMs(unit);
      if (reading > 0) diskIsFreeAt = Math.max(nowMs, diskIsFreeAt) + reading;
      endsAt.set(unit, reading > 0 ? diskIsFreeAt : nowMs);
    }
    if (released.length > 0) continue;
    const next = Math.min(...[...endsAt.values()].filter((end) => end > nowMs));
    if (!Number.isFinite(next)) break;
    nowMs = next;
  }
  return { startsAt, endsAt, durationMs: Math.max(0, ...endsAt.values()) };
}

interface Appointment {
  readonly atMs: number;
  readonly completes: boolean;
  readonly keep: () => void;
}

export class BootAgenda {
  private readonly appointments: Appointment[] = [];

  begin(atMs: number, keep: () => void): void {
    this.insert({ atMs, keep, completes: false }, (other) => other.atMs > atMs);
  }

  complete(atMs: number, keep: () => void): void {
    this.insert({ atMs, keep, completes: true }, (other) => other.atMs > atMs || (other.atMs === atMs && !other.completes));
  }

  private insert(appointment: Appointment, comesAfter: (other: Appointment) => boolean): void {
    const place = this.appointments.findIndex(comesAfter);
    this.appointments.splice(place < 0 ? this.appointments.length : place, 0, appointment);
  }

  run(clock: BootClock): void {
    for (let next = this.appointments.shift(); next !== undefined; next = this.appointments.shift()) {
      clock.reach(next.atMs);
      next.keep();
    }
  }
}
