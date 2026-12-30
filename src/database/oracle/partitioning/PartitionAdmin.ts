import { replaceContents } from '@/lib/longLists';
import type { BaseStorage, CellValue, PartitionBound, PartitionMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { Expression } from '../../engine/parser/ASTNode';
import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { compareValues } from '../functions/valueUtils';
import { DEFAULT_BOUND, MAXVALUE, compareBounds, isDefaultBound, isMaxValue, renderHighValue, renderKey } from './PartitionBounds';
import { compositeRefusal, exchangeRefusal, PARTITION_REFUSALS, SUBPARTITION_REFUSALS, type ExchangeRefusals } from './ExchangeRules';
import { intervalBoundFor, isIntervalPartitioned, keyOf, locatePartition, locateSubpartition, subpartitionKeyOf } from './PartitionRouter';

export type BoundEvaluator = (expression: Expression) => CellValue;

function fail(message: string, ...values: (string | number)[]): never {
  const text = oracleError(message, ...values);
  throw new OracleError(oracleErrorCode(text), text);
}

export interface TruncatedPartitions {
  readonly names: readonly string[];
  readonly heldRows: boolean;
}

export interface PartitionSplit {
  readonly original: string;
  readonly parts: readonly PartitionMeta[];
}

export interface PartitionMerge {
  readonly originals: readonly string[];
  readonly merged: PartitionMeta;
}

function mergedListBounds(partitions: readonly PartitionMeta[]): PartitionBound[] {
  const bounds = partitions.flatMap(partition => partition.bounds ?? []);
  const byDefault = bounds.filter(isDefaultBound);
  return byDefault.length > 0 ? byDefault : bounds;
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

  private describeTemplate(meta: TableMeta): void {
    const subpartitioning = meta.partitioning?.subpartitioning;
    for (const entry of subpartitioning?.template ?? []) if ((entry.bounds ?? []).length > 0) entry.highValue = renderHighValue(entry.bounds!, meta.columns, subpartitioning!);
  }

  describe(meta: TableMeta, partition: PartitionMeta): void {
    partition.highValue = renderHighValue(partition.bounds ?? [], meta.columns, meta.partitioning!);
    this.populateSubpartitions(meta, partition);
  }

  private populateSubpartitions(meta: TableMeta, partition: PartitionMeta): void {
    const subpartitioning = meta.partitioning?.subpartitioning;
    if (!subpartitioning) return;
    const requested = partition.requestedSubpartitions;
    delete partition.requestedSubpartitions;
    if (partition.subpartitions === undefined) {
      if (subpartitioning.template && requested === undefined) {
        partition.subpartitions = subpartitioning.template.map(t => ({ ...t, name: `${partition.name}_${t.name}`, bounds: t.bounds ? [...t.bounds] : [] }));
      } else {
        const count = requested ?? subpartitioning.count;
        partition.subpartitions = [];
        for (let i = 0; i < count; i++) {
          partition.subpartitions.push({ name: this.nextSubpartitionName(meta, partition), bounds: subpartitioning.type === 'HASH' ? [] : [MAXVALUE], tablespace: partition.tablespace });
        }
      }
    }
    for (const sp of partition.subpartitions) sp.highValue = renderHighValue(sp.bounds ?? [], meta.columns, subpartitioning);
  }

  private nextSubpartitionName(meta: TableMeta, building?: PartitionMeta): string {
    let highest = 0;
    const visit = (p: PartitionMeta) => {
      for (const sp of p.subpartitions ?? []) {
        const n = /^SYS_SUBP(\d+)$/.exec(sp.name)?.[1];
        if (n) highest = Math.max(highest, Number(n));
      }
    };
    for (const table of [...this.storage.getAllTables(), meta]) for (const p of table.partitioning?.partitions ?? []) visit(p);
    if (building) visit(building);
    return `SYS_SUBP${highest + 1}`;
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

  targetMatcher(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined, subpartition?: string): ((row: StorageRow) => boolean) | null {
    if (subpartition !== undefined) {
      if (!meta.partitioning?.subpartitioning) fail(ORACLE_ERRORS.ORA_14251);
      const found = this.findSubpartition(meta, subpartition);
      return row => locatePartition(meta, row) === found.partition && locateSubpartition(meta, row, found.partition) === found.sub;
    }
    if (name === undefined && forExprs === undefined) return null;
    if (!meta.partitioning) fail(ORACLE_ERRORS.ORA_02149);
    const index = this.resolve(meta, name, forExprs);
    return row => locatePartition(meta, row) === index;
  }

  private findSubpartition(meta: TableMeta, name: string): { partition: number; sub: number } {
    const parts = meta.partitioning?.partitions ?? [];
    for (let i = 0; i < parts.length; i++) {
      const sub = (parts[i].subpartitions ?? []).findIndex(s => s.name.toUpperCase() === name.toUpperCase());
      if (sub >= 0) return { partition: i, sub };
    }
    return fail(ORACLE_ERRORS.ORA_14251);
  }

  private removeSubpartitionRows(meta: TableMeta, schema: string, table: string, at: { partition: number; sub: number }): void {
    this.storage.rewriteRows(schema, table, rows => {
      const kept = rows.filter(row => !(locatePartition(meta, row) === at.partition && locateSubpartition(meta, row, at.partition) === at.sub));
      replaceContents(rows, kept);
    });
  }

  truncateSubpartitions(meta: TableMeta, schema: string, table: string, names: readonly string[]): void {
    this.requirePartitioned(meta);
    for (const name of names) this.removeSubpartitionRows(meta, schema, table, this.findSubpartition(meta, name));
  }

  dropSubpartitions(meta: TableMeta, schema: string, table: string, names: readonly string[]): void {
    this.requirePartitioned(meta);
    if (meta.partitioning!.subpartitioning?.type === 'HASH') fail(ORACLE_ERRORS.ORA_14206);
    for (const name of names) {
      const at = this.findSubpartition(meta, name);
      const owner = meta.partitioning!.partitions[at.partition];
      if (owner.subpartitions!.length === 1) fail(ORACLE_ERRORS.ORA_14083);
      this.removeSubpartitionRows(meta, schema, table, at);
      owner.subpartitions!.splice(at.sub, 1);
    }
  }

  renameSubpartition(meta: TableMeta, oldName: string, newName: string): void {
    this.requirePartitioned(meta);
    const at = this.findSubpartition(meta, oldName);
    const clash = meta.partitioning!.partitions.some(p => (p.subpartitions ?? []).some(s => s.name.toUpperCase() === newName.toUpperCase()));
    if (clash) fail(ORACLE_ERRORS.ORA_14082);
    meta.partitioning!.partitions[at.partition].subpartitions![at.sub].name = newName.toUpperCase();
  }

  requireInTarget(row: StorageRow, target: (row: StorageRow) => boolean): void {
    if (!target(row)) {
      fail(ORACLE_ERRORS.ORA_14401);
    }
  }

  private indexOf(meta: TableMeta, name: string): number {
    const found = meta.partitioning!.partitions.findIndex(p => p.name.toUpperCase() === name.toUpperCase());
    if (found < 0) fail(ORACLE_ERRORS.ORA_02149);
    return found;
  }

  private nextSystemName(building?: TableMeta, alreadyTaken = 0): string {
    let highest = 0;
    for (const table of [...this.storage.getAllTables(), ...(building ? [building] : [])]) {
      for (const p of table.partitioning?.partitions ?? []) {
        const n = /^SYS_P(\d+)$/.exec(p.name)?.[1];
        if (n) highest = Math.max(highest, Number(n));
      }
    }
    return `SYS_P${highest + alreadyTaken + 1}`;
  }

  private requireFreeName(meta: TableMeta, name: string, except?: string): void {
    const clash = meta.partitioning!.partitions.some(p => p.name.toUpperCase() === name.toUpperCase() && p.name.toUpperCase() !== except?.toUpperCase());
    if (clash) fail(ORACLE_ERRORS.ORA_14013);
  }

  initialise(meta: TableMeta): void {
    const partitioning = meta.partitioning;
    if (!partitioning) return;
    this.describeTemplate(meta);
    for (const column of partitioning.columns) {
      if (!meta.columns.some(candidate => candidate.name.toUpperCase() === column.toUpperCase())) fail(ORACLE_ERRORS.ORA_14030);
    }
    if (partitioning.type === 'HASH') {
      if (partitioning.partitions.length === 0 && partitioning.hashPartitionCount !== undefined && partitioning.hashPartitionCount < 1) fail(ORACLE_ERRORS.ORA_14152);
      const wanted = partitioning.partitions.length > 0 ? partitioning.partitions.length : (partitioning.hashPartitionCount ?? 1);
      const named = partitioning.partitions;
      partitioning.partitions = [];
      for (let i = 0; i < wanted; i++) {
        partitioning.partitions.push({ name: named[i]?.name ?? this.nextSystemName(meta), tablespace: named[i]?.tablespace, bounds: [], subpartitions: named[i]?.subpartitions, requestedSubpartitions: named[i]?.requestedSubpartitions });
      }
      for (const partition of partitioning.partitions) this.describe(meta, partition);
      return;
    }
    let previous: PartitionBound[] | null = null;
    let previousName = '';
    for (const partition of partitioning.partitions) {
      if (partitioning.type === 'RANGE' && previous && partition.bounds && compareBounds(partition.bounds, previous) <= 0) {
        fail(ORACLE_ERRORS.ORA_14037, previousName);
      }
      previous = partition.bounds ?? null;
      previousName = partition.name;
      this.describe(meta, partition);
    }
  }

  routeInsert(meta: TableMeta, row: StorageRow): void {
    const partitioning = meta.partitioning;
    if (!partitioning) return;
    const located = locatePartition(meta, row);
    if (located >= 0) {
      if (partitioning.subpartitioning) {
        const locatedSub = locateSubpartition(meta, row, located);
        if (locatedSub < 0) fail(ORACLE_ERRORS.ORA_14400);
        partitioning.partitions[located].subpartitions![locatedSub].segmentCreated = true;
      }
      partitioning.partitions[located].segmentCreated = true;
      return;
    }
    const bound = isIntervalPartitioned(meta) ? intervalBoundFor(meta, row) : null;
    if (bound !== null) {
      const created: PartitionMeta = { name: this.nextSystemName(meta), bounds: [bound], interval: true, segmentCreated: true, tablespace: meta.tablespace };
      this.describe(meta, created);
      const parts = partitioning.partitions;
      let at = parts.length;
      while (at > 0 && parts[at - 1].interval && compareBounds(parts[at - 1].bounds ?? [], [bound]) > 0) at--;
      parts.splice(at, 0, created);
      return;
    }
    if (isIntervalPartitioned(meta)) fail(ORACLE_ERRORS.ORA_14300);
    fail(ORACLE_ERRORS.ORA_14400);
  }

  routeUpdate(meta: TableMeta, oldRow: StorageRow, newRow: StorageRow): void {
    if (!meta.partitioning) return;
    const before = locatePartition(meta, oldRow);
    const keyChanged = keyOf(meta, oldRow).some((value, i) => compareValues(value, keyOf(meta, newRow)[i]) !== 0)
      || subpartitionKeyOf(meta, oldRow).some((value, i) => compareValues(value, subpartitionKeyOf(meta, newRow)[i]) !== 0);
    if (!keyChanged) return;
    if (meta.rowMovement !== true) {
      const target = locatePartition(meta, newRow);
      const lands = target >= 0 ? target !== before : isIntervalPartitioned(meta) && intervalBoundFor(meta, newRow) !== null;
      if (lands) fail(ORACLE_ERRORS.ORA_14402);
    }
    this.routeInsert(meta, newRow);
    const after = locatePartition(meta, newRow);
    const moved = after !== before || locateSubpartition(meta, newRow, after) !== locateSubpartition(meta, oldRow, before);
    if (moved && meta.rowMovement !== true) fail(ORACLE_ERRORS.ORA_14402);
  }

  rowsOf(meta: TableMeta, schema: string, table: string, index: number): StorageRow[] {
    return this.storage.getRows(schema, table).filter(row => locatePartition(meta, row) === index);
  }

  private removeRows(meta: TableMeta, schema: string, table: string, index: number): void {
    this.storage.rewriteRows(schema, table, rows => {
      const kept = rows.filter(row => locatePartition(meta, row) !== index);
      replaceContents(rows, kept);
    });
  }

  exchangePartition(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined, other: TableMeta, validation: boolean, indexesDiffer: boolean): PartitionMeta {
    this.requirePartitioned(meta);
    const index = this.resolve(meta, name, forExprs);
    const partition = meta.partitioning!.partitions[index];
    const composite = meta.partitioning!.subpartitioning === undefined ? null : compositeRefusal(meta, partition, other);
    if (composite !== null) fail(composite);
    if (meta.partitioning!.subpartitioning === undefined && other.partitioning) fail(ORACLE_ERRORS.ORA_14095);
    this.exchangeRows(meta, other, row => locatePartition(meta, row) === index, validation, indexesDiffer, PARTITION_REFUSALS);
    partition.segmentCreated = true;
    return partition;
  }

  exchangeSubpartition(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined, other: TableMeta, validation: boolean, indexesDiffer: boolean): PartitionMeta {
    this.requirePartitioned(meta);
    if (!meta.partitioning!.subpartitioning) fail(ORACLE_ERRORS.ORA_14253);
    const at = name === undefined ? this.subpartitionFor(meta, forExprs ?? []) : this.findSubpartition(meta, name);
    if (other.partitioning) fail(ORACLE_ERRORS.ORA_14276);
    this.exchangeRows(meta, other, row => locatePartition(meta, row) === at.partition && locateSubpartition(meta, row, at.partition) === at.sub, validation, indexesDiffer, SUBPARTITION_REFUSALS);
    const partition = meta.partitioning!.partitions[at.partition];
    partition.segmentCreated = true;
    partition.subpartitions![at.sub].segmentCreated = true;
    return partition.subpartitions![at.sub];
  }

  private subpartitionFor(meta: TableMeta, keys: readonly Expression[]): { partition: number; sub: number } {
    const values = this.evaluateBounds(keys);
    const row: StorageRow = meta.columns.map(() => null);
    [...meta.partitioning!.columns, ...meta.partitioning!.subpartitioning!.columns].forEach((column, position) => {
      const at = meta.columns.findIndex(candidate => candidate.name.toUpperCase() === column.toUpperCase());
      if (at >= 0) row[at] = (values[position] ?? null) as CellValue;
    });
    const partition = locatePartition(meta, row);
    const sub = partition < 0 ? -1 : locateSubpartition(meta, row, partition);
    if (sub < 0) fail(ORACLE_ERRORS.ORA_14702);
    return { partition, sub };
  }

  private exchangeRows(meta: TableMeta, other: TableMeta, belongs: (row: StorageRow) => boolean, validation: boolean, indexesDiffer: boolean, refusals: ExchangeRefusals): void {
    const incoming = this.storage.getRows(other.schema, other.name).map(row => [...row] as StorageRow);
    const outgoing = this.storage.getRows(meta.schema, meta.name).filter(belongs).map(row => [...row] as StorageRow);
    const refusal = exchangeRefusal(meta, other, { partition: outgoing.length > 0, table: incoming.length > 0 }, indexesDiffer, refusals);
    if (refusal !== null) fail(refusal.template, ...refusal.values);
    if (validation && !incoming.every(belongs)) fail(refusals.rows);
    this.storage.rewriteRows(meta.schema, meta.name, rows => replaceContents(rows, rows.filter(row => !belongs(row)).concat(incoming)));
    this.storage.rewriteRows(other.schema, other.name, rows => replaceContents(rows, outgoing));
  }

  coalescePartition(meta: TableMeta): void {
    this.requirePartitioned(meta);
    const partitioning = meta.partitioning!;
    if (partitioning.type !== 'HASH') fail(ORACLE_ERRORS.ORA_14259);
    if (partitioning.partitions.length === 1) fail(ORACLE_ERRORS.ORA_14285);
    partitioning.partitions.pop();
  }

  addPartition(meta: TableMeta, name: string | undefined, boundExprs: readonly Expression[] | undefined, tablespace?: string): void {
    this.requirePartitioned(meta);
    const partitioning = meta.partitioning!;
    if (isIntervalPartitioned(meta)) fail(ORACLE_ERRORS.ORA_14760);
    if (partitioning.type === 'HASH' && boundExprs !== undefined) fail(ORACLE_ERRORS.ORA_14261);
    if (partitioning.type !== 'HASH' && boundExprs === undefined) fail(ORACLE_ERRORS.ORA_14018);
    if (partitioning.type === 'LIST' && partitioning.partitions.some(p => (p.bounds ?? []).some(isDefaultBound))) fail(ORACLE_ERRORS.ORA_14323);
    const partitionName = (name ?? this.nextSystemName(meta)).toUpperCase();
    this.requireFreeName(meta, partitionName);
    const bounds = this.evaluateBounds(boundExprs ?? []);
    if (partitioning.type === 'RANGE') {
      const last = partitioning.partitions[partitioning.partitions.length - 1];
      if (last?.bounds && compareBounds(bounds, last.bounds) <= 0) fail(ORACLE_ERRORS.ORA_14074);
    } else if (partitioning.type === 'LIST') {
      for (const existing of partitioning.partitions) {
        for (const value of bounds) {
          if ((existing.bounds ?? []).some(b => (isDefaultBound(b) && isDefaultBound(value)) || (!isDefaultBound(b) && !isDefaultBound(value) && compareValues(b as CellValue, value as CellValue) === 0))) {
            fail(ORACLE_ERRORS.ORA_14312, renderKey(value as CellValue), existing.name);
          }
        }
      }
    }
    const created: PartitionMeta = { name: partitionName, bounds, tablespace: tablespace?.toUpperCase() ?? meta.tablespace };
    this.describe(meta, created);
    partitioning.partitions.push(created);
  }

  dropPartitions(meta: TableMeta, schema: string, table: string, names: readonly string[], forExprs?: readonly Expression[]): boolean {
    this.requirePartitioned(meta);
    let heldRows = false;
    const partitioning = meta.partitioning!;
    for (const name of forExprs ? [undefined] : names) {
      const index = this.resolve(meta, name, forExprs);
      if (partitioning.partitions.length === 1) fail(ORACLE_ERRORS.ORA_14083);
      heldRows ||= this.rowsOf(meta, schema, table, index).length > 0;
      this.removeRows(meta, schema, table, index);
      partitioning.partitions.splice(index, 1);
    }
    return heldRows;
  }

  truncatePartitions(meta: TableMeta, schema: string, table: string, names: readonly string[], forExprs?: readonly Expression[]): TruncatedPartitions {
    this.requirePartitioned(meta);
    const partitions = (forExprs ? [undefined] : names).map(name => this.partitionAt(meta, name, forExprs));
    const heldRows = partitions.some(partition => this.holdsRows(meta, schema, table, partition));
    for (const partition of partitions) {
      this.removeRows(meta, schema, table, meta.partitioning!.partitions.indexOf(partition));
      delete partition.heldExtents;
    }
    return { names: partitions.map(partition => partition.name), heldRows };
  }

  renamePartition(meta: TableMeta, oldName: string | undefined, forExprs: readonly Expression[] | undefined, newName: string): { before: string; after: string } {
    this.requirePartitioned(meta);
    const index = this.resolve(meta, oldName, forExprs);
    if (meta.partitioning!.partitions.some((p, i) => i !== index && p.name.toUpperCase() === newName.toUpperCase())) fail(ORACLE_ERRORS.ORA_14082);
    const before = meta.partitioning!.partitions[index].name;
    meta.partitioning!.partitions[index].name = newName.toUpperCase();
    return { before, after: newName.toUpperCase() };
  }

  movePartition(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined, tablespace?: string): PartitionMeta {
    this.requirePartitioned(meta);
    const partition = this.partitionAt(meta, name, forExprs);
    if (tablespace) partition.tablespace = tablespace.toUpperCase();
    delete partition.heldExtents;
    return partition;
  }

  partitionAt(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined): PartitionMeta {
    if (!meta.partitioning) fail(ORACLE_ERRORS.ORA_02149);
    return meta.partitioning.partitions[this.resolve(meta, name, forExprs)];
  }

  holdsRows(meta: TableMeta, schema: string, table: string, partition: PartitionMeta): boolean {
    return this.rowsOf(meta, schema, table, meta.partitioning!.partitions.indexOf(partition)).length > 0;
  }

  splitPartition(meta: TableMeta, name: string | undefined, forExprs: readonly Expression[] | undefined, boundExprs: readonly Expression[], into: readonly { name?: string; tablespace?: string }[]): PartitionSplit {
    this.requirePartitioned(meta);
    const partitioning = meta.partitioning!;
    const index = this.resolve(meta, name, forExprs);
    const original = partitioning.partitions[index];
    const cut = this.evaluateBounds(boundExprs);
    const first = (into[0]?.name ?? this.nextSystemName(meta)).toUpperCase();
    const second = (into[1]?.name ?? this.nextSystemName(meta, into[0]?.name === undefined ? 1 : 0)).toUpperCase();
    let low: PartitionMeta;
    let high: PartitionMeta;
    if (partitioning.type === 'RANGE') {
      const lower = index > 0 ? partitioning.partitions[index - 1].bounds ?? [] : null;
      if ((lower && compareBounds(cut, lower) <= 0) || compareBounds(cut, original.bounds ?? []) >= 0) fail(ORACLE_ERRORS.ORA_14080);
      low = { name: first, bounds: cut, tablespace: into[0]?.tablespace?.toUpperCase() ?? original.tablespace };
      high = { name: second, bounds: original.bounds, tablespace: into[1]?.tablespace?.toUpperCase() ?? original.tablespace };
    } else if (partitioning.type === 'LIST') {
      const own = original.bounds ?? [];
      this.requireSplitValues(meta, original, cut);
      low = { name: first, bounds: cut, tablespace: into[0]?.tablespace?.toUpperCase() ?? original.tablespace };
      high = {
        name: second,
        bounds: own.filter(b => !cut.some(value => !isDefaultBound(b) && !isDefaultBound(value) && compareValues(b as CellValue, value as CellValue) === 0)),
        tablespace: into[1]?.tablespace?.toUpperCase() ?? original.tablespace,
      };
    } else {
      fail(ORACLE_ERRORS.ORA_14080);
    }
    for (const candidate of [first, second]) this.requireFreeName(meta, candidate, original.name);
    if (first === second) fail(ORACLE_ERRORS.ORA_14013);
    this.describe(meta, low);
    this.describe(meta, high);
    partitioning.partitions.splice(index, 1, low, high);
    return { original: original.name, parts: [low, high] };
  }

  private requireSplitValues(meta: TableMeta, original: PartitionMeta, cut: readonly PartitionBound[]): void {
    const own = original.bounds ?? [];
    if (cut.some(isDefaultBound)) fail(ORACLE_ERRORS.ORA_14320);
    const holds = (partition: PartitionMeta, value: PartitionBound): boolean => (partition.bounds ?? []).some(bound => !isDefaultBound(bound) && compareValues(bound as CellValue, value as CellValue) === 0);
    const byDefault = own.some(isDefaultBound);
    if (!byDefault && cut.length >= own.length) fail(ORACLE_ERRORS.ORA_14314);
    const foreign = cut.find(value => (byDefault ? meta.partitioning!.partitions.some(partition => holds(partition, value)) : !holds(original, value)));
    if (foreign !== undefined) fail(ORACLE_ERRORS.ORA_14313, renderKey(foreign as CellValue), original.name);
  }

  private requireAscendingNeighbours(partitions: readonly PartitionMeta[], written: readonly PartitionMeta[], reused: PartitionMeta | undefined): void {
    const positions = written.map(partition => partitions.indexOf(partition));
    const sorted = [...positions].sort((a, b) => a - b);
    if (sorted.some((position, i) => i > 0 && position !== sorted[i - 1] + 1)) fail(ORACLE_ERRORS.ORA_14274);
    if (positions.some((position, i) => position !== sorted[i])) fail(ORACLE_ERRORS.ORA_14273);
    if (reused !== undefined && reused !== written[written.length - 1]) fail(ORACLE_ERRORS.ORA_14275);
  }

  mergePartitions(meta: TableMeta, names: readonly string[], into: { name?: string; tablespace?: string }): PartitionMerge {
    this.requirePartitioned(meta);
    const partitioning = meta.partitioning!;
    const written = names.map(name => partitioning.partitions[this.indexOf(meta, name)]);
    if (new Set(written).size !== written.length) fail(ORACLE_ERRORS.ORA_14315);
    const target = (into.name ?? this.nextSystemName(meta)).toUpperCase();
    const reused = written.find(partition => partition.name.toUpperCase() === target);
    if (partitioning.type === 'RANGE') this.requireAscendingNeighbours(partitioning.partitions, written, reused);
    if (reused === undefined) this.requireFreeName(meta, target);
    const place = reused ?? written[written.length - 1];
    const bounds = partitioning.type === 'LIST' ? mergedListBounds([...written.filter(partition => partition !== place || reused === undefined), ...(reused === undefined ? [] : [reused])]) : place.bounds;
    const created: PartitionMeta = { name: target, bounds, tablespace: into.tablespace?.toUpperCase() ?? written[0].tablespace };
    this.describe(meta, created);
    partitioning.partitions = partitioning.partitions.flatMap(partition => (partition === place ? [created] : written.includes(partition) ? [] : [partition]));
    return { originals: written.map(partition => partition.name), merged: created };
  }
}
