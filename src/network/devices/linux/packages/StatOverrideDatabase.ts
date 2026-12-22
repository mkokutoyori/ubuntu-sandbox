import type { VirtualFileSystem } from '../VirtualFileSystem';

export const DPKG_ADMINDIR = '/var/lib/dpkg';
export const STATOVERRIDE_PATH = `${DPKG_ADMINDIR}/statoverride`;

export interface StatOverride {
  readonly owner: string;
  readonly group: string;
  readonly mode: number;
  readonly path: string;
}

export type StatOverrideRead = { readonly overrides: StatOverride[] } | { readonly corruption: string };

export function readStatOverrides(vfs: VirtualFileSystem, database = STATOVERRIDE_PATH): StatOverrideRead {
  const text = vfs.readFile(database);
  if (text === null || text === '') return { overrides: [] };
  if (!text.endsWith('\n')) return { corruption: 'statoverride file is missing final newline' };
  const overrides: StatOverride[] = [];
  for (const line of text.slice(0, -1).split('\n')) {
    if (line === '') return { corruption: 'statoverride file contains empty line' };
    const [owner, group, mode, ...rest] = line.split(' ');
    if (owner === undefined || group === undefined || mode === undefined || rest.length === 0) {
      return { corruption: 'syntax error in statoverride file' };
    }
    const parsed = parseStatOverrideMode(mode);
    if (parsed === null) return { corruption: `invalid statoverride mode ${mode}` };
    if (overrides.some((known) => known.path === rest.join(' '))) {
      return { corruption: `multiple statoverrides present for file '${rest.join(' ')}'` };
    }
    overrides.push({ owner, group, mode: parsed, path: rest.join(' ') });
  }
  return { overrides };
}

export function parseStatOverrideMode(text: string): number | null {
  if (!/^[+-]?[0-7]+$/.test(text)) return null;
  const mode = Number.parseInt(text, 8);
  return mode < 0 || mode > 0o7777 ? null : mode;
}

export function statOverrideLine(entry: StatOverride): string {
  return `${entry.owner} ${entry.group} ${entry.mode.toString(8)} ${entry.path}`;
}

export function writeStatOverrides(vfs: VirtualFileSystem, overrides: readonly StatOverride[], database = STATOVERRIDE_PATH): void {
  const previous = vfs.readFile(database);
  if (previous !== null) vfs.writeFile(`${database}-old`, previous, 0, 0, 0o022);
  vfs.writeFile(database, overrides.map((entry) => `${statOverrideLine(entry)}\n`).join(''), 0, 0, 0o022);
}

export function addStatOverride(vfs: VirtualFileSystem, entry: StatOverride): void {
  const read = readStatOverrides(vfs);
  if (!('overrides' in read) || read.overrides.some((known) => known.path === entry.path)) return;
  writeStatOverrides(vfs, [...read.overrides, entry]);
}
