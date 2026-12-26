import type { VirtualFileSystem } from './VirtualFileSystem';
import type { PathActor } from './VfsPath';

const TEMPNAME_LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const TEMPORARY_FILE_MODE = 0o600;
const TEMPORARY_DIRECTORY_MODE = 0o700;
const NAME_ATTEMPTS = 100;

export interface TemporaryFile {
  readonly path: string;
  readonly error: string | null;
}

export type TemporaryKind = 'file' | 'directory';

function randomLetter(): string {
  return TEMPNAME_LETTERS[Math.floor(Math.random() * TEMPNAME_LETTERS.length)];
}

export function fillTemplate(stem: string): string {
  return stem.replace(/X+$/, (run) => Array.from({ length: run.length }, randomLetter).join(''));
}

export function createExclusiveFile(vfs: VirtualFileSystem, path: string, actor: PathActor, mode = TEMPORARY_FILE_MODE, kind: TemporaryKind = 'file'): string | null {
  const target = vfs.path(path, '/', actor);
  if (target.lexists()) return 'File exists';
  const directory = target.parent();
  const node = directory.inode();
  if (node === null) return 'No such file or directory';
  if (node.type !== 'directory') return 'Not a directory';
  if (!target.acceptsCreation(kind === 'directory' ? 'mkdir' : 'mknod')) return 'Permission denied';
  if (vfs.isReadOnly(target.value)) return 'Read-only file system';
  if (vfs.freeInodes() === 0) return 'No space left on device';
  const created = kind === 'directory'
    ? vfs.mkdir(target.value, mode, actor.uid, actor.gid)
    : vfs.createFileAt(target.value, '', mode, actor.uid, actor.gid, actor.gids ?? []) !== null;
  return created ? null : 'Permission denied';
}

export function createTemporaryFile(
  vfs: VirtualFileSystem, stem: string, suffix: string, cwd: string, actor: PathActor, kind: TemporaryKind = 'file',
): TemporaryFile {
  const mode = kind === 'directory' ? TEMPORARY_DIRECTORY_MODE : TEMPORARY_FILE_MODE;
  let path = `${fillTemplate(stem)}${suffix}`;
  for (let attempt = 0; attempt < NAME_ATTEMPTS; attempt++) {
    const error = createExclusiveFile(vfs, vfs.normalizePath(path, cwd), actor, mode, kind);
    if (error !== 'File exists') return { path, error };
    path = `${fillTemplate(stem)}${suffix}`;
  }
  return { path, error: 'File exists' };
}
