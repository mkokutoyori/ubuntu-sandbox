import type { PSObject } from './PSPipeline';
import type { RegistryValue } from './PSRegistryProvider';
import { padToWidth, renderTable, type TableColumn } from '../shells/cli/TextTable';
import { field } from './FileSystemView';

export const REGISTRY_KEY_TYPE = 'Microsoft.Win32.RegistryKey';

const NAME_WIDTH = 30;
const PROVIDER_PREFIX = 'Microsoft.PowerShell.Core\\Registry::';

function propertyLines(row: PSObject): string[] {
  const values = (row as unknown as { __values: readonly RegistryValue[] }).__values;
  const width = Math.max(0, ...values.map((value) => value.name.length));
  return values.map((value) => `${padToWidth(value.name, width)} : ${value.value}`);
}

const COLUMNS: ReadonlyArray<TableColumn<readonly [string, string]>> = [
  { header: 'Name', width: NAME_WIDTH, value: ([name]) => name },
  { header: 'Property', value: ([, property]) => property },
];

function keyTable(rows: readonly PSObject[]): string {
  const cells = rows.flatMap((row): Array<readonly [string, string]> => {
    const [first = '', ...others] = propertyLines(row);
    return [[String(field(row, 'pschildname') ?? ''), first], ...others.map((line): readonly [string, string] => ['', line])];
  });
  return ['', ...renderTable(cells, COLUMNS, { gap: 1, rule: true, ruleFitsHeader: true, padTrailing: false }), ''].join('\n');
}

export function registryKeyView(rows: PSObject[]): string | null {
  if (rows.length === 0 || !rows.every((row) => (row as Record<string, unknown>).__type === REGISTRY_KEY_TYPE)) return null;
  const groups = new Map<string, PSObject[]>();
  for (const row of rows) {
    const hive = String(field(row, 'psparentpath') ?? '').replace(PROVIDER_PREFIX, '');
    groups.set(hive, [...(groups.get(hive) ?? []), row]);
  }
  return [...groups].map(([hive, members]) => `\n\n    Hive: ${hive}\n${keyTable(members)}`).join('');
}
