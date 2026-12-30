import { indexPartitionOf } from '../partitioning/IndexPartitions';
import { indexOwnerOf } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import { allocateExtents, tableExtents, allocatePartitionExtents, expectedColumnLength, tableFootprint, unsegmentedFootprint, type TableFootprint, indexSegmentBlocks, storedValueLength, tableHighWaterBlocks } from './BlockModel';
import { hashBlocksOf } from '../clusters/ClusterRules';
import { parseSize } from '../views/_fileSize';
import type { ClusterMeta, HeldExtent, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { locatePartition, locateSubpartition } from '../partitioning/PartitionRouter';
import type { QuotaRecord } from '../security/types';
import { blocksOf, extentsHolding } from './HeldExtents';
import { placeSegments } from './SegmentAllocation';

export interface SegmentDescription {
  readonly owner: string;
  readonly name: string;
  readonly type: 'TABLE' | 'NESTED TABLE' | 'INDEX' | 'CLUSTER' | 'TABLE PARTITION' | 'TABLE SUBPARTITION' | 'INDEX PARTITION';
  readonly partition?: string;
  readonly tablespace: string;
  readonly usedBlocks: number;
  readonly extentBlocks: readonly number[];
  readonly extentFiles?: readonly (string | undefined)[];
}

const SAMPLE_ROWS = 500;
const DEFAULT_KEY_LENGTH = 5;
const DEFAULT_ROW_LENGTH = 100;
const BITMAP_BLOCKS = 2;

function averageStoredLength(rows: readonly (readonly unknown[])[], indices: readonly number[], typeNames: readonly string[]): number {
  const sample = rows.slice(0, SAMPLE_ROWS);
  if (sample.length === 0) return 0;
  let total = 0;
  for (const row of sample) for (const i of indices) total += storedValueLength(row[i], typeNames[i]);
  return Math.round(total / sample.length);
}

function extentsOf(used: number, natural: readonly number[], held: readonly HeldExtent[] | undefined, uniformBlocks?: number): Pick<SegmentDescription, 'extentBlocks' | 'extentFiles'> {
  if (held === undefined) return { extentBlocks: natural };
  const extents = extentsHolding(used, natural, held, uniformBlocks);
  return { extentBlocks: extents.map(({ blocks }) => blocks), extentFiles: extents.map(({ file }) => file) };
}

export function currentExtents({ extentBlocks, extentFiles }: SegmentDescription): HeldExtent[] {
  return extentBlocks.map((blocks, index) => (extentFiles?.[index] === undefined ? { blocks } : { blocks, file: extentFiles[index] }));
}

export function uniformBlocksOf(storage: OracleStorage, tablespace: string): number | undefined {
  const meta = storage.getTablespace(tablespace);
  return meta === undefined || meta.allocationType !== 'UNIFORM' || meta.type === 'TEMPORARY' ? undefined : Math.max(1, Math.round(meta.initialExtent / meta.blockSize));
}

const hasSegment = (meta: TableMeta): boolean => meta.segmentCreated === true || meta.rowCount > 0 || meta.partitioning?.partitions.some(partition => partition.segmentCreated === true) === true;

export function averageRowLengthOf(meta: { readonly rowLengthSamples?: number; readonly rowLengthTotal?: number }): number {
  return meta.rowLengthSamples ? Math.round((meta.rowLengthTotal ?? 0) / meta.rowLengthSamples) : DEFAULT_ROW_LENGTH;
}

export function highWaterBlocksOf(meta: TableMeta): { readonly table: number; readonly index: number } {
  const peak = Math.max(meta.peakRowCount ?? 0, meta.rowCount);
  return { table: tableHighWaterBlocks(peak, averageRowLengthOf(meta)), index: indexSegmentBlocks(peak, DEFAULT_KEY_LENGTH) };
}

export function estimateTablespaceUsedBytes(storage: OracleStorage, tablespace: string): number {
  const target = tablespace.toUpperCase();
  let blocks = 0;
  for (const meta of storage.getAllTables()) {
    if (!hasSegment(meta)) continue;
    const home = storage.tablespaceOf(meta);
    const peak = Math.max(meta.peakRowCount ?? 0, meta.rowCount);
    const rowLength = averageRowLengthOf(meta);
    if (home === target && meta.partitioning) {
      const populated = meta.partitioning.partitions.filter(p => p.segmentCreated === true).length;
      blocks += populated * allocatePartitionExtents(tableHighWaterBlocks(peak, rowLength)).reduce((sum, b) => sum + b, 0);
      for (const partition of meta.partitioning.partitions) if (partition.heldExtents !== undefined) blocks += Math.max(0, blocksOf(partition.heldExtents) - allocatePartitionExtents(0)[0]);
    } else if (home === target && meta.cluster === undefined) {
      blocks += Math.max(blocksOf(meta.heldExtents ?? []), tableExtents(tableHighWaterBlocks(peak, rowLength), uniformBlocksOf(storage, target)).reduce((sum, b) => sum + b, 0));
    }
    for (const index of storage.getIndexes(meta.schema, meta.name)) {
      if ((index.tablespace?.toUpperCase() ?? home) !== target) continue;
      blocks += Math.max(blocksOf(index.heldExtents ?? []), allocateExtents(indexSegmentBlocks(peak, DEFAULT_KEY_LENGTH), uniformBlocksOf(storage, target)).reduce((sum, b) => sum + b, 0));
    }
  }
  for (const cluster of storage.getAllClusters()) {
    for (const segment of clusterSegments(storage, cluster)) if (segment.tablespace === target) blocks += segment.extentBlocks.reduce((sum, b) => sum + b, 0);
  }
  return blocks * 8192;
}

function keyLengthBeforeDeletion(meta: TableMeta, key: readonly number[]): number {
  if (meta.rowLengthSamples === undefined || meta.rowLengthSamples === 0 || key.length === 0) return DEFAULT_KEY_LENGTH;
  const declared = meta.columns.map(expectedColumnLength);
  const share = key.reduce((sum, position) => sum + declared[position], 0) / declared.reduce((sum, length) => sum + length, 0);
  return Math.max(1, Math.round((meta.rowLengthTotal ?? 0) / meta.rowLengthSamples * share));
}

export function keyLengthOf(meta: TableMeta, rows: readonly StorageRow[], columns: readonly string[]): number {
  const keyIndices = columns.map(c => meta.columns.findIndex(m => m.name.toUpperCase() === c.toUpperCase())).filter(i => i >= 0);
  return rows.length > 0 ? averageStoredLength(rows, keyIndices, meta.columns.map(c => c.dataType.name)) : keyLengthBeforeDeletion(meta, keyIndices);
}

export function segmentBytes(segment: SegmentDescription): number {
  return segment.extentBlocks.reduce((sum, blocks) => sum + blocks, 0) * 8192;
}

export function describeSegments(storage: OracleStorage): SegmentDescription[] {
  return [...storage.getAllTables().flatMap(meta => tableSegments(storage, meta)), ...storage.getAllClusters().flatMap(cluster => clusterSegments(storage, cluster))];
}

export const isManuallyManaged = (storage: OracleStorage, tablespace: string): boolean => storage.getTablespace(tablespace)?.segmentSpaceManagement === 'MANUAL';

export function footprintOf(storage: OracleStorage, meta: TableMeta, peakRows: number, rowLength: number): TableFootprint {
  if (meta.external !== undefined) return unsegmentedFootprint(peakRows, rowLength);
  return tableFootprint(peakRows, rowLength, meta.directlyLoadedRows === peakRows, isManuallyManaged(storage, storage.tablespaceOf(meta)));
}

export function clusterSegments(storage: OracleStorage, cluster: ClusterMeta): SegmentDescription[] {
  const tables = storage.tablesOfCluster(cluster.schema, cluster.name);
  const peaks = tables.map(table => Math.max(table.peakRowCount ?? 0, table.rowCount));
  const peak = peaks.reduce((total, rows) => total + rows, 0);
  const rowLength = peak === 0 ? DEFAULT_ROW_LENGTH : Math.max(1, Math.round(tables.reduce((total, table, position) => total + averageRowLengthOf(table) * peaks[position], 0) / peak));
  const rowBlocks = tableHighWaterBlocks(peak, rowLength);
  const hashBlocks = hashBlocksOf(cluster);
  const overhead = isManuallyManaged(storage, cluster.tablespace) ? 1 : BITMAP_BLOCKS + 1;
  const used = Math.max(rowBlocks, hashBlocks === 0 ? 0 : hashBlocks + overhead);
  const initial = Math.ceil(parseSize(cluster.physical?.initial) / 8192);
  const uniform = uniformBlocksOf(storage, cluster.tablespace);
  const segments: SegmentDescription[] = [{
    owner: cluster.schema, name: cluster.name, type: 'CLUSTER', tablespace: cluster.tablespace, usedBlocks: used,
    ...extentsOf(used, allocateExtents(Math.max(used, initial), uniform), cluster.heldExtents, uniform),
  }];
  const built = storage.clusterIndexOf(cluster.schema, cluster.name);
  if (built !== undefined) {
    const home = built.index.tablespace ?? cluster.tablespace;
    const keys = indexSegmentBlocks(tables.reduce((total, table) => total + table.rowCount, 0), DEFAULT_KEY_LENGTH);
    segments.push({
      owner: built.owner, name: built.index.name, type: 'INDEX', tablespace: home, usedBlocks: keys,
      ...extentsOf(keys, allocateExtents(keys, uniformBlocksOf(storage, home)), built.index.heldExtents, uniformBlocksOf(storage, home)),
    });
  }
  return segments;
}

export function tableSegments(storage: OracleStorage, meta: TableMeta, peak = Math.max(meta.peakRowCount ?? 0, meta.rowCount)): SegmentDescription[] {
  const segments: SegmentDescription[] = [];
  if (meta.temporary === true || !hasSegment(meta)) return segments;
  const rows = storage.getRows(meta.schema, meta.name);
  const typeNames = meta.columns.map(c => c.dataType.name);
  const rowLength = meta.rowLengthSamples ? Math.round((meta.rowLengthTotal ?? 0) / meta.rowLengthSamples) : averageStoredLength(rows, meta.columns.map((_, i) => i), typeNames);
  const tablespace = storage.tablespaceOf(meta);
  const partitions = meta.partitioning?.partitions;
  const perPartition = new Map<number, number>();
  if (partitions) {
    for (const row of rows) {
      const position = locatePartition(meta, row);
      perPartition.set(position, (perPartition.get(position) ?? 0) + 1);
    }
  }
  if (partitions && meta.partitioning?.subpartitioning) {
    const perSub = new Map<string, number>();
    for (const row of rows) {
      const position = locatePartition(meta, row);
      const key = `${position}.${locateSubpartition(meta, row, position)}`;
      perSub.set(key, (perSub.get(key) ?? 0) + 1);
    }
    partitions.forEach((partition, position) => {
      (partition.subpartitions ?? []).forEach((subpartition, subIndex) => {
        const count = perSub.get(`${position}.${subIndex}`) ?? 0;
        if (count === 0 && subpartition.segmentCreated !== true) return;
        const used = tableHighWaterBlocks(count, rowLength);
        segments.push({
          owner: meta.schema, name: meta.name, partition: subpartition.name, type: 'TABLE SUBPARTITION',
          tablespace: subpartition.tablespace ?? partition.tablespace ?? tablespace, usedBlocks: used, ...extentsOf(used, allocatePartitionExtents(used), subpartition.heldExtents),
        });
      });
    });
  } else if (partitions) {
    partitions.forEach((partition, position) => {
      const count = perPartition.get(position) ?? 0;
      if (count === 0 && partition.segmentCreated !== true) return;
      const used = tableHighWaterBlocks(count, rowLength);
      segments.push({
        owner: meta.schema, name: meta.name, partition: partition.name, type: 'TABLE PARTITION',
        tablespace: partition.tablespace ?? tablespace, usedBlocks: used, ...extentsOf(used, allocatePartitionExtents(used), partition.heldExtents),
      });
    });
  } else if (meta.cluster === undefined) {
    const tableBlocks = tableHighWaterBlocks(peak, rowLength);
    segments.push({ owner: meta.schema, name: meta.name, type: meta.nestedIn === undefined ? 'TABLE' : 'NESTED TABLE', tablespace, usedBlocks: tableBlocks, ...extentsOf(tableBlocks, tableExtents(tableBlocks, uniformBlocksOf(storage, tablespace)), meta.heldExtents, uniformBlocksOf(storage, tablespace)) });
  }
  for (const index of storage.getIndexes(meta.schema, meta.name)) {
    const owner = indexOwnerOf(index, meta.schema);
    const keyLength = keyLengthOf(meta, rows, index.columns);
    if (partitions && index.local) {
      partitions.forEach((partition, position) => {
        const count = perPartition.get(position) ?? 0;
        if (count === 0 && partition.segmentCreated !== true) return;
        const used = indexSegmentBlocks(count, keyLength);
        const place = indexPartitionOf(index, partition);
        segments.push({
          owner, name: index.name, partition: place.name, type: 'INDEX PARTITION',
          tablespace: place.tablespace ?? tablespace, usedBlocks: used, ...extentsOf(used, allocateExtents(used), index.partitionStates?.[partition.name]?.heldExtents),
        });
      });
      continue;
    }
    const used = indexSegmentBlocks(peak, keyLength);
    const home = index.tablespace?.toUpperCase() ?? tablespace;
    segments.push({ owner, name: index.name, type: 'INDEX', tablespace: home, usedBlocks: used, ...extentsOf(used, allocateExtents(used, uniformBlocksOf(storage, home)), index.heldExtents, uniformBlocksOf(storage, home)) });
  }
  return segments;
}

export function quotaRows(
  storage: OracleStorage, quotas: readonly QuotaRecord[], recycled: readonly SegmentDescription[],
): { readonly username: string; readonly cells: [string, number, number, number, number, string] }[] {
  const numberOf = (name: string): number => storage.getTablespace(name)?.number ?? 0;
  return [...quotas].sort((a, b) => numberOf(a.tablespace) - numberOf(b.tablespace)).map(quota => {
    const used = quotaBytesUsed(storage, quota.username, quota.tablespace, recycled);
    return {
      username: quota.username,
      cells: [quota.tablespace, used, quota.maxBytes, used / 8192, quota.maxBytes < 0 ? quota.maxBytes : quota.maxBytes / 8192, 'NO'],
    };
  });
}

export function quotaBytesUsed(storage: OracleStorage, owner: string, tablespace: string, recycled: readonly SegmentDescription[] = []): number {
  const ownerName = owner.toUpperCase();
  const tablespaceName = tablespace.toUpperCase();
  const indexedElsewhere = new Set(storage.getIndexes(ownerName).filter(index => index.tableSchema !== undefined).map(index => `${index.tableSchema}.${index.tableName}`));
  const concerned = (meta: TableMeta): boolean => meta.schema.toUpperCase() === ownerName || indexedElsewhere.has(`${meta.schema.toUpperCase()}.${meta.name.toUpperCase()}`);
  return [...storage.getAllTables().filter(concerned).flatMap(meta => tableSegments(storage, meta)), ...recycled]
    .filter(segment => segment.owner.toUpperCase() === ownerName && segment.tablespace.toUpperCase() === tablespaceName)
    .reduce((sum, segment) => sum + segmentBytes(segment), 0);
}

export interface SegmentExtent {
  readonly segment: SegmentDescription;
  readonly extentId: number;
  readonly fileId: number | null;
  readonly blockId: number;
  readonly blocks: number;
}

export function segmentExtents(storage: OracleStorage, segments: readonly SegmentDescription[] = describeSegments(storage)): SegmentExtent[] {
  const placed = placeSegments(storage, segments);
  return segments.flatMap((segment, index) => placed[index].map((extent, extentId) => ({ segment, extentId, ...extent })));
}

export function usedBlocksOf(storage: OracleStorage, owner: string, name: string, kind: 'TABLE' | 'INDEX'): { fileNo: number; block: number }[] {
  const consumed = new Map<SegmentDescription, number>();
  return segmentExtents(storage).filter(({ segment }) => segment.owner === owner && segment.name === name && segment.type.startsWith(kind)).flatMap((extent) => {
    const before = consumed.get(extent.segment) ?? 0;
    consumed.set(extent.segment, before + extent.blocks);
    const length = Math.max(0, Math.min(extent.blocks, extent.segment.usedBlocks - before));
    return extent.fileId === null ? [] : Array.from({ length }, (_, index) => ({ fileNo: extent.fileId!, block: extent.blockId + index }));
  });
}

export function segmentAt(storage: OracleStorage, fileNo: number, block: number): SegmentDescription | undefined {
  return segmentExtents(storage).find((extent) => extent.fileId === fileNo && block >= extent.blockId && block < extent.blockId + extent.blocks)?.segment;
}

export interface SegmentBlocksByKind {
  readonly data: number;
  readonly index: number;
}

export function datafileSegmentBlocks(storage: OracleStorage): Map<number, SegmentBlocksByKind> {
  const byFile = new Map<number, SegmentBlocksByKind>();
  for (const extent of segmentExtents(storage)) {
    if (extent.fileId === null) continue;
    const current = byFile.get(extent.fileId) ?? { data: 0, index: 0 };
    const isIndex = extent.segment.type.startsWith('INDEX');
    byFile.set(extent.fileId, isIndex
      ? { data: current.data, index: current.index + extent.blocks }
      : { data: current.data + extent.blocks, index: current.index });
  }
  return byFile;
}
