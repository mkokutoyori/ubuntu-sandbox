import type { INode } from '../VirtualFileSystem';

const triad = (bits: number): string => `${bits & 4 ? 'r' : '-'}${bits & 2 ? 'w' : '-'}${bits & 1 ? 'x' : '-'}`;

export function accessAclEntries(inode: INode): string[] {
  const mode = inode.permissions;
  const extended = inode.aclUsers !== undefined || inode.aclGroups !== undefined;
  return [
    `user::${triad((mode >> 6) & 7)}`,
    ...[...(inode.aclUsers ?? [])].map(([name, bits]) => `user:${name}:${triad(bits)}`),
    `group::${triad((mode >> 3) & 7)}`,
    ...[...(inode.aclGroups ?? [])].map(([name, bits]) => `group:${name}:${triad(bits)}`),
    ...(extended ? ['mask::rwx'] : []),
    `other::${triad(mode & 7)}`,
  ];
}
