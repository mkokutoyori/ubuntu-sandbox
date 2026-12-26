import type { VirtualFileSystem } from '../VirtualFileSystem';
import { MAILDROP_DIRECTORY } from './PostfixFiles';
import type { Maildrop } from './PostfixService';

export function maildropDirectory(vfs: VirtualFileSystem): Maildrop {
  return {
    store: (name, uid, text) => {
      const path = `${MAILDROP_DIRECTORY}/${name}`;
      vfs.writeFile(path, text, 0, 0, 0o077);
      vfs.chown(path, uid, vfs.lstat(MAILDROP_DIRECTORY)?.gid ?? 0);
      vfs.chmod(path, 0o744);
    },
    list: () => (vfs.listDirectory(MAILDROP_DIRECTORY) ?? [])
      .filter(({ name, inode }) => name !== '.' && name !== '..' && inode.type === 'file')
      .map(({ name, inode }) => ({ name, uid: inode.uid, queuedAtMs: inode.mtime, text: vfs.readFile(`${MAILDROP_DIRECTORY}/${name}`) ?? '' })),
    remove: (name) => { vfs.deleteFile(`${MAILDROP_DIRECTORY}/${name}`); },
  };
}
