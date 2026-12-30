import type { VirtualFileSystem } from '../VirtualFileSystem';
import { INIT_SCRIPTS, type InitScript } from './InitScriptFiles';
import { INIT_DIRECTORY, RC_DIRECTORIES, RcLinks, defaultLevels, initScriptPath, type DefaultLevels } from './RcLinks';

const LEVELS_BY_SCRIPT = new Map<string, DefaultLevels>();

function levelsOf(script: InitScript): DefaultLevels {
  const known = LEVELS_BY_SCRIPT.get(script.name) ?? defaultLevels(script.content);
  LEVELS_BY_SCRIPT.set(script.name, known);
  return known;
}

export const isInitScriptPath = (path: string): boolean => path.startsWith(`${INIT_DIRECTORY}/`);
const scriptName = (path: string): string => path.slice(INIT_DIRECTORY.length + 1);

export function initScriptsOf(packageName: string): readonly InitScript[] {
  return INIT_SCRIPTS.filter((script) => script.package === packageName);
}

export function installImageInitScripts(vfs: VirtualFileSystem, shipsUnit: (unit: string) => boolean, isEnabled: (unit: string) => boolean): void {
  for (const directory of [INIT_DIRECTORY, ...RC_DIRECTORIES]) vfs.mkdirp(directory, 0o755, 0, 0);
  const links = new RcLinks(vfs);
  for (const script of INIT_SCRIPTS) {
    if (script.unit !== undefined && !shipsUnit(script.unit)) continue;
    if (vfs.exists(initScriptPath(script.name))) continue;
    vfs.createFileAt(initScriptPath(script.name), script.content, 0o755, 0, 0);
    if (script.links === 'none') continue;
    const enabled = script.links !== 'disabled' && (script.unit === undefined || isEnabled(script.unit));
    links.create(script.name, levelsOf(script), enabled ? 'S' : 'K');
  }
}

export function linkPackagedInitScripts(vfs: VirtualFileSystem, scriptPaths: readonly string[]): void {
  const links = new RcLinks(vfs);
  for (const path of scriptPaths) {
    const name = scriptName(path);
    const packaged = INIT_SCRIPTS.find((script) => script.name === name)?.links;
    const content = vfs.readFile(path);
    if (packaged === 'none' || content === null || links.of(name).length > 0) continue;
    links.create(name, defaultLevels(content), packaged === 'disabled' ? 'K' : 'S');
  }
}

export function unlinkPackagedInitScripts(vfs: VirtualFileSystem, scriptPaths: readonly string[]): void {
  const links = new RcLinks(vfs);
  for (const path of scriptPaths) links.remove(scriptName(path));
}
