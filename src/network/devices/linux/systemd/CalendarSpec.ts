import type { Tm } from '../time/Strptime';
import { systemdClock, USEC_PER_MSEC, USEC_PER_SEC, type SystemdClock, type Zone } from './SystemdTime';

interface Component {
  start: number;
  stop: number;
  repeat: number;
}

type Chain = Component[] | null;

export interface CalendarSpec {
  readonly weekdays: number;
  readonly endOfMonth: boolean;
  readonly year: Chain;
  readonly month: Chain;
  readonly day: Chain;
  readonly hour: Chain;
  readonly minute: Chain;
  readonly microsecond: Chain;
  readonly utc: boolean;
  readonly timezone: string | null;
  readonly dst: -1 | 0 | 1;
}

const MIN_YEAR = 1970;
const MAX_YEAR = 2199;
const MAX_COMPONENTS = 240;
const MAX_ITERATIONS = 1000;
const INT_MAX = 2 ** 31 - 1;
const EVERY_WEEKDAY = 0b111_1111;
const LAST_FORMATTABLE_USEC = 253_402_214_400 * USEC_PER_SEC;
const UTC_SUFFIX = ' utc';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_WORD = /^(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?=[-., ]|$)/i;

class InvalidCalendar extends Error {}

const refuse = (): never => { throw new InvalidCalendar(); };
const only = (...values: readonly number[]): Component[] => values.map((start) => ({ start, stop: -1, repeat: 0 }));

type Moments = Pick<CalendarSpec, 'weekdays' | 'month' | 'day' | 'hour' | 'minute' | 'microsecond'>;
const at = (moments: Partial<Moments>): Moments => ({ weekdays: 0, month: null, day: null, hour: only(0), minute: only(0), microsecond: only(0), ...moments });
const YEARLY = at({ month: only(1), day: only(1) });
const TWICE_A_YEAR = at({ month: only(1, 7), day: only(1) });

const SHORTHANDS: Readonly<Record<string, Moments>> = {
  minutely: at({ hour: null, minute: null }), hourly: at({ hour: null }), daily: at({}), weekly: at({ weekdays: 1 }), monthly: at({ day: only(1) }),
  annually: YEARLY, yearly: YEARLY, anually: YEARLY, quarterly: at({ month: only(1, 4, 7, 10), day: only(1) }),
  biannually: TWICE_A_YEAR, 'bi-annually': TWICE_A_YEAR, semiannually: TWICE_A_YEAR, 'semi-annually': TWICE_A_YEAR,
};

class Reader {
  at = 0;

  constructor(readonly text: string) {}

  peek(ahead = 0): string { return this.text[this.at + ahead] ?? ''; }
  startsWith(word: string): boolean { return this.text.startsWith(word, this.at); }
  ended(): boolean { return this.at >= this.text.length; }
  skipSpaces(): void { while (this.peek() === ' ') this.at++; }

  match(pattern: RegExp): string | null {
    const found = pattern.exec(this.text.slice(this.at))?.[0];
    if (found === undefined) return null;
    this.at += found.length;
    return found;
  }

  decimal(inMicroseconds: boolean): number {
    const digits = this.match(/^\d+/) ?? refuse();
    let value = Number(digits);
    if (inMicroseconds) {
      value *= USEC_PER_SEC;
      if (this.peek() === '.' && this.peek(1) !== '.') {
        this.at++;
        const fraction = this.match(/^\d+/) ?? refuse();
        value += Number(fraction.slice(0, 6).padEnd(6, '0')) + (Number(fraction[6] ?? '0') >= 5 ? 1 : 0);
      }
    }
    return value > INT_MAX ? refuse() : value;
  }

