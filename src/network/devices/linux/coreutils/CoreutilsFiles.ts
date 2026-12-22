import { actorOf, type ShellContext } from '../LinuxFileCommands';
import type { CoreutilsIO, FileRead } from './CoreutilsKit';

export function coreutilsIO(ctx: ShellContext, stdin: string | undefined): CoreutilsIO {
  return {
    stdin,
    read: (name): FileRead => {
      const path = ctx.vfs.normalizePath(name, ctx.cwd);
      const inode = ctx.vfs.resolveInode(path, true);
      if (inode === null) return ctx.vfs.symlinkLoops(path) ? { kind: 'loop' } : { kind: 'missing' };
      if (ctx.vfs.protectedSymlinkRefuses(path, ctx.uid)) return { kind: 'denied' };
      if (ctx.uid !== 0 && !ctx.vfs.path(path, '/', actorOf(ctx)).canRead()) return { kind: 'denied' };
      if (inode.type === 'directory') return { kind: 'directory' };
      const text = ctx.vfs.readFile(path);
      if (text === null) return { kind: 'missing' };
      return inode.generator === undefined && inode.size > 0 ? { kind: 'ok', text, size: inode.size } : { kind: 'ok', text };
    },
    readBytes: (name, count) => {
      const path = ctx.vfs.normalizePath(name, ctx.cwd);
      return ctx.vfs.exists(path) ? ctx.vfs.readFileBytes(path, count) : null;
    },
    remove: (name) => ctx.vfs.deleteFile(ctx.vfs.normalizePath(name, ctx.cwd)),
    write: (name, text) => ctx.vfs.writeFile(ctx.vfs.normalizePath(name, ctx.cwd), text, ctx.uid, ctx.gid, ctx.umask, false, undefined, false),
  };
}
