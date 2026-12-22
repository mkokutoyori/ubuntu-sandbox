import { civilUtcMs } from './CivilUtc';
import { dateTokens, type DateToken, type LocalZoneName, type Meridian, type RelativeUnit } from './GnuDateTokens';
import { TimeZone } from './TimeZone';
import { isDaylightSavingAt, offsetSecondsAt, partsAt, utcMsForLocal } from './TimeZoneRegistry';

export interface GnuDateContext {
  readonly nowMs: number;
  readonly zone: TimeZone | null;
  readonly abbreviationAt?: (zone: TimeZone, atMs: number) => string;
}

const DAY_MS = 86_400_000;
const QUARTER_MS = 90 * DAY_MS;
const DAYLIGHT_SEARCH_STRIDE_MS = 601_200_000;
const DAYLIGHT_SEARCH_STEPS = 60;
const LAST_INSTANT_MS = 8.64e15;
const WIDEST_ZONE_MINUTES = 24 * 60;

interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

type Holding<K extends DateToken['kind'], Token> = Token extends { readonly kind: infer Kinds } ? (K extends Kinds ? Token : never) : never;
type KindOf<K extends DateToken['kind']> = Holding<K, DateToken>;

class InvalidDate extends Error {}

class DateItems {
  epochSeconds: number | null = null;
  year: { value: number; digits: number };
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  meridian: Meridian = '24';
  zoneMinutes = 0;
  localDaylight: boolean | null = null;
  weekday = 0;
  weekdayOrdinal = 0;
  relativeSeen = false;
  dates = 0;
  times = 0;
  days = 0;
  zones = 0;
  localZones = 0;
  dsts = 0;
  unspecifiedZones = 0;
  readonly relative: Record<RelativeUnit, number> = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0 };

  private at = 0;

  constructor(private readonly tokens: readonly DateToken[], now: WallClock, nowMilli: number) {
    this.year = { value: now.year, digits: 0 };
    this.month = now.month;
    this.day = now.day;
    this.hour = now.hour;
    this.minute = now.minute;
    this.second = now.second + nowMilli / 1000;
    if (this.takeSymbol('@')) {
      this.epochSeconds = this.seconds(true);
      if (this.peek().kind !== 'end') throw new InvalidDate();
      return;
    }
    while (this.peek().kind !== 'end') this.item();
  }

  private peek(ahead = 0): DateToken {
    return this.tokens[Math.min(this.at + ahead, this.tokens.length - 1)];
  }

  private follows<K extends DateToken['kind']>(kind: K): KindOf<K> | null {
    const token = this.peek();
    return token.kind === kind ? token as KindOf<K> : null;
  }

  private take<K extends DateToken['kind']>(kind: K): KindOf<K> | null {
    const token = this.follows(kind);
    if (token !== null) this.at++;
    return token;
  }

  private expect<K extends DateToken['kind']>(kind: K): KindOf<K> {
    const token = this.take(kind);
    if (token === null) throw new InvalidDate();
    return token;
  }

  private takeSymbol(symbol: string): boolean {
    if (this.follows('symbol')?.symbol !== symbol) return false;
    this.at++;
    return true;
  }

  private seconds(signedToo: boolean): number {
    const token = this.take('unsigned') ?? this.take('unsigned-decimal')
      ?? (signedToo ? this.take('signed') ?? this.take('signed-decimal') : null);
    if (token === null) throw new InvalidDate();
    return token.value;
  }

  private item(): void {
    const token = this.peek();
    this.at++;
    switch (token.kind) {
      case 'unsigned': return this.numberItem(token);
      case 'signed': return this.relativeItem(token.value, this.expect('unit'));
      case 'signed-decimal':
      case 'unsigned-decimal': {
        const named = this.expect('unit');
        if (named.unit !== 'second') throw new InvalidDate();
        return this.relativeItem(token.value, named);
      }
      case 'unit': return this.relativeItem(1, token);
      case 'ordinal': return this.ordinalItem(token.value);
      case 'day-shift': return this.addRelative('day', token.value);
      case 'day':
        this.takeSymbol(',');
        return this.weekdayItem(0, token.value);
      case 'month': return this.monthItem(token.value);
      case 'zone': return this.zoneItem(token.value, true);
      case 'T': return this.zoneItem(-7 * 60, false);
      case 'daylight-zone': return this.setZone(token.value + 60);
      case 'local':
        this.unspecifiedZones++;
        return undefined;
      case 'local-zone':
        this.localZones++;
        this.localDaylight = token.daylight;
        if (this.take('dst') !== null) {
          this.localDaylight = true;
          this.dsts++;
        }
        return undefined;
      default: throw new InvalidDate();
    }
  }

  private ordinalItem(value: number): void {
    const named = this.take('unit');
    if (named !== null) this.relativeItem(value, named);
    else this.weekdayItem(value, this.expect('day').value);
  }

  private weekdayItem(ordinal: number, weekday: number): void {
    this.weekdayOrdinal = ordinal;
    this.weekday = weekday;
    this.days++;
  }

  private relativeItem(amount: number, { unit, value }: KindOf<'unit'>): void {
    this.addRelative(unit, amount * value * (this.take('ago')?.value ?? 1));
  }

  private addRelative(unit: RelativeUnit, amount: number): void {
    this.relative[unit] += amount;
    this.relativeSeen = true;
  }

  private zoneItem(minutes: number, mayBeShifted: boolean): void {
    const shift = this.take('signed');
    if (shift === null) return this.setZone(mayBeShifted && this.take('dst') !== null ? minutes + 60 : minutes);
    const named = this.take('unit');
    if (named !== null) {
      this.setZone(minutes);
      return this.addRelative(named.unit, shift.value * named.value);
    }
    if (!mayBeShifted) throw new InvalidDate();
    return this.setZone(minutes + this.offsetMinutes(shift));
  }

  private setZone(minutes: number): void {
    this.zoneMinutes = minutes;
    this.zones++;
  }

  private offsetMinutes(offset: KindOf<'signed'>): number {
    const { value, digits } = offset;
    let minutes: number;
    if (this.takeSymbol(':')) {
      const typed = this.expect('unsigned').value;
      minutes = value * 60 + (value < 0 || Object.is(value, -0) ? -typed : typed);
    } else {
      const compact = digits <= 2 ? value * 100 : value;
      minutes = Math.trunc(compact / 100) * 60 + compact % 100;
    }
    if (Math.abs(minutes) > WIDEST_ZONE_MINUTES) throw new InvalidDate();
    return minutes;
  }

  private monthItem(value: number): void {
    this.dates++;
    this.month = value;
    const dayAfterDash = this.take('signed');
    if (dayAfterDash !== null) {
      const year = this.expect('signed');
      this.day = -dayAfterDash.value;
      this.year = { value: -year.value, digits: year.digits };
      return;
    }
    this.day = this.expect('unsigned').value;
    if (this.takeSymbol(',')) this.year = this.expect('unsigned');
  }

  private numberItem(first: KindOf<'unsigned'>): void {
    const next = this.peek();
    switch (next.kind) {
      case 'meridian':
        this.at++;
        return this.timeItem(first.value, 0, 0, next.meridian);
      case 'day':
        this.at++;
        return this.weekdayItem(first.value, next.value);
      case 'unit':
        this.at++;
        return this.relativeItem(first.value, next);
      case 'month':
        this.at++;
        return this.dayMonthItem(first.value, next.value);
      case 'signed':
        this.at++;
        return this.numberThenSigned(first, next);
      case 'symbol':
        if (this.takeSymbol(':')) return this.clockItem(first.value, true);
        if (this.takeSymbol('/')) return this.slashedDate(first);
        break;
      default: break;
    }
    return this.bareNumber(first);
  }

  private numberThenSigned(first: KindOf<'unsigned'>, second: KindOf<'signed'>): void {
    const named = this.take('unit');
    if (named !== null) {
      this.bareNumber(first);
      return this.addRelative(named.unit, second.value * named.value);
    }
    const third = this.take('signed');
    if (third === null) {
      this.setZone(this.offsetMinutes(second));
      return this.timeItem(first.value, 0, 0, '24');
    }
    this.dates++;
    this.year = first;
    this.month = -second.value;
    this.day = -third.value;
    if (this.take('T') === null) return undefined;
    const hour = this.expect('unsigned').value;
    if (this.takeSymbol(':')) return this.clockItem(hour, false);
    this.setZone(this.offsetMinutes(this.expect('signed')));
    return this.timeItem(hour, 0, 0, '24');
  }

  private clockItem(hour: number, mayHaveMeridian: boolean): void {
    const minute = this.expect('unsigned').value;
    const second = this.takeSymbol(':') ? this.seconds(false) : 0;
    const meridian = mayHaveMeridian ? this.take('meridian') : null;
    if (meridian !== null) return this.timeItem(hour, minute, second, meridian.meridian);
    const offset = this.take('signed');
    if (offset !== null) this.setZone(this.offsetMinutes(offset));
    return this.timeItem(hour, minute, second, '24');
  }

  private timeItem(hour: number, minute: number, second: number, meridian: Meridian): void {
    this.hour = hour;
    this.minute = minute;
    this.second = second;
    this.meridian = meridian;
    this.times++;
  }

  private slashedDate(first: KindOf<'unsigned'>): void {
    const second = this.expect('unsigned');
    const third = this.takeSymbol('/') ? this.expect('unsigned') : null;
    this.dates++;
    if (third !== null && first.digits >= 4) {
      this.year = first;
      this.month = second.value;
      this.day = third.value;
      return;
    }
    this.month = first.value;
    this.day = second.value;
    if (third !== null) this.year = third;
  }

  private dayMonthItem(day: number, month: number): void {
    this.dates++;
    this.day = day;
    this.month = month;
    const dashedYear = this.take('signed');
    if (dashedYear !== null) this.year = { value: -dashedYear.value, digits: dashedYear.digits };
    else this.year = this.take('unsigned') ?? this.year;
  }

  private bareNumber({ value, digits }: KindOf<'unsigned'>): void {
    if (this.dates > 0 && this.year.digits === 0 && !this.relativeSeen && (this.times > 0 || digits > 2)) {
      this.year = { value, digits };
      return;
    }
    if (digits > 4) {
      this.dates++;
      this.day = value % 100;
      this.month = Math.floor(value / 100) % 100;
      this.year = { value: Math.floor(value / 10_000), digits: digits - 4 };
      return;
    }
    if (digits <= 2) this.timeItem(value, 0, 0, '24');
    else this.timeItem(Math.floor(value / 100), value % 100, 0, '24');
  }

  contradictsItself(): boolean {
    return (this.times | this.dates | this.days | this.dsts
      | (this.unspecifiedZones + this.localZones + this.zones)) > 1;
  }

  civilYear(): number {
    const { value, digits } = this.year;
    if (value >= 0 && digits === 2) return value + (value < 69 ? 2000 : 1900);
    return Math.abs(value);
  }

  hourOfDay(): number {
    if (this.meridian === '24') {
      if (this.hour > 23) throw new InvalidDate();
      return this.hour;
    }
    if (this.hour < 1 || this.hour > 12) throw new InvalidDate();
    return this.hour % 12 + (this.meridian === 'pm' ? 12 : 0);
  }
}

