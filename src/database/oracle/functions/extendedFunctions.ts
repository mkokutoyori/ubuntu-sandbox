import { ORACLE_ERRORS, oracleErrorCode } from '../OracleConfig';
import { decodeRowid } from '../executor/RowId';
import { RawValue, rawCell } from './RawValue';
import { OracleError } from '../../engine/types/DatabaseError';
import type { CellValue } from '../../engine/storage/BaseStorage';
import { fileDigestHex, fileDigestName } from '@/crypto/hash';
import type { SqlFunctionBundle } from './types';
import { formatDayToSecond, formatYearToMonth, secondsToNanoseconds } from './intervalValue';
import { jsonPathMatches, parseJson, type JsonValue } from './jsonPath';

const num = (value: CellValue): number => Number(value);
const unary = (fn: (n: number) => number) => ([v]: CellValue[]): CellValue => (v == null ? null : fn(num(v)));
const outOfRange = (value: number): never => { throw new OracleError(1428, `argument '${value}' is out of range`); };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const NUMTO_INTERVAL_PRECISION = 9;

function soundex(word: string): string {
  const letters = word.toUpperCase().replace(/[^A-Z]/g, '');
  if (letters.length === 0) return '';
  const codes: Record<string, string> = { B: '1', F: '1', P: '1', V: '1', C: '2', G: '2', J: '2', K: '2', Q: '2', S: '2', X: '2', Z: '2', D: '3', T: '3', L: '4', M: '5', N: '5', R: '6' };
  let out = letters[0];
  let previous = codes[letters[0]] ?? '';
  for (const ch of letters.slice(1)) {
    const code = codes[ch] ?? '';
    if (code !== '' && code !== previous) out += code;
    if (ch !== 'H' && ch !== 'W') previous = code;
    if (out.length === 4) break;
  }
  return out.padEnd(4, '0');
}

export function numberInternalHex(value: number): string {
  return numberDump(value).split(': ')[1].split(',').map(byte => Number(byte).toString(16).toUpperCase().padStart(2, '0')).join('');
}

function numberDump(value: number): string {
  if (value === 0) return 'Typ=2 Len=1: 128';
  const negative = value < 0;
  const [digitText, exponentText] = Math.abs(value).toExponential(14).split('e');
  const digits = digitText.replace('.', '').replace(/0+$/, '');
  const exponent = Number(exponentText);
  const firstWidth = ((exponent % 2) + 2) % 2 === 0 ? 1 : 2;
  const pairs: number[] = [Number(digits.slice(0, firstWidth).padEnd(firstWidth, '0'))];
  for (let at = firstWidth; at < digits.length; at += 2) pairs.push(Number(digits.slice(at, at + 2).padEnd(2, '0')));
  const base = Math.floor(exponent / 2);
  if (negative) return `Typ=2 Len=${pairs.length + 2}: ${62 - base},${pairs.map(p => 101 - p).join(',')},102`;
  return `Typ=2 Len=${pairs.length + 1}: ${193 + base},${pairs.map(p => p + 1).join(',')}`;
}

function jsonPath(document: CellValue, path: CellValue): JsonValue | undefined {
  const parsed = parseJson(String(document));
  if (parsed === undefined) throw new OracleError(40441, 'JSON syntax error');
  return jsonPathMatches(parsed, String(path))[0];
}

const jsonScalar = (value: CellValue): JsonValue => (value instanceof Date ? value.toISOString() : value);

