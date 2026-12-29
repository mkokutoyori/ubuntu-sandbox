import type { TableMeta } from '../../engine/storage/BaseStorage';
import { numberStorageLength } from '../functions/extendedFunctions';

export const ROWS_PER_BLOCK = 8;

export function blocksOfRows(rowCount: number): number {
  return Math.max(1, Math.ceil(rowCount / ROWS_PER_BLOCK));
}

export const BLOCK_PAYLOAD_BYTES = 7372;
export const ROW_OVERHEAD_BYTES = 5;
export const BLOCK_FILL_BYTES = 7272;
const SMALL_EXTENT_BLOCKS = 8;
const SMALL_EXTENTS = 16;
const MEDIUM_EXTENT_BLOCKS = 128;
const MEDIUM_EXTENTS = 63;
const LARGE_EXTENT_BLOCKS = 1024;
const MIN_TABLE_HIGH_WATER_BLOCKS = 5;
export const ROWS_FOLLOW_HEADER_BLOCKS = 3;
export const SEGMENT_HEADER_OFFSET = 2;

const MOMENT_WITHOUT_FRACTION = 7;

export function momentBytes(value: unknown, typeName: string): number | null {
  if (typeName.startsWith('INTERVAL YEAR')) return 5;
  if (typeName.startsWith('INTERVAL DAY')) return 11;
  if (!typeName.startsWith('TIMESTAMP')) return null;
  if (/WITH TIME ZONE|_TZ$/.test(typeName)) return 13;
  return /\.\d*[1-9]/.test(String(value)) ? 11 : MOMENT_WITHOUT_FRACTION;
}

export const DATE_BYTES = 7;

export function storedValueLength(value: unknown, typeName: string): number {
  if (value === null || value === undefined) return 0;
  if (value instanceof Date || typeName === 'DATE') return DATE_BYTES + 1;
  if (typeof value === 'number') return numberStorageLength(value) + 1;
  const moment = momentBytes(value, typeName);
  if (moment !== null) return moment;
  return String(value).length + 1;
}

export function rowsPerBlock(averageRowLength: number): number {
  return Math.max(1, Math.floor(BLOCK_PAYLOAD_BYTES / (averageRowLength + ROW_OVERHEAD_BYTES)));
}

export const BLOCK_HEADER_BYTES = 114;
export const ROW_SLOT_BYTES = 1.66;

export function tableDataBlocks(rowCount: number, averageRowLength: number): number {
  return rowCount <= 0 ? 0 : Math.ceil(rowCount / rowsPerBlock(averageRowLength));
}

export function tableHighWaterBlocks(rowCount: number, averageRowLength: number): number {
  if (rowCount <= 0) return MIN_TABLE_HIGH_WATER_BLOCKS;
  return Math.max(MIN_TABLE_HIGH_WATER_BLOCKS, tableDataBlocks(rowCount, averageRowLength) + ROWS_FOLLOW_HEADER_BLOCKS);
}

const SEGMENT_HEADER_AND_SECOND_LEVEL_MAP = 2;
const SMALL_BLOCKS_PER_SPACE_MAP = 16;
const BLOCKS_PER_SPACE_MAP = 64;

export function managementBlocks(extents: readonly number[]): number {
  const small = extents.filter(size => size < BLOCKS_PER_SPACE_MAP).reduce((sum, size) => sum + size, 0);
  const large = extents.filter(size => size >= BLOCKS_PER_SPACE_MAP).reduce((sum, size) => sum + size, 0);
  return SEGMENT_HEADER_AND_SECOND_LEVEL_MAP + Math.ceil(small / SMALL_BLOCKS_PER_SPACE_MAP) + Math.ceil(large / BLOCKS_PER_SPACE_MAP);
}

export interface TableFootprint {
  readonly empty: number;
  readonly formatted: number;
  readonly filled: number;
}

const blocksIn = (extents: readonly number[]): number => extents.reduce((sum, size) => sum + size, 0);

export function tableExtents(highWaterBlocks: number, uniformBlocks?: number): number[] {
  let extents = allocateExtents(highWaterBlocks, uniformBlocks);
  while (blocksIn(extents) - managementBlocks(extents) < highWaterBlocks - ROWS_FOLLOW_HEADER_BLOCKS) extents = allocateExtents(blocksIn(extents) + 1, uniformBlocks);
  return extents;
}

const RAISED_TOGETHER = 5;

export function manualHighWater(extents: readonly number[], dataBlocks: number, loadedDirectly: boolean): number {
  if (loadedDirectly || dataBlocks <= RAISED_TOGETHER) return dataBlocks;
  let before = 0;
  for (const [position, size] of extents.entries()) {
    const usable = position === 0 ? size - 1 : size;
    if (before + usable >= dataBlocks) return before + Math.min(usable, Math.ceil((dataBlocks - before) / RAISED_TOGETHER) * RAISED_TOGETHER);
    before += usable;
  }
  return Math.max(before, dataBlocks);
}

