import type { HeldExtent } from '../../engine/storage/BaseStorage';

const SMALL_EXTENT_BLOCKS = 8;
const MEDIUM_EXTENT_BLOCKS = 128;
const LARGE_EXTENT_BLOCKS = 1024;
const MEDIUM_SEGMENT_BLOCKS = 128;
const LARGE_SEGMENT_BLOCKS = 8192;
const ROUNDED_AWAY_BLOCKS = 1;

export const blocksOf = (extents: readonly { readonly blocks: number }[]): number => extents.reduce((sum, { blocks }) => sum + blocks, 0);

function nextExtentBlocks(segmentBlocks: number): number {
  if (segmentBlocks >= LARGE_SEGMENT_BLOCKS) return LARGE_EXTENT_BLOCKS;
  return segmentBlocks >= MEDIUM_SEGMENT_BLOCKS ? MEDIUM_EXTENT_BLOCKS : SMALL_EXTENT_BLOCKS;
}

export function extentUnit(segmentBlocks: number, wantedBlocks: number, uniformBlocks?: number): number {
  return uniformBlocks ?? Math.max(nextExtentBlocks(segmentBlocks), wantedBlocks > MEDIUM_EXTENT_BLOCKS ? nextExtentBlocks(wantedBlocks) : 0);
}

export function requestedExtents(segmentBlocks: number, wantedBlocks: number, uniformBlocks?: number): number[] {
  const extents: number[] = [];
  let granted = 0;
  do {
    const size = extentUnit(segmentBlocks + granted, wantedBlocks, uniformBlocks);
    extents.push(size);
    granted += size;
  } while (wantedBlocks - granted > ROUNDED_AWAY_BLOCKS);
  return extents;
}

export function extentsHolding(usedBlocks: number, natural: readonly number[], held: readonly HeldExtent[] | undefined, uniformBlocks?: number): HeldExtent[] {
  if (held === undefined) return natural.map(blocks => ({ blocks }));
  const extents = [...held];
  for (let total = blocksOf(held); total < usedBlocks; total = blocksOf(extents)) extents.push({ blocks: extentUnit(total, 0, uniformBlocks) });
  return extents;
}

export function trimmedExtents(extents: readonly HeldExtent[], keptBlocks: number, uniformBlocks?: number): HeldExtent[] {
  const unit = uniformBlocks ?? SMALL_EXTENT_BLOCKS;
  const target = Math.ceil(keptBlocks / unit) * unit;
  const kept: HeldExtent[] = [];
  for (const extent of extents) {
    const missing = target - blocksOf(kept);
    if (kept.length > 0 && missing <= 0) break;
    kept.push(kept.length === 0 ? extent : { ...extent, blocks: Math.min(extent.blocks, missing) });
  }
  return kept;
}
