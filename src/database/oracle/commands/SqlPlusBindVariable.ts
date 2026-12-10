import { parseOracleType, type ColumnDataType } from '@/database/engine/catalog/DataType';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

export const VARIABLE_USAGE: readonly string[] = [
  'Usage: VAR[IABLE] [ <variable> [ NUMBER | CHAR | CHAR (n [CHAR|BYTE]) |',
  '\t\t    VARCHAR2 (n [CHAR|BYTE]) | NCHAR | NCHAR (n) |',
  '\t\t    NVARCHAR2 (n) | CLOB | NCLOB | BLOB | BFILE',
  '\t\t    REFCURSOR | BINARY_FLOAT | BINARY_DOUBLE ] ]',
];

const LENGTHLESS_BIND_TYPES = new Set(['NUMBER', 'CLOB', 'NCLOB', 'BLOB', 'BFILE', 'REFCURSOR', 'BINARY_FLOAT', 'BINARY_DOUBLE']);
const MAXIMUM_BIND_LENGTH: Readonly<Record<string, number>> = { CHAR: 2000, NCHAR: 2000, VARCHAR2: 32767, NVARCHAR2: 32767 };
const NATIONAL_BIND_TYPES = new Set(['NCHAR', 'NVARCHAR2']);
const BIND_BUFFER_TIERS = [32, 128, 2000, 4000, 8192, 16386, 32767];
const DATABASE_BYTES_PER_CHARACTER = 3;
const NATIONAL_BYTES_PER_CHARACTER = 2;

export type BindTypeDeclaration = { readonly type: string } | { readonly refusal: readonly string[] };

export function declareBindType(text: string): BindTypeDeclaration {
  const usage = { refusal: VARIABLE_USAGE };
  const match = /^(\w+)\s*(?:\(\s*(\d+)\s*(CHAR|BYTE)?\s*\))?$/i.exec(text.trim());
  if (match === null) return usage;
  const name = match[1].toUpperCase();
  if (LENGTHLESS_BIND_TYPES.has(name)) return match[2] === undefined ? { type: name } : usage;
  const maximum = MAXIMUM_BIND_LENGTH[name];
  const national = NATIONAL_BIND_TYPES.has(name);
  const semantics = match[3]?.toUpperCase();
  if (maximum === undefined || (national && semantics !== undefined)) return usage;
  const length = match[2] === undefined ? 1 : Number(match[2]);
  if (length < 1) return usage;
  if (length > maximum) return { refusal: [oracleError(ORACLE_ERRORS.SP2_0676, national || semantics === 'CHAR' ? `${maximum} characters` : maximum)] };
  return { type: length === 1 ? name : `${name}(${length}${semantics === 'CHAR' ? ' CHAR' : ''})` };
}

export function bindDisplayType(type: string): ColumnDataType {
  const match = /^(N?(?:VAR)?CHAR2?)(?:\((\d+)(?: CHAR)?\))?$/.exec(type);
  if (match === null || MAXIMUM_BIND_LENGTH[match[1]] === undefined) return parseOracleType(type.replace(/\(.*$/, ''));
  const national = NATIONAL_BIND_TYPES.has(match[1]);
  const bytes = Number(match[2] ?? 1) * (national ? NATIONAL_BYTES_PER_CHARACTER : DATABASE_BYTES_PER_CHARACTER);
  const buffer = BIND_BUFFER_TIERS.find(tier => bytes <= tier) ?? BIND_BUFFER_TIERS[BIND_BUFFER_TIERS.length - 1];
  return parseOracleType('VARCHAR2', national ? Math.floor(buffer / NATIONAL_BYTES_PER_CHARACTER) : buffer);
}

export function bindDeclarationLines(name: string, type: string): string[] {
  return [`variable   ${name.toLowerCase()}`, `datatype   ${type}`];
}
