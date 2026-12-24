import type { VirtualFileSystem } from '../VirtualFileSystem';

const childrenOf = (vfs: VirtualFileSystem, directory: string): string[] =>
  (vfs.listDirectory(directory) ?? []).map((entry) => entry.name).filter((name) => name !== '.' && name !== '..').map((name) => `${directory}/${name}`);

export function copyTree(vfs: VirtualFileSystem, from: string, to: string, owner: { uid: number; gid: number }): void {
  for (const source of childrenOf(vfs, from)) {
    const inode = vfs.lstat(source);
    const target = `${to}/${source.slice(source.lastIndexOf('/') + 1)}`;
    if (inode === null || vfs.existsNoFollow(target)) continue;
    if (inode.type === 'directory') {
      vfs.mkdir(target, inode.permissions & 0o7777, owner.uid, owner.gid);
      copyTree(vfs, source, target, owner);
    } else if (inode.type === 'symlink') {
      vfs.createSymlink(target, vfs.linkTarget(inode), owner.uid, owner.gid);
    } else {
      vfs.createFileAt(target, vfs.readFile(source) ?? '', inode.permissions & 0o7777, owner.uid, owner.gid);
    }
  }
}

export function chownTree(
  vfs: VirtualFileSystem, root: string, former: { uid: number; gid: number }, next: { uid: number | null; gid: number | null },
): void {
  for (const path of childrenOf(vfs, root)) {
    if (vfs.lstat(path)?.type === 'directory') chownTree(vfs, path, former, next);
    else chownOne(vfs, path, former, next);
  }
  chownOne(vfs, root, former, next);
}

function chownOne(
  vfs: VirtualFileSystem, path: string, former: { uid: number; gid: number }, next: { uid: number | null; gid: number | null },
): void {
  const inode = vfs.lstat(path);
  if (inode === null) return;
  const uid = next.uid !== null && inode.uid === former.uid ? next.uid : inode.uid;
  const gid = next.gid !== null && inode.gid === former.gid ? next.gid : inode.gid;
  if (uid !== inode.uid || gid !== inode.gid) vfs.chown(path, uid, gid, false);
}
