/**
 * LinuxSftpFSAdapter — Adapter from VirtualFileSystem (Linux) to ISftpFileSystem.
 *
 * Translates the existing inode-based VFS API into the Result-based contract
 * expected by the SSH/SFTP layer. No permission checks here: those live in
 * PermissionCheckingFSDecorator.
 *
 * Reference: DESIGN-SSH-SFTP.md section 9.
 */

import type {
  DirEntry,
  INode,
  VirtualFileSystem,
} from '@/network/devices/linux/VirtualFileSystem';
import { fileTextOfWireString, wireStringOfFileText } from '@/crypto/encoding';
import { lsSize } from '@/network/devices/linux/LinuxFileCommands';
import { type Result, err, ok } from '../Result';
import type {
  EntryType,
  ISftpFileSystem,
  SftpDirEntry,
  SftpFileAttrs,
} from './ISftpFileSystem';

const DEFAULT_FILE_PERMS = 0o644;
const DEFAULT_DIR_PERMS = 0o755;
const DEFAULT_UMASK = 0o022;

export class LinuxSftpFSAdapter implements ISftpFileSystem {
  constructor(
    private readonly vfs: VirtualFileSystem,
    private readonly defaultUid: number,
    private readonly defaultGid: number,
  ) {}

  // ── ISftpNavigable ─────────────────────────────────────────────────

  normalizePath(path: string, cwd: string): string {
    return this.vfs.normalizePath(path, cwd);
  }

  exists(path: string): boolean {
    return this.vfs.exists(path);
  }

  getEntryType(path: string): EntryType | null {
    const ft = this.vfs.getType(path, /* followSymlinks */ false);
    if (ft === null) return null;
    return mapFileType(ft);
  }

  // ── ISftpReadable ──────────────────────────────────────────────────

  readFile(path: string): Result<string> {
    const inode = this.vfs.lstat(path);
    if (!inode) return err({ kind: 'IO_ERROR', message: `${path}: no such file` });
    if (inode.type === 'directory') {
      return err({ kind: 'IO_ERROR', message: `${path}: is a directory` });
    }
    const content = this.vfs.readFile(path);
    if (content === null) {
      return err({ kind: 'IO_ERROR', message: `${path}: cannot read` });
    }
    return ok(wireStringOfFileText(content));
  }

  listDirectory(path: string): Result<readonly SftpDirEntry[]> {
    const entries = this.vfs.listDirectory(path);
    if (entries === null) {
      return err({
        kind: 'IO_ERROR',
        message: `${path}: not a directory or missing`,
      });
    }
    return ok(entries.map(toDirEntry));
  }

  stat(path: string): Result<SftpFileAttrs> {
    const inode = this.vfs.lstat(path);
    if (!inode) return err({ kind: 'IO_ERROR', message: `${path}: no such file` });
    return ok(toFileAttrs(inode));
  }

  // ── ISftpWritable ──────────────────────────────────────────────────

