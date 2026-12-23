import type { DirectPathClosing, DirectPathOpening } from './DirectPathLoad';
import type { ControlFile, FieldCondition, FieldSpec, TableSpec } from './ControlFile';
import { WHITESPACE } from './ControlFile';
import { positionedLength } from './RecordReader';
import { DEFAULT_DATE_MASK } from './InsertStatement';
import type { LoaderParameters } from './LoaderParameters';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

export interface DataFile {
  readonly name: string;
  readonly bad: string;
  readonly discard: string | null;
  readonly discardMax: number | null;
}

export interface TableCounts {
  loaded: number;
  rejected: number;
  unselected: number;
  allNull: number;
}

export const rowsLoaded = (count: number): string => `  ${count} Row${count === 1 ? '' : 's'} successfully loaded.`;
const rows = (count: number): string => `  ${count} Row${count === 1 ? '' : 's'}`;

function hexadecimal(text: string): string {
  return [...new TextEncoder().encode(text)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function condition(when: FieldCondition): string {
  const value = when.blanks ? 'BLANKS' : `0X${hexadecimal(when.value)}(character '${when.value}')`;
  return `${when.field ?? `${when.start}:${when.end}`} ${when.negated ? '!=' : '='} ${value}`;
}

export function dataFileLines(files: readonly DataFile[]): string[] {
  const described = files.flatMap(file => [
    `Data File:      ${file.name}`, `  Bad File:     ${file.bad}`,
    ...(file.discard === null ? ['  Discard File:  none specified', ' '] : [`  Discard File: ${file.discard} `]),
    ` (Allow ${file.discardMax ?? 'all'} discards)`,
  ]);
  return files.length > 1 ? ['', `There are ${files.length} data files:`, ...described] : described;
}

export function parameterLines(parameters: LoaderParameters, direct: boolean): string[] {
  const silenced = (['FEEDBACK', 'ERRORS', 'DISCARDS'] as const).filter(topic => parameters.silences(topic));
  const silent = silenced.length > 1 ? `${silenced.slice(0, -1).join(', ')} and ${silenced[silenced.length - 1]}` : silenced[0];
  return [
    `Number to load: ${parameters.number('LOAD') ?? 'ALL'}`, `Number to skip: ${parameters.number('SKIP')}`, `Errors allowed: ${parameters.number('ERRORS')}`,
    ...(direct ? [] : [`Bind array:     ${parameters.number('ROWS') ?? 250} rows, maximum of ${parameters.number('BINDSIZE')} bytes`]),
    'Continuation:    none specified', `Path used:      ${direct ? 'Direct' : 'Conventional'}`,
    ...(silent === undefined ? [''] : [`Silent options: ${silent}`, ...(silent === 'FEEDBACK' ? [] : [''])]),
  ];
}

function positionOf(field: FieldSpec, first: boolean): string {
  if (field.position === null || field.position.start === '*') return first ? 'FIRST' : 'NEXT';
  return field.position.end === null ? String(field.position.start) : `${field.position.start}:${field.position.end}`;
}

function terminatorOf(field: FieldSpec): string {
  if (field.terminator === null) return '    ';
  if (field.terminator === WHITESPACE || field.terminator === '\t') return ' WHT';
  return field.terminator.length === 1 ? `  ${field.terminator} ` : field.terminator.padStart(4);
}

function datatypeOf(field: FieldSpec): string {
  if (field.datatype === 'DATE') return `DATE ${field.mask ?? DEFAULT_DATE_MASK}`;
  return field.datatype === 'DATETIME' ? `DATETIME ${field.mask ?? ''}` : field.datatype;
}

function generatedField(field: FieldSpec): string {
  const kind = field.sequence === null ? field.source : `SEQUENCE (${field.sequence.start}, ${field.sequence.increment})`;
  return `${field.name.padEnd(30)}${' '.repeat(28)}${kind}`;
}

function fieldLines(field: FieldSpec, first: boolean): string[] {
  const enclosure = field.enclosure === null ? '    ' : field.enclosure.optional ? `O(${field.enclosure.open})` : `  ${field.enclosure.open} `;
  const row = field.source !== 'DATA' ? generatedField(field) : [
    field.name.padEnd(30), positionOf(field, first).padStart(10), String(positionedLength(field) ?? '*').padStart(5),
    terminatorOf(field), enclosure, datatypeOf(field).padEnd(21),
  ].join(' ');
  return [
    row,
    ...(field.source === 'CONSTANT' ? [`    Value is '${field.constant}'`] : []),
    ...(field.filler === null ? [] : [`  (${field.filler} FIELD)`]),
    ...(field.nullIf === null ? [] : [`    NULL if ${condition(field.nullIf)}`]),
    ...(field.defaultIf === null ? [] : [`    DEFAULT if ${condition(field.defaultIf)}`]),
    ...(field.sqlString === null ? [] : [`    SQL string for column : "${field.sqlString}"`]),
  ];
}

export function tableLines(control: ControlFile): string[] {
  return control.tables.flatMap(table => {
    const firstRead = table.fields.find(field => field.source === 'DATA');
    const loaded = table.when.length === 0 ? 'loaded from every logical record.' : `loaded when ${table.when.map(condition).join(`\n${' '.repeat(18)}and `)}`;
    return [
      ...`Table ${table.label}, ${loaded}`.split('\n'), `Insert option in effect for this table: ${table.method}`,
      ...(table.trailingNullCols ? ['TRAILING NULLCOLS option in effect'] : []), '',
      '   Column Name                  Position   Len  Term Encl Datatype', '------------------------------ ---------- ----- ---- ---- ---------------------',
      ...table.fields.flatMap(field => fieldLines(field, field === firstRead && table === control.tables[0])), '',
    ];
  });
}

export function suspensionLines(table: TableSpec, opening: DirectPathOpening, owner: string): string[] {
  if (opening.disabledConstraints.length === 0 && opening.disabledTriggers.length === 0) return [];
  return [
    '', 'Referential Integrity Constraint/Trigger Information:', 'NULL, UNIQUE, and PRIMARY KEY constraints are unaffected.', '',
    ...opening.disabledConstraints.map(name => `Constraint ${table.name}.${name} was disabled and novalidated before the load.`),
    ...opening.disabledTriggers.map(name => `Trigger ${owner}."${name}" was disabled before the load.`),
  ];
}

export function indexLines(table: TableSpec, closing: DirectPathClosing, owner: string): string[] {
  if (closing.indexes.length === 0) return [''];
  return [
    `The following index(es) on table ${table.label} were processed:`,
    ...closing.indexes.flatMap(index => (index.unusable ? [
      ...(index.disabledConstraint === null ? [] : [oracleError(ORACLE_ERRORS.ORA_39828, index.disabledConstraint, owner, index.name)]),
      `index ${owner}.${index.name} was made unusable due to:`, ORACLE_ERRORS.ORA_01452,
    ] : [`index ${owner}.${index.name} loaded successfully with ${index.keys} keys`])),
  ];
}

export function resumptionLines(table: TableSpec, opening: DirectPathOpening, owner: string): string[] {
  return [
    ...opening.disabledTriggers.map(name => `${owner}."${name}" was re-enabled.`),
    ...(opening.disabledConstraints.length === 0 ? [] : [
      '', `Table ${table.label} has no constraint exception table.`, 'No CHECK, REFERENTIAL constraints were re-enabled after the load.',
    ]),
  ];
}

export function countLines(table: TableSpec, counts: TableCounts): string[] {
  return [
    '', `Table ${table.label}:`, rowsLoaded(counts.loaded), `${rows(counts.rejected)} not loaded due to data errors.`,
    `${rows(counts.unselected)} not loaded because all WHEN clauses were failed.`, `${rows(counts.allNull)} not loaded because all fields were null.`, '',
  ];
}

export function totalLine(label: string, value: number): string {
  const title = `Total logical records ${label}:`;
  return title + String(value).padStart(41 - title.length);
}

export function clockSpan(milliseconds: number): string {
  const hundredths = Math.max(0, Math.round(milliseconds / 10));
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(Math.floor(hundredths / 360000))}:${two(Math.floor(hundredths / 6000) % 60)}:${two(Math.floor(hundredths / 100) % 60)}.${two(hundredths % 100)}`;
}
