import { strerror } from '@/network/core/Errno';
import type { VirtualFileSystem, INode, FileType } from './VirtualFileSystem';

const STICKY_BIT = 0o1000;

export interface PathActor {
  uid: number;
  gid: number;
  gids?: number[];
  user?: string;
  groupNames?: string[];
}

export class PathError extends Error {
  constructor(
    readonly path: string,
    readonly reason: 'ENOENT' | 'EACCES' | 'ENOTDIR' | 'EISDIR',
    message: string,
  ) {
    super(message);
    this.name = 'PathError';
  }
}

export class VfsPath {
  readonly value: string;

  constructor(
    private readonly vfs: VirtualFileSystem,
    input: string,
    cwd = '/',
    private readonly actor: PathActor = { uid: 0, gid: 0 },
  ) {
    this.value = vfs.normalizePath(input, cwd);
  }

  get basename(): string {
    const slash = this.value.lastIndexOf('/');
    return slash < 0 ? this.value : this.value.slice(slash + 1) || '/';
  }

  get dirname(): string {
    const slash = this.value.lastIndexOf('/');
    if (slash <= 0) return '/';
    return this.value.slice(0, slash);
  }

  parent(): VfsPath {
    return new VfsPath(this.vfs, this.dirname, '/', this.actor);
  }

  join(segment: string): VfsPath {
    return new VfsPath(this.vfs, `${this.value}/${segment}`, '/', this.actor);
  }

  withActor(actor: PathActor): VfsPath {
    return new VfsPath(this.vfs, this.value, '/', actor);
  }

  inode(): INode | null {
    return this.isReachable() ? this.vfs.resolveInode(this.value, true) : null;
  }

  lstatNode(): INode | null {
    return this.isReachable() ? this.vfs.resolveInode(this.value, false) : null;
  }

  exists(): boolean {
    return this.inode() !== null;
  }

  lexists(): boolean {
    return this.lstatNode() !== null;
  }

  type(): FileType | null {
    return this.inode()?.type ?? null;
  }

  isFile(): boolean {
    return this.type() === 'file';
  }

  isDirectory(): boolean {
    return this.type() === 'directory';
  }

  isSymlink(): boolean {
    return this.lstatNode()?.type === 'symlink';
  }

  realpath(requireFinal = true): VfsPath | null {
    const canon = this.vfs.realpath(this.value, '/', requireFinal);
    return canon === null ? null : new VfsPath(this.vfs, canon, '/', this.actor);
  }

  get actorUid(): number {
    return this.actor.uid;
  }

  ownedByActor(): boolean {
    if (this.actor.uid === 0) return true;
    const node = this.inode();
    return !!node && node.uid === this.actor.uid;
  }

  isWritableDir(): boolean {
    const node = this.inode();
    return !!node && node.type === 'directory' && this.canWrite() && this.canExecute();
  }

  removalRefusal(): string | null {
    if (!this.isReachable()) return 'Permission denied';
    const entry = this.lstatNode();
    const parent = this.parent();
    const directory = parent.inode();
    if (entry === null || directory === null) return null;
    const frozen = this.vfs.mayCreate(this.value);
    if (frozen !== null) return strerror(frozen);
    if (this.actor.uid !== 0 && (!parent.canWrite() || !parent.canExecute())) return 'Permission denied';
    if (this.vfs.mayDelete(this.value) !== null) return 'Operation not permitted';
    if (this.actor.uid === 0) return null;
    const sticky = (directory.permissions & STICKY_BIT) !== 0;
    if (sticky && entry.uid !== this.actor.uid && directory.uid !== this.actor.uid) return 'Operation not permitted';
    return null;
  }

  renameRefusal(target: VfsPath): string | null {
    if (this.lstatNode() === null) return this.isReachable() ? 'No such file or directory' : 'Permission denied';
    const directory = target.parent();
    const node = directory.inode();
    if (node === null) return 'No such file or directory';
    if (node.type !== 'directory') return 'Not a directory';
    const leaving = this.removalRefusal();
    if (leaving !== null) return leaving;
    if (this.actor.uid !== 0 && !directory.isWritableDir()) return 'Permission denied';
    if (target.lexists()) return target.removalRefusal();
    const refused = this.vfs.mayCreate(target.value);
    return refused === null ? null : strerror(refused);
  }

