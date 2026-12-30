import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';
import { rowidFormat } from '../executor/RowId';
import { RawValue, rawCell } from './RawValue';
import { OracleError } from '../../engine/types/DatabaseError';
import type { CellValue } from '../../engine/storage/BaseStorage';
import { fileDigestHex, fileDigestName, md4, md5, sha1, sha256, sha384, sha512 } from '@/crypto/hash';
import type { SqlFunctionBundle } from './types';
import { formatDayToSecond, formatYearToMonth, parseIntervalOfKind, secondsToNanoseconds } from './intervalValue';
import { jsonPathMatches, parseJson, type JsonValue } from './jsonPath';

const num = (value: CellValue): number => Number(value);
const unary = (fn: (n: number) => number) => ([v]: CellValue[]): CellValue => (v == null ? null : fn(num(v)));
const outOfRange = (value: number): never => { throw new OracleError(1428, `argument '${value}' is out of range`); };

const rawBytes = (v: unknown): number[] => (String(v).match(/../g) ?? []).map(pair => parseInt(pair, 16));
const bytesToRaw = (bytes: ArrayLike<number>): CellValue => rawCell(Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').toUpperCase());
const bitwiseRaw = (a: unknown, b: unknown, combine: (x: number, y: number) => number): CellValue => {
  if (a == null || b == null) return null;
  const left = rawBytes(a);
  const right = rawBytes(b);
  const shorter = Math.min(left.length, right.length);
  const longer = left.length >= right.length ? left : right;
  return bytesToRaw(longer.map((byte, i) => (i < shorter ? combine(left[i], right[i]) : byte)));
};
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

const JSON_RAW_MARK = '\u0002';

const jsonScalar = (value: CellValue): JsonValue => {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string' && value.startsWith(JSON_RAW_MARK)) return parseJson(value.slice(1)) ?? null;
  return value;
};

interface ClauseToken { readonly text: string; readonly quoted: boolean }

function splitClause(args: readonly CellValue[]): { values: CellValue[]; clause: ClauseToken[] } {
  const last = args[args.length - 1];
  if (typeof last === 'string' && last.startsWith('\u0001')) return { values: args.slice(0, -1), clause: JSON.parse(last.slice(1)) as ClauseToken[] };
  return { values: [...args], clause: [] };
}

const clauseWords = (clause: readonly ClauseToken[]): string[] => clause.map(token => (token.quoted ? `'${token.text}'` : token.text.toUpperCase()));

function nullHandling(words: readonly string[], fallback: 'NULL' | 'ABSENT'): 'NULL' | 'ABSENT' {
  const at = words.findIndex((word, index) => word === 'ON' && words[index + 1] === 'NULL');
  return at > 0 && (words[at - 1] === 'NULL' || words[at - 1] === 'ABSENT') ? words[at - 1] as 'NULL' | 'ABSENT' : fallback;
}

type OnClause = { kind: 'NULL' } | { kind: 'ERROR' } | { kind: 'DEFAULT'; value: CellValue };

function onClauses(clause: readonly ClauseToken[]): { empty: OnClause; error: OnClause } {
  const result: { empty: OnClause; error: OnClause } = { empty: { kind: 'NULL' }, error: { kind: 'NULL' } };
  for (let at = 0; at < clause.length; at++) {
    const word = clause[at].text.toUpperCase();
    if (clause[at].quoted) continue;
    let handler: OnClause | undefined;
    let next = at;
    if (word === 'DEFAULT' && clause[at + 1] !== undefined) {
      const literal = clause[at + 1];
      handler = { kind: 'DEFAULT', value: literal.quoted || Number.isNaN(Number(literal.text)) ? literal.text : Number(literal.text) };
      next = at + 2;
    } else if (word === 'ERROR' || word === 'NULL') {
      handler = { kind: word };
      next = at + 1;
    }
    if (handler !== undefined && clause[next]?.text.toUpperCase() === 'ON') {
      const target = clause[next + 1]?.text.toUpperCase();
      if (target === 'EMPTY') result.empty = handler;
      if (target === 'ERROR') result.error = handler;
    }
  }
  return result;
}

export function jsonArrayText(values: readonly CellValue[], keepNulls: boolean): string {
  return JSON.stringify(values.filter(value => keepNulls || value !== null).map(jsonScalar));
}

export function jsonObjectText(pairs: ReadonlyArray<readonly [CellValue, CellValue]>, absentNulls: boolean): string {
  const out: { [key: string]: JsonValue } = {};
  for (const [key, value] of pairs) {
    if (absentNulls && value === null) continue;
    out[String(key)] = jsonScalar(value);
  }
  return JSON.stringify(out);
}

export function jsonAggregateNullHandling(clauseTokens: ReadonlyArray<{ text: string; quoted: boolean }>, fallback: 'NULL' | 'ABSENT'): 'NULL' | 'ABSENT' {
  return nullHandling(clauseWords(clauseTokens), fallback);
}

function jsonDocument(document: CellValue): JsonValue | undefined {
  return parseJson(String(document));
}

function isLaxJsonContainer(text: string): boolean {
  const lax = text.replace(/'([^'\\]*)'/g, '"$1"').replace(/([{,]\s*)([A-Za-z_][\w$]*)(\s*:)/g, '$1"$2"$3');
  const parsed = parseJson(lax);
  return parsed !== undefined && parsed !== null && typeof parsed === 'object';
}