  writeFile(path: string, content: string): Result<void> {
    const success = this.vfs.writeFile(
      path,
      fileTextOfWireString(content),
      this.defaultUid,
      this.defaultGid,
      DEFAULT_UMASK,
    );
    return success
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `Couldn't open remote file: Permission denied` });
  }

  mkdir(path: string): Result<void> {
    const success = this.vfs.mkdir(
      path,
      DEFAULT_DIR_PERMS,
      this.defaultUid,
      this.defaultGid,
    );
    return success
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `${path}: ${this.mkdirRefusal(path)}` });
  }

  deleteFile(path: string): Result<void> {
    return this.vfs.deleteFile(path)
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `${path}: ${this.removalRefusal(path, false)}` });
  }

  rmdir(path: string): Result<void> {
    return this.vfs.rmdir(path)
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `${path}: ${this.removalRefusal(path, true)}` });
  }

  rename(src: string, dst: string): Result<void> {
    return this.vfs.rename(src, dst)
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `rename ${src} -> ${dst}: ${this.renameRefusal(src, dst)}` });
  }

  setPermissions(path: string, mode: number): Result<void> {
    return this.vfs.chmod(path, mode)
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `${path}: chmod failed` });
  }

  setTimes(path: string, times: { readonly atime: number; readonly mtime: number }): Result<void> {
    return this.vfs.setTimes(path, times)
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `${path}: utimes failed` });
  }

  setOwner(path: string, uid: number, gid: number): Result<void> {
    return this.vfs.chown(path, uid, gid)
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `${path}: chown failed` });
  }

  private parentOf(path: string): string {
    return path.replace(/\/[^/]+\/?$/, '') || '/';
  }

  private mkdirRefusal(path: string): string {
    if (this.vfs.exists(path)) return 'File exists';
    const parent = this.parentOf(path);
    if (!this.vfs.exists(parent)) return 'No such file or directory';
    if (this.vfs.getType(parent, true) !== 'directory') return 'Not a directory';
    return 'Permission denied';
  }

  private removalRefusal(path: string, directory: boolean): string {
    const type = this.vfs.getType(path, false);
    if (type === null) return 'No such file or directory';
    if (directory && type !== 'directory') return 'Not a directory';
    if (!directory && type === 'directory') return 'Is a directory';
    if (directory) return 'Directory not empty';
    return 'Permission denied';
  }

  private renameRefusal(src: string, dst: string): string {
    if (this.vfs.getType(src, false) === null) return 'No such file or directory';
    if (!this.vfs.exists(this.parentOf(dst))) return 'No such file or directory';
    return 'Permission denied';
  }

  // ── ACLs ────────────────────────────────────────────────────────────
  // `PermissionCheckingFSDecorator` asks its base for these, optionally.
  // Only the client-side `VfsSftpFileSystem` answered, so a `setfacl`
  // deny stopped a transfer resolved in memory and let the same one
  // through over the wire — the server is where it has to be enforced.

  checkAclAccess(path: string, user: string, groups: readonly string[], need: number): boolean | null {
    return this.vfs.checkAclAccess?.(path, user, groups, need) ?? null;
  }

  hasAcl(path: string): boolean {
    return this.vfs.hasAcl?.(path) ?? false;
  }

  // ── symlinks (optional capability) ──────────────────────────────────

  createSymlink(linkPath: string, targetPath: string): Result<void> {
    const success = this.vfs.createSymlink(linkPath, targetPath, this.defaultUid, this.defaultGid);
    return success
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `${linkPath}: symlink failed` });
  }

  readSymlink(path: string): Result<string> {
    const inode = this.vfs.lstat(path);
    if (!inode) return err({ kind: 'IO_ERROR', message: `${path}: no such file` });
    if (inode.type !== 'symlink') return err({ kind: 'IO_ERROR', message: `${path}: not a symlink` });
    return ok(inode.target);
  }

  createHardLink(newPath: string, existingPath: string): Result<void> {
    const success = this.vfs.createHardLink(newPath, existingPath);
    return success
      ? ok(undefined)
      : err({ kind: 'IO_ERROR', message: `${newPath}: hard link to ${existingPath} failed` });
  }
}

function mapFileType(ft: INode['type']): EntryType {
  switch (ft) {
    case 'directory':
      return 'directory';
    case 'symlink':
      return 'symlink';
    default:
      return 'file';
  }
}

function toFileAttrs(inode: INode): SftpFileAttrs {
  return {
    type: mapFileType(inode.type),
    mode: inode.permissions || defaultModeForType(inode.type),
    uid: inode.uid,
    gid: inode.gid,
    size: lsSize(inode),
    mtime: inode.mtime,
  };
}

function toDirEntry(entry: DirEntry): SftpDirEntry {
  return {
    name: entry.name,
    links: entry.inode.linkCount,
    ...toFileAttrs(entry.inode),
  };
}

function defaultModeForType(type: INode['type']): number {
  return type === 'directory' ? DEFAULT_DIR_PERMS : DEFAULT_FILE_PERMS;
}
