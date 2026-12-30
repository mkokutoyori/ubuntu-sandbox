import { actorOf, type ShellContext } from '../LinuxFileCommands';
import type { CoreutilsIO, FileRead } from './CoreutilsKit';

export function coreutilsIO(ctx: ShellContext, stdin: string | undefined): CoreutilsIO {
  return {
    stdin,
    read: (name): FileRead => {
      const path = ctx.vfs.normalizePath(name, ctx.cwd);
      const inode = ctx.vfs.resolveInode(path, true);
      if (inode === null) {
        const reason = ctx.vfs.absenceOf(path);
        if (reason === 'No such file or directory') return { kind: 'missing' };
        if (reason !== 'Permission denied') return { kind: 'unresolved', reason };
        ctx.vfs.announceRead(path, false);
        return { kind: 'denied' };
      }
      if (ctx.vfs.protectedSymlinkRefuses(path, ctx.uid)) return { kind: 'denied' };
      if (!ctx.vfs.path(path, '/', actorOf(ctx)).canRead()) return { kind: 'denied' };
      if (inode.type === 'directory') return { kind: 'directory' };
      const text = ctx.vfs.readFile(path);
      if (text === null) return { kind: 'missing' };
      return inode.generator === undefined && inode.size > 0 ? { kind: 'ok', text, size: inode.size } : { kind: 'ok', text };
    },
    readBytes: (name, count) => {
      const path = ctx.vfs.normalizePath(name, ctx.cwd);
      const file = ctx.vfs.path(path, '/', actorOf(ctx));
      const readable = file.canRead() && !file.isDirectory() && !ctx.vfs.protectedSymlinkRefuses(path, ctx.uid);
      return readable ? ctx.vfs.readFileBytes(path, count) : null;
    },
    removalRefusal: (name) => ctx.vfs.removalRefusal(ctx.vfs.normalizePath(name, ctx.cwd)),
    remove: (name) => ctx.vfs.deleteFile(ctx.vfs.normalizePath(name, ctx.cwd)),
    openRefusal: (name) => ctx.openRefusal?.(ctx.vfs.path(name, ctx.cwd).named) ?? null,
    write: (name, text) => ctx.vfs.writeFile(ctx.vfs.normalizePath(name, ctx.cwd), text, ctx.uid, ctx.gid, ctx.umask, false, undefined, false),
  };
}