  chain(inMicroseconds: boolean): Chain {
    if (this.peek() === '*') {
      this.at++;
      return inMicroseconds ? [{ start: 0, stop: -1, repeat: USEC_PER_SEC }] : null;
    }
    const chain: Component[] = [];
    for (;;) {
      if (chain.length > MAX_COMPONENTS) refuse();
      const start = this.decimal(inMicroseconds);
      let stop = -1;
      let repeat = 0;
      if (this.startsWith('..')) {
        this.at += 2;
        stop = this.decimal(inMicroseconds);
        repeat = inMicroseconds ? USEC_PER_SEC : 1;
      }
      if (this.peek() === '/') {
        this.at++;
        repeat = this.decimal(inMicroseconds);
        if (repeat === 0) refuse();
      } else if (start > INT_MAX - repeat || (inMicroseconds && stop >= 0 && start + repeat > stop)) refuse();
      if (!['', ' ', ',', '-', '~', ':'].includes(this.peek())) refuse();
      chain.push({ start, stop, repeat });
      if (this.peek() !== ',') return chain;
      this.at++;
    }
  }
}

function readWeekdays(reader: Reader): number {
  let days = 0;
  let from = -1;
  for (let first = true; ; first = false) {
    const word = reader.match(DAY_WORD);
    if (word === null) return first ? 0 : refuse();
    const day = DAYS.findIndex((name) => word.toLowerCase().startsWith(name.toLowerCase()));
    days |= 1 << day;
    if (from > day) refuse();
    if (from >= 0) for (let between = from + 1; between < day; between++) days |= 1 << between;
    if (reader.ended()) return days;
    if (reader.peek() === ' ') {
      reader.skipSpaces();
      return days;
    }
    if (reader.peek() === ',') {
      from = -1;
      reader.at++;
    } else {
      if (from >= 0) refuse();
      const separator = reader.match(/^(?:\.\.|-)/) ?? refuse();
      from = separator === '' ? -1 : day;
    }
    if (reader.ended() || reader.peek() === ' ') {
      reader.skipSpaces();
      return from < 0 ? days : refuse();
    }
  }
}

type DateParts = Pick<CalendarSpec, 'year' | 'month' | 'day' | 'endOfMonth'>;
const ANY_DATE: DateParts = { year: null, month: null, day: null, endOfMonth: false };

function readDate(reader: Reader): DateParts {
  if (reader.ended()) return ANY_DATE;
  const from = reader.at;
  const isBreak = (): boolean => reader.ended() || reader.peek() === ' ';
  const separator = (): boolean => (reader.match(/^[-~]/) ?? refuse()) === '~';
  const first = reader.chain(false);
  if (reader.ended() || reader.peek() === ':') {
    reader.at = from;
    return ANY_DATE;
  }
  const afterFirst = separator();
  const second = reader.chain(false);
  if (isBreak()) {
    reader.skipSpaces();
    return { year: null, month: first, day: second, endOfMonth: afterFirst };
  }
  if (afterFirst) refuse();
  const endOfMonth = separator();
  const third = reader.chain(false);
  if (!isBreak()) refuse();
  reader.skipSpaces();
  return { year: first, month: second, day: third, endOfMonth };
}

function readTime(reader: Reader): Pick<CalendarSpec, 'hour' | 'minute' | 'microsecond'> {
  if (reader.ended()) return { hour: only(0), minute: only(0), microsecond: only(0) };
  const hour = reader.chain(false);
  if (reader.match(/^:/) === null) refuse();
  const minute = reader.chain(false);
  if (reader.ended()) return { hour, minute, microsecond: only(0) };
  if (reader.match(/^:/) === null) refuse();
  const microsecond = reader.chain(true);
  return reader.ended() ? { hour, minute, microsecond } : refuse();
}

const compareComponents = (a: Component, b: Component): number => a.start - b.start || a.stop - b.stop || a.repeat - b.repeat;

function normalized(chain: Chain): Chain {
  if (chain === null) return null;
  const tidied = chain.map(({ start, stop: given, repeat }) => {
    const stop = given > start && repeat > 0 ? given - ((given - start) % repeat) : given;
    return (stop > start && repeat > 0 && start + repeat > stop) || start === stop ? { start, stop: -1, repeat: 0 } : { start, stop, repeat };
  }).sort(compareComponents);
  return tidied.filter((component, index) => index === 0 || compareComponents(component, tidied[index - 1]) !== 0);
}

const fullYear = (year: number): number => (year < 0 ? year : year < 70 ? year + 2000 : year < 100 ? year + 1900 : year);

