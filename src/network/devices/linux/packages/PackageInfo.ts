import type { VirtualFileSystem } from '../VirtualFileSystem';
import { md5 } from '../../../../crypto/hash/md5';
import { bytesToHex } from '../../../../crypto/encoding';
import { toBytes } from '../coreutils/CoreutilsKit';
import { commandsOfPackage } from '../commands/LinuxCommandPackages';
import { STANDARD_BIN_PATHS } from '../service/CriticalFiles';
import type { PackageEntry } from './PackageDatabase';
import { JAMMY_CONTROL } from './PackageControl';
import { CONFIGURATION_FILES_BY_PACKAGE } from '../system/PackagedConfigurationFiles';
import { FILES_OUTSIDE_THE_ARCHIVE } from './PackagedFiles';
import { packageContents } from './PackageContents';
import { initScriptsOf } from '../service/InitScripts';
import { policyFilesOf } from '../apparmor/PolicyImage';
import { initScriptPath } from '../service/RcLinks';
import { DPKG_ADMINDIR } from './StatOverrideDatabase';

export const DPKG_INFO_DIRECTORY = `${DPKG_ADMINDIR}/info`;
export const NATIVE_ARCHITECTURE = 'amd64';
const INFO_FORMAT = '1\n';

export interface FileHash {
  readonly path: string;
  readonly md5: string;
}

export interface ShippedFile {
  readonly content: string;
  readonly mode: number;
}

export interface PackageInfoHost {
  readonly vfs: VirtualFileSystem;
  shippedFile?(path: string): ShippedFile | undefined;
}

export function packageDisplayName(entry: PackageEntry): string {
  return JAMMY_CONTROL[entry.name]?.multiArch === 'same' ? `${entry.name}:${NATIVE_ARCHITECTURE}` : entry.name;
}

export function infoFilePath(entry: PackageEntry, type: string): string {
  return `${DPKG_INFO_DIRECTORY}/${packageDisplayName(entry)}.${type}`;
}

export function md5OfText(content: string): string {
  return bytesToHex(md5(toBytes(content)));
}

const imageFileHashes = new Map<string, string>();

function md5OfImageFile(content: string): string {
  const known = imageFileHashes.get(content);
  if (known !== undefined) return known;
  const hash = md5OfText(content);
  imageFileHashes.set(content, hash);
  return hash;
}

const mergedTwin = (path: string): string => (path.startsWith('/usr/') ? path.slice('/usr'.length) : `/usr${path}`);

const pathsByPackage = new WeakMap<PackageEntry, readonly string[]>();

export function packagePaths(entry: PackageEntry): readonly string[] {
  const known = pathsByPackage.get(entry);
  if (known !== undefined) return known;
  const paths = Object.freeze(computePackagePaths(entry));
  pathsByPackage.set(entry, paths);
  return paths;
}

function computePackagePaths(entry: PackageEntry): string[] {
  const programs = commandsOfPackage(entry.name)
    .map((command) => STANDARD_BIN_PATHS[command])
    .filter((path): path is string => path !== undefined);
  const declared = [...programs, ...(entry.programFiles ?? []), ...(entry.files ?? []), ...(FILES_OUTSIDE_THE_ARCHIVE[entry.name] ?? []),
    ...(CONFIGURATION_FILES_BY_PACKAGE[entry.name] ?? []).map(({ path }) => path),
    ...initScriptsOf(entry.name).map((script) => initScriptPath(script.name)), ...policyFilesOf(entry.name)];
  const contents = packageContents(entry.name) ?? [];
  const archived = new Set(contents);
  return [...new Set([...contents, ...declared.filter((path) => !archived.has(mergedTwin(path)))])];
}

function isConffile(path: string): boolean {
  return path.startsWith('/etc/');
}

function withDirectories(paths: readonly string[]): string[] {
  const listed: string[] = ['/.'];
  const seen = new Set<string>();
  for (const path of [...paths].sort()) {
    const parts = path.split('/').slice(1);
    for (let depth = 1; depth <= parts.length; depth++) {
      const prefix = `/${parts.slice(0, depth).join('/')}`;
      if (seen.has(prefix)) continue;
      seen.add(prefix);
      listed.push(prefix);
    }
  }
  return listed;
}

