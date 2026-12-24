export type Meridian = 'am' | 'pm' | '24';
export type RelativeUnit = 'year' | 'month' | 'day' | 'hour' | 'minute' | 'second';

export type DateToken =
  | { readonly kind: 'unsigned' | 'signed'; readonly value: number; readonly digits: number }
  | { readonly kind: 'unsigned-decimal' | 'signed-decimal'; readonly value: number }
  | { readonly kind: 'meridian'; readonly meridian: Exclude<Meridian, '24'> }
  | { readonly kind: 'unit'; readonly unit: RelativeUnit; readonly value: number }
  | { readonly kind: 'month' | 'day' | 'zone' | 'daylight-zone' | 'ordinal' | 'day-shift' | 'ago'; readonly value: number }
  | { readonly kind: 'local-zone'; readonly daylight: boolean | null }
  | { readonly kind: 'dst' | 'local' | 'T' }
  | { readonly kind: 'symbol'; readonly symbol: string }
  | { readonly kind: 'end' };

export type LocalZoneName = { readonly name: string; readonly daylight: boolean | null };

const LONGEST_WORD = 19;
const HOUR = 60;

const month = (value: number): DateToken => ({ kind: 'month', value });
const day = (value: number): DateToken => ({ kind: 'day', value });
const zone = (value: number): DateToken => ({ kind: 'zone', value });
const daylightZone = (value: number): DateToken => ({ kind: 'daylight-zone', value });
const ordinal = (value: number): DateToken => ({ kind: 'ordinal', value });
const dayShift = (value: number): DateToken => ({ kind: 'day-shift', value });
const unit = (name: RelativeUnit, value = 1): DateToken => ({ kind: 'unit', unit: name, value });

const MERIDIANS: ReadonlyMap<string, DateToken> = new Map<string, DateToken>([
  ['AM', { kind: 'meridian', meridian: 'am' }], ['A.M.', { kind: 'meridian', meridian: 'am' }],
  ['PM', { kind: 'meridian', meridian: 'pm' }], ['P.M.', { kind: 'meridian', meridian: 'pm' }],
]);

const MONTHS_AND_DAYS: ReadonlyMap<string, DateToken> = new Map([
  ['JANUARY', month(1)], ['FEBRUARY', month(2)], ['MARCH', month(3)], ['APRIL', month(4)],
  ['MAY', month(5)], ['JUNE', month(6)], ['JULY', month(7)], ['AUGUST', month(8)],
  ['SEPTEMBER', month(9)], ['SEPT', month(9)], ['OCTOBER', month(10)], ['NOVEMBER', month(11)],
  ['DECEMBER', month(12)], ['SUNDAY', day(0)], ['MONDAY', day(1)], ['TUESDAY', day(2)],
  ['TUES', day(2)], ['WEDNESDAY', day(3)], ['WEDNES', day(3)], ['THURSDAY', day(4)],
  ['THUR', day(4)], ['THURS', day(4)], ['FRIDAY', day(5)], ['SATURDAY', day(6)],
]);

const UNITS: ReadonlyMap<string, DateToken> = new Map([
  ['YEAR', unit('year')], ['MONTH', unit('month')], ['FORTNIGHT', unit('day', 14)],
  ['WEEK', unit('day', 7)], ['DAY', unit('day')], ['HOUR', unit('hour')],
  ['MINUTE', unit('minute')], ['MIN', unit('minute')], ['SECOND', unit('second')], ['SEC', unit('second')],
]);

const RELATIVE_WORDS: ReadonlyMap<string, DateToken> = new Map<string, DateToken>([
  ['TOMORROW', dayShift(1)], ['YESTERDAY', dayShift(-1)], ['TODAY', dayShift(0)], ['NOW', dayShift(0)],
  ['LAST', ordinal(-1)], ['THIS', ordinal(0)], ['NEXT', ordinal(1)], ['FIRST', ordinal(1)],
  ['THIRD', ordinal(3)], ['FOURTH', ordinal(4)], ['FIFTH', ordinal(5)], ['SIXTH', ordinal(6)],
  ['SEVENTH', ordinal(7)], ['EIGHTH', ordinal(8)], ['NINTH', ordinal(9)], ['TENTH', ordinal(10)],
  ['ELEVENTH', ordinal(11)], ['TWELFTH', ordinal(12)],
  ['AGO', { kind: 'ago', value: -1 }], ['HENCE', { kind: 'ago', value: 1 }],
]);

const UNIVERSAL_ZONES: ReadonlyMap<string, DateToken> = new Map([
  ['GMT', zone(0)], ['UT', zone(0)], ['UTC', zone(0)],
]);

const NEWFOUNDLAND = -(3 * HOUR + 30);

