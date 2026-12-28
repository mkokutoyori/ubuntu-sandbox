import type { PSObject } from './PSPipeline';
import { renderTable, type TableColumn } from '../shells/cli/TextTable';
import { typeOf } from './RemotingViews';

export const MODULE_INFO_TYPE = 'System.Management.Automation.PSModuleInfo';

const ENUMERATED_ELEMENTS = 4;
const COMMANDS_WIDTH = 41;

function clipped(text: string, width: number): string {
  return text.length > width ? `${text.slice(0, width - 1)}…` : text;
}

function commandsCell(row: PSObject): string {
  const commands = row.ExportedCommands as unknown as string[];
  const shown = commands.slice(0, ENUMERATED_ELEMENTS).join(', ');
  return clipped(`{${shown}${commands.length > ENUMERATED_ELEMENTS ? '…' : ''}}`, COMMANDS_WIDTH);
}

const COLUMNS: ReadonlyArray<TableColumn<PSObject>> = [
  { header: 'ModuleType', width: 10, value: row => String(row.ModuleType) },
  { header: 'Version', width: 10, value: row => clipped(String(row.Version), 10) },
  { header: 'PreRelease', width: 10, value: () => '' },
  { header: 'Name', width: 35, value: row => clipped(String(row.Name), 35) },
  { header: 'PSEdition', width: 9, value: row => String(row.PSEdition) },
  { header: 'ExportedCommands', value: commandsCell },
];

function modulesDirectory(row: PSObject): string {
  const folders = String(row.Path).split('\\').slice(0, -1);
  const moduleFolder = /^\d+(\.\d+){1,3}$/.test(folders.at(-1) ?? '') ? folders.slice(0, -1) : folders;
  return moduleFolder.slice(0, -1).join('\\');
}

export function moduleInfoView(objects: PSObject[]): string | null {
  if (!objects.every(row => typeOf(row) === MODULE_INFO_TYPE)) return null;
  const groups = new Map<string, PSObject[]>();
  for (const row of objects) {
    const directory = modulesDirectory(row);
    groups.set(directory, [...(groups.get(directory) ?? []), row]);
  }
  return [...groups].map(([directory, rows]) =>
    `\n\n    Directory: ${directory}\n\n${renderTable(rows, COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }).join('\n')}\n`).join('');
}