export function tableFootprint(peakRows: number, averageRowLength: number, loadedDirectly = false, manuallyManaged = false): TableFootprint {
  if (peakRows <= 0) return { empty: 0, formatted: 0, filled: 0 };
  const data = tableDataBlocks(peakRows, averageRowLength);
  const extents = tableExtents(Math.max(MIN_TABLE_HIGH_WATER_BLOCKS, data + ROWS_FOLLOW_HEADER_BLOCKS));
  const segment = blocksIn(extents);
  if (manuallyManaged) {
    const raised = manualHighWater(extents, data, loadedDirectly);
    return { empty: Math.max(0, segment - raised - 1), formatted: raised, filled: data };
  }
  const overhead = managementBlocks(extents);
  const formatted = loadedDirectly ? Math.min(segment, data + overhead) : segment - overhead;
  return { empty: segment - formatted, formatted, filled: extents.length > SMALL_EXTENTS ? Math.min(data, formatted) : formatted };
}

export function unsegmentedFootprint(rows: number, averageRowLength: number): TableFootprint {
  const blocks = tableDataBlocks(rows, averageRowLength);
  return { empty: 0, formatted: blocks, filled: blocks };
}

const INDEX_ENTRY_OVERHEAD = 11;
const LEAF_PAYLOAD_BYTES = 7160;
const ASSUMED_ENTRY_OVERHEAD = 10;
const ASSUMED_COLUMN_OVERHEAD = 2;
const ASSUMED_FILL = 0.9;
const BLOCK_BYTES = 8192;

export function indexLeafBlocks(rowCount: number, averageKeyLength: number): number {
  if (rowCount <= 0) return 1;
  return Math.max(1, Math.ceil(rowCount * (averageKeyLength + INDEX_ENTRY_OVERHEAD) / LEAF_PAYLOAD_BYTES));
}

export function assumedLeafBlocks(rowCount: number, columnLengths: readonly number[]): number {
  const entry = ASSUMED_ENTRY_OVERHEAD + columnLengths.reduce((sum, length) => sum + length + ASSUMED_COLUMN_OVERHEAD, 0);
  return Math.max(1, Math.ceil(rowCount * entry / (BLOCK_BYTES * ASSUMED_FILL)));
}

const COSTED_ENTRY_OVERHEAD = 10;
const LEAST_COSTED_ENTRY = 21;
const COSTED_LEAF_BYTES = 7077;

export const costedIndexBlocks = (rowCount: number, keyLength: number): number =>
  Math.max(1, Math.ceil(rowCount * Math.max(LEAST_COSTED_ENTRY, keyLength + COSTED_ENTRY_OVERHEAD) / COSTED_LEAF_BYTES));

const TABLE_ROW_HEADER = 3;
const SPACE_FOR_ROWS = 8095;

export function assumedTableBlocks(rowCount: number, rowSize: number, percentFree: number): number {
  const available = SPACE_FOR_ROWS - Math.ceil(BLOCK_BYTES * percentFree / 100);
  const row = rowSize + TABLE_ROW_HEADER;
  return row > available ? rowCount * Math.ceil(row / available) : Math.ceil(rowCount / Math.floor(available / row));
}

export function indexSegmentBlocks(rowCount: number, averageKeyLength: number): number {
  return Math.ceil(indexLeafBlocks(rowCount, averageKeyLength) * 1.3) + 4;
}

export function allocatePartitionExtents(usedBlocks: number): number[] {
  return new Array<number>(Math.max(1, Math.ceil(usedBlocks / LARGE_EXTENT_BLOCKS))).fill(LARGE_EXTENT_BLOCKS);
}

export function allocateExtents(usedBlocks: number, uniformBlocks?: number): number[] {
  if (uniformBlocks !== undefined) return new Array<number>(Math.max(1, Math.ceil(usedBlocks / uniformBlocks))).fill(uniformBlocks);
  const extents: number[] = [];
  let capacity = 0;
  while (capacity < Math.max(1, usedBlocks)) {
    const size = extents.length < SMALL_EXTENTS ? SMALL_EXTENT_BLOCKS
      : extents.length < SMALL_EXTENTS + MEDIUM_EXTENTS ? MEDIUM_EXTENT_BLOCKS
        : LARGE_EXTENT_BLOCKS;
    extents.push(size);
    capacity += size;
  }
  return extents;
}

const DECLARED_LENGTHS: Readonly<Record<string, number>> = { NUMBER: 13, DATE: 9, TIMESTAMP: 13, CLOB: 2002, BLOB: 2002, ROWID: 10 };

export function expectedColumnLength(column: TableMeta['columns'][number]): number {
  const { baseType, precision } = column.dataType as { baseType: string; precision?: number };
  const known = DECLARED_LENGTHS[baseType.toUpperCase()];
  if (known !== undefined) return known;
  return /CHAR|RAW/i.test(baseType) ? Math.floor((precision ?? 1) / 2) + 2 : 13;
}