function wallMs(wall: WallClock): number {
  return civilUtcMs(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
}

function sameClock(left: WallClock, right: WallClock): boolean {
  return left.year === right.year && left.month === right.month && left.day === right.day
    && left.hour === right.hour && left.minute === right.minute && left.second === right.second;
}

function instantOf(zone: TimeZone, wall: WallClock, daylight: boolean | null): number {
  const local = wallMs(wall);
  if (!(Math.abs(local) < LAST_INSTANT_MS - DAY_MS)) throw new InvalidDate();
  const instant = utcMsForLocal(zone, local);
  if (daylight === null || isDaylightSavingAt(zone, instant) === daylight) return instant;
  for (let step = 1; step <= DAYLIGHT_SEARCH_STEPS; step++) {
    for (const direction of [-1, 1]) {
      const neighbour = instant + direction * step * DAYLIGHT_SEARCH_STRIDE_MS;
      if (isDaylightSavingAt(zone, neighbour) === daylight) return local - offsetSecondsAt(zone, neighbour) * 1000;
    }
  }
  return instant;
}

function localZoneNames(zone: TimeZone, context: GnuDateContext): readonly LocalZoneName[] {
  if (context.abbreviationAt === undefined) return [];
  const nameAt = (atMs: number): LocalZoneName => (
    { name: context.abbreviationAt!(zone, atMs), daylight: isDaylightSavingAt(zone, atMs) });
  const current = nameAt(context.nowMs);
  for (let quarter = 1; quarter <= 3; quarter++) {
    const later = nameAt(context.nowMs + quarter * QUARTER_MS);
    if (later.daylight === current.daylight) continue;
    return later.name === current.name ? [{ name: current.name, daylight: null }] : [current, later];
  }
  return [current];
}

function splitZonePrefix(text: string): { readonly zone: TimeZone | null; readonly rest: string } {
  const match = /^TZ="((?:[^"\\]|\\["\\])*)"\s*/.exec(text);
  if (match === null) return { zone: null, rest: text };
  return {
    zone: TimeZone.parse(match[1].replace(/\\(.)/g, '$1')) ?? TimeZone.UTC,
    rest: text.slice(match[0].length),
  };
}

function resolveItems(items: DateItems, zone: TimeZone, context: GnuDateContext): number {
  if (items.epochSeconds !== null) return items.epochSeconds * 1000;
  if (items.contradictsItself()) throw new InvalidDate();
  const absolute = items.dates > 0 || items.days > 0;
  const clockKept = items.times > 0 || (items.relativeSeen && !absolute);
  const second = clockKept ? Math.floor(items.second) : 0;
  const milli = clockKept ? Math.floor((items.second - second) * 1000 + 1e-6) : 0;
  const typed: WallClock = {
    year: items.civilYear(), month: items.month, day: items.day,
    hour: clockKept ? items.hourOfDay() : 0, minute: clockKept ? items.minute : 0, second,
  };
  let daylight = absolute || items.times > 0 ? null : isDaylightSavingAt(zone, context.nowMs);
  if (items.localZones > 0) daylight = items.localDaylight;
  let instant = instantOf(zone, typed, daylight);
  const exists = sameClock(partsAt(zone, instant), typed)
    && (daylight === null || isDaylightSavingAt(zone, instant) === daylight);
  let offset = offsetSecondsAt(zone, instant);
  if (!exists) {
    if (items.zones === 0 || !sameClock(partsAt(TimeZone.UTC, wallMs(typed)), typed)) throw new InvalidDate();
    offset = items.zoneMinutes * 60;
    instant = wallMs(typed) - offset * 1000;
  }
  let day = typed.day;
  if (items.days > 0 && items.dates === 0) {
    const today = new Date(wallMs(typed)).getUTCDay();
    const ordinal = items.weekdayOrdinal - (items.weekdayOrdinal > 0 && today !== items.weekday ? 1 : 0);
    day += (items.weekday - today + 7) % 7 + 7 * ordinal;
    instant = instantOf(zone, { ...typed, day }, null);
    offset = offsetSecondsAt(zone, instant);
  }
  const { relative } = items;
  if (relative.year !== 0 || relative.month !== 0 || relative.day !== 0) {
    instant = instantOf(zone, {
      ...typed, year: typed.year + relative.year, month: typed.month + relative.month, day: day + relative.day,
    }, daylight);
    offset = offsetSecondsAt(zone, instant);
  }
  if (items.zones > 0) instant -= (items.zoneMinutes * 60 - offset) * 1000;
  return instant + milli + relative.hour * 3_600_000 + relative.minute * 60_000 + relative.second * 1000;
}

export function parseGnuDate(spec: string, context: GnuDateContext): number | null {
  const { zone: typedZone, rest } = splitZonePrefix(spec.trimStart());
  const zone = typedZone ?? context.zone ?? TimeZone.UTC;
  const tokens = dateTokens(rest === '' ? '0' : rest, localZoneNames(zone, context));
  if (tokens === null) return null;
  try {
    const items = new DateItems(tokens, partsAt(zone, context.nowMs), new Date(context.nowMs).getUTCMilliseconds());
    const instant = Math.floor(resolveItems(items, zone, context) + 1e-6);
    return Math.abs(instant) <= LAST_INSTANT_MS ? instant : null;
  } catch (error) {
    if (error instanceof InvalidDate) return null;
    throw error;
  }
}
