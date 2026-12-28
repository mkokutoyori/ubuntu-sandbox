/**
 * LinuxSftpFSAdapter — Adapter from VirtualFileSystem (Linux) to ISftpFileSystem.
 *
 * Translates the existing inode-based VFS API into the Result-based contract
 * expected by the SSH/SFTP layer. No permission checks here: those live in
 * PermissionCheckingFSDecorator.
 *
 * Reference: DESIGN-SSH-SFTP.md section 9.
 */

import type { Errno } from '@/network/core/Errno';
import type {
  DirEntry,
  INode,
  VirtualFileSystem,
} from '@/network/devices/linux/VirtualFileSystem';
import { binaryStringToBytes, bytesToBinaryString, fileTextOfWireString, wireStringOfFileText } from '@/crypto/encoding';
import { accessAclOf, type Acl } from '@/network/devices/linux/acl/PosixAcl';
import { decodeCapabilityAttribute, encodeCapabilityAttribute } from '@/network/devices/linux/security/FileCapabilities';
import { lsSize } from '@/network/devices/linux/LinuxFileCommands';
import { type Result, err, ok } from '../Result';
import type {
  EntryType,
  ISftpFileSystem,
  InodeFacts,
  SftpDirEntry,
  SftpFileAttrs,
} from './ISftpFileSystem';

const CAPABILITY_ATTRIBUTE = 'security.capability';
const DEFAULT_FILE_PERMS = 0o644;
const DEFAULT_DIR_PERMS = 0o755;
const DEFAULT_UMASK = 0o022;

export class LinuxSftpFSAdapter implements ISftpFileSystem {
  constructor(
    private readonly vfs: VirtualFileSystem,
    private readonly defaultUid: number,
    private readonly defaultGid: number,
    private readonly deviceOf: (path: string) => number = () => 0,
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

  permits(path: string, mode: 'r' | 'w' | 'x', uid: number, gid: number, gids: readonly number[]): boolean | null {
    return this.vfs.permits(path, mode, uid, gid, gids);
  }

  absenceErrno(path: string): Errno {
    return this.vfs.path(path).absenceErrno();
  }

  inodeFacts(path: string): InodeFacts | null {
    const inode = this.vfs.lstat(path);
    if (inode === null) return null;
    return {
      inode: inode.id, links: inode.linkCount, device: this.deviceOf(path), accessedAt: inode.atime, accessAcl: accessAclOf(inode), defaultAcl: inode.defaultAcl ?? [],
      attributes: inode.fileCapabilities === undefined ? new Map() : new Map([[CAPABILITY_ATTRIBUTE, bytesToBinaryString(encodeCapabilityAttribute(inode.fileCapabilities))]]),
    };
  }

  setAcl(path: string, kind: 'access' | 'default', acl: Acl): Result<void> {
    const refusal = this.vfs.setAcl(path, kind, acl);
    return refusal === null ? ok(undefined) : err({ kind: 'IO_ERROR', message: `${path}: ${refusal}` });
  }

  setAttributes(path: string, attributes: ReadonlyMap<string, string>): Result<void> {
    const encoded = attributes.get(CAPABILITY_ATTRIBUTE);
    const wanted = encoded === undefined ? null : decodeCapabilityAttribute(binaryStringToBytes(encoded));
    if (wanted === null && this.vfs.fileCapabilitiesOf(path) === null) return ok(undefined);
    const refusal = this.vfs.setFileCapabilities(path, wanted);
    return refusal === null ? ok(undefined) : err({ kind: 'IO_ERROR', message: `${path}: ${refusal}` });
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
