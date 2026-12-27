import type { VirtualFileSystem } from '../../VirtualFileSystem';
import { fnmatch } from '../../fs/Glob';
import { UNIT_LOOKUP_PATHS } from '../UnitLookupPaths';
import { unitNameIsValid } from '../UnitName';
import type { AnalyzeOutcome } from './AnalyzeListings';

const MAXIMUM_HOPS = 40;
const TEMPLATE = /@\./;
const INSTANCE = /@([^.]+)\./;

const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

function unitIds(vfs: VirtualFileSystem): Map<string, string> {
  const ids = new Map<string, string>();
  const real = (path: string): string => vfs.normalizePath(path, '/').replace(/^\/lib\//, '/usr/lib/');
  const searched = new Set(UNIT_LOOKUP_PATHS.map(real));
  for (const directory of UNIT_LOOKUP_PATHS) {
    for (const { name, inode } of vfs.listDirectory(directory) ?? []) {
      if (!unitNameIsValid(name, { template: true, instance: true, plain: true }) || ids.has(name)) continue;
      const path = `${directory}/${name}`;
      if (inode.type !== 'symlink') {
        ids.set(name, path);
        continue;
      }
      const target = real(vfs.normalizePath(inode.target, directory));
      const inside = searched.has(target.slice(0, target.lastIndexOf('/')));
      if (inside && basename(target) === name) continue;
      ids.set(name, inside ? basename(target) : path);
    }
  }
  return ids;
}

function fragmentOf(ids: ReadonlyMap<string, string>, name: string): string | null {
  let at = name;
  for (let hop = 0; hop < MAXIMUM_HOPS; hop++) {
    const next = ids.get(at) ?? ids.get(at.replace(INSTANCE, '@.'));
    if (next === undefined) return null;
    if (next.startsWith('/')) return next;
    at = next;
  }
  return null;
}

function unitNames(vfs: VirtualFileSystem, ids: ReadonlyMap<string, string>): Map<string, string[]> {
  const names = new Map<string, string[]>();
  for (const name of ids.keys()) {
    const fragment = fragmentOf(ids, name);
    if (fragment === null || (vfs.readFile(fragment) ?? '') === '') continue;
    const instance = INSTANCE.exec(name)?.[1];
    const unit = basename(fragment);
    const loaded = instance !== undefined && TEMPLATE.test(unit) ? unit.replace(TEMPLATE, `@${instance}.`) : unit;
    names.set(loaded, [...(names.get(loaded) ?? []), name]);
  }
  return names;
}

export function listUnitFileMap(vfs: VirtualFileSystem, patterns: readonly string[]): AnalyzeOutcome {
  const asked = (...values: readonly string[]): boolean => patterns.length === 0 || patterns.some((pattern) => values.some((value) => fnmatch(pattern, value)));
  const byName = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]): number => (a < b ? -1 : 1);
  const ids = unitIds(vfs);
  const lines = [
    ...[...ids].filter(([name, target]) => asked(name, target)).sort(byName).map(([name, target]) => `ids: ${name} → ${target}`),
    ...[...unitNames(vfs, ids)].filter(([unit, names]) => asked(unit, ...names)).sort(byName).map(([unit, names]) => `aliases: ${unit} ← ${names.join(', ')}`),
  ];
  return { output: lines.join('\n'), exitCode: 0 };
}
