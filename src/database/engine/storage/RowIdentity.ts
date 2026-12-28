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

const generations = new WeakMap<object, number>();

export function numberingGeneration(table: object): number {
  return generations.get(table) ?? 0;
}

function startGeneration(table: object): void {
  generations.set(table, numberingGeneration(table) + 1);
}

const numberedPrefixes = new WeakMap<readonly StorageRow[], number>();

export function numberStoredRows(table: object, rows: readonly StorageRow[]): void {
  const numbered = numberedPrefixes.get(rows) ?? 0;
  const last = lastSerials.get(table);
  if (last === undefined || numbered === 0 || numbered > rows.length || !rowSerials.has(rows[numbered - 1])) numberRows(table, rows);
  else if (numbered < rows.length) numberRows(table, rows.slice(numbered));
  numberedPrefixes.set(rows, rows.length);
}

export function keepNumbering(from: readonly StorageRow[], to: readonly StorageRow[]): void {
  if (numberedPrefixes.get(from) === from.length) numberedPrefixes.set(to, to.length);
}

export function forgetNumbering(rows: readonly StorageRow[]): void {
  numberedPrefixes.delete(rows);
}

export function serialOf(row: StorageRow): number | undefined {
  return rowSerials.get(row);
}

export function renumber(table: object, rows: readonly StorageRow[]): void {
  rows.forEach((row, at) => rowSerials.set(row, at + 1));
  lastSerials.set(table, rows.length);
  startGeneration(table);
  numberedPrefixes.set(rows, rows.length);
}

export function restartNumbering(table: object): void {
  lastSerials.delete(table);
  startGeneration(table);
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
