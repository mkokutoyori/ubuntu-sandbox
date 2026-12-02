import type { BaseStorage, CellValue, PartitionBound, PartitionMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { Expression } from '../../engine/parser/ASTNode';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { compareValues } from '../functions/valueUtils';
import { DEFAULT_BOUND, MAXVALUE, compareBounds, isDefaultBound, isMaxValue, renderHighValue, renderKey } from './PartitionBounds';
import { intervalBoundFor, isIntervalPartitioned, keyOf, locatePartition } from './PartitionRouter';

export type BoundEvaluator = (expression: Expression) => CellValue;

function fail(message: string, ...values: (string | number)[]): never {
  const text = oracleError(message, ...values);
  throw new OracleError(oracleErrorCode(text), text);
}

export class PartitionAdmin {
  constructor(private readonly storage: BaseStorage, private readonly evaluate: BoundEvaluator) {}

  evaluateBounds(expressions: readonly Expression[]): PartitionBound[] {
    return expressions.map(expression => {
      if (expression.type === 'Identifier' && !(expression as { table?: string }).table) {
        const word = (expression as { name: string }).name.toUpperCase();
        if (word === 'MAXVALUE') return MAXVALUE;
        if (word === 'DEFAULT') return DEFAULT_BOUND;
      }
      return this.evaluate(expression);
    });
  }

  describe(meta: TableMeta, partition: PartitionMeta): void {
    partition.highValue = renderHighValue(partition.bounds ?? [], meta.columns, meta.partitioning!);
  }

  private requirePartitioned(meta: TableMeta): void {
    if (!meta.partitioning) fail(ORACLE_ERRORS.ORA_14501);
  }

  private resolve(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined): number {
    if (name !== undefined) return this.indexOf(meta, name);
    const key = forExprs ? this.evaluateBounds(forExprs) : [];
    const keyIndices = meta.partitioning!.columns.map(c => meta.columns.findIndex(m => m.name.toUpperCase() === c.toUpperCase()));
    const row: StorageRow = meta.columns.map(() => null);
    keyIndices.forEach((at, i) => { if (at >= 0) row[at] = (key[i] ?? null) as CellValue; });
    const located = locatePartition(meta, row);
    if (located < 0) fail(ORACLE_ERRORS.ORA_14702);
    return located;
  }

  partitionIndex(meta: TableMeta, name: string): number {
    if (!meta.partitioning) fail(ORACLE_ERRORS.ORA_02149);
    return this.indexOf(meta, name);
  }

  targetIndex(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined, subpartition?: string): number | null {
    if (subpartition !== undefined) fail(ORACLE_ERRORS.ORA_14251);
    if (name === undefined && forExprs === undefined) return null;
    if (!meta.partitioning) fail(ORACLE_ERRORS.ORA_02149);
    return this.resolve(meta, name, forExprs);
  }

  requireInTarget(meta: TableMeta, schema: string, table: string, row: StorageRow, target: number): void {
    if (locatePartition(meta, row) !== target) {
      fail(ORACLE_ERRORS.ORA_14401, renderKey(keyOf(meta, row)[0] ?? null), `${schema}.${table}`);
    }
  }

  private indexOf(meta: TableMeta, name: string): number {
    const found = meta.partitioning!.partitions.findIndex(p => p.name.toUpperCase() === name.toUpperCase());
    if (found < 0) fail(ORACLE_ERRORS.ORA_02149);
    return found;
  }

  private nextSystemName(): string {
    let highest = 0;
    for (const table of this.storage.getAllTables()) {
      for (const p of table.partitioning?.partitions ?? []) {
        const n = /^SYS_P(\d+)$/.exec(p.name)?.[1];
        if (n) highest = Math.max(highest, Number(n));
      }
    }
    return `SYS_P${highest + 1}`;
  }

  private requireFreeName(meta: TableMeta, name: string, except?: string): void {
    const clash = meta.partitioning!.partitions.some(p => p.name.toUpperCase() === name.toUpperCase() && p.name.toUpperCase() !== except?.toUpperCase());
    if (clash) fail(ORACLE_ERRORS.ORA_14013);
  }

  initialise(meta: TableMeta): void {
    const partitioning = meta.partitioning;
    if (!partitioning) return;
    if (partitioning.type === 'HASH') {
      const wanted = partitioning.partitions.length > 0 ? partitioning.partitions.length : (partitioning.hashPartitionCount ?? 1);
      const named = partitioning.partitions;
      partitioning.partitions = [];
      for (let i = 0; i < wanted; i++) {
        partitioning.partitions.push({ name: named[i]?.name ?? this.nextSystemName(), tablespace: named[i]?.tablespace, bounds: [] });
      }
      return;
    }
    let previous: PartitionBound[] | null = null;
    for (const partition of partitioning.partitions) {
      if (partitioning.type === 'RANGE' && previous && partition.bounds && compareBounds(partition.bounds, previous) <= 0) {
        fail(ORACLE_ERRORS.ORA_14037, partition.name);
      }
      previous = partition.bounds ?? null;
      this.describe(meta, partition);
    }
  }

  routeInsert(meta: TableMeta, schema: string, table: string, row: StorageRow): void {
    const partitioning = meta.partitioning;
    if (!partitioning) return;
    const located = locatePartition(meta, row);
    if (located >= 0) {
      partitioning.partitions[located].segmentCreated = true;
      return;
    }
    const bound = isIntervalPartitioned(meta) ? intervalBoundFor(meta, row) : null;
    if (bound !== null) {
      const created: PartitionMeta = { name: this.nextSystemName(), bounds: [bound], interval: true, segmentCreated: true, tablespace: meta.tablespace };
      this.describe(meta, created);
      const parts = partitioning.partitions;
      let at = parts.length;
      while (at > 0 && parts[at - 1].interval && compareBounds(parts[at - 1].bounds ?? [], [bound]) > 0) at--;
      parts.splice(at, 0, created);
      return;
    }
    const key = keyOf(meta, row)[0];
    fail(ORACLE_ERRORS.ORA_14400, `${schema}.${table}`, renderKey(key ?? null));
  }

  routeUpdate(meta: TableMeta, schema: string, table: string, oldRow: StorageRow, newRow: StorageRow): void {
    if (!meta.partitioning) return;
    const before = locatePartition(meta, oldRow);
    const keyChanged = keyOf(meta, oldRow).some((value, i) => compareValues(value, keyOf(meta, newRow)[i]) !== 0);
    if (!keyChanged) return;
    this.routeInsert(meta, schema, table, newRow);
    if (locatePartition(meta, newRow) !== before && meta.rowMovement !== true) fail(ORACLE_ERRORS.ORA_14402);
  }

  rowsOf(meta: TableMeta, schema: string, table: string, index: number): StorageRow[] {
    return this.storage.getRows(schema, table).filter(row => locatePartition(meta, row) === index);
  }

  private removeRows(meta: TableMeta, schema: string, table: string, index: number): void {
    this.storage.rewriteRows(schema, table, rows => {
      const kept = rows.filter(row => locatePartition(meta, row) !== index);
      rows.splice(0, rows.length, ...kept);
    });
  }

  addPartition(meta: TableMeta, name: string | undefined, boundExprs: readonly Expression[], tablespace?: string): void {
    this.requirePartitioned(meta);
    const partitioning = meta.partitioning!;
    if (isIntervalPartitioned(meta)) fail(ORACLE_ERRORS.ORA_14760);
    const partitionName = (name ?? this.nextSystemName()).toUpperCase();
    this.requireFreeName(meta, partitionName);
    const bounds = this.evaluateBounds(boundExprs);
    if (partitioning.type === 'RANGE') {
      const last = partitioning.partitions[partitioning.partitions.length - 1];
      if (last?.bounds && compareBounds(bounds, last.bounds) <= 0) fail(ORACLE_ERRORS.ORA_14074);
    } else if (partitioning.type === 'LIST') {
      for (const existing of partitioning.partitions) {
        for (const value of bounds) {
          if ((existing.bounds ?? []).some(b => (isDefaultBound(b) && isDefaultBound(value)) || (!isDefaultBound(b) && !isDefaultBound(value) && compareValues(b as CellValue, value as CellValue) === 0))) {
            fail(ORACLE_ERRORS.ORA_14312, existing.name);
          }
        }
      }
    }
    const created: PartitionMeta = { name: partitionName, bounds, tablespace: tablespace?.toUpperCase() ?? meta.tablespace };
    this.describe(meta, created);
    partitioning.partitions.push(created);
  }

  dropPartitions(meta: TableMeta, schema: string, table: string, names: readonly string[], forExprs?: readonly Expression[]): void {
    this.requirePartitioned(meta);
    const partitioning = meta.partitioning!;
    for (const name of forExprs ? [undefined] : names) {
      const index = this.resolve(meta, name, forExprs);
      if (partitioning.partitions.length === 1) fail(ORACLE_ERRORS.ORA_14083);
      this.removeRows(meta, schema, table, index);
      partitioning.partitions.splice(index, 1);
    }
  }

  truncatePartitions(meta: TableMeta, schema: string, table: string, names: readonly string[], forExprs?: readonly Expression[]): void {
    this.requirePartitioned(meta);
    for (const name of forExprs ? [undefined] : names) this.removeRows(meta, schema, table, this.resolve(meta, name, forExprs));
  }

  renamePartition(meta: TableMeta, oldName: string | undefined, forExprs: readonly Expression[] | undefined, newName: string): void {
    this.requirePartitioned(meta);
    const index = this.resolve(meta, oldName, forExprs);
    if (meta.partitioning!.partitions.some((p, i) => i !== index && p.name.toUpperCase() === newName.toUpperCase())) fail(ORACLE_ERRORS.ORA_14082);
    meta.partitioning!.partitions[index].name = newName.toUpperCase();
  }

  movePartition(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined, tablespace?: string): void {
    this.requirePartitioned(meta);
    const index = this.resolve(meta, name, forExprs);
    if (tablespace) meta.partitioning!.partitions[index].tablespace = tablespace.toUpperCase();
  }

  splitPartition(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined, boundExprs: readonly Expression[], into: readonly { name?: string; tablespace?: string }[]): void {
    this.requirePartitioned(meta);
    const partitioning = meta.partitioning!;
    const index = this.resolve(meta, name, forExprs);
    const original = partitioning.partitions[index];
    const cut = this.evaluateBounds(boundExprs);
    const first = (into[0]?.name ?? this.nextSystemName()).toUpperCase();
    const second = (into[1]?.name ?? this.nextSystemName()).toUpperCase();
    for (const candidate of [first, second]) this.requireFreeName(meta, candidate, original.name);
    if (first === second) fail(ORACLE_ERRORS.ORA_14013);
    let low: PartitionMeta;
    let high: PartitionMeta;
    if (partitioning.type === 'RANGE') {
      const lower = index > 0 ? partitioning.partitions[index - 1].bounds ?? [] : null;
      if ((lower && compareBounds(cut, lower) <= 0) || compareBounds(cut, original.bounds ?? []) >= 0) fail(ORACLE_ERRORS.ORA_14080);
      low = { name: first, bounds: cut, tablespace: into[0]?.tablespace?.toUpperCase() ?? original.tablespace };
      high = { name: second, bounds: original.bounds, tablespace: into[1]?.tablespace?.toUpperCase() ?? original.tablespace };
    } else if (partitioning.type === 'LIST') {
      const own = original.bounds ?? [];
      const missing = cut.some(value => !own.some(b => !isDefaultBound(b) && !isDefaultBound(value) && compareValues(b as CellValue, value as CellValue) === 0));
      if (missing || cut.length === 0 || (cut.length >= own.length && !own.some(isDefaultBound))) fail(ORACLE_ERRORS.ORA_14080);
      low = { name: first, bounds: cut, tablespace: into[0]?.tablespace?.toUpperCase() ?? original.tablespace };
      high = {
        name: second,
        bounds: own.filter(b => !cut.some(value => !isDefaultBound(b) && !isDefaultBound(value) && compareValues(b as CellValue, value as CellValue) === 0)),
        tablespace: into[1]?.tablespace?.toUpperCase() ?? original.tablespace,
      };
    } else {
      fail(ORACLE_ERRORS.ORA_14080);
    }
    this.describe(meta, low);
    this.describe(meta, high);
    partitioning.partitions.splice(index, 1, low, high);
  }

  mergePartitions(meta: TableMeta, names: readonly string[], into: { name?: string; tablespace?: string }): void {
    this.requirePartitioned(meta);
    const partitioning = meta.partitioning!;
    const indices = names.map(name => this.indexOf(meta, name)).sort((a, b) => a - b);
    for (let i = 1; i < indices.length; i++) if (indices[i] !== indices[i - 1] + 1) fail(ORACLE_ERRORS.ORA_14274);
    const merged = partitioning.partitions.slice(indices[0], indices[indices.length - 1] + 1);
    const target = (into.name ?? this.nextSystemName()).toUpperCase();
    if (!merged.some(p => p.name.toUpperCase() === target)) this.requireFreeName(meta, target);
    const bounds = partitioning.type === 'LIST' ? merged.flatMap(p => p.bounds ?? []) : merged[merged.length - 1].bounds;
    const created: PartitionMeta = { name: target, bounds, tablespace: into.tablespace?.toUpperCase() ?? merged[0].tablespace };
    this.describe(meta, created);
    partitioning.partitions.splice(indices[0], merged.length, created);
  }
}
