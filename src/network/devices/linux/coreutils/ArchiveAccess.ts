import type { PathActor } from '../VfsPath';
import type { VirtualFileSystem } from '../VirtualFileSystem';

export interface ArchiveAccess {
  stat(path: string): string | null;
  read(path: string): string | null;
  write(path: string): string | null;
  create(path: string): string | null;
  remove(path: string): string | null;
  changeAttributes(path: string): string | null;
}

const NOT_PERMITTED = 'Operation not permitted';
const DENIED = 'Permission denied';
const MISSING = 'No such file or directory';

export const UNRESTRICTED_ACCESS: ArchiveAccess = {
  stat: () => null, read: () => null, write: () => null, create: () => null, remove: () => null, changeAttributes: () => null,
};

export function archiveAccessOf(vfs: VirtualFileSystem, actor: PathActor): ArchiveAccess {
  const at = (path: string) => vfs.path(path, '/', actor);
  const create = (path: string): string | null => {
    const parent = at(path).parent();
    if (parent.inode() === null) return MISSING;
    if (!parent.isDirectory()) return 'Not a directory';
    if (actor.uid !== 0 && !parent.isWritableDir()) return DENIED;
    return vfs.mayCreate(path) === null ? null : NOT_PERMITTED;
  };
  return {
    stat: (path) => (path === '/' || at(path).parent().inode() === null || at(path).parent().canExecute() ? null : DENIED),
    read: (path) => {
      const entry = at(path);
      if (!entry.canRead()) return DENIED;
      return entry.isDirectory() && !entry.canExecute() ? DENIED : null;
    },
    write: (path) => {
      const entry = at(path);
      if (!entry.exists()) return create(path);
      if (entry.isDirectory()) return 'Is a directory';
      if (!entry.canWrite()) return DENIED;
      return vfs.mayOpenForWrite(path, { append: false, truncate: true }) === null ? null : NOT_PERMITTED;
    },
    create,
    remove: (path) => at(path).removalRefusal(),
    changeAttributes: (path) => {
      if (vfs.maySetattr(path, 'attributes') !== null) return NOT_PERMITTED;
      return at(path).ownedByActor() ? null : NOT_PERMITTED;
    },
  };
}