function isValid(chain: Chain, from: number, highest: number, endOfMonth = false): boolean {
  const to = endOfMonth ? highest - 3 : highest;
  return (chain ?? []).every(({ start, stop, repeat }) => {
    if (start < from || start > to || repeat > to - from) return false;
    if (stop >= 0) return stop >= from && stop <= to && start + repeat <= stop;
    return endOfMonth ? start - repeat >= from : start + repeat <= to;
  });
}

function epochSpec(reader: Reader, zone: Pick<CalendarSpec, 'timezone' | 'dst'>): CalendarSpec {
  const seconds = Number(reader.match(/^\d+/) ?? refuse());
  if (!reader.ended() || seconds * USEC_PER_SEC >= LAST_FORMATTABLE_USEC) refuse();
  const moment = new Date(seconds * 1000);
  return {
    ...zone, weekdays: 0, endOfMonth: false, utc: true, year: only(moment.getUTCFullYear()), month: only(moment.getUTCMonth() + 1), day: only(moment.getUTCDate()),
    hour: only(moment.getUTCHours()), minute: only(moment.getUTCMinutes()), microsecond: only(moment.getUTCSeconds() * USEC_PER_SEC),
  };
}

function splitZone(text: string, clock: SystemdClock): { readonly body: string } & Pick<CalendarSpec, 'utc' | 'timezone' | 'dst'> {
  const lower = text.toLowerCase();
  if (lower.endsWith(UTC_SUFFIX)) return { body: text.slice(0, -UTC_SUFFIX.length), utc: true, timezone: null, dst: -1 };
  const names = clock.local.standardAndDaylightNames();
  const local = names.findIndex((name) => name !== '' && lower.endsWith(` ${name.toLowerCase()}`));
  if (local >= 0) return { body: text.slice(0, -names[local].length - 1), utc: false, timezone: null, dst: local as 0 | 1 };
  const space = text.lastIndexOf(' ');
  const named = text.slice(space + 1);
  if (space < 0 || clock.zoneByName(named) === null) return { body: text, utc: false, timezone: null, dst: -1 };
  return { body: text.slice(0, space), utc: named === 'UTC', timezone: named === 'UTC' ? null : named, dst: -1 };
}

function read(expression: string, clock: SystemdClock): CalendarSpec {
  const { body, ...zone } = splitZone(expression, clock);
  if (body === '') refuse();
  const shorthand = Object.entries(SHORTHANDS).find(([name]) => name === body.toLowerCase())?.[1];
  if (shorthand !== undefined) return { ...zone, ...shorthand, year: null, endOfMonth: false };
  const reader = new Reader(body);
  const weekdays = readWeekdays(reader);
  if (reader.peek() === '@') {
    reader.at++;
    return { ...epochSpec(reader, zone), weekdays };
  }
  const date = readDate(reader);
  return { ...zone, weekdays, ...date, ...readTime(reader) };
}

const defaultClock = systemdClock('UTC');

export function parseCalendar(expression: string, clock: SystemdClock = defaultClock): CalendarSpec | null {
  let spec: CalendarSpec;
  try {
    spec = read(expression, clock);
  } catch (error) {
    if (error instanceof InvalidCalendar) return null;
    throw error;
  }
  const years = spec.year?.map((component) => ({ ...component, start: fullYear(component.start), stop: fullYear(component.stop) })) ?? null;
  const tidy: CalendarSpec = {
    ...spec, weekdays: spec.weekdays >= EVERY_WEEKDAY ? 0 : spec.weekdays, endOfMonth: spec.endOfMonth && spec.day !== null,
    year: normalized(years), month: normalized(spec.month), day: normalized(spec.day), hour: normalized(spec.hour), minute: normalized(spec.minute), microsecond: normalized(spec.microsecond),
  };
  const valid = isValid(tidy.year, MIN_YEAR, MAX_YEAR) && isValid(tidy.month, 1, 12) && isValid(tidy.day, 1, 31, tidy.endOfMonth)
    && isValid(tidy.hour, 0, 23) && isValid(tidy.minute, 0, 59) && isValid(tidy.microsecond, 0, 60 * USEC_PER_SEC - 1);
  return valid ? tidy : null;
}

