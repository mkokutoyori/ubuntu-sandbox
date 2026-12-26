import type { TableMeta } from '../../engine/storage/BaseStorage';
import { numberRows, numberStoredRows } from '../../engine/storage/RowIdentity';
import type { StorageRow } from '../../engine/storage/BaseStorage';
import type { OracleStorage } from '../OracleStorage';
import { ROWS_FOLLOW_HEADER_BLOCKS, rowsPerBlock } from './BlockModel';
import { averageRowLengthOf, segmentExtents } from './SegmentCatalog';

export interface RowAddress {
  readonly fileNo: number;
  readonly block: number;
  readonly slot: number;
}

interface TableLayout {
  readonly tablespace: string;
  readonly rowsPerBlock: number;
  readonly blocks: readonly { readonly fileNo: number; readonly block: number }[];
}

const FIRST_BLOCK = { fileNo: 1, block: 128 };
const layouts = new WeakMap<TableMeta, TableLayout>();

function layoutOf(storage: OracleStorage, meta: TableMeta, lastSerial: number): TableLayout {
  const known = layouts.get(meta);
  const tablespace = storage.tablespaceOf(meta);
  const current = known?.tablespace === tablespace ? known : undefined;
  if (current !== undefined && lastSerial <= current.blocks.length * current.rowsPerBlock) return current;
  const own = segmentExtents(storage).filter(({ segment }) => segment.type.startsWith('TABLE') && segment.owner === meta.schema && segment.name === meta.name);
  const blocks = own.flatMap(({ extentId, fileId, blockId, blocks: length }) => {
    const reserved = extentId === 0 ? ROWS_FOLLOW_HEADER_BLOCKS : 0;
    return Array.from({ length: length - reserved }, (_, index) => ({ fileNo: fileId ?? FIRST_BLOCK.fileNo, block: blockId + reserved + index }));
  });
  const layout = {
    tablespace, rowsPerBlock: current?.rowsPerBlock ?? rowsPerBlock(averageRowLengthOf(meta)),
    blocks: blocks.length === 0 ? [FIRST_BLOCK] : blocks,
  };
  layouts.set(meta, layout);
  return layout;
}

export function rowsPerBlockOf(meta: TableMeta): number {
  return layouts.get(meta)?.rowsPerBlock ?? rowsPerBlock(averageRowLengthOf(meta));
}

export function rowsPerDataBlock(storage: OracleStorage, meta: TableMeta, blocks: number): number[] {
  const rows = storage.getRows(meta.schema, meta.name);
  numberStoredRows(meta, rows);
  const perBlock = rowsPerBlockOf(meta);
  const counts = new Array<number>(blocks).fill(0);
  let beyond = 0;
  for (const serial of numberRows(meta, rows)) {
    const block = Math.floor((serial - 1) / perBlock);
    if (block < blocks) counts[block] += 1;
    else beyond += 1;
  }
  for (let block = 0; beyond > 0 && block < blocks; block += 1) {
    const taken = Math.min(beyond, perBlock - counts[block]);
    counts[block] += taken;
    beyond -= taken;
  }
  return counts;
}

export function rowAddresses(storage: OracleStorage, meta: TableMeta, rows: readonly StorageRow[]): RowAddress[] {
  numberStoredRows(meta, storage.getRows(meta.schema, meta.name));
  const serials = numberRows(meta, rows);
  const layout = layoutOf(storage, meta, serials.reduce((highest, serial) => Math.max(highest, serial), 0));
  return serials.map((serial) => {
    const index = Math.min(Math.floor((serial - 1) / layout.rowsPerBlock), layout.blocks.length - 1);
    return { ...layout.blocks[index], slot: serial - 1 - index * layout.rowsPerBlock };
  });
}
