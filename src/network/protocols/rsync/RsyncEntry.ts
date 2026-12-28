import { strerror } from '@/network/core/Errno';
import type { Acl } from '@/network/devices/linux/acl/PosixAcl';
import type { ISftpFileSystem, SftpFileAttrs } from '../ssh/sftp/ISftpFileSystem';

export type EntryKind = 'file' | 'directory' | 'symlink';

export interface RsyncEntry {
  readonly name: string;
  readonly kind: EntryKind;
  readonly permissions: number;
  readonly size: number;
  readonly seconds: number;
  readonly uid: number;
  readonly gid: number;
  readonly link: string | null;
  readonly sum: Uint8Array | null;
  readonly source: string;
  readonly withContents: boolean;
  readonly inode?: string;
  readonly leader?: number;
  readonly accessSeconds?: number;
  readonly accessAcl?: Acl;
  readonly defaultAcl?: Acl;
  readonly attributes?: ReadonlyMap<string, string>;
}

const TYPE_BITS: Readonly<Record<EntryKind, number>> = { file: 0o100000, directory: 0o040000, symlink: 0o120000 };

export const modeOf = ({ kind, permissions }: Pick<RsyncEntry, 'kind' | 'permissions'>): number => TYPE_BITS[kind] | permissions;

export function kindOfMode(mode: number): EntryKind | null {
  return (Object.keys(TYPE_BITS) as EntryKind[]).find((kind) => TYPE_BITS[kind] === (mode & 0o170000)) ?? null;
}

export const depthOf = (name: string): number => (name === '.' ? 0 : name.split('/').length);

export function compareEntries(a: Pick<RsyncEntry, 'name' | 'kind'>, b: Pick<RsyncEntry, 'name' | 'kind'>): number {
  if (a.name === b.name) return 0;
  if (a.name === '.') return -1;
  if (b.name === '.') return 1;
  const left = a.name.split('/');
  const right = b.name.split('/');
  for (let at = 0; ; at++) {
    if (at >= left.length) return -1;
    if (at >= right.length) return 1;
    if (left[at] === right[at]) continue;
    const leftIsPath = at < left.length - 1 || a.kind === 'directory';
    const rightIsPath = at < right.length - 1 || b.kind === 'directory';
    if (leftIsPath !== rightIsPath) return leftIsPath ? 1 : -1;
    return left[at] < right[at] ? -1 : 1;
  }
}

export interface RsyncAccounts {
  userName(uid: number): string | null;
  groupName(gid: number): string | null;
  userId(name: string): number | null;
  groupId(name: string): number | null;
}

export interface RsyncStation {
  readonly fs: ISftpFileSystem;
  readonly cwd: string;
  readonly isRoot: boolean;
  readonly uid: number;
  readonly umask: number;
  readonly accounts: RsyncAccounts;
  readonly module: string | null;
  readonly home: string | null;
  readonly nowSeconds: () => number;
}

const MAXIMUM_LINKS = 40;

export function lstat(station: RsyncStation, path: string): SftpFileAttrs | null {
  const found = station.fs.stat(path);
  return found.ok ? found.value : null;
}

export function stat(station: RsyncStation, path: string): SftpFileAttrs | null {
  let at = path;
  for (let hops = 0; hops < MAXIMUM_LINKS; hops++) {
    const found = lstat(station, at);
    if (found?.type !== 'symlink') return found;
    const target = station.fs.readSymlink?.(at);
    if (target?.ok !== true) return null;
    at = station.fs.normalizePath(target.value, at.slice(0, at.lastIndexOf('/')) || '/');
  }
  return null;
}

export function absenceAt(station: RsyncStation, path: string): string {
  return strerror(station.fs.absenceErrno?.(path) ?? 'ENOENT');
}

export const secondsOf = (attributes: SftpFileAttrs): number => Math.floor(attributes.mtime / 1000);

export function fullName(station: RsyncStation, path: string): string {
  return `"${station.fs.normalizePath(path, station.cwd)}"${station.module === null ? '' : ` (in ${station.module})`}`;
}
