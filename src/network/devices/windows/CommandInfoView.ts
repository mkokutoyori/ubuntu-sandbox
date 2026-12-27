import type { PSObject } from './PSPipeline';
import { renderTable, type TableColumn } from '../shells/cli/TextTable';

const COMMAND_INFO_COLUMNS = ['commandtype', 'name', 'version', 'source'];

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function isCommandInfo(row: PSObject): boolean {
  const keys = Object.keys(row).map(key => key.toLowerCase());
  return COMMAND_INFO_COLUMNS.every(column => keys.includes(column))
    && keys.every(key => COMMAND_INFO_COLUMNS.includes(key) || key === 'definition' || key === 'path' || key === 'scriptblock');
}

function displayName(row: PSObject): string {
  const name = text(row.Name);
  return text(row.CommandType) === 'Alias' && text(row.Definition) !== '' ? `${name} -> ${text(row.Definition)}` : name;
}

const COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'CommandType', width: 15, value: row => text(row.CommandType) },
  { header: 'Name', width: 50, value: displayName },
  { header: 'Version', width: 10, value: row => text(row.Version) },
  { header: 'Source', value: row => text(row.Source) },
];

export function commandInfoView(objects: PSObject[]): string | null {
  if (!objects.every(isCommandInfo)) return null;
  return ['', ...renderTable(objects, COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}
