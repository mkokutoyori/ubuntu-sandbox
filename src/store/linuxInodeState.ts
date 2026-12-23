import { accessAclOf, type Acl, type ExtendedAcl } from '@/network/devices/linux/acl/PosixAcl';
import type { INode, VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import type { FileCapabilitySet } from '@/network/devices/linux/security/FileCapabilities';

export interface SavedExtendedAttributes {
  readonly acl?: ExtendedAcl;
  readonly defaultAcl?: Acl;
  readonly capabilities?: { readonly permitted: string; readonly inheritable: string; readonly effective: boolean };
}

export type SavedInode = readonly [path: string, number: number, mtime: number, ctime: number];

type FactoryTimes = ReadonlyMap<INode, { readonly mtime: number; readonly ctime: number }>;

function savedCapabilities(set: FileCapabilitySet): NonNullable<SavedExtendedAttributes['capabilities']> {
  return { permitted: set.permitted.toString(16), inheritable: set.inheritable.toString(16), effective: set.effective };
}

export function extendedAttributesOf(inode: INode): SavedExtendedAttributes {
  return {
    ...(inode.acl === undefined ? {} : { acl: inode.acl }),
    ...(inode.defaultAcl === undefined ? {} : { defaultAcl: inode.defaultAcl }),
    ...(inode.fileCapabilities === undefined ? {} : { capabilities: savedCapabilities(inode.fileCapabilities) }),
  };
}

export function sameExtendedAttributes(a: INode, b: INode): boolean {
  return JSON.stringify(extendedAttributesOf(a)) === JSON.stringify(extendedAttributesOf(b));
}

export function restoreExtendedAttributes(vfs: VirtualFileSystem, path: string, saved: SavedExtendedAttributes): void {
  const inode = vfs.resolveInode(path);
  if (inode === null) return;
  if (saved.acl !== undefined || inode.acl !== undefined) vfs.setAcl(path, 'access', accessAclOf({ ...inode, acl: saved.acl }));
  if (saved.defaultAcl !== undefined || inode.defaultAcl !== undefined) vfs.setAcl(path, 'default', saved.defaultAcl ?? []);
  if (saved.capabilities !== undefined) {
    const { permitted, inheritable, effective } = saved.capabilities;
    vfs.setFileCapabilities(path, { permitted: BigInt(`0x${permitted}`), inheritable: BigInt(`0x${inheritable}`), effective });
  } else if (inode.fileCapabilities !== undefined) {
    vfs.setFileCapabilities(path, null);
  }
}

function pathsByInode(vfs: VirtualFileSystem, kept: (path: string) => boolean): Map<INode, string[]> {
  const names = new Map<INode, string[]>();
  for (const path of vfs.find('/', { type: 'f' })) {
    if (!kept(path)) continue;
    const inode = vfs.resolveInode(path, false);
    if (inode !== null && inode.linkCount > 1) names.set(inode, [...(names.get(inode) ?? []), path]);
  }
  return names;
}

export function captureHardLinks(vfs: VirtualFileSystem, pristine: VirtualFileSystem, kept: (path: string) => boolean): string[][] {
  const shipped = new Set([...pathsByInode(pristine, kept).values()].map((paths) => paths.join('\n')));
  return [...pathsByInode(vfs, kept).values()].filter((paths) => paths.length > 1 && !shipped.has(paths.join('\n')));
}

export function restoreHardLinks(vfs: VirtualFileSystem, groups: readonly (readonly string[])[]): void {
  for (const [first, ...others] of groups) {
    const inode = vfs.resolveInode(first, false);
    if (inode === null) continue;
    for (const path of others) {
      if (vfs.resolveInode(path, false) === inode) continue;
      vfs.rmrf(path);
      vfs.createHardLink(path, first);
    }
  }
}

export function captureInodeTable(
  vfs: VirtualFileSystem, pristine: VirtualFileSystem, installedAt: number, kept: (path: string) => boolean,
): SavedInode[] {
  const table: SavedInode[] = [];
  for (const path of vfs.find('/', {})) {
    if (path === '/' || !kept(path)) continue;
    const inode = vfs.resolveInode(path, false);
    if (inode === null) continue;
    const shipped = pristine.resolveInode(path, false);
    const untouched = shipped !== null && shipped.id === inode.id
      && (inode.mtime === installedAt || inode.mtime === shipped.mtime)
      && (inode.ctime === installedAt || inode.ctime === shipped.ctime);
    if (!untouched) table.push([path, inode.id, inode.mtime, inode.ctime]);
  }
  return table;
}

export function factoryTimesOf(vfs: VirtualFileSystem): FactoryTimes {
  const times = new Map<INode, { mtime: number; ctime: number }>();
  for (const path of vfs.find('/', {})) {
    const inode = vfs.resolveInode(path, false);
    if (inode !== null) times.set(inode, { mtime: inode.mtime, ctime: inode.ctime });
  }
  return times;
}

export function restoreInodeTable(vfs: VirtualFileSystem, factory: FactoryTimes, table: readonly SavedInode[]): void {
  for (const [inode, { mtime, ctime }] of factory) Object.assign(inode, { mtime, ctime });
  const numbers = new Map<INode, number>();
  for (const [path, number, mtime, ctime] of table) {
    const inode = vfs.resolveInode(path, false);
    if (inode === null) continue;
    Object.assign(inode, { mtime, ctime });
    numbers.set(inode, number);
  }
  vfs.renumberInodes(numbers);
}
