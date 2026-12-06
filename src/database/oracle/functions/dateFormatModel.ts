import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';

export const MONTH_NAMES: readonly string[] = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
export const DAY_NAMES: readonly string[] = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
export const MONTH_ABBREVIATIONS: readonly string[] = MONTH_NAMES.map((name) => name.slice(0, 3));
export const DAY_ABBREVIATIONS: readonly string[] = DAY_NAMES.map((name) => name.slice(0, 3));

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
  render(d: Date, fill: boolean, textCase: TextCase): string;
}

type ElementSpec = NumericElement | TextElement;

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

function meridian(d: Date, dotted: boolean, textCase: TextCase): string {
  const marker = d.getUTCHours() < 12 ? 'AM' : 'PM';
  return cased(dotted ? `${marker[0]}.${marker[1]}.` : marker, textCase === 'capitalized' ? 'upper' : textCase);
}

function era(d: Date, dotted: boolean, textCase: TextCase): string {
  const marker = d.getUTCFullYear() > 0 ? 'AD' : 'BC';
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
  ['MONTH', text(LONGEST_NAME, true, (d, fill, textCase) => cased(padded(MONTH_NAMES[d.getUTCMonth()], LONGEST_NAME, fill), textCase))],
  ['YEAR', text(SPELLED_YEAR_CHARACTERS, false, (d, _fill, textCase) => cased(spellYear(year(d)), textCase))],
  ['YYYY', numeric(4, SPELLED_YEAR_CHARACTERS, year)],
  ['RRRR', numeric(4, SPELLED_YEAR_CHARACTERS, year)],
  ['IYYY', numeric(4, SPELLED_YEAR_CHARACTERS, isoYear)],
  ['HH24', numeric(2, 12, (d) => d.getUTCHours())],
  ['HH12', numeric(2, 6, (d) => d.getUTCHours() % 12 || 12)],
  ['A.M.', text(4, false, (d, _fill, textCase) => meridian(d, true, textCase))],
  ['P.M.', text(4, false, (d, _fill, textCase) => meridian(d, true, textCase))],
  ['A.D.', text(4, false, (d, _fill, textCase) => era(d, true, textCase))],
  ['B.C.', text(4, false, (d, _fill, textCase) => era(d, true, textCase))],
  ['YYY', numeric(3, 27, (d) => year(d) % 1000)],
  ['IYY', numeric(3, 27, (d) => isoYear(d) % 1000)],
  ['SCC', numeric(3, 14, century, { signed: true })],
  ['MON', text(3, true, (d, _fill, textCase) => cased(MONTH_ABBREVIATIONS[d.getUTCMonth()], textCase))],
  ['DAY', text(LONGEST_NAME, true, (d, fill, textCase) => cased(padded(DAY_NAMES[d.getUTCDay()], LONGEST_NAME, fill), textCase))],
  ['DDD', numeric(3, 27, dayOfYear)],
  ['YY', numeric(2, 13, (d) => year(d) % 100)],
  ['RR', numeric(2, 13, (d) => year(d) % 100)],
  ['IY', numeric(2, 13, (d) => isoYear(d) % 100)],
  ['MM', numeric(2, 6, (d) => d.getUTCMonth() + 1)],
  ['DD', numeric(2, 12, (d) => d.getUTCDate())],
  ['DY', text(3, true, (d, _fill, textCase) => cased(DAY_ABBREVIATIONS[d.getUTCDay()], textCase))],
  ['HH', numeric(2, 6, (d) => d.getUTCHours() % 12 || 12)],
  ['MI', numeric(2, 12, (d) => d.getUTCMinutes())],
  ['SS', numeric(2, 12, (d) => d.getUTCSeconds())],
  ['AM', text(2, false, (d, _fill, textCase) => meridian(d, false, textCase))],
  ['PM', text(2, false, (d, _fill, textCase) => meridian(d, false, textCase))],
  ['AD', text(2, false, (d, _fill, textCase) => era(d, false, textCase))],
  ['BC', text(2, false, (d, _fill, textCase) => era(d, false, textCase))],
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
  ['X', text(1, false, () => '.')],
]);

const MACROS: ReadonlyMap<string, string> = new Map([
  ['DL', 'fmDay, Month fmDD, YYYY'],
  ['DS', 'fmMM/DD/YYYYfm'],
  ['TS', 'HH:MI:SS AM'],
]);

const TIMESTAMP_ONLY_ELEMENTS: ReadonlySet<string> = new Set(['X']);
const CANDIDATE_NAMES = [...ELEMENTS.keys(), ...MACROS.keys()];
const SEPARATOR = '|';

export type DateFormatToken =
  | { readonly kind: 'element'; readonly name: string; readonly textCase: TextCase; readonly suffix?: NumberSuffix }
  | { readonly kind: 'fraction'; readonly digits: number }
  | { readonly kind: 'fill' }
  | { readonly kind: 'literal'; readonly text: string };

function caseOf(written: string): TextCase {
  const first = written.charAt(0);
  const second = written.charAt(1);
  if (first !== first.toUpperCase()) return 'lower';
  return second !== '' && second !== second.toUpperCase() ? 'capitalized' : 'upper';
}

function formatNotRecognized(): OracleError {
  return new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01821), ORACLE_ERRORS.ORA_01821);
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

export function tokenizeDateFormat(format: string, subject: DateFormatSubject = 'timestamp'): DateFormatToken[] {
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
      if (upper.startsWith('FM')) tokens.push({ kind: 'fill' });
      index += 2;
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
    if (upper.startsWith('E')) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01822), ORACLE_ERRORS.ORA_01822);
    const found = longestElementAt(upper);
    if (found !== undefined) {
      if (subject === 'date' && TIMESTAMP_ONLY_ELEMENTS.has(found.name)) throw formatNotRecognized();
      const macro = MACROS.get(found.name);
      if (macro !== undefined) tokens.push(...tokenizeDateFormat(macro, subject));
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
  return tokens;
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

export function renderDateFormat(d: Date, format: string, subject: DateFormatSubject = 'timestamp', fraction?: string): string {
  let fill = true;
  let rendered = '';
  for (const token of tokenizeDateFormat(format, subject)) {
    if (token.kind === 'fill') fill = !fill;
    else if (token.kind === 'literal') rendered += token.text;
    else if (token.kind === 'fraction') rendered += fractionDigits(d, token.digits, fraction);
    else {
      const spec = ELEMENTS.get(token.name)!;
      rendered += spec.kind === 'numeric'
        ? renderNumeric(spec, d, fill, token.textCase, token.suffix)
        : spec.render(d, fill, token.textCase);
    }
  }
  return rendered;
}

export function dateFormatLength(format: string, bytesPerCharacter: number, subject: DateFormatSubject = 'timestamp'): number {
  let length = 0;
  for (const token of tokenizeDateFormat(format, subject)) {
    if (token.kind === 'literal') length += token.text.length;
    else if (token.kind === 'fraction') length += token.digits;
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
