import type { AuditedRight, FileActor, FsAccessRight, WindowsFileSystem } from './WindowsFileSystem';
import { parentPathOf } from './windowsPath';

export interface FsPrincipal {
  readonly name: string;
  readonly groups: readonly string[];
  readonly administrator: boolean;
  readonly denyOnlyGroups?: readonly string[];
  readonly owner?: string;
  readonly backupIntent?: boolean;
}

export type FsRight = FsAccessRight;

export const ADMINISTRATORS_OWNER = 'BUILTIN\\Administrators';

const DENIED = { ok: false, error: 'Access is denied.' } as const;

function parentOf(path: string): string {
  return parentPathOf(path) || path;
}

export function accessIdentities(who: FsPrincipal): ReadonlySet<string> {
  return new Set([
    who.name.toLowerCase(), 'everyone', 'authenticated users', 'users', 'interactive',
    ...who.groups.map((group) => group.toLowerCase()),
    ...(who.administrator ? ['administrators'] : []),
  ]);
}

export function ownsObject(fs: WindowsFileSystem, path: string, who: FsPrincipal): boolean {
  const owner = fs.getOwner(path);
  return [...accessIdentities(who)].some((identity) => fs.sameAccount(identity, owner));
}

export function mayReadPermissions(fs: WindowsFileSystem, path: string, who: FsPrincipal): boolean {
  return ownsObject(fs, path, who) || permits(fs, path, who, 'read-permissions');
}

export function mayChangePermissions(fs: WindowsFileSystem, path: string, who: FsPrincipal): boolean {
  return !fs.isRemote(path) && !fs.isLabelledAbove(path, accessIdentities(who)) && (ownsObject(fs, path, who) || permits(fs, path, who, 'change-permissions'));
}

export function permits(fs: WindowsFileSystem, path: string, who: FsPrincipal, right: FsRight): boolean {
  if (who.backupIntent === true || fs.isRemote(path)) return true;
  const target = fs.exists(path) ? path : nearestExisting(fs, parentOf(path));
  if (!fs.exists(target)) return true;
  return fs.accessAllowed(target, accessIdentities(who), fs.exists(path) ? right : 'read', new Set(who.denyOnlyGroups ?? []));
}

function nearestExisting(fs: WindowsFileSystem, path: string): string {
  let current = path;
  while (current.length > 3 && !fs.exists(current) && parentOf(current) !== current) current = parentOf(current);
  return current;
}

function mayCreateAt(fs: WindowsFileSystem, path: string, who: FsPrincipal, right: FsRight = 'write'): boolean {
  return fs.exists(path) ? permits(fs, path, who, 'write') : permits(fs, nearestExisting(fs, parentOf(path)), who, right);
}

function mayRemove(fs: WindowsFileSystem, path: string, who: FsPrincipal): boolean {
  return !fs.isLabelledAbove(path, accessIdentities(who)) && (permits(fs, path, who, 'write') || permits(fs, parentOf(path), who, 'write'));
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

const CREATED_PATH: Readonly<Record<string, number>> = { createFile: 0, appendFile: 0, mkdir: 0, makeDirectories: 0, copyFile: 1 };

function firstMissing(fs: WindowsFileSystem, path: string): string | null {
  let missing: string | null = null;
  for (let current = path; current.length > 3 && !fs.exists(current); current = parentOf(current)) {
    missing = current;
    if (parentOf(current) === current) break;
  }
  return missing;
}

function ownCreated(fs: WindowsFileSystem, from: string, to: string, owner: string): void {
  for (let current = to; current.length >= from.length; current = parentOf(current)) {
    fs.setOwner(current, owner);
    if (current === parentOf(current)) return;
  }
}

export function guardedFileSystem(fs: WindowsFileSystem, who: FsPrincipal, actor?: FileActor): WindowsFileSystem {
  return new Proxy(fs, {
    get(target, property) {
      const original = Reflect.get(target, property, target) as unknown;
      if (typeof original !== 'function') return original;
      const guard = typeof property === 'string' ? GUARDS[property] : undefined;
      const createdAt = typeof property === 'string' && who.owner !== undefined ? CREATED_PATH[property] : undefined;
      return (...args: unknown[]) => {
        const call = (): unknown => (original as (...a: unknown[]) => unknown).apply(target, args);
        const refusal = (who.backupIntent === true ? null : guard?.(target, who, args)) ?? null;
        const run = (): unknown => (who.backupIntent === true ? target.openingForBackup(call) : call());
        const perform = (): unknown => {
          const keepsOwner = (args[2] as { security?: boolean } | undefined)?.security === true;
          const created = createdAt === undefined || keepsOwner ? null : args[createdAt] as string;
          const missing = created === null || target.isRemote(created) ? null : firstMissing(target, created);
          const outcome = run();
          if (created !== null && missing !== null) ownCreated(target, missing, created, who.owner!);
          return outcome;
        };
        if (refusal === null) return actor === undefined ? perform() : target.actingAs(actor, perform);
        const right = REFUSED_RIGHT[property as string];
        if (right !== undefined) target.noteRefusal(args[0] as string, right, actor);
        return refusal;
      };
    },
  });
}

export function principalOf(
  users: { getGroupsForUser(name: string): Array<{ name: string }>; membershipNamesOf(name: string): string[]; isAdmin(name?: string): boolean; qualifiedAccountName(name: string): string | null },
  name: string,
): FsPrincipal {
  const [account, ...domainGroups] = users.membershipNamesOf(name);
  const administrator = users.isAdmin(name);
  return {
    name: account, groups: [...users.getGroupsForUser(name).map((group) => group.name), ...domainGroups], administrator,
    owner: administrator ? ADMINISTRATORS_OWNER : users.qualifiedAccountName(account) ?? account,
  };
}

export function accessDenied(fs: WindowsFileSystem, path: string, who: FsPrincipal, right: FsRight): boolean {
  return !permits(fs, path, who, right);
}