const NAMED_ZONES: ReadonlyMap<string, DateToken> = new Map([
  ['WET', zone(0)], ['WEST', daylightZone(0)], ['BST', daylightZone(0)],
  ['ART', zone(-3 * HOUR)], ['BRT', zone(-3 * HOUR)], ['BRST', daylightZone(-3 * HOUR)],
  ['NST', zone(NEWFOUNDLAND)], ['NDT', daylightZone(NEWFOUNDLAND)],
  ['AST', zone(-4 * HOUR)], ['ADT', daylightZone(-4 * HOUR)],
  ['CLT', zone(-4 * HOUR)], ['CLST', daylightZone(-4 * HOUR)],
  ['EST', zone(-5 * HOUR)], ['EDT', daylightZone(-5 * HOUR)],
  ['CST', zone(-6 * HOUR)], ['CDT', daylightZone(-6 * HOUR)],
  ['MST', zone(-7 * HOUR)], ['MDT', daylightZone(-7 * HOUR)],
  ['PST', zone(-8 * HOUR)], ['PDT', daylightZone(-8 * HOUR)],
  ['AKST', zone(-9 * HOUR)], ['AKDT', daylightZone(-9 * HOUR)],
  ['HST', zone(-10 * HOUR)], ['HAST', zone(-10 * HOUR)], ['HADT', daylightZone(-10 * HOUR)],
  ['SST', zone(-12 * HOUR)], ['WAT', zone(HOUR)],
  ['CET', zone(HOUR)], ['CEST', daylightZone(HOUR)],
  ['MET', zone(HOUR)], ['MEZ', zone(HOUR)], ['MEST', daylightZone(HOUR)], ['MESZ', daylightZone(HOUR)],
  ['EET', zone(2 * HOUR)], ['EEST', daylightZone(2 * HOUR)],
  ['CAT', zone(2 * HOUR)], ['SAST', zone(2 * HOUR)], ['EAT', zone(3 * HOUR)],
  ['MSK', zone(3 * HOUR)], ['MSD', daylightZone(3 * HOUR)], ['IST', zone(5 * HOUR + 30)],
  ['SGT', zone(8 * HOUR)], ['KST', zone(9 * HOUR)], ['JST', zone(9 * HOUR)], ['GST', zone(10 * HOUR)],
  ['NZST', zone(12 * HOUR)], ['NZDT', daylightZone(12 * HOUR)],
]);

function militaryZone(letter: string): DateToken | null {
  if (letter === 'J') return { kind: 'local' };
  if (letter === 'T') return { kind: 'T' };
  if (letter === 'Z') return zone(0);
  const east = 'ABCDEFGHI?KLM'.indexOf(letter);
  if (east >= 0) return zone((east < 9 ? east + 1 : east) * HOUR);
  const west = 'NOPQRSTUVWXY'.indexOf(letter);
  return west >= 0 ? zone(-(west + 1) * HOUR) : null;
}

function zoneNamed(word: string, localZones: readonly LocalZoneName[]): DateToken | null {
  const universal = UNIVERSAL_ZONES.get(word);
  if (universal !== undefined) return universal;
  const local = localZones.find(({ name }) => name === word);
  if (local !== undefined) return { kind: 'local-zone', daylight: local.daylight };
  return NAMED_ZONES.get(word) ?? null;
}

function monthOrDay(word: string): DateToken | null {
  const abbreviated = word.length === 3 || (word.length === 4 && word.endsWith('.'));
  if (!abbreviated) return MONTHS_AND_DAYS.get(word) ?? null;
  for (const [name, token] of MONTHS_AND_DAYS) if (name.startsWith(word.slice(0, 3))) return token;
  return null;
}

function wordToken(typed: string, localZones: readonly LocalZoneName[]): DateToken | null {
  const word = typed.slice(0, LONGEST_WORD).toUpperCase();
  return MERIDIANS.get(word)
    ?? monthOrDay(word)
    ?? zoneNamed(word, localZones)
    ?? (word === 'DST' ? { kind: 'dst' } as const : null)
    ?? UNITS.get(word)
    ?? (word.endsWith('S') ? UNITS.get(word.slice(0, -1)) : undefined)
    ?? RELATIVE_WORDS.get(word)
    ?? (word.length === 1 ? militaryZone(word) : null)
    ?? (word.includes('.') ? zoneNamed(word.replaceAll('.', ''), localZones) : null);
}

function afterComment(text: string, from: number): number {
  let depth = 0;
  for (let at = from; at < text.length; at++) {
    if (text[at] === '(') depth++;
    else if (text[at] === ')' && --depth === 0) return at + 1;
  }
  return text.length;
}

export function dateTokens(text: string, localZones: readonly LocalZoneName[]): readonly DateToken[] | null {
  const tokens: DateToken[] = [];
  let at = 0;
  let sign = '';
  const take = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    const match = pattern.exec(text);
    if (match !== null) at += match[0].length;
    return match;
  };
  for (;;) {
    take(/[ \t\n\v\f\r]+/y);
    if (at >= text.length) break;
    const number = take(/(\d+)(?:[.,](\d+))?/y);
    if (number !== null) {
      const negative = sign === '-';
      const whole = Number(number[1]);
      if (!Number.isSafeInteger(whole)) return null;
      if (number[2] !== undefined) {
        const magnitude = Number(`${number[1]}.${number[2]}`);
        tokens.push({ kind: sign === '' ? 'unsigned-decimal' : 'signed-decimal', value: negative ? -magnitude : magnitude });
      } else {
        tokens.push({ kind: sign === '' ? 'unsigned' : 'signed', value: negative ? -whole : whole, digits: number[1].length });
      }
      sign = '';
      continue;
    }
    sign = take(/[-+]/y)?.[0] ?? '';
    if (sign !== '') continue;
    const word = take(/[A-Za-z][A-Za-z.]*/y);
    if (word !== null) {
      const token = wordToken(word[0], localZones);
      if (token === null) return null;
      tokens.push(token);
      continue;
    }
    if (text[at] === '(') {
      at = afterComment(text, at);
      continue;
    }
    tokens.push({ kind: 'symbol', symbol: text[at++] });
  }
  tokens.push({ kind: 'end' });
  return tokens;
}