  openRefusal(): string | null {
    if (!this.isReachable()) return 'Permission denied';
    const node = this.inode();
    if (node === null) return this.vfs.symlinkLoops(this.value) ? 'Too many levels of symbolic links' : 'No such file or directory';
    return this.allows('r') ? null : 'Permission denied';
  }

  isReachable(): boolean {
    return this.actor.uid === 0 || this.ancestorsAreSearchable();
  }

  absence(): string {
    return this.isReachable() ? 'No such file or directory' : 'Permission denied';
  }

  canRead(): boolean {
    const granted = this.isReachable() && this.allows('r');
    if (!granted) this.vfs.announceRead(this.value, false);
    return granted;
  }

  canWrite(): boolean {
    return this.allows('w');
  }

  canExecute(): boolean {
    return this.allows('x');
  }

  private allows(mode: 'r' | 'w' | 'x'): boolean {
    const node = this.inode();
    if (!node) return false;
    if (this.vfs.protectedSymlinkRefuses(this.value, this.actor.uid)) return false;
    if (this.actor.uid === 0) return mode !== 'x' || node.type === 'directory' || (node.permissions & 0o111) !== 0;
    if (!this.ancestorsAreSearchable()) return false;
    return this.permits(this.value, node, mode);
  }

  traversalRefusal(): string | null {
    const names = this.dirname.split('/').filter((name) => name !== '');
    let directory = '';
    for (const name of ['', ...names]) {
      directory = name === '' ? '/' : `${directory === '/' ? '' : directory}/${name}`;
      const node = this.vfs.resolveInode(directory, true);
      if (node === null) return strerror('ENOENT');
      if (node.type !== 'directory') return strerror('ENOTDIR');
      if (this.actor.uid !== 0 && !this.permits(directory, node, 'x')) return strerror('EACCES');
    }
    return null;
  }

  private ancestorsAreSearchable(): boolean {
    let directory = this.dirname;
    for (;;) {
      const node = this.vfs.resolveInode(directory, true);
      if (node && node.type === 'directory' && !this.permits(directory, node, 'x')) return false;
      if (directory === '/') return true;
      const slash = directory.lastIndexOf('/');
      directory = slash <= 0 ? '/' : directory.slice(0, slash);
    }
  }

  private permits(path: string, node: INode, mode: 'r' | 'w' | 'x'): boolean {
    if (this.actor.user) {
      const bit = mode === 'r' ? 0o4 : mode === 'w' ? 0o2 : 0o1;
      const acl = this.vfs.checkAclAccess(
        path, this.actor.user, this.actor.groupNames ?? [], bit,
      );
      if (acl !== null) return acl;
    }
    return this.vfs.checkAccess(node, mode, this.actor.uid, this.actor.gid, this.actor.gids ?? []);
  }

  assertReachable(): this {
    if (!this.isReachable()) {
      throw new PathError(this.value, 'EACCES', `${this.value}: Permission denied`);
    }
    return this;
  }

  assertExists(): this {
    this.assertReachable();
    if (!this.exists()) {
      throw new PathError(this.value, 'ENOENT', `${this.value}: No such file or directory`);
    }
    return this;
  }

  assertDirectory(): this {
    this.assertExists();
    if (!this.isDirectory()) {
      throw new PathError(this.value, 'ENOTDIR', `${this.value}: Not a directory`);
    }
    return this;
  }

  assertReadable(): this {
    this.assertExists();
    if (!this.canRead()) {
      throw new PathError(this.value, 'EACCES', `${this.value}: Permission denied`);
    }
    return this;
  }

  assertWritable(): this {
    this.assertReachable();
    if (this.exists()) {
      if (!this.canWrite()) {
        throw new PathError(this.value, 'EACCES', `${this.value}: Permission denied`);
      }
      return this;
    }
    const parent = this.parent();
    parent.assertDirectory();
    if (!parent.canWrite()) {
      throw new PathError(this.value, 'EACCES', `${this.value}: Permission denied`);
    }
    return this;
  }

  assertExecutable(): this {
    this.assertExists();
    if (!this.canExecute()) {
      throw new PathError(this.value, 'EACCES', `${this.value}: Permission denied`);
    }
    return this;
  }

  toString(): string {
    return this.value;
  }
}
