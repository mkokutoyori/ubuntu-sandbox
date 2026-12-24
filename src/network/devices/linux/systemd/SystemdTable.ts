import { displayWidth, padToWidth } from '../../shells/cli/TextTable';
import { systemdPalette, underlined, type SystemdPalette } from './SystemdColors';
import { dumpJson, type JsonValue, type OutputMode } from '../journal/JournalOutput';
import { ellipsized } from '../journal/JournalText';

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
  readonly minimumWidth?: number;
  readonly weight?: number;
}

const ERSATZ_DASH = '-';
const DEFAULT_WEIGHT = 100;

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

function compressedWidths(columns: readonly TableColumn[], requested: readonly number[], available: number): readonly number[] {
  const minimum = columns.map((column) => column.minimumWidth ?? 1);
  const gaps = columns.length - 1;
  if (requested.reduce((sum, width) => sum + width, gaps) <= available) return requested;
  const weights = columns.map((column) => column.weight ?? DEFAULT_WEIGHT);
  let extra = Math.max(0, available - minimum.reduce((sum, width) => sum + width, gaps));
  let weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const widths: (number | null)[] = columns.map(() => null);
  let finalize = false;
  for (;;) {
    let restart = false;
    for (let index = 0; index < columns.length; index++) {
      if (widths[index] !== null) continue;
      const share = weightSum === 0 ? Math.floor(extra / (columns.length - index)) : Math.floor((extra * weights[index]) / weightSum);
      let width = minimum[index] + share;
      if (width >= requested[index]) {
        width = requested[index];
        restart = true;
      } else if (!finalize) continue;
      widths[index] = width;
      extra -= width - minimum[index];
      weightSum -= weights[index];
      if (restart && !finalize) break;
    }
    if (finalize) break;
    if (!restart) finalize = true;
  }
  return widths.map((width, index) => width ?? minimum[index]);
}

export function renderTable(
  columns: readonly TableColumn[], rows: readonly (readonly TableCell[])[], header: boolean, palette: SystemdPalette = systemdPalette(false),
  available = Number.POSITIVE_INFINITY,
): string {
  const colored = palette.normal !== '';
  const headingUnderline = underlined(palette.normal);
  const isEmpty = (cell: TableCell): boolean => cell.kind === 'empty' || (cell.kind === 'string' && !cell.value);
  const heading = columns.map((column): ShownCell => ({ text: column.header.toUpperCase(), color: '', gapColor: '' }));
  const body = rows.map((row) => row.map((cell): ShownCell => ({ text: cellText(cell), color: cell.color || (isEmpty(cell) ? palette.grey : ''), gapColor: cell.gapColor ?? '' })));
  const shown = header ? [heading, ...body] : body;
  const requested = columns.map((column, index) => Math.max(column.minimumWidth ?? 0, ...shown.map((row) => displayWidth(row[index].text))));
  const widths = compressedWidths(columns, requested, available);
  const line = (row: readonly ShownCell[]): string => {
    const underlinedRow = row === heading && colored;
    let previousGap = '';
    return row.map(({ text: whole, color, gapColor }, index) => {
      const text = displayWidth(whole) > widths[index] ? ellipsized(whole, widths[index]) : whole;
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