function weekdaysText(days: number): string {
  const runs: string[] = [];
  for (let day = 0; day < DAYS.length; day++) {
    if ((days & (1 << day)) === 0) continue;
    const from = day;
    while (day + 1 < DAYS.length && (days & (1 << (day + 1))) !== 0) day++;
    runs.push(day === from ? DAYS[day] : `${DAYS[from]}${day > from + 1 ? '..' : ','}${DAYS[day]}`);
  }
  return runs.join(',');
}

function chainText(chain: Chain, width: number, unit = 1): string {
  if (chain === null || (unit > 1 && chain.length === 1 && chain[0].start === 0 && chain[0].repeat === unit && chain[0].stop < 0)) return '*';
  const fraction = (value: number): string => (value % unit > 0 ? `.${String(value % unit).padStart(6, '0')}` : '');
  const padded = (value: number): string => `${String(Math.floor(value / unit)).padStart(width, '0')}${fraction(value)}`;
  return chain.map(({ start, stop, repeat }) => (
    `${padded(start)}${stop > 0 ? `..${padded(stop)}` : ''}${repeat > 0 && !(stop > 0 && repeat === unit) ? `/${Math.floor(repeat / unit)}${fraction(repeat)}` : ''}`)).join(',');
}

function calendarText(spec: CalendarSpec, clock: SystemdClock): string {
  const zone = spec.utc ? ' UTC' : spec.timezone !== null ? ` ${spec.timezone}` : spec.dst >= 0 ? ` ${clock.local.standardAndDaylightNames()[spec.dst === 0 ? 0 : 1]}` : '';
  return `${spec.weekdays === 0 ? '' : `${weekdaysText(spec.weekdays)} `}${chainText(spec.year, 4)}-${chainText(spec.month, 2)}${spec.endOfMonth ? '~' : '-'}${chainText(spec.day, 2)}`
    + ` ${chainText(spec.hour, 2)}:${chainText(spec.minute, 2)}:${chainText(spec.microsecond, 2, USEC_PER_SEC)}${zone}`;
}

export function normalizeCalendar(expression: string, clock: SystemdClock = defaultClock): string | null {
  const spec = parseCalendar(expression, clock);
  return spec === null ? null : calendarText(spec, clock);
}

const FIELDS = ['year', 'mon', 'mday', 'hour', 'min', 'sec'] as const;
type Wall = Record<typeof FIELDS[number], number>;
type Bounds = 'kept' | 'moved' | 'refused';

class Search {
  constructor(private readonly spec: CalendarSpec, private readonly zone: Zone) {}

  secondsOf(wall: Wall): number {
    const asked = Date.UTC(wall.year, wall.mon, wall.mday, wall.hour, wall.min, wall.sec) / 1000;
    if (this.spec.dst < 0) return this.zone.mktime(wall as Tm);
    const offsets = [0, 6].map((month) => this.zone.utcOffsetSecondsAt(Date.UTC(wall.year, month, 1) / 1000)).sort((a, b) => a - b);
    return asked - offsets[this.spec.dst];
  }

  wallOf(seconds: number): Wall {
    const wall = new Date((seconds + this.zone.utcOffsetSecondsAt(seconds)) * 1000);
    return { year: wall.getUTCFullYear(), mon: wall.getUTCMonth(), mday: wall.getUTCDate(), hour: wall.getUTCHours(), min: wall.getUTCMinutes(), sec: wall.getUTCSeconds() };
  }

  normalize(wall: Wall): Wall { return this.wallOf(this.secondsOf(wall)); }

  within(wall: Wall): Bounds {
    if (wall.year > MAX_YEAR) return 'refused';
    const settled = this.normalize(wall);
    const changed = FIELDS.find((field) => settled[field] !== wall[field]);
    if (changed === undefined) return 'kept';
    if (settled[changed] < wall[changed]) return 'refused';
    Object.assign(wall, settled);
    return 'moved';
  }

  private dayFromTheEnd(wall: Wall, back: number): number {
    const last = new Date(Date.UTC(wall.year, wall.mon + 1, 1 - back));
    return last.getUTCMonth() === ((wall.mon % 12) + 12) % 12 ? last.getUTCDate() : -1;
  }

