import {
  LEAP_YEAR_MONTHS, MAXIMUM_YEAR, SECONDS_PER_DAY, type LeapSecond, type SavingRule, type YearlyMoment, type ZoneEra,
} from './ZoneSource';

const YEARS_OF_OBSERVATIONS = 402;
const Y2038_BOUNDARY = 2 ** 31;
const OLDEST_32_BIT_TIME = -(2 ** 31);

interface TimeType {
  readonly offset: number;
  readonly isDaylight: boolean;
  readonly abbreviation: string;
  readonly inStandardTime: boolean;
  readonly inUniversalTime: boolean;
}

interface Transition {
  readonly at: number;
  type: number;
  keep: boolean;
}

interface CorrectedLeap {
  readonly at: number;
  readonly total: number;
}

interface CompiledZone {
  readonly types: readonly TimeType[];
  readonly transitions: readonly Transition[];
  readonly defaultType: number;
  readonly footer: string;
  readonly version: '2' | '3';
}

const isLeapYear = (year: number): boolean => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

function momentIn(rule: YearlyMoment, year: number): number {
  if (!Number.isFinite(year)) return year;
  const { month, day } = rule;
  const date = month === 1 && day.day === 29 && !isLeapYear(year) ? 28 : day.day;
  let days = new Date(0).setUTCFullYear(year, month, date) / (SECONDS_PER_DAY * 1000);
  if (day.kind !== 'date') {
    const weekday = (((days + 4) % 7) + 7) % 7;
    days += day.kind === 'on-or-after' ? (day.weekday - weekday + 7) % 7 : -((weekday - day.weekday + 7) % 7);
  }
  return days * SECONDS_PER_DAY + rule.timeOfDay;
}