export const extendedFunctions: SqlFunctionBundle = {
  JSON_VALUE: ([document, path]) => {
    if (document == null || path == null) return null;
    const found = jsonPath(document, path);
    if (found === undefined || found === null || typeof found === 'object') return null;
    return typeof found === 'boolean' ? String(found) : found;
  },
  JSON_QUERY: ([document, path]) => {
    if (document == null || path == null) return null;
    const found = jsonPath(document, path);
    return found !== null && typeof found === 'object' ? JSON.stringify(found) : null;
  },
  JSON_EXISTS: ([document, path]) => (document == null || path == null ? null : jsonPath(document, path) !== undefined),
  JSON_ARRAY: args => JSON.stringify(args.filter(value => value !== null).map(jsonScalar)),
  JSON_OBJECT: args => {
    const out: { [key: string]: JsonValue } = {};
    for (let at = 0; at + 1 < args.length; at += 2) out[String(args[at])] = jsonScalar(args[at + 1]);
    return JSON.stringify(out);
  },

  TRANSLATE: ([source, from, to]) => {
    if (source == null || from == null || to == null) return null;
    const fromChars = [...String(from)];
    const toChars = [...String(to)];
    return [...String(source)].map(ch => {
      const at = fromChars.indexOf(ch);
      return at < 0 ? ch : (toChars[at] ?? '');
    }).join('');
  },
  LENGTHB: ([v]) => (v == null ? null : encoder.encode(String(v)).length),
  LENGTHC: ([v]) => (v == null ? null : [...String(v)].length),
  SUBSTRB: ([v, start, length]) => {
    if (v == null) return null;
    const bytes = encoder.encode(String(v));
    let from = num(start ?? 1);
    if (from < 0) from = bytes.length + from + 1;
    if (from === 0) from = 1;
    const slice = length == null ? bytes.slice(from - 1) : bytes.slice(from - 1, from - 1 + num(length));
    return decoder.decode(slice);
  },
  SOUNDEX: ([v]) => (v == null ? null : soundex(String(v))),
  VSIZE: ([v]) => (v == null ? null : typeof v === 'number' ? Math.ceil(String(Math.abs(v)).replace(/\D/g, '').replace(/^0+/, '').length / 2) + 1 : encoder.encode(String(v)).length),
  DUMP: ([v]) => {
    if (v == null) return 'NULL';
    if (typeof v === 'number') return numberDump(v);
    const bytes = [...encoder.encode(String(v))];
    return `Typ=96 Len=${bytes.length}: ${bytes.join(',')}`;
  },
  UNISTR: ([v]) => (v == null ? null : String(v).replace(/\\([0-9A-Fa-f]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))),
  RAWTOHEX: ([v]) => (v == null ? null : v instanceof RawValue ? String(v) : [...encoder.encode(String(v))].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()),
  ROWIDTOCHAR: ([value]) => (value == null ? null : String(value)),
  CHARTOROWID: ([value]) => {
    if (value == null) return null;
    if (decodeRowid(String(value)) === null) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01410), ORACLE_ERRORS.ORA_01410.replace(/^ORA-\d+: /, ''));
    return String(value);
  },
  HEXTORAW: ([v]) => (v == null ? null : rawCell(String(v))),

  BITAND: ([a, b]) => (a == null || b == null ? null : Number(BigInt(Math.trunc(num(a))) & BigInt(Math.trunc(num(b))))),
  BIN_TO_NUM: args => args.reduce<number>((total, bit) => total * 2 + num(bit), 0),
  EXP: unary(Math.exp),
  LN: unary(n => (n <= 0 ? outOfRange(n) : Math.log(n))),
  LOG: ([base, value]) => {
    if (base == null || value == null) return null;
    if (num(base) <= 0 || num(base) === 1) outOfRange(num(base));
    if (num(value) <= 0) outOfRange(num(value));
    return Math.log(num(value)) / Math.log(num(base));
  },
  SIN: unary(Math.sin), COS: unary(Math.cos), TAN: unary(Math.tan),
  ASIN: unary(n => (Math.abs(n) > 1 ? outOfRange(n) : Math.asin(n))),
  ACOS: unary(n => (Math.abs(n) > 1 ? outOfRange(n) : Math.acos(n))),
  ATAN: unary(Math.atan),
  ATAN2: ([y, x]) => (y == null || x == null ? null : Math.atan2(num(y), num(x))),
  SINH: unary(Math.sinh), COSH: unary(Math.cosh), TANH: unary(Math.tanh),
  NANVL: ([value, replacement]) => (typeof value === 'number' && Number.isNaN(value) ? replacement ?? null : value ?? null),
  WIDTH_BUCKET: ([value, low, high, buckets]) => {
    if (value == null || low == null || high == null || buckets == null) return null;
    const v = num(value), lo = num(low), hi = num(high), n = num(buckets);
    if (lo < hi) return v < lo ? 0 : v >= hi ? n + 1 : Math.floor(((v - lo) * n) / (hi - lo)) + 1;
    return v > lo ? 0 : v <= hi ? n + 1 : Math.floor(((lo - v) * n) / (lo - hi)) + 1;
  },

  NUMTODSINTERVAL: ([value, unit]) => {
    if (value == null || unit == null) return null;
    const seconds = num(value) * ({ DAY: 86400, HOUR: 3600, MINUTE: 60, SECOND: 1 } as Record<string, number>)[String(unit).toUpperCase()];
    if (Number.isNaN(seconds)) throw new OracleError(1760, 'illegal argument for function');
    return formatDayToSecond(secondsToNanoseconds(seconds), NUMTO_INTERVAL_PRECISION, NUMTO_INTERVAL_PRECISION);
  },
  NUMTOYMINTERVAL: ([value, unit]) => {
    if (value == null || unit == null) return null;
    const months = Math.round(num(value) * (String(unit).toUpperCase() === 'YEAR' ? 12 : String(unit).toUpperCase() === 'MONTH' ? 1 : Number.NaN));
    if (Number.isNaN(months)) throw new OracleError(1760, 'illegal argument for function');
    return formatYearToMonth(months, NUMTO_INTERVAL_PRECISION);
  },
  TZ_OFFSET: ([zone]) => {
    if (zone == null) return null;
    const text = String(zone);
    return /^[+-]\d{2}:\d{2}$/.test(text) || /^(UTC|GMT)$/i.test(text) ? (/^[+-]/.test(text) ? text : '+00:00') : null;
  },

  'UTL_RAW.CAST_TO_RAW': ([v]) => (v == null ? null : rawCell([...encoder.encode(String(v))].map(b => b.toString(16).padStart(2, '0')).join(''))),
  'UTL_RAW.LENGTH': ([v]) => (v == null ? null : String(v).length / 2),
  EMPTY_CLOB: () => '',
  EMPTY_BLOB: () => rawCell(''),
  'DBMS_LOB.SUBSTR': ([v, amount, offset]) => {
    if (v == null || amount == null || offset == null) return null;
    const text = String(v);
    const unit = v instanceof RawValue ? 2 : 1;
    const start = (Number(offset) - 1) * unit;
    const piece = text.slice(start, start + Number(amount) * unit);
    return piece === '' ? null : v instanceof RawValue ? rawCell(piece) : piece;
  },
  'DBMS_LOB.INSTR': ([v, pattern, offset, occurrence]) => {
    if (v == null || pattern == null) return null;
    const text = String(v);
    let from = Number(offset ?? 1) - 1;
    for (let found = 0, position = -1; found < Number(occurrence ?? 1); found++) {
      position = text.indexOf(String(pattern), from);
      if (position < 0) return 0;
      if (found === Number(occurrence ?? 1) - 1) return position + 1;
      from = position + 1;
    }
    return 0;
  },
  'UTL_RAW.CAST_TO_VARCHAR2': ([v]) => {
    if (v == null) return null;
    const hex = String(v);
    const bytes = new Uint8Array((hex.match(/../g) ?? []).map(pair => parseInt(pair, 16)));
    return decoder.decode(bytes);
  },
  'DBMS_ASSERT.SIMPLE_SQL_NAME': ([v]) => {
    if (v == null) return null;
    if (!/^[A-Za-z][\w$#]*$/.test(String(v)) && !/^"[^"]+"$/.test(String(v))) throw new OracleError(44003, 'invalid SQL name');
    return String(v);
  },
  'DBMS_ASSERT.ENQUOTE_LITERAL': ([v]) => (v == null ? null : `'${String(v).replace(/'/g, "''")}'`),
  'DBMS_ASSERT.ENQUOTE_NAME': ([v, capitalize]) => (v == null ? null : `"${capitalize === false ? String(v) : String(v).toUpperCase()}"`),

  LNNVL: ([condition]) => condition !== true && condition !== 1,
  STANDARD_HASH: ([value, algorithm]) => {
    if (value == null) return null;
    const name = fileDigestName(String(algorithm ?? 'SHA1'));
    if (name === null) throw new OracleError(28238, 'invalid hash algorithm');
    return fileDigestHex(name, String(value)).toUpperCase();
  },
};
