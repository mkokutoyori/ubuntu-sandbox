import { sipHash24 } from '@/crypto/mac';
import { nextElapseOf, normalizeCalendar } from './CalendarSpec';
import { parseSec, USEC_PER_MSEC, USEC_PER_SEC } from './SystemdTime';
import type { UnitSettingReader } from './properties/UnitSettingReader';

const MONOTONIC_BASES = ['OnActiveSec', 'OnBootSec', 'OnStartupSec', 'OnUnitActiveSec', 'OnUnitInactiveSec'] as const;

type MonotonicBase = typeof MONOTONIC_BASES[number];
type ElapsingUnitState = 'running' | 'waiting' | 'elapsed';

const ONE_TIME_BASES: ReadonlySet<TimerBase> = new Set<TimerBase>(['OnActiveSec', 'OnBootSec', 'OnStartupSec']);
const RECURRING_BASES: ReadonlySet<TimerBase> = new Set<TimerBase>(['OnUnitActiveSec', 'OnUnitInactiveSec']);
const FIXED_DELAY_HASH_KEY = Uint8Array.from([0x51, 0x0a, 0xdb, 0x76, 0x29, 0x51, 0x42, 0xc2, 0x80, 0x35, 0xea, 0xe6, 0x8e, 0x3a, 0x37, 0xbd]);
const STAMP_DIRECTORY = '/var/lib/systemd/timers';
const stampOf = (unit: string): string => `${STAMP_DIRECTORY}/stamp-${unit}`;
const MINUTE_USEC = 60 * USEC_PER_SEC;

export type TimerBase = MonotonicBase | 'OnCalendar';

export interface TimerValue {
  readonly base: TimerBase;
  readonly usec: number;
  readonly calendar: string;
}

export interface TimerSettings {
  readonly values: readonly TimerValue[];
  readonly accuracyUsec: number;
  readonly randomUsec: number;
  readonly fixedRandomDelay: boolean;
  readonly persistent: boolean;
  readonly onClockChange: boolean;
  readonly onTimezoneChange: boolean;
  readonly remainAfterElapse: boolean;
}

export interface TriggeredUnit {
  readonly inactive: boolean;
  readonly inactiveExitUsec?: number;
  readonly inactiveEnterUsec?: number;
}

export interface TimerHost {
  nowUsec(): number;
  zone(): string | undefined;
  bootUsec(): number;
  machineId(): string;
  bootId(): string;
  triggered(unit: string): TriggeredUnit | null;
  start(unit: string): void;
  entered(timer: string, state: ElapsingUnitState | 'dead'): void;
  stampUsec(path: string): number | null;
  touchStamp(path: string): void;
  wakeIn(delayUsec: number, wake: () => void): () => void;
}

export interface TimerValueView extends TimerValue {
  readonly nextElapse: number;
}

export interface TimerView {
  readonly unit: string;
  readonly activates: string;
  readonly state: ElapsingUnitState;
  readonly values: readonly TimerValueView[];
  readonly nextRealtime: number;
  readonly nextMonotonic: number;
  readonly nextUsec: number;
  readonly lastRealtime: number;
  readonly lastMonotonic: number;
}

interface Moment {
  readonly realtime: number;
  readonly monotonic: number;
}

interface ArmedValue extends TimerValue {
  disabled: boolean;
  nextElapse: number;
}

interface ArmedTimer {
  readonly unit: string;
  activates: string;
  settings: TimerSettings;
  values: ArmedValue[];
  state: ElapsingUnitState;
  activated: Moment;
  last: Moment;
  nextRealtime: number;
  nextMonotonic: number;
  draws: number;
  cancelWake: () => void;
}

const NEVER: Moment = { realtime: 0, monotonic: 0 };
const nothing = (): void => undefined;
const isSet = (usec: number): boolean => usec > 0 && usec !== Infinity;

export function timerSettingsOf(settings: UnitSettingReader): TimerSettings {
  const values = settings.sequence([...MONOTONIC_BASES, 'OnCalendar']).flatMap(({ key, line }): TimerValue[] => {
    if (key === 'OnCalendar') {
      const calendar = normalizeCalendar(line);
      return calendar === null ? [] : [{ base: key, usec: 0, calendar }];
    }
    const span = parseSec(line);
    return span.ok ? [{ base: key as MonotonicBase, usec: span.usec, calendar: '' }] : [];
  });
  return {
    values: values.reverse(),
    accuracyUsec: settings.span('AccuracySec', MINUTE_USEC),
    randomUsec: settings.span('RandomizedDelaySec', 0),
    fixedRandomDelay: settings.boolean('FixedRandomDelay', false),
    persistent: settings.boolean('Persistent', false),
    onClockChange: settings.boolean('OnClockChange', false),
    onTimezoneChange: settings.boolean('OnTimezoneChange', false),
    remainAfterElapse: settings.boolean('RemainAfterElapse', true),
  };
}

