import type { VirtualFileSystem } from '../VirtualFileSystem';
import { canonicalBinPath } from '../service/CriticalFiles';
import { decodedPaths, packageContents } from './PackageContents';
import { PACKAGE_DB, type PackageEntry } from './PackageDatabase';
import { PACKAGE_FILE_TIMES, TIMES_OF_FILES_LISTED_BY_NO_PACKAGE } from './PackageFileTimes';
import { programPathsOf } from './PackageInfo';

const archived = new WeakMap<PackageEntry, ReadonlyMap<string, number>>();

function listedTimes(coded: Readonly<Record<number, string>>): [path: string, seconds: number][] {
  return Object.entries(coded).flatMap(([seconds, paths]) => decodedPaths(paths).map((path): [string, number] => [canonicalBinPath(path), Number(seconds)]));
}

function archivedTimes(entry: PackageEntry): ReadonlyMap<string, number> {
  const known = archived.get(entry);
  if (known !== undefined) return known;
  const times = new Map<string, number>();
  const dates = PACKAGE_FILE_TIMES[entry.name];
  if (dates !== undefined) {
    for (const path of [...packageContents(entry.name) ?? [], ...programPathsOf(entry)]) times.set(canonicalBinPath(path), dates.unpacked);
    for (const [path, seconds] of listedTimes(dates.older ?? {})) times.set(path, seconds);
  }
  archived.set(entry, times);
  return times;
}

function modifiedAt(entry: PackageEntry, version: string, imageTime: number): number {
  const dates = PACKAGE_FILE_TIMES[entry.name];
  return (version !== entry.version && imageTime === dates.unpacked ? dates.upgraded ?? imageTime : imageTime) * 1000;
}

export function dateUnpackedFiles(vfs: VirtualFileSystem, entry: PackageEntry, version: string, wasThere: (path: string) => boolean): void {
  for (const [path, seconds] of archivedTimes(entry)) {
    const inode = wasThere(path) ? null : vfs.lstat(path);
    if (inode !== null && inode.type !== 'directory') inode.mtime = modifiedAt(entry, version, seconds);
  }
}

let imageTimes: ReadonlyMap<string, number> | null = null;

export function dateImageFiles(vfs: VirtualFileSystem): void {
  imageTimes ??= new Map([...listedTimes(TIMES_OF_FILES_LISTED_BY_NO_PACKAGE), ...PACKAGE_DB.flatMap((entry) => [...archivedTimes(entry)])].map(([path, seconds]) => [path, seconds * 1000]));
  vfs.dateFromArchive(imageTimes);
}
