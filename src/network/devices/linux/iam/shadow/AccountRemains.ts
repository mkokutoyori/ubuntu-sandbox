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

function recordsReach(run: ShadowRun, uid: number): Uint8Array | null {
  return uid > run.numberDefinition('LASTLOG_UID_MAX', DEFAULT_LASTLOG_UID_MAX) ? null : run.host.lastlog.read();
}

export function copyLastlogRecord(run: ShadowRun, from: number, to: number): void {
  const bytes = recordsReach(run, to);
  if (bytes === null) return;
  const whole = bytes.length >= offsetOf(from + 1);
  if (!whole && bytes.length < offsetOf(to + 1)) return;
  const record = whole ? bytes.slice(offsetOf(from), offsetOf(from + 1)) : new Uint8Array(LASTLOG_RECORD_SIZE);
  const next = new Uint8Array(Math.max(bytes.length, offsetOf(to + 1)));
  next.set(bytes);
  next.set(record, offsetOf(to));
  run.host.lastlog.write(next);
}

export function clearLastlogRecord(run: ShadowRun, uid: number): void {
  const bytes = recordsReach(run, uid);
  if (bytes === null || bytes.length <= offsetOf(uid)) return;
  const next = bytes.slice();
  next.fill(0, offsetOf(uid), Math.min(bytes.length, offsetOf(uid + 1)));
  run.host.lastlog.write(next);
}

export function resetLastlogRecord(run: ShadowRun, uid: number): void {
  const bytes = recordsReach(run, uid);
  if (bytes === null) return;
  const next = new Uint8Array(Math.max(bytes.length, offsetOf(uid + 1)));
  next.set(bytes);
  next.fill(0, offsetOf(uid), offsetOf(uid + 1));
  run.host.lastlog.write(next);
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
