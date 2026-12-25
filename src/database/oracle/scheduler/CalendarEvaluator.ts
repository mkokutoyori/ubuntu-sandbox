import type { TimeZone } from '@/network/core/time/TimeZone';
import { localMsAt, utcMsForLocal } from '@/network/core/time/TimeZoneRegistry';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import {
  daysInMonth, frequencyName, incompatible, isPredefined, parseCalendarExpression, quotedName, unitUnsupportedWhenEmbedded,
  type CalendarExpression, type CalendarFrequency, type DateRule, type ScheduleName, type ScheduleReference,
} from './CalendarExpression';

export interface NamedSchedule {
  readonly repeatInterval: string | null;
  readonly startMs: number | null;
  readonly endMs: number | null;
}

export interface CalendarClock {
  wallOf(instantMs: number): number;
  instantOf(wallMs: number): number;
}

export type ScheduleFinder = (owner: string, name: string) => NamedSchedule | undefined;

export interface CalendarSetting {
  readonly owner: string;
  readonly find: ScheduleFinder;
  readonly clock: CalendarClock;
}

interface Day {
  readonly number: number;
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly weekday: number;
}

interface PeriodSpan {
  readonly key: number;
  readonly first: number;
  readonly last: number;
}

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;
const MS_PER_DAY = SECONDS_PER_DAY * MS_PER_SECOND;
const HORIZON_DAYS = 366 * 100;
const GAP_SEARCH_MS = 4 * SECONDS_PER_HOUR * MS_PER_SECOND;
const MAX_NESTING = 16;
const SUB_DAILY_SECONDS: Readonly<Partial<Record<CalendarFrequency, number>>> = { HOURLY: SECONDS_PER_HOUR, MINUTELY: SECONDS_PER_MINUTE, SECONDLY: 1 };

export function calendarClockOf(zone: TimeZone): CalendarClock {
  const wallOf = (instantMs: number): number => localMsAt(zone, instantMs);
  return {
    wallOf,
    instantOf: (wallMs) => {
      const instant = utcMsForLocal(zone, wallMs);
      if (wallOf(instant) === wallMs) return instant;
      let before = instant - GAP_SEARCH_MS;
      let after = instant + GAP_SEARCH_MS;
      while (after - before > 1) {
        const middle = Math.floor((before + after) / 2);
        if (wallOf(middle) < wallMs) before = middle; else after = middle;
      }
      return after;
    },
  };
}

export function fixedOffsetClock(offsetMinutes: number): CalendarClock {
  const shift = offsetMinutes * SECONDS_PER_MINUTE * MS_PER_SECOND;
  return { wallOf: instantMs => instantMs + shift, instantOf: wallMs => wallMs - shift };
}

const dayOf = (number: number): Day => {
  const at = new Date(number * MS_PER_DAY);
  return { number, year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate(), weekday: at.getUTCDay() };
};
const dayNumber = (year: number, month: number, day: number): number => Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
const dayNumberOfWall = (wallMs: number): number => Math.floor(wallMs / MS_PER_DAY);
const mondayOf = (day: Day): number => day.number - ((day.weekday + 6) % 7);
const isoYearOf = (day: Day): number => dayOf(mondayOf(day) + 3).year;
const isoYearStart = (year: number): number => mondayOf(dayOf(dayNumber(year, 1, 4)));
const divides = (step: number, count: number): boolean => count % step === 0;
const ascending = (values: Iterable<number>): number[] => [...new Set(values)].sort((left, right) => left - right);
const countedFromEitherEnd = (wanted: readonly number[], position: number, size: number): boolean =>
  wanted.some(value => (value > 0 ? value === position : size + value + 1 === position));

