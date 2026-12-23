import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { Errno } from '@/network/core/Errno';
import type { PamFileOwner, PamFileStat, PamWritableFiles } from './PamLinuxHost';

const ROOT = 0;
const UMASK = 0o022;
const DIRECTORY_MODE = 0o755;
const SECRET_MODE = 0o400;

export class LinuxPamFiles implements PamWritableFiles {
  constructor(private readonly vfs: VirtualFileSystem) {}

  writeFile(path: string, content: string): boolean {
    return this.vfs.writeFile(path, content, ROOT, ROOT, UMASK);
  }

  exists(path: string): boolean {
    return this.vfs.exists(path);
  }

  stat(path: string): PamFileStat | null {
    const inode = this.vfs.resolveInode(path);
    if (inode === null) return null;
    return {
      mode: inode.permissions,
      regular: inode.type === 'file',
      directory: inode.type === 'directory',
      size: inode.size,
      accessTime: inode.atime,
      modifyTime: inode.mtime,
      uid: inode.uid,
      inode: inode.id,
    };
  }

  mkdirp(path: string): void {
    this.vfs.mkdirp(path, DIRECTORY_MODE, ROOT, ROOT);
  }

  listDirectory(path: string): readonly string[] | null {
    const entries = this.vfs.listDirectory(path);
    return entries === null ? null : entries.map((entry) => entry.name);
  }

  remove(path: string): void {
    this.vfs.deleteFile(path);
  }

  readAs(path: string, owner: PamFileOwner): { readonly content: string } | { readonly errno: Errno } {
    const place = this.vfs.path(path, '/', owner);
    if (!place.isReachable()) return { errno: 'EACCES' };
    if (!place.exists()) return { errno: 'ENOENT' };
    return place.canRead() ? { content: this.vfs.readFile(path) ?? '' } : { errno: 'EACCES' };
  }

  replaceAs(path: string, content: string, owner: PamFileOwner): Errno | null {
    const directory = this.vfs.path(path, '/', owner).parent();
    if (!directory.isWritableDir()) return 'EACCES';
    const refused = this.vfs.mayDelete(path) ?? this.vfs.mayCreate(path);
    if (refused !== null) return refused;
    if (!this.vfs.hasRoomFor(path, content, false)) return 'ENOSPC';
    this.vfs.deleteFile(path);
    return this.vfs.createFileAt(path, content, SECRET_MODE, owner.uid, owner.gid) === null ? 'EIO' : null;
  }
}
