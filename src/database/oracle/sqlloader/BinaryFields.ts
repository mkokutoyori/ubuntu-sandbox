import { KUP_ERRORS, ORACLE_ERRORS } from '../OracleConfig';

export type FixedDatatype = 'INTEGER' | 'UNSIGNED_INTEGER' | 'FLOAT' | 'BINARY_FLOAT' | 'DOUBLE' | 'BINARY_DOUBLE' | 'DECIMAL' | 'ZONED' | 'RAW' | 'ORACLE_NUMBER' | 'COUNTED_ORACLE_NUMBER' | 'ORACLE_DATE';
export type CountedDatatype = 'VARCHAR' | 'VARCHARC' | 'VARRAW' | 'VARRAWC';

export interface BinaryLayout {
  readonly bigEndian: boolean;
  readonly scale: number;
  readonly lengthOfLength: number;
}

export const PLATFORM_LAYOUT: BinaryLayout = { bigEndian: false, scale: 0, lengthOfLength: 0 };
export const COUNTED_DATATYPES: ReadonlySet<string> = new Set<CountedDatatype>(['VARCHAR', 'VARCHARC', 'VARRAW', 'VARRAWC']);
export const FIXED_DATATYPES: ReadonlySet<string> = new Set<FixedDatatype>([
  'INTEGER', 'UNSIGNED_INTEGER', 'FLOAT', 'BINARY_FLOAT', 'DOUBLE', 'BINARY_DOUBLE', 'DECIMAL', 'ZONED', 'RAW', 'ORACLE_NUMBER', 'COUNTED_ORACLE_NUMBER', 'ORACLE_DATE',
]);

const SIGNIFICANT_DIGITS = 15;
const NEGATIVE_SIGN_NIBBLES: ReadonlySet<number> = new Set([0xb, 0xd]);
const POSITIVE_ZONES = '{ABCDEFGHI';
const NEGATIVE_ZONES = '}JKLMNOPQR';
const NEGATIVE_ASCII_ZONES = 'pqrstuvwxy';
const NUMBER_TERMINATOR = 102;

export class UnreadableField extends Error {
  constructor(readonly template: string) { super(template); }
}

const byteAt = (bytes: string, index: number): number => bytes.charCodeAt(index) & 0xff;
const byteValues = (bytes: string): number[] => Array.from(bytes, (_character, index) => byteAt(bytes, index));

export function integerOf(bytes: string, bigEndian: boolean): bigint {
  const values = byteValues(bytes);
  return (bigEndian ? values : values.reverse()).reduce((total, value) => total * 256n + BigInt(value), 0n);
}

function realOf(bytes: string, bigEndian: boolean): string {
  const view = new DataView(new ArrayBuffer(bytes.length));
  byteValues(bytes).forEach((value, index) => view.setUint8(index, value));
  return String(Number((bytes.length === 4 ? view.getFloat32(0, !bigEndian) : view.getFloat64(0, !bigEndian)).toPrecision(SIGNIFICANT_DIGITS)));
}

function scaled(digits: string, negative: boolean, scale: number): string {
  const padded = digits.padStart(scale + 1, '0');
  const whole = padded.slice(0, padded.length - scale).replace(/^0+(?=\d)/, '');
  return `${negative ? '-' : ''}${whole}${scale === 0 ? '' : `.${padded.slice(padded.length - scale)}`}`;
}

function packedDecimalOf(bytes: string, scale: number): string {
  const nibbles = byteValues(bytes).flatMap(value => [value >> 4, value & 0xf]);
  const sign = nibbles[nibbles.length - 1];
  const digits = sign <= 9 ? nibbles : nibbles.slice(0, -1);
  if (digits.some(digit => digit > 9)) throw new UnreadableField(ORACLE_ERRORS.ORA_01460);
  return scaled(digits.join(''), NEGATIVE_SIGN_NIBBLES.has(sign), scale);
}

function zonedDecimalOf(bytes: string, scale: number): string {
  const last = bytes.charAt(bytes.length - 1);
  const zone = [POSITIVE_ZONES, NEGATIVE_ZONES, NEGATIVE_ASCII_ZONES].find(letters => letters.includes(last));
  const digits = bytes.slice(0, -1) + (zone === undefined ? last : String(zone.indexOf(last)));
  if (!/^\d+$/.test(digits)) throw new UnreadableField(KUP_ERRORS.ZONED_BAD_VALUES);
  return scaled(digits, zone !== undefined && zone !== POSITIVE_ZONES, scale);
}

function oracleNumberOf(bytes: string): string {
  const [exponent, ...mantissa] = byteValues(bytes);
  if (exponent === 0x80) return '0';
  const positive = exponent > 0x80;
  const end = mantissa.findIndex(value => value === 0 || (!positive && value === NUMBER_TERMINATOR));
  const pairs = (end < 0 ? mantissa : mantissa.slice(0, end)).map(value => String(positive ? value - 1 : 101 - value).padStart(2, '0'));
  const power = ((positive ? exponent : ~exponent) & 0x7f) - 65;
  return String(Number(`${positive ? '' : '-'}${pairs[0] ?? '0'}.${pairs.slice(1).join('')}0e${power * 2}`));
}

function oracleDateOf(bytes: string): string {
  const [century, year, month, day, hour, minute, second] = byteValues(bytes);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(century - 100)}${two(year - 100)}-${two(month)}-${two(day)} ${two(hour - 1)}:${two(minute - 1)}:${two(second - 1)}`;
}

export function fixedValueOf(datatype: FixedDatatype, bytes: string, layout: BinaryLayout): string {
  switch (datatype) {
    case 'INTEGER': return String(BigInt.asIntN(bytes.length * 8, integerOf(bytes, layout.bigEndian)));
    case 'UNSIGNED_INTEGER': return String(integerOf(bytes, layout.bigEndian));
    case 'FLOAT': case 'BINARY_FLOAT': case 'DOUBLE': case 'BINARY_DOUBLE': return realOf(bytes, layout.bigEndian);
    case 'DECIMAL': return bytes === '' ? '' : packedDecimalOf(bytes, layout.scale);
    case 'ZONED': return bytes === '' ? '' : zonedDecimalOf(bytes, layout.scale);
    case 'ORACLE_NUMBER': case 'COUNTED_ORACLE_NUMBER': return oracleNumberOf(bytes);
    case 'ORACLE_DATE': return oracleDateOf(bytes);
    case 'RAW': return bytes;
  }
}

export function countedLengthOf(datatype: CountedDatatype, prefix: string, bigEndian: boolean): number {
  if (datatype === 'VARCHAR' || datatype === 'VARRAW') return Number(integerOf(prefix, bigEndian));
  if (/^ *\d+ *$/.test(prefix)) return Number(prefix);
  throw new UnreadableField([KUP_ERRORS.LENGTH_CONVERSION, /^ *\d/.test(prefix) ? KUP_ERRORS.NUMERIC_OVERFLOW : KUP_ERRORS.INVALID_NUMERIC].join('\n'));
}

export const hexadecimalOf = (bytes: string): string => byteValues(bytes).map(value => value.toString(16).padStart(2, '0')).join('').toUpperCase();
