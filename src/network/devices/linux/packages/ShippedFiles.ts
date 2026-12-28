import type { VirtualFileSystem } from '../VirtualFileSystem';
import { PACKAGE_DB } from './PackageDatabase';
import { packagePaths, type ShippedFile } from './PackageInfo';

let namesByDirectory: ReadonlyMap<string, readonly string[]> | null = null;

function everyPackagePath(): ReadonlyMap<string, readonly string[]> {
  const found = new Map<string, string[]>();
  for (const path of new Set(PACKAGE_DB.flatMap((entry) => packagePaths(entry)))) {
    const slash = path.lastIndexOf('/');
    const directory = path.slice(0, slash);
    const names = found.get(directory);
    if (names === undefined) found.set(directory, [path.slice(slash + 1)]);
    else names.push(path.slice(slash + 1));
  }
  return found;
}

export function captureShippedFiles(vfs: VirtualFileSystem): ReadonlyMap<string, ShippedFile> {
  namesByDirectory ??= everyPackagePath();
  const shipped = new Map<string, ShippedFile>();
  for (const [directory, names] of namesByDirectory) {
    const place = vfs.resolveInode(directory);
    if (place?.type !== 'directory') continue;
    for (const name of names) {
      const inode = vfs.getInode(place.children.get(name) ?? 0);
      if (inode?.type !== 'file') continue;
      const path = `${directory}/${name}`;
      const content = vfs.readFile(path);
      if (content !== null) shipped.set(path, { content, mode: inode.permissions });
    }
  }
  return shipped;
}
