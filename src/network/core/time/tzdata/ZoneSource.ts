export const MINIMUM_YEAR = -Infinity;
export const MAXIMUM_YEAR = Infinity;
export const SECONDS_PER_DAY = 86_400;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const LEAP_YEAR_MONTHS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export type DayRule =
  | { readonly kind: 'date'; readonly day: number }
  | { readonly kind: 'on-or-before' | 'on-or-after'; readonly day: number; readonly weekday: number };

export interface YearlyMoment {
  readonly month: number;
  readonly day: DayRule;
  readonly timeOfDay: number;
  readonly inStandardTime: boolean;
  readonly inUniversalTime: boolean;
}

export interface SavingRule extends YearlyMoment {
  readonly firstYear: number;
  readonly lastYear: number;
  readonly save: number;
  readonly isDaylight: boolean;
  readonly letters: string;
}

export interface ZoneEra {
  readonly standardOffset: number;
  readonly rules: readonly SavingRule[];
  readonly fixedSave: number;
  readonly fixedIsDaylight: boolean;
  readonly format: string;
  readonly until: { readonly year: number; readonly moment: YearlyMoment } | null;
}

export interface LeapSecond {
  readonly at: number;
  readonly correction: 1 | -1;
}

export interface ZoneSource {
  readonly zones: ReadonlyMap<string, readonly ZoneEra[]>;
  readonly links: ReadonlyMap<string, string>;
}

const field = (word: string | undefined): string => (word === undefined || word === '-' ? '' : word);

function indexNamed(names: readonly string[], word: string): number {
  const wanted = word.toLowerCase();
  return names.findIndex((name) => name.toLowerCase().startsWith(wanted));
}

export function secondsOf(text: string): number {
  if (text === '') return 0;
  const [hours, minutes = 0, seconds = 0] = text.replace(/^-/, '').split(':').map(Number);
  return (text.startsWith('-') ? -1 : 1) * (hours * 3600 + minutes * 60 + seconds);
}

function saveOf(text: string): { save: number; isDaylight: boolean } {
  const suffix = /[ds]$/.exec(text)?.[0];
  const save = secondsOf(suffix === undefined ? text : text.slice(0, -1));
  return { save, isDaylight: suffix === undefined ? save !== 0 : suffix === 'd' };
}

function dayRuleOf(text: string, month: number): DayRule {
  if (/^last/i.test(text)) return { kind: 'on-or-before', day: LEAP_YEAR_MONTHS[month], weekday: indexNamed(WEEKDAYS, text.slice(4)) };
  const bounded = /^(\w+)([<>])=(\d+)$/.exec(text);
  if (bounded === null) return { kind: 'date', day: Number(text) };
  return { kind: bounded[2] === '<' ? 'on-or-before' : 'on-or-after', day: Number(bounded[3]), weekday: indexNamed(WEEKDAYS, bounded[1]) };
}

function momentOf(month: string, day: string, time: string): YearlyMoment {
  const reference = /[swguz]$/i.exec(time)?.[0].toLowerCase();
  const index = indexNamed(MONTHS, month);
  return {
    month: index, day: dayRuleOf(day, index), timeOfDay: secondsOf(reference === undefined ? time : time.slice(0, -1)),
    inStandardTime: reference !== undefined && reference !== 'w', inUniversalTime: reference !== undefined && 'guz'.includes(reference),
  };
}

const isWord = (text: string, word: string): boolean => text !== '' && word.startsWith(text.toLowerCase());

function yearOf(text: string, firstYear?: number): number {
  if (isWord(text, 'only') && firstYear !== undefined) return firstYear;
  if (isWord(text, 'minimum')) return MINIMUM_YEAR;
  if (isWord(text, 'maximum')) return MAXIMUM_YEAR;
  return Number(text);
}

function ruleOf(words: readonly string[]): SavingRule {
  const [from, to, , month, day, time, save, letters] = words;
  const firstYear = yearOf(from);
  return { ...momentOf(month, day, time), firstYear, lastYear: yearOf(to, firstYear), ...saveOf(save), letters };
}

function eraOf(words: readonly string[], rules: ReadonlyMap<string, readonly SavingRule[]>): ZoneEra {
  const [offset, ruleName, format, year, month = 'Jan', day = '1', time = '0'] = words;
  const named = rules.get(ruleName) ?? [];
  const fixed = named.length === 0 ? saveOf(ruleName) : { save: 0, isDaylight: false };
  return {
    standardOffset: secondsOf(offset), rules: named, fixedSave: fixed.save, fixedIsDaylight: fixed.isDaylight, format,
    until: year === undefined ? null : { year: Number(year), moment: momentOf(month, day, time) },
  };
}

function linesOf(text: string): string[][] {
  return text.split('\n').map((line) => line.replace(/#.*$/, '').trim()).filter((line) => line !== '').map((line) => line.split(/\s+/).map(field));
}

export function parseZoneSource(text: string): ZoneSource {
  const lines = linesOf(text);
  const rules = new Map<string, SavingRule[]>();
  for (const [keyword, name, ...rest] of lines) {
    if (isWord(keyword, 'rule')) rules.set(name, [...rules.get(name) ?? [], ruleOf(rest)]);
  }
  const zones = new Map<string, ZoneEra[]>();
  const links = new Map<string, string>();
  let continued: ZoneEra[] | null = null;
  for (const words of lines) {
    if (continued !== null) {
      continued.push(eraOf(words, rules));
    } else if (isWord(words[0], 'zone')) {
      continued = [eraOf(words.slice(2), rules)];
      zones.set(words[1], continued);
    } else {
      if (isWord(words[0], 'link')) links.set(words[2], words[1]);
      continue;
    }
    if (continued.at(-1)?.until === null) continued = null;
  }
  return { zones, links };
}

export function parseLeapSeconds(text: string): LeapSecond[] {
  return linesOf(text).filter(([keyword]) => isWord(keyword, 'leap')).map(([, year, month, day, time, correction]) => ({
    at: Date.UTC(Number(year), indexNamed(MONTHS, month), Number(day)) / 1000 + secondsOf(time), correction: correction === '+' ? 1 : -1,
  }));
}
