import { bytesToBase64 } from '@/crypto/encoding';
import { attributeBit, HASHES, includesAny, type AttributeKey, type AttributeSet } from './AideAttributes';

export interface AideAcl {
  readonly access: string | null;
  readonly defaults: string | null;
}

export interface AideXattr {
  readonly name: string;
  readonly value: Uint8Array;
}

export interface AideEntry {
  readonly path: string;
  readonly attributes: AttributeSet;
  readonly mode: number;
  readonly inode: number;
  readonly linkTarget: string | null;
  readonly uid: number;
  readonly gid: number;
  readonly size: number;
  readonly atime: number;
  readonly ctime: number;
  readonly mtime: number;
  readonly linkCount: number;
  readonly blocks: number;
  readonly hashes: ReadonlyMap<AttributeKey, string>;
  readonly acl: AideAcl | null;
  readonly xattrs: readonly AideXattr[] | null;
  readonly selinux: string | null;
  readonly inodeFlags: number;
  readonly capabilities: string | null;
}

export const EMPTY_ENTRY: AideEntry = {
  path: '', attributes: 0n, mode: 0, inode: 0, linkTarget: null, uid: 0, gid: 0, size: 0, atime: 0, ctime: 0, mtime: 0, linkCount: 0,
  blocks: 0, hashes: new Map(), acl: null, xattrs: null, selinux: null, inodeFlags: 0, capabilities: null,
};

export function computeHashes(bytes: Uint8Array, wanted: AttributeSet): Map<AttributeKey, string> {
  const computed = new Map<AttributeKey, string>();
  for (const { key, digest } of HASHES) {
    if (digest !== null && includesAny(wanted, attributeBit(key))) computed.set(key, bytesToBase64(digest(bytes)));
  }
  return computed;
}
