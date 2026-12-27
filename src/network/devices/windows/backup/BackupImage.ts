import { securityMarksOf, type WindowsFileSystem, type WinACE, type WinAuditACE, type WinFSEntry } from '../WindowsFileSystem';
import type { MandatoryLabel } from '../security/MandatoryLabel';

export interface ImageNode {
  readonly name: string;
  readonly type: 'file' | 'directory';
  readonly content?: string;
  readonly size: number;
  readonly modified: number;
  readonly created: number;
  readonly attributes: readonly string[];
  readonly owner: string;
  readonly acl: readonly WinACE[];
  readonly aclProtected: boolean;
  readonly sacl: readonly WinAuditACE[];
  readonly label?: MandatoryLabel;
  readonly keepsAclOrder?: true;
  readonly children?: readonly ImageNode[];
}

const IMAGE_SIGNATURE = 'vhdxfile';

export function imageOf(entry: WinFSEntry, excluded: (relative: string) => boolean, relative = ''): ImageNode {
  const common = {
    name: entry.name, type: entry.type, size: entry.size, modified: entry.mtime.getTime(), created: entry.ctime.getTime(),
    attributes: [...entry.attributes], owner: entry.owner, acl: entry.acl, aclProtected: entry.aclProtected === true, sacl: entry.sacl ?? [], ...securityMarksOf(entry),
  };
  if (entry.type === 'file') return { ...common, content: entry.content };
  const children = [...entry.children.values()]
    .map(child => ({ child, path: relative === '' ? child.name : `${relative}\\${child.name}` }))
    .filter(({ path }) => !excluded(path));
  return { ...common, children: children.map(({ child, path }) => imageOf(child, excluded, path)) };
}

export function selectedImageOf(root: WinFSEntry, selections: readonly string[], excluded: (relative: string) => boolean): ImageNode {
  const wanted = selections.map(path => path.toLowerCase());
  const leadsTo = (relative: string): boolean => {
    const key = relative.toLowerCase();
    return wanted.some(path => path === '' || key === path || key.startsWith(`${path}\\`) || path.startsWith(`${key}\\`));
  };
  return imageOf(root, relative => !leadsTo(relative) || excluded(relative));
}

export const packImage = (volume: string, root: ImageNode): string => `${IMAGE_SIGNATURE}${JSON.stringify({ volume, root })}`;

export function unpackImage(content: string): { volume: string; root: ImageNode } | null {
  if (!content.startsWith(IMAGE_SIGNATURE)) return null;
  try {
    return JSON.parse(content.slice(IMAGE_SIGNATURE.length)) as { volume: string; root: ImageNode };
  } catch {
    return null;
  }
}

export function nodeAt(root: ImageNode, relative: string): ImageNode | null {
  let current: ImageNode | undefined = root;
  for (const part of relative.split('\\').filter(Boolean)) {
    current = current?.children?.find(child => child.name.toLowerCase() === part.toLowerCase());
  }
  return current ?? null;
}

export type ExistingFilePolicy = 'Overwrite' | 'CreateCopy' | 'Skip';

export interface RecoveryOptions {
  readonly recursive: boolean;
  readonly existing: ExistingFilePolicy;
  readonly restoreAcl: boolean;
  readonly copyPrefix: string;
}

export interface RecoveryTally {
  readonly recovered: string[];
  readonly failed: Array<{ path: string; error: string }>;
  bytes: number;
}

function dress(fs: WindowsFileSystem, path: string, node: ImageNode, restoreAcl: boolean): void {
  const entry = fs.resolve(path);
  if (entry === null) return;
  entry.mtime = new Date(node.modified);
  if (!fs.isRemote(path)) entry.ctime = new Date(node.created);
  entry.attributes = new Set(node.attributes);
  if (restoreAcl && !fs.isRemote(path)) fs.applySecurityDescriptor(path, { owner: node.owner, acl: node.acl, aclProtected: node.aclProtected, sacl: node.sacl, ...securityMarksOf(node) });
}

export function recoverNode(fs: WindowsFileSystem, node: ImageNode, folder: string, options: RecoveryOptions, tally: RecoveryTally, top = true): void {
  const base = folder.endsWith('\\') ? folder : `${folder}\\`;
  if (node.type === 'directory') {
    const path = `${base}${node.name}`;
    const isNew = !fs.exists(path);
    fs.mkdirp(path);
    for (const child of node.children ?? []) {
      if (child.type === 'directory' && !options.recursive) continue;
      recoverNode(fs, child, path, options, tally, false);
    }
    if (isNew || top) dress(fs, path, node, options.restoreAcl);
    return;
  }
  let path = `${base}${node.name}`;
  if (fs.exists(path)) {
    if (options.existing === 'Skip') return;
    if (options.existing === 'CreateCopy') path = `${base}${options.copyPrefix} ${node.name}`;
  }
  const written = fs.createFile(path, node.content ?? '');
  if (!written.ok) {
    tally.failed.push({ path, error: written.error ?? '' });
    return;
  }
  dress(fs, path, node, options.restoreAcl);
  tally.recovered.push(path);
  tally.bytes += node.size;
}