function onDate(rule: DateRule, day: Day): boolean {
  const years = rule.year === null ? [day.year - 2, day.year - 1, day.year, day.year + 1, day.year + 2] : [rule.year];
  return years.some((year) => {
    const exists = rule.day <= daysInMonth(year, rule.month);
    if (!exists && rule.firstOffset === 0 && rule.lastOffset === 0) return false;
    const base = dayNumber(year, rule.month, Math.min(rule.day, daysInMonth(year, rule.month)));
    return day.number >= base + rule.firstOffset && day.number <= base + rule.lastOffset;
  });
}

class PeriodStarts {
  private readonly starts: number[] = [];
  private scanned: number;

  constructor(private readonly schedule: DaySet, private readonly horizon: number) {
    this.scanned = schedule.firstDay;
  }

  spanOf(day: number): PeriodSpan | null {
    while (this.scanned <= this.horizon && (this.starts.length === 0 || this.starts[this.starts.length - 1] <= day)) {
      if (this.schedule.has(this.scanned)) this.starts.push(this.scanned);
      this.scanned++;
    }
    let key = this.starts.length - 1;
    while (key >= 0 && this.starts[key] > day) key--;
    return key < 0 || key + 1 >= this.starts.length ? null : { key, first: this.starts[key], last: this.starts[key + 1] - 1 };
  }
}

interface DaySet {
  readonly firstDay: number;
  has(day: number): boolean;
}

class CalendarRun {
  private readonly startDay: Day;
  private readonly startWallMs: number;
  private readonly included: readonly DaySet[];
  private readonly excluded: readonly DaySet[];
  private readonly intersected: readonly DaySet[];
  private readonly listed: DaySet | null;
  private readonly periods: PeriodStarts | null;
  private readonly chosenByPeriod = new Map<number, Map<number, number[]>>();
  private readonly seconds: readonly number[];

  constructor(
    private readonly expression: CalendarExpression, private readonly setting: CalendarSetting, private readonly startMs: number,
    private readonly embedded: boolean, private readonly nesting: number,
  ) {
    this.startWallMs = Math.floor(setting.clock.wallOf(startMs) / MS_PER_SECOND) * MS_PER_SECOND;
    this.startDay = dayOf(dayNumberOfWall(this.startWallMs));
    this.periods = isPredefined(expression.frequency) ? null : this.userPeriods(expression.frequency);
    const embed = (references: readonly ScheduleReference[]): DaySet[] => references.map(reference => this.daysOf(reference));
    this.included = embed(expression.includes);
    this.excluded = embed(expression.excludes);
    this.intersected = expression.intersects.map(clause => unionOf(embed(clause)));
    this.listed = expression.listed === null ? null : unionOf(this.listedDays(expression.listed));
    this.seconds = this.secondsOfDay();
  }

  next(afterMs: number): number | null {
    const { expression, setting } = this;
    if (expression.byPeriods.length > 0 && this.periods === null) return null;
    const start = Math.floor(this.startMs / MS_PER_SECOND) * MS_PER_SECOND;
    const fraction = this.fractionAfter(afterMs);
    const first = dayNumberOfWall(setting.clock.wallOf(Math.max(afterMs, start)));
    for (let day = first; day <= first + HORIZON_DAYS; day = this.dayFollowing(day)) {
      for (const instant of this.instantsOn(day)) if (instant >= start && instant + fraction > afterMs) return instant + fraction;
    }
    return null;
  }

  hasDay(number: number): boolean {
    if (this.expression.positions.length > 0) return this.chosenTimes(number).length > 0;
    return this.isOnCalendar(number);
  }

  private fractionAfter(afterMs: number): number {
    const { frequency, interval } = this.expression;
    if (this.jumpsPastStart(afterMs)) return 0;
    const steppedFromStart = interval > 1 && isPredefined(frequency) && frequency !== 'DAILY' && SUB_DAILY_SECONDS[frequency] === undefined;
    const source = steppedFromStart ? this.startMs : Math.max(afterMs, this.startMs);
    return source - Math.floor(source / MS_PER_SECOND) * MS_PER_SECOND;
  }

