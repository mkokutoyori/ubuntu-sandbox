import { TimeZone } from '../../../core/time/TimeZone';
import { isDaylightSavingAt, observesDaylightSaving, partsAt, utcMsForLocal } from '../../../core/time/TimeZoneRegistry';

export type AtTimeOutcome =
  | { readonly kind: 'time'; readonly at: number }
  | { readonly kind: 'garbled'; readonly complaints: readonly string[] }
  | { readonly kind: 'past' };

type Period = 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year';

type Token =
  | { readonly kind: 'word'; readonly value: string; readonly text: string }
  | { readonly kind: 'weekday' | 'month'; readonly value: number; readonly text: string }
  | { readonly kind: 'period'; readonly value: Period; readonly text: string }
  | { readonly kind: 'digits' | 'hourmin' | 'dotted' | 'hyphen' | 'char' | 'end'; readonly text: string };

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const LONG_WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const LONG_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const PERIODS: Readonly<Record<string, Period>> = {
  min: 'minute', minute: 'minute', minutes: 'minute', hour: 'hour', hours: 'hour', day: 'day', days: 'day',
  week: 'week', weeks: 'week', month: 'month', months: 'month', year: 'year', years: 'year',
};
const WORDS = ['now', 'am', 'pm', 'noon', 'midnight', 'teatime', 'today', 'tomorrow', 'next', 'utc'];

const VOCABULARY: ReadonlyMap<string, (text: string) => Token> = new Map([
  ...WORDS.map((value) => [value, (text: string): Token => ({ kind: 'word', value, text })] as const),
  ...LONG_WEEKDAYS.flatMap((name, value) => [name, name.slice(0, 3)].map((spelling) => [spelling, (text: string): Token => ({ kind: 'weekday', value, text })] as const)),
  ...LONG_MONTHS.flatMap((name, value) => [name, name.slice(0, 3)].map((spelling) => [spelling, (text: string): Token => ({ kind: 'month', value, text })] as const)),
  ...Object.entries(PERIODS).map(([spelling, value]) => [spelling, (text: string): Token => ({ kind: 'period', value, text })] as const),
]);
const SPELLINGS = [...VOCABULARY.keys()].sort((left, right) => right.length - left.length);

