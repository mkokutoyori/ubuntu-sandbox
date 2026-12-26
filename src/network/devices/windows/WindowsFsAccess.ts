import type { AuditedRight, FileActor, FsAccessRight, WindowsFileSystem } from './WindowsFileSystem';
import { parentPathOf } from './windowsPath';

export interface FsPrincipal {
  readonly name: string;
  readonly groups: readonly string[];
  readonly administrator: boolean;
}

export type FsRight = FsAccessRight;

const DENIED = { ok: false, error: 'Access is denied.' } as const;

function parentOf(path: string): string {
  return parentPathOf(path) || path;
}

export function accessIdentities(who: FsPrincipal): ReadonlySet<string> {
  return new Set([
    who.name.toLowerCase(), 'everyone', 'authenticated users', 'users', 'interactive',
    ...who.groups.map((group) => group.toLowerCase()),
  ]);
}

export function permits(fs: WindowsFileSystem, path: string, who: FsPrincipal, right: FsRight): boolean {
  if (who.administrator || fs.isRemote(path)) return true;
  const target = fs.exists(path) ? path : nearestExisting(fs, parentOf(path));
  return fs.accessAllowed(target, accessIdentities(who), fs.exists(path) ? right : 'read');
}

function nearestExisting(fs: WindowsFileSystem, path: string): string {
  let current = path;
  while (current.length > 3 && !fs.exists(current)) current = parentOf(current);
  return current;
}

function mayCreateAt(fs: WindowsFileSystem, path: string, who: FsPrincipal, right: FsRight = 'write'): boolean {
  return fs.exists(path) ? permits(fs, path, who, 'write') : permits(fs, nearestExisting(fs, parentOf(path)), who, right);
}

function mayRemove(fs: WindowsFileSystem, path: string, who: FsPrincipal): boolean {
  return permits(fs, path, who, 'write') || permits(fs, parentOf(path), who, 'write');
}

type Guard = (fs: WindowsFileSystem, who: FsPrincipal, args: readonly unknown[]) => unknown | null;

const GUARDS: Readonly<Record<string, Guard>> = {
  readFile: (fs, who, [path]) => (permits(fs, path as string, who, 'read') ? null : DENIED),
  createFile: (fs, who, [path]) => (mayCreateAt(fs, path as string, who) ? null : DENIED),
  appendFile: (fs, who, [path]) => (mayCreateAt(fs, path as string, who) ? null : DENIED),
  mkdir: (fs, who, [path]) => (mayCreateAt(fs, path as string, who, 'create-folder') ? null : DENIED),
  makeDirectories: (fs, who, [path]) => (mayCreateAt(fs, path as string, who, 'create-folder') ? null : DENIED),
  copyFile: (fs, who, [from, to]) => (permits(fs, from as string, who, 'read') && mayCreateAt(fs, to as string, who) ? null : DENIED),
  rmdir: (fs, who, [path]) => (mayRemove(fs, path as string, who) ? null : DENIED),
  rmdirRecursive: (fs, who, [path]) => (mayRemove(fs, path as string, who) ? null : DENIED),
  deleteFile: (fs, who, [path]) => (mayRemove(fs, path as string, who) ? null : DENIED),
  deleteDirectory: (fs, who, [path]) => (mayRemove(fs, path as string, who) ? null : DENIED),
  moveFile: (fs, who, [from, to]) => (mayRemove(fs, from as string, who) && mayCreateAt(fs, to as string, who) ? null : DENIED),
  renameEntry: (fs, who, [path]) => (mayRemove(fs, path as string, who) ? null : DENIED),
  listDirectory: (fs, who, [path]) => (permits(fs, path as string, who, 'read') ? null : []),
  enumerateDirectory: (fs, who, [path]) => (permits(fs, path as string, who, 'read') ? null : []),
  deleteGlob: (fs, who, [directory]) => (permits(fs, directory as string, who, 'write') ? null : 0),
};

const REFUSED_RIGHT: Readonly<Record<string, AuditedRight>> = {
  readFile: 'read', copyFile: 'read', listDirectory: 'read', enumerateDirectory: 'read', createFile: 'write', appendFile: 'write',
  rmdir: 'delete', rmdirRecursive: 'delete', deleteFile: 'delete', deleteDirectory: 'delete', moveFile: 'delete', renameEntry: 'delete',
};

export function guardedFileSystem(fs: WindowsFileSystem, who: FsPrincipal, actor?: FileActor): WindowsFileSystem {
  if (who.administrator && actor === undefined) return fs;
  return new Proxy(fs, {
    get(target, property) {
      const original = Reflect.get(target, property, target) as unknown;
      if (typeof original !== 'function') return original;
      const guard = typeof property === 'string' && !who.administrator ? GUARDS[property] : undefined;
      return (...args: unknown[]) => {
        const refusal = guard?.(target, who, args) ?? null;
        const perform = (): unknown => (original as (...a: unknown[]) => unknown).apply(target, args);
        if (refusal === null) return actor === undefined ? perform() : target.actingAs(actor, perform);
        const right = REFUSED_RIGHT[property as string];
        if (right !== undefined) target.noteRefusal(args[0] as string, right, actor);
        return refusal;
      };
    },
  });
}

export function principalOf(
  users: { getGroupsForUser(name: string): Array<{ name: string }>; membershipNamesOf(name: string): string[]; isAdmin(name?: string): boolean },
  name: string,
): FsPrincipal {
  const [account, ...domainGroups] = users.membershipNamesOf(name);
  return { name: account, groups: [...users.getGroupsForUser(name).map((group) => group.name), ...domainGroups], administrator: users.isAdmin(name) };
}

export function accessDenied(fs: WindowsFileSystem, path: string, who: FsPrincipal, right: FsRight): boolean {
  return !permits(fs, path, who, right);
}
