import type { INode, VirtualFileSystem } from '../VirtualFileSystem';

export interface FileBelow {
  readonly path: string;
  readonly inode: INode;
}

export function* filesBelow(vfs: VirtualFileSystem, directory: string): Generator<FileBelow> {
  for (const { name, inode } of vfs.listDirectory(directory) ?? []) {
    if (name === '.' || name === '..') continue;
    const path = `${directory}/${name}`;
    yield { path, inode };
    if (inode.type === 'directory') yield* filesBelow(vfs, path);
  }
}
