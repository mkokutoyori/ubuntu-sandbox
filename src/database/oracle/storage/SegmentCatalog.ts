import type { OracleStorage } from '../OracleStorage';
import { allocateExtents, indexSegmentBlocks, storedValueLength, tableHighWaterBlocks } from './BlockModel';

export interface SegmentDescription {
  readonly owner: string;
  readonly name: string;
  readonly type: 'TABLE' | 'INDEX';
  readonly tablespace: string;
  readonly usedBlocks: number;
  readonly extentBlocks: readonly number[];
}

const SAMPLE_ROWS = 500;
const DEFAULT_KEY_LENGTH = 5;

function averageStoredLength(rows: readonly unknown[][], indices: readonly number[], dateColumns: readonly boolean[]): number {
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
    const rows = storage.getRows(meta.schema, meta.name) as unknown[][];
    const dateColumns = meta.columns.map(c => c.dataType.baseType === 'DATE');
    const peak = Math.max(meta.peakRowCount ?? 0, meta.rowCount);
    const rowLength = meta.rowLengthSamples ? Math.round((meta.rowLengthTotal ?? 0) / meta.rowLengthSamples) : averageStoredLength(rows, meta.columns.map((_, i) => i), dateColumns);
    const tableBlocks = tableHighWaterBlocks(peak, rowLength);
    const tablespace = meta.tablespace ?? 'USERS';
    segments.push({ owner: meta.schema, name: meta.name, type: 'TABLE', tablespace, usedBlocks: tableBlocks, extentBlocks: allocateExtents(tableBlocks) });
    for (const index of storage.getIndexes(meta.schema)) {
      if (index.tableName.toUpperCase() !== meta.name.toUpperCase()) continue;
      const keyIndices = index.columns.map(c => meta.columns.findIndex(m => m.name.toUpperCase() === c.toUpperCase())).filter(i => i >= 0);
      const used = indexSegmentBlocks(peak, rows.length > 0 ? averageStoredLength(rows, keyIndices, dateColumns) : DEFAULT_KEY_LENGTH);
      segments.push({ owner: meta.schema, name: index.name, type: 'INDEX', tablespace, usedBlocks: used, extentBlocks: allocateExtents(used) });
    }
  }
  return segments;
}
