import type { PathActor } from '../VfsPath';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import { createExclusiveFile } from '../TemporaryFile';

const SECRET_MODE = 0o400;

export function createTemporarySecret(vfs: VirtualFileSystem, path: string, content: string, actor: PathActor): string | null {
  const temporary = `${path}~`;
  const refused = createExclusiveFile(vfs, temporary, actor, SECRET_MODE);
  if (refused !== null) return refused;
  vfs.writeFile(temporary, content, 0, 0, 0);
  vfs.deleteFile(path);
  return vfs.rename(temporary, path) ? null : 'Input/output error';
}
