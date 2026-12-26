import type { ColumnDataType } from '../../engine/catalog/DataType';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure } from '../OracleFailure';

export type BinaryFloatingType = 'BINARY_DOUBLE' | 'BINARY_FLOAT';

const SIGNIFICANT_DIGITS: Readonly<Record<BinaryFloatingType, number>> = { BINARY_DOUBLE: 17, BINARY_FLOAT: 9 };
const STORAGE_BYTES: Readonly<Record<BinaryFloatingType, number>> = { BINARY_DOUBLE: 8, BINARY_FLOAT: 4 };
const DUMP_TYPE_CODE: Readonly<Record<BinaryFloatingType, number>> = { BINARY_DOUBLE: 101, BINARY_FLOAT: 100 };
const LEADING_DIGIT_POINT_AND_EXPONENT = 7;
const EXPONENT_DIGITS = 3;
const INFINITY_TEXT = /^([+-]?)INF(?:INITY)?$/i;
const NAN_TEXT = /^NAN$/i;

export const BINARY_FLOATING_CONSTANTS: ReadonlyMap<string, { type: BinaryFloatingType; value: number }> = new Map([
  ['BINARY_DOUBLE_INFINITY', { type: 'BINARY_DOUBLE', value: Infinity }],
  ['BINARY_DOUBLE_NAN', { type: 'BINARY_DOUBLE', value: NaN }],
  ['BINARY_FLOAT_INFINITY', { type: 'BINARY_FLOAT', value: Infinity }],
  ['BINARY_FLOAT_NAN', { type: 'BINARY_FLOAT', value: NaN }],
]);

export function binaryFloatingTypeNamed(name: string | undefined): BinaryFloatingType | null {
  const upper = name?.toUpperCase();
  return upper === 'BINARY_DOUBLE' || upper === 'BINARY_FLOAT' ? upper : null;
}

export function binaryFloatingTypeOf(type: ColumnDataType | undefined): BinaryFloatingType | null {
  return binaryFloatingTypeNamed(type?.name);
}

export function strongerBinaryFloatingType(types: readonly (BinaryFloatingType | null)[]): BinaryFloatingType | null {
  if (types.includes('BINARY_DOUBLE')) return 'BINARY_DOUBLE';
  return types.includes('BINARY_FLOAT') ? 'BINARY_FLOAT' : null;
}

export function toBinaryFloating(value: number, type: BinaryFloatingType): number {
  const stored = type === 'BINARY_FLOAT' ? Math.fround(value) : value;
  return stored === 0 ? 0 : stored;
}

export function parseBinaryFloating(text: string, type: BinaryFloatingType): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const infinity = INFINITY_TEXT.exec(trimmed);
  if (infinity) return infinity[1] === '-' ? -Infinity : Infinity;
  if (NAN_TEXT.test(trimmed)) return NaN;
  const value = Number(trimmed);
  return Number.isNaN(value) ? undefined : toBinaryFloating(value, type);
}

export const NUMBER_UPPER_BOUND = 1e126;
export const NUMBER_LOWER_BOUND = 1e-130;

export function binaryFloatingAsNumber(value: number): number {
  if (Number.isNaN(value)) throw oracleFailure(ORACLE_ERRORS.ORA_03087);
  if (Math.abs(value) >= NUMBER_UPPER_BOUND) throw oracleFailure(ORACLE_ERRORS.ORA_01426);
  return Math.abs(value) < NUMBER_LOWER_BOUND ? 0 : value;
}

export function binaryFloatingLiteral(value: number, type: BinaryFloatingType): string {
  if (Number.isNaN(value)) return `${type}_NAN`;
  if (!Number.isFinite(value)) return `${value < 0 ? '-' : ''}${type}_INFINITY`;
  return `${String(toBinaryFloating(value, type))}${type === 'BINARY_FLOAT' ? 'f' : 'd'}`;
}

export function binaryFloatingText(value: number, type: BinaryFloatingType, decimals = SIGNIFICANT_DIGITS[type] - 1): string {
  if (Number.isNaN(value)) return 'Nan';
  if (!Number.isFinite(value)) return value < 0 ? '-Inf' : 'Inf';
  if (value === 0) return '0';
  const [mantissa, exponent] = value.toExponential(Math.min(decimals, SIGNIFICANT_DIGITS[type] - 1)).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const exponentSign = exponent.startsWith('-') ? '-' : '+';
  return `${whole}.${fraction.replace(/0+$/, '') || '0'}E${exponentSign}${exponent.replace(/^[+-]/, '').padStart(EXPONENT_DIGITS, '0')}`;
}

export function binaryFloatingDisplay(value: number, type: BinaryFloatingType, width: number): string {
  if (Number.isNaN(value) || !Number.isFinite(value) || value === 0) return binaryFloatingText(value, type);
  const decimals = width - LEADING_DIGIT_POINT_AND_EXPONENT - (value < 0 ? 1 : 0);
  return decimals < 1 ? '#'.repeat(width) : binaryFloatingText(value, type, decimals);
}

export function roundBinaryFloating(value: number, type: BinaryFloatingType): number {
  if (!Number.isFinite(value)) return value;
  const floor = Math.floor(value);
  const remainder = value - floor;
  return toBinaryFloating(remainder > 0.5 || (remainder === 0.5 && floor % 2 !== 0) ? floor + 1 : floor, type);
}

export function binaryFloatingDump(value: number, type: BinaryFloatingType): string {
  const stored = toBinaryFloating(value, type);
  const bytes = new Uint8Array(STORAGE_BYTES[type]);
  const view = new DataView(bytes.buffer);
  if (Number.isNaN(stored)) {
    if (type === 'BINARY_FLOAT') view.setUint32(0, 0x7fc00000);
    else view.setUint32(0, 0x7ff80000);
  } else if (type === 'BINARY_FLOAT') {
    view.setFloat32(0, stored);
  } else {
    view.setFloat64(0, stored);
  }
  const sortable = (bytes[0] & 0x80) !== 0 ? bytes.map(byte => ~byte & 0xff) : bytes.map((byte, at) => (at === 0 ? byte | 0x80 : byte));
  return `Typ=${DUMP_TYPE_CODE[type]} Len=${sortable.length}: ${[...sortable].join(',')}`;
}