  private jumpsPastStart(afterMs: number): boolean {
    const { frequency, interval } = this.expression;
    if (interval === 1 || !isPredefined(frequency)) return false;
    const unit = frequency === 'DAILY' ? SECONDS_PER_DAY : SUB_DAILY_SECONDS[frequency];
    return unit !== undefined && afterMs - this.startMs >= interval * unit * MS_PER_SECOND;
  }

  private instantsOn(day: number): number[] {
    const { frequency } = this.expression;
    const step = isPredefined(frequency) ? SUB_DAILY_SECONDS[frequency] : undefined;
    if (step !== undefined) return this.isOnCalendar(day) ? this.steppedInstants(day, step) : [];
    const times = this.expression.positions.length > 0 ? this.chosenTimes(day) : this.isOnCalendar(day) ? this.seconds : [];
    return ascending(times.map(second => this.setting.clock.instantOf(day * MS_PER_DAY + second * MS_PER_SECOND)));
  }

  private steppedInstants(day: number, unitSeconds: number): number[] {
    const { clock } = this.setting;
    const { hours, minutes, seconds, interval } = this.expression;
    const intoUnit = this.startWallMs % (unitSeconds * MS_PER_SECOND);
    const origin = Math.floor(this.startMs / MS_PER_SECOND) * MS_PER_SECOND - intoUnit;
    const stride = unitSeconds * interval * MS_PER_SECOND;
    const dayEnd = clock.instantOf((day + 1) * MS_PER_DAY);
    const found: number[] = [];
    const stepAtOrAfter = (instant: number): number => Math.max(0, Math.ceil((instant - origin) / stride));
    let step = stepAtOrAfter(clock.instantOf(day * MS_PER_DAY));
    for (let instant = origin + step * stride; instant < dayEnd; instant = origin + step * stride) {
      const second = Math.floor((clock.wallOf(instant) % MS_PER_DAY) / MS_PER_SECOND);
      step++;
      if (hours.length > 0 && !hours.includes(Math.floor(second / SECONDS_PER_HOUR))) {
        step = Math.max(step, stepAtOrAfter(instant + (SECONDS_PER_HOUR - second % SECONDS_PER_HOUR) * MS_PER_SECOND));
      } else if (unitSeconds < SECONDS_PER_HOUR && minutes.length > 0 && !minutes.includes(Math.floor(second / SECONDS_PER_MINUTE) % 60)) {
        step = Math.max(step, stepAtOrAfter(instant + (SECONDS_PER_MINUTE - second % SECONDS_PER_MINUTE) * MS_PER_SECOND));
      } else if (unitSeconds > 1) {
        for (const inner of this.secondsWithin(unitSeconds)) found.push(instant + inner * MS_PER_SECOND);
      } else if (seconds.length === 0 || seconds.includes(second % SECONDS_PER_MINUTE)) {
        found.push(instant);
      }
    }
    return found;
  }

  private secondsWithin(unitSeconds: number): number[] {
    const { times, minutes, seconds } = this.expression;
    const startSecond = Math.floor(this.startWallMs / MS_PER_SECOND);
    const chosenSeconds = seconds.length > 0 ? seconds : [startSecond % SECONDS_PER_MINUTE];
    if (unitSeconds === SECONDS_PER_MINUTE) return ascending(chosenSeconds);
    if (times.length > 0) return ascending(times.map(time => time.minute * SECONDS_PER_MINUTE + time.second));
    const chosenMinutes = minutes.length > 0 ? minutes : [Math.floor(startSecond / SECONDS_PER_MINUTE) % 60];
    return ascending(chosenMinutes.flatMap(minute => chosenSeconds.map(second => minute * SECONDS_PER_MINUTE + second)));
  }

