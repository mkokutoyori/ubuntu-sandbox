import type { PivotClause } from '../../engine/parser/ASTNode';
import type { CellValue, ColumnMeta, StorageRow } from '../../engine/storage/BaseStorage';
import { OracleError } from '../../engine/types/DatabaseError';
import { parseOracleType } from '../../engine/catalog/DataType';

const UTF8 = new TextEncoder();

export interface LoadedRelation {
  rows: StorageRow[];
  columns: ColumnMeta[];
}

function columnNamed(columns: readonly ColumnMeta[], name: string): number {
  const found = columns.findIndex(column => column.name.toUpperCase() === name.toUpperCase());
  if (found < 0) throw new OracleError(904, `"${name.toUpperCase()}": invalid identifier`);
  return found;
}

function withNames(name: string, dataType: ColumnMeta['dataType'], ordinalPosition: number, alias: string | undefined): ColumnMeta {
  const qualified = alias === undefined ? [name] : [name, `${alias}.${name}`];
  return { name, dataType, ordinalPosition, _qualifiedNames: qualified } as unknown as ColumnMeta;
}

function sameValue(cell: CellValue, literal: string | number | null): boolean {
  if (cell === null || literal === null) return cell === literal;
  return typeof cell === 'number' || typeof literal === 'number' ? Number(cell) === Number(literal) : String(cell) === String(literal);
}

function aggregate(fn: string, values: CellValue[], countStar: boolean, rowCount: number): CellValue {
  const present = values.filter((value): value is Exclude<CellValue, null> => value !== null && value !== undefined);
  switch (fn) {
    case 'COUNT': return countStar ? rowCount : present.length;
    case 'SUM': return present.length === 0 ? null : present.reduce<number>((total, value) => total + Number(value), 0);
    case 'AVG': return present.length === 0 ? null : present.reduce<number>((total, value) => total + Number(value), 0) / present.length;
    case 'MIN': return present.length === 0 ? null : present.reduce((low, value) => (value < low ? value : low));
    case 'MAX': return present.length === 0 ? null : present.reduce((high, value) => (value > high ? value : high));
    default: throw new OracleError(56902, 'expect aggregate function inside pivot operation');
  }
}

export function applyPivot(source: LoadedRelation, pivot: PivotClause, alias: string | undefined, locate?: (name: string) => number | null): LoadedRelation {
  return pivot.kind === 'PIVOT' ? pivotRows(source, pivot, alias) : unpivotRows(source, pivot, alias, locate);
}

function pivotRows(source: LoadedRelation, pivot: Extract<PivotClause, { kind: 'PIVOT' }>, alias: string | undefined): LoadedRelation {
  const forIndexes = pivot.forColumns.map(name => columnNamed(source.columns, name));
  const argumentIndexes = pivot.aggregates.map(aggregation => (aggregation.star ? -1 : columnNamed(source.columns, aggregation.column!)));
  const consumed = new Set([...forIndexes, ...argumentIndexes.filter(index => index >= 0)]);
  const groupIndexes = source.columns.map((_, index) => index).filter(index => !consumed.has(index));
  const groups = new Map<string, StorageRow[]>();
  for (const row of source.rows) {
    const key = JSON.stringify(groupIndexes.map(index => (row[index] instanceof Date ? (row[index] as Date).getTime() : row[index])));
    const bucket = groups.get(key);
    if (bucket) bucket.push(row); else groups.set(key, [row]);
  }
  if (groupIndexes.length === 0 && groups.size === 0) groups.set('[]', []);
  const columns: ColumnMeta[] = groupIndexes.map((index, position) => withNames(source.columns[index].name, source.columns[index].dataType, position, alias));
  const multiple = pivot.aggregates.length > 1;
  for (const group of pivot.values) {
    const label = group[0].label ?? group.map(value => (typeof value.literal === 'string' ? `'${value.literal}'` : String(value.literal))).join('_');
    pivot.aggregates.forEach((aggregation, which) => {
      const name = multiple ? `${label}_${aggregation.alias ?? aggregation.fn}` : (aggregation.alias && !group[0].label ? `${label}_${aggregation.alias}` : label);
      const type = ['COUNT', 'SUM', 'AVG'].includes(aggregation.fn) || argumentIndexes[which] < 0 ? parseOracleType('NUMBER') : source.columns[argumentIndexes[which]].dataType;
      columns.push(withNames(name, type, columns.length, alias));
    });
  }
  const rows: StorageRow[] = [];
  for (const members of groups.values()) {
    const out: CellValue[] = groupIndexes.map(index => members[0][index]);
    for (const group of pivot.values) {
      const matching = members.filter(row => group.every((value, position) => sameValue(row[forIndexes[position]], value.literal)));
      pivot.aggregates.forEach((aggregation, which) => {
        const values = argumentIndexes[which] < 0 ? [] : matching.map(row => row[argumentIndexes[which]]);
        out.push(aggregate(aggregation.fn, values, aggregation.star === true, matching.length));
      });
    }
    rows.push(out);
  }
  return { rows, columns };
}

function keyColumnType(labels: readonly (string | number | null)[]): ColumnMeta['dataType'] {
  if (labels.every(label => typeof label === 'number')) return parseOracleType('NUMBER');
  return parseOracleType('VARCHAR2', Math.max(1, ...labels.map(label => UTF8.encode(label === null ? '' : String(label)).length)));
}

function typeFamilyOf(type: ColumnMeta['dataType']): string {
  if (typeof type === 'string') return type;
  if (/^(?:NUMBER|FLOAT|BINARY_FLOAT|BINARY_DOUBLE)$/.test(type.name)) return 'NUMBER';
  if (/^(?:VARCHAR2|CHAR|NVARCHAR2|NCHAR)$/.test(type.name)) return 'CHARACTER';
  if (/^(?:DATE|TIMESTAMP.*)$/.test(type.name)) return 'DATETIME';
  return type.name;
}

function unpivotRows(source: LoadedRelation, pivot: Extract<PivotClause, { kind: 'UNPIVOT' }>, alias: string | undefined, locate?: (name: string) => number | null): LoadedRelation {
  const entryIndexes = pivot.entries.map(entry => entry.columns.map(name => columnNamed(source.columns, name)));
  entryIndexes.forEach((indexes, which) => indexes.forEach((index, position) => {
    if (typeFamilyOf(source.columns[index].dataType) === typeFamilyOf(source.columns[entryIndexes[0][position]].dataType)) return;
    throw new OracleError(1790, 'expression must have same datatype as corresponding expression', locate?.(pivot.entries[which].columns[position]) ?? undefined);
  }));
  const consumed = new Set(entryIndexes.flat());
  const keptIndexes = source.columns.map((_, index) => index).filter(index => !consumed.has(index));
  const columns: ColumnMeta[] = keptIndexes.map((index, position) => withNames(source.columns[index].name, source.columns[index].dataType, position, alias));
  pivot.keyColumns.forEach((name, position) => columns.push(withNames(name.toUpperCase(), keyColumnType(pivot.entries.map(entry => entry.labels[position])), columns.length, alias)));
  pivot.valueColumns.forEach((name, position) => columns.push(withNames(name.toUpperCase(), source.columns[entryIndexes[0][position]].dataType, columns.length, alias)));
  const rows: StorageRow[] = [];
  pivot.entries.forEach((entry, which) => {
    for (const row of source.rows) {
      const values = entryIndexes[which].map(index => row[index]);
      if (!pivot.includeNulls && values.every(value => value === null)) continue;
      rows.push([...keptIndexes.map(index => row[index]), ...entry.labels, ...values] as StorageRow);
    }
  });
  return { rows, columns };
}
