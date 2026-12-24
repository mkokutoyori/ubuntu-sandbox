import { displayWidth, padToWidth } from '../../shells/cli/TextTable';
import { systemdPalette, underlined, type SystemdPalette } from './SystemdColors';
import { dumpJson, type JsonValue, type OutputMode } from '../journal/JournalOutput';

export type TableCell = { readonly color?: string; readonly gapColor?: string } & (
  | { readonly kind: 'string'; readonly value: string | null }
  | { readonly kind: 'text'; readonly value: string }
  | { readonly kind: 'uid'; readonly value: number }
  | { readonly kind: 'boolean'; readonly value: boolean }
  | { readonly kind: 'empty' }
);

export interface TableColumn {
  readonly header: string;
  readonly align: 'left' | 'right';
}

const ERSATZ_DASH = '-';

function cellText(cell: TableCell): string {
  switch (cell.kind) {
    case 'string': return cell.value === null || cell.value === '' ? ERSATZ_DASH : cell.value;
    case 'text': return cell.value;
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

interface ShownCell {
  readonly text: string;
  readonly color: string;
  readonly gapColor: string;
}

export function renderTable(columns: readonly TableColumn[], rows: readonly (readonly TableCell[])[], header: boolean, palette: SystemdPalette = systemdPalette(false)): string {
  const colored = palette.normal !== '';
  const headingUnderline = underlined(palette.normal);
  const isEmpty = (cell: TableCell): boolean => cell.kind === 'empty' || (cell.kind === 'string' && !cell.value);
  const heading = columns.map((column): ShownCell => ({ text: column.header.toUpperCase(), color: '', gapColor: '' }));
  const body = rows.map((row) => row.map((cell): ShownCell => ({ text: cellText(cell), color: cell.color || (isEmpty(cell) ? palette.grey : ''), gapColor: cell.gapColor ?? '' })));
  const shown = header ? [heading, ...body] : body;
  const widths = columns.map((_, index) => Math.max(0, ...shown.map((row) => displayWidth(row[index].text))));
  const line = (row: readonly ShownCell[]): string => {
    const underlinedRow = row === heading && colored;
    let previousGap = '';
    return row.map(({ text, color, gapColor }, index) => {
      const separator = index > 0 ? ' ' : '';
      const opening = (previousGap || (underlinedRow ? headingUnderline : '')) + separator + (previousGap !== '' ? palette.normal : '') + color;
      const closing = color !== '' || underlinedRow ? palette.normal : '';
      const padded = padToWidth(text, widths[index], columns[index].align);
      const trimmed = index === row.length - 1 && columns[index].align === 'left' && closing === '';
      previousGap = gapColor;
      return `${opening}${trimmed ? text : padded}${closing}`;
    }).join('');
  };
  return shown.map((row) => `${line(row)}\n`).join('') || '\n';
}

function jsonCell(cell: TableCell): JsonValue {
  switch (cell.kind) {
    case 'string': return cell.value === null ? null : JSON.stringify(cell.value);
    case 'text': return JSON.stringify(cell.value);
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
