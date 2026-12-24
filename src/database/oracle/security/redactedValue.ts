import { isCharacterType, type ColumnDataType } from '../../engine/catalog/DataType';
import { WallDate } from '../functions/dateSupport';
import type { RedactionColumn } from './DataRedactionManager';

const FULL_DATE = Date.UTC(2001, 0, 1);
const FULL_TIMESTAMP = Date.UTC(2001, 0, 1, 1);
const FULL_BLOB = '5B72656461637465645D';
const FULL_CLOB = '[redacted]';
const PRINTABLE_FROM = 32;
const PRINTABLE_COUNT = 95;

const isTimestamp = (type: ColumnDataType): boolean => /^TIMESTAMP/i.test(type.name);
const asWallDate = (value: unknown): Date => (value instanceof Date ? value : new Date(String(value)));
const isDateColumn = (type: ColumnDataType): boolean => type.baseType === 'DATE' || isTimestamp(type) || /^DATE$/i.test(type.name);

function fullValue(value: unknown, type: ColumnDataType): unknown {
  if (isTimestamp(type)) return new WallDate(FULL_TIMESTAMP);
  if (isDateColumn(type)) return new WallDate(FULL_DATE);
  if (typeof value === 'number') return 0;
  if (/CLOB$/i.test(type.name)) return FULL_CLOB;
  if (/^BLOB$/i.test(type.name)) return FULL_BLOB;
  return /^N?CHAR$/i.test(type.name) ? ' '.repeat(type.precision ?? 1) : ' ';
}

function randomValue(value: unknown, type: ColumnDataType): unknown {
  if (isDateColumn(type)) return new WallDate(Math.floor(Math.random() * asWallDate(value).getTime()));
  if (typeof value === 'number') return Number((Math.random() * value).toFixed(type.scale ?? 0));
  return Array.from(String(value), () => String.fromCharCode(PRINTABLE_FROM + Math.floor(Math.random() * PRINTABLE_COUNT))).join('');
}

function maskedCharacters(text: string, parameters: string): string {
  const [input, output, mask, from, to] = parameters.split(',');
  const kept = [...text].filter((_, index) => index < input.length && input[index].toUpperCase() === 'V');
  const shown = kept.map((character, index) => (index + 1 >= Number(from) && index + 1 <= Number(to) ? mask : character));
  let written = '';
  let next = 0;
  for (const symbol of output) {
    if (next >= shown.length) break;
    written += symbol.toUpperCase() === 'V' ? shown[next++] : symbol;
  }
  return written;
}

function maskedDigits(value: number, parameters: string): number {
  const [mask, from, to] = parameters.split(',');
  let position = 0;
  return Number(String(value).replace(/\d/g, digit => {
    position += 1;
    return position >= Number(from) && position <= Number(to) ? mask : digit;
  }));
}

const DATE_FIELDS = /^(M|m\d{1,2})(D|d\d{1,2})(Y|y\d{1,4})(?:(H|h\d{1,2})(M|m\d{1,2})(S|s\d{1,2}))?$/;

function maskedDate(value: Date, parameters: string): Date {
  const fields = DATE_FIELDS.exec(parameters)!;
  const field = (index: number, actual: number): number => (fields[index] === undefined || fields[index].length === 1 ? actual : Number(fields[index].slice(1)));
  return new WallDate(Date.UTC(
    field(3, value.getUTCFullYear()), field(1, value.getUTCMonth() + 1) - 1, field(2, value.getUTCDate()),
    field(4, value.getUTCHours()), field(5, value.getUTCMinutes()), field(6, value.getUTCSeconds()),
  ));
}

export type PartialParametersFault = 'MASKCHAR' | 'MASKFROM' | 'MASKTO' | 'INPUT_FORMAT' | 'OUTPUT_FORMAT' | 'DATE_MONTH' | 'LENGTHS';

const isPosition = (text: string | undefined): boolean => text !== undefined && /^\d+$/.test(text) && Number(text) >= 1;

function rangeFault(from: string | undefined, to: string | undefined): PartialParametersFault | null {
  if (!isPosition(from)) return 'MASKFROM';
  return isPosition(to) && Number(to) >= Number(from) ? null : 'MASKTO';
}

const maskedPositions = (format: string): number => [...format].filter(symbol => symbol.toUpperCase() === 'V').length;

export function partialParametersFault(type: ColumnDataType, parameters: string): PartialParametersFault | null {
  if (isDateColumn(type)) {
    const fields = DATE_FIELDS.exec(parameters);
    if (fields === null) return 'OUTPUT_FORMAT';
    return fields[1].length > 1 && (Number(fields[1].slice(1)) < 1 || Number(fields[1].slice(1)) > 12) ? 'DATE_MONTH' : null;
  }
  const parts = parameters.split(',');
  if (!isCharacterType(type)) return /^\d$/.test(parts[0]) ? rangeFault(parts[1], parts[2]) : 'MASKCHAR';
  const [input, output, mask, from, to] = parts;
  if (!/^[VF]+$/i.test(input)) return 'INPUT_FORMAT';
  if (output === undefined) return 'OUTPUT_FORMAT';
  if (mask?.length !== 1) return 'MASKCHAR';
  return rangeFault(from, to) ?? (maskedPositions(input) === maskedPositions(output) ? null : 'LENGTHS');
}

function substituted(text: string, column: RedactionColumn): string | null {
  const matching = column.regexpMatchParameter ?? '';
  const pattern = new RegExp(column.regexpPattern ?? '', `g${/i/.test(matching) ? 'i' : ''}${/m/.test(matching) ? 'm' : ''}${/n/.test(matching) ? 's' : ''}`);
  const start = Math.max(1, column.regexpPosition ?? 1) - 1;
  const wanted = column.regexpOccurrence ?? 0;
  let seen = 0;
  const written = text.slice(start).replace(pattern, (match, ...groups) => {
    seen += 1;
    if (wanted !== 0 && seen !== wanted) return match;
    return (column.regexpReplaceString ?? '').replace(/\\(\d)/g, (_, index) => String(groups[Number(index) - 1] ?? ''));
  });
  return seen === 0 ? null : text.slice(0, start) + written;
}

export function redactedValue(value: unknown, column: RedactionColumn, type: ColumnDataType): unknown {
  if (value === null || value === undefined) return value;
  switch (column.functionType) {
    case 'FULL': return fullValue(value, type);
    case 'NULLIFY': return null;
    case 'RANDOM': return randomValue(value, type);
    case 'REGEXP': return substituted(String(value), column) ?? fullValue(value, type);
    case 'PARTIAL': {
      const parameters = column.functionParameters ?? '';
      if (isDateColumn(type)) return maskedDate(asWallDate(value), parameters);
      return typeof value === 'number' ? maskedDigits(value, parameters) : maskedCharacters(String(value), parameters);
    }
    default: return value;
  }
}
