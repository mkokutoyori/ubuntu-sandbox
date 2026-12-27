import type { OracleStorage } from '../OracleStorage';
import { DEFAULT_BLOCK_SIZE, TABLESPACE_FILE_HEADER_BYTES } from '../views/_fileSize';

export interface AllocatableSegment {
  readonly owner: string;
  readonly name: string;
  readonly type: string;
  readonly partition?: string;
  readonly tablespace: string;
  readonly extentBlocks: readonly number[];
  readonly extentFiles?: readonly (string | undefined)[];
}

export interface PlacedExtent {
  readonly fileId: number | null;
  readonly blockId: number;
  readonly blocks: number;
}

interface Placement {
  readonly tablespace: string;
  readonly extents: PlacedExtent[];
}

interface CandidateFile {
  readonly path: string | null;
  readonly fileId: number | null;
  readonly lastBlock: number;
}

const FIRST_EXTENT_BLOCK = TABLESPACE_FILE_HEADER_BYTES / DEFAULT_BLOCK_SIZE;
const RECYCLED_PREFIX = 'BIN$';
const placements = new WeakMap<OracleStorage, Map<string, Placement>>();

const keyOf = (segment: AllocatableSegment): string => [segment.owner, segment.name, segment.partition ?? '', segment.type].join('\u0000').toUpperCase();

function firstGap(taken: readonly PlacedExtent[], blocks: number): number {
  let candidate = FIRST_EXTENT_BLOCK;
  for (const extent of [...taken].sort((a, b) => a.blockId - b.blockId)) {
    if (extent.blockId - candidate >= blocks) break;
    candidate = Math.max(candidate, extent.blockId + extent.blocks);
  }
  return candidate;
}

function filesOf(storage: OracleStorage): Map<string, CandidateFile[]> {
  const files = new Map<string, CandidateFile[]>();
  for (const file of storage.listDatafiles()) {
    const name = file.tablespace.toUpperCase();
    files.set(name, [...(files.get(name) ?? []), { path: file.path, fileId: file.fileNo, lastBlock: Math.floor(file.sizeBytes / DEFAULT_BLOCK_SIZE) }]);
  }
  return files;
}

export function placeSegments(storage: OracleStorage, segments: readonly AllocatableSegment[]): PlacedExtent[][] {
  const known = placements.get(storage) ?? new Map<string, Placement>();
  placements.set(storage, known);
  const wanted = new Map(segments.map((segment) => [keyOf(segment), segment]));
  const listsRecycled = segments.some((segment) => segment.name.startsWith(RECYCLED_PREFIX));
  for (const [key, placement] of known) {
    const segment = wanted.get(key);
    if (segment === undefined && !listsRecycled && key.includes(RECYCLED_PREFIX)) continue;
    if (segment === undefined || segment.tablespace.toUpperCase() !== placement.tablespace) known.delete(key);
    else keepMatchingExtents(placement, segment);
  }
  const files = filesOf(storage);
  const takenByFile = new Map<number | null, PlacedExtent[]>();
  const takenIn = (fileId: number | null): PlacedExtent[] => {
    const taken = takenByFile.get(fileId) ?? [];
    takenByFile.set(fileId, taken);
    return taken;
  };
  for (const placement of known.values()) for (const extent of placement.extents) takenIn(extent.fileId).push(extent);
  return segments.map((segment) => {
    const tablespace = segment.tablespace.toUpperCase();
    const placement = known.get(keyOf(segment)) ?? { tablespace, extents: [] };
    known.set(keyOf(segment), placement);
    const candidates = files.get(tablespace) ?? [{ path: null, fileId: null, lastBlock: Number.MAX_SAFE_INTEGER }];
    for (const blocks of segment.extentBlocks.slice(placement.extents.length)) {
      const requested = segment.extentFiles?.[placement.extents.length];
      const home = (requested === undefined ? undefined : candidates.find(file => file.path === requested))
        ?? candidates.find((file) => firstGap(takenIn(file.fileId), blocks) + blocks - 1 <= file.lastBlock) ?? candidates[0];
      const extent = { fileId: home.fileId, blockId: firstGap(takenIn(home.fileId), blocks), blocks };
      takenIn(home.fileId).push(extent);
      placement.extents.push(extent);
    }
    return [...placement.extents];
  });
}

function keepMatchingExtents(placement: Placement, segment: AllocatableSegment): void {
  const kept = placement.extents.findIndex((extent, index) => extent.blocks !== segment.extentBlocks[index]);
  if (kept >= 0) placement.extents.length = kept;
}
