import { remembered } from '@/network/core/Remembered';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';
import { DATE_NAMES, type DateNameTable } from '../nls/NlsData';

export const MONTH_NAMES: readonly string[] = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
export const DAY_NAMES: readonly string[] = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
export const MONTH_ABBREVIATIONS: readonly string[] = MONTH_NAMES.map((name) => name.slice(0, 3));
export const DAY_ABBREVIATIONS: readonly string[] = DAY_NAMES.map((name) => name.slice(0, 3));

const DEFAULT_DECIMAL = '.';
const ROMAN_MONTHS: readonly string[] = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const LONGEST_NAME = 9;
const LONGEST_ROMAN_MONTH = 4;
const ORDINAL_SUFFIX_CHARACTERS = 2;
const SPELLED_YEAR_CHARACTERS = 42;

export type DateFormatSubject = 'date' | 'timestamp';
type TextCase = 'upper' | 'capitalized' | 'lower';
type NumberSuffix = 'TH' | 'SP' | 'SPTH';

interface NumericElement {
  readonly kind: 'numeric';
  readonly characters: number;
  readonly spelledCharacters: number;
  readonly signed: boolean;
  value(d: Date): number;
  digits?(value: number): string;
}

interface TextElement {
  readonly kind: 'text';
  readonly characters: number;
  readonly textual: boolean;
  render(d: Date, fill: boolean, textCase: TextCase, names: LanguageNames): string;
}

type ElementSpec = NumericElement | TextElement;

interface LanguageNames {
  readonly table: DateNameTable;
  readonly longestDay: number;
  readonly longestMonth: number;
  readonly longestDayAbbreviation: number;
  readonly longestMonthAbbreviation: number;
}

const NAME_CACHE = new Map<string, LanguageNames>();

function languageNames(language: string | undefined): LanguageNames {
  const key = language?.toUpperCase() ?? 'AMERICAN';
  let found = NAME_CACHE.get(key);
  if (found === undefined) {
    const table = DATE_NAMES[key] ?? DATE_NAMES.AMERICAN;
    found = { table, longestDay: Math.max(...table.dc.map(name => [...name].length)), longestMonth: Math.max(...table.mc.map(name => [...name].length)), longestDayAbbreviation: Math.max(...table.ac.map(name => [...name].length)), longestMonthAbbreviation: Math.max(...table.bc.map(name => [...name].length)) };
    NAME_CACHE.set(key, found);
  }
  return found;
}

export function dayNumberNamed(written: string, language?: string): number {
  const { du, au } = languageNames(language).table;
  const text = written.toUpperCase();
  const named = du.findIndex(name => text.startsWith(name));
  return named >= 0 ? named : au.findIndex(name => text.startsWith(name));
}

function localized(capitalized: readonly string[], upper: readonly string[], index: number, textCase: TextCase): string {
  if (textCase === 'upper') return upper[index];
  if (textCase === 'lower') return capitalized[index].toLowerCase();
  return capitalized[index];
}

function cased(text: string, textCase: TextCase): string {
  if (textCase === 'upper') return text;
  if (textCase === 'lower') return text.toLowerCase();
  return text.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_match, before: string, letter: string) => before + letter.toUpperCase());
}

function padded(text: string, width: number, fill: boolean): string {
  return fill ? text.padEnd(width) : text;
}

function numeric(characters: number, spelledCharacters: number, value: (d: Date) => number,
  extra: Partial<Pick<NumericElement, 'signed' | 'digits'>> = {}): NumericElement {
  return { kind: 'numeric', characters, spelledCharacters, signed: false, value, ...extra };
}

function text(characters: number, textual: boolean, render: TextElement['render']): TextElement {
  return { kind: 'text', characters, textual, render };
}

function utcMidnight(year: number, month: number, day: number): Date {
  const midnight = new Date(0);
  midnight.setUTCFullYear(year, month, day);
  return midnight;
}

