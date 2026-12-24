import type { StorageRow } from './BaseStorage';

const rowSerials = new WeakMap<StorageRow, number>();
const lastSerials = new WeakMap<object, number>();

export function numberRows(table: object, rows: readonly StorageRow[]): number[] {
  let last = lastSerials.get(table) ?? rows.reduce((highest, row) => Math.max(highest, rowSerials.get(row) ?? 0), 0);
  const serials = rows.map((row) => {
    const known = rowSerials.get(row);
    if (known !== undefined) return known;
    last += 1;
    rowSerials.set(row, last);
    return last;
  });
  lastSerials.set(table, last);
  return serials;
}

export function serialOf(row: StorageRow): number | undefined {
  return rowSerials.get(row);
}

export function restartNumbering(table: object): void {
  lastSerials.delete(table);
}

export function carrySerial(from: StorageRow, to: StorageRow): void {
  const serial = rowSerials.get(from);
  if (serial !== undefined) rowSerials.set(to, serial);
}

export function copyWithSerial(row: StorageRow): StorageRow {
  const copy = [...row];
  carrySerial(row, copy);
  return copy;
}

export function sortByPlace(rows: StorageRow[]): void {
  const placeOf = (row: StorageRow): number => rowSerials.get(row) ?? Number.MAX_SAFE_INTEGER;
  rows.sort((left, right) => placeOf(left) - placeOf(right));
}
