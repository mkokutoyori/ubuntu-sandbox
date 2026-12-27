import type { ZoneRule } from './ZoneRule';

type SwitchDay =
  | { readonly kind: 'julian'; readonly day: number }
  | { readonly kind: 'zero-based'; readonly day: number }
  | { readonly kind: 'weekday'; readonly month: number; readonly week: number; readonly weekday: number };

interface Switch {
  readonly on: SwitchDay;
  readonly secondOfDay: number;
}

interface Period {
  readonly abbreviation: string;
  readonly offsetSeconds: number;
}

const NAME = /^(?:<([A-Za-z0-9+-]{3,})>|([A-Za-z]{3,}))/;
const OFFSET = /^([+-]?)(\d{1,2})(?::(\d{1,2})(?::(\d{1,2}))?)?/;
const RULE_TIME = /^\/([+-]?)(\d{1,3})(?::(\d{1,2})(?::(\d{1,2}))?)?/;
const DEFAULT_RULES = ',M3.2.0,M11.1.0';
const DEFAULT_SWITCH_SECOND = 2 * 3600;
const DAY_SECONDS = 86_400;

const isLeap = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
const dayNumber = (year: number, month: number, day: number): number => Date.UTC(year, month - 1, day) / 1000 / DAY_SECONDS;

function dayOfSwitch(on: SwitchDay, year: number): number {
  const newYear = dayNumber(year, 1, 1);
  if (on.kind === 'zero-based') return newYear + on.day;
  if (on.kind === 'julian') return newYear + on.day - 1 + (on.day >= 60 && isLeap(year) ? 1 : 0);
  const first = dayNumber(year, on.month, 1);
  const length = dayNumber(on.month === 12 ? year + 1 : year, on.month === 12 ? 1 : on.month + 1, 1) - first;
  let day = first + ((on.weekday - new Date(first * DAY_SECONDS * 1000).getUTCDay() + 7) % 7);
  for (let week = 1; week < on.week && day + 7 < first + length; week++) day += 7;
  return day;
}

function parseSwitchDay(text: string): { on: SwitchDay; rest: string } | null {
  const weekday = /^M(\d{1,2})\.(\d)\.(\d)/.exec(text);
  if (weekday !== null) {
    const [month, week, day] = weekday.slice(1).map(Number);
    if (month < 1 || month > 12 || week < 1 || week > 5 || day > 6) return null;
    return { on: { kind: 'weekday', month, week, weekday: day }, rest: text.slice(weekday[0].length) };
  }
  const numbered = /^(J?)(\d{1,3})/.exec(text);
  if (numbered === null) return null;
  const day = Number(numbered[2]);
  if (day > 365 || (numbered[1] === 'J' && day === 0)) return null;
  return { on: { kind: numbered[1] === 'J' ? 'julian' : 'zero-based', day }, rest: text.slice(numbered[0].length) };
}

function parseSwitch(text: string): { change: Switch; rest: string } | null {
  if (!text.startsWith(',')) return null;
  const day = parseSwitchDay(text.slice(1));
  if (day === null) return null;
  const time = RULE_TIME.exec(day.rest);
  if (time === null) return { change: { on: day.on, secondOfDay: DEFAULT_SWITCH_SECOND }, rest: day.rest };
  const seconds = Number(time[2]) * 3600 + Number(time[3] ?? 0) * 60 + Number(time[4] ?? 0);
  return { change: { on: day.on, secondOfDay: time[1] === '-' ? -seconds : seconds }, rest: day.rest.slice(time[0].length) };
}

function parseOffset(text: string): { eastSeconds: number; rest: string } | null {
  const match = OFFSET.exec(text);
  if (match === null) return null;
  const west = Math.min(Number(match[2]), 24) * 3600 + Math.min(Number(match[3] ?? 0), 59) * 60 + Math.min(Number(match[4] ?? 0), 59);
  return { eastSeconds: match[1] === '-' ? west : west === 0 ? 0 : -west, rest: text.slice(match[0].length) };
}

export class PosixZoneRule implements ZoneRule {
  private constructor(
    private readonly standard: Period,
    private readonly summer: { readonly period: Period; readonly begins: Switch; readonly ends: Switch } | null = null,
  ) {}

  static parse(text: string): PosixZoneRule {
    const name = NAME.exec(text);
    if (name === null) return new PosixZoneRule({ abbreviation: '', offsetSeconds: 0 });
    const abbreviation = name[1] ?? name[2];
    const offset = parseOffset(text.slice(name[0].length));
    if (offset === null) return new PosixZoneRule({ abbreviation, offsetSeconds: 0 });
    const standard = { abbreviation, offsetSeconds: offset.eastSeconds };
    const summerName = NAME.exec(offset.rest);
    if (summerName === null) return new PosixZoneRule(standard);
    const afterName = offset.rest.slice(summerName[0].length);
    const summerOffset = parseOffset(afterName);
    const period = { abbreviation: summerName[1] ?? summerName[2], offsetSeconds: summerOffset?.eastSeconds ?? offset.eastSeconds + 3600 };
    const rules = summerOffset?.rest ?? afterName;
    const begins = parseSwitch(rules === '' || rules === ',' ? DEFAULT_RULES : rules);
    const ends = begins === null ? null : parseSwitch(begins.rest);
    return begins === null || ends === null ? new PosixZoneRule(standard) : new PosixZoneRule(standard, { period, begins: begins.change, ends: ends.change });
  }

  offsetSecondsAt(atMs: number): number {
    return this.periodAt(atMs).offsetSeconds;
  }

  abbreviationAt(atMs: number): string {
    return this.periodAt(atMs).abbreviation;
  }

  isSummerAt(atMs: number): boolean {
    return this.periodAt(atMs) !== this.standard;
  }

  private periodAt(atMs: number): Period {
    if (this.summer === null) return this.standard;
    const { period, begins, ends } = this.summer;
    const seconds = Math.floor(atMs / 1000);
    const year = new Date(atMs).getUTCFullYear();
    const start = dayOfSwitch(begins.on, year) * DAY_SECONDS + begins.secondOfDay - this.standard.offsetSeconds;
    const end = dayOfSwitch(ends.on, year) * DAY_SECONDS + ends.secondOfDay - period.offsetSeconds;
    const summer = start > end ? seconds < end || seconds >= start : seconds >= start && seconds < end;
    return summer ? period : this.standard;
  }
}
