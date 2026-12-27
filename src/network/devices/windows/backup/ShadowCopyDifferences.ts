import { copyContent, isContentDeferred, type ContentHolder } from '@/network/core/DeferredContent';
import type { WinACE, WinAuditACE, WinFSEntry } from '../WindowsFileSystem';
import type { MandatoryLabel } from '../security/MandatoryLabel';
import { entryAt, frozenTree } from './FrozenTree';

interface HeldFields {
  readonly size: number;
  readonly mtime: number;
  readonly ctime: number;
  readonly attributes: readonly string[];
  readonly owner: string;
  readonly acl: readonly WinACE[];
  readonly aclProtected: boolean;
  readonly sacl: readonly WinAuditACE[] | null;
  readonly label: MandatoryLabel | null;
  readonly keepsAclOrder: boolean;
}

export interface HeldEntry extends Partial<HeldFields> {
  readonly path: string;
  readonly directory?: true;
  readonly content?: string;
}

export interface VolumeDifferences {
  readonly held: readonly HeldEntry[];
  readonly added: readonly string[];
}

const fieldsOf = (entry: WinFSEntry): HeldFields => ({
  size: entry.size, mtime: entry.mtime.getTime(), ctime: entry.ctime.getTime(), attributes: [...entry.attributes],
  owner: entry.owner, acl: entry.acl, aclProtected: entry.aclProtected === true, sacl: entry.sacl ?? null,
  label: entry.label ?? null, keepsAclOrder: entry.keepsAclOrder === true,
});

const childPath = (parent: string, name: string): string => (parent === '' ? name : `${parent}\\${name}`);

function sameContent(frozen: WinFSEntry, live: WinFSEntry): boolean {
  if (isContentDeferred(frozen) || isContentDeferred(live)) return frozen.mtime.getTime() === live.mtime.getTime();
  return frozen.content === live.content;
}

function contentWithoutProducing(entry: WinFSEntry): string {
  const reader: ContentHolder = { content: '', size: 0 };
  copyContent(entry, reader);
  return reader.content;
}

function heldEntry(path: string, frozen: WinFSEntry, live: WinFSEntry | undefined): HeldEntry | null {
  const own = fieldsOf(frozen);
  const kept = live === undefined ? null : fieldsOf(live);
  const changed = Object.fromEntries((Object.keys(own) as Array<keyof HeldFields>)
    .filter((field) => kept === null || JSON.stringify(own[field]) !== JSON.stringify(kept[field]))
    .map((field) => [field, own[field]])) as Partial<HeldFields>;
  const rewritten = frozen.type === 'file' && (live === undefined || !sameContent(frozen, live));
  if (live?.name === frozen.name && !rewritten && Object.keys(changed).length === 0) return null;
  return {
    path, ...(frozen.type === 'directory' ? { directory: true as const } : {}),
    ...(rewritten ? { content: contentWithoutProducing(frozen) } : {}), ...changed,
  };
}

export function differencesWithLive(frozen: WinFSEntry, live: WinFSEntry | null): VolumeDifferences {
  const held: HeldEntry[] = [];
  const added: string[] = [];
  const compare = (path: string, before: WinFSEntry, now: WinFSEntry | undefined): void => {
    const counterpart = now?.type === before.type ? now : undefined;
    const own = heldEntry(path, before, counterpart);
    if (own !== null) held.push(own);
    for (const [key, child] of before.children) compare(childPath(path, child.name), child, counterpart?.children.get(key));
    for (const [key, child] of counterpart?.children ?? []) if (!before.children.has(key)) added.push(childPath(path, child.name));
  };
  compare('', frozen, live ?? undefined);
  return { held, added };
}

const blankEntry = (type: WinFSEntry['type']): WinFSEntry => ({
  name: '', type, content: '', children: new Map(), size: 0, mtime: new Date(0), ctime: new Date(0), attributes: new Set(), owner: '', acl: [],
});

function applyHeld(entry: WinFSEntry, name: string, held: HeldEntry): void {
  entry.name = name;
  if (held.content !== undefined) entry.content = held.content;
  if (held.size !== undefined) entry.size = held.size;
  if (held.mtime !== undefined) entry.mtime = new Date(held.mtime);
  if (held.ctime !== undefined) entry.ctime = new Date(held.ctime);
  if (held.attributes !== undefined) entry.attributes = new Set(held.attributes);
  if (held.owner !== undefined) entry.owner = held.owner;
  if (held.acl !== undefined) entry.acl = held.acl.map((ace) => ({ ...ace }));
  if (held.aclProtected !== undefined) entry.aclProtected = held.aclProtected;
  if (held.label !== undefined) entry.label = held.label ?? undefined;
  if (held.keepsAclOrder !== undefined) entry.keepsAclOrder = held.keepsAclOrder || undefined;
  if (held.sacl !== undefined) entry.sacl = held.sacl?.map((ace) => ({ ...ace }));
}

function placeOf(root: WinFSEntry, path: string): { readonly siblings: Map<string, WinFSEntry>; readonly name: string } | null {
  const cut = path.lastIndexOf('\\');
  const parent = entryAt(root, cut < 0 ? '' : path.slice(0, cut));
  return parent === null ? null : { siblings: parent.children, name: path.slice(cut + 1) };
}

export function treeFromDifferences(live: WinFSEntry | null, { held, added }: VolumeDifferences): WinFSEntry {
  const root = live === null ? blankEntry('directory') : frozenTree(live);
  for (const path of added) {
    const place = placeOf(root, path);
    place?.siblings.delete(place.name.toLowerCase());
  }
  for (const entry of held) {
    if (entry.path === '') {
      applyHeld(root, root.name, entry);
      continue;
    }
    const place = placeOf(root, entry.path);
    if (place === null) continue;
    const type = entry.directory ? 'directory' : 'file';
    const existing = place.siblings.get(place.name.toLowerCase());
    const target = existing?.type === type ? existing : blankEntry(type);
    place.siblings.set(place.name.toLowerCase(), target);
    applyHeld(target, place.name, entry);
  }
  return root;
}