  private secondsOfDay(): number[] {
    if (this.embedded) return [0];
    const { times, hours } = this.expression;
    if (times.length > 0 && times[0].hour !== null) return ascending(times.map(time => (time.hour ?? 0) * SECONDS_PER_HOUR + time.minute * SECONDS_PER_MINUTE + time.second));
    const chosenHours = hours.length > 0 ? hours : [Math.floor((this.startWallMs % MS_PER_DAY) / (SECONDS_PER_HOUR * MS_PER_SECOND))];
    return ascending(chosenHours.flatMap(hour => this.secondsWithin(SECONDS_PER_HOUR).map(second => hour * SECONDS_PER_HOUR + second)));
  }

  private chosenTimes(number: number): readonly number[] {
    const span = this.spanOf(dayOf(number));
    if (span === null) return [];
    let chosen = this.chosenByPeriod.get(span.key);
    if (chosen === undefined) {
      chosen = this.positionedTimes(span);
      this.chosenByPeriod.set(span.key, chosen);
    }
    return chosen.get(number) ?? [];
  }

  private positionedTimes(span: PeriodSpan): Map<number, number[]> {
    const all: { day: number; second: number }[] = [];
    for (let day = span.first; day <= span.last; day++) if (this.isOnCalendar(day)) for (const second of this.seconds) all.push({ day, second });
    const chosen = new Map<number, number[]>();
    all.forEach(({ day, second }, index) => {
      if (countedFromEitherEnd(this.expression.positions, index + 1, all.length)) chosen.set(day, [...chosen.get(day) ?? [], second]);
    });
    return chosen;
  }

  private spanOf(day: Day): PeriodSpan | null {
    if (this.periods !== null) return this.periods.spanOf(day.number);
    if (this.expression.frequency === 'MONTHLY') {
      return { key: day.year * 12 + day.month, first: day.number - day.day + 1, last: day.number - day.day + daysInMonth(day.year, day.month) };
    }
    if (this.expression.weekNumbers.length > 0) {
      const year = isoYearOf(day);
      return { key: year, first: isoYearStart(year), last: isoYearStart(year + 1) - 1 };
    }
    return { key: day.year, first: dayNumber(day.year, 1, 1), last: dayNumber(day.year, 12, 31) };
  }

  private isOnCalendar(number: number): boolean {
    const day = dayOf(number);
    if (!this.isInChosenPeriod(day)) return false;
    const added = this.included.some(days => days.has(number)) && (this.expression.frequency !== 'MONTHLY' || this.isInChosenMonth(day));
    const excluded = this.excluded.some(days => days.has(number));
    if (this.listed !== null && !this.hasDateClause()) return (added || (this.listed.has(number) && !excluded)) && this.isIntersected(number);
    return (added || this.matchesDateClauses(day)) && this.isIntersected(number) && !excluded && (this.listed?.has(number) ?? true);
  }

  private isIntersected(number: number): boolean {
    return this.intersected.every(days => days.has(number));
  }

  private hasDateClause(): boolean {
    const { months, weekNumbers, yearDays, dates, monthDays, weekdays } = this.expression;
    return [months, weekNumbers, yearDays, dates, monthDays, weekdays].some(clause => clause.length > 0);
  }

  private isInChosenMonth(day: Day): boolean {
    return this.expression.months.length === 0 || this.expression.months.includes(day.month);
  }

  private isInChosenPeriod(day: Day): boolean {
    const { frequency, interval, byPeriods, periods } = this.expression;
    const from = this.startDay;
    if (this.periods !== null) {
      const span = this.periods.spanOf(day.number);
      if (span === null) return false;
      if (!divides(interval, span.key)) return false;
      return byPeriods.length === 0 || byPeriods.includes(span.key % (periods ?? this.namedPeriods) + 1);
    }
    switch (frequency) {
      case 'YEARLY': return divides(interval, this.expression.weekNumbers.length > 0 ? isoYearOf(day) - isoYearOf(from) : day.year - from.year);
      case 'MONTHLY': return divides(interval, (day.year - from.year) * 12 + day.month - from.month);
      case 'WEEKLY': return divides(interval, (mondayOf(day) - mondayOf(from)) / 7);
      case 'DAILY': return divides(interval, day.number - from.number);
      default: return true;
    }
  }

