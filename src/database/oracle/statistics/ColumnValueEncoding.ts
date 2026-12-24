import type { CellValue } from '../../engine/storage/BaseStorage';
import { numberInternalHex } from '../functions/extendedFunctions';

const MAXIMUM_ENCODED_BYTES = 32;

const hexByte = (value: number): string => value.toString(16).toUpperCase().padStart(2, '0');

function dateInternalHex(value: Date, withFraction: boolean): string {
  const year = value.getUTCFullYear();
  const bytes = [Math.floor(year / 100) + 100, (year % 100) + 100, value.getUTCMonth() + 1, value.getUTCDate(), value.getUTCHours() + 1, value.getUTCMinutes() + 1, value.getUTCSeconds() + 1];
  const head = bytes.map(hexByte).join('');
  if (!withFraction) return head;
  const nanos = value.getUTCMilliseconds() * 1_000_000;
  return head + hexByte(Math.floor(nanos / 16_777_216) % 256) + hexByte(Math.floor(nanos / 65_536) % 256) + hexByte(Math.floor(nanos / 256) % 256) + hexByte(nanos % 256);
}

const DATE_TEXT = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?$/;

function dateOfStoredText(text: string): Date | null {
  const parts = DATE_TEXT.exec(text);
  if (parts === null) return null;
  const fraction = parts[7] === undefined ? 0 : Math.floor(Number(`0.${parts[7]}`) * 1000);
  return new Date(Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]), Number(parts[4]), Number(parts[5]), Number(parts[6]), fraction));
}

export function columnStatisticsInternalHex(value: CellValue, baseType: string): string {
  if (typeof value === 'string' && (baseType === 'DATE' || baseType === 'TIMESTAMP')) {
    const parsed = dateOfStoredText(value);
    if (parsed !== null) return dateInternalHex(parsed, baseType !== 'DATE');
  }
  if (value instanceof Date) return dateInternalHex(value, baseType !== 'DATE');
  if (typeof value === 'number') return numberInternalHex(value);
  return [...new TextEncoder().encode(String(value)).slice(0, MAXIMUM_ENCODED_BYTES)].map(hexByte).join('');
}

export function compareColumnValues(a: CellValue, b: CellValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  const x = String(a), y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
}
