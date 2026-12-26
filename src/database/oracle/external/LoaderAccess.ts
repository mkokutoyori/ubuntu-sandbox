import { OracleError } from '../../engine/types/DatabaseError';
import type { CellValue, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { KUP_ERRORS, ORACLE_ERRORS, SQLLDR_RECORD_ERRORS, oracleError } from '../OracleConfig';
import type { FieldSpec, FieldTrim, TableSpec } from '../sqlloader/ControlFile';
import { FieldRejection, readFields, splitRecords } from '../sqlloader/RecordReader';
import { fileTextOfWireString, wireStringOfFileText } from '@/crypto/encoding';
import { strerror } from '@/network/core/Errno';
import { DEFAULT_NUMBER_LOCALE } from '../nls/NlsSettings';
import { numberText } from '../functions/numberFormatModel';
import { COUNTED_DATATYPES, FIXED_DATATYPES, hexadecimalOf } from '../sqlloader/BinaryFields';
import { parseLoaderParameters, requireConsistentPositions, type Condition, type LoaderField, type LoaderParameters, type Transform, type Trim } from './AccessParameters';
import { calloutFailure, cartridgeFailure, InterruptedFetch } from './CartridgeFailure';
import type { ExternalDefinition } from './ExternalDefinition';
import { openDataFiles, openingLines, outputFile, pathIn, type DataFile, type ServerFile } from './ExternalFiles';
import { decoderOf, type FileDecoder } from './FileCharacterSet';
import { Preprocessor } from './Preprocessor';
import type { ExternalTableHost } from './ExternalTableHost';
import { dateCacheLines, definitionLines, sourceLines } from './LoaderLog';

type FieldValues = ReadonlyMap<string, string | null>;

interface FormattedRecord {
  readonly number: number;
  readonly text: string;
  readonly values: FieldValues;
}

const FORMAT_CAUSES: Readonly<Record<string, string>> = {
  [SQLLDR_RECORD_ERRORS.COLUMN_NOT_FOUND]: KUP_ERRORS.FIELD_AFTER_END, [SQLLDR_RECORD_ERRORS.TOO_LONG]: KUP_ERRORS.FIELD_TOO_LONG,
  [SQLLDR_RECORD_ERRORS.NO_FIRST_ENCLOSURE]: KUP_ERRORS.NO_FIRST_ENCLOSURE, [SQLLDR_RECORD_ERRORS.NO_SECOND_ENCLOSURE]: KUP_ERRORS.NO_SECOND_ENCLOSURE,
  [SQLLDR_RECORD_ERRORS.NO_TERMINATOR]: KUP_ERRORS.NO_TERMINATOR,
};
const FIELD_TRIMS: Readonly<Record<Trim, FieldTrim | undefined>> = { LDRTRIM: undefined, LTRIM: 'LEFT', RTRIM: 'RIGHT', LRTRIM: 'BOTH', NOTRIM: 'NONE' };
const RAW_DATATYPES: ReadonlySet<string> = new Set(['RAW', 'VARRAW', 'VARRAWC']);
const REAL_DATATYPES: ReadonlySet<string> = new Set(['FLOAT', 'BINARY_FLOAT', 'DOUBLE', 'BINARY_DOUBLE']);
const COUNTED_IN_BINARY: ReadonlySet<string> = new Set(['VARCHAR', 'VARRAW']);
const BINARY_LENGTHS: ReadonlySet<number> = new Set([1, 2, 4, 8]);
const PARTIAL_CHARACTER = /(?:[\xc2-\xdf]|[\xe0-\xef][\x80-\xbf]?|[\xf0-\xf4][\x80-\xbf]{0,2})$/;
const CARTRIDGE_CODE = 'ORA-29913';
const DATE_COLUMN = /^(?:DATE|TIMESTAMP)/;

const wireText = (text: string | null): string | null => (text === null ? null : wireStringOfFileText(text));
const wireEnclosure = ({ enclosure }: LoaderField): LoaderField['enclosure'] =>
  (enclosure === null ? null : { ...enclosure, open: wireStringOfFileText(enclosure.open), close: wireStringOfFileText(enclosure.close) });

function fieldSpec(field: LoaderField, bigEndian: boolean): FieldSpec {
  const { position, datatype } = field;
  const binary = FIXED_DATATYPES.has(datatype) || COUNTED_DATATYPES.has(datatype);
  const start = position?.start.from ?? '*';
  const measured = !binary && field.sized && position?.end !== undefined && position.end !== null;
  const end = binary || measured || position === null || position.end === null ? null : position.endIsRelative && start !== '*' ? start + position.end : position.end;
  return {
    name: field.name, source: datatype === 'RECNUM' ? 'RECNUM' : 'DATA', filler: null, position: position === null ? null : { start, end, skip: position.start.offset },
    datatype: binary ? datatype as FieldSpec['datatype'] : 'CHARACTER', length: field.length, mask: null, terminator: binary || measured ? null : wireText(field.terminator),
    enclosure: binary || measured ? null : wireEnclosure(field), layout: { bigEndian, scale: field.scale, lengthOfLength: field.lengthOfLength },
    nullIf: null, defaultIf: null, constant: '', sequence: null, sqlString: null, trim: FIELD_TRIMS[field.trim],
  };
}

function holds(condition: Condition, record: string, values: FieldValues): boolean {
  if (condition.kind !== 'compare') {
    const left = holds(condition.left, record, values);
    return condition.kind === 'and' ? left && holds(condition.right, record, values) : left || holds(condition.right, record, values);
  }
  const found = condition.field === null ? record.slice(condition.start - 1, condition.end) : values.get(condition.field) ?? '';
  return (condition.value === null ? found.trim() === '' : found === wireStringOfFileText(condition.value)) !== condition.negated;
}

const readsFields = (condition: Condition): boolean => (condition.kind === 'compare' ? condition.field !== null : readsFields(condition.left) || readsFields(condition.right));

class LobFileFailure extends Error {}

export class LoaderAccess {
  private readonly parameters: LoaderParameters;
  private readonly spec: TableSpec;
  private readonly fields: ReadonlyMap<string, LoaderField>;
  private readonly decoded: FileDecoder;
  private log: ServerFile | null = null;
  private readonly logged: string[] = [];
  private readonly bad: string[] = [];
  private readonly discarded: string[] = [];
  private readonly dates = new Set<string>();
  private dateHits = 0;
  private rejections = 0;

  constructor(private readonly host: ExternalTableHost, private readonly table: TableMeta, private readonly definition: ExternalDefinition) {
    this.parameters = parseLoaderParameters(definition.accessParameters ?? '', table.columns.map(column => column.name));
    this.fields = new Map(this.parameters.fields.map(field => [field.name, field]));
    this.spec = {
      schema: null, name: table.name, label: table.name, method: 'APPEND', when: [], terminator: null, enclosure: null, trailingNullCols: this.parameters.missingAreNull,
      fields: this.parameters.fields.map(field => fieldSpec(field, this.parameters.endian === 'big')),
    };
    this.decoded = decoderOf(this.parameters.characterSet);
  }

  rows(): StorageRow[] {
    const { host, definition, table, parameters } = this;
    if (definition.defaultDirectory === null) outputFile(host, null, parameters.logFile, table.name, 'log');
    const files = openDataFiles(host, definition);
    const program = parameters.preprocessor === null ? null : Preprocessor.opened(host, parameters.preprocessor, table, definition.defaultDirectory);
    this.log = outputFile(host, definition.defaultDirectory, parameters.logFile, table.name, 'log');
    const badFile = outputFile(host, definition.defaultDirectory, parameters.badFile, table.name, 'bad');
    const discardFile = parameters.loadWhen === null ? null : outputFile(host, definition.defaultDirectory, parameters.discardFile, table.name, 'dsc');
    if (this.log !== null) this.logged.push(...openingLines(host), ...sourceLines(files.map(file => file.name), this.log.name));
    try {
      requireConsistentPositions(parameters.fields);
      if (this.log !== null) this.logged.push(...openingLines(host), ...definitionLines(table.name, parameters, badFile?.name ?? null));
      const rows = files.flatMap(opened => {
        const file = { ...opened, content: wireStringOfFileText(program?.outputFor(opened.path, remark => this.logged.push(remark)) ?? opened.content) };
        return this.converted(file, this.formatted(file));
      });
      if (parameters.fields.some(field => field.date !== null)) this.logged.push(...dateCacheLines(table.name, this.dates.size, this.dateHits));
      return rows;
    } finally {
      this.log?.append(this.logged.map(line => `${line}\n`).join(''));
      if (this.bad.length > 0) badFile?.replace(this.bad.map(record => `${fileTextOfWireString(record)}\n`).join(''));
      if (this.discarded.length > 0) discardFile?.replace(this.discarded.map(record => `${fileTextOfWireString(record)}\n`).join(''));
    }
  }

  private records(file: DataFile): string[] {
    const { records, skip, embeddedNewlines } = this.parameters;
    if (records.kind === 'FIXED') return this.fixedRecords(file, records.length).slice(skip);
    if (records.kind === 'VARIABLE') return this.variableRecords(file, records.lengthOfLength).slice(skip);
    if (records.kind === 'DELIMITED') {
      const parts = file.content.split(wireStringOfFileText(records.delimiter));
      if (parts[parts.length - 1] === '') parts.pop();
      return parts.slice(skip);
    }
    const lines = splitRecords(file.content);
    return (embeddedNewlines ? joinedQuotes(lines) : lines).slice(skip);
  }

  private fixedRecords(file: DataFile, length: number): string[] {
    const records: string[] = [];
    for (let at = 0; at < file.content.length; at += length) {
      if (at + length > file.content.length) throw this.partialRecord(file, records.length + 1);
      records.push(file.content.slice(at, at + length));
    }
    return records;
  }

  private variableRecords(file: DataFile, lengthOfLength: number): string[] {
    const records: string[] = [];
    let at = 0;
    while (at < file.content.length) {
      const length = Number(file.content.slice(at, at + lengthOfLength));
      const start = at + lengthOfLength;
      if (Number.isNaN(length) || start + length > file.content.length) throw this.partialRecord(file, records.length + 1);
      records.push(file.content.slice(start, start + length));
      at = start + length;
    }
    return records;
  }

  private partialRecord(file: DataFile, number: number): OracleError {
    const partial = oracleError(KUP_ERRORS.PARTIAL_RECORD, file.path);
    this.logged.push(partial, oracleError(KUP_ERRORS.RECORD_NUMBER, String(number)));
    return cartridgeFailure('ODCIEXTTABLEFETCH', partial);
  }

  private requireLengthsOfLength(): void {
    const unreadable = this.parameters.fields.find(field => COUNTED_IN_BINARY.has(field.datatype) && !BINARY_LENGTHS.has(field.lengthOfLength));
    if (unreadable !== undefined) throw calloutFailure('ODCIEXTTABLEFETCH', oracleError(ORACLE_ERRORS.ORA_29401, oracleError(KUP_ERRORS.INTERNAL_FIELD_ERROR, 'invalid length of length', unreadable.name)));
  }

  private formatted(file: DataFile): FormattedRecord[] {
    this.requireLengthsOfLength();
    const { loadWhen, rejectAllNull, ignoreBlankLines, skip } = this.parameters;
    const formatted: FormattedRecord[] = [];
    this.records(file).forEach((text, index) => {
      const number = index + 1 + skip;
      if (ignoreBlankLines && text.trim() === '') return;
      if (loadWhen !== null && !readsFields(loadWhen) && !holds(loadWhen, text, new Map())) { this.discard(file, number, text); return; }
      let values: Map<string, string | null>;
      try {
        values = this.fieldValues(text, number);
      } catch (error) {
        if (!(error instanceof FieldRejection)) throw error;
        if (error.reason === ORACLE_ERRORS.ORA_01460) {
          this.logged.push(`error processing column ${error.column} in row ${number} for datafile ${file.path}`, error.reason);
          this.countRejection(text);
          return;
        }
        if (error.reason === KUP_ERRORS.ZONED_BAD_VALUES) this.logged.push(oracleError(KUP_ERRORS.ZONED_BAD_VALUES, error.column));
        else this.logged.push(oracleError(KUP_ERRORS.FIELD_FORMAT, error.column), FORMAT_CAUSES[error.reason] ?? error.reason);
        this.rejectRecord(file, number, text);
        return;
      }
      if (loadWhen !== null && readsFields(loadWhen) && !holds(loadWhen, text, values)) { this.discard(file, number, text); return; }
      if (rejectAllNull && [...values.values()].every(value => value === null)) return;
      formatted.push({ number, text, values });
    });
    return formatted;
  }

  private fieldValues(text: string, number: number): Map<string, string | null> {
    const values = new Map(readFields(this.spec, text, 0, 'MISSING_LAST_FIELD').values);
    for (const field of this.parameters.fields) {
      if (field.datatype === 'RECNUM') values.set(field.name, String(number));
      const cleared = [field.nullIf, field.defaultIf].some(condition => condition !== null && holds(condition, text, values));
      if (cleared) values.set(field.name, null);
    }
    return values;
  }

  private discard(file: DataFile, number: number, text: string): void {
    this.logged.push(oracleError(KUP_ERRORS.RECORD_DISCARDED, String(number), file.path));
    this.discarded.push(text);
  }

  private rejectRecord(file: DataFile, number: number, text: string): void {
    this.logged.push(oracleError(KUP_ERRORS.RECORD_REJECTED, String(number), file.path));
    this.countRejection(text);
  }

  private countRejection(text: string): void {
    this.bad.push(text);
    this.rejections += 1;
    if (this.definition.rejectLimit !== 'UNLIMITED' && this.rejections > this.definition.rejectLimit) throw calloutFailure('ODCIEXTTABLEFETCH', ORACLE_ERRORS.ORA_30653);
  }

  private converted(file: DataFile, records: readonly FormattedRecord[]): StorageRow[] {
    const { columns } = this.table;
    const rows: StorageRow[] = [];
    for (const { number, text, values } of records) {
      const row: StorageRow = new Array(columns.length).fill(null);
      let converting = 0;
      try {
        columns.forEach((column, index) => {
          converting = index;
          const cell: StorageRow = new Array(columns.length).fill(null);
          cell[index] = this.cellOf(column, values);
          this.host.convert(this.table, cell);
          row[index] = cell[index];
        });
        rows.push(row);
      } catch (error) {
        if (error instanceof LobFileFailure) {
          this.logged.push(oracleError(KUP_ERRORS.LOBFILE, columns[converting].name), oracleError(KUP_ERRORS.RECORD_REJECTED, String(number), file.path));
          throw new InterruptedFetch(rows, cartridgeFailure('ODCIEXTTABLEFETCH', error.message));
        }
        if (!(error instanceof OracleError) || error.code === CARTRIDGE_CODE) throw error;
        const cause = error.message.split('\n')[0].replace(/column (?:"[^"]*"\.)*"([^"]*)"/, 'column $1');
        this.logged.push(`error processing column ${columns[converting].name} in row ${number} for datafile ${file.path}`, cause);
        this.countRejection(text);
      }
    }
    return rows;
  }

  private cellOf(column: TableMeta['columns'][number], values: FieldValues): CellValue {
    const transform = this.parameters.transforms.get(column.name);
    const text = transform === undefined ? this.fieldText(column.name, values) : this.transformed(transform, values);
    if (text === null) return null;
    const datatype = this.fields.get(column.name)?.datatype ?? 'CHAR';
    const format = this.fields.get(column.name)?.date ?? null;
    const isDate = DATE_COLUMN.test(column.dataType.name.toUpperCase());
    if (datatype === 'ORACLE_DATE') return isDate ? text : this.host.shownDate(text);
    if (format === null && !isDate) return this.shortened(column, REAL_DATATYPES.has(datatype) && /CHAR/.test(column.dataType.name.toUpperCase()) ? numberText(Number(text), DEFAULT_NUMBER_LOCALE) : text);
    const value = this.host.dateOf(text, format, column);
    if (format !== null) {
      if (this.dates.has(text)) this.dateHits += 1;
      this.dates.add(text);
    }
    return isDate || format === null ? value : this.host.dateText(text, format);
  }

  private shortened(column: TableMeta['columns'][number], text: string): string {
    const { precision } = column.dataType;
    return this.parameters.truncateColumns && /CHAR/.test(column.dataType.name.toUpperCase()) && precision !== undefined ? text.slice(0, precision) : text;
  }

  private fieldText(name: string, values: FieldValues): string | null {
    const bytes = values.get(name) ?? null;
    if (bytes === null) return null;
    return RAW_DATATYPES.has(this.fields.get(name)?.datatype ?? '') ? hexadecimalOf(bytes) : this.decoded(bytes);
  }

  private transformed(transform: Transform, values: FieldValues): string | null {
    if (transform.kind === 'null') return null;
    if (transform.kind === 'constant') return transform.value;
    if (transform.kind === 'field') return this.fieldText(transform.field, values);
    if (transform.kind === 'startof') {
      const start = (values.get(transform.field) ?? '').slice(0, transform.length);
      return this.decoded(this.parameters.characterSet === null ? start.replace(PARTIAL_CHARACTER, '') : start) || null;
    }
    const joined = transform.parts.map(part => this.transformed(part, values) ?? '').join('');
    if (transform.kind === 'concat') return joined === '' ? null : joined;
    if (joined === '') return null;
    const path = pathIn(this.host, transform.directory ?? this.definition.defaultDirectory ?? '', joined);
    const content = this.host.readFile(path);
    if (content !== null) return content;
    const cause = oracleError(KUP_ERRORS.CANNOT_OPEN, path);
    this.logged.push(cause, oracleError(KUP_ERRORS.OS_MESSAGE, strerror('ENOENT')), oracleError(KUP_ERRORS.OPERATION, 'open failed', 'SlfOpen1'));
    throw new LobFileFailure(cause);
  }
}

function joinedQuotes(lines: readonly string[]): string[] {
  const records: string[] = [];
  let open: string | null = null;
  for (const line of lines) {
    const record: string = open === null ? line : `${open}\n${line}`;
    if ((record.split('"').length - 1) % 2 === 1) open = record;
    else {
      records.push(record);
      open = null;
    }
  }
  return open === null ? records : [...records, open];
}
