import type { PSObject } from './PSPipeline';
import { renderTable, type TableColumn } from '../shells/cli/TextTable';
import { formatNumber } from '@/powershell/runtime/dotnetNumber';
import { field } from './FileSystemView';

const MEBIBYTE = 1024 * 1024;

function numberOf(row: PSObject, name: string): number {
  const value = Number(field(row, name) ?? 0);
  return Number.isFinite(value) ? value : 0;
}

function asFloatN2(value: number): string {
  return formatNumber(Math.fround(value), 'N2');
}

const text = (name: string) => (row: PSObject): string => String(field(row, name) ?? '');

const PROCESS_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'NPM(K)', width: 7, align: 'right', value: row => String(Math.round(numberOf(row, 'npm') / 1024)) },
  { header: 'PM(M)', width: 8, align: 'right', value: row => asFloatN2(numberOf(row, 'pm') / MEBIBYTE) },
  { header: 'WS(M)', width: 10, align: 'right', value: row => asFloatN2(numberOf(row, 'ws') / MEBIBYTE) },
  { header: 'CPU(s)', width: 10, align: 'right', value: row => asFloatN2(numberOf(row, 'cpu')) },
  { header: 'Id', width: 7, align: 'right', value: text('id') },
  { header: 'SI', width: 3, align: 'right', value: text('si') },
  { header: 'ProcessName', value: text('processname') },
];

const PROCESS_WITH_USER_NAME_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'WS(M)', width: 10, align: 'right', value: row => asFloatN2(numberOf(row, 'ws') / MEBIBYTE) },
  { header: 'CPU(s)', width: 8, align: 'right', value: row => asFloatN2(numberOf(row, 'cpu')) },
  { header: 'Id', width: 7, align: 'right', value: text('id') },
  { header: 'UserName', width: 30, value: text('username') },
  { header: 'ProcessName', value: text('processname') },
];

function isProcess(row: PSObject): boolean {
  return ['id', 'processname', 'npm', 'pm', 'ws', 'si'].every(name => field(row, name) !== undefined);
}

export function processView(rows: PSObject[]): string | null {
  if (rows.length === 0 || !rows.every(isProcess)) return null;
  const columns = rows.every(row => field(row, 'username') !== undefined) ? PROCESS_WITH_USER_NAME_COLUMNS : PROCESS_COLUMNS;
  return ['', ...renderTable(rows, columns, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}
