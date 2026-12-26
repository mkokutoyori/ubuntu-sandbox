import { forbidsChanges, type ConstraintMeta, type PartitionMeta, type TableMeta } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS } from '../OracleConfig';

export interface ExchangeRefusals {
  readonly partitionedTable: string;
  readonly columnCount: string;
  readonly columnType: string;
  readonly indexes: string;
  readonly rows: string;
  readonly checks: string;
  readonly uniqueKeys: string;
  readonly disabledUnique: string;
}

export const PARTITION_REFUSALS: ExchangeRefusals = {
  partitionedTable: ORACLE_ERRORS.ORA_14095, columnCount: ORACLE_ERRORS.ORA_14096, columnType: ORACLE_ERRORS.ORA_14097, indexes: ORACLE_ERRORS.ORA_14098,
  rows: ORACLE_ERRORS.ORA_14099, checks: ORACLE_ERRORS.ORA_14118, uniqueKeys: ORACLE_ERRORS.ORA_14130, disabledUnique: ORACLE_ERRORS.ORA_25132,
};

export const SUBPARTITION_REFUSALS: ExchangeRefusals = {
  partitionedTable: ORACLE_ERRORS.ORA_14276, columnCount: ORACLE_ERRORS.ORA_14277, columnType: ORACLE_ERRORS.ORA_14278, indexes: ORACLE_ERRORS.ORA_14279,
  rows: ORACLE_ERRORS.ORA_14280, checks: ORACLE_ERRORS.ORA_14281, uniqueKeys: ORACLE_ERRORS.ORA_14283, disabledUnique: ORACLE_ERRORS.ORA_25128,
};

export interface ExchangeRefusal {
  readonly template: string;
  readonly values: readonly string[];
}

const isEnabled = (constraint: ConstraintMeta): boolean => constraint.enabled !== false;
const isUniqueKey = (constraint: ConstraintMeta): boolean => constraint.type === 'PRIMARY_KEY' || constraint.type === 'UNIQUE';
const sameKey = (left: ConstraintMeta, right: ConstraintMeta): boolean =>
  left.type === right.type && left.columns.join(',').toUpperCase() === right.columns.join(',').toUpperCase();

const comparableCondition = (condition: string): string =>
  condition.split(/('(?:[^']|'')*'|"[^"]*")/).map((part, index) => (index % 2 === 1 ? part : part.replace(/\s+/g, '').toUpperCase())).join('');

const enabledChecks = (table: TableMeta): string =>
  table.constraints.filter(constraint => constraint.type === 'CHECK' && isEnabled(constraint)).map(constraint => comparableCondition(constraint.checkExpression ?? '')).sort().join('\n');

const refusesNull = (table: TableMeta, position: number): boolean => {
  const column = table.columns[position];
  return column.dataType.nullable === false || table.constraints.some(constraint => isEnabled(constraint)
    && (constraint.type === 'PRIMARY_KEY' || constraint.type === 'NOT_NULL') && constraint.columns.some(name => name.toUpperCase() === column.name.toUpperCase()));
};

const mayBringNulls = (from: TableMeta, to: TableMeta): boolean => from.columns.some((_, position) => refusesNull(to, position) && !refusesNull(from, position));

function columnTypesDiffer(left: TableMeta, right: TableMeta): boolean {
  return left.columns.some((column, position) => {
    const peer = right.columns[position];
    return column.dataType.name !== peer.dataType.name || (column.dataType.precision ?? null) !== (peer.dataType.precision ?? null) || (column.dataType.scale ?? null) !== (peer.dataType.scale ?? null);
  });
}

export function exchangeRefusal(
  table: TableMeta, peer: TableMeta, filled: { readonly partition: boolean; readonly table: boolean }, indexesDiffer: boolean, refusals: ExchangeRefusals,
): ExchangeRefusal | null {
  const refused = (template: string, ...values: string[]): ExchangeRefusal => ({ template, values });
  if (peer.columns.length !== table.columns.length) return refused(refusals.columnCount);
  if (columnTypesDiffer(table, peer) || (filled.table && mayBringNulls(peer, table)) || (filled.partition && mayBringNulls(table, peer))) return refused(refusals.columnType);
  if (enabledChecks(table) !== enabledChecks(peer)) return refused(refusals.checks);
  const offered = peer.constraints.filter(isUniqueKey);
  const alone = table.constraints.filter(key => isUniqueKey(key) && !offered.some(candidate => sameKey(candidate, key)));
  const readOnlyKey = alone.find(forbidsChanges);
  if (readOnlyKey !== undefined) return refused(refusals.disabledUnique, table.schema, readOnlyKey.name);
  if (offered.length > 0 && alone.some(isEnabled)) return refused(refusals.uniqueKeys);
  return indexesDiffer ? refused(refusals.indexes) : null;
}

export function compositeRefusal(table: TableMeta, partition: PartitionMeta, peer: TableMeta): string | null {
  const subpartitioning = table.partitioning!.subpartitioning!;
  const { partitioning } = peer;
  if (partitioning === undefined) return ORACLE_ERRORS.ORA_14291;
  if (partitioning.type !== subpartitioning.type || partitioning.subpartitioning !== undefined) return ORACLE_ERRORS.ORA_14292;
  if (partitioning.columns.length !== subpartitioning.columns.length) return ORACLE_ERRORS.ORA_14293;
  if (partitioning.partitions.length !== (partition.subpartitions?.length ?? 0)) return ORACLE_ERRORS.ORA_14294;
  const positionOf = (owner: TableMeta, name: string): number => owner.columns.findIndex(column => column.name.toUpperCase() === name.toUpperCase());
  return partitioning.columns.some((name, at) => positionOf(peer, name) !== positionOf(table, subpartitioning.columns[at])) ? ORACLE_ERRORS.ORA_14295 : null;
}