const SHAPES: ReadonlyArray<readonly [RegExp, 'digits' | 'hourmin' | 'dotted' | 'hyphen']> = [
  [/^[0-9]+/, 'digits'],
  [/^[0-9]{1,2}\.[0-9]{1,2}\.[0-9]{2}([0-9]{2})?/, 'dotted'],
  [/^[0-9]{2}([0-9]{2})?-[0-9]{1,2}-[0-9]{1,2}/, 'hyphen'],
  [/^[012]?[0-9][:'h,.][0-9]{2}/i, 'hourmin'],
];

class AtLexer {
  private rest: string;
  private ahead: Token | null = null;
  lastSeen = '(empty)';

  constructor(words: readonly string[]) {
    this.rest = words.map((word) => `${word} `).join('');
  }

  peek(): Token {
    this.ahead ??= this.read();
    return this.ahead;
  }

  next(): Token {
    const token = this.peek();
    this.ahead = null;
    return token;
  }

  private read(): Token {
    this.rest = this.rest.replace(/^[ \t\n]+/, '');
    if (this.rest === '') return { kind: 'end', text: '' };
    const token = this.longestMatch();
    this.rest = this.rest.slice(token.text.length);
    this.lastSeen = token.text;
    return token;
  }

  private longestMatch(): Token {
    const lower = this.rest.toLowerCase();
    const spelling = SPELLINGS.find((candidate) => lower.startsWith(candidate));
    if (spelling !== undefined) return VOCABULARY.get(spelling)!(this.rest.slice(0, spelling.length));
    let best: Token | null = null;
    for (const [shape, kind] of SHAPES) {
      const text = shape.exec(this.rest)?.[0];
      if (text !== undefined && text.length > (best?.text.length ?? 0)) best = { kind, text };
    }
    return best ?? { kind: 'char', text: this.rest[0] };
  }
}

class GarbledTime extends Error {
  constructor(readonly reason: string) { super(reason); }
}

const isLeap = (year: number): boolean => (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0));

const daysIn = (month: number, year: number): number =>
  (month === 2 ? (isLeap(year) ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31);

const fullYear = (typed: number): number => (typed < 70 ? typed + 2000 : typed > 1900 ? typed : typed + 1900);

const isShort = (token: Token): boolean => token.kind === 'digits' && token.text.length <= 2;

class AtTimeParser {
  private year: number;
  private month: number;
  private day: number;
  private hour: number;
  private minute: number;
  private readonly weekday: number;
  private yearGiven = false;
  private timeOnly = false;

  constructor(private readonly lexer: AtLexer, now: number, private zone: TimeZone) {
    const local = partsAt(zone, now);
    this.year = local.year;
    this.month = local.month - 1;
    this.day = local.day;
    this.hour = local.hour;
    this.minute = local.minute;
    this.weekday = local.weekday;
  }

  parse(): number {
    const start = { year: this.year, month: this.month, day: this.day, hour: this.hour, minute: this.minute };
    this.base();
    this.shift();
    if (this.lexer.peek().kind !== 'end') this.syntaxError();
    if (this.timeOnly) {
      if (this.day === start.day && (this.hour < start.hour || (this.hour === start.hour && this.minute <= start.minute))) this.day++;
    } else if (!this.yearGiven && this.year === start.year
        && (this.month < start.month || (this.month === start.month && this.day < start.day))) {
      this.year++;
    }
    return this.instant();
  }

  private base(): void {
    const token = this.lexer.peek();
    if (token.kind === 'word' && token.value === 'now') {
      this.lexer.next();
      this.yearGiven = true;
      return;
    }
    const found = this.time();
    if (found === 'nothing') this.date();
    if (found !== 'time') return;
    const after = this.lexer.peek();
    if (after.kind === 'end' || (after.kind === 'char' && (after.text === '+' || after.text === '-'))) this.timeOnly = true;
    else this.date();
  }

  private time(): 'time' | 'date' | 'nothing' {
    const token = this.lexer.peek();
    if (token.kind === 'word' && (token.value === 'noon' || token.value === 'midnight' || token.value === 'teatime')) {
      this.lexer.next();
      this.hour = { noon: 12, midnight: 0, teatime: 16 }[token.value];
      this.minute = 0;
    } else if (token.kind === 'digits' && token.text.length === 4) {
      this.lexer.next();
      this.setClock(Number(token.text.slice(0, 2)), Number(token.text.slice(2)));
    } else if (token.kind === 'hourmin') {
      this.lexer.next();
      const [hour, minute] = token.text.split(/[^0-9]/).map(Number);
      this.setClock(hour, minute);
      this.meridiem();
    } else if (isShort(token)) {
      this.lexer.next();
      const after = this.lexer.peek();
      if (after.kind !== 'word' || (after.value !== 'am' && after.value !== 'pm')) {
        this.dateFromNumber(Number(token.text));
        return 'date';
      }
      if (Number(token.text) > 24) this.fail('Problem in hours specification');
      this.hour = Number(token.text);
      this.minute = 0;
      this.meridiem();
    } else {
      return 'nothing';
    }
    const zone = this.lexer.peek();
    if (zone.kind === 'word' && zone.value === 'utc') {
      this.lexer.next();
      this.zone = TimeZone.UTC;
    }
    return 'time';
  }

  private setClock(hour: number, minute: number): void {
    if (minute > 60) this.fail('Problem in minutes specification');
    if (hour > 24) this.fail('Problem in hours specification');
    this.hour = hour;
    this.minute = minute;
  }

  private meridiem(): void {
    const token = this.lexer.peek();
    if (token.kind !== 'word' || (token.value !== 'am' && token.value !== 'pm')) return;
    this.lexer.next();
    if (this.hour > 12) this.fail(`Hour too large for ${token.value.toUpperCase()}`);
    if (token.value === 'am' && this.hour === 12) this.hour = 0;
    if (token.value === 'pm' && this.hour < 12) this.hour += 12;
  }

  private date(): void {
    const token = this.lexer.next();
    if (token.kind === 'month') {
      this.month = token.value;
      const day = this.lexer.next();
      if (!isShort(day)) this.syntaxError();
      this.setDay(Number(day.text));
      if (this.lexer.peek().kind === 'char' && this.lexer.peek().text === ',') {
        this.lexer.next();
        this.yearNumber();
      } else {
        this.optionalYear();
      }
    } else if (token.kind === 'weekday') {
      this.add((6 + token.value - this.weekday) % 7 + 1, 'day');
    } else if (token.kind === 'word' && token.value === 'today') {
      return;
    } else if (token.kind === 'word' && token.value === 'tomorrow') {
      this.add(1, 'day');
    } else if (token.kind === 'word' && token.value === 'next') {
      const what = this.lexer.next();
      if (what.kind === 'period') this.add(1, this.period(what.value));
      else if (what.kind === 'weekday') this.add((6 + what.value - this.weekday) % 7 + 1, 'day');
      else this.syntaxError();
    } else if (token.kind === 'hyphen') {
      const [year, month, day] = token.text.split('-').map(Number);
      this.setDate(year, month, day);
    } else if (token.kind === 'dotted') {
      const [day, month, year] = token.text.split('.').map(Number);
      this.setDate(year, month, day);
    } else if (token.kind === 'digits' && token.text.length >= 5 && token.text.length <= 8) {
      this.concatenatedDate(token.text);
    } else if (isShort(token)) {
      this.dateFromNumber(Number(token.text));
    } else {
      this.syntaxError();
    }
  }

  private dateFromNumber(typed: number): void {
    const after = this.lexer.peek();
    if (after.kind === 'char' && after.text === '/') {
      if (typed < 1 || typed > 12) this.fail('Error in month number');
      this.month = typed - 1;
      this.lexer.next();
      const day = this.lexer.next();
      if (!isShort(day)) this.syntaxError();
      this.setDay(Number(day.text));
      const slash = this.lexer.next();
      if (slash.kind !== 'char' || slash.text !== '/') this.syntaxError();
      this.yearNumber();
      return;
    }
    this.setDay(typed);
    const month = this.lexer.next();
    if (month.kind !== 'month') this.syntaxError();
    this.month = month.value;
    this.optionalYear();
  }

  private concatenatedDate(digits: string): void {
    this.yearGiven = true;
    const monthWidth = digits.length % 2 === 1 ? 1 : 2;
    const month = Number(digits.slice(0, monthWidth));
    if (month < 1 || month > 12) this.fail('Error in month number');
    this.month = month - 1;
    this.day = Number(digits.slice(monthWidth, monthWidth + 2));
    if (this.day > 31) this.fail('Error in day of month');
    this.year = fullYear(Number(digits.slice(monthWidth + 2, monthWidth + 6)));
  }

  private setDate(year: number, month: number, day: number): void {
    this.yearGiven = true;
    if (month < 1 || month > 12) this.fail('Error in month number');
    this.month = month - 1;
    this.year = fullYear(year);
    if (day < 1 || day > daysIn(month, this.year)) this.fail('Error in day of month');
    this.day = day;
  }

  private setDay(day: number): void {
    if (day < 1 || day > 31) this.fail('Error in day of month');
    this.day = day;
  }

  private optionalYear(): void {
    const token = this.lexer.peek();
    if (token.kind === 'digits' && (token.text.length === 2 || token.text.length === 4)) this.yearNumber();
  }

  private yearNumber(): void {
    const token = this.lexer.next();
    if (token.kind !== 'digits' || (token.text.length !== 2 && token.text.length !== 4)) this.syntaxError();
    this.yearGiven = true;
    this.year = fullYear(Number(token.text));
  }

  private shift(): void {
    const sign = this.lexer.peek();
    if (sign.kind !== 'char' || (sign.text !== '+' && sign.text !== '-')) return;
    this.lexer.next();
    const amount = this.lexer.next();
    if (amount.kind !== 'digits') this.syntaxError();
    const unit = this.lexer.next();
    if (unit.kind !== 'period') this.syntaxError();
    this.add(Number(amount.text) * (sign.text === '-' ? -1 : 1), this.period((unit as { readonly value: Period }).value));
  }

  private period(period: Period): Period {
    if (period !== 'minute' && period !== 'hour') this.timeOnly = false;
    return period;
  }

  private add(count: number, period: Period): void {
    switch (period) {
      case 'minute': return this.addMilliseconds(count * MINUTE_MS);
      case 'hour': return this.addMilliseconds(count * HOUR_MS);
      case 'day': return this.addMilliseconds(count * DAY_MS);
      case 'week': return this.addMilliseconds(count * 7 * DAY_MS);
      case 'month': this.month += count; break;
      case 'year': this.year += count; break;
    }
    this.settleOn(this.instant());
  }

  private addMilliseconds(span: number): void {
    const from = this.instant();
    let to = from + span;
    if (observesDaylightSaving(this.zone, from)) {
      const before = isDaylightSavingAt(this.zone, from);
      const after = isDaylightSavingAt(this.zone, to);
      if (before && !after) to += HOUR_MS;
      else if (!before && after) to -= HOUR_MS;
    }
    this.settleOn(to);
  }

  private settleOn(at: number): void {
    const local = partsAt(this.zone, at);
    this.year = local.year;
    this.month = local.month - 1;
    this.day = local.day;
    this.hour = local.hour;
    this.minute = local.minute;
  }

  private instant(): number {
    return utcMsForLocal(this.zone, Date.UTC(this.year, this.month, this.day, this.hour, this.minute));
  }

  private syntaxError(): never {
    return this.fail('syntax error');
  }

  private fail(reason: string): never {
    throw new GarbledTime(`${reason}. Last token seen: ${this.lexer.lastSeen}`);
  }
}

export function parseAtTime(words: readonly string[], now: number, zone: TimeZone): AtTimeOutcome {
  const thisMinute = now - partsAt(zone, now).second * 1000 - (((now % 1000) + 1000) % 1000);
  try {
    const at = new AtTimeParser(new AtLexer(words), thisMinute, zone).parse();
    return at < thisMinute ? { kind: 'past' } : { kind: 'time', at };
  } catch (failure) {
    if (failure instanceof GarbledTime) return { kind: 'garbled', complaints: [failure.reason] };
    throw failure;
  }
}

export function parsePosixTime(text: string, now: number, zone: TimeZone): number | null {
  const shape = /^((?:\d{2}){0,2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\.(\d{2}))?$/.exec(text);
  if (shape === null) return null;
  const [typedYear, month, day, hour, minute, second] = [shape[1], ...shape.slice(2).map((pair) => Number(pair ?? 0))] as [string, number, number, number, number, number];
  const short = Number(typedYear);
  const year = typedYear === '' ? partsAt(zone, now).year : typedYear.length === 4 ? short : short <= 68 ? 2000 + short : 1900 + short;
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  const back = new Date(wall);
  const kept = back.getUTCMonth() === month - 1 && back.getUTCDate() === day && back.getUTCHours() === hour
    && back.getUTCMinutes() === minute && back.getUTCSeconds() === second;
  return kept ? utcMsForLocal(zone, wall) : null;
}
