import type { VirtualFileSystem } from '../VirtualFileSystem';
import { PACKAGE_DB } from './PackageDatabase';
import { packagePaths, type ShippedFile } from './PackageInfo';

type ShippedFiles = ReadonlyMap<string, ShippedFile>;

const REMEMBERED_CAPTURES = 4;

let namesByDirectory: ReadonlyMap<string, readonly string[]> | null = null;
const lastShipped = new Map<string, ShippedFile>();
let lastCaptures: readonly ShippedFiles[] = [];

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

function sharedRecord(path: string, content: string, mode: number): ShippedFile {
  const known = lastShipped.get(path);
  if (known?.mode === mode && known.content === content) return known;
  const record = { content, mode };
  lastShipped.set(path, record);
  return record;
}

function sharedCapture(shipped: ShippedFiles): ShippedFiles {
  const twin = lastCaptures.find((known) => known.size === shipped.size && [...shipped].every(([path, file]) => known.get(path) === file));
  if (twin !== undefined) return twin;
  lastCaptures = [shipped, ...lastCaptures].slice(0, REMEMBERED_CAPTURES);
  return shipped;
}

export function captureShippedFiles(vfs: VirtualFileSystem): ShippedFiles {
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
      if (content !== null) shipped.set(path, sharedRecord(path, content, inode.permissions));
    }
  }
  return sharedCapture(shipped);
}