const ALTERNATIVES_DIRECTORY = '/etc/alternatives/';

function listOf(vfs: VirtualFileSystem, entry: PackageEntry, present: readonly string[]): string[] {
  const contents = packageContents(entry.name);
  if (contents === null) return withDirectories(present);
  const archived = new Set(contents);
  const added = present.filter((path) => {
    if (archived.has(path) || isConffile(path)) return false;
    const inode = vfs.lstat(path);
    return inode?.type !== 'symlink' || !inode.target.startsWith(ALTERNATIVES_DIRECTORY);
  });
  return ['/.', ...contents, ...added];
}

function infoLines(vfs: VirtualFileSystem, path: string): string[] {
  return (vfs.readFile(path) ?? '').split('\n').filter((line) => line !== '');
}

export function listedPaths(vfs: VirtualFileSystem, entry: PackageEntry): string[] {
  return infoLines(vfs, infoFilePath(entry, 'list'));
}

export function packagedHashes(vfs: VirtualFileSystem, entry: PackageEntry): FileHash[] {
  return infoLines(vfs, infoFilePath(entry, 'md5sums')).map((line) => ({ md5: line.slice(0, 32), path: `/${line.slice(34)}` }));
}

export function hasPackageInfo(vfs: VirtualFileSystem, entry: PackageEntry): boolean {
  return vfs.exists(infoFilePath(entry, 'list'));
}

const lastWritten = new Map<string, string>();

export function writeDpkgText(vfs: VirtualFileSystem, path: string, text: string): void {
  const known = lastWritten.get(path);
  const held = known === text ? known : text;
  lastWritten.set(path, held);
  vfs.writeFile(path, held, 0, 0, 0o022);
}

function writeInfo(vfs: VirtualFileSystem, path: string, lines: readonly string[]): void {
  writeDpkgText(vfs, path, lines.map((line) => `${line}\n`).join(''));
}

export function writePackageInfo(host: PackageInfoHost, entry: PackageEntry): FileHash[] {
  const { vfs } = host;
  if (!vfs.exists(DPKG_INFO_DIRECTORY)) {
    vfs.mkdirp(DPKG_INFO_DIRECTORY, 0o755, 0, 0);
    vfs.writeFile(`${DPKG_INFO_DIRECTORY}/format`, INFO_FORMAT, 0, 0, 0o022);
  }
  const conffiles: FileHash[] = [];
  const programs: FileHash[] = [];
  const paths = packagePaths(entry).filter((path) => vfs.exists(path) || host.shippedFile?.(path) !== undefined).sort();
  for (const path of paths) {
    if (vfs.lstat(path)?.type === 'symlink') continue;
    const shipped = host.shippedFile?.(path)?.content;
    const content = shipped ?? vfs.readFile(path);
    if (content === null) continue;
    (isConffile(path) ? conffiles : programs).push({ path, md5: shipped === undefined ? md5OfText(content) : md5OfImageFile(content) });
  }
  writeInfo(vfs, infoFilePath(entry, 'list'), listOf(vfs, entry, paths));
  writeInfo(vfs, infoFilePath(entry, 'md5sums'), programs.map((file) => `${file.md5}  ${file.path.slice(1)}`));
  if (conffiles.length > 0) writeInfo(vfs, infoFilePath(entry, 'conffiles'), conffiles.map((file) => file.path));
  return conffiles;
}

export function forgetPackageInfo(vfs: VirtualFileSystem, entry: PackageEntry, conffiles: readonly FileHash[]): void {
  for (const type of ['list', 'md5sums', 'conffiles']) {
    const path = infoFilePath(entry, type);
    if (type === 'list' && conffiles.length > 0) writeInfo(vfs, path, withDirectories(conffiles.map((file) => file.path)));
    else if (vfs.exists(path)) vfs.deleteFile(path);
  }
}