  private matchesDateClauses(day: Day): boolean {
    const { weekNumbers, yearDays, dates, monthDays, weekdays } = this.expression;
    if (!this.isInChosenMonth(day)) return false;
    const yearLength = dayNumber(day.year + 1, 1, 1) - dayNumber(day.year, 1, 1);
    const yearDay = day.number - dayNumber(day.year, 1, 1) + 1;
    if (weekNumbers.length + yearDays.length + dates.length + monthDays.length + weekdays.length === 0) return this.matchesStartDate(day);
    if (weekNumbers.length > 0) {
      const year = isoYearOf(day);
      const weeks = (isoYearStart(year + 1) - isoYearStart(year)) / 7;
      if (!countedFromEitherEnd(weekNumbers, (mondayOf(day) - isoYearStart(year)) / 7 + 1, weeks)) return false;
    }
    if (yearDays.length > 0 && !countedFromEitherEnd(yearDays, yearDay, yearLength)) return false;
    if (dates.length > 0 && !dates.some(rule => onDate(rule, day))) return false;
    if (monthDays.length > 0 && !countedFromEitherEnd(monthDays, day.day, daysInMonth(day.year, day.month))) return false;
    return weekdays.length === 0 || weekdays.some(rule => rule.weekday === day.weekday && (rule.ordinal === 0 || this.isOrdinalOfPeriod(rule.ordinal, day)));
  }

  private isOrdinalOfPeriod(ordinal: number, day: Day): boolean {
    const span = this.periods !== null || this.expression.frequency === 'MONTHLY' ? this.spanOf(day)
      : { first: dayNumber(day.year, 1, 1), last: dayNumber(day.year, 12, 31) };
    if (span === null) return false;
    const distance = ordinal > 0 ? day.number - span.first : span.last - day.number;
    return Math.floor(distance / 7) + 1 === Math.abs(ordinal);
  }

  private matchesStartDate(day: Day): boolean {
    const { frequency, months, includes, excludes, intersects } = this.expression;
    if (this.periods !== null) return this.periods.spanOf(day.number)?.first === day.number;
    if (frequency !== 'YEARLY' && frequency !== 'MONTHLY' && frequency !== 'WEEKLY') return true;
    if (this.embedded || includes.length + excludes.length + intersects.length > 0) return false;
    if (frequency === 'WEEKLY') return day.weekday === this.startDay.weekday;
    return day.day === this.startDay.day && (frequency === 'MONTHLY' || months.length > 0 || day.month === this.startDay.month);
  }

  private dayFollowing(number: number): number {
    const { frequency, interval, months } = this.expression;
    if (this.included.length > 0 || this.periods !== null || this.expression.weekNumbers.length > 0) return number + 1;
    const next = dayOf(number + 1);
    if (frequency === 'YEARLY' && !divides(interval, next.year - this.startDay.year)) return dayNumber(next.year + 1, 1, 1);
    if ((months.length > 0 && !months.includes(next.month))
      || (frequency === 'MONTHLY' && !divides(interval, (next.year - this.startDay.year) * 12 + next.month - this.startDay.month))) return dayNumber(next.year, next.month + 1, 1);
    return next.number;
  }

  private namedPeriods = 1;

  private userPeriods(name: ScheduleName): PeriodStarts {
    const { schedule, expression } = this.namedCalendar(name);
    if (this.expression.byPeriods.length > 0) {
      if (expression.periods === null) throw incompatible(frequencyName(name), 'BYPERIOD');
      if (this.expression.byPeriods.some(period => period > expression.periods!)) throw oracleFailure(ORACLE_ERRORS.ORA_27414, 'BYPERIOD');
    }
    this.namedPeriods = expression.periods ?? 1;
    return new PeriodStarts(this.daysOfCalendar(schedule, expression, 0), this.startDay.number + 2 * HORIZON_DAYS);
  }

