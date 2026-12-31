import type { VirtualFileSystem } from '../VirtualFileSystem';
import { filesBelow } from '../fs/FilesBelow';

interface BootFile {
  readonly path: string;
  readonly type: string;
  readonly mode: number;
  readonly uid: number;
  readonly gid: number;
  readonly content: string;
}

const KERNEL_TREES = new Set(['dev', 'proc', 'sys']);

const filesByImage = new WeakMap<object, readonly BootFile[]>();

function filesOnDisk(vfs: VirtualFileSystem): BootFile[] {
  const roots = (vfs.listDirectory('/') ?? []).filter(({ name, inode }) => inode.type === 'directory' && !KERNEL_TREES.has(name) && !/^\.+$/.test(name));
  return roots.flatMap(({ name }) => [...filesBelow(vfs, `/${name}`)]).map(({ path, inode }) => ({
    path, type: inode.type, mode: inode.permissions, uid: inode.uid, gid: inode.gid,
    content: inode.type === 'symlink' ? vfs.linkTarget(inode) : inode.type === 'file' ? inode.content : '',
  }));
}

function sameFile(a: BootFile | undefined, b: BootFile): boolean {
  return a !== undefined && a.type === b.type && a.mode === b.mode && a.uid === b.uid && a.gid === b.gid && a.content === b.content;
}

function putBack(vfs: VirtualFileSystem, { path, type, mode, uid, gid, content }: BootFile): void {
  if (type === 'symlink') { vfs.createSymlink(path, content, uid, gid); return; }
  if (!vfs.existsNoFollow(path)) {
    if (type === 'directory') vfs.mkdir(path, mode, uid, gid);
    else vfs.writeFile(path, content, uid, gid, 0);
  }
  vfs.chown(path, uid, gid);
  vfs.chmod(path, mode);
}

export function haveFirstBootFiles(image: object, vfs: VirtualFileSystem, bootPass: () => void): void {
  const known = filesByImage.get(image);
  if (known !== undefined) { for (const file of known) putBack(vfs, file); return; }
  const before = new Map(filesOnDisk(vfs).map((file) => [file.path, file]));
  bootPass();
  filesByImage.set(image, filesOnDisk(vfs).filter((file) => !sameFile(before.get(file.path), file)));
}
