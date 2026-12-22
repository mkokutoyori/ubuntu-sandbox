import type { VirtualFileSystem } from './VirtualFileSystem';
import type { PathActor } from './VfsPath';

type FileAccess = Pick<VirtualFileSystem,
  | 'resolveInode' | 'lstat' | 'exists' | 'existsNoFollow' | 'getType'
  | 'readFile' | 'readFileBytes' | 'readBytesAt' | 'listDirectory' | 'walkFind' | 'find' | 'globExpand'
  | 'readRefusal' | 'removalRefusal' | 'absenceOf'
  | 'deleteFile' | 'rmdir' | 'rmrf'>;

function guarded(vfs: VirtualFileSystem, actor: () => PathActor): FileAccess {
  const at = (path: string) => vfs.path(path, '/', actor());
  const reachable = (path: string): boolean => at(path).isReachable();
  const readable = (path: string): boolean => {
    const entry = at(path);
    return (entry.isReachable() && !vfs.exists(path)) || entry.canRead();
  };
  const listable = (path: string): boolean => at(path).openRefusal() === null;
  const removable = (path: string): boolean => at(path).removalRefusal() === null;
  return {
    resolveInode: (path, followSymlinks = true, maxDepth) => (reachable(path) ? vfs.resolveInode(path, followSymlinks, maxDepth) : null),
    lstat: (path) => (reachable(path) ? vfs.lstat(path) : null),
    exists: (path) => reachable(path) && vfs.exists(path),
    existsNoFollow: (path) => reachable(path) && vfs.existsNoFollow(path),
    getType: (path, followSymlinks = true) => (reachable(path) ? vfs.getType(path, followSymlinks) : null),
    readFile: (path) => (readable(path) ? vfs.readFile(path) : null),
    readFileBytes: (path, count) => (readable(path) ? vfs.readFileBytes(path, count) : ''),
    readBytesAt: (path, offset, count) => (readable(path) ? vfs.readBytesAt(path, offset, count) : null),
    listDirectory: (path) => (readable(path) ? vfs.listDirectory(path) : null),
    walkFind: (start, options, visit) => vfs.walkFind(start, { ...options, mayList: listable }, visit),
    globExpand: (pattern, cwd, options) => vfs.globExpand(pattern, cwd, options, { mayList: listable, mayReach: reachable }),
    find: (start, options) => vfs.find(start, { ...options, mayList: listable }),
    readRefusal: (path) => at(path).openRefusal(),
    removalRefusal: (path) => at(path).removalRefusal(),
    absenceOf: (path) => at(path).absence(),
    deleteFile: (path) => removable(path) && vfs.deleteFile(path),
    rmdir: (path) => removable(path) && vfs.rmdir(path),
    rmrf: (path) => removable(path) && vfs.rmrf(path),
  };
}

export function userFileView(vfs: VirtualFileSystem, actor: () => PathActor): VirtualFileSystem {
  return withOverrides(vfs, guarded(vfs, actor));
}

export function withOverrides<Target extends object>(target: Target, overrides: Partial<Target>): Target {
  const bound = new Map<PropertyKey, unknown>();
  return new Proxy(target, {
    get(original, name) {
      if (Object.prototype.hasOwnProperty.call(overrides, name)) return Reflect.get(overrides, name);
      const value: unknown = Reflect.get(original, name, original);
      if (typeof value !== 'function') return value;
      const known = bound.get(name);
      if (known !== undefined) return known;
      const method: unknown = value.bind(original);
      bound.set(name, method);
      return method;
    },
    set: (original, name, value) => Reflect.set(original, name, value, original),
  });
}
