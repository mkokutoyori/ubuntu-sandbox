const C_SPACE = /[ \t\n\v\f\r]/;
const U64_MAX = (1n << 64n) - 1n;
const I64_MAX = (1n << 63n) - 1n;
const I64_MIN = -(1n << 63n);

export interface ScannedInteger {
  readonly negative: boolean;
  readonly magnitude: bigint;
  readonly consumed: number;
  readonly digits: number;
}

export function scanInteger(text: string, baseIn: number): ScannedInteger {
  let i = 0;
  while (i < text.length && C_SPACE.test(text[i])) i++;
  let negative = false;
  if (text[i] === '+' || text[i] === '-') {
    negative = text[i] === '-';
    i++;
  }
  let base = baseIn;
  const isHex = (ch: string | undefined): boolean => ch !== undefined && /[0-9a-fA-F]/.test(ch);
  if ((base === 0 || base === 16) && text[i] === '0' && (text[i + 1] === 'x' || text[i + 1] === 'X') && isHex(text[i + 2])) {
    i += 2;
    base = 16;
  } else if (base === 0) base = text[i] === '0' ? 8 : 10;
  const start = i;
  let value = 0n;
  const radix = BigInt(base);
  for (; i < text.length; i++) {
    const digit = parseInt(text[i], 36);
    if (Number.isNaN(digit) || digit >= base) break;
    value = value * radix + BigInt(digit);
  }
  return { negative, magnitude: value, consumed: i, digits: i - start };
}

function clampSigned(scanned: ScannedInteger): bigint {
  if (scanned.digits === 0) return 0n;
  if (scanned.negative) {
    const value = -scanned.magnitude;
    return value < I64_MIN ? I64_MIN : value;
  }
  return scanned.magnitude > I64_MAX ? I64_MAX : scanned.magnitude;
}

function wrapUnsigned(scanned: ScannedInteger): bigint {
  if (scanned.digits === 0) return 0n;
  if (scanned.magnitude > U64_MAX) return U64_MAX;
  return scanned.negative ? (-scanned.magnitude) & U64_MAX : scanned.magnitude;
}

export function strtoulBig(text: string, base: number): bigint {
  return wrapUnsigned(scanInteger(text, base));
}

export function strtolBig(text: string, base: number): bigint {
  return clampSigned(scanInteger(text, base));
}

export const toU32 = (value: bigint): number => Number(BigInt.asUintN(32, value));
export const toI32 = (value: bigint): number => Number(BigInt.asIntN(32, value));

export interface Strtol {
  readonly value: number;
  readonly rest: string;
  readonly consumed: boolean;
}

export function strtol(text: string, base = 10): Strtol {
  const scanned = scanInteger(text, base);
  if (scanned.digits === 0) return { value: 0, rest: text, consumed: false };
  return { value: Number(clampSigned(scanned)), rest: text.slice(scanned.consumed), consumed: true };
}

export interface Strtod {
  readonly value: number;
  readonly consumed: number;
}

const HEX_FLOAT = /^([ \t\n\v\f\r]*)([+-]?)0[xX]([0-9a-fA-F]+\.?[0-9a-fA-F]*|\.[0-9a-fA-F]+)(?:[pP]([+-]?\d+))?/;
const DECIMAL_FLOAT = /^[ \t\n\v\f\r]*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const SPECIAL_FLOAT = /^[ \t\n\v\f\r]*([+-]?)(inf(?:inity)?|nan(?:\([0-9A-Za-z_]*\))?)/i;

function hexMantissa(digits: string): number {
  const [whole, fraction = ''] = digits.split('.');
  let value = whole === '' ? 0 : parseInt(whole, 16);
  for (let i = 0; i < fraction.length; i++) value += parseInt(fraction[i], 16) / 16 ** (i + 1);
  return value;
}

export function strtod(text: string): Strtod | null {
  const hex = HEX_FLOAT.exec(text);
  if (hex !== null) {
    const magnitude = hexMantissa(hex[3]) * 2 ** Number(hex[4] ?? '0');
    return { value: hex[2] === '-' ? -magnitude : magnitude, consumed: hex[0].length };
  }
  const decimal = DECIMAL_FLOAT.exec(text);
  if (decimal !== null) return { value: Number(decimal[0]), consumed: decimal[0].length };
  const special = SPECIAL_FLOAT.exec(text);
  if (special === null) return null;
  const magnitude = special[2].toLowerCase().startsWith('inf') ? Infinity : NaN;
  return { value: special[1] === '-' ? -magnitude : magnitude, consumed: special[0].length };
}

export function strtodWhole(text: string): number | null {
  const parsed = strtod(text);
  return parsed !== null && parsed.consumed === text.length ? parsed.value : null;
}

export interface Scanned {
  readonly value: number;
  readonly consumed: number;
}

function integerConversion(text: string, base: number, convert: (scanned: ScannedInteger) => number): Scanned | null {
  const scanned = scanInteger(text, base);
  return scanned.digits === 0 ? null : { value: convert(scanned), consumed: scanned.consumed };
}

export const scanfInt = (text: string): Scanned | null => integerConversion(text, 10, (s) => toI32(clampSigned(s)));
export const scanfUnsigned = (text: string): Scanned | null => integerConversion(text, 10, (s) => toU32(wrapUnsigned(s)));
export const scanfHex = (text: string): Scanned | null => integerConversion(text, 16, (s) => toU32(wrapUnsigned(s)));
export const scanfUnsignedLong = (text: string): Scanned | null => integerConversion(text, 10, (s) => Number(wrapUnsigned(s)));
export const scanfDouble = (text: string): Scanned | null => strtod(text);

export function strtolWhole(text: string, base = 10): number | null {
  const parsed = strtol(text, base);
  return parsed.consumed && parsed.rest === '' ? parsed.value : null;
}

export function atoux(text: string): number | null {
  if (text.startsWith('-')) return null;
  const whole = strtolWhole(text, 0);
  if (whole === null) return null;
  return whole > 0xffffffff ? null : whole;
}

export function sscanfInt(text: string, alternateBases: boolean): number | null {
  const parsed = strtol(text, alternateBases ? 0 : 10);
  return parsed.consumed ? parsed.value : null;
}

export function isDigit(character: string | undefined): boolean {
  return character !== undefined && character >= '0' && character <= '9';
}

export function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function fromUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function strcasecmp(left: string, right: string): number {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

export function startsWithIgnoreCase(text: string, prefix: string): boolean {
  return text.length >= prefix.length && text.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase();
}