function jsonMergePatch(target: JsonValue, patch: JsonValue): JsonValue {
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const base: { [key: string]: JsonValue } = target !== null && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete base[key];
    else base[key] = jsonMergePatch(base[key] ?? null, value);
  }
  return base;
}

type JsonText = { kind: 'object'; members: Array<[string, JsonText]> } | { kind: 'array'; items: JsonText[] } | { kind: 'scalar'; text: string };

function jsonTextTree(text: string): JsonText {
  let at = 0;
  const skip = (): void => { while (at < text.length && /\s/.test(text[at])) at++; };
  const stringToken = (): string => {
    const start = at;
    at++;
    while (text[at] !== '"') at += text[at] === '\\' ? 2 : 1;
    at++;
    return text.slice(start, at);
  };
  const value = (): JsonText => {
    skip();
    if (text[at] === '{') {
      at++;
      const members: Array<[string, JsonText]> = [];
      skip();
      if (text[at] === '}') { at++; return { kind: 'object', members }; }
      for (;;) {
        skip();
        const key = stringToken();
        skip();
        at++;
        members.push([key, value()]);
        skip();
        if (text[at++] === '}') return { kind: 'object', members };
      }
    }
    if (text[at] === '[') {
      at++;
      const items: JsonText[] = [];
      skip();
      if (text[at] === ']') { at++; return { kind: 'array', items }; }
      for (;;) {
        items.push(value());
        skip();
        if (text[at++] === ']') return { kind: 'array', items };
      }
    }
    if (text[at] === '"') return { kind: 'scalar', text: stringToken() };
    const start = at;
    while (at < text.length && !/[\s,\]}]/.test(text[at])) at++;
    return { kind: 'scalar', text: /^-?\d/.test(text.slice(start, at)) ? text.slice(start, at).replace('e', 'E') : text.slice(start, at) };
  };
  return value();
}

function compactJson(node: JsonText): string {
  if (node.kind === 'scalar') return node.text;
  if (node.kind === 'array') return `[${node.items.map(compactJson).join(',')}]`;
  return `{${node.members.map(([key, item]) => `${key}:${compactJson(item)}`).join(',')}}`;
}

function prettyJson(node: JsonText, depth: number): string {
  if (node.kind === 'scalar') return node.text;
  const indent = '  '.repeat(depth);
  const inner = '  '.repeat(depth + 1);
  const open = node.kind === 'array' ? '[' : '{';
  const close = node.kind === 'array' ? ']' : '}';
  const members = node.kind === 'array'
    ? node.items.map(item => `${inner}${prettyJson(item, depth + 1)}`)
    : node.members.map(([key, item]) => (item.kind === 'scalar' ? `${inner}${key} : ${item.text}` : `${inner}${key} :\n${inner}${prettyJson(item, depth + 1)}`));
  return members.length === 0 ? `${open}\n${indent}${close}` : `${open}\n${members.join(',\n')}\n${indent}${close}`;
}

function jsonReturningLength(words: readonly string[]): number | undefined {
  const at = words.indexOf('RETURNING');
  if (at < 0 || words[at + 1] !== 'VARCHAR2' || words[at + 2] !== '(') return undefined;
  return Number(words[at + 3]);
}

export const CHAR_DUMP_TYPE = 96;
export const VARCHAR2_DUMP_TYPE = 1;
export const RAW_DUMP_TYPE = 23;

