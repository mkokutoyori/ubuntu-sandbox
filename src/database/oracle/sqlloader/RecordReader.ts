import { KUP_ERRORS, SQLLDR_RECORD_ERRORS } from '../OracleConfig';
import { COUNTED_DATATYPES, FIXED_DATATYPES, PLATFORM_LAYOUT, UnreadableField, countedLengthOf, fixedValueOf, type CountedDatatype, type FixedDatatype } from './BinaryFields';
import { WHITESPACE, type Enclosure, type FieldCondition, type FieldSpec, type FieldTrim, type TableSpec } from './ControlFile';

export const DEFAULT_CHARACTER_LENGTH = 255;
const BINARY_INTEGER_LENGTH = 4;

export interface ReadFields {
  readonly values: ReadonlyMap<string, string | null>;
  readonly allNull: boolean;
  readonly cursor: number;
}

export class FieldRejection extends Error {
  constructor(readonly column: string, readonly reason: string) { super(reason); }
}

export type EndOfRecord = 'EMPTY_LAST_FIELD' | 'MISSING_LAST_FIELD';

const LEADING_BLANKS = /^[ \t-\r]+/;
const TRAILING_BLANKS = /[ \t-\r]+$/;
const TRIMMED: Readonly<Record<FieldTrim, (text: string) => string>> = {
  LEFT: text => text.replace(LEADING_BLANKS, ''), RIGHT: text => text.replace(TRAILING_BLANKS, ''), BOTH: text => text.replace(LEADING_BLANKS, '').replace(TRAILING_BLANKS, ''), NONE: text => text,
};

interface Taken { readonly value: string | null; readonly next: number }

export function splitRecords(content: string): string[] {
  const records = content.split(/\r?\n/);
  if (records[records.length - 1] === '') records.pop();
  return records;
}

export function positionedLength(field: FieldSpec): number | null {
  if (field.position !== null && field.position.start !== '*' && field.position.end !== null) return field.position.end - field.position.start + 1;
  if (field.length !== null) return field.length;
  if (field.mask !== null && field.terminator === null && field.enclosure === null) return field.mask.length;
  if (field.datatype === 'INTEGER') return BINARY_INTEGER_LENGTH;
  return field.terminator === null && field.enclosure === null ? 1 : null;
}

function isDelimited(field: FieldSpec): boolean {
  return field.terminator !== null || field.enclosure !== null;
}

function conditionHolds(condition: FieldCondition, record: string, values: ReadonlyMap<string, string | null>): boolean {
  const found = condition.field === null ? record.slice(condition.start - 1, condition.end) : values.get(condition.field) ?? '';
  const equal = condition.blanks ? TRIMMED.BOTH(found) === '' : found === condition.value;
  return equal !== condition.negated;
}

function afterEnclosure(field: FieldSpec, record: string, from: number): number {
  if (field.terminator === null) return from;
  if (field.terminator === WHITESPACE) {
    if (from < record.length && !/[ \t-\r]/.test(record[from])) throw new FieldRejection(field.name, SQLLDR_RECORD_ERRORS.NO_TERMINATOR);
    return from + /^[ \t-\r]*/.exec(record.slice(from))![0].length;
  }
  const rest = record.slice(from);
  const blanks = /^[ \t-\r]*/.exec(rest)![0].length;
  if (rest.length === blanks) return record.length + 1;
  if (!rest.startsWith(field.terminator, blanks)) throw new FieldRejection(field.name, SQLLDR_RECORD_ERRORS.NO_TERMINATOR);
  return from + blanks + field.terminator.length;
}

function takeEnclosed(field: FieldSpec, enclosure: Enclosure, record: string, from: number): Taken {
  let at = from + enclosure.open.length;
  let value = '';
  while (at < record.length) {
    if (record.startsWith(enclosure.close + enclosure.close, at)) {
      value += enclosure.close;
      at += enclosure.close.length * 2;
    } else if (record.startsWith(enclosure.close, at)) {
      return { value, next: afterEnclosure(field, record, at + enclosure.close.length) };
    } else {
      value += record[at];
      at += 1;
    }
  }
  throw new FieldRejection(field.name, SQLLDR_RECORD_ERRORS.NO_SECOND_ENCLOSURE);
}

function takeDelimited(field: FieldSpec, record: string, from: number): Taken {
  const { terminator, enclosure } = field;
  const blanks = /^[ \t-\r]*/.exec(record.slice(from))![0].length;
  const start = terminator === WHITESPACE || enclosure !== null ? from + blanks : from;
  if (enclosure !== null && record.startsWith(enclosure.open, start)) return takeEnclosed(field, enclosure, record, start);
  if (enclosure !== null && !enclosure.optional) throw new FieldRejection(field.name, SQLLDR_RECORD_ERRORS.NO_FIRST_ENCLOSURE);
  const separator = terminator === WHITESPACE ? /[ \t-\r]+/.exec(record.slice(start)) : null;
  const found = terminator === WHITESPACE ? (separator === null ? -1 : start + separator.index) : terminator === null ? -1 : record.indexOf(terminator, start);
  const trimmed = TRIMMED[field.trim ?? 'NONE'];
  if (found === -1) return { value: trimmed(record.slice(start)), next: record.length + 1 };
  return { value: trimmed(record.slice(start, found)), next: found + (separator?.[0].length ?? terminator!.length) };
}

