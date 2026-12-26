import { copyContent } from '@/network/core/DeferredContent';
import type { WinFSEntry } from '../WindowsFileSystem';

export function frozenTree(entry: WinFSEntry): WinFSEntry {
  const { content: _content, ...held } = Object.getOwnPropertyDescriptors(entry);
  const copy = Object.defineProperties({}, held) as WinFSEntry;
  copy.children = new Map([...entry.children].map(([key, child]) => [key, frozenTree(child)]));
  copy.attributes = new Set(entry.attributes);
  copy.acl = entry.acl.map(ace => ({ ...ace }));
  if (entry.sacl) copy.sacl = entry.sacl.map(ace => ({ ...ace }));
  copyContent(entry, copy);
  return copy;
}

export function entryAt(root: WinFSEntry, relative: string): WinFSEntry | null {
  let current: WinFSEntry | undefined = root;
  for (const part of relative.split('\\').filter(Boolean)) current = current?.children.get(part.toLowerCase());
  return current ?? null;
}
