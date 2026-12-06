import { OracleError } from '../../engine/types/DatabaseError';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDINAL_WORDS = ['ZERO', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN',
  'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const TENS_WORDS = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];

export type DateToken =
  | { kind: 'text'; text: string }
  | { kind: 'field'; name: string; written: string; suffix: string };

const FIELD_NAMES = [
  'SYYYY', 'YYYY', 'YYY', 'YY', 'Y', 'RRRR', 'RR', 'IYYY', 'IYY', 'IY', 'MONTH', 'MON', 'MM', 'RM', 'MI', 'DDD', 'DD', 'DAY', 'DY', 'DL', 'DS', 'TS', 'D',
  'HH24', 'HH12', 'HH', 'SSSSS', 'SS', 'FF9', 'FF8', 'FF7', 'FF6', 'FF5', 'FF4', 'FF3', 'FF2', 'FF1', 'FF', 'A.M.', 'P.M.', 'AM', 'PM', 'A.D.', 'B.C.', 'AD', 'BC',
  'WW', 'IW', 'W', 'Q', 'J', 'SCC', 'CC', 'TZH', 'TZM', 'TZR', 'TZD', 'X', 'I',
];

export function tokenizeDateFormat(model: string): DateToken[] {
  const tokens: DateToken[] = [];
  let at = 0;
  while (at < model.length) {
    const ch = model[at];
    if (ch === '"') {
      const end = model.indexOf('"', at + 1);
      const text = end < 0 ? model.slice(at + 1) : model.slice(at + 1, end);
      tokens.push({ kind: 'text', text });
      at = end < 0 ? model.length : end + 1;
      continue;
    }
    const rest = model.slice(at);
    const upper = rest.toUpperCase();
    if (upper.startsWith('FM')) { tokens.push({ kind: 'field', name: 'FM', written: rest.slice(0, 2), suffix: '' }); at += 2; continue; }
    if (upper.startsWith('FX')) { at += 2; continue; }
    const name = FIELD_NAMES.find(candidate => upper.startsWith(candidate));
    if (name === undefined) {
      tokens.push({ kind: 'text', text: ch });
      at += 1;
      continue;
    }
    let length = name.length;
    let suffix = '';
    const after = upper.slice(length);
    for (const candidate of ['SPTH', 'THSP', 'TH', 'SP']) {
      if (after.startsWith(candidate)) { suffix = candidate; length += candidate.length; break; }
    }
    tokens.push({ kind: 'field', name, written: rest.slice(0, name.length), suffix });
    at += length;
  }
  return tokens;
}

function matchCase(written: string, value: string): string {
  const letters = written.replace(/[^A-Za-z]/g, '');
  if (letters.length === 0) return value;
  if (letters === letters.toUpperCase()) return value.toUpperCase();
  if (letters === letters.toLowerCase()) return value.toLowerCase();
  return value;
}

function ordinalSuffix(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return 'TH';
  return ({ 1: 'ST', 2: 'ND', 3: 'RD' } as Record<number, string>)[n % 10] ?? 'TH';
}

function spell(n: number): string {
  if (n < 20) return ORDINAL_WORDS[n];
  if (n < 100) return `${TENS_WORDS[Math.floor(n / 10)]}${n % 10 ? `-${ORDINAL_WORDS[n % 10]}` : ''}`;
  if (n < 1000) return `${ORDINAL_WORDS[Math.floor(n / 100)]} HUNDRED${n % 100 ? ` ${spell(n % 100)}` : ''}`;
  return `${spell(Math.floor(n / 1000))} THOUSAND${n % 1000 ? ` ${spell(n % 1000)}` : ''}`;
}

function isoWeekOf(d: Date): { week: number; year: number } {
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNumber = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNumber + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((target.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return { week, year: target.getUTCFullYear() };
}

function dayOfYear(d: Date): number {
  return Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1;
}

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export interface DateFormatInput {
  wall: Date;
  fraction?: string;
  zone?: string;
}

export function formatDateModel(input: DateFormatInput, model: string): string {
  const d = input.wall;
  const tokens = tokenizeDateFormat(model);
  let fill = true;
  let out = '';
  const num = (value: number, width: number, token: DateToken & { kind: 'field' }): string => {
    let text = fill ? String(value).padStart(width, '0') : String(value);
    if (token.suffix.includes('SP')) text = spell(value);
    if (token.suffix.includes('TH')) text += matchCase(token.written, ordinalSuffix(value));
    return text;
  };
  const name = (value: string, width: number, token: DateToken & { kind: 'field' }): string => {
    const cased = matchCase(token.written, value);
    return fill ? cased.padEnd(width, ' ') : cased;
  };
  const fraction = (digits: number): string => (input.fraction ?? '').padEnd(digits, '0').slice(0, digits);
  for (const token of tokens) {
    if (token.kind === 'text') { out += token.text; continue; }
    const field = token;
    const hour = d.getUTCHours();
    switch (field.name) {
      case 'FM': fill = !fill; break;
      case 'SYYYY': out += (d.getUTCFullYear() < 0 ? '-' : '') + String(Math.abs(d.getUTCFullYear())).padStart(4, '0'); break;
      case 'YYYY': out += num(d.getUTCFullYear(), 4, field); break;
      case 'YYY': out += String(d.getUTCFullYear() % 1000).padStart(3, '0'); break;
      case 'YY': out += String(d.getUTCFullYear() % 100).padStart(2, '0'); break;
      case 'Y': out += String(d.getUTCFullYear() % 10); break;
      case 'RRRR': out += String(d.getUTCFullYear()).padStart(4, '0'); break;
      case 'RR': out += String(d.getUTCFullYear() % 100).padStart(2, '0'); break;
      case 'IYYY': out += String(isoWeekOf(d).year).padStart(4, '0'); break;
      case 'IYY': out += String(isoWeekOf(d).year % 1000).padStart(3, '0'); break;
      case 'IY': out += String(isoWeekOf(d).year % 100).padStart(2, '0'); break;
      case 'I': out += String(isoWeekOf(d).year % 10); break;
      case 'MONTH': out += name(MONTHS[d.getUTCMonth()], 9, field); break;
      case 'MON': out += matchCase(field.written, MONTHS[d.getUTCMonth()].slice(0, 3)); break;
      case 'MM': out += num(d.getUTCMonth() + 1, 2, field); break;
      case 'RM': out += matchCase(field.written, ROMAN_MONTHS[d.getUTCMonth()]); break;
      case 'MI': out += num(d.getUTCMinutes(), 2, field); break;
      case 'DDD': out += num(dayOfYear(d), 3, field); break;
      case 'DD': out += num(d.getUTCDate(), 2, field); break;
      case 'DAY': out += name(DAYS[d.getUTCDay()], 9, field); break;
      case 'DY': out += matchCase(field.written, DAYS[d.getUTCDay()].slice(0, 3)); break;
      case 'D': out += String(d.getUTCDay() + 1); break;
      case 'DL': out += `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')}, ${d.getUTCFullYear()}`; break;
      case 'DS': out += `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCDate()).padStart(2, '0')}/${d.getUTCFullYear()}`; break;
      case 'TS': out += `${String(hour % 12 || 12).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`; break;
      case 'HH24': out += num(hour, 2, field); break;
      case 'HH12': case 'HH': out += num(hour % 12 || 12, 2, field); break;
      case 'SSSSS': out += String(hour * 3600 + d.getUTCMinutes() * 60 + d.getUTCSeconds()).padStart(5, '0'); break;
      case 'SS': out += num(d.getUTCSeconds(), 2, field); break;
      case 'FF': out += fraction(6); break;
      case 'AM': case 'PM': out += matchCase(field.written, hour < 12 ? 'AM' : 'PM'); break;
      case 'A.M.': case 'P.M.': out += matchCase(field.written, hour < 12 ? 'A.M.' : 'P.M.'); break;
      case 'AD': case 'BC': out += matchCase(field.written, d.getUTCFullYear() > 0 ? 'AD' : 'BC'); break;
      case 'A.D.': case 'B.C.': out += matchCase(field.written, d.getUTCFullYear() > 0 ? 'A.D.' : 'B.C.'); break;
      case 'WW': out += num(Math.floor((dayOfYear(d) - 1) / 7) + 1, 2, field); break;
      case 'IW': out += num(isoWeekOf(d).week, 2, field); break;
      case 'W': out += String(Math.floor((d.getUTCDate() - 1) / 7) + 1); break;
      case 'Q': out += String(Math.floor(d.getUTCMonth() / 3) + 1); break;
      case 'J': out += String(Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000) + 2440588); break;
      case 'CC': case 'SCC': out += String(Math.ceil(d.getUTCFullYear() / 100)).padStart(2, '0'); break;
      case 'TZH': out += (input.zone ?? '+00:00').slice(0, 3); break;
      case 'TZM': out += (input.zone ?? '+00:00').slice(4, 6); break;
      case 'TZR': case 'TZD': out += input.zone ?? '+00:00'; break;
      case 'X': out += '.'; break;
      default:
        if (field.name.startsWith('FF')) out += fraction(Number(field.name.slice(2)));
    }
  }
  return out;
}

export interface ParsedDate {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  fraction: string;
}

const MONTH_MATCH = MONTHS.map(m => m.toUpperCase());
const DAY_MATCH = DAYS.map(m => m.toUpperCase());

export function parseDateModel(text: string, model: string, currentYear: number, rrYear: (twoDigit: number) => number): ParsedDate {
  const tokens = tokenizeDateFormat(model);
  const result: ParsedDate = { year: currentYear, month: new Date().getUTCMonth() + 1, day: 1, hour: 0, minute: 0, second: 0, fraction: '' };
  let monthSet = false;
  let pm: boolean | null = null;
  let hour12 = false;
  let julian: number | null = null;
  let dayOfYearValue: number | null = null;
  let at = 0;
  const upper = text.toUpperCase();
  const readNumber = (maxDigits: number, minDigits = 1): number => {
    const match = new RegExp(`^\\d{${minDigits},${maxDigits}}`).exec(text.slice(at));
    if (match === null) throw new OracleError(1861, 'literal does not match format string');
    at += match[0].length;
    return Number(match[0]);
  };
  const failFormat = (): never => { throw new OracleError(1861, 'literal does not match format string'); };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.kind === 'text') {
      if (/^\s+$/.test(token.text)) { while (at < text.length && /\s/.test(text[at])) at++; continue; }
      if (text[at] !== token.text) {
        if (/^[^A-Za-z0-9]$/.test(token.text) && /[^A-Za-z0-9]/.test(text[at] ?? '')) { at++; continue; }
        failFormat();
      }
      at++;
      continue;
    }
    switch (token.name) {
      case 'FM': break;
      case 'YYYY': case 'SYYYY': case 'RRRR': {
        const match = /^\d{1,4}/.exec(text.slice(at));
        if (match === null) failFormat();
        at += match![0].length;
        const value = Number(match![0]);
        result.year = token.name === 'RRRR' && match![0].length <= 2 ? rrYear(value) : value;
        if (value === 0) throw new OracleError(1841, '(full) year must be between -4713 and +9999, and not be 0');
        break;
      }
      case 'YYY': result.year = Math.floor(currentYear / 1000) * 1000 + readNumber(3); break;
      case 'YY': result.year = Math.floor(currentYear / 100) * 100 + readNumber(2); break;
      case 'Y': result.year = Math.floor(currentYear / 10) * 10 + readNumber(1); break;
      case 'RR': {
        const digits = /^\d{1,2}/.exec(text.slice(at));
        if (digits === null) failFormat();
        at += digits![0].length;
        result.year = digits![0].length === 2 ? rrYear(Number(digits![0])) : Number(digits![0]);
        break;
      }
      case 'MM': {
        const value = readNumber(2);
        if (value < 1 || value > 12) throw new OracleError(1843, 'not a valid month');
        result.month = value;
        monthSet = true;
        break;
      }
      case 'MONTH': case 'MON': {
        const names = token.name === 'MON' ? MONTH_MATCH.map(m => m.slice(0, 3)) : MONTH_MATCH;
        let found = -1;
        for (let m = 0; m < 12; m++) {
          if (upper.startsWith(names[m], at)) { found = m; at += names[m].length; break; }
        }
        if (found < 0 && token.name === 'MONTH') {
          for (let m = 0; m < 12; m++) {
            if (upper.startsWith(MONTH_MATCH[m].slice(0, 3), at)) { found = m; at += 3; break; }
          }
        }
        if (found < 0) throw new OracleError(1843, 'not a valid month');
        result.month = found + 1;
        monthSet = true;
        break;
      }
      case 'DD': {
        const value = readNumber(2);
        if (value < 1 || value > 31) throw new OracleError(1847, 'day of month must be between 1 and last day of month');
        result.day = value;
        break;
      }
      case 'DDD': dayOfYearValue = readNumber(3); break;
      case 'DAY': case 'DY': {
        const names = token.name === 'DY' ? DAY_MATCH.map(m => m.slice(0, 3)) : DAY_MATCH;
        const found = names.findIndex(candidate => upper.startsWith(candidate, at));
        if (found < 0) throw new OracleError(1846, 'not a valid day of the week');
        at += names[found].length;
        break;
      }
      case 'D': readNumber(1); break;
      case 'HH24': {
        const value = readNumber(2);
        if (value > 23) throw new OracleError(1850, 'hour must be between 0 and 23');
        result.hour = value;
        break;
      }
      case 'HH': case 'HH12': {
        const value = readNumber(2);
        if (value < 1 || value > 12) throw new OracleError(1849, 'hour must be between 1 and 12');
        result.hour = value;
        hour12 = true;
        break;
      }
      case 'MI': {
        const value = readNumber(2);
        if (value > 59) throw new OracleError(1851, 'minutes must be between 0 and 59');
        result.minute = value;
        break;
      }
      case 'SS': {
        const value = readNumber(2);
        if (value > 59) throw new OracleError(1852, 'seconds must be between 0 and 59');
        result.second = value;
        break;
      }
      case 'SSSSS': {
        const value = readNumber(5);
        result.hour = Math.floor(value / 3600);
        result.minute = Math.floor((value % 3600) / 60);
        result.second = value % 60;
        break;
      }
      case 'AM': case 'PM': case 'A.M.': case 'P.M.': {
        const compact = upper.slice(at, at + 4).replace(/\./g, '');
        if (compact.startsWith('PM')) pm = true;
        else if (compact.startsWith('AM')) pm = false;
        else throw new OracleError(1855, 'AM/A.M. or PM/P.M. required');
        at += token.name.includes('.') ? 4 : 2;
        break;
      }
      case 'J': julian = readNumber(7); break;
      case 'Q': case 'W': case 'WW': case 'IW': readNumber(2); break;
      case 'X': if (text[at] === '.' || text[at] === ',') at++; break;
      default:
        if (token.name.startsWith('FF')) {
          const digits = /^\d{1,9}/.exec(text.slice(at));
          if (digits !== null) { result.fraction = digits[0]; at += digits[0].length; }
        } else if (token.name === 'TZH' || token.name === 'TZM') {
          readNumber(2);
        }
    }
  }
  if (at < text.length) throw new OracleError(1830, 'date format picture ends before converting entire input string');
  if (hour12) {
    if (pm === null) pm = false;
    result.hour = (result.hour % 12) + (pm ? 12 : 0);
  } else if (pm !== null && result.hour > 12) {
    throw new OracleError(1849, 'hour must be between 1 and 12');
  }
  if (julian !== null) {
    const date = new Date((julian - 2440588) * 86400000);
    result.year = date.getUTCFullYear(); result.month = date.getUTCMonth() + 1; result.day = date.getUTCDate();
  } else if (dayOfYearValue !== null) {
    const date = new Date(Date.UTC(result.year, 0, dayOfYearValue));
    result.month = date.getUTCMonth() + 1; result.day = date.getUTCDate();
  } else if (!monthSet && tokens.some(t => t.kind === 'field' && /^(DD|YYYY|YY|RR)/.test(t.name))) {
    result.month = new Date().getUTCMonth() + 1;
  }
  const lastDay = new Date(Date.UTC(result.year, result.month, 0)).getUTCDate();
  if (result.day > lastDay) throw new OracleError(1839, 'date not valid for month specified');
  return result;
}