  earliest(chain: Chain, value: number, wall: Wall, isDay = false): number | null {
    if (chain === null) return value;
    let best: number | null = null;
    for (const component of chain) {
      let { start, stop } = component;
      if (isDay && this.spec.endOfMonth) {
        start = this.dayFromTheEnd(wall, component.start);
        stop = component.stop < 0 ? -1 : this.dayFromTheEnd(wall, component.stop);
        if (stop > 0) [start, stop] = [stop, start];
      }
      if (start >= value) best = best === null ? start : Math.min(best, start);
      else if (component.repeat > 0) {
        const next = start + component.repeat * Math.ceil((value - start) / component.repeat);
        if ((best === null || next < best) && (stop < 0 || next <= stop)) best = next;
      }
    }
    return best;
  }

  isOnWeekday(wall: Wall): boolean {
    if (this.spec.weekdays === 0) return true;
    const day = new Date(Date.UTC(wall.year, wall.mon, wall.mday)).getUTCDay();
    return (this.spec.weekdays & (1 << (day + 6) % 7)) !== 0;
  }

  next(afterUsec: number): number | null {
    const from = afterUsec + 1;
    let wall = this.wallOf(Math.floor(from / USEC_PER_SEC));
    let micros = from % USEC_PER_SEC;
    const { spec } = this;
    const restart = (field: typeof FIELDS[number]): void => {
      const first: Wall = { year: 0, mon: 0, mday: 1, hour: 0, min: 0, sec: 0 };
      for (const lower of FIELDS.slice(FIELDS.indexOf(field) + 1)) wall[lower] = first[lower];
      micros = 0;
    };
    const advance = (field: typeof FIELDS[number]): void => { wall[field]++; restart(field); };
    const settle = (field: typeof FIELDS[number], chain: Chain, above: typeof FIELDS[number] | null, shift = 0): 'kept' | 'again' | 'never' => {
      const found = this.earliest(chain, wall[field] + shift, wall, field === 'mday');
      if (found !== null && found - shift !== wall[field]) {
        wall[field] = found - shift;
        restart(field);
      }
      const bounds = found === null ? 'refused' : this.within(wall);
      if (bounds === 'kept') return 'kept';
      if (above === null) return 'never';
      if (bounds === 'refused') advance(above);
      return 'again';
    };
    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
      wall = this.normalize(wall);
      if (settle('year', spec.year, null) !== 'kept') return null;
      if (settle('mon', spec.month, 'year', 1) !== 'kept') continue;
      if (settle('mday', spec.day, 'mon') !== 'kept') continue;
      if (!this.isOnWeekday(wall)) {
        advance('mday');
        continue;
      }
      if (settle('hour', spec.hour, 'mday') !== 'kept') continue;
      if (settle('min', spec.minute, 'hour') !== 'kept') continue;
      const within = this.earliest(spec.microsecond, wall.sec * USEC_PER_SEC + micros, wall);
      if (within !== null) {
        wall.sec = Math.floor(within / USEC_PER_SEC);
        micros = within % USEC_PER_SEC;
      }
      const bounds = within === null ? 'refused' : this.within(wall);
      if (bounds === 'refused') advance('min');
      if (bounds === 'kept') return this.secondsOf(wall) * USEC_PER_SEC + micros;
    }
    return null;
  }
}

export function nextCalendarElapseUsec(spec: CalendarSpec, afterUsec: number, clock: SystemdClock = defaultClock): number | null {
  if (afterUsec > LAST_FORMATTABLE_USEC) return null;
  const zone = spec.utc ? clock.utc : spec.timezone !== null ? clock.zoneByName(spec.timezone) ?? clock.local : clock.local;
  return new Search(spec, zone).next(afterUsec);
}

export function nextCalendarElapse(spec: CalendarSpec, after: Date, zone = 'UTC'): Date | null {
  const next = nextCalendarElapseUsec(spec, after.getTime() * USEC_PER_MSEC, systemdClock(zone));
  return next === null ? null : new Date(next / USEC_PER_MSEC);
}

export function nextElapseOf(expression: string | undefined, after: Date, zone = 'UTC'): Date | null {
  const spec = expression === undefined ? null : parseCalendar(expression, systemdClock(zone));
  return spec === null ? null : nextCalendarElapse(spec, after, zone);
}
