import type { PSObject } from './PSPipeline';
import { renderTable, type TableColumn } from '../shells/cli/TextTable';
import { isPSCredential, formatPSCredentialTable } from '@/powershell/credential/PSCredential';
import { field } from './FileSystemView';

const cell = (name: string) => (row: PSObject): string => String(field(row, name.toLowerCase()) ?? '');
const hidden = (row: PSObject, name: string): string => String((row as Record<string, unknown>)[name] ?? '');
export const typeOf = (row: PSObject): string => hidden(row, '__type__').replace(/^Deserialized\./, '');

const SESSION_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'Id', width: 3, align: 'right', value: cell('Id') },
  { header: 'Name', width: 15, value: cell('Name') },
  { header: 'Transport', width: 9, value: cell('Transport') },
  { header: 'ComputerName', width: 15, value: cell('ComputerName') },
  { header: 'ComputerType', width: 15, value: cell('ComputerType') },
  { header: 'State', width: 13, value: cell('State') },
  { header: 'ConfigurationName', width: 20, value: cell('ConfigurationName') },
  { header: 'Availability', width: 13, align: 'right', value: cell('Availability') },
];

const ELEMENT = 'Microsoft.WSMan.Management.WSManConfig';
const LEAF_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'Type', width: 15, value: row => hidden(row, 'TypeNameOfElement') },
  { header: 'Name', width: 30, value: cell('Name') },
  { header: 'SourceOfValue', width: 15, value: cell('SourceOfValue') },
  { header: 'Value', value: cell('Value') },
];
const CONTAINER_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'Type', width: 15, value: row => hidden(row, 'TypeNameOfElement') },
  { header: 'Keys', width: 35, value: row => `{${((row.Keys as unknown as string[] | undefined) ?? []).join(', ')}}` },
  { header: 'Name', value: cell('Name') },
];
const COMPUTER_COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'ComputerName', width: 45, value: cell('Name') },
  { header: 'Type', width: 20, value: row => hidden(row, 'TypeNameOfElement') },
];

function table(rows: PSObject[], columns: ReadonlyArray<TableColumn<PSObject>>): string[] {
  return ['', ...renderTable(rows, columns, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false })];
}

function columnsFor(type: string): ReadonlyArray<TableColumn<PSObject>> {
  if (type === `${ELEMENT}LeafElement`) return LEAF_COLUMNS;
  return type.endsWith('#ComputerLevel') ? COMPUTER_COLUMNS : CONTAINER_COLUMNS;
}

export function remotingView(rows: PSObject[]): string | null {
  if (rows.length === 0) return null;
  if (rows.length === 1 && isPSCredential(rows[0])) return ['', ...formatPSCredentialTable(rows[0]), ''].join('\n');
  const type = typeOf(rows[0]);
  if (type === 'System.Management.Automation.Runspaces.PSSession') return [...table(rows, SESSION_COLUMNS), ''].join('\n');
  if (!type.startsWith(ELEMENT)) return null;
  const parents = [...new Set(rows.map(row => hidden(row, 'PSParentPath')))];
  return parents.flatMap((parent) => {
    const members = rows.filter(row => hidden(row, 'PSParentPath') === parent);
    return [...(parent === '' ? [] : ['', `   WSManConfig: ${parent}`]), ...table(members, columnsFor(typeOf(members[0]))), ''];
  }).join('\n');
}

const TABLE_RULE = /^\s*-+(?:\s+-+)*\s*$/;

export function appendComputerName(view: string, rows: PSObject[]): string {
  const lines = view.split('\n');
  const rule = lines.findIndex(line => TABLE_RULE.test(line));
  const body = lines.slice(rule + 1).filter(line => line.trim() !== '');
  if (rule < 1 || body.length !== rows.length) return view;
  const width = Math.max(...[lines[rule - 1], lines[rule], ...body].map(line => line.trimEnd().length));
  const joined = (line: string, text: string): string => `${line.trimEnd().padEnd(width)} ${text}`;
  let next = 0;
  return lines.map((line, index) => {
    if (index === rule - 1) return joined(line, 'PSComputerName');
    if (index === rule) return joined(line, '--------------');
    return index > rule && line.trim() !== '' ? joined(line, String(rows[next++].PSComputerName ?? '')) : line;
  }).join('\n');
}

export function showsComputerName(row: PSObject): boolean | null {
  const shown = (row as Record<string, unknown>).PSShowComputerName;
  return typeof shown === 'boolean' ? shown : null;
}
