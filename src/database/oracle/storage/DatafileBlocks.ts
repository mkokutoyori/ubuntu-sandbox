import type { OracleStorage } from '../OracleStorage';
import { datafileSpace } from './DatafileSpace';
import { SEGMENT_HEADER_OFFSET } from './BlockModel';
import { segmentExtents } from './SegmentCatalog';

export type DatafileBlockKind = 'data' | 'index' | 'segment-header' | 'other' | 'empty';

export interface DatafileBlock {
  readonly block: number;
  readonly kind: DatafileBlockKind;
}

export function datafileBlocks(storage: OracleStorage, fileNo: number, sizeBytes: number, blockSize: number, options: { readonly segmentHeaders: boolean }): DatafileBlock[] {
  const last = Math.max(1, Math.floor(sizeBytes / blockSize));
  const kinds: DatafileBlockKind[] = new Array<DatafileBlockKind>(last + 1).fill('empty');
  const space = datafileSpace(storage).find((entry) => entry.fileNo === fileNo);
  const firstExtentBlock = Math.ceil((space?.headerBytes ?? blockSize) / blockSize);
  const lastExtentBlock = firstExtentBlock + Math.floor(((space?.usedBytes ?? 0) + (space?.freeBytes ?? 0)) / blockSize) - 1;
  kinds.fill('other', 0, Math.min(firstExtentBlock, last + 1));
  if (lastExtentBlock < last) kinds.fill('other', lastExtentBlock + 1);
  let usedOutsideExtents = Math.ceil((space?.usedBytes ?? 0) / blockSize);
  for (const extent of segmentExtents(storage)) {
    if (extent.fileId !== fileNo) continue;
    usedOutsideExtents -= extent.blocks;
    kinds.fill(extent.segment.type.startsWith('INDEX') ? 'index' : 'data', extent.blockId, Math.min(extent.blockId + extent.blocks, last + 1));
    const header = extent.blockId + SEGMENT_HEADER_OFFSET;
    if (options.segmentHeaders && extent.extentId === 0 && header <= last) kinds[header] = 'segment-header';
  }
  for (let block = firstExtentBlock; block <= last && usedOutsideExtents > 0; block++) {
    if (kinds[block] !== 'empty') continue;
    kinds[block] = 'other';
    usedOutsideExtents--;
  }
  return kinds.map((kind, block) => ({ block, kind })).slice(1);
}
