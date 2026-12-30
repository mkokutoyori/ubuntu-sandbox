import { strerror } from '@/network/core/Errno';
import type { VirtualFileSystem } from '../VirtualFileSystem';

export type Existence = 'all' | 'parents' | 'none';

export type Canonical = { readonly path: string } | { readonly error: string };

interface CanonicalOptions {
  readonly logical: boolean;
  readonly stripSymlinks: boolean;
}

const MAX_LINKS = 40;

const componentsOf = (path: string): string[] => path.split('/').filter((part) => part !== '');

function leadsThroughDirectory(remaining: readonly string[], trailingSlash: boolean): boolean {
  const next = remaining.find((part) => part !== '.');
  return next === undefined ? trailingSlash || remaining.length > 0 : next === '..';
}

function resolvedPath(vfs: VirtualFileSystem, absolute: string, existence: Existence, followsLinks: boolean): Canonical {
  const queue = componentsOf(absolute);
  const trailingSlash = absolute.endsWith('/');
  let resolved = '/';
  let links = 0;
  while (queue.length > 0) {
    const part = queue.shift() as string;
    if (part === '.') continue;
    if (part === '..') {
      resolved = resolved.slice(0, resolved.lastIndexOf('/')) || '/';
      continue;
    }
    const candidate = `${resolved === '/' ? '' : resolved}/${part}`;
    const entry = vfs.lstat(candidate);
    if (followsLinks && entry?.type === 'symlink') {
      links += 1;
      if (links <= MAX_LINKS) {
        const target = vfs.linkTarget(entry);
        if (target.startsWith('/')) resolved = '/';
        queue.unshift(...componentsOf(target));
        continue;
      }
      if (existence !== 'none') return { error: strerror('ELOOP') };
    }
    resolved = candidate;
    if (existence === 'none') continue;
    const reached = followsLinks ? entry : vfs.resolveInode(candidate);
    const refusal = reached === null ? vfs.absenceOf(candidate)
      : reached.type !== 'directory' && leadsThroughDirectory(queue, trailingSlash) ? strerror('ENOTDIR') : null;
    if (refusal === null) continue;
    const nothingFollows = queue.length === 0 || (!followsLinks && !leadsThroughDirectory(queue, false));
    if (existence !== 'parents' || refusal !== strerror('ENOENT') || !nothingFollows) return { error: refusal };
  }
  return { path: resolved };
}

export function canonicalize(vfs: VirtualFileSystem, name: string, cwd: string, existence: Existence, options: CanonicalOptions): Canonical {
  const absolute = name.startsWith('/') ? name : `${cwd.replace(/\/$/, '')}/${name}`;
  if (!options.logical && !options.stripSymlinks) return resolvedPath(vfs, absolute, existence, true);
  const flat = resolvedPath(vfs, absolute, existence, false);
  return options.logical && 'path' in flat ? resolvedPath(vfs, flat.path, existence, true) : flat;
}

export function relativePath(path: string, from: string): string {
  const target = path.split('/').filter((part) => part !== '');
  const base = from.split('/').filter((part) => part !== '');
  let common = 0;
  while (common < target.length && common < base.length && target[common] === base[common]) common++;
  const pieces = [...base.slice(common).map(() => '..'), ...target.slice(common)];
  return pieces.length === 0 ? '.' : pieces.join('/');
}