  private namedCalendar(name: ScheduleName): { schedule: NamedSchedule; expression: CalendarExpression } {
    const schedule = this.setting.find(name.owner, name.name);
    if (schedule === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_27412, quotedName(name));
    if (this.nesting >= MAX_NESTING || schedule.repeatInterval === null) throw oracleFailure(ORACLE_ERRORS.ORA_27419);
    const expression = parseCalendarExpression(schedule.repeatInterval, name.owner);
    const unsupported = unitUnsupportedWhenEmbedded(expression);
    if (unsupported !== null) throw oracleFailure(ORACLE_ERRORS.ORA_27422, unsupported, quotedName(name));
    return { schedule, expression };
  }

  private listedDays(references: readonly ScheduleReference[]): DaySet[] {
    const [first, ...others] = references;
    const known = this.setting.find(first.owner, first.name) === undefined ? [] : [first];
    return [...known, ...others].map(reference => this.daysOf(reference));
  }

  private daysOf(reference: ScheduleReference): DaySet {
    const { schedule, expression } = this.namedCalendar(reference);
    return this.daysOfCalendar(schedule, expression, reference.offsetDays);
  }

  private daysOfCalendar(schedule: NamedSchedule, expression: CalendarExpression, offsetDays: number): DaySet {
    const { clock } = this.setting;
    const run = new CalendarRun(expression, this.setting, schedule.startMs ?? this.startMs, true, this.nesting + 1);
    const firstDay = schedule.startMs === null ? this.startDay.number : dayNumberOfWall(clock.wallOf(schedule.startMs));
    const highest = schedule.endMs === null ? Number.POSITIVE_INFINITY : dayNumberOfWall(clock.wallOf(schedule.endMs));
    return { firstDay: firstDay + offsetDays, has: day => day - offsetDays >= firstDay && day - offsetDays <= highest && run.hasDay(day - offsetDays) };
  }
}

const unionOf = (sets: readonly DaySet[]): DaySet => ({
  firstDay: Math.min(...sets.map(set => set.firstDay)),
  has: day => sets.some(set => set.has(day)),
});

export class Calendar {
  private constructor(private readonly expression: CalendarExpression, private readonly setting: CalendarSetting) {}

  static of(text: string, setting: CalendarSetting): Calendar {
    return new Calendar(parseCalendarExpression(text, setting.owner), setting);
  }

  nextAfter(afterMs: number, startMs: number): number | null {
    const alone = this.loneSchedule();
    if (alone === null) return new CalendarRun(this.expression, this.setting, startMs, false, 0).next(afterMs);
    const schedule = this.setting.find(alone.owner, alone.name);
    if (schedule === undefined) return null;
    if (schedule.repeatInterval === null) return null;
    const found = Calendar.of(schedule.repeatInterval, { ...this.setting, owner: alone.owner }).nextAfter(afterMs, schedule.startMs ?? startMs);
    return found !== null && schedule.endMs !== null && found > schedule.endMs ? null : found;
  }

  requireKnownSchedules(startMs: number): void {
    const alone = this.loneSchedule();
    const only = this.expression.listed?.length === 1 ? this.expression.listed[0] : null;
    if (only !== null && this.setting.find(only.owner, only.name) === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_27412, quotedName(only));
    if (alone === null) void new CalendarRun(this.expression, this.setting, startMs, false, 0);
  }

  private loneSchedule(): ScheduleReference | null {
    const { listed, months, weekNumbers, yearDays, dates, monthDays, weekdays, times, hours, minutes, seconds, includes, excludes, intersects, interval } = this.expression;
    if (listed === null || listed.length !== 1 || listed[0].offsetDays !== 0 || interval > 1) return null;
    const refined = [months, weekNumbers, yearDays, dates, monthDays, weekdays, times, hours, minutes, seconds, includes, excludes, intersects].some(clause => clause.length > 0);
    return refined ? null : listed[0];
  }
}
