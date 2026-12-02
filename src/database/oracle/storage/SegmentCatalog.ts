import type { OracleStorage } from '../OracleStorage';
import { allocateExtents, allocatePartitionExtents, indexSegmentBlocks, storedValueLength, tableHighWaterBlocks } from './BlockModel';
import { locatePartition } from '../partitioning/PartitionRouter';

export interface SegmentDescription {
  readonly owner: string;
  readonly name: string;
  readonly type: 'TABLE' | 'INDEX' | 'TABLE PARTITION' | 'INDEX PARTITION';
  readonly partition?: string;
  readonly tablespace: string;
  readonly usedBlocks: number;
  readonly extentBlocks: readonly number[];
}

const SAMPLE_ROWS = 500;
const DEFAULT_KEY_LENGTH = 5;

function averageStoredLength(rows: readonly (readonly unknown[])[], indices: readonly number[], dateColumns: readonly boolean[]): number {
  const sample = rows.slice(0, SAMPLE_ROWS);
  if (sample.length === 0) return 0;
  let total = 0;
  for (const row of sample) for (const i of indices) total += storedValueLength(row[i], dateColumns[i]);
  return Math.round(total / sample.length);
}

export function describeSegments(storage: OracleStorage): SegmentDescription[] {
  const segments: SegmentDescription[] = [];
  for (const meta of storage.getAllTables()) {
    if (meta.segmentCreated !== true && meta.rowCount === 0) continue;
    const rows = storage.getRows(meta.schema, meta.name);
    const dateColumns = meta.columns.map(c => c.dataType.baseType === 'DATE');
    const peak = Math.max(meta.peakRowCount ?? 0, meta.rowCount);
    const rowLength = meta.rowLengthSamples ? Math.round((meta.rowLengthTotal ?? 0) / meta.rowLengthSamples) : averageStoredLength(rows, meta.columns.map((_, i) => i), dateColumns);
    const tablespace = meta.tablespace ?? 'USERS';
    const partitions = meta.partitioning?.partitions;
    const perPartition = new Map<number, number>();
    if (partitions) {
      for (const row of rows) {
        const position = locatePartition(meta, row);
        perPartition.set(position, (perPartition.get(position) ?? 0) + 1);
      }
    }
    if (partitions) {
      partitions.forEach((partition, position) => {
        const count = perPartition.get(position) ?? 0;
        if (count === 0 && partition.segmentCreated !== true) return;
        const used = tableHighWaterBlocks(count, rowLength);
        segments.push({
          owner: meta.schema, name: meta.name, partition: partition.name, type: 'TABLE PARTITION',
          tablespace: partition.tablespace ?? tablespace, usedBlocks: used, extentBlocks: allocatePartitionExtents(used),
        });
      });
    } else {
      const tableBlocks = tableHighWaterBlocks(peak, rowLength);
      segments.push({ owner: meta.schema, name: meta.name, type: 'TABLE', tablespace, usedBlocks: tableBlocks, extentBlocks: allocateExtents(tableBlocks) });
    }
    for (const index of storage.getIndexes(meta.schema)) {
      if (index.tableName.toUpperCase() !== meta.name.toUpperCase()) continue;
      const keyIndices = index.columns.map(c => meta.columns.findIndex(m => m.name.toUpperCase() === c.toUpperCase())).filter(i => i >= 0);
      const keyLength = rows.length > 0 ? averageStoredLength(rows, keyIndices, dateColumns) : DEFAULT_KEY_LENGTH;
      if (partitions && index.local) {
        partitions.forEach((partition, position) => {
          const count = perPartition.get(position) ?? 0;
          if (count === 0 && partition.segmentCreated !== true) return;
          const used = indexSegmentBlocks(count, keyLength);
          segments.push({
            owner: meta.schema, name: index.name, partition: partition.name, type: 'INDEX PARTITION',
            tablespace: partition.tablespace ?? tablespace, usedBlocks: used, extentBlocks: allocateExtents(used),
          });
        });
        continue;
      }
      const used = indexSegmentBlocks(peak, keyLength);
      segments.push({ owner: meta.schema, name: index.name, type: 'INDEX', tablespace, usedBlocks: used, extentBlocks: allocateExtents(used) });
    }
  }
  return segments;
}
