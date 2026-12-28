import type { TableMeta } from '../../engine/storage/BaseStorage';
import { numberRows } from '../../engine/storage/RowIdentity';
import type { StorageRow } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import { ROWS_FOLLOW_HEADER_BLOCKS, rowsPerBlock } from './BlockModel';
import { packingOf, type BlockPacking } from './BlockPacking';
import { averageRowLengthOf, segmentExtents } from './SegmentCatalog';

export interface RowAddress {
  readonly fileNo: number;
  readonly block: number;
  readonly slot: number;
}

interface TableLayout {
  readonly tablespace: string;
  readonly blocks: readonly { readonly fileNo: number; readonly block: number }[];
}

const FIRST_BLOCK = { fileNo: 1, block: 128 };
const layouts = new WeakMap<TableMeta, TableLayout>();

function layoutOf(storage: OracleStorage, meta: TableMeta, neededBlocks: number): TableLayout {
  const known = layouts.get(meta);
  const tablespace = storage.tablespaceOf(meta);
  const current = known?.tablespace === tablespace ? known : undefined;
  if (current !== undefined && neededBlocks <= current.blocks.length) return current;
  const own = segmentExtents(storage).filter(({ segment }) => segment.type.startsWith('TABLE') && segment.owner === meta.schema && segment.name === meta.name);
  const blocks = own.flatMap(({ extentId, fileId, blockId, blocks: length }) => {
    const reserved = extentId === 0 ? ROWS_FOLLOW_HEADER_BLOCKS : 0;
    return Array.from({ length: length - reserved }, (_, index) => ({ fileNo: fileId ?? FIRST_BLOCK.fileNo, block: blockId + reserved + index }));
  });
  const layout = {
    tablespace,
    blocks: blocks.length === 0 ? [FIRST_BLOCK] : blocks,
  };
  layouts.set(meta, layout);
  return layout;
}

export function rowsPerBlockOf(meta: TableMeta): number {
  return rowsPerBlock(averageRowLengthOf(meta));
}

export function rowsPerDataBlock(storage: OracleStorage, meta: TableMeta, packing: BlockPacking): number[] {
  const rows = storage.getRows(meta.schema, meta.name);
  const counts = new Array<number>(packing.blocks).fill(0);
  for (const serial of numberRows(meta, rows)) counts[packing.blockOf(serial)] += 1;
  return counts;
}

export function rowAddresses(storage: OracleStorage, meta: TableMeta, rows: readonly StorageRow[]): RowAddress[] {
  const packing = packingOf(storage, meta);
  const serials = numberRows(meta, rows);
  const highest = serials.reduce((last, serial) => Math.max(last, packing.blockOf(serial)), 0);
  const { blocks } = layoutOf(storage, meta, highest + 1);
  return serials.map((serial) => {
    const index = Math.min(packing.blockOf(serial), blocks.length - 1);
    return { ...blocks[index], slot: serial - packing.firstSerialOf(index) };
  });
}