function takeBinary(field: FieldSpec, record: string, start: number, length: number, endOfRecord: EndOfRecord): Taken {
  const layout = field.layout ?? PLATFORM_LAYOUT;
  const slice = (from: number, size: number): string => {
    if (from + size <= record.length) return record.slice(from, from + size);
    throw new FieldRejection(field.name, endOfRecord === 'MISSING_LAST_FIELD' ? KUP_ERRORS.FIELD_PAST_END : SQLLDR_RECORD_ERRORS.COLUMN_NOT_FOUND);
  };
  try {
    if (field.datatype === 'COUNTED_ORACLE_NUMBER') {
      const size = 1 + slice(start, 1).charCodeAt(0);
      if (size > length) throw new FieldRejection(field.name, SQLLDR_RECORD_ERRORS.TOO_LONG);
      return { value: fixedValueOf('ORACLE_NUMBER', slice(start + 1, size - 1), layout), next: start + size };
    }
    if (FIXED_DATATYPES.has(field.datatype)) return { value: fixedValueOf(field.datatype as FixedDatatype, slice(start, length), layout), next: start + length };
    const counted = countedLengthOf(field.datatype as CountedDatatype, slice(start, layout.lengthOfLength), layout.bigEndian);
    if (counted > length) throw new FieldRejection(field.name, SQLLDR_RECORD_ERRORS.TOO_LONG);
    const from = start + layout.lengthOfLength;
    return { value: slice(from, counted), next: from + counted };
  } catch (error) {
    if (error instanceof UnreadableField) throw new FieldRejection(field.name, error.template);
    throw error;
  }
}

function takeField(field: FieldSpec, record: string, cursor: number, trailingNullCols: boolean, endOfRecord: EndOfRecord): Taken {
  const start = field.position === null || field.position.start === '*' ? cursor + (field.position?.skip ?? 0) : field.position.start - 1;
  const length = positionedLength(field);
  const exhausted = record === '' || start > record.length || (start === record.length && (endOfRecord === 'MISSING_LAST_FIELD' || !isDelimited(field) || field.terminator === WHITESPACE));
  if (exhausted) {
    if (trailingNullCols || field.position !== null) return { value: null, next: record.length + 1 };
    throw new FieldRejection(field.name, SQLLDR_RECORD_ERRORS.COLUMN_NOT_FOUND);
  }
  const fixedEnd = field.position?.end ?? null;
  if (isDelimited(field)) {
    const taken = takeDelimited(field, fixedEnd === null ? record : record.slice(0, fixedEnd), start);
    if (taken.value !== null && taken.value.length > (length ?? DEFAULT_CHARACTER_LENGTH)) throw new FieldRejection(field.name, SQLLDR_RECORD_ERRORS.TOO_LONG);
    return taken;
  }
  if (FIXED_DATATYPES.has(field.datatype) || COUNTED_DATATYPES.has(field.datatype)) return takeBinary(field, record, start, length!, endOfRecord);
  const text = record.slice(start, start + length!);
  return { value: TRIMMED[field.trim ?? 'RIGHT'](text), next: start + length! };
}

export function readFields(table: TableSpec, record: string, from = 0, endOfRecord: EndOfRecord = 'EMPTY_LAST_FIELD'): ReadFields {
  const values = new Map<string, string | null>();
  let cursor = from;
  for (const field of table.fields) {
    if (field.source !== 'DATA') continue;
    const taken = takeField(field, record, cursor, table.trailingNullCols, endOfRecord);
    cursor = taken.next;
    values.set(field.name, taken.value === '' ? null : taken.value);
  }
  for (const field of table.fields) {
    if (field.nullIf !== null && conditionHolds(field.nullIf, record, values)) values.set(field.name, null);
    if (field.defaultIf !== null && conditionHolds(field.defaultIf, record, values)) values.set(field.name, null);
  }
  const loaded = table.fields.filter(field => field.filler === null);
  return { values, cursor, allNull: loaded.every(field => field.source === 'DATA' && field.sqlString === null && values.get(field.name) === null) };
}

export function isSelected(table: TableSpec, record: string, from = 0): boolean {
  if (table.when.length === 0) return true;
  const values = new Map<string, string | null>();
  if (table.when.some(condition => condition.field !== null)) {
    try {
      for (const [name, value] of readFields({ ...table, trailingNullCols: true }, record, from).values) values.set(name, value);
    } catch (error) {
      if (!(error instanceof FieldRejection)) throw error;
    }
  }
  return table.when.every(condition => {
    const found = condition.field === null ? record.slice(condition.start - 1, condition.end) : values.get(condition.field) ?? '';
    return found !== '' && conditionHolds(condition, record, values);
  });
}
