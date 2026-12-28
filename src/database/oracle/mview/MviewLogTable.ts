import type { CellValue, ColumnMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { parseOracleType } from '../../engine/catalog/DataType';
import { rawCell } from '../functions/RawValue';
import type { MviewLogMeta } from '../OracleCatalog';

export const NEVER_REFRESHED = '4000-01-01 00:00:00';

export type LoggedChange =
  | { readonly kind: 'INSERT'; readonly after: StorageRow }
  | { readonly kind: 'DELETE'; readonly before: StorageRow }
  | { readonly kind: 'UPDATE'; readonly before: StorageRow; readonly after: StorageRow; readonly assigned: readonly string[] };

export type LogRecord = Readonly<Record<string, CellValue>>;

const CONTROL_COLUMNS = {
  rowid: ['M_ROW$$', 'VARCHAR2', 255],
  sequence: ['SEQUENCE$$', 'NUMBER', undefined],
  snaptime: ['SNAPTIME$$', 'DATE', undefined],
  dmlType: ['DMLTYPE$$', 'VARCHAR2', 1],
  oldNew: ['OLD_NEW$$', 'VARCHAR2', 1],
  changeVector: ['CHANGE_VECTOR$$', 'RAW', 255],
  transaction: ['XID$$', 'NUMBER', undefined],
} as const;

const BITS_PER_BYTE = 8;
const EVERY_BIT = 0xff;

export function primaryKeyOf(master: TableMeta): readonly string[] {
  return master.constraints.find(constraint => constraint.type === 'PRIMARY_KEY')?.columns.map(name => name.toUpperCase()) ?? [];
}

export function recordedColumns(log: MviewLogMeta, master: TableMeta): string[] {
  return [...(log.withPrimaryKey ? primaryKeyOf(master) : []), ...log.filterColumns];
}

const controlColumn = (key: keyof typeof CONTROL_COLUMNS): Omit<ColumnMeta, 'ordinalPosition'> => {
  const [name, type, length] = CONTROL_COLUMNS[key];
  return { name, dataType: parseOracleType(type, length) };
};

export const rowidLogColumn = (): Omit<ColumnMeta, 'ordinalPosition'> => controlColumn('rowid');
export const sequenceLogColumn = (): Omit<ColumnMeta, 'ordinalPosition'> => controlColumn('sequence');

export function masterLogColumn(master: TableMeta, name: string): Omit<ColumnMeta, 'ordinalPosition'> {
  const column = master.columns.find(candidate => candidate.name.toUpperCase() === name)!;
  return { name: column.name, dataType: { ...column.dataType, nullable: true } };
}

const placed = (columns: readonly Omit<ColumnMeta, 'ordinalPosition'>[]): ColumnMeta[] =>
  columns.map((column, ordinalPosition) => ({ ...column, ordinalPosition }));

export function logTableColumns(log: MviewLogMeta, master: TableMeta): ColumnMeta[] {
  return placed([
    ...recordedColumns(log, master).map(name => masterLogColumn(master, name)),
    ...(log.withRowid ? [controlColumn('rowid')] : []),
    ...(log.withSequence ? [controlColumn('sequence')] : []),
    ...(log.commitScnBased ? [] : [controlColumn('snaptime')]),
    controlColumn('dmlType'), controlColumn('oldNew'), controlColumn('changeVector'), controlColumn('transaction'),
  ]);
}

export function updatableLogColumns(master: TableMeta): ColumnMeta[] {
  return placed([
    ...primaryKeyOf(master).map(name => masterLogColumn(master, name)),
    controlColumn('dmlType'),
    { name: 'SNAPID', dataType: parseOracleType('NUMBER', 38, 0) },
    controlColumn('changeVector'),
  ]);
}

function changeVector(columnCount: number, holds: (position: number) => boolean): CellValue {
  const bytes = new Array<number>(Math.ceil((columnCount + 1) / BITS_PER_BYTE)).fill(0);
  for (let position = 1; position <= columnCount; position += 1) {
    if (holds(position)) bytes[Math.floor(position / BITS_PER_BYTE)] |= 1 << (position % BITS_PER_BYTE);
  }
  return hexOf(bytes);
}

const hexOf = (bytes: readonly number[]): CellValue => rawCell(bytes.map(byte => byte.toString(16).padStart(2, '0')).join(''));

const vectorBytes = (columnCount: number, value: number): number[] => new Array<number>(Math.ceil((columnCount + 1) / BITS_PER_BYTE)).fill(value);

const insertedVector = (columnCount: number): CellValue => {
  const bytes = vectorBytes(columnCount, EVERY_BIT);
  bytes[0] &= ~1;
  return hexOf(bytes);
};

export const sameCell = (left: CellValue, right: CellValue): boolean =>
  left === right || (left != null && right != null && String(left) === String(right));

export function logRecords(log: MviewLogMeta, master: TableMeta, change: LoggedChange): LogRecord[] {
  const recorded = recordedColumns(log, master);
  const count = master.columns.length;
  const positions = new Map(master.columns.map((column, index) => [column.name.toUpperCase(), index]));
  const record = (row: StorageRow, dml: string, oldNew: string, vector: CellValue): LogRecord => ({
    ...Object.fromEntries(recorded.map(name => [name, row[positions.get(name)!] ?? null])),
    DMLTYPE$$: dml, OLD_NEW$$: oldNew, CHANGE_VECTOR$$: vector,
  });
  if (change.kind === 'INSERT') return [record(change.after, 'I', 'N', insertedVector(count))];
  if (change.kind === 'DELETE') return [record(change.before, 'D', 'O', hexOf(vectorBytes(count, 0)))];
  const { before, after } = change;
  const differs = (name: string): boolean => !sameCell(before[positions.get(name)!] ?? null, after[positions.get(name)!] ?? null);
  if (log.withPrimaryKey && primaryKeyOf(master).some(differs)) {
    return [record(before, 'D', 'O', hexOf(vectorBytes(count, 0))), record(after, 'I', 'N', hexOf(vectorBytes(count, EVERY_BIT)))];
  }
  const assigned = new Set(change.assigned.map(name => name.toUpperCase()));
  const vector = changeVector(count, position => {
    const name = master.columns[position - 1].name.toUpperCase();
    return recorded.includes(name) ? differs(name) : assigned.has(name);
  });
  const oldValuesKept = log.withPrimaryKey && log.filterColumns.some(differs);
  return [
    record(before, 'U', oldValuesKept ? 'O' : 'U', vector),
    ...(log.includeNewValues ? [record(after, 'U', 'N', vector)] : []),
  ];
}

export function loggedChangeOf(before: StorageRow | null, after: StorageRow | null, assigned: readonly string[]): LoggedChange {
  if (before === null) return { kind: 'INSERT', after: after! };
  return after === null ? { kind: 'DELETE', before } : { kind: 'UPDATE', before, after, assigned };
}
