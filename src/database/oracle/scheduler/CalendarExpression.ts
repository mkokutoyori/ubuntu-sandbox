import type { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import { DAY_ABBREVIATIONS, MONTH_ABBREVIATIONS } from '../functions/dateFormatModel';
import { CalendarScanner } from './CalendarScanner';

export type CalendarFrequency =
  'YEARLY' | 'MONTHLY' | 'WEEKLY' | 'DAILY' | 'HOURLY' | 'MINUTELY' | 'SECONDLY';

export interface ScheduleName {
  readonly owner: string;
  readonly name: string;
}

export interface ScheduleReference extends ScheduleName {
  readonly offsetDays: number;
}

export interface WeekdayRule {
  readonly weekday: number;
  readonly ordinal: number;
}

export interface DateRule {
  readonly year: number | null;
  readonly month: number;
  readonly day: number;
  readonly firstOffset: number;
  readonly lastOffset: number;
}

export interface TimeRule {
  readonly hour: number | null;
  readonly minute: number;
  readonly second: number;
}

export interface CalendarExpression {
  readonly frequency: CalendarFrequency | ScheduleName;
  readonly listed: readonly ScheduleReference[] | null;
  readonly interval: number;
  readonly periods: number | null;
  readonly byPeriods: readonly number[];
  readonly months: readonly number[];
  readonly weekNumbers: readonly number[];
  readonly yearDays: readonly number[];
  readonly dates: readonly DateRule[];
  readonly monthDays: readonly number[];
  readonly weekdays: readonly WeekdayRule[];
  readonly times: readonly TimeRule[];
  readonly hours: readonly number[];
  readonly minutes: readonly number[];
  readonly seconds: readonly number[];
  readonly positions: readonly number[];
  readonly includes: readonly ScheduleReference[];
  readonly excludes: readonly ScheduleReference[];
  readonly intersects: readonly (readonly ScheduleReference[])[];
}

type Clause =
  | 'INTERVAL' | 'BYMONTH' | 'BYWEEKNO' | 'BYYEARDAY' | 'BYDATE' | 'BYMONTHDAY' | 'BYDAY' | 'BYTIME' | 'BYHOUR' | 'BYMINUTE' | 'BYSECOND'
  | 'BYSETPOS' | 'INCLUDE' | 'EXCLUDE' | 'INTERSECT' | 'PERIODS' | 'BYPERIOD';

const MAX_INTERVAL: Readonly<Record<CalendarFrequency, number>> = {
  YEARLY: 99, MONTHLY: 99, WEEKLY: 49, DAILY: 199, HOURLY: 1999, MINUTELY: 2999, SECONDLY: 7999,
};
const CLAUSES: readonly string[] = [
  'INTERVAL', 'BYMONTH', 'BYWEEKNO', 'BYYEARDAY', 'BYDATE', 'BYMONTHDAY', 'BYDAY', 'BYTIME', 'BYHOUR', 'BYMINUTE', 'BYSECOND',
  'BYSETPOS', 'INCLUDE', 'EXCLUDE', 'INTERSECT', 'PERIODS', 'BYPERIOD',
];
const REPEATABLE: readonly string[] = ['INTERVAL', 'PERIODS', 'INCLUDE', 'EXCLUDE', 'INTERSECT'];
const MAX_PERIODS = 100;
const MAX_DURATION_DAYS = 375;
const MAX_POSITION = 9999;
const LEAP_YEAR = 2024;

export const isPredefined = (frequency: CalendarFrequency | ScheduleName): frequency is CalendarFrequency => typeof frequency === 'string';
export const quotedName = ({ owner, name }: ScheduleName): string => `"${owner}"."${name}"`;
export const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

const syntaxError = (): OracleError => oracleFailure(ORACLE_ERRORS.ORA_27418);
const invalidValue = (clause: string): OracleError => oracleFailure(ORACLE_ERRORS.ORA_27414, clause);
const restricted = (restriction: string): OracleError => oracleFailure(ORACLE_ERRORS.ORA_27421, restriction);
export const incompatible = (left: string, right: string): OracleError => oracleFailure(ORACLE_ERRORS.ORA_27424, left, right);
export const frequencyName = (frequency: CalendarFrequency | ScheduleName): string => (isPredefined(frequency) ? frequency : `FREQ=${quotedName(frequency)}`);
const isFrequency = (word: string): word is CalendarFrequency => Object.keys(MAX_INTERVAL).includes(word);

class CalendarParser {
  private readonly seen = new Set<string>();
  private readonly numbers: Partial<Record<Clause, number[]>> = {};
  private readonly weekdays: WeekdayRule[] = [];
  private readonly dates: DateRule[] = [];
  private readonly times: TimeRule[] = [];
  private readonly schedules: Record<'INCLUDE' | 'EXCLUDE', ScheduleReference[]> = { INCLUDE: [], EXCLUDE: [] };
  private readonly intersects: ScheduleReference[][] = [];
  private frequency: CalendarFrequency | ScheduleName = 'DAILY';
  private listed: ScheduleReference[] | null = null;
  private interval = 1;
  private periods: number | null = null;

  constructor(private readonly owner: string) {}

  parse(text: string): CalendarExpression {
    const clauses = text.split(';');
    while (clauses.length > 1 && clauses[clauses.length - 1].trim() === '') clauses.pop();
    this.firstClause(new CalendarScanner(clauses[0]));
    for (const clause of clauses.slice(1)) this.clause(new CalendarScanner(clause));
    this.requireCompatibleClauses();
    return {
      frequency: this.frequency, listed: this.listed, interval: Math.max(1, this.interval), periods: this.periods,
      byPeriods: this.numbers.BYPERIOD ?? [], months: this.numbers.BYMONTH ?? [], weekNumbers: this.numbers.BYWEEKNO ?? [], yearDays: this.numbers.BYYEARDAY ?? [],
      dates: this.dates, monthDays: this.numbers.BYMONTHDAY ?? [], weekdays: this.weekdays, times: this.times,
      hours: this.numbers.BYHOUR ?? [], minutes: this.numbers.BYMINUTE ?? [], seconds: this.numbers.BYSECOND ?? [], positions: this.numbers.BYSETPOS ?? [],
      includes: this.schedules.INCLUDE, excludes: this.schedules.EXCLUDE, intersects: this.intersects,
    };
  }

  private firstClause(scanner: CalendarScanner): void {
    const start = scanner.position;
    const word = scanner.word();
    if (word === null) throw oracleFailure(ORACLE_ERRORS.ORA_27415);
    if (word === 'FREQ') {
      if (!scanner.take('=')) throw syntaxError();
      this.frequency = this.frequencyIn(scanner);
      this.requireEnd(scanner);
      return;
    }
    if (isFrequency(word) || CLAUSES.includes(word) || word === 'SYSDATE') throw oracleFailure(ORACLE_ERRORS.ORA_27415);
    scanner.position = start;
    this.listed = this.scheduleList(scanner, true);
    this.requireEnd(scanner);
  }

  private frequencyIn(scanner: CalendarScanner): CalendarFrequency | ScheduleName {
    const start = scanner.position;
    const word = scanner.word();
    if (word !== null && isFrequency(word)) return word;
    scanner.position = start;
    return this.scheduleName(scanner);
  }

  private clause(scanner: CalendarScanner): void {
    const key = scanner.word();
    if (key === null || key === 'FREQ') throw syntaxError();
    if (!CLAUSES.includes(key)) throw this.listed === null ? oracleFailure(ORACLE_ERRORS.ORA_27412, key) : syntaxError();
    if (!scanner.take('=')) throw syntaxError();
    if (this.seen.has(key) && !REPEATABLE.includes(key)) throw oracleFailure(ORACLE_ERRORS.ORA_27423, key);
    this.seen.add(key);
    this.value(key as Clause, scanner);
    this.requireEnd(scanner);
  }

  private value(key: Clause, scanner: CalendarScanner): void {
    switch (key) {
      case 'INTERVAL': this.interval = this.intervalIn(scanner); break;
      case 'PERIODS': this.periods = this.periodsIn(scanner); break;
      case 'BYMONTH': this.numbers.BYMONTH = this.list(scanner, () => this.month(scanner)); break;
      case 'BYDAY': this.weekdays.push(...this.list(scanner, () => this.weekday(scanner))); break;
      case 'BYDATE': this.dates.push(...this.list(scanner, () => this.date(scanner))); break;
      case 'BYTIME': this.times.push(...this.timeList(scanner)); break;
      case 'BYHOUR': this.numbers.BYHOUR = this.clockUnit(scanner, 'BYHOUR', 24); break;
      case 'BYMINUTE': this.numbers.BYMINUTE = this.clockUnit(scanner, 'BYMINUTE', 60); break;
      case 'BYSECOND': this.numbers.BYSECOND = this.clockUnit(scanner, 'BYSECONS', 60); break;
      case 'BYMONTHDAY': this.numbers.BYMONTHDAY = this.signedList(scanner, key, 31); break;
      case 'BYWEEKNO': this.numbers.BYWEEKNO = this.signedList(scanner, key, 53); break;
      case 'BYYEARDAY': this.numbers.BYYEARDAY = this.signedList(scanner, key, 366); break;
      case 'BYSETPOS': this.numbers.BYSETPOS = this.signedList(scanner, key, MAX_POSITION); break;
      case 'BYPERIOD': this.numbers.BYPERIOD = this.list(scanner, () => this.within(scanner.unsigned(), 1, MAX_PERIODS, key)); break;
      case 'INTERSECT': this.intersects.push(this.scheduleList(scanner, false)); break;
      case 'INCLUDE': case 'EXCLUDE': this.schedules[key].push(...this.scheduleList(scanner, false)); break;
    }
  }

  private intervalIn(scanner: CalendarScanner): number {
    const interval = scanner.unsigned();
    if (interval === null) throw syntaxError();
    if (isPredefined(this.frequency) && interval > MAX_INTERVAL[this.frequency]) throw restricted('MAX_FREQUENCY_INTERVAL');
    return interval;
  }

  private periodsIn(scanner: CalendarScanner): number {
    const periods = scanner.unsigned();
    if (periods === null) throw syntaxError();
    if (periods > MAX_PERIODS) throw restricted('PERIODS_LE_100');
    return periods;
  }

  private list<T>(scanner: CalendarScanner, item: () => T): T[] {
    const items = [item()];
    while (scanner.take(',')) items.push(item());
    return items;
  }

  private within(value: number | null, lowest: number, highest: number, clause: string): number {
    if (value === null || value < lowest || value > highest) throw invalidValue(clause);
    return value;
  }

  private signedList(scanner: CalendarScanner, clause: string, highest: number): number[] {
    return this.list(scanner, () => {
      const value = this.within(scanner.signed(), -highest, highest, clause);
      if (value === 0) throw invalidValue(clause);
      return value;
    });
  }

  private clockUnit(scanner: CalendarScanner, clause: string, size: number): number[] {
    return this.list(scanner, () => {
      const value = this.within(scanner.signed(), -size, size - 1, clause);
      return value < 0 ? size + value : value;
    });
  }

  private month(scanner: CalendarScanner): number {
    const word = scanner.word();
    return this.within(word === null ? scanner.unsigned() : MONTH_ABBREVIATIONS.indexOf(word) + 1, 1, 12, 'BYMONTH');
  }

  private weekday(scanner: CalendarScanner): WeekdayRule {
    const ordinal = scanner.signed() ?? 0;
    const word = scanner.word();
    const weekday = word === null ? -1 : DAY_ABBREVIATIONS.indexOf(word);
    if (weekday < 0) throw oracleFailure(ORACLE_ERRORS.ORA_27416);
    if (ordinal !== 0 && isPredefined(this.frequency)) {
      if (this.frequency !== 'YEARLY' && this.frequency !== 'MONTHLY') throw incompatible(this.frequency, `${ordinal}${word}`);
      if (Math.abs(ordinal) > (this.frequency === 'YEARLY' ? 53 : 5)) throw invalidValue('BYDAY');
    }
    return { weekday, ordinal };
  }

  private date(scanner: CalendarScanner): DateRule {
    const digits = scanner.digits();
    if (digits === null || (digits.length > 4 && digits.length !== 8)) throw invalidValue('BYDATE');
    const monthDay = Number(digits.slice(-4));
    const month = this.within(Math.floor(monthDay / 100), 1, 12, 'BYDATE');
    const day = this.within(monthDay % 100, 1, daysInMonth(LEAP_YEAR, month), 'BYDATE');
    return { year: digits.length === 8 ? Number(digits.slice(0, 4)) : null, month, day, ...this.dateShift(scanner) };
  }

  private dateShift(scanner: CalendarScanner): Pick<DateRule, 'firstOffset' | 'lastOffset'> {
    const sign = ['+', '-', '^'].find(candidate => scanner.take(candidate));
    if (sign === undefined) return { firstOffset: 0, lastOffset: 0 };
    const spans = scanner.keyword('SPAN:');
    if (!spans && sign === '^') throw invalidValue('BYDATE');
    if (!spans) scanner.keyword('OFFSET:');
    const days = this.within(scanner.durationDays(), 0, MAX_DURATION_DAYS, 'BYDATE');
    if (!spans) return sign === '-' ? { firstOffset: -days, lastOffset: -days } : { firstOffset: days, lastOffset: days };
    const further = Math.max(0, days - 1);
    if (sign === '+') return { firstOffset: 0, lastOffset: further };
    if (sign === '-') return { firstOffset: -further, lastOffset: 0 };
    const around = Math.floor(days / 2);
    return { firstOffset: -around, lastOffset: around };
  }

  private timeList(scanner: CalendarScanner): TimeRule[] {
    const rules = this.list(scanner, (): TimeRule => {
      const value = scanner.digits();
      if (value === null || value.length > 6) throw invalidValue('BYTIME');
      const packed = Number(value);
      const hour = value.length > 4 ? Math.floor(packed / 10_000) : null;
      const rule = { hour, minute: Math.floor(packed / 100) % 100, second: packed % 100 };
      if ((hour ?? 0) > 23 || rule.minute > 59 || rule.second > 59) throw invalidValue('BYTIME');
      return rule;
    });
    if (rules.some(rule => (rule.hour === null) !== (rules[0].hour === null))) throw invalidValue('BYTIME');
    return rules;
  }

  private scheduleName(scanner: CalendarScanner): ScheduleName {
    const first = scanner.name();
    if (first === null) throw syntaxError();
    if (!scanner.take('.')) return { owner: this.owner, name: first };
    const second = scanner.name();
    if (second === null) throw syntaxError();
    return { owner: first, name: second };
  }

  private scheduleList(scanner: CalendarScanner, leading: boolean): ScheduleReference[] {
    return this.list(scanner, () => {
      const schedule = this.scheduleName(scanner);
      const refusal = (): OracleError => (leading ? restricted('ALIGN_SPAN_OFFSET') : syntaxError());
      if (scanner.take('-')) {
        scanner.digits();
        throw scanner.atEnd() ? syntaxError() : refusal();
      }
      if (!scanner.take('+')) return { ...schedule, offsetDays: 0 };
      if (scanner.keyword('SPAN:')) throw refusal();
      scanner.keyword('OFFSET:');
      const start = scanner.position;
      scanner.digits();
      if (scanner.atEnd()) throw syntaxError();
      scanner.position = start;
      const days = scanner.durationDays();
      if (days === null || days > MAX_DURATION_DAYS) throw syntaxError();
      return { ...schedule, offsetDays: days };
    });
  }

  private requireEnd(scanner: CalendarScanner): void {
    if (!scanner.atEnd()) throw syntaxError();
  }

  private requireCompatibleClauses(): void {
    const { frequency } = this;
    if (this.seen.has('BYWEEKNO') && frequency !== 'YEARLY') throw oracleFailure(ORACLE_ERRORS.ORA_27417);
    if (this.seen.has('BYSETPOS') && isPredefined(frequency) && frequency !== 'YEARLY' && frequency !== 'MONTHLY') throw incompatible(frequency, 'BYSETPOS');
    if (this.times.length > 0) this.requireCompatibleTimes();
    if (this.schedules.INCLUDE.length > 0 && this.interval > 1 && isPredefined(frequency) && frequency !== 'YEARLY' && frequency !== 'MONTHLY') {
      throw restricted('INTERVAL > 1 & INCLUDE & FREQ < MONTHLY');
    }
  }

  private requireCompatibleTimes(): void {
    const [first] = this.times;
    const { frequency } = this;
    if (frequency === 'MINUTELY' || frequency === 'SECONDLY') throw incompatible(frequency, 'BYTIME');
    if (first.hour !== null) {
      const written = `BYTIME=${[first.hour, first.minute, first.second].map(part => String(part).padStart(2, '0')).join('')}`;
      if (frequency === 'HOURLY') throw incompatible(frequency, written);
      if (this.seen.has('BYHOUR')) throw incompatible(written, 'BYHOUR');
    }
    for (const finer of ['BYMINUTE', 'BYSECOND']) if (this.seen.has(finer)) throw incompatible('BYTIME', finer);
  }
}

export function parseCalendarExpression(text: string, owner: string): CalendarExpression {
  if (text === '') throw oracleFailure(ORACLE_ERRORS.ORA_27411);
  return new CalendarParser(owner.toUpperCase()).parse(text);
}

export function schedulesNamedIn({ frequency, listed, includes, excludes, intersects }: CalendarExpression): ScheduleName[] {
  return [...isPredefined(frequency) ? [] : [frequency], ...listed ?? [], ...includes, ...excludes, ...intersects.flat()];
}

export function unitUnsupportedWhenEmbedded(expression: CalendarExpression): string | null {
  const { frequency } = expression;
  if (frequency === 'HOURLY' || frequency === 'MINUTELY' || frequency === 'SECONDLY') return frequency;
  if (expression.seconds.length > 0 || expression.times.length > 0) return 'BYSECOND';
  if (expression.minutes.length > 0) return 'BYMINUTE';
  return expression.hours.length > 0 ? 'BYHOUR' : null;
}
