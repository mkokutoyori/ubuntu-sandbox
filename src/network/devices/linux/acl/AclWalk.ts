import type { INode, VirtualFileSystem } from '../VirtualFileSystem';

export type WalkMode = 'default' | 'logical' | 'physical';

export interface WalkedFile {
  readonly path: string;
  readonly absolute: string;
  readonly inode: INode;
}

export interface AclWalkHost {
  readonly vfs: VirtualFileSystem;
  resolve(path: string): string;
  refusal(absolute: string): string | null;
  listingRefusal(absolute: string): string | null;
}

export type WalkStep = { readonly kind: 'file'; readonly file: WalkedFile } | { readonly kind: 'failed'; readonly path: string; readonly reason: string };

export function* walkAcls(
  host: AclWalkHost, path: string, how: { readonly recursive: boolean; readonly mode: WalkMode }, depth = 0, seen: ReadonlySet<number> = new Set(),
): Generator<WalkStep> {
  const absolute = host.resolve(path);
  const refused = host.refusal(absolute);
  const link = refused === null ? host.vfs.resolveInode(absolute, false) : null;
  if (link === null) {
    yield { kind: 'failed', path, reason: refused ?? host.vfs.absenceOf(absolute) };
    return;
  }
  const isLink = link.type === 'symlink';
  const follows = !isLink || how.mode === 'logical' || (how.mode === 'default' && depth === 0);
  const inode = follows ? host.vfs.resolveInode(absolute, true) : link;
  if (inode === null) {
    yield { kind: 'failed', path, reason: host.vfs.absenceOf(absolute) };
    return;
  }
  if (follows) yield { kind: 'file', file: { path, absolute, inode } };
  if (!how.recursive || inode.type !== 'directory' || seen.has(inode.id) || (isLink && how.mode !== 'logical')) return;
  const unreadable = host.listingRefusal(absolute);
  if (unreadable !== null) {
    yield { kind: 'failed', path, reason: unreadable };
    return;
  }
  const visited = new Set([...seen, inode.id]);
  for (const name of [...inode.children.keys()]) {
    if (name !== '.' && name !== '..') yield* walkAcls(host, `${path}/${name}`, how, depth + 1, visited);
  }
}
