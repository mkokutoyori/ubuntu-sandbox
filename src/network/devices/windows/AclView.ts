import type { PSObject } from './PSPipeline';
import { renderTable, type TableColumn } from '../shells/cli/TextTable';
import { typeOf } from './RemotingViews';

export const FILE_SECURITY_TYPE = 'System.Security.AccessControl.FileSecurity';
export const DIRECTORY_SECURITY_TYPE = 'System.Security.AccessControl.DirectorySecurity';
export const REGISTRY_SECURITY_TYPE = 'System.Security.AccessControl.RegistrySecurity';

const FILE_SYSTEM_TYPES = [FILE_SECURITY_TYPE, DIRECTORY_SECURITY_TYPE];
const LABEL_WIDTH = 'Access'.length;

const text = (row: PSObject, name: string): string => String(row[name] ?? '');

function isAcl(row: PSObject): boolean {
  const type = typeOf(row);
  return type !== null && [...FILE_SYSTEM_TYPES, REGISTRY_SECURITY_TYPE].includes(type);
}

function firstRule(row: PSObject): string {
  const [first, ...others] = text(row, 'AccessToString').split('\n');
  return others.length > 0 ? `${first}…` : first;
}

function splitPath(row: PSObject): { parent: string; leaf: string } {
  const path = text(row, 'Path').replace(/^.*::/, '');
  const cut = path.lastIndexOf('\\');
  if (cut === path.length - 1) return { parent: '', leaf: path };
  return { parent: cut === 2 ? path.slice(0, 3) : path.slice(0, cut), leaf: path.slice(cut + 1) };
}

function table(rows: PSObject[], path: (row: PSObject) => string): string {
  const columns: Array<TableColumn<PSObject>> = [
    { header: 'Path', value: path }, { header: 'Owner', value: row => text(row, 'Owner') }, { header: 'Access', value: firstRule },
  ];
  return renderTable(rows, columns, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }).join('\n');
}

export function aclTableView(objects: PSObject[]): string | null {
  if (!objects.every(isAcl)) return null;
  if (objects.some(row => typeOf(row) === REGISTRY_SECURITY_TYPE)) return `\n${table(objects, row => text(row, 'Path'))}\n`;
  const groups = new Map<string, PSObject[]>();
  for (const row of objects) {
    const { parent } = splitPath(row);
    groups.set(parent, [...(groups.get(parent) ?? []), row]);
  }
  return [...groups].map(([parent, rows]) =>
    `${parent === '' ? '' : `\n\n    Directory: ${parent}\n`}\n${table(rows, row => splitPath(row).leaf)}\n`).join('');
}

export function aclListView(objects: PSObject[]): string | null {
  if (!objects.every(isAcl)) return null;
  const line = (label: string, value: string): string =>
    value.split('\n').map((part, index) => `${index === 0 ? `${label.padEnd(LABEL_WIDTH)} : ` : ' '.repeat(LABEL_WIDTH + 3)}${part}`).join('\n');
  const blocks = objects.map(row => [
    line('Path', text(row, 'Path')), line('Owner', text(row, 'Owner')), line('Group', text(row, 'Group')),
    line('Access', text(row, 'AccessToString')), line('Audit', text(row, 'AuditToString')), line('Sddl', text(row, 'Sddl')),
  ].join('\n'));
  return `\n${blocks.join('\n\n')}\n`;
}