export class TimerUnits {
  private readonly armed = new Map<string, ArmedTimer>();

  constructor(private readonly host: TimerHost) {}

  get armedCount(): number { return this.armed.size; }

  activatedUnits(): string[] { return [...this.armed.values()].map(({ activates }) => activates); }

  start(unit: string, activates: string, settings: TimerSettings): void {
    this.disarm(unit);
    const timer: ArmedTimer = {
      unit, activates, settings, values: freshValues(settings), state: 'waiting', activated: this.momentAt(),
      last: NEVER, nextRealtime: 0, nextMonotonic: 0, draws: 0, cancelWake: nothing,
    };
    this.armed.set(unit, timer);
    if (settings.persistent) this.readStamp(timer);
    this.enterWaiting(timer);
  }

  reload(unit: string, activates: string, settings: TimerSettings): void {
    const timer = this.armed.get(unit);
    if (timer === undefined) return;
    Object.assign(timer, { activates, settings, values: freshValues(settings) });
    if (timer.state === 'waiting') this.enterWaiting(timer);
  }

  restartWaiting(): void {
    for (const timer of [...this.armed.values()]) {
      timer.activated = this.momentAt();
      if (timer.state === 'waiting') this.enterWaiting(timer);
    }
  }

  bootedEarlier(): void {
    const now = this.momentAt();
    for (const timer of [...this.armed.values()]) {
      for (const lately of [timer.nextMonotonic, now.monotonic]) {
        if (timer.state !== 'waiting' || !elapsed(timer.nextMonotonic, now.monotonic)) break;
        timer.last = { realtime: lately + this.host.bootUsec(), monotonic: lately };
        this.enterWaiting(timer);
      }
    }
  }

  disarm(unit: string): void {
    this.armed.get(unit)?.cancelWake();
    this.armed.delete(unit);
  }

  dispatch(): void {
    const now = this.momentAt();
    for (const timer of [...this.armed.values()]) {
      if (timer.state === 'waiting' && (elapsed(timer.nextRealtime, now.realtime) || elapsed(timer.nextMonotonic, now.monotonic))) this.enterRunning(timer);
    }
  }

  unitChanged(unit: string): void {
    for (const timer of [...this.armed.values()]) {
      if (timer.activates !== unit) continue;
      for (const value of timer.values) if (RECURRING_BASES.has(value.base)) value.disabled = false;
      if (timer.state !== 'running' || this.host.triggered(unit)?.inactive) this.enterWaiting(timer);
    }
  }

  clockChanged(cause: 'clock' | 'timezone'): void {
    const nowUsec = this.host.nowUsec();
    for (const timer of [...this.armed.values()]) {
      if (timer.state !== 'waiting') continue;
      if (cause === 'clock' && timer.last.realtime > nowUsec) timer.last = { ...timer.last, realtime: nowUsec };
      if (cause === 'clock' ? timer.settings.onClockChange : timer.settings.onTimezoneChange) this.enterRunning(timer);
      else this.enterWaiting(timer, cause === 'clock');
    }
    this.dispatch();
  }

  view(unit: string): TimerView | null {
    const timer = this.armed.get(unit);
    if (timer === undefined) return null;
    const { activates, state, values, nextRealtime, nextMonotonic, last } = timer;
    const converted = isSet(nextMonotonic) ? nextMonotonic + this.host.bootUsec() : Infinity;
    const next = Math.min(converted, isSet(nextRealtime) ? nextRealtime : Infinity);
    const recent = last.monotonic > 0 ? { realtime: last.realtime, monotonic: Math.min(last.monotonic, this.momentAt().monotonic) } : last;
    return {
      unit, activates, state, values, nextRealtime, nextMonotonic, nextUsec: next === Infinity ? 0 : next,
      lastRealtime: recent.realtime, lastMonotonic: recent.monotonic,
    };
  }

  private momentAt(realtime = this.host.nowUsec()): Moment {
    return { realtime, monotonic: Math.max(0, realtime - this.host.bootUsec()) };
  }

  touchFirstStamp(unit: string, settings: TimerSettings): void {
    const path = stampOf(unit);
    if (settings.persistent && this.host.stampUsec(path) === null) this.host.touchStamp(path);
  }

  private readStamp(timer: ArmedTimer): void {
    const path = stampOf(timer.unit);
    const stamped = this.host.stampUsec(path);
    if (stamped === null) this.host.touchStamp(path);
    else if (stamped < this.host.nowUsec()) timer.last = { realtime: stamped, monotonic: 0 };
  }

  private enterRunning(timer: ArmedTimer): void {
    timer.last = this.momentAt();
    if (timer.settings.persistent) this.host.touchStamp(stampOf(timer.unit));
    this.enter(timer, 'running');
    this.host.start(timer.activates);
    if (this.armed.get(timer.unit) === timer && timer.state === 'running' && this.host.triggered(timer.activates)?.inactive !== false) this.enterWaiting(timer);
  }