function numericOffset(offset: number): string {
  const magnitude = Math.abs(offset);
  const [hours, minutes, seconds] = [Math.floor(magnitude / 3600), Math.floor(magnitude / 60) % 60, magnitude % 60];
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${offset < 0 ? '-' : '+'}${two(hours)}${minutes !== 0 || seconds !== 0 ? two(minutes) : ''}${seconds !== 0 ? two(seconds) : ''}`;
}

function abbreviationOf(era: ZoneEra, letters: string | null, isDaylight: boolean, save: number): string {
  const slash = era.format.indexOf('/');
  if (slash !== -1) return isDaylight ? era.format.slice(slash + 1) : era.format.slice(0, slash);
  return era.format.replace(/%[sz]/, (specifier) => (specifier === '%z' ? numericOffset(era.standardOffset + save) : letters ?? '%s'));
}

const quoted = (abbreviation: string): string => (/^[A-Za-z]+$/.test(abbreviation) ? abbreviation : `<${abbreviation}>`);

function posixOffset(offset: number): string | null {
  const magnitude = Math.abs(offset);
  const [hours, minutes, seconds] = [Math.floor(magnitude / 3600), Math.floor(magnitude / 60) % 60, magnitude % 60];
  if (hours >= 24 * 7) return null;
  const two = (value: number): string => `:${String(value).padStart(2, '0')}`;
  return `${offset < 0 ? '-' : ''}${hours}${minutes !== 0 || seconds !== 0 ? two(minutes) : ''}${seconds !== 0 ? two(seconds) : ''}`;
}

interface PosixText {
  readonly text: string;
  readonly since: number;
}

function posixRule(rule: YearlyMoment & { readonly isDaylight: boolean }, save: number, standardOffset: number): PosixText | null {
  const { month, day } = rule;
  let since = 0;
  let time = rule.timeOfDay;
  let text: string;
  if (day.kind === 'date') {
    if (month === 1 && day.day === 29) return null;
    const total = LEAP_YEAR_MONTHS.slice(0, month).reduce((sum, length, index) => sum + (index === 1 ? 28 : length), 0) + day.day;
    text = month <= 1 ? String(total - 1) : `J${total}`;
  } else {
    let weekday = day.weekday;
    let week = 5;
    if (day.kind === 'on-or-after' || day.day !== LEAP_YEAR_MONTHS[month]) {
      const shift = day.kind === 'on-or-after' ? (day.day - 1) % 7 : day.day % 7;
      if (shift !== 0) since = 2013;
      weekday = (weekday - shift + 7) % 7;
      time += shift * SECONDS_PER_DAY;
      week = day.kind === 'on-or-after' ? 1 + Math.floor((day.day - 1) / 7) : Math.floor(day.day / 7);
    }
    text = `M${month + 1}.${week}.${weekday}`;
  }
  if (rule.inUniversalTime) time += standardOffset;
  if (rule.inStandardTime && !rule.isDaylight) time += save;
  if (time === 7200) return { text, since };
  const at = posixOffset(time);
  if (at === null) return null;
  if (time < 0) since = Math.max(since, 2013);
  else if (time >= SECONDS_PER_DAY) since = Math.max(since, 1994);
  return { text: `${text}/${at}`, since };
}

function isLater(rule: SavingRule, than: SavingRule | undefined): boolean {
  if (than === undefined) return true;
  if (rule.lastYear !== than.lastYear) return rule.lastYear > than.lastYear;
  return rule.month !== than.month ? rule.month > than.month : rule.day.day > than.day.day;
}

const latestOf = (rules: readonly SavingRule[]): SavingRule | undefined => (
  rules.reduce<SavingRule | undefined>((latest, rule) => (isLater(rule, latest) ? rule : latest), undefined));

function lastingRules(era: ZoneEra): { standard?: SavingRule; daylight?: SavingRule } | null {
  const lasting = era.rules.filter((rule) => rule.lastYear === MAXIMUM_YEAR);
  const standard = lasting.filter((rule) => !rule.isDaylight);
  const daylight = lasting.filter((rule) => rule.isDaylight);
  if (standard.length > 1 || daylight.length > 1) return null;
  if (lasting.length > 0) return { standard: standard[0], daylight: daylight[0] };
  const latest = latestOf(era.rules);
  if (latest === undefined || !latest.isDaylight) return { standard: latest };
  const always = { ...latest, inStandardTime: false, inUniversalTime: false };
  return {
    daylight: { ...always, month: 0, day: { kind: 'date', day: 1 }, timeOfDay: 0 },
    standard: {
      ...always, month: 11, day: { kind: 'date', day: 31 }, timeOfDay: SECONDS_PER_DAY + latest.save, isDaylight: false, save: 0,
      letters: latestOf(era.rules.filter((rule) => !rule.isDaylight))?.letters ?? '',
    },
  };
}

function footerOf(era: ZoneEra): PosixText | null {
  const lasting = lastingRules(era);
  if (lasting === null) return null;
  const { standard, daylight } = lasting;
  if (standard === undefined && (era.rules.length !== 0 || era.fixedIsDaylight)) return null;
  const offset = posixOffset(-era.standardOffset);
  if (offset === null) return null;
  const inWinter = `${quoted(abbreviationOf(era, standard?.letters ?? '', false, 0))}${offset}`;
  if (daylight === undefined) return { text: inWinter, since: 0 };
  const summerOffset = daylight.save === 3600 ? '' : posixOffset(-(era.standardOffset + daylight.save));
  const starts = posixRule(daylight, daylight.save, era.standardOffset);
  const ends = standard === undefined ? null : posixRule(standard, daylight.save, era.standardOffset);
  if (summerOffset === null || starts === null || ends === null) return null;
  const summer = `${quoted(abbreviationOf(era, daylight.letters, true, daylight.save))}${summerOffset}`;
  return { text: `${inWinter}${summer},${starts.text},${ends.text}`, since: Math.max(starts.since, ends.since) };
}

class ZoneCompilation {
  readonly types: TimeType[] = [];
  readonly transitions: Transition[] = [];
  private defaultType = -1;
  private lastLasting = -1;

  constructor(private readonly eras: readonly ZoneEra[], private readonly truncated: boolean, private readonly leaps: readonly LeapSecond[]) {}

  private typeOf(offset: number, isDaylight: boolean, abbreviation: string, moment: { inStandardTime: boolean; inUniversalTime: boolean }): number {
    const { inStandardTime, inUniversalTime } = moment;
    const known = this.types.findIndex((type) => type.offset === offset && type.isDaylight === isDaylight && type.abbreviation === abbreviation
      && type.inStandardTime === inStandardTime && type.inUniversalTime === inUniversalTime);
    return known === -1 ? this.types.push({ offset, isDaylight, abbreviation, inStandardTime, inUniversalTime }) - 1 : known;
  }

  private years(extended: boolean): { first: number; last: number; observedLast: number } {
    const named = this.eras.flatMap((era, index) => [
      ...(index < this.eras.length - 1 && era.until !== null ? [era.until.year] : []), ...era.rules.flatMap((rule) => [rule.firstYear, rule.lastYear]),
    ]).filter(Number.isFinite);
    const leapYears = this.leaps.map((leap) => new Date(leap.at * 1000 - 1).getUTCFullYear());
    const known = [1970, ...named, ...leapYears, ...(leapYears.length === 0 ? [] : [Math.max(...leapYears) + 1])];
    const alwaysTheSame = this.eras.length === 1 && this.eras[0].rules.every((rule) => !Number.isFinite(rule.firstYear) && !Number.isFinite(rule.lastYear));
    let [first, last] = [Math.min(...known), Math.max(...known)];
    if (extended) [first, last] = alwaysTheSame ? [1900, 1900 + YEARS_OF_OBSERVATIONS] : [first - YEARS_OF_OBSERVATIONS, last + YEARS_OF_OBSERVATIONS];
    return { first: Math.min(first, 1900), last: Math.max(last, 2038), observedLast: last };
  }

  compile(): CompiledZone {
    const footer = this.truncated ? null : footerOf(this.eras[this.eras.length - 1]);
    const { first, last, observedLast } = this.years(footer === null);
    let start: { at: number; inStandardTime: boolean; inUniversalTime: boolean } | null = null;
    for (const [index, era] of this.eras.entries()) {
      start = this.addEra(era, index < this.eras.length - 1, start, first, last, observedLast);
    }
    if (this.lastLasting >= 0) this.transitions[this.lastLasting].keep = true;
    if (footer === null) this.closeExtension(last);
    return {
      types: this.types, transitions: this.optimized(), defaultType: Math.max(this.defaultType, 0), footer: footer?.text ?? '',
      version: footer !== null && footer.since >= 2013 ? '3' : '2',
    };
  }

  private closeExtension(lastYear: number): void {
    const newYear = (year: number): number => Date.UTC(year, 0, 1) / 1000;
    const latest = this.transitions.reduce<Transition | undefined>((known, each) => (known === undefined || each.at > known.at ? each : known), undefined);
    if (latest !== undefined && latest.at >= newYear(lastYear - 1)) return;
    this.transitions.push({ at: newYear(lastYear + 1), type: latest?.type ?? Math.max(this.defaultType, 0), keep: true });
  }

  private addEra(
    era: ZoneEra, ends: boolean, start: { at: number; inStandardTime: boolean; inUniversalTime: boolean } | null,
    firstYear: number, lastYear: number, observedLastYear: number,
  ): { at: number; inStandardTime: boolean; inUniversalTime: boolean } | null {
    let pendingStart = start;
    const atStart = start ?? { inStandardTime: false, inUniversalTime: false };
    let save = 0;
    let startAbbreviation = '';
    let startOffset = era.standardOffset;
    const until = era.until === null ? Infinity : momentIn(era.until.moment, era.until.year);
    const untilInstant = (): number => until - (era.until?.moment.inUniversalTime === true ? 0 : era.standardOffset) - (era.until?.moment.inStandardTime === true ? 0 : save);
    if (era.rules.length === 0) {
      save = era.fixedSave;
      const type = this.typeOf(era.standardOffset + save, era.fixedIsDaylight, abbreviationOf(era, null, era.fixedIsDaylight, save), atStart);
      if (pendingStart !== null) this.transitions.push({ at: pendingStart.at, type, keep: false });
      else this.defaultType = type;
      pendingStart = null;
    } else {
      for (let year = firstYear; year <= lastYear && !(ends && era.until !== null && year > era.until.year); year++) {
        const due = era.rules.filter((rule) => year >= rule.firstYear && year <= rule.lastYear)
          .map((rule) => ({ rule, local: momentIn(rule, year) })).filter(({ local }) => local < Y2038_BOUNDARY || year <= observedLastYear);
        while (due.length > 0) {
          const limit = ends ? untilInstant() : Infinity;
          const instantOf = ({ rule, local }: typeof due[number]): number => local - (rule.inUniversalTime ? 0 : era.standardOffset) - (rule.inStandardTime ? 0 : save);
          const next = due.reduce((earliest, each) => (instantOf(each) < instantOf(earliest) ? each : earliest));
          const at = instantOf(next);
          due.splice(due.indexOf(next), 1);
          if (ends && at >= limit) break;
          const { rule } = next;
          save = rule.save;
          if (pendingStart !== null && at === pendingStart.at) pendingStart = null;
          const abbreviation = abbreviationOf(era, rule.letters, rule.isDaylight, rule.save);
          if (pendingStart !== null) {
            if (at < pendingStart.at) {
              startOffset = era.standardOffset + save;
              startAbbreviation = abbreviation;
              continue;
            }
            if (startAbbreviation === '' && startOffset === era.standardOffset + save) startAbbreviation = abbreviation;
          }
          const type = this.typeOf(era.standardOffset + rule.save, rule.isDaylight, abbreviation, rule);
          if (this.defaultType < 0 && !rule.isDaylight) this.defaultType = type;
          if (rule.lastYear === MAXIMUM_YEAR && !(this.lastLasting >= 0 && at < this.transitions[this.lastLasting].at)) this.lastLasting = this.transitions.length;
          this.transitions.push({ at, type, keep: false });
        }
      }
    }
    if (pendingStart !== null) {
      if (startAbbreviation === '' && !/[%/]/.test(era.format)) startAbbreviation = era.format;
      const isDaylight = startOffset !== era.standardOffset;
      const type = this.typeOf(startOffset, isDaylight, startAbbreviation, atStart);
      if (this.defaultType < 0 && !isDaylight) this.defaultType = type;
      this.transitions.push({ at: pendingStart.at, type, keep: false });
    }
    if (!ends || era.until === null) return null;
    const { inStandardTime, inUniversalTime } = era.until.moment;
    return { at: until - (inStandardTime ? 0 : save) - (inUniversalTime ? 0 : era.standardOffset), inStandardTime, inUniversalTime };
  }

  private optimized(): Transition[] {
    const kept: Transition[] = [];
    for (const each of [...this.transitions].sort((a, b) => a.at - b.at)) {
      const previous = kept[kept.length - 1];
      const before = this.types[kept.length < 2 ? 0 : kept[kept.length - 2].type];
      if (previous !== undefined && each.at + this.types[previous.type].offset <= previous.at + before.offset) {
        previous.type = each.type;
        continue;
      }
      const same = previous !== undefined && !each.keep && this.sameTime(this.types[previous.type], this.types[each.type]);
      if (!same) kept.push({ ...each });
    }
    return kept;
  }

  private sameTime(a: TimeType, b: TimeType): boolean {
    return a.offset === b.offset && a.isDaylight === b.isDaylight && a.abbreviation === b.abbreviation;
  }
}

function correctedLeaps(leaps: readonly LeapSecond[]): CorrectedLeap[] {
  let total = 0;
  return leaps.map(({ at, correction }) => {
    const shifted = at + total;
    total += correction;
    return { at: shifted, total };
  });
}

class TzifWriter {
  private readonly bytes: number[] = [];

  byte(value: number): void { this.bytes.push(value & 0xff); }

  text(value: string): void { for (const char of value) this.byte(char.charCodeAt(0)); }

  int32(value: number): void { for (const shift of [24, 16, 8, 0]) this.byte(value >> shift); }

  time(value: number, wide: boolean): void {
    if (wide) this.int32(Math.floor(value / 2 ** 32));
    this.int32(value | 0);
  }

  finished(): Uint8Array { return Uint8Array.from(this.bytes); }
}

interface NumberedTransition { readonly at: number; readonly type: number }

function writeBlock(
  out: TzifWriter, zone: CompiledZone, all: readonly NumberedTransition[], leaps: readonly CorrectedLeap[], wide: boolean, latest: number,
): void {
  const visible = (at: number): boolean => wide || (at >= OLDEST_32_BIT_TIME && at <= Y2038_BOUNDARY);
  const firstVisible = all.findIndex(({ at }) => visible(at) || at > OLDEST_32_BIT_TIME);
  const first = wide ? 0 : Math.max((firstVisible === -1 ? all.length : firstVisible) - 1, 0);
  const lastTime = Math.min(latest, wide ? Infinity : Y2038_BOUNDARY - 1);
  const transitions = all.slice(first).filter(({ at }) => at <= lastTime + 1);
  const closed = Number.isFinite(latest) && (wide || latest < Y2038_BOUNDARY - 1) && transitions[transitions.length - 1]?.at !== latest + 1;
  const types = [...zone.types];
  const used = new Set([zone.defaultType, ...transitions.map(({ type }) => type)]);
  const firstUsed = Math.min(...used);
  const swapped = (index: number): number => (index === firstUsed ? zone.defaultType : index === zone.defaultType ? firstUsed : index);
  for (const isDaylight of [true, false]) {
    const recent = [...transitions].reverse().find(({ type }) => types[type].isDaylight === isDaylight)?.type;
    let last: number | undefined;
    for (let index = firstUsed; index < zone.types.length; index++) {
      if (used.has(swapped(index)) && types[swapped(index)].isDaylight === isDaylight) last = index;
    }
    if (recent === undefined || last === undefined || last === recent || types[last].offset === types[recent].offset) continue;
    used.add(types.push(types[recent]) - 1);
  }
  const order: number[] = [];
  for (let index = firstUsed; index < types.length; index++) {
    if (used.has(index)) order.push(swapped(index));
  }
  const numbers = new Map(order.map((type, position) => [type, position]));
  let designations = '';
  const places = new Map<string, number>();
  const kept = types.map((type, index) => ({ type, index })).filter(({ index }) => used.has(index));
  for (const { type: { abbreviation } } of kept) {
    if (places.has(abbreviation)) continue;
    const suffix = `${designations}`.indexOf(`${abbreviation}\0`);
    places.set(abbreviation, suffix === -1 ? designations.length : suffix);
    if (suffix === -1) designations += `${abbreviation}\0`;
  }
  const standardCount = kept.some(({ type }) => type.inStandardTime) ? kept.length : 0;
  const universalCount = kept.some(({ type }) => type.inUniversalTime) ? kept.length : 0;
  const shownLeaps = leaps.filter(({ at }) => at <= lastTime + 1);
  out.text(`TZif${zone.version}`);
  for (let reserved = 0; reserved < 15; reserved++) out.byte(0);
  for (const count of [universalCount, standardCount, shownLeaps.length, transitions.length + (closed ? 1 : 0), kept.length, designations.length]) out.int32(count);
  for (const { at } of transitions) out.time(wide ? at : Math.max(at, OLDEST_32_BIT_TIME), wide);
  if (closed) out.time(latest + 1, wide);
  for (const { type } of transitions) out.byte(numbers.get(type) ?? 0);
  if (closed) out.byte(numbers.get(transitions[transitions.length - 1]?.type ?? zone.defaultType) ?? 0);
  for (const index of order) {
    out.int32(types[index].offset);
    out.byte(types[index].isDaylight ? 1 : 0);
    out.byte(places.get(types[index].abbreviation) ?? 0);
  }
  out.text(designations);
  for (const { at, total } of shownLeaps) {
    out.time(at, wide);
    out.int32(total);
  }
  if (standardCount !== 0) for (const { type } of kept) out.byte(type.inStandardTime ? 1 : 0);
  if (universalCount !== 0) for (const { type } of kept) out.byte(type.inUniversalTime ? 1 : 0);
}

export function compileZone(eras: readonly ZoneEra[], leapSeconds: readonly LeapSecond[] = [], leapExpiry = Infinity): Uint8Array {
  const leaps = correctedLeaps(leapSeconds);
  const latest = leapSeconds.length === 0 || !Number.isFinite(leapExpiry) ? Infinity : leapExpiry + (leaps[leaps.length - 1]?.total ?? 0) - 1;
  const zone = new ZoneCompilation(eras, Number.isFinite(latest), leapSeconds).compile();
  const totalBefore = (at: number): number => [...leaps].reverse().find((leap) => at > leap.at - leap.total)?.total ?? 0;
  const transitions: NumberedTransition[] = zone.transitions.map(({ at, type }) => ({ at: at + totalBefore(at), type }));
  const last = transitions[transitions.length - 1];
  if (last !== undefined && last.at < Y2038_BOUNDARY - 1 && zone.footer.includes('<')) transitions.push({ at: Y2038_BOUNDARY - 1, type: last.type });
  const out = new TzifWriter();
  for (const wide of [false, true]) writeBlock(out, zone, transitions, leaps, wide, latest);
  out.text(`\n${zone.footer}\n`);
  return out.finished();
}
