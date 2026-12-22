import type { PSObject } from './PSPipeline';
import { renderTable, type TableColumn } from '../shells/cli/TextTable';
import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';

export function field(row: PSObject, name: string): unknown {
  const key = Object.keys(row).find(candidate => candidate.toLowerCase() === name);
  return key === undefined ? undefined : row[key];
}

function lastWriteTimeString(row: PSObject): string {
  const written = field(row, 'lastwritetime');
  if (!(written instanceof Date)) return '';
  return `${formatDotNetDate(written, 'd').padStart(10)} ${formatDotNetDate(written, 't').padStart(8)}`;
}

function lengthString(row: PSObject): string {
  if (field(row, 'psiscontainer') === true) return '';
  const length = field(row, 'length');
  if (length === null || length === undefined) return '';
  return /\bOffline\b/.test(String(field(row, 'attributes') ?? '')) ? `(${String(length)})` : String(length);
}

const CHILDREN_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'Mode', width: 7, value: row => String(field(row, 'mode') ?? '') },
  { header: 'LastWriteTime', width: 26, align: 'right', value: lastWriteTimeString },
  { header: 'Length', width: 14, align: 'right', value: lengthString },
  { header: 'Name', value: row => String(field(row, 'name') ?? '') },
];

export function fileSystemChildrenTable(rows: PSObject[]): string {
  return ['', ...renderTable(rows, CHILDREN_COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}
