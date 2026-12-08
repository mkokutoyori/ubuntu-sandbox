import type { StorageRow } from './BaseStorage';

export const rowSerials = new WeakMap<StorageRow, number>();

const counters = new Map<string, number>();

export function serialOf(tableKey: string, row: StorageRow): number {
  const known = rowSerials.get(row);
  if (known !== undefined) return known;
  const next = (counters.get(tableKey) ?? 0) + 1;
  counters.set(tableKey, next);
  rowSerials.set(row, next);
  return next;
}

export function carrySerial(from: StorageRow, to: StorageRow): void {
  const serial = rowSerials.get(from);
  if (serial !== undefined) rowSerials.set(to, serial);
}
