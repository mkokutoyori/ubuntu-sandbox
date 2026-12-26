const PATH_SEPARATOR = ';';

function trimmedEntry(entry: string): string {
  return entry.trim().replace(/\\+$/, '');
}

function pathContainsSubstring(pathToScan: string, pathToLookFor: string): number {
  const wanted = trimmedEntry(pathToLookFor).toLowerCase();
  let position = 0;
  for (const entry of pathToScan.split(PATH_SEPARATOR)) {
    if (trimmedEntry(entry).toLowerCase() === wanted) return position;
    position += entry.length + 1;
  }
  return -1;
}

function addToPath(basePath: string, pathToAdd: string, insertPosition: number): string {
  let result = basePath;
  for (const entry of pathToAdd.split(PATH_SEPARATOR).filter(part => part !== '')) {
    if (pathContainsSubstring(result, entry) !== -1) continue;
    if (insertPosition === -1 || insertPosition > basePath.length) {
      result = result.endsWith(PATH_SEPARATOR) ? `${result}${entry}` : `${result}${PATH_SEPARATOR}${entry}`;
    } else if (insertPosition > result.length) {
      result = `${result}${PATH_SEPARATOR}${entry}`;
    } else {
      result = `${result.slice(0, insertPosition)}${entry}${PATH_SEPARATOR}${result.slice(insertPosition)}`;
    }
  }
  return result;
}

function updatePath(path: string, pathToAdd: string, insertIndex: number): { path: string; insertIndex: number } {
  if (pathToAdd === '') return { path, insertIndex };
  const updated = addToPath(path, pathToAdd, insertIndex);
  const separator = updated.indexOf(PATH_SEPARATOR, pathContainsSubstring(updated, pathToAdd));
  return { path: updated, insertIndex: separator === -1 ? -1 : separator + 1 };
}

export interface ModulePathRoots {
  readonly documents: string;
  readonly programFiles: string;
  readonly psHome: string;
}

export function powerShellModulePath(inherited: string, roots: ModulePathRoots): string {
  const personal = `${roots.documents}\\PowerShell\\Modules`;
  const shared = `${roots.programFiles}\\PowerShell\\Modules`;
  const psHomeModules = `${roots.psHome.toLowerCase().replace('\\syswow64\\', '\\system32\\')}\\Modules`;
  let state = { path: inherited, insertIndex: 0 };
  for (const entry of [personal, shared, psHomeModules]) state = updatePath(state.path, entry, state.insertIndex);
  return state.path;
}

export interface ModuleFileSystem {
  exists(path: string): boolean;
  isDirectory(path: string): boolean;
  listDir(path: string): readonly { name: string }[];
  readFile(path: string): string;
}

export interface InstalledModule {
  readonly name: string;
  readonly version: string;
  readonly manifestPath: string;
  readonly exportedFunctions: readonly string[];
  readonly exportedCmdlets: readonly string[];
  readonly moduleType: 'Manifest' | 'Script' | 'Binary';
  readonly compatibleEditions: readonly string[];
}

function manifestValue(manifest: string, key: string): string | null {
  const match = new RegExp(`^\\s*${key}\\s*=\\s*(.+)$`, 'im').exec(manifest);
  return match === null ? null : match[1].trim();
}

function quotedStrings(value: string): string[] {
  return [...value.matchAll(/'([^']*)'|"([^"]*)"/g)].map(match => match[1] ?? match[2]);
}

function compareVersions(left: string, right: string): number {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = (a[index] ?? -1) - (b[index] ?? -1);
    if (difference !== 0) return difference;
  }
  return 0;
}

function moduleTypeOf(rootModule: string | undefined): InstalledModule['moduleType'] {
  if (rootModule === undefined || rootModule === '') return 'Manifest';
  return /\.psm1$/i.test(rootModule) ? 'Script' : 'Binary';
}

function readManifest(fs: ModuleFileSystem, name: string, manifestPath: string, folderVersion: string | null): InstalledModule | null {
  if (!fs.exists(manifestPath) || fs.isDirectory(manifestPath)) return null;
  const manifest = fs.readFile(manifestPath);
  const declared = manifestValue(manifest, 'ModuleVersion');
  const version = declared === null ? '0.0' : quotedStrings(declared)[0] ?? '0.0';
  if (folderVersion !== null && compareVersions(folderVersion, version) !== 0) return null;
  const listed = (key: string): string[] => quotedStrings(manifestValue(manifest, key) ?? '');
  return {
    name, version, manifestPath,
    exportedFunctions: listed('FunctionsToExport'),
    exportedCmdlets: listed('CmdletsToExport'),
    moduleType: moduleTypeOf(listed('RootModule')[0] ?? listed('ModuleToProcess')[0]),
    compatibleEditions: listed('CompatiblePSEditions'),
  };
}

function moduleBases(modulePath: string): string[] {
  return modulePath.split(PATH_SEPARATOR).map(trimmedEntry).filter(entry => entry !== '');
}

function modulesInFolder(fs: ModuleFileSystem, base: string, name: string): InstalledModule[] {
  const folder = `${base}\\${name}`;
  if (!fs.exists(folder) || !fs.isDirectory(folder)) return [];
  const versions = fs.listDir(folder)
    .map(entry => entry.name)
    .filter(entry => /^\d+(\.\d+){1,3}$/.test(entry) && fs.isDirectory(`${folder}\\${entry}`))
    .sort((left, right) => compareVersions(right, left));
  return [
    ...versions.map(version => readManifest(fs, name, `${folder}\\${version}\\${name}.psd1`, version)),
    readManifest(fs, name, `${folder}\\${name}.psd1`, null),
  ].filter(module => module !== null);
}

export function findInstalledModule(fs: ModuleFileSystem, modulePath: string, name: string): InstalledModule | null {
  for (const base of moduleBases(modulePath)) {
    const [newest] = modulesInFolder(fs, base, name);
    if (newest !== undefined) return newest;
  }
  return null;
}

export function installedModules(fs: ModuleFileSystem, modulePath: string): InstalledModule[] {
  return moduleBases(modulePath)
    .filter(base => fs.exists(base) && fs.isDirectory(base))
    .flatMap(base => fs.listDir(base)
      .map(entry => entry.name)
      .sort((left, right) => left.localeCompare(right))
      .flatMap(name => modulesInFolder(fs, base, name)));
}
