import { dumpJson, type JsonValue, type OutputMode } from '../journal/JournalOutput';

export type TableCell =
  | { readonly kind: 'string'; readonly value: string | null }
  | { readonly kind: 'uid'; readonly value: number }
  | { readonly kind: 'boolean'; readonly value: boolean }
  | { readonly kind: 'empty' };

export interface TableColumn {
  readonly header: string;
  readonly align: 'left' | 'right';
}

const ERSATZ_DASH = '-';

function cellText(cell: TableCell): string {
  switch (cell.kind) {
    case 'string': return cell.value === null ? ERSATZ_DASH : cell.value;
    case 'uid': return String(cell.value);
    case 'boolean': return cell.value ? 'yes' : 'no';
    case 'empty': return ERSATZ_DASH;
  }
}

function sortKey(cell: TableCell): string | number {
  if (cell.kind === 'uid') return cell.value;
  if (cell.kind === 'string') return cell.value ?? '';
  return '';
}

function compareCells(a: TableCell, b: TableCell): number {
  const left = sortKey(a);
  const right = sortKey(b);
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  const l = String(left);
  const r = String(right);
  return l < r ? -1 : l > r ? 1 : 0;
}

export function sortedRows(rows: readonly (readonly TableCell[])[]): (readonly TableCell[])[] {
  return [...rows].sort((a, b) => compareCells(a[0], b[0]));
}

export function renderTable(columns: readonly TableColumn[], rows: readonly (readonly TableCell[])[], header: boolean): string {
  const texts = rows.map((row) => row.map(cellText));
  const widths = columns.map((column, index) => Math.max(header ? column.header.length : 0, ...texts.map((row) => row[index].length)));
  const line = (cells: readonly string[]): string => cells
    .map((text, index) => (index === cells.length - 1 && columns[index].align === 'left'
      ? text
      : columns[index].align === 'right' ? text.padStart(widths[index]) : text.padEnd(widths[index])))
    .join(' ');
  const lines = header ? [line(columns.map((column) => column.header.toUpperCase()))] : [];
  for (const row of texts) lines.push(line(row));
  return `${lines.join('\n')}\n`;
}

function jsonCell(cell: TableCell): JsonValue {
  switch (cell.kind) {
    case 'string': return cell.value === null ? null : JSON.stringify(cell.value);
    case 'uid': return cell.value;
    case 'boolean': return cell.value ? 'true' : 'false';
    case 'empty': return null;
  }
}

export function renderTableJson(columns: readonly TableColumn[], rows: readonly (readonly TableCell[])[], mode: OutputMode): string {
  const objects: JsonValue[] = rows.map((row) => ({
    object: columns.map((column, index): [string, JsonValue] => [column.header, jsonCell(row[index])]),
  }));
  return dumpJson(objects, mode);
}

export function renderVerticalTable(rows: readonly (readonly [string, string])[], minimumWidth = 0): string {
  const width = Math.max(minimumWidth + 1, ...rows.map(([field]) => field.length + 1));
  return rows.map(([field, value]) => `${`${field}:`.padStart(width)} ${value}\n`).join('');
}
