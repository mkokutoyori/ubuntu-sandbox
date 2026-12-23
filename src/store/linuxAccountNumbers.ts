import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

const PASSWD = '/etc/passwd';
const GROUP = '/etc/group';

type Renumbering = ReadonlyMap<number, number>;

function idsByName(database: string | null): Map<string, number> {
  const ids = new Map<string, number>();
  for (const line of (database ?? '').split('\n')) {
    const [name, , id] = line.split(':');
    if (name && id !== undefined && /^\d+$/.test(id)) ids.set(name, Number(id));
  }
  return ids;
}

function renumbering(factory: string | null, saved: string | null): Renumbering {
  const wanted = idsByName(saved);
  const moved = new Map<number, number>();
  for (const [name, id] of idsByName(factory)) {
    const target = wanted.get(name);
    if (target !== undefined && target !== id) moved.set(id, target);
  }
  return moved;
}

export function followSavedAccountNumbers(vfs: VirtualFileSystem, savedDatabase: (path: string) => string | null): void {
  const uids = renumbering(vfs.readFile(PASSWD), savedDatabase(PASSWD));
  const gids = renumbering(vfs.readFile(GROUP), savedDatabase(GROUP));
  if (uids.size === 0 && gids.size === 0) return;
  for (const path of vfs.find('/', {})) {
    const inode = vfs.resolveInode(path, false);
    if (inode === null) continue;
    Object.assign(inode, { uid: uids.get(inode.uid) ?? inode.uid, gid: gids.get(inode.gid) ?? inode.gid });
  }
}
