import type { CellValue, PartitionBound, StorageRow, TableMeta } from '../../engine/storage/BaseStorage';
import { compareValues } from '../functions/valueUtils';
import { compareKeyToBound, isDefaultBound, isMaxValue } from './PartitionBounds';

export function keyIndices(meta: TableMeta): number[] {
  const columns = meta.partitioning?.columns ?? [];
  return columns.map(name => meta.columns.findIndex(c => c.name.toUpperCase() === name.toUpperCase()));
}

export function keyOf(meta: TableMeta, row: StorageRow): CellValue[] {
  return keyIndices(meta).map(i => (i >= 0 ? row[i] : null));
}

function rangeKeyBelow(key: readonly CellValue[], bounds: readonly PartitionBound[]): boolean {
  for (let i = 0; i < bounds.length; i++) {
    const order = compareKeyToBound(key[i] ?? null, bounds[i]);
    if (order < 0) return true;
    if (order > 0) return false;
  }
  return false;
}

function hashOf(value: CellValue): number {
  const text = value instanceof Date ? String(value.getTime()) : String(value);
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function locatePartition(meta: TableMeta, row: StorageRow): number {
  const partitioning = meta.partitioning;
  if (!partitioning) return -1;
  const parts = partitioning.partitions;
  const key = keyOf(meta, row);
  if (partitioning.type === 'RANGE') {
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].bounds && rangeKeyBelow(key, parts[i].bounds!)) return i;
    }
    return -1;
  }
  if (partitioning.type === 'LIST') {
    let fallback = -1;
    for (let i = 0; i < parts.length; i++) {
      const bounds = parts[i].bounds ?? [];
      if (bounds.some(isDefaultBound)) { fallback = i; continue; }
      if (bounds.some(b => (b === null ? key[0] === null : key[0] !== null && !isMaxValue(b) && compareValues(key[0], b as CellValue) === 0))) return i;
    }
    return fallback;
  }
  if (partitioning.type === 'HASH') {
    return parts.length === 0 ? -1 : hashOf(key[0] ?? null) % parts.length;
  }
  return -1;
}

export function isIntervalPartitioned(meta: TableMeta): boolean {
  return meta.partitioning?.type === 'RANGE' && !!meta.partitioning.interval;
}

export interface IntervalStep { months: number; milliseconds: number; numeric: number }

export function parseIntervalStep(text: string): IntervalStep | null {
  const years = /NUMTOYMINTERVAL\s*\(\s*([\d.]+)\s*,\s*'?YEAR'?/i.exec(text);
  if (years) return { months: 12 * Number(years[1]), milliseconds: 0, numeric: 0 };
  const months = /NUMTOYMINTERVAL\s*\(\s*([\d.]+)\s*,\s*'?MONTH'?/i.exec(text);
  if (months) return { months: Number(months[1]), milliseconds: 0, numeric: 0 };
  const dayUnits: Record<string, number> = { DAY: 86400000, HOUR: 3600000, MINUTE: 60000, SECOND: 1000 };
  const ds = /NUMTODSINTERVAL\s*\(\s*([\d.]+)\s*,\s*'?(DAY|HOUR|MINUTE|SECOND)'?/i.exec(text);
  if (ds) return { months: 0, milliseconds: Number(ds[1]) * dayUnits[ds[2].toUpperCase()], numeric: 0 };
  const numeric = /^\s*\(?\s*([\d.]+)\s*\)?\s*$/.exec(text);
  if (numeric) return { months: 0, milliseconds: 0, numeric: Number(numeric[1]) };
  return null;
}

function addStep(value: CellValue, step: IntervalStep, times: number): CellValue {
  if (typeof value === 'number') return value + step.numeric * times;
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(String(value));
  if (step.months) date.setUTCMonth(date.getUTCMonth() + step.months * times);
  else date.setTime(date.getTime() + step.milliseconds * times);
  return date;
}

export function intervalBoundFor(meta: TableMeta, row: StorageRow): PartitionBound | null {
  const partitioning = meta.partitioning;
  if (!partitioning || !isIntervalPartitioned(meta)) return null;
  const step = parseIntervalStep(partitioning.interval!);
  if (!step) return null;
  const last = [...partitioning.partitions].reverse().find(p => !p.interval && p.bounds && !p.bounds.some(isMaxValue));
  const transition = last?.bounds?.[0];
  if (transition === undefined) return null;
  const key = keyOf(meta, row)[0];
  if (key === null || key === undefined || compareValues(key, transition as CellValue) < 0) return null;
  let bound = addStep(transition as CellValue, step, 1);
  let guard = 0;
  while (compareValues(key, bound as CellValue) >= 0 && guard++ < 1048575) bound = addStep(bound as CellValue, step, 1);
  return bound;
}
