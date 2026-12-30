import { largestOf } from '@/lib/longLists';
import type { IndexMeta, StorageRow } from '../../engine/storage/BaseStorage';
import type { TableMeta } from '../../engine/storage/BaseStorage';
import { allocateExtents, storedValueLength } from '../storage/BlockModel';

const LEAF_BLOCK_BYTES = 7996;
const BRANCH_BLOCK_BYTES = 8028;
const LEAF_ENTRY_OVERHEAD = 11;
const BRANCH_ENTRY_BYTES = 13;

export interface IndexValidation {
  readonly name: string;
  readonly height: number;
  readonly blocks: number;
  readonly leafRows: number;
  readonly leafBlocks: number;
  readonly leafRowsLength: number;
  readonly branchRows: number;
  readonly branchBlocks: number;
  readonly branchRowsLength: number;
  readonly distinctKeys: number;
  readonly mostRepeatedKey: number;
  readonly btreeSpace: number;
  readonly usedSpace: number;
  readonly percentUsed: number;
  readonly rowsPerKey: number;
  readonly blockGetsPerAccess: number;
}

export function validateIndex(idx: IndexMeta, meta: TableMeta, rows: readonly StorageRow[]): IndexValidation {
  const positions = idx.columns.map(name => meta.columns.findIndex(column => column.name.toUpperCase() === name.toUpperCase()));
  const keyCounts = new Map<string, number>();
  let leafRowsLength = 0;
  let indexedRows = 0;
  for (const row of rows) {
    const values = positions.map(at => (at >= 0 ? row[at] : null));
    if (values.every(value => value === null || value === undefined)) continue;
    indexedRows++;
    leafRowsLength += values.reduce<number>((sum, value, at) => sum + storedValueLength(value, positions[at] >= 0 ? meta.columns[positions[at]].dataType.name : ''), LEAF_ENTRY_OVERHEAD);
    const key = values.map(value => String(value ?? '')).join('\u0000');
    keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
  }
  const leafBlocks = Math.max(1, Math.ceil(leafRowsLength / LEAF_BLOCK_BYTES));
  const branchRows = leafBlocks - 1;
  const branchBlocks = branchRows > 0 ? 1 : 0;
  const branchRowsLength = branchRows * BRANCH_ENTRY_BYTES;
  const height = branchBlocks > 0 ? 2 : 1;
  const btreeSpace = leafBlocks * LEAF_BLOCK_BYTES + branchBlocks * BRANCH_BLOCK_BYTES;
  const usedSpace = leafRowsLength + branchRowsLength;
  const distinctKeys = keyCounts.size;
  const rowsPerKey = distinctKeys === 0 ? 0 : indexedRows / distinctKeys;
  return {
    name: idx.name,
    height,
    blocks: allocateExtents(leafBlocks + branchBlocks + 1).reduce((sum, extent) => sum + extent, 0),
    leafRows: indexedRows,
    leafBlocks,
    leafRowsLength,
    branchRows,
    branchBlocks,
    branchRowsLength,
    distinctKeys,
    mostRepeatedKey: largestOf(keyCounts.values(), 0),
    btreeSpace,
    usedSpace,
    percentUsed: Math.ceil((usedSpace / btreeSpace) * 100),
    rowsPerKey,
    blockGetsPerAccess: rowsPerKey / 2 + height + 0.5,
  };
}
