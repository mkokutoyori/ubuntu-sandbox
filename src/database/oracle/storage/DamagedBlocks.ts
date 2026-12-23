import type { ByteRange } from '@/network/devices/linux/VirtualFileSystem';
import { DEFAULT_BLOCK_SIZE } from '../views/_fileSize';

export type DamagedBlockType = 'CORRUPT' | 'ALL ZERO';

export interface DamagedBlock {
  readonly block: number;
  readonly type: DamagedBlockType;
}

export function damagedBlocksIn(ranges: readonly ByteRange[], blockSize: number = DEFAULT_BLOCK_SIZE): DamagedBlock[] {
  const damaged = new Map<number, DamagedBlockType>();
  for (const range of ranges) {
    const last = Math.floor((range.offset + range.length - 1) / blockSize);
    for (let block = Math.max(1, Math.floor(range.offset / blockSize)); block <= last; block++) {
      const covered = range.offset <= block * blockSize && range.offset + range.length >= (block + 1) * blockSize;
      damaged.set(block, range.zeros === true && covered ? 'ALL ZERO' : 'CORRUPT');
    }
  }
  return [...damaged].map(([block, type]) => ({ block, type })).sort((a, b) => a.block - b.block);
}

export function rangesWithoutBlocks(ranges: readonly ByteRange[], repaired: ReadonlySet<number>, blockSize: number = DEFAULT_BLOCK_SIZE): ByteRange[] {
  return damagedBlocksIn(ranges, blockSize).filter(({ block }) => !repaired.has(block))
    .map(({ block, type }) => ({ offset: block * blockSize, length: blockSize, ...(type === 'ALL ZERO' ? { zeros: true } : {}) }));
}
