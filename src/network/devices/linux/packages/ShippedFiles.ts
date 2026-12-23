import type { VirtualFileSystem } from '../VirtualFileSystem';
import { PACKAGE_DB } from './PackageDatabase';
import { packagePaths, type ShippedFile } from './PackageInfo';

let everyPackagePath: readonly string[] | null = null;

export function captureShippedFiles(vfs: VirtualFileSystem): ReadonlyMap<string, ShippedFile> {
  everyPackagePath ??= [...new Set(PACKAGE_DB.flatMap((entry) => packagePaths(entry)))];
  const shipped = new Map<string, ShippedFile>();
  for (const path of everyPackagePath) {
    const inode = vfs.lstat(path);
    const content = inode?.type === 'file' ? vfs.readFile(path) : null;
    if (inode && content !== null) shipped.set(path, { content, mode: inode.permissions });
  }
  return shipped;
}
