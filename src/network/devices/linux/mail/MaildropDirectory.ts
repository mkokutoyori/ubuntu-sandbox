import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { Maildrop } from './PostfixService';

const MAILDROP = '/var/spool/postfix/maildrop';

export function maildropDirectory(vfs: VirtualFileSystem): Maildrop {
  return {
    store: (name, uid, text) => {
      vfs.mkdirp(MAILDROP, 0o755, 0, 0);
      const path = `${MAILDROP}/${name}`;
      vfs.writeFile(path, text, 0, 0, 0o077);
      vfs.chown(path, uid);
      vfs.chmod(path, 0o744);
    },
    list: () => (vfs.listDirectory(MAILDROP) ?? [])
      .filter(({ name, inode }) => name !== '.' && name !== '..' && inode.type === 'file')
      .map(({ name, inode }) => ({ name, uid: inode.uid, queuedAtMs: inode.mtime, text: vfs.readFile(`${MAILDROP}/${name}`) ?? '' })),
    remove: (name) => { vfs.deleteFile(`${MAILDROP}/${name}`); },
  };
}
