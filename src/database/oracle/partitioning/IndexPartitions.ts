import { indexedTableSchemaOf, type IndexMeta, type IndexPartitionState, type PartitionMeta, type TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';

export interface IndexPartition {
  readonly tablePartition: PartitionMeta;
  readonly name: string;
  readonly tablespace: string | undefined;
  readonly unusable: boolean;
}

export function tableOfIndex(storage: OracleStorage, index: IndexMeta, owner: string): TableMeta | undefined {
  return storage.getTableMeta(indexedTableSchemaOf(index, owner), index.tableName);
}

export function indexPartitions(index: IndexMeta, table: TableMeta | undefined): IndexPartition[] {
  if (!index.local) return [];
  return (table?.partitioning?.partitions ?? []).map(partition => indexPartitionOf(index, partition));
}

export function indexPartitionOf(index: IndexMeta, partition: PartitionMeta): IndexPartition {
  const state = index.partitionStates?.[partition.name];
  return {
    tablePartition: partition, name: state?.name ?? partition.name, tablespace: state?.tablespace ?? index.tablespace ?? partition.tablespace,
    unusable: state?.unusable ?? (index.partitionStates === undefined && index.unusable === true),
  };
}

export function changeIndexPartitions(index: IndexMeta, table: TableMeta, change: Partial<IndexPartitionState>, selected: (partition: IndexPartition) => boolean = () => true): void {
  const partitions = indexPartitions(index, table);
  index.partitionStates = Object.fromEntries(partitions.map(partition => {
    const { name, tablespace, unusable } = partition;
    const current = { ...index.partitionStates?.[partition.tablePartition.name], unusable };
    if (name !== partition.tablePartition.name) current.name = name;
    if (index.partitionStates?.[partition.tablePartition.name]?.tablespace !== undefined) current.tablespace = tablespace;
    return [partition.tablePartition.name, selected(partition) ? { ...current, ...change } : current];
  }));
  index.unusable = indexPartitions(index, table).some(partition => partition.unusable);
}

export function followRenamedPartition(index: IndexMeta, before: string, after: string): void {
  const state = index.partitionStates?.[before];
  if (index.partitionStates === undefined || state === undefined) return;
  delete index.partitionStates[before];
  index.partitionStates[after] = { ...state, name: state.name ?? before };
}

function partitionedStates(index: IndexMeta, table: TableMeta, replaced: readonly string[]): Record<string, IndexPartitionState> {
  const inherited = index.partitionStates === undefined && index.unusable === true;
  const kept = Object.entries(index.partitionStates ?? {}).filter(([name]) => !replaced.includes(name));
  const others = inherited ? table.partitioning!.partitions.filter(partition => !replaced.includes(partition.name)).map(partition => [partition.name, { unusable: true }] as const) : kept;
  return Object.fromEntries(others);
}

function settle(index: IndexMeta, table: TableMeta): void {
  index.unusable = indexPartitions(index, table).some(partition => partition.unusable);
}

export function replaceIndexPartitions(index: IndexMeta, table: TableMeta, replaced: readonly string[], states: ReadonlyMap<string, boolean>): void {
  index.partitionStates = partitionedStates(index, table, replaced);
  for (const [name, unusable] of states) index.partitionStates[name] = { unusable };
  settle(index, table);
}

export function forgetIndexPartitions(index: IndexMeta, table: TableMeta, dropped: readonly string[]): void {
  replaceIndexPartitions(index, table, dropped, new Map());
}

export function sameIndexShape(left: IndexMeta, right: IndexMeta): boolean {
  return left.unique === right.unique && left.bitmap === right.bitmap && left.columns.join(',') === right.columns.join(',');
}
