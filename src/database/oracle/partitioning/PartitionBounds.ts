import type { CellValue, ColumnMeta, PartitionBound } from '../../engine/storage/BaseStorage';
import { compareValues } from '../functions/valueUtils';

export const MAXVALUE: PartitionBound = { kind: 'MAXVALUE' };
export const DEFAULT_BOUND: PartitionBound = { kind: 'DEFAULT' };

export function isMaxValue(bound: PartitionBound): boolean {
  return typeof bound === 'object' && bound !== null && !(bound instanceof Date) && (bound as { kind?: string }).kind === 'MAXVALUE';
}

export function isDefaultBound(bound: PartitionBound): boolean {
  return typeof bound === 'object' && bound !== null && !(bound instanceof Date) && (bound as { kind?: string }).kind === 'DEFAULT';
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, '0');
}

export function renderBound(bound: PartitionBound, column: ColumnMeta | undefined): string {
  if (isMaxValue(bound)) return 'MAXVALUE';
  if (isDefaultBound(bound)) return 'default';
  if (bound === null) return 'NULL';
  const date = bound instanceof Date ? bound : column?.dataType.baseType === 'DATE' && typeof bound === 'string' ? new Date(bound) : null;
  if (date && !Number.isNaN(date.getTime())) {
    const stamp = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
    return `TO_DATE(' ${stamp}', 'SYYYY-MM-DD HH24:MI:SS', 'NLS_CALENDAR=GREGORIAN')`;
  }
  if (typeof bound === 'number') return String(bound);
  return `'${String(bound).replace(/'/g, "''")}'`;
}

export function renderHighValue(bounds: readonly PartitionBound[], columns: readonly ColumnMeta[], partitioning: { readonly columns: readonly string[] }): string {
  return bounds.map((bound, i) => renderBound(bound, columns.find(c => c.name.toUpperCase() === partitioning.columns[Math.min(i, partitioning.columns.length - 1)]?.toUpperCase()))).join(', ');
}

export function renderKey(value: CellValue): string {
  if (typeof value === 'number') return String(value);
  if (value instanceof Date) return `"${value.toISOString().slice(0, 19)}"`;
  return `"${String(value)}"`;
}

export function compareKeyToBound(key: CellValue, bound: PartitionBound): number {
  if (isMaxValue(bound)) return -1;
  return compareValues(key, bound as CellValue);
}

export function compareBounds(a: readonly PartitionBound[], b: readonly PartitionBound[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = a[i], right = b[i];
    if (left === undefined || right === undefined) return left === undefined ? -1 : 1;
    const leftMax = isMaxValue(left), rightMax = isMaxValue(right);
    if (leftMax && rightMax) continue;
    if (leftMax) return 1;
    if (rightMax) return -1;
    const order = compareValues(left as CellValue, right as CellValue);
    if (order !== 0) return order;
  }
  return 0;
}
