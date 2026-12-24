import type { VirtualFileSystem } from '../../VirtualFileSystem';
import { LASTLOG_RECORD_SIZE } from '../../login/LastlogTool';
import type { ShadowRun } from './ShadowToolKit';

interface Ids { readonly uid: number; readonly gid: number }

export function chownTree(vfs: VirtualFileSystem, path: string, from: Ids, to: { readonly uid?: number; readonly gid?: number }): void {
  const inode = vfs.lstat(path);
  if (inode === null) return;
  if (inode.type === 'directory') {
    for (const name of [...inode.children.keys()]) {
      if (name !== '.' && name !== '..') chownTree(vfs, `${path.replace(/\/$/, '')}/${name}`, from, to);
    }
  }
  const uid = to.uid !== undefined && inode.uid === from.uid ? to.uid : inode.uid;
  const gid = to.gid !== undefined && inode.gid === from.gid ? to.gid : inode.gid;
  if (uid !== inode.uid || gid !== inode.gid) vfs.chown(path, uid, gid, false);
}

const DEFAULT_LASTLOG_UID_MAX = 0xffffffff;
const offsetOf = (uid: number): number => uid * LASTLOG_RECORD_SIZE;

function lastlogSize(run: ShadowRun, uid: number): number | null {
  return uid > run.numberDefinition('LASTLOG_UID_MAX', DEFAULT_LASTLOG_UID_MAX) ? null : run.host.lastlog.size();
}

export function copyLastlogRecord(run: ShadowRun, from: number, to: number): void {
  const size = lastlogSize(run, to);
  if (size === null) return;
  const whole = size >= offsetOf(from + 1);
  if (!whole && size < offsetOf(to + 1)) return;
  const record = whole ? run.host.lastlog.readAt(offsetOf(from), LASTLOG_RECORD_SIZE) : new Uint8Array(LASTLOG_RECORD_SIZE);
  run.host.lastlog.writeAt(offsetOf(to), record);
}

export function clearLastlogRecord(run: ShadowRun, uid: number): void {
  const size = lastlogSize(run, uid);
  if (size === null || size <= offsetOf(uid)) return;
  run.host.lastlog.writeAt(offsetOf(uid), new Uint8Array(Math.min(size - offsetOf(uid), LASTLOG_RECORD_SIZE)));
}

export function resetLastlogRecord(run: ShadowRun, uid: number): void {
  if (lastlogSize(run, uid) === null) return;
  run.host.lastlog.writeAt(offsetOf(uid), new Uint8Array(LASTLOG_RECORD_SIZE));
}

export function copySkeleton(vfs: VirtualFileSystem, from: string, to: string, owner: Ids): void {
  const source = vfs.resolveInode(from);
  if (source === null || source.type !== 'directory') return;
  for (const name of source.children.keys()) {
    if (name === '.' || name === '..') continue;
    const [origin, target] = [`${from.replace(/\/$/, '')}/${name}`, `${to.replace(/\/$/, '')}/${name}`];
    const entry = vfs.lstat(origin);
    if (entry === null || vfs.lstat(target) !== null) continue;
    const mode = entry.permissions & 0o7777;
    if (entry.type === 'directory') {
      vfs.mkdirp(target, mode, owner.uid, owner.gid);
      copySkeleton(vfs, origin, target, owner);
    } else if (entry.type === 'symlink') {
      vfs.createSymlink(target, entry.target, owner.uid, owner.gid);
    } else {
      vfs.createFileAt(target, entry.content, mode, owner.uid, owner.gid);
    }
  }
}
