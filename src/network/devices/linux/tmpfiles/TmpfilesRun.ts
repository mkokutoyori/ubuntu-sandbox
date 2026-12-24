import type { INode, VirtualFileSystem } from '../VirtualFileSystem';
import { strerror } from '@/network/core/Errno';
import { isGlob, type AgeField, type TmpfilesConfig, type TmpfilesItem } from './TmpfilesConfig';

export const OPERATION_CREATE = 1;
export const OPERATION_REMOVE = 2;
export const OPERATION_CLEAN = 4;

export interface TmpfilesHost {
  readonly vfs: VirtualFileSystem;
  nowMs(): number;
  isMountPoint(path: string): boolean;
  socketAlive(path: string): boolean;
  run(argv: readonly string[]): { readonly output: string; readonly exitCode: number };
  report(line: string): void;
}

interface ItemGroup {
  readonly items: readonly TmpfilesItem[];
  parent: ItemGroup | null;
  readonly children: ItemGroup[];
}

const CREATABLE_DIRECTORIES = 'dDvqQ';
const PROTECTED_AT_MOUNT_POINT = new Set(['.journal', 'aquota.user', 'aquota.group']);
const STICKY = 0o1000;
const MAX_DEPTH = 256;

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/')) || '/';
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export class TmpfilesRun {
  failed = false;

  constructor(private readonly config: TmpfilesConfig, private readonly host: TmpfilesHost) {}

  perform(operations: number): void {
    const groups = this.linkedGroups();
    for (const phase of [operations & (OPERATION_REMOVE | OPERATION_CLEAN), operations & OPERATION_CREATE]) {
      if (phase !== 0) for (const group of groups) this.processGroup(group, phase);
    }
  }

  private linkedGroups(): ItemGroup[] {
    const byPath = new Map<string, ItemGroup>();
    const groups = [...this.config.items, ...this.config.globs].map(([path, items]) => {
      const group: ItemGroup = { items, parent: null, children: [] };
      if (!byPath.has(path)) byPath.set(path, group);
      return { path, group };
    });
    for (const { path, group } of groups) {
      for (let prefix = parentOf(path); ; prefix = parentOf(prefix)) {
        const parent = byPath.get(prefix);
        if (parent !== undefined && parent !== group) {
          group.parent = parent;
          parent.children.push(group);
          break;
        }
        if (prefix === '/') break;
      }
    }
    return groups.map(({ group }) => group);
  }

  private processGroup(group: ItemGroup, operation: number): void {
    const removing = operation & (OPERATION_REMOVE | OPERATION_CLEAN);
    if ((operation & OPERATION_CREATE) !== 0 && group.parent !== null) this.processGroup(group.parent, OPERATION_CREATE);
    if (removing !== 0) for (const child of group.children) this.processGroup(child, removing);
    for (const item of group.items) this.processItem(item, operation);
  }

  private processItem(item: TmpfilesItem, operation: number): void {
    const todo = operation & ~item.done;
    if (todo === 0) return;
    item.done |= operation;
    if ((operation & OPERATION_CREATE) !== 0) this.create(item);
    if ((operation & OPERATION_REMOVE) !== 0) this.remove(item);
    if ((operation & OPERATION_CLEAN) !== 0) this.clean(item);
  }

  private fail(item: TmpfilesItem, message: string): void {
    this.host.report(message);
    if (!item.mayFail) this.failed = true;
  }

  private instancesOf(item: TmpfilesItem): string[] {
    if (!isGlob(item.path)) return this.host.vfs.existsNoFollow(item.path) ? [item.path] : [];
    return this.host.vfs.globExpand(item.path, '/').filter((path) => this.host.vfs.existsNoFollow(path));
  }

  private *treeUnder(path: string): Generator<string> {
    yield path;
    if (this.host.vfs.lstat(path)?.type !== 'directory') return;
    for (const { name } of this.host.vfs.listDirectory(path) ?? []) {
      if (name !== '.' && name !== '..') yield* this.treeUnder(`${path === '/' ? '' : path}/${name}`);
    }
  }

  private setPermissions(item: TmpfilesItem, path: string): void {
    const { vfs } = this.host;
    const node = vfs.lstat(path);
    if (node === null || (!item.modeSet && item.uid === null && item.gid === null)) return;
    if (node.type === 'file' && node.linkCount > 1 && vfs.readFile('/proc/sys/fs/protected_hardlinks')?.trim() === '0') {
      this.fail(item, `Refusing to set permissions on hardlinked file ${path} while the fs.protected_hardlinks sysctl is turned off.`);
      return;
    }
    const uid = item.uid ?? node.uid;
    const gid = item.gid ?? node.gid;
    const owned = uid !== node.uid || gid !== node.gid;
    const mode = item.modeSet ? (item.maskPermissions ? maskedMode(item.mode, node) : item.mode) : node.permissions;
    if (owned) vfs.chown(path, uid, gid, false);
    if (node.type !== 'symlink' && (owned || node.permissions !== mode)) vfs.chmod(path, mode);
  }

  private create(item: TmpfilesItem): void {
    switch (item.type) {
      case 'f': return item.forced ? this.truncateFile(item) : this.createFile(item);
      case 'F': return this.truncateFile(item);
      case 'w': return this.instancesOf(item).forEach((path) => this.writeInto(item, path));
      case 'e': return this.instancesOf(item).forEach((path) => this.adjustDirectory(item, path));
      case 'p': return this.createFifo(item);
      case 'L': return this.createSymlink(item);
      case 'c':
      case 'b': return this.createDevice(item);
      case 'C': return this.copyTree(item);
      case 'm':
      case 'z': return this.instancesOf(item).forEach((path) => this.setPermissions(item, path));
      case 'Z': return this.instancesOf(item).forEach((path) => { for (const each of this.treeUnder(path)) this.setPermissions(item, each); });
      case 'a': return this.instancesOf(item).forEach((path) => this.setAcl(item, path));
      case 'A': return this.instancesOf(item).forEach((path) => { for (const each of this.treeUnder(path)) this.setAcl(item, each); });
      case 'h': return this.instancesOf(item).forEach((path) => this.setAttributes(item, path));
      case 'H': return this.instancesOf(item).forEach((path) => { for (const each of this.treeUnder(path)) this.setAttributes(item, each); });
      case 't':
      case 'T': return this.instancesOf(item).forEach((path) => this.fail(item, `Setting extended attribute ${item.argument} on ${path} failed: ${strerror('EOPNOTSUPP')}`));
      default:
        if (CREATABLE_DIRECTORIES.includes(item.type)) this.createDirectory(item);
        return undefined;
    }
  }

  private makeParents(item: TmpfilesItem): void {
    this.host.vfs.mkdirp(parentOf(item.path), 0o755, 0, 0);
  }

  private refusedCreation(path: string): string | null {
    const refused = this.host.vfs.mayCreate(path);
    if (refused !== null) return strerror(refused);
    return this.host.vfs.isReadOnly(path) ? strerror('EROFS') : null;
  }

  private createDirectory(item: TmpfilesItem): void {
    const { vfs } = this.host;
    this.makeParents(item);
    if (vfs.getType(item.path) === null) {
      const refused = this.refusedCreation(item.path);
      if (refused !== null) return this.fail(item, `Failed to create directory or subvolume "${item.path}": ${refused}`);
      vfs.mkdir(item.path, item.mode, 0, 0);
    } else if (vfs.getType(item.path) !== 'directory') {
      this.host.report(`"${item.path}" already exists and is not a directory.`);
      return undefined;
    }
    return this.setPermissions(item, vfs.realpath(item.path) ?? item.path);
  }

  private adjustDirectory(item: TmpfilesItem, path: string): void {
    if (this.host.vfs.getType(path) !== 'directory') this.host.report(`"${path}" already exists and is not a directory.`);
    else this.setPermissions(item, path);
  }

  private createFile(item: TmpfilesItem): void {
    const { vfs } = this.host;
    this.makeParents(item);
    const existing = vfs.lstat(item.path);
    if (existing !== null && existing.type !== 'file') return this.fail(item, `${item.path} exists and is not a regular file.`);
    if (existing === null) {
      const refused = this.refusedCreation(item.path);
      if (refused !== null) return this.fail(item, `Failed to create file ${item.path}: ${refused}`);
      this.writeNew(item, item.path);
    }
    return this.setPermissions(item, item.path);
  }

  private truncateFile(item: TmpfilesItem): void {
    const { vfs } = this.host;
    this.makeParents(item);
    const existing = vfs.lstat(item.path);
    if (existing !== null && existing.type !== 'file') return this.fail(item, `${item.path} exists and is not a regular file.`);
    const refused = existing === null ? this.refusedCreation(item.path) : this.refusedWrite(item.path);
    if (refused !== null) return this.fail(item, `Failed to open/create file ${item.path}: ${refused}`);
    if (existing === null) this.writeNew(item, item.path);
    else vfs.writeFile(item.path, item.argument ?? '', existing.uid, existing.gid, 0o022);
    return this.setPermissions(item, item.path);
  }

  private refusedWrite(path: string): string | null {
    if (this.host.vfs.isReadOnly(path)) return strerror('EROFS');
    const refused = this.host.vfs.mayOpenForWrite(path, { append: false, truncate: true });
    return refused === null ? null : strerror(refused);
  }

  private writeNew(item: TmpfilesItem, path: string): void {
    this.host.vfs.writeFile(path, item.argument ?? '', 0, 0, 0);
    this.host.vfs.chmod(path, item.mode);
  }

  private writeInto(item: TmpfilesItem, path: string): void {
    const { vfs } = this.host;
    const node = vfs.resolveInode(path);
    if (node === null) return undefined;
    const refused = node.type === 'directory' ? strerror('EISDIR') : this.refusedWrite(path);
    if (refused !== null) return this.fail(item, `Failed to open file "${path}": ${refused}`);
    const text = item.argument ?? '';
    const kept = item.forced || node.writer !== undefined ? '' : node.content.slice(text.length);
    if (!vfs.writeFile(path, text + kept, node.uid, node.gid, 0o022, item.forced)) return this.fail(item, `Failed to write file "${path}": ${strerror('EINVAL')}`);
    return this.setPermissions(item, vfs.realpath(path) ?? path);
  }

  private createFifo(item: TmpfilesItem): void {
    const { vfs } = this.host;
    this.makeParents(item);
    const existing = vfs.lstat(item.path);
    if (existing !== null && existing.type !== 'fifo') {
      if (!item.forced) return this.host.report(`"${item.path}" already exists and is not a fifo.`);
      vfs.deleteFile(item.path);
    }
    if (vfs.lstat(item.path) === null) vfs.createFifo(item.path, item.mode, 0, 0);
    return this.setPermissions(item, item.path);
  }

  private createSymlink(item: TmpfilesItem): void {
    const { vfs } = this.host;
    const target = item.argument ?? '';
    this.makeParents(item);
    const existing = vfs.lstat(item.path);
    if (existing !== null) {
      if (!item.forced || (existing.type === 'symlink' && vfs.linkTarget(existing) === target)) return undefined;
      if (existing.type === 'directory') vfs.rmrf(item.path);
      else vfs.deleteFile(item.path);
    }
    const refused = this.refusedCreation(item.path);
    if (refused !== null) return this.fail(item, `symlink(${target}, ${item.path}) failed: ${refused}`);
    vfs.createSymlink(item.path, target, 0, 0);
    return undefined;
  }

  private createDevice(item: TmpfilesItem): void {
    const { vfs } = this.host;
    const kind = item.type === 'b' ? 'blockdev' : 'chardev';
    this.makeParents(item);
    if (vfs.lstat(item.path) === null) {
      const [major, minor] = (item.argument ?? '0:0').split(':').map(Number);
      vfs.createDevice(item.path, kind, major, minor, item.mode, 0, 0);
    }
    this.setPermissions(item, item.path);
  }

  private copyTree(item: TmpfilesItem): void {
    const source = item.argument ?? '';
    this.makeParents(item);
    if (!this.host.vfs.exists(source)) return this.fail(item, `Failed to copy files to ${item.path}: ${strerror('ENOENT')}`);
    if (this.host.vfs.lstat(item.path) === null) this.host.run(['cp', '-a', source, item.path]);
    return this.setPermissions(item, item.path);
  }

  private setAcl(item: TmpfilesItem, path: string): void {
    if (this.host.vfs.lstat(path)?.type === 'symlink') return undefined;
    if (!item.forced) this.host.run(['setfacl', '-b', path]);
    const result = this.host.run(['setfacl', '-m', item.argument ?? '', path]);
    return result.exitCode === 0 ? undefined : this.fail(item, `Setting access ACL "${item.argument}" on ${path} failed: ${strerror('EINVAL')}`);
  }

  private setAttributes(item: TmpfilesItem, path: string): void {
    const type = this.host.vfs.lstat(path)?.type;
    if (type !== 'file' && type !== 'directory') return;
    const argument = item.argument ?? '';
    this.host.run(['chattr', /^[+\-=]/.test(argument) ? argument : `+${argument}`, path]);
  }

  private remove(item: TmpfilesItem): void {
    const { vfs } = this.host;
    if (item.type === 'D') return this.removeChildren(item.path);
    if (item.type !== 'r' && item.type !== 'R') return undefined;
    for (const path of this.instancesOf(item)) {
      const refused = vfs.isReadOnly(path) ? 'EROFS' : vfs.mayDelete(path);
      if (refused !== null) this.fail(item, `rm(${path}): ${strerror(refused)}`);
      else if (vfs.lstat(path)?.type !== 'directory') vfs.deleteFile(path);
      else if (item.type === 'R') vfs.rmrf(path);
      else if (!vfs.rmdir(path)) this.fail(item, `rm(${path}): ${strerror('ENOTEMPTY')}`);
    }
    return undefined;
  }

  private removeChildren(path: string): void {
    const { vfs } = this.host;
    if (vfs.lstat(path)?.type !== 'directory') return;
    for (const { name } of vfs.listDirectory(path) ?? []) {
      if (name === '.' || name === '..') continue;
      const child = `${path}/${name}`;
      if (this.host.isMountPoint(child)) continue;
      if (vfs.lstat(child)?.type === 'directory') vfs.rmrf(child);
      else vfs.deleteFile(child);
    }
  }

  private clean(item: TmpfilesItem): void {
    if (item.ageUsec === null || !'dvqQDxCeX'.includes(item.type)) return;
    const cutoff = this.host.nowMs() - item.ageUsec / 1000;
    const instances = item.type === 'e' || item.type === 'X' ? this.instancesOf(item) : [item.path];
    for (const path of instances) {
      if (this.host.vfs.lstat(path)?.type === 'directory') this.cleanDirectory(item, path, cutoff, this.host.isMountPoint(path), MAX_DEPTH, item.keepFirstLevel);
    }
  }

  private cleanDirectory(item: TmpfilesItem, path: string, cutoff: number, mountPoint: boolean, depth: number, keepsLevel: boolean): void {
    const { vfs } = this.host;
    const times = { atime: vfs.lstat(path)?.atime, mtime: vfs.lstat(path)?.mtime };
    let deleted = false;
    for (const { name } of vfs.listDirectory(path) ?? []) {
      if (name === '.' || name === '..') continue;
      const child = `${path === '/' ? '' : path}/${name}`;
      const node = vfs.lstat(child);
      if (node === null || this.host.isMountPoint(child) || this.config.ignores(child)) continue;
      if (node.type === 'directory') {
        if (mountPoint && name === 'lost+found' && node.uid === 0) continue;
        const expired = isExpired(node, item.ageByDirectory, cutoff);
        if (depth <= 0) this.host.report(`Reached max depth on "${child}".`);
        else this.cleanDirectory(item, child, cutoff, false, depth - 1, false);
        if (!keepsLevel && expired && vfs.mayDelete(child) === null) vfs.rmdir(child);
        continue;
      }
      if ((node.permissions & STICKY) !== 0 || keepsLevel) continue;
      if (mountPoint && node.type === 'file' && node.uid === 0 && PROTECTED_AT_MOUNT_POINT.has(name)) continue;
      if (node.type === 'socket' && this.host.socketAlive(child)) continue;
      if (node.type === 'chardev' || node.type === 'blockdev' || !isExpired(node, item.ageByFile, cutoff)) continue;
      if (vfs.mayDelete(child) !== null) this.host.report(`Failed to remove "${child}", ignoring: ${strerror('EPERM')}`);
      else vfs.deleteFile(child);
      deleted = true;
    }
    if (deleted) vfs.setTimes(path, times);
  }
}

function maskedMode(mode: number, node: INode): number {
  let kept = mode;
  for (const bits of [0o111, 0o222, 0o444]) if ((node.permissions & bits) === 0) kept &= ~bits;
  return node.type === 'directory' ? kept : kept & 0o777;
}

function isExpired(node: INode, fields: ReadonlySet<AgeField>, cutoff: number): boolean {
  const times: ReadonlyArray<readonly [AgeField, number]> = [['m', node.mtime], ['a', node.atime], ['c', node.ctime]];
  return times.every(([field, time]) => !fields.has(field) || time < cutoff);
}
