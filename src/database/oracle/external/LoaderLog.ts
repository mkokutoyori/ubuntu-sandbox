import { KUP_ERRORS } from '../OracleConfig';
import { WHITESPACE } from '../sqlloader/ControlFile';
import type { Condition, LoaderField, LoaderParameters, RecordFormat, Transform, Trim } from './AccessParameters';

const NAME_WIDTH = 32;
const DATE_CACHE_SIZE = 1000;
const TRIM_LINES: Readonly<Record<Trim, string | null>> = {
  LDRTRIM: 'Trim whitespace same as SQL Loader', LTRIM: 'Trim whitespace from left', RTRIM: 'Trim whitespace from right', LRTRIM: 'Trim whitespace from left and right', NOTRIM: null,
};

function conditionText(condition: Condition): string {
  if (condition.kind !== 'compare') return `(${conditionText(condition.left)} ${condition.kind.toUpperCase()} ${conditionText(condition.right)})`;
  const subject = condition.field ?? `(${condition.start}:${condition.end})`;
  return `(${subject} ${condition.negated ? '!=' : '='} ${condition.value ?? 'BLANKS'})`;
}

function formatText(format: RecordFormat): string {
  if (format.kind === 'NEWLINE') return 'DELIMITED BY NEWLINE';
  if (format.kind === 'DELIMITED') return `DELIMITED, delimited by ${format.delimiter}`;
  return format.kind === 'FIXED' ? `FIXED, record length ${format.length}` : `VARIABLE, length of length ${format.lengthOfLength}`;
}

function typeText(field: LoaderField): string {
  if (field.datatype === 'RECNUM') return 'RECNUM';
  if (field.datatype === 'INTEGER') return `INTEGER (${field.length})`;
  return field.datatype === 'NUMERIC_EXTERNAL' ? `${field.externalType} external (${field.length})` : `CHAR (${field.length})`;
}

function positionText({ position, length }: LoaderField): string | null {
  if (position === null) return null;
  const start = position.start.from === '*' ? `*${position.start.offset < 0 ? position.start.offset : `+${position.start.offset}`}` : position.start.from;
  return `Record position (${start}, ${position.end ?? (typeof start === 'number' ? start + length! - 1 : '*')})`;
}

function fieldLines(field: LoaderField): string[] {
  const details = [
    positionText(field),
    field.date === null ? null : `Date datatype ${field.date.type}, date mask ${field.date.mask}`,
    field.terminator === null ? null : field.terminator === WHITESPACE ? 'Terminated by whitespace' : `Terminated by "${field.terminatorText}"`,
    field.enclosure === null ? null : `Enclosed by "${field.enclosure.open}" and "${field.enclosure.close}"`,
    TRIM_LINES[field.trim],
    field.nullIf === null ? null : `NULL if ${conditionText(field.nullIf)}`,
    field.defaultIf === null ? null : `DEFAULT if ${conditionText(field.defaultIf)}`,
  ];
  return [`    ${field.name.padEnd(NAME_WIDTH)}${typeText(field)}`, ...details.filter((line): line is string => line !== null).map(line => `      ${line}`)];
}

function partText(part: Transform): string {
  return part.kind === 'constant' ? `constant '${part.value}'` : part.kind === 'field' ? `field ${part.field}` : part.kind.toUpperCase();
}

function transformLines(column: string, transform: Transform): string[] {
  if (transform.kind === 'null') return [`      column ${column} is set to NULL`];
  if (transform.kind === 'concat') return [`      column ${column} is set to concatenation of`, ...transform.parts.map(part => `          ${partText(part)}`)];
  if (transform.kind !== 'lobfile') return [`      column ${column} is set to ${partText(transform)}`];
  return [
    `      column ${column} is set from a LOBFILE`,
    ...(transform.directory === null ? [] : [`          directory is from constant ${transform.directory}`, '              directory object list is ignored']),
    `          file is from ${transform.parts.map(partText).join(', ')}`, `          file contains ${transform.binary ? 'binary' : 'character'} data`,
    ...(transform.binary ? [] : ['              in character set AL32UTF8']),
  ];
}

export function sourceLines(fileNames: readonly string[], logName: string): string[] {
  return [`Total Number of Files=${fileNames.length}`, '', ...fileNames.map(name => `Data File: ${name}`), '', `Log File: ${logName}`, ''];
}

export function definitionLines(tableName: string, parameters: LoaderParameters, badName: string | null): string[] {
  const warnings = [
    ...(parameters.embeddedNewlines ? [KUP_ERRORS.EMBEDDED_CONCURRENCY] : []), ...(parameters.records.kind === 'VARIABLE' ? [KUP_ERRORS.VARIABLE_CONCURRENCY] : []),
    ...(parameters.preprocessor === null ? [] : [KUP_ERRORS.PREPROCESSOR_CONCURRENCY]),
    ...(parameters.fields.some(field => field.datatype === 'RECNUM') ? [KUP_ERRORS.RECNUM_CONCURRENCY] : []),
  ];
  return [
    ...warnings.flatMap(warning => [warning, '']), ...(badName === null ? [] : [`Bad File: ${badName}`, '']), `Field Definitions for table ${tableName}`,
    `  Record format ${formatText(parameters.records)}`, '  Data in file has same endianness as the platform',
    parameters.rejectAllNull ? '  Reject rows with all null fields' : '  Rows with all null fields are accepted',
    ...(parameters.loadWhen === null ? [] : [`  Load when ${conditionText(parameters.loadWhen)}`]), '', '  Fields in Data Source: ', '',
    ...parameters.fields.flatMap(fieldLines),
    ...(parameters.transforms.size === 0 ? [] : ['', '  Column Transformations', ...[...parameters.transforms].flatMap(([column, transform]) => transformLines(column, transform))]),
  ];
}

export function dateCacheLines(tableName: string, distinct: number, hits: number): string[] {
  const figure = (label: string, value: number): string => `  ${label.padEnd(8)}:${String(value).padStart(10)}`;
  return [
    '', `Date Cache Statistics for table ${tableName}`, `  Max Size:${String(DATE_CACHE_SIZE).padStart(10)}`, figure('Entries', distinct), figure('Hits', hits), figure('Misses', 0), '',
  ];
}