  private enterWaiting(timer: ArmedTimer, timeChange = false): void {
    const now = this.momentAt();
    const realtimes: number[] = [];
    const monotonics: number[] = [];
    let leaveAround = false;
    for (const value of timer.values) {
      if (value.disabled) continue;
      if (value.base === 'OnCalendar') {
        const after = timer.last.realtime > 0 ? timer.last.realtime : timer.activated.realtime;
        const next = nextElapseOf(value.calendar, new Date(after / USEC_PER_MSEC), this.host.zone());
        if (next === null) continue;
        value.nextElapse = Math.max(next.getTime() * USEC_PER_MSEC, this.host.bootUsec());
        realtimes.push(value.nextElapse);
        continue;
      }
      leaveAround ||= RECURRING_BASES.has(value.base);
      const base = this.baseOf(value.base, timer, now);
      if (base === null) continue;
      value.nextElapse = base + value.usec;
      if ((timer.last.monotonic > 0 || timer.last.realtime > 0) && !timeChange && value.nextElapse <= now.monotonic && ONE_TIME_BASES.has(value.base)) {
        value.disabled = true;
        continue;
      }
      monotonics.push(value.nextElapse);
    }
    timer.nextMonotonic = monotonics.length > 0 ? this.delayed(timer, Math.min(...monotonics)) : 0;
    timer.nextRealtime = realtimes.length > 0 ? this.delayed(timer, Math.min(...realtimes)) : 0;
    const { onClockChange, onTimezoneChange, remainAfterElapse } = timer.settings;
    if (monotonics.length + realtimes.length === 0 && !onClockChange && !onTimezoneChange) {
      if (remainAfterElapse || leaveAround) this.enter(timer, 'elapsed');
      else this.enterDead(timer);
      return;
    }
    this.enter(timer, 'waiting');
    this.scheduleWake(timer, now);
  }

  private baseOf(base: MonotonicBase, timer: ArmedTimer, now: Moment): number | null {
    if (base === 'OnActiveSec') return timer.activated.monotonic;
    if (base === 'OnBootSec' || base === 'OnStartupSec') return 0;
    const triggered = this.host.triggered(timer.activates);
    const stamp = base === 'OnUnitActiveSec' ? triggered?.inactiveExitUsec : triggered?.inactiveEnterUsec;
    const since = stamp === undefined ? 0 : Math.min(now.monotonic, this.momentAt(stamp).monotonic);
    return Math.max(since, timer.last.monotonic) || null;
  }

  private delayed(timer: ArmedTimer, elapse: number): number {
    const { randomUsec, fixedRandomDelay } = timer.settings;
    if (randomUsec === 0 || elapse === Infinity) return elapse;
    const draw = fixedRandomDelay ? '' : `${this.host.bootId()}${++timer.draws}`;
    return elapse + this.delayHash(timer.unit, draw) % randomUsec;
  }

  private delayHash(unit: string, draw: string): number {
    const machineId = (this.host.machineId().match(/[0-9a-f]{2}/gi) ?? []).map((byte) => parseInt(byte, 16));
    const systemManager = 1;
    const rootUid = [0, 0, 0, 0];
    const name = new TextEncoder().encode(fullTimerName(unit) + draw);
    const digest = sipHash24(Uint8Array.from([...machineId, systemManager, ...rootUid, ...name]), FIXED_DELAY_HASH_KEY);
    return digest.slice(0, 6).reduceRight((total, byte) => total * 256 + byte, 0);
  }

  private scheduleWake(timer: ArmedTimer, now: Moment): void {
    const waits = [
      ...(isSet(timer.nextMonotonic) ? [timer.nextMonotonic - now.monotonic] : []),
      ...(isSet(timer.nextRealtime) ? [timer.nextRealtime - now.realtime] : []),
    ];
    const wait = Math.min(...waits);
    if (wait === Infinity || (wait > 0 && timer.settings.accuracyUsec >= MINUTE_USEC)) return;
    timer.cancelWake = this.host.wakeIn(Math.max(USEC_PER_MSEC, wait), () => this.dispatch());
  }

  private enter(timer: ArmedTimer, state: ElapsingUnitState): void {
    timer.cancelWake();
    timer.cancelWake = nothing;
    timer.state = state;
    if (state !== 'waiting') Object.assign(timer, { nextRealtime: Infinity, nextMonotonic: Infinity });
    this.host.entered(timer.unit, state);
  }

  private enterDead(timer: ArmedTimer): void {
    this.disarm(timer.unit);
    this.host.entered(timer.unit, 'dead');
  }
}

function elapsed(next: number, now: number): boolean {
  return isSet(next) && next <= now;
}

function freshValues({ values }: TimerSettings): ArmedValue[] {
  return values.map((value) => ({ ...value, disabled: false, nextElapse: 0 }));
}

function fullTimerName(unit: string): string {
  return unit.endsWith('.timer') ? unit : `${unit}.timer`;
}
