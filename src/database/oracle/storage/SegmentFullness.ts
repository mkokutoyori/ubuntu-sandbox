import type { IndexMeta, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import { indexLeafBlocks, managementBlocks, manualHighWater, storedValueLength } from './BlockModel';
import { rowsPerDataBlock, rowsPerBlockOf } from './RowLocator';
import { isManuallyManaged, keyLengthOf, segmentExtents, tableSegments, type SegmentDescription } from './SegmentCatalog';
import { indexPartitionOf } from '../partitioning/IndexPartitions';
import { locatePartition } from '../partitioning/PartitionRouter';

const USABLE_BLOCK_BYTES = 8096;
const FORMATTED_TOGETHER = 32;
const FORMATTED_BY_PIECES = 128;
const QUARTERS = 4;
const PERCENT_USED = 0.4;
const FILL_OF_A_LOADED_BLOCK = 0.9;
const ROW_HEADER_BYTES = 3;
const ROW_DIRECTORY_BYTES = 2;
const LEAST_ROW_BYTES = 11;
const LONGEST_SHORT_VALUE = 250;
const INDEX_ENTRY_BYTES = 11;

export interface BlockOccupancy {
  readonly rowsInBlocks: readonly number[];
  readonly rowBytes: number;
  readonly originalRows: (block: number) => number;
  readonly loadedDirectly: boolean;
}

export interface SegmentSpace {
  readonly totalBlocks: number;
  readonly unusedBlocks: number;
  readonly lastExtent: { readonly fileId: number; readonly blockId: number };
  readonly lastUsedBlock: number;
  readonly unformatted: number;
  readonly fromFullestToEmptiest: readonly [number, number, number, number];
  readonly full: number;
  readonly occupancy: BlockOccupancy;
  readonly onFreeList: number | null;
}

const NO_BLOCK: BlockOccupancy = { rowsInBlocks: [], rowBytes: 0, originalRows: () => 0, loadedDirectly: false };

export const WITHOUT_SEGMENT: SegmentSpace = {
  totalBlocks: 0, unusedBlocks: 0, lastExtent: { fileId: 0, blockId: 0 }, lastUsedBlock: 0, unformatted: 0, fromFullestToEmptiest: [0, 0, 0, 0], full: 0, occupancy: NO_BLOCK, onFreeList: null,
};

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

function valueBytes(value: unknown, typeName: string): number {
  if (value === null || value === undefined) return 1;
  return storedValueLength(value, typeName) + (typeof value === 'string' && value.length > LONGEST_SHORT_VALUE ? 2 : 0);
}

function averageRowBytes(meta: TableMeta, rows: readonly StorageRow[]): number {
  if (rows.length === 0) return USABLE_BLOCK_BYTES * FILL_OF_A_LOADED_BLOCK / rowsPerBlockOf(meta);
  const total = rows.reduce((bytes, row) => bytes + Math.max(LEAST_ROW_BYTES, ROW_HEADER_BYTES + ROW_DIRECTORY_BYTES
    + meta.columns.reduce((length, column, at) => length + valueBytes(row[at], column.dataType.name), 0)), 0);
  return total / rows.length;
}

function emptinessOf(rows: number, rowBytes: number): number {
  return QUARTERS - 1 - Math.min(QUARTERS - 1, Math.floor(rows * rowBytes / USABLE_BLOCK_BYTES * QUARTERS));
}

function evenly(count: number, blocks: number): number[] {
  return Array.from({ length: blocks }, (_, block) => Math.floor(count * (block + 1) / blocks) - Math.floor(count * block / blocks));
}

function packed(count: number, perBlock: number): number[] {
  return Array.from({ length: Math.ceil(count / perBlock) }, (_, block) => Math.min(perBlock, count - block * perBlock));
}

function occupiedByTable(storage: OracleStorage, meta: TableMeta): BlockOccupancy {
  const rows = storage.getRows(meta.schema, meta.name);
  const perBlock = rowsPerBlockOf(meta);
  const peak = Math.max(meta.peakRowCount ?? 0, rows.length);
  const blocks = Math.ceil(peak / perBlock);
  const loadedDirectly = meta.directlyLoadedRows === peak;
  return {
    rowsInBlocks: rowsPerDataBlock(storage, meta, blocks), rowBytes: averageRowBytes(meta, rows), loadedDirectly,
    originalRows: block => Math.min(perBlock, peak - block * perBlock),
  };
}

function occupiedByPartition(storage: OracleStorage, meta: TableMeta, partition: string): BlockOccupancy {
  const position = meta.partitioning!.partitions.findIndex(({ name }) => name === partition);
  const rows = storage.getRows(meta.schema, meta.name).filter(row => locatePartition(meta, row) === position);
  const rowsInBlocks = packed(rows.length, rowsPerBlockOf(meta));
  return { rowsInBlocks, rowBytes: averageRowBytes(meta, rows), originalRows: block => rowsInBlocks[block], loadedDirectly: false };
}

function occupiedByIndex(storage: OracleStorage, meta: TableMeta, index: IndexMeta, partition: string | undefined): BlockOccupancy {
  const position = meta.partitioning?.partitions.findIndex(candidate => indexPartitionOf(index, candidate).name === partition) ?? -1;
  const rows = storage.getRows(meta.schema, meta.name).filter(row => partition === undefined || locatePartition(meta, row) === position);
  const peak = partition === undefined ? Math.max(meta.peakRowCount ?? 0, rows.length) : rows.length;
  const keyLength = keyLengthOf(meta, rows, index.columns);
  const leaves = peak === 0 ? 0 : indexLeafBlocks(peak, keyLength);
  const rowsInBlocks = evenly(rows.length, leaves);
  return { rowsInBlocks, rowBytes: keyLength + INDEX_ENTRY_BYTES, originalRows: () => Math.ceil(peak / Math.max(1, leaves)), loadedDirectly: (index.builtOverRows ?? 0) >= peak };
}

interface Reach {
  readonly highWater: number;
  readonly formatted: number;
  readonly unformatted: number;
  readonly lastExtent: number;
}

function reachOf(extents: readonly number[], used: number, loadedDirectly: boolean): Reach {
  const capacity = (count: number): number => Math.max(0, sum(extents.slice(0, count)) - managementBlocks(extents.slice(0, count)));
  let held = 1;
  while (held < extents.length && capacity(held) < used) held += 1;
  const overhead = managementBlocks(extents.slice(0, held));
  if (used === 0 || loadedDirectly) return { highWater: overhead + used, formatted: used, unformatted: 0, lastExtent: held - 1 };
  const before = held === 1 ? 0 : capacity(held - 1);
  const inLastExtent = capacity(held) - before;
  const formattedThere = extents[held - 1] < FORMATTED_BY_PIECES ? inLastExtent : Math.min(inLastExtent, Math.ceil((used - before) / FORMATTED_TOGETHER) * FORMATTED_TOGETHER);
  return { highWater: sum(extents.slice(0, held)), formatted: before + formattedThere, unformatted: inLastExtent - formattedThere, lastExtent: held - 1 };
}

function manualReach(extents: readonly number[], data: number, loadedDirectly: boolean): Reach {
  const highWater = 1 + manualHighWater(extents, data, loadedDirectly);
  let lastExtent = 0;
  while (sum(extents.slice(0, lastExtent + 1)) < highWater) lastExtent += 1;
  return { highWater, formatted: highWater - 1, unformatted: 0, lastExtent };
}

function blocksOnFreeList({ rowsInBlocks, rowBytes, originalRows, loadedDirectly }: BlockOccupancy, formatted: number): number {
  const neverLeft = loadedDirectly || rowsInBlocks.length === 0 ? 0 : 1;
  const emptied = rowsInBlocks.slice(0, rowsInBlocks.length - neverLeft).filter((rows, block) => rows < originalRows(block) && rows * rowBytes < USABLE_BLOCK_BYTES * PERCENT_USED).length;
  return emptied + neverLeft + formatted - rowsInBlocks.length;
}

function tableStates({ rowsInBlocks, rowBytes, originalRows, loadedDirectly }: BlockOccupancy, formatted: number): { quarters: [number, number, number, number]; full: number } {
  const quarters: [number, number, number, number] = [0, 0, 0, 0];
  let full = 0;
  rowsInBlocks.forEach((rows, block) => {
    const emptiness = emptinessOf(rows, rowBytes);
    const filledOnce = loadedDirectly || block < rowsInBlocks.length - 1;
    if (filledOnce && emptiness === emptinessOf(originalRows(block), rowBytes)) full += 1;
    else quarters[emptiness] += 1;
  });
  quarters[QUARTERS - 1] += formatted - rowsInBlocks.length;
  return { quarters, full };
}

const branchesAbove = (leaves: number): number => (leaves > 1 ? 1 : 0);

export function spaceOf(storage: OracleStorage, meta: TableMeta, segment: SegmentDescription | undefined, index?: IndexMeta): SegmentSpace {
  if (segment === undefined) return WITHOUT_SEGMENT;
  const occupancy = index !== undefined ? occupiedByIndex(storage, meta, index, segment.partition)
    : segment.partition !== undefined ? occupiedByPartition(storage, meta, segment.partition) : occupiedByTable(storage, meta);
  const filled = occupancy.rowsInBlocks.length + (index === undefined ? 0 : branchesAbove(occupancy.rowsInBlocks.length));
  const builtWhole = occupancy.loadedDirectly || index !== undefined && filled <= 1;
  const spare = index !== undefined && occupancy.loadedDirectly && filled > 1 ? 1 : 0;
  const manual = isManuallyManaged(storage, segment.tablespace);
  const reach = manual ? manualReach(segment.extentBlocks, filled, builtWhole) : reachOf(segment.extentBlocks, filled + spare, builtWhole);
  const placed = segmentExtents(storage).filter(extent => extent.segment.owner === segment.owner && extent.segment.name === segment.name && extent.segment.partition === segment.partition)[reach.lastExtent];
  const { quarters, full } = index === undefined ? tableStates(occupancy, reach.formatted) : { quarters: [0, reach.formatted - filled, 0, 0] as const, full: filled };
  const totalBlocks = sum(segment.extentBlocks);
  return {
    totalBlocks, unusedBlocks: totalBlocks - reach.highWater, lastExtent: { fileId: placed?.fileId ?? 0, blockId: placed?.blockId ?? 0 },
    lastUsedBlock: reach.highWater - sum(segment.extentBlocks.slice(0, reach.lastExtent)), unformatted: reach.unformatted, fromFullestToEmptiest: quarters, full, occupancy,
    onFreeList: manual ? blocksOnFreeList(occupancy, reach.formatted) : null,
  };
}

export function segmentNamed(storage: OracleStorage, meta: TableMeta, name: string, partition: string | undefined): SegmentDescription | undefined {
  return tableSegments(storage, meta).find(segment => segment.name === name && segment.partition === partition);
}
