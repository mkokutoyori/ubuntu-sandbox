import type { StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { numberRows, numberStoredRows, numberingGeneration } from '../../engine/storage/RowIdentity';
import type { OracleStorage } from '../OracleStorage';
import { BLOCK_FILL_BYTES, ROW_OVERHEAD_BYTES, storedValueLength } from './BlockModel';
import { averageRowLengthOf } from './SegmentCatalog';

const packings = new WeakMap<TableMeta, BlockPacking>();

export class BlockPacking {
  private readonly firstSerials: number[] = [1];
  private filledBytes = 0;
  private placedThrough = 0;

  constructor(private readonly meta: TableMeta, readonly generation: number) {}

  get blocks(): number {
    return this.placedThrough === 0 ? 0 : this.firstSerials.length;
  }

  place(rows: readonly StorageRow[], serials: readonly number[]): void {
    const arrivals = serials.flatMap((serial, at) => (serial > this.placedThrough ? [{ serial, row: rows[at] }] : [])).sort((left, right) => left.serial - right.serial);
    for (const { serial, row } of arrivals) {
      while (this.placedThrough < serial - 1) this.append(averageRowLengthOf(this.meta));
      this.append(this.meta.columns.reduce((length, column, at) => length + storedValueLength(row[at], column.dataType.name), 0));
    }
  }

  blockOf(serial: number): number {
    let low = 0;
    let high = this.firstSerials.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.firstSerials[middle] <= serial) low = middle;
      else high = middle - 1;
    }
    return low;
  }

  firstSerialOf(block: number): number {
    return this.firstSerials[block];
  }

  rowsPlacedIn(block: number): number {
    return (this.firstSerials[block + 1] ?? this.placedThrough + 1) - this.firstSerials[block];
  }

  private append(rowLength: number): void {
    const bytes = rowLength + ROW_OVERHEAD_BYTES;
    const serial = this.placedThrough + 1;
    if (this.filledBytes > 0 && this.filledBytes + bytes > BLOCK_FILL_BYTES) {
      this.firstSerials.push(serial);
      this.filledBytes = 0;
    }
    this.filledBytes += bytes;
    this.placedThrough = serial;
  }
}

export function packingOf(storage: OracleStorage, meta: TableMeta): BlockPacking {
  const rows = storage.getRows(meta.schema, meta.name);
  numberStoredRows(meta, rows);
  const known = packings.get(meta);
  const generation = numberingGeneration(meta);
  const packing = known?.generation === generation ? known : new BlockPacking(meta, generation);
  packing.place(rows, numberRows(meta, rows));
  packings.set(meta, packing);
  return packing;
}