function integerStorageLength(value: number): number {
  let left = Math.abs(value);
  while (left !== 0 && left % 100 === 0) left /= 100;
  let pairs = 0;
  for (; left >= 1; left = Math.floor(left / 100)) pairs++;
  return 1 + pairs + (value < 0 ? 1 : 0);
}

export const numberStorageLength = (value: number): number =>
  (Number.isSafeInteger(value) ? integerStorageLength(value) : Number(/ Len=(\d+):/.exec(numberDump(value))?.[1] ?? 0));

export function dumpText(v: CellValue, formatArg: CellValue | undefined, characterTypeCode = CHAR_DUMP_TYPE): string {
  if (v == null) return 'NULL';
  const format = formatArg == null ? 10 : Number(formatArg);
  const radix = format % 1000;
  const numeric = typeof v === 'number' ? /^Typ=(\d+) Len=(\d+): (.*)$/.exec(numberDump(v)) : null;
  const typeCode = numeric === null ? String(characterTypeCode) : numeric[1];
  const raw = numeric === null && characterTypeCode === RAW_DUMP_TYPE;
  const bytes = numeric !== null ? numeric[3].split(',').map(Number)
    : raw ? (String(v).match(/../g) ?? []).map(pair => parseInt(pair, 16)) : [...encoder.encode(String(v))];
  const rendered = radix === 17
    ? bytes.map(byte => (byte >= 32 && byte < 127 ? String.fromCharCode(byte) : byte.toString(16))).join(',')
    : bytes.map(byte => byte.toString(radix === 8 ? 8 : radix === 16 ? 16 : 10)).join(',');
  const characterSet = format >= 1000 && numeric === null && !raw ? ' CharacterSet=AL32UTF8' : '';
  return `Typ=${typeCode} Len=${bytes.length}${characterSet}: ${rendered}`;
}

