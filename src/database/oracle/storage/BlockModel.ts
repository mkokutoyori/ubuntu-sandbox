export const ROWS_PER_BLOCK = 8;

export function blocksOfRows(rowCount: number): number {
  return Math.max(1, Math.ceil(rowCount / ROWS_PER_BLOCK));
}

export const BLOCK_PAYLOAD_BYTES = 7372;
const SMALL_EXTENT_BLOCKS = 8;
const SMALL_EXTENTS = 16;
const MEDIUM_EXTENT_BLOCKS = 128;
const MEDIUM_EXTENTS = 63;
const LARGE_EXTENT_BLOCKS = 1024;
const MIN_TABLE_HIGH_WATER_BLOCKS = 5;
export const ROWS_FOLLOW_HEADER_BLOCKS = 3;
export const SEGMENT_HEADER_OFFSET = 2;

export function storedValueLength(value: unknown, isDate: boolean): number {
  if (value === null || value === undefined) return 0;
  if (value instanceof Date || isDate) return 8;
  if (typeof value === 'number') return Math.ceil(String(Math.abs(value)).replace(/[.\-e+]/g, '').replace(/0+$/, '').length / 2) + 2;
  return String(value).length + 1;
}

export function rowsPerBlock(averageRowLength: number): number {
  return Math.max(1, Math.floor(BLOCK_PAYLOAD_BYTES / (averageRowLength + 9)));
}

export const BLOCK_HEADER_BYTES = 114;
export const ROW_SLOT_BYTES = 1.66;

export function tableDataBlocks(rowCount: number, averageRowLength: number): number {
  return rowCount <= 0 ? 0 : Math.max(1, Math.ceil(rowCount / Math.max(1, Math.floor(BLOCK_PAYLOAD_BYTES / (averageRowLength + 5)))));
}

export function tableHighWaterBlocks(rowCount: number, averageRowLength: number): number {
  if (rowCount <= 0) return MIN_TABLE_HIGH_WATER_BLOCKS;
  return Math.max(MIN_TABLE_HIGH_WATER_BLOCKS, Math.ceil(rowCount / rowsPerBlock(averageRowLength)) + ROWS_FOLLOW_HEADER_BLOCKS);
}

export function indexLeafBlocks(rowCount: number, averageKeyLength: number): number {
  if (rowCount <= 0) return 1;
  return Math.max(1, Math.ceil(rowCount / Math.max(1, Math.floor(BLOCK_PAYLOAD_BYTES / (averageKeyLength + 9)))));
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