const midnightOf = (d: Date): Date => utcMidnight(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

function dayOfYear(d: Date): number {
  return Math.round((midnightOf(d).getTime() - utcMidnight(d.getUTCFullYear(), 0, 1).getTime()) / 86_400_000) + 1;
}

function isoWeekThursday(d: Date): Date {
  const day = midnightOf(d);
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  return day;
}

function isoWeek(d: Date): number {
  const thursday = isoWeekThursday(d);
  return Math.ceil(((thursday.getTime() - utcMidnight(thursday.getUTCFullYear(), 0, 1).getTime()) / 86_400_000 + 1) / 7);
}

const isoYear = (d: Date): number => isoWeekThursday(d).getUTCFullYear();
const century = (d: Date): number => Math.floor((d.getUTCFullYear() - 1) / 100) + 1;

function julianDay(d: Date): number {
  return Math.floor(midnightOf(d).getTime() / 86_400_000) + 2_440_588;
}

function meridian(d: Date, dotted: boolean, textCase: TextCase, names: LanguageNames): string {
  const marker = names.table.x[d.getUTCHours() < 12 ? 0 : 1];
  if (!/^[AP]M$/.test(marker)) return textCase === 'lower' ? marker.toLowerCase() : marker;
  return cased(dotted ? `${marker[0]}.${marker[1]}.` : marker, textCase === 'capitalized' ? 'upper' : textCase);
}

function era(d: Date, dotted: boolean, textCase: TextCase, names: LanguageNames): string {
  const marker = names.table.x[d.getUTCFullYear() > 0 ? 2 : 3];
  if (!/^(AD|BC)$/.test(marker)) return textCase === 'lower' ? marker.toLowerCase() : marker;
  return cased(dotted ? `${marker[0]}.${marker[1]}.` : marker, textCase);
}

const UNITS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN',
  'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const TENS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
const SCALES: readonly [number, string][] = [[1_000_000_000, 'BILLION'], [1_000_000, 'MILLION'], [1_000, 'THOUSAND']];
const IRREGULAR_ORDINALS: Readonly<Record<string, string>> = {
  ONE: 'FIRST', TWO: 'SECOND', THREE: 'THIRD', FIVE: 'FIFTH', EIGHT: 'EIGHTH', NINE: 'NINTH', TWELVE: 'TWELFTH',
};

function spellBelowThousand(n: number): string[] {
  const words: string[] = [];
  if (n >= 100) {
    words.push(UNITS[Math.floor(n / 100)], 'HUNDRED');
    n %= 100;
  }
  if (n >= 20) words.push(TENS[Math.floor(n / 10)] + (n % 10 === 0 ? '' : `-${UNITS[n % 10]}`));
  else if (n > 0) words.push(UNITS[n]);
  return words;
}

function spell(n: number): string {
  if (n === 0) return UNITS[0];
  const words: string[] = [];
  let rest = n;
  for (const [scale, name] of SCALES) {
    if (rest >= scale) {
      words.push(...spellBelowThousand(Math.floor(rest / scale)), name);
      rest %= scale;
    }
  }
  words.push(...spellBelowThousand(rest));
  return words.join(' ');
}

function spellYear(year: number): string {
  const high = Math.floor(year / 100);
  const low = year % 100;
  return high === 0 || low < 10 ? spell(year) : `${spell(high)} ${spell(low)}`;
}

function ordinalWord(cardinal: string): string {
  const parts = cardinal.split(/([\s-])/);
  const last = parts[parts.length - 1];
  const ordinal = IRREGULAR_ORDINALS[last] ?? (last.endsWith('Y') ? `${last.slice(0, -1)}IETH` : `${last}TH`);
  return [...parts.slice(0, -1), ordinal].join('');
}

function ordinalSuffix(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return 'TH';
  return ['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH';
}

const year = (d: Date): number => d.getUTCFullYear();
const signOf = (value: number): string => (value < 0 ? '-' : ' ');

const ELEMENTS: ReadonlyMap<string, ElementSpec> = new Map<string, ElementSpec>([
  ['Y,YYY', numeric(5, SPELLED_YEAR_CHARACTERS, year, { digits: (v) => `${Math.floor(v / 1000)},${String(v % 1000).padStart(3, '0')}` })],
  ['SYEAR', text(SPELLED_YEAR_CHARACTERS + 1, false, (d, _fill, textCase) => signOf(year(d)) + cased(spellYear(Math.abs(year(d))), textCase))],
  ['SYYYY', numeric(5, SPELLED_YEAR_CHARACTERS + 1, year, { signed: true })],
  ['SSSSS', numeric(5, 50, (d) => d.getUTCHours() * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds())],
  ['MONTH', text(LONGEST_NAME, true, (d, fill, textCase, names) => padded(localized(names.table.mc, names.table.mu, d.getUTCMonth(), textCase), names.longestMonth, fill))],
  ['YEAR', text(SPELLED_YEAR_CHARACTERS, false, (d, _fill, textCase) => cased(spellYear(year(d)), textCase))],
  ['YYYY', numeric(4, SPELLED_YEAR_CHARACTERS, year)],
  ['RRRR', numeric(4, SPELLED_YEAR_CHARACTERS, year)],
  ['IYYY', numeric(4, SPELLED_YEAR_CHARACTERS, isoYear)],
  ['HH24', numeric(2, 12, (d) => d.getUTCHours())],
  ['HH12', numeric(2, 6, (d) => d.getUTCHours() % 12 || 12)],
  ['A.M.', text(4, false, (d, _fill, textCase, names) => meridian(d, true, textCase, names))],
  ['P.M.', text(4, false, (d, _fill, textCase, names) => meridian(d, true, textCase, names))],
  ['A.D.', text(4, false, (d, _fill, textCase, names) => era(d, true, textCase, names))],
  ['B.C.', text(4, false, (d, _fill, textCase, names) => era(d, true, textCase, names))],
  ['YYY', numeric(3, 27, (d) => year(d) % 1000)],
  ['IYY', numeric(3, 27, (d) => isoYear(d) % 1000)],
  ['SCC', numeric(3, 14, century, { signed: true })],
  ['MON', text(3, true, (d, fill, textCase, names) => padded(localized(names.table.bc, names.table.bu, d.getUTCMonth(), textCase), names.longestMonthAbbreviation, fill))],
  ['DAY', text(LONGEST_NAME, true, (d, fill, textCase, names) => padded(localized(names.table.dc, names.table.du, d.getUTCDay(), textCase), names.longestDay, fill))],
  ['DDD', numeric(3, 27, dayOfYear)],
  ['YY', numeric(2, 13, (d) => year(d) % 100)],
  ['RR', numeric(2, 13, (d) => year(d) % 100)],
  ['IY', numeric(2, 13, (d) => isoYear(d) % 100)],
  ['MM', numeric(2, 6, (d) => d.getUTCMonth() + 1)],
  ['DD', numeric(2, 12, (d) => d.getUTCDate())],
  ['DY', text(3, true, (d, fill, textCase, names) => padded(localized(names.table.ac, names.table.au, d.getUTCDay(), textCase), names.longestDayAbbreviation, fill))],
  ['HH', numeric(2, 6, (d) => d.getUTCHours() % 12 || 12)],
  ['MI', numeric(2, 12, (d) => d.getUTCMinutes())],
  ['SS', numeric(2, 12, (d) => d.getUTCSeconds())],
  ['AM', text(2, false, (d, _fill, textCase, names) => meridian(d, false, textCase, names))],
  ['PM', text(2, false, (d, _fill, textCase, names) => meridian(d, false, textCase, names))],
  ['AD', text(2, false, (d, _fill, textCase, names) => era(d, false, textCase, names))],
  ['BC', text(2, false, (d, _fill, textCase, names) => era(d, false, textCase, names))],
  ['RM', text(LONGEST_ROMAN_MONTH, false, (d, fill, textCase) => cased(padded(ROMAN_MONTHS[d.getUTCMonth()], LONGEST_ROMAN_MONTH, fill), textCase))],
  ['WW', numeric(2, 12, (d) => Math.floor((dayOfYear(d) - 1) / 7) + 1)],
  ['IW', numeric(2, 12, isoWeek)],
  ['CC', numeric(2, 13, century)],
  ['Y', numeric(1, 5, (d) => year(d) % 10)],
  ['I', numeric(1, 5, (d) => isoYear(d) % 10)],
  ['Q', numeric(1, 5, (d) => Math.floor(d.getUTCMonth() / 3) + 1)],
  ['W', numeric(1, 5, (d) => Math.floor((d.getUTCDate() - 1) / 7) + 1)],
  ['D', numeric(1, 5, (d) => d.getUTCDay() + 1)],
  ['J', numeric(7, 78, julianDay)],
  ['X', text(1, false, () => DEFAULT_DECIMAL)],
]);

const MACROS: ReadonlyMap<string, string> = new Map([
  ['DL', 'fmDay, Month fmDD, YYYY'],
  ['DS', 'fmMM/DD/YYYYfm'],
  ['TS', 'HH:MI:SS AM'],
]);

const TIMESTAMP_ONLY_ELEMENTS: ReadonlySet<string> = new Set(['X']);
const ZONE_ELEMENTS = ['TZH', 'TZM', 'TZR', 'TZD'] as const;
type ZoneElement = typeof ZONE_ELEMENTS[number];
const ZONE_CHARACTERS: Readonly<Record<ZoneElement, number>> = { TZH: 3, TZM: 2, TZR: 32, TZD: 6 };
const CANDIDATE_NAMES = [...ELEMENTS.keys(), ...MACROS.keys()];
const SEPARATOR = '|';

export type DateFormatToken =
  | { readonly kind: 'element'; readonly name: string; readonly textCase: TextCase; readonly suffix?: NumberSuffix }
  | { readonly kind: 'fraction'; readonly digits: number }
  | { readonly kind: 'zone'; readonly name: ZoneElement }
  | { readonly kind: 'fill' }
  | { readonly kind: 'exact' }
  | { readonly kind: 'literal'; readonly text: string };

export interface DateTextLocale {
  readonly language?: string;
  readonly decimal?: string;
}

export interface DateValueDetail extends DateTextLocale {
  readonly fraction?: string;
  readonly zone?: string;
}

function caseOf(written: string): TextCase {
  const first = written.charAt(0);
  const second = written.charAt(1);
  if (first !== first.toUpperCase()) return 'lower';
  return second !== '' && second !== second.toUpperCase() ? 'capitalized' : 'upper';
}

function catalogued(message: string): OracleError {
  return new OracleError(oracleErrorCode(message), message);
}

function formatNotRecognized(): OracleError {
  return catalogued(ORACLE_ERRORS.ORA_01821);
}

function suffixAt(upper: string): NumberSuffix | undefined {
  if (upper.startsWith('SPTH') || upper.startsWith('THSP')) return 'SPTH';
  if (upper.startsWith('SP')) return 'SP';
  if (upper.startsWith('TH')) return 'TH';
  return undefined;
}

function longestElementAt(upper: string): { name: string; suffix?: NumberSuffix; written: number } | undefined {
  let best: { name: string; suffix?: NumberSuffix; written: number } | undefined;
  for (const name of CANDIDATE_NAMES) {
    if (!upper.startsWith(name)) continue;
    const spec = ELEMENTS.get(name);
    const suffix = spec?.kind === 'numeric' ? suffixAt(upper.slice(name.length)) : undefined;
    const written = name.length + (suffix === undefined ? 0 : suffix.length);
    if (best === undefined || written > best.written) best = { name, ...(suffix === undefined ? {} : { suffix }), written };
  }
  return best;
}

const TOKENIZED_FORMATS = new Map<string, readonly DateFormatToken[]>();

export function tokenizeDateFormat(format: string, subject: DateFormatSubject = 'timestamp', enforceLength = true): readonly DateFormatToken[] {
  const key = `${subject} ${enforceLength} ${format}`;
  return TOKENIZED_FORMATS.get(key) ?? remembered(TOKENIZED_FORMATS, key, readDateFormat(format, subject, enforceLength));
}

function readDateFormat(format: string, subject: DateFormatSubject, enforceLength: boolean): DateFormatToken[] {
  const tokens: DateFormatToken[] = [];
  let pipeIsSeparator = true;
  let index = 0;
  while (index < format.length) {
    const rest = format.slice(index);
    const upper = rest.toUpperCase();
    if (rest.startsWith('"')) {
      const close = rest.indexOf('"', 1);
      tokens.push({ kind: 'literal', text: close < 0 ? rest.slice(1) : rest.slice(1, close) });
      index += close < 0 ? rest.length : close + 1;
      pipeIsSeparator = false;
      continue;
    }
    if (upper.startsWith('FM') || upper.startsWith('FX')) {
      tokens.push({ kind: upper.startsWith('FM') ? 'fill' : 'exact' });
      index += 2;
      continue;
    }
    const zone = ZONE_ELEMENTS.find((name) => upper.startsWith(name));
    if (zone !== undefined) {
      if (subject === 'date') throw formatNotRecognized();
      tokens.push({ kind: 'zone', name: zone });
      index += zone.length;
      pipeIsSeparator = true;
      continue;
    }
    const fraction = /^FF([1-9])?/.exec(upper);
    if (fraction !== null) {
      if (subject === 'date') throw formatNotRecognized();
      tokens.push({ kind: 'fraction', digits: fraction[1] === undefined ? 9 : Number(fraction[1]) });
      index += fraction[0].length;
      pipeIsSeparator = true;
      continue;
    }
    if (upper.startsWith('E')) throw catalogued(ORACLE_ERRORS.ORA_01822);
    const found = longestElementAt(upper);
    if (found !== undefined) {
      if (subject === 'date' && TIMESTAMP_ONLY_ELEMENTS.has(found.name)) throw formatNotRecognized();
      const macro = MACROS.get(found.name);
      if (macro !== undefined) tokens.push(...tokenizeDateFormat(macro, subject, false));
      else tokens.push({ kind: 'element', name: found.name, textCase: caseOf(rest.slice(0, found.name.length)), ...(found.suffix === undefined ? {} : { suffix: found.suffix }) });
      index += found.written;
      pipeIsSeparator = true;
      continue;
    }
    if (/^[A-Za-z0-9]/.test(rest)) throw formatNotRecognized();
    if (rest.startsWith(SEPARATOR) && pipeIsSeparator) pipeIsSeparator = false;
    else {
      tokens.push({ kind: 'literal', text: rest.charAt(0) });
      pipeIsSeparator = false;
    }
    index += 1;
  }
  if (enforceLength) assertFormatLength(tokens);
  return tokens;
}

const MAXIMUM_FORMAT_TOKENS = 29;

function assertFormatLength(tokens: readonly DateFormatToken[]): void {
  if (formatTokenCount(tokens) > MAXIMUM_FORMAT_TOKENS) throw catalogued(ORACLE_ERRORS.ORA_01801);
}

function formatTokenCount(tokens: readonly DateFormatToken[]): number {
  return tokens.filter((token, position) => token.kind !== 'literal' || tokens[position - 1]?.kind !== 'literal').length;
}

function renderNumeric(spec: NumericElement, d: Date, fill: boolean, textCase: TextCase, suffix: NumberSuffix | undefined): string {
  const value = spec.value(d);
  if (suffix === 'SP' || suffix === 'SPTH') {
    const spelled = spell(Math.abs(value));
    return cased(suffix === 'SPTH' ? ordinalWord(spelled) : spelled, textCase);
  }
  const magnitude = Math.abs(value);
  const digits = spec.digits?.(magnitude) ?? String(magnitude);
  const body = fill ? digits.padStart(spec.characters - (spec.signed ? 1 : 0), '0') : digits;
  const signed = spec.signed ? signOf(value) + body : body;
  if (suffix !== 'TH') return signed;
  const ordinal = ordinalSuffix(magnitude);
  const written = textCase === 'upper' ? ordinal : ordinal.toLowerCase();
  return signed + (spec.signed ? written.charAt(0) : written);
}

function fractionDigits(d: Date, digits: number, fraction: string | undefined): string {
  return (fraction ?? String(d.getUTCMilliseconds()).padStart(3, '0')).padEnd(digits, '0').slice(0, digits);
}

function renderZone(name: ZoneElement, zone: string | undefined): string {
  if (zone === undefined) throw formatNotRecognized();
  if (name === 'TZH') return zone.slice(0, 3);
  if (name === 'TZM') return zone.slice(4, 6);
  return name === 'TZR' ? zone : '';
}

export const withFractionDigits = (model: string, digits: number): string =>
  model.replace(/(X?)FF(?![1-9])/gi, (_, radix: string) => (digits > 0 ? `${radix}FF${digits}` : ''));

export function renderDateFormat(d: Date, format: string, subject: DateFormatSubject = 'timestamp', value: DateValueDetail = {}): string {
  let fill = true;
  let rendered = '';
  const names = languageNames(value.language);
  for (const token of tokenizeDateFormat(format, subject)) {
    if (token.kind === 'fill') fill = !fill;
    else if (token.kind === 'exact') continue;
    else if (token.kind === 'literal') rendered += token.text;
    else if (token.kind === 'fraction') rendered += fractionDigits(d, token.digits, value.fraction);
    else if (token.kind === 'zone') rendered += renderZone(token.name, value.zone);
    else if (token.name === 'X') rendered += value.decimal ?? DEFAULT_DECIMAL;
    else {
      const spec = ELEMENTS.get(token.name)!;
      rendered += spec.kind === 'numeric'
        ? renderNumeric(spec, d, fill, token.textCase, token.suffix)
        : spec.render(d, fill, token.textCase, names);
    }
  }
  return rendered;
}

const CALENDAR_NAME_ELEMENTS: ReadonlySet<string> = new Set(['MONTH', 'MON', 'DAY', 'DY']);

export function dateColumnWidth(sample: Date, format: string, language: string | undefined, bytesPerCharacter: number): number {
  const names = languageNames(language);
  const nameBytes = tokenizeDateFormat(format, 'date').reduce((total, token) => {
    const spec = token.kind === 'element' && CALENDAR_NAME_ELEMENTS.has(token.name) ? ELEMENTS.get(token.name) : undefined;
    return spec?.kind === 'text' ? total + spec.render(sample, true, 'upper', names).length * (bytesPerCharacter - 1) : total;
  }, 0);
  return renderDateFormat(sample, format, 'date', { language }).length + nameBytes;
}

export function dateFormatLength(format: string, bytesPerCharacter: number, subject: DateFormatSubject = 'timestamp'): number {
  let length = 0;
  for (const token of tokenizeDateFormat(format, subject)) {
    if (token.kind === 'literal') length += token.text.length;
    else if (token.kind === 'fraction') length += token.digits;
    else if (token.kind === 'zone') length += ZONE_CHARACTERS[token.name];
    else if (token.kind === 'element') {
      const spec = ELEMENTS.get(token.name)!;
      if (spec.kind === 'text') length += spec.characters * (spec.textual ? bytesPerCharacter : 1);
      else if (token.suffix === 'SP') length += spec.spelledCharacters;
      else if (token.suffix === 'SPTH') length += spec.spelledCharacters + ORDINAL_SUFFIX_CHARACTERS;
      else length += spec.characters + (token.suffix === 'TH' ? ORDINAL_SUFFIX_CHARACTERS : 0);
    }
  }
  return length;
}

const INPUT_REFUSED_ELEMENTS: ReadonlySet<string> = new Set(['Q', 'W', 'WW', 'IW', 'CC', 'SCC', 'IYYY', 'IYY', 'IY', 'I', 'YEAR', 'SYEAR']);
const MERIDIAN_ELEMENTS: readonly string[] = ['AM', 'PM', 'A.M.', 'P.M.'];
const DAY_OF_WEEK_ELEMENTS: ReadonlySet<string> = new Set(['D', 'DAY', 'DY']);
const TIME_OF_DAY_ELEMENTS: ReadonlySet<string> = new Set(['HH', 'HH12', 'HH24', 'MI', 'SS', 'SSSSS', 'X', ...MERIDIAN_ELEMENTS]);
const TWO_DIGIT_YEARS: ReadonlySet<string> = new Set(['YY', 'RR']);
const LONGEST_YEAR_DIGITS = 4;
const JULIAN_DAY_OF_EPOCH = 2_440_588;
const DAY_MS = 86_400_000;

export function tokenizeDateInputFormat(format: string, subject: DateFormatSubject = 'date', acceptsZone = false): readonly DateFormatToken[] {
  const tokens = tokenizeDateFormat(format, subject, false);
  const seen = new Set<string>();
  let dayOfWeekSeen = false;
  for (const token of tokens) {
    if (token.kind === 'zone' && !acceptsZone) throw formatNotRecognized();
    if (token.kind !== 'element') continue;
    if (INPUT_REFUSED_ELEMENTS.has(token.name)) throw catalogued(ORACLE_ERRORS.ORA_01820);
    if (seen.has(token.name)) throw catalogued(ORACLE_ERRORS.ORA_01810);
    if (DAY_OF_WEEK_ELEMENTS.has(token.name)) {
      if (dayOfWeekSeen) throw catalogued(ORACLE_ERRORS.ORA_01817);
      dayOfWeekSeen = true;
    }
    seen.add(token.name);
  }
  if (seen.has('HH24') && MERIDIAN_ELEMENTS.some((name) => seen.has(name))) throw catalogued(ORACLE_ERRORS.ORA_01818);
  assertFormatLength(tokens);
  return tokens;
}

export interface ParsedDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly fraction: string;
  readonly zone: string;
}

export interface DateInputDefaults extends DateTextLocale {
  readonly year: number;
  readonly month: number;
  rrYear(twoDigits: number): number;
}

interface DateFields {
  year?: number;
  month?: number;
  day?: number;
  dayOfYear?: number;
  julian?: number;
  dayOfWeek?: number;
  hour?: number;
  twelveHourClock: boolean;
  afternoon?: boolean;
  minute?: number;
  second?: number;
  secondsOfDay?: number;
  beforeChrist: boolean;
  fraction: string;
  zoneName: string;
  zoneHours: string;
  zoneMinutes: string;
}

const isDateElement = (token: DateFormatToken): boolean => token.kind === 'element' && !TIME_OF_DAY_ELEMENTS.has(token.name);
const isField = (token: DateFormatToken): boolean => token.kind === 'element' || token.kind === 'fraction' || token.kind === 'zone';
const isNumberedToken = (token: DateFormatToken | undefined): boolean =>
  token?.kind === 'fraction' || (token?.kind === 'element' && ELEMENTS.get(token.name)?.kind === 'numeric');
const daysInMonth = (year: number, month: number): number => utcMidnight(year, month, 0).getUTCDate();

class DateTextReader {
  private at = 0;
  private exact = false;
  private fill = true;
  private readonly fields: DateFields = { twelveHourClock: false, beforeChrist: false, fraction: '', zoneName: '', zoneHours: '', zoneMinutes: '' };

  private readonly monthWords: readonly string[];
  private readonly dayNames: readonly string[];
  private readonly dayAbbreviations: readonly string[];

  constructor(private readonly text: string, private readonly tokens: readonly DateFormatToken[], private readonly defaults: DateInputDefaults, private readonly subject: DateFormatSubject) {
    const { table } = languageNames(defaults.language);
    this.monthWords = [...table.mu, ...table.bu];
    this.dayNames = table.du;
    this.dayAbbreviations = table.au;
  }

  read(): ParsedDate {
    for (let index = 0; index < this.tokens.length; index++) {
      const token = this.tokens[index];
      const next = this.tokens[index + 1];
      if (next?.kind === 'fraction' && !this.exact && (token.kind === 'literal' ? /^[.,]$/.test(token.text) : token.kind === 'element' && token.name === 'X')) {
        if (this.passesFractionPoint(token.kind === 'literal')) this.fields.fraction = this.requiredFraction(next.digits);
        index += 1;
      } else if (token.kind === 'exact') this.exact = !this.exact;
      else if (token.kind === 'fill') this.fill = !this.fill;
      else if (token.kind === 'literal') this.matchLiteral(token.text, index + 1);
      else {
        this.skipSpaces();
        if (this.at >= this.text.length) {
          if (this.exact || this.tokens.slice(index).some(isDateElement)) throw catalogued(ORACLE_ERRORS.ORA_01840);
          break;
        }
        if (token.kind === 'fraction') this.fields.fraction = this.readDigits(token.digits);
        else if (token.kind === 'zone') this.readZone(token.name);
        else this.readElement(token.name, isNumberedToken(this.tokens[index + 1]));
      }
    }
    this.skipSpaces();
    if (this.at < this.text.length) throw catalogued(ORACLE_ERRORS.ORA_01830);
    return this.resolve();
  }

  private passesFractionPoint(written: boolean): boolean {
    const point = this.text.charAt(this.at);
    if (point !== (this.defaults.decimal ?? DEFAULT_DECIMAL) && !(written && /[.,]/.test(point))) return false;
    this.at += 1;
    return true;
  }

  private requiredFraction(width: number): string {
    const digits = this.readDigits(width);
    if (digits === '') throw catalogued(ORACLE_ERRORS.ORA_01858);
    return digits;
  }

  private skipSpaces(): boolean {
    const start = this.at;
    if (!this.exact) while (/\s/.test(this.text.charAt(this.at))) this.at += 1;
    return this.at > start;
  }

  private readZone(name: ZoneElement): void {
    const pattern = { TZH: /[+-]?\d{1,2}/y, TZM: /\d{1,2}/y, TZR: /[+-]?\d{1,2}:\d{2}|[A-Za-z][\w/+-]*/y, TZD: /[A-Za-z]+/y }[name];
    pattern.lastIndex = this.at;
    const written = pattern.exec(this.text)?.[0];
    if (written === undefined) throw catalogued(name === 'TZR' ? ORACLE_ERRORS.ORA_01882 : ORACLE_ERRORS.ORA_01858);
    this.at += written.length;
    if (name === 'TZH') this.fields.zoneHours = written;
    else if (name === 'TZM') this.fields.zoneMinutes = written;
    else if (name === 'TZR') this.fields.zoneName = written;
  }

  private writtenZone(): string {
    const { zoneName, zoneHours, zoneMinutes } = this.fields;
    if (zoneName !== '' || zoneHours === '') return /^\d/.test(zoneName) ? `+${zoneName}` : zoneName;
    return `${zoneHours.startsWith('-') ? '-' : '+'}${zoneHours.replace(/^[+-]/, '').padStart(2, '0')}:${zoneMinutes.padStart(2, '0')}`;
  }

  private matchLiteral(literal: string, following: number): void {
    if (this.at >= this.text.length) {
      if (this.exact) throw catalogued(ORACLE_ERRORS.ORA_01840);
      return;
    }
    if (this.exact) {
      if (!this.text.startsWith(literal, this.at)) throw catalogued(ORACLE_ERRORS.ORA_01861);
      this.at += literal.length;
      return;
    }
    if (/^[^A-Za-z0-9]$/.test(literal)) {
      const skipped = this.skipSpaces();
      const followed = this.tokens.slice(following).find(isField);
      const next = this.text.charAt(this.at);
      if (skipped && followed?.kind === 'zone' && /[+-]/.test(next)) return;
      if (next !== '' && !/[A-Za-z0-9]/.test(next)) this.at += 1;
      else if (next !== '' && !skipped) this.requireAdjacentField(followed);
      return;
    }
    if (this.text.slice(this.at, this.at + literal.length).toUpperCase() !== literal.toUpperCase()) throw catalogued(ORACLE_ERRORS.ORA_01861);
    this.at += literal.length;
  }

  private requireAdjacentField(followed: DateFormatToken | undefined): void {
    if (followed?.kind !== 'element') throw catalogued(ORACLE_ERRORS.ORA_01861);
    const start = this.at;
    const { month } = this.fields;
    try {
      if (followed.name === 'MM' && this.readMonthName() !== null) {
        if (this.subject === 'timestamp') throw catalogued(ORACLE_ERRORS.ORA_01862);
        return;
      }
      if (followed.name === 'MM' && !/[0-9]/.test(this.text.charAt(this.at))) throw catalogued(ORACLE_ERRORS.ORA_01843);
      this.exact = true;
      this.readElement(followed.name, false);
    } catch (error) {
      throw this.subject === 'timestamp' ? error : catalogued(ORACLE_ERRORS.ORA_01861);
    } finally {
      this.exact = false;
      this.at = start;
      this.fields.month = month;
    }
  }

  private readNumber(width: number, exactDigits = width, nonNumeric: string = ORACLE_ERRORS.ORA_01858): { value: number; digits: number; negative: boolean } {
    const start = this.at;
    const sign = this.text.charAt(this.at);
    const negative = sign === '-';
    if (negative || sign === '+') this.at += 1;
    const digits = this.readDigits(width - (this.at - start));
    if (digits === '') throw catalogued(nonNumeric);
    if (this.exact && this.fill && digits.length !== exactDigits) throw catalogued(ORACLE_ERRORS.ORA_01862);
    return { value: Number(digits), digits: digits.length, negative };
  }

  private readDigits(width: number): string {
    const start = this.at;
    while (this.at - start < width && /[0-9]/.test(this.text.charAt(this.at))) this.at += 1;
    return this.text.slice(start, this.at);
  }

  private readName(candidates: readonly string[], error: string): number {
    let found = -1;
    candidates.forEach((candidate, index) => {
      const typed = this.text.slice(this.at, this.at + candidate.length).toUpperCase();
      if (typed === candidate && (found < 0 || candidate.length > candidates[found].length)) found = index;
    });
    if (found < 0) throw catalogued(error);
    this.at += candidates[found].length;
    return found;
  }

  private readMonthName(): number | null {
    if (this.exact) return null;
    const letters = /^\p{L}+/u.exec(this.text.slice(this.at))?.[0].toUpperCase();
    if (letters === undefined) return null;
    const written = [`${letters}.`, letters].find(word => this.monthWords.includes(word) && this.text.slice(this.at, this.at + word.length).toUpperCase() === word);
    if (written === undefined) return null;
    this.at += written.length;
    return this.monthWords.indexOf(written) % 12 + 1;
  }

  private readRange(width: number, min: number, max: number, error: string): number {
    const { value } = this.readNumber(width);
    if (value < min || value > max) throw catalogued(error);
    return value;
  }

  private readElement(name: string, followedByNumber: boolean): void {
    const fields = this.fields;
    switch (name) {
      case 'MM': fields.month = this.readMonthName() ?? this.readRange(2, 1, 12, ORACLE_ERRORS.ORA_01843); break;
      case 'MONTH': case 'MON': fields.month = this.readName(this.monthWords, ORACLE_ERRORS.ORA_01843) % 12 + 1; break;
      case 'RM': fields.month = this.readName(ROMAN_MONTHS, ORACLE_ERRORS.ORA_01843) + 1; break;
      case 'DD': fields.day = this.readRange(2, 1, 31, ORACLE_ERRORS.ORA_01847); break;
      case 'DDD': fields.dayOfYear = this.readNumber(3).value; break;
      case 'J': fields.julian = this.readNumber(7).value; break;
      case 'D': fields.dayOfWeek = this.readRange(1, 1, 7, ORACLE_ERRORS.ORA_01846) - 1; break;
      case 'DAY': fields.dayOfWeek = this.readName(this.dayNames, ORACLE_ERRORS.ORA_01846); break;
      case 'DY': fields.dayOfWeek = this.readName(this.dayAbbreviations, ORACLE_ERRORS.ORA_01846); break;
      case 'HH24': fields.hour = this.readRange(2, 0, 23, ORACLE_ERRORS.ORA_01850); break;
      case 'HH': case 'HH12':
        fields.hour = this.readRange(2, 1, 12, ORACLE_ERRORS.ORA_01849);
        fields.twelveHourClock = true;
        break;
      case 'MI': fields.minute = this.readRange(2, 0, 59, ORACLE_ERRORS.ORA_01851); break;
      case 'SS': fields.second = this.readRange(2, 0, 59, ORACLE_ERRORS.ORA_01852); break;
      case 'SSSSS': fields.secondsOfDay = this.readNumber(5).value; break;
      case 'AM': case 'PM': fields.afternoon = this.readName(['AM', 'PM'], ORACLE_ERRORS.ORA_01855) === 1; break;
      case 'A.M.': case 'P.M.': fields.afternoon = this.readName(['A.M.', 'P.M.'], ORACLE_ERRORS.ORA_01855) === 1; break;
      case 'AD': case 'BC': fields.beforeChrist = this.readName(['AD', 'BC'], ORACLE_ERRORS.ORA_01856) === 1; break;
      case 'A.D.': case 'B.C.': fields.beforeChrist = this.readName(['A.D.', 'B.C.'], ORACLE_ERRORS.ORA_01856) === 1; break;
      case 'X': if (/[.,]/.test(this.text.charAt(this.at))) this.at += 1; break;
      case 'Y,YYY': fields.year = this.readGroupedYear(); break;
      default: fields.year = this.readYear(name, followedByNumber);
    }
  }

  private readGroupedYear(): number {
    const start = this.at;
    while (this.at - start < 5 && /[0-9,]/.test(this.text.charAt(this.at))) this.at += 1;
    const digits = this.text.slice(start, this.at).replace(/,/g, '');
    if (digits === '') throw catalogued(ORACLE_ERRORS.ORA_01858);
    return Number(digits);
  }

  private readYear(name: string, followedByNumber: boolean): number {
    const spec = ELEMENTS.get(name) as NumericElement;
    const twoDigits = TWO_DIGIT_YEARS.has(name);
    const width = twoDigits && !followedByNumber ? LONGEST_YEAR_DIGITS : spec.characters;
    const yearError = spec.signed ? ORACLE_ERRORS.ORA_01858 : ORACLE_ERRORS.ORA_01841;
    const { value, digits, negative } = this.readNumber(width, spec.characters - (spec.signed ? 1 : 0), yearError);
    if (negative && !spec.signed) throw catalogued(ORACLE_ERRORS.ORA_01841);
    const current = this.defaults.year;
    let year = negative ? -value : value;
    if (name === 'YY' && digits <= 2) year = Math.floor(current / 100) * 100 + value;
    else if ((name === 'RR' || name === 'RRRR') && digits <= 2) year = this.defaults.rrYear(value);
    else if (name === 'YYY') year = Math.floor(current / 1000) * 1000 + value;
    else if (name === 'Y') year = Math.floor(current / 10) * 10 + value;
    if (year === 0) throw catalogued(ORACLE_ERRORS.ORA_01841);
    return year;
  }

  private resolve(): ParsedDate {
    const fields = this.fields;
    let hour = fields.hour ?? 0;
    if (fields.twelveHourClock && fields.afternoon !== undefined) hour = (hour % 12) + (fields.afternoon ? 12 : 0);
    let minute = fields.minute ?? 0;
    let second = fields.second ?? 0;
    if (fields.secondsOfDay !== undefined) {
      const ofDay = fields.secondsOfDay;
      if (fields.hour !== undefined && hour !== Math.floor(ofDay / 3600)) throw catalogued(ORACLE_ERRORS.ORA_01836);
      if (fields.minute !== undefined && minute !== Math.floor((ofDay % 3600) / 60)) throw catalogued(ORACLE_ERRORS.ORA_01837);
      if (fields.second !== undefined && second !== ofDay % 60) throw catalogued(ORACLE_ERRORS.ORA_01838);
      hour = Math.floor(ofDay / 3600);
      minute = Math.floor((ofDay % 3600) / 60);
      second = ofDay % 60;
    }
    const typedYear = fields.year === undefined ? undefined : (fields.beforeChrist ? -fields.year : fields.year);
    let year = typedYear ?? this.defaults.year;
    let month = fields.month ?? this.defaults.month;
    let day = fields.day ?? 1;
    const counted = fields.julian !== undefined
      ? new Date((fields.julian - JULIAN_DAY_OF_EPOCH) * DAY_MS)
      : fields.dayOfYear !== undefined ? utcMidnight(year, 0, fields.dayOfYear) : undefined;
    if (counted !== undefined) {
      if (fields.julian !== undefined && typedYear !== undefined && typedYear !== counted.getUTCFullYear()) throw catalogued(ORACLE_ERRORS.ORA_01831);
      if (fields.month !== undefined && fields.month !== counted.getUTCMonth() + 1) throw catalogued(ORACLE_ERRORS.ORA_01833);
      if (fields.day !== undefined && fields.day !== counted.getUTCDate()) throw catalogued(ORACLE_ERRORS.ORA_01834);
      year = counted.getUTCFullYear();
      month = counted.getUTCMonth() + 1;
      day = counted.getUTCDate();
    } else if (day > daysInMonth(year, month)) {
      throw catalogued(ORACLE_ERRORS.ORA_01839);
    }
    if (fields.dayOfWeek !== undefined && utcMidnight(year, month - 1, day).getUTCDay() !== fields.dayOfWeek) {
      throw catalogued(ORACLE_ERRORS.ORA_01835);
    }
    return { year, month, day, hour, minute, second, fraction: fields.fraction, zone: this.writtenZone() };
  }
}

export function readDateText(text: string, tokens: readonly DateFormatToken[], defaults: DateInputDefaults, subject: DateFormatSubject = 'date'): ParsedDate {
  return new DateTextReader(text, tokens, defaults, subject).read();
}
