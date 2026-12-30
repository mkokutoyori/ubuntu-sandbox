import { strerror } from '@/network/core/Errno';
import type { ShellContext } from '../LinuxFileCommands';
import type { INode } from '../VirtualFileSystem';
import type { PathActor, VfsPath } from '../VfsPath';

function mayLinkSource(ctx: ShellContext, node: INode | null, actor: PathActor): boolean {
  if (node === null || actor.uid === 0 || node.uid === actor.uid) return true;
  if (ctx.vfs.readFile('/proc/sys/fs/protected_hardlinks')?.trim() !== '1') return true;
  if (node.type !== 'file') return false;
  if ((node.permissions & 0o4000) !== 0) return false;
  if ((node.permissions & 0o2010) === 0o2010) return false;
  return ctx.vfs.checkAccess(node, 'r', actor.uid, actor.gid, [...actor.gids])
    && ctx.vfs.checkAccess(node, 'w', actor.uid, actor.gid, [...actor.gids]);
}

export function hardLinkRefusal(ctx: ShellContext, actor: PathActor, source: VfsPath, link: VfsPath): string | null {
  if (!mayLinkSource(ctx, source.lstatNode(), actor)) return strerror('EPERM');
  const unreachable = link.entry().traversalRefusal();
  if (unreachable !== null) return unreachable;
  if (link.namedAsDirectory) return link.entry().lexists() ? strerror('EEXIST') : link.absence();
  if (!link.acceptsLinkTo(source)) return strerror('EACCES');
  const flagged = ctx.vfs.mayLink(source.value, link.value);
  return flagged === null ? null : strerror(flagged);
}

export function symbolicLinkRefusal(ctx: ShellContext, link: VfsPath): string | null {
  const unreachable = link.entry().traversalRefusal();
  if (unreachable !== null) return unreachable;
  if (link.namedAsDirectory) return link.entry().lexists() ? strerror('EEXIST') : link.absence();
  if (!link.acceptsCreation('symlink')) return strerror('EACCES');
  const flagged = ctx.vfs.mayCreate(link.value);
  return flagged === null ? null : strerror(flagged);
}