export const extendedFunctions: SqlFunctionBundle = {
  JSON_SERIALIZE: rawArgs => {
    const { values: [document], clause } = splitClause(rawArgs);
    if (document == null) return null;
    const words = clauseWords(clause);
    const parsed = jsonDocument(document);
    if (parsed === undefined || parsed === null || typeof parsed !== 'object') {
      if (words.includes('ERROR')) throw oracleFailure(ORACLE_ERRORS.ORA_40441);
      return null;
    }
    const tree = jsonTextTree(String(document));
    const text = words.includes('PRETTY') ? prettyJson(tree, 0) : compactJson(tree);
    const limit = jsonReturningLength(words);
    return limit === undefined ? text : text.slice(0, limit);
  },
  JSON_VALUE: rawArgs => {
    const { values: [document, path], clause } = splitClause(rawArgs);
    if (document == null || path == null) return null;
    const on = onClauses(clause);
    const settle = (handler: OnClause, error: () => never): CellValue => {
      if (handler.kind === 'ERROR') return error();
      return handler.kind === 'DEFAULT' ? handler.value : null;
    };
    const parsed = jsonDocument(document);
    if (parsed === undefined) return settle(on.error, () => { throw oracleFailure(ORACLE_ERRORS.ORA_40441); });
    const found = jsonPathMatches(parsed, String(path))[0];
    if (found === undefined) return settle(on.empty, () => { throw oracleFailure(ORACLE_ERRORS.ORA_40462); });
    if (found !== null && typeof found === 'object') return settle(on.error, () => { throw oracleFailure(ORACLE_ERRORS.ORA_40456); });
    if (found === null) return null;
    return clauseWords(clause).includes('RETURNING') && typeof found === 'number' ? found : String(found);
  },
  JSON_QUERY: rawArgs => {
    const { values: [document, path], clause } = splitClause(rawArgs);
    if (document == null || path == null) return null;
    const words = clauseWords(clause);
    const parsed = jsonDocument(document);
    if (parsed === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_40441);
    const matches = jsonPathMatches(parsed, String(path));
    const wrapped = words.includes('WITH') && words.includes('WRAPPER');
    const conditional = words.includes('CONDITIONAL');
    if (wrapped) {
      if (matches.length === 0) return null;
      const single = matches.length === 1 && matches[0] !== null && typeof matches[0] === 'object';
      return JSON.stringify(conditional && single ? matches[0] : matches);
    }
    const found = matches[0];
    return found !== null && found !== undefined && typeof found === 'object' ? JSON.stringify(found) : null;
  },
  IS_JSON: ([document]) => (document == null ? false : isLaxJsonContainer(String(document))),
  IS_NOT_JSON: ([document]) => (document == null ? false : !isLaxJsonContainer(String(document))),
  JSON_MERGEPATCH: ([target, patch]) => {
    if (target == null || patch == null) return null;
    const left = jsonDocument(target);
    const right = jsonDocument(patch);
    if (left === undefined || right === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_40441);
    return JSON.stringify(jsonMergePatch(left, right));
  },
  JSON_RAW: ([value]) => (value == null ? null : `${JSON_RAW_MARK}${String(value)}`),
  JSON_EXISTS: ([document, path]) => (document == null || path == null ? null : jsonPath(document, path) !== undefined),
  JSON_ARRAY: rawArgs => {
    const { values, clause } = splitClause(rawArgs);
    return jsonArrayText(values, nullHandling(clauseWords(clause), 'ABSENT') === 'NULL');
  },
  JSON_OBJECT: rawArgs => {
    const { values, clause } = splitClause(rawArgs);
    const pairs: Array<[CellValue, CellValue]> = [];
    for (let at = 0; at + 1 < values.length; at += 2) pairs.push([values[at], values[at + 1]]);
    return jsonObjectText(pairs, nullHandling(clauseWords(clause), 'NULL') === 'ABSENT');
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
  INSTRB: ([source, search, start, occurrence]) => {
    if (source == null || search == null) return null;
    const haystack = encoder.encode(String(source));
    const needle = encoder.encode(String(search));
    const backwards = start != null && num(start) < 0;
    const wanted = num(occurrence ?? 1);
    const matchesAt = (at: number): boolean => needle.every((byte, i) => haystack[at + i] === byte);
    let position = start == null ? 0 : backwards ? haystack.length + num(start) : num(start) - 1;
    let seen = 0;
    for (; position >= 0 && position + needle.length <= haystack.length; position += backwards ? -1 : 1) {
      if (matchesAt(position) && ++seen === wanted) return position + 1;
    }
    return 0;
  },
  ASCIISTR: ([v]) => (v == null ? null : [...String(v)].map(ch => (ch.charCodeAt(0) < 128 && ch !== '\\' ? ch : Array.from({ length: ch.length }, (_, i) => `\\${ch.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')}`).join(''))).join('')),
  SOUNDEX: ([v]) => (v == null ? null : soundex(String(v))),
  VSIZE: ([v]) => (v == null ? null : typeof v === 'number' ? numberStorageLength(v) : v instanceof RawValue ? rawBytes(v).length : encoder.encode(String(v)).length),
  DUMP: ([v, formatArg]) => dumpText(v, formatArg),
  UNISTR: ([v]) => (v == null ? null : String(v).replace(/\\([0-9A-Fa-f]{4})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))),
  RAWTOHEX: ([v]) => (v == null ? null : v instanceof RawValue ? String(v) : [...encoder.encode(String(v))].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()),
  ROWIDTOCHAR: ([value]) => (value == null ? null : String(value)),
  CHARTOROWID: ([value]) => {
    if (value == null) return null;
    if (rowidFormat(String(value)) === null) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01410), ORACLE_ERRORS.ORA_01410.replace(/^ORA-\d+: /, ''));
    return String(value);
  },
  HEXTORAW: ([v]) => {
    if (v == null) return null;
    if (!/^(?:[0-9A-Fa-f]{2})*[0-9A-Fa-f]?$/.test(String(v))) throw oracleFailure(ORACLE_ERRORS.ORA_01465);
    return rawCell(String(v));
  },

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
  TO_DSINTERVAL: ([text]) => {
    if (text == null) return null;
    const value = parseIntervalOfKind(String(text), 'DAY TO SECOND');
    if (value === null || value.kind !== 'DAY TO SECOND') throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01867), oracleError(ORACLE_ERRORS.ORA_01867).replace(/^ORA-\d+: /, ''));
    return formatDayToSecond(value.nanoseconds, NUMTO_INTERVAL_PRECISION, NUMTO_INTERVAL_PRECISION);
  },
  TO_YMINTERVAL: ([text]) => {
    if (text == null) return null;
    const value = parseIntervalOfKind(String(text), 'YEAR TO MONTH');
    if (value === null || value.kind !== 'YEAR TO MONTH') throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01867), oracleError(ORACLE_ERRORS.ORA_01867).replace(/^ORA-\d+: /, ''));
    return formatYearToMonth(value.months, NUMTO_INTERVAL_PRECISION);
  },
  TZ_OFFSET: ([zone]) => {
    if (zone == null) return null;
    const text = String(zone);
    return /^[+-]\d{2}:\d{2}$/.test(text) || /^(UTC|GMT)$/i.test(text) ? (/^[+-]/.test(text) ? text : '+00:00') : null;
  },

  'UTL_RAW.CAST_TO_RAW': ([v]) => (v == null ? null : rawCell([...encoder.encode(String(v))].map(b => b.toString(16).padStart(2, '0')).join(''))),
  'UTL_RAW.CONCAT': args => (args.some(v => v == null) ? null : rawCell(args.map(String).join(''))),
  'UTL_RAW.SUBSTR': ([v, position, length]) => {
    if (v == null || position == null) return null;
    const bytes = rawBytes(v);
    const requested = Number(position) === 0 ? 1 : Number(position);
    const start = requested > 0 ? requested - 1 : bytes.length + requested;
    if (start < 0 || start >= bytes.length || (length != null && Number(length) <= 0)) {
      throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_06502), `${oracleError(ORACLE_ERRORS.ORA_06502, '').replace(/^ORA-\d+: /, '')}\nORA-06512: at "SYS.UTL_RAW", line 380\nORA-06512: at line 1`);
    }
    return bytesToRaw(bytes.slice(start, length == null ? undefined : start + Number(length)));
  },
  'UTL_RAW.BIT_AND': ([a, b]) => bitwiseRaw(a, b, (x, y) => x & y),
  'UTL_RAW.BIT_OR': ([a, b]) => bitwiseRaw(a, b, (x, y) => x | y),
  'UTL_RAW.BIT_XOR': ([a, b]) => bitwiseRaw(a, b, (x, y) => x ^ y),
  'UTL_RAW.REVERSE': ([v]) => (v == null ? null : bytesToRaw(rawBytes(v).reverse())),
  'UTL_RAW.COMPARE': ([a, b, pad]) => {
    if (a == null || b == null) return null;
    const left = rawBytes(a);
    const right = rawBytes(b);
    const filler = pad == null ? 0 : rawBytes(pad)[0] ?? 0;
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      if ((left[i] ?? filler) !== (right[i] ?? filler)) return i + 1;
    }
    return 0;
  },
  'UTL_RAW.CAST_TO_BINARY_INTEGER': ([v, endianness]) => {
    if (v == null) return null;
    const bytes = rawBytes(v).slice(0, 4);
    const ordered = Number(endianness) === 2 ? bytes.reverse() : bytes;
    return ordered.reduce((acc, byte) => acc * 256 + byte, 0) | 0;
  },
  'UTL_RAW.CAST_FROM_BINARY_INTEGER': ([v, endianness]) => {
    if (v == null) return null;
    const bytes = [24, 16, 8, 0].map(shift => (Number(v) >> shift) & 0xff);
    return bytesToRaw(Number(endianness) === 2 ? bytes.reverse() : bytes);
  },
  'UTL_ENCODE.BASE64_ENCODE': ([v]) => (v == null ? null : bytesToRaw(encoder.encode(btoa(String.fromCharCode(...rawBytes(v)))))),
  'UTL_ENCODE.BASE64_DECODE': ([v]) => (v == null ? null : bytesToRaw([...atob(decoder.decode(Uint8Array.from(rawBytes(v))))].map(c => c.charCodeAt(0)))),
  'UTL_I18N.STRING_TO_RAW': ([v, charset]) => {
    if (v == null) return null;
    const name = charset == null ? 'AL32UTF8' : String(charset).toUpperCase();
    if (name === 'AL32UTF8' || name === 'UTF8') return bytesToRaw(encoder.encode(String(v)));
    if (name === 'WE8ISO8859P1' || name === 'US7ASCII') return bytesToRaw([...String(v)].map(c => (c.charCodeAt(0) < (name === 'US7ASCII' ? 128 : 256) ? c.charCodeAt(0) : 0x3f)));
    return null;
  },
  'DBMS_LOB.COMPARE': ([a, b, amount, offsetA, offsetB]) => {
    if (a == null || b == null) return null;
    const unit = a instanceof RawValue ? 2 : 1;
    const slice = (v: unknown, offset: unknown) => String(v).slice((Number(offset ?? 1) - 1) * unit, amount == null ? undefined : (Number(offset ?? 1) - 1 + Number(amount)) * unit);
    const left = slice(a, offsetA);
    const right = slice(b, offsetB);
    return left < right ? -1 : left > right ? 1 : 0;
  },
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
    if (!/^[A-Za-z][\w$#]*$/.test(String(v)) && !/^"[^"]+"$/.test(String(v))) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_44003), `${ORACLE_ERRORS.ORA_44003.replace(/^ORA-\d+: /, '')}\nORA-06512: at "SYS.DBMS_ASSERT", line 215`);
    return String(v);
  },
  'DBMS_ASSERT.SCHEMA_NAME': ([v], ctx) => {
    if (v == null || !ctx.schemaExists(String(v)) || String(v) !== String(v).toUpperCase()) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_44001), `${ORACLE_ERRORS.ORA_44001.replace(/^ORA-\d+: /, '')}\nORA-06512: at "SYS.DBMS_ASSERT", line 410`);
    return String(v);
  },
  'DBMS_ASSERT.SQL_OBJECT_NAME': ([v], ctx) => {
    const failure = (): never => { throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_44002), `${ORACLE_ERRORS.ORA_44002.replace(/^ORA-\d+: /, '')}\nORA-06512: at "SYS.DBMS_ASSERT", line 472\nORA-06512: at "SYS.DBMS_ASSERT", line 467`); };
    if (v == null) return failure();
    const part = '(?:[A-Za-z][\\w$#]*|"[^"]+")';
    const match = new RegExp(`^(?:(${part})\\.)?(${part})$`).exec(String(v));
    if (match === null) return failure();
    const normalise = (word: string | undefined): string | null => (word === undefined ? null : word.startsWith('"') ? word.slice(1, -1) : word.toUpperCase());
    if (!ctx.objectVisible(normalise(match[1]), normalise(match[2])!)) return failure();
    return String(v);
  },
  'DBMS_ASSERT.QUALIFIED_SQL_NAME': ([v]) => {
    const part = '(?:[A-Za-z][\\w$#]*|"[^"]+")';
    const dotted = `${part}(?:\\.${part})*`;
    if (v == null || !new RegExp(`^${dotted}(?:@${dotted})?$`).test(String(v))) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_44004), `${ORACLE_ERRORS.ORA_44004.replace(/^ORA-\d+: /, '')}\nORA-06512: at "SYS.DBMS_ASSERT", line 375\nORA-06512: at "SYS.DBMS_ASSERT", line 315`);
    return String(v);
  },
  'DBMS_ASSERT.ENQUOTE_LITERAL': ([v]) => {
    if (v == null) return null;
    if (/(^|[^'])'('')*([^']|$)/.test(String(v))) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_06502), `${oracleError(ORACLE_ERRORS.ORA_06502, '').replace(/^ORA-\d+: /, '')}\nORA-06512: at "SYS.DBMS_ASSERT", line 493\nORA-06512: at "SYS.DBMS_ASSERT", line 583`);
    return `'${String(v)}'`;
  },
  'DBMS_ASSERT.ENQUOTE_NAME': ([v, capitalize]) => (v == null ? null : `"${capitalize === false ? String(v) : String(v).toUpperCase()}"`),

  LNNVL: ([condition]) => condition !== true && condition !== 1,
  'DBMS_CRYPTO.HASH': ([value, type]) => {
    const digests: Record<number, (bytes: Uint8Array) => Uint8Array> = { 1: md4, 2: md5, 3: sha1, 4: sha256, 5: sha384, 6: sha512 };
    const digest = digests[Number(type)];
    if (digest === undefined) throw new OracleError(28827, 'invalid cipher type passed\nORA-06512: at "SYS.DBMS_CRYPTO_FFI", line 131\nORA-06512: at "SYS.DBMS_CRYPTO", line 72');
    if (value == null) return null;
    const text = String(value);
    const bytes = value instanceof RawValue ? Uint8Array.from(text.match(/../g) ?? [], pair => parseInt(pair, 16)) : new TextEncoder().encode(text);
    return rawCell(Array.from(digest(bytes), byte => byte.toString(16).padStart(2, '0')).join(''));
  },
  STANDARD_HASH: ([value, algorithm]) => {
    if (value == null) return null;
    const name = fileDigestName(String(algorithm ?? 'SHA1'));
    if (name === null) throw new OracleError(28238, 'invalid hash algorithm');
    return fileDigestHex(name, String(value)).toUpperCase();
  },
};
