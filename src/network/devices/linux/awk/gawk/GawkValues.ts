import type { GawkArray } from './GawkArray';

export class UserInput {
  private numeric: number | null | undefined = undefined;

  constructor(readonly text: string, private readonly nonDecimal = false) {}

  get number(): number | null {
    if (this.numeric === undefined) this.numeric = numericInput(this.text, this.nonDecimal);
    return this.numeric;
  }
}

export class TypedRegex {
  constructor(readonly text: string) {}
}

export class Unassigned {
  constructor(readonly field = false) {}
}

export const UNASSIGNED = new Unassigned();
export const NULL_FIELD = new Unassigned(true);

export type Scalar = number | string | UserInput | TypedRegex | Unassigned;
export type Value = Scalar | GawkArray;

const DECIMAL = /^[+-]?(?:\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/;
const MAGIC = /^([+-])(inf|nan)$/i;

export function nonDecimalPrefix(text: string): { readonly value: number; readonly length: number } | null {
  const hexadecimal = /^0[xX]([0-9a-fA-F]+)/.exec(text);
  if (hexadecimal !== null) return { value: Number(`0x${hexadecimal[1]}`), length: hexadecimal[0].length };
  const digits = /^0(\d+)/.exec(text);
  if (digits === null || /[89]/.test(digits[1])) return null;
  return { value: Number(`0o${digits[1]}`), length: digits[0].length };
}

const magicValue = (text: string): number | null => {
  const found = MAGIC.exec(text);
  if (found === null) return null;
  const size = found[2].toLowerCase() === 'inf' ? Infinity : NaN;
  return found[1] === '-' ? -size : size;
};

export function numericInput(text: string, nonDecimal: boolean): number | null {
  const trimmed = text.replace(/^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g, '');
  if (trimmed === '') return null;
  const magic = magicValue(trimmed);
  if (magic !== null) return magic;
  if (nonDecimal) {
    const unsigned = trimmed.replace(/^[+-]/, '');
    const found = nonDecimalPrefix(unsigned);
    if (found !== null && found.length === unsigned.length) return trimmed.startsWith('-') ? -found.value : found.value;
  }
  const found = DECIMAL.exec(trimmed);
  return found !== null && found[0].length === trimmed.length ? Number(trimmed) : null;
}

export function leadingNumber(text: string, nonDecimal = false): number {
  const trimmed = text.replace(/^[ \t\n\v\f\r]+/, '');
  const magic = magicValue(trimmed.trimEnd());
  if (magic !== null) return magic;
  if (nonDecimal) {
    const unsigned = trimmed.replace(/^[+-]/, '');
    const found = nonDecimalPrefix(unsigned);
    if (found !== null) return trimmed.startsWith('-') ? -found.value : found.value;
  }
  const found = DECIMAL.exec(trimmed);
  return found === null ? 0 : Number(found[0]);
}

export function numberOf(value: Scalar, nonDecimal = false): number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return leadingNumber(value, nonDecimal);
  if (value instanceof UserInput) return value.number ?? leadingNumber(value.text, nonDecimal);
  if (value instanceof TypedRegex) return leadingNumber(value.text, nonDecimal);
  return 0;
}

export const isNumeric = (value: Scalar): boolean => typeof value === 'number' || (value instanceof Unassigned && !value.field) || (value instanceof UserInput && value.number !== null);

export function truthOf(value: Scalar): boolean {
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return value !== '';
  if (value instanceof UserInput) return value.number === null ? value.text !== '' : value.number !== 0;
  return value instanceof TypedRegex ? value.text !== '' : false;
}

export function integerText(value: number): string {
  return BigInt(value).toString();
}

export function magicText(value: number): string | null {
  if (Number.isNaN(value)) return '-nan';
  if (value === Infinity) return '+inf';
  return value === -Infinity ? '-inf' : null;
}
