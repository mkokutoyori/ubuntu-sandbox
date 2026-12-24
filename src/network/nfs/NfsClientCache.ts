import { bytesToHex } from '@/crypto/encoding';
import type { Fattr3, NfsFileHandle, WccData } from './wire/NfsTypes';
import { Ftype3 } from './wire/NfsConstants';

export interface NfsCacheOptions {
  readonly regularMinSeconds: number;
  readonly regularMaxSeconds: number;
  readonly directoryMinSeconds: number;
  readonly directoryMaxSeconds: number;
  readonly closeToOpen: boolean;
  readonly lookups: 'all' | 'positive' | 'none';
}

export const DEFAULT_NFS_CACHE_OPTIONS: NfsCacheOptions = {
  regularMinSeconds: 3,
  regularMaxSeconds: 60,
  directoryMinSeconds: 30,
  directoryMaxSeconds: 60,
  closeToOpen: true,
  lookups: 'all',
};

const NEVER_CACHED = { regularMinSeconds: 0, regularMaxSeconds: 0, directoryMinSeconds: 0, directoryMaxSeconds: 0 };

const LOOKUP_CACHE_OF: Readonly<Record<string, NfsCacheOptions['lookups']>> = {
  all: 'all', pos: 'positive', positive: 'positive', none: 'none',
};

export function nfsCacheOptions(mountOptions: readonly string[]): NfsCacheOptions {
  let options = DEFAULT_NFS_CACHE_OPTIONS;
  let attributesCached = true;
  for (const option of mountOptions) {
    const [name, value] = option.split('=');
    const seconds = Number(value);
    switch (name) {
      case 'ac': attributesCached = true; break;
      case 'noac': attributesCached = false; break;
      case 'cto': options = { ...options, closeToOpen: true }; break;
      case 'nocto': options = { ...options, closeToOpen: false }; break;
      case 'acregmin': options = { ...options, regularMinSeconds: seconds }; break;
      case 'acregmax': options = { ...options, regularMaxSeconds: seconds }; break;
      case 'acdirmin': options = { ...options, directoryMinSeconds: seconds }; break;
      case 'acdirmax': options = { ...options, directoryMaxSeconds: seconds }; break;
      case 'actimeo': options = {
        ...options, regularMinSeconds: seconds, regularMaxSeconds: seconds, directoryMinSeconds: seconds, directoryMaxSeconds: seconds,
      }; break;
      case 'lookupcache': options = { ...options, lookups: LOOKUP_CACHE_OF[value] ?? options.lookups }; break;
    }
  }
  return attributesCached ? options : { ...options, ...NEVER_CACHED };
}

interface CachedInode {
  attributes: Fattr3;
  readAtMs: number;
  timeoutMs: number;
  timeoutSetAtMs: number;
  revision: number;
}

interface CachedName {
  readonly handle: NfsFileHandle | null;
  readonly directoryRevision: number;
}

export interface NfsAttributeObserver {
  observed(handle: NfsFileHandle, attributes: Fattr3 | null): void;
  changed(handle: NfsFileHandle, change: WccData): void;
}

function changeOf(attributes: { readonly ctime: { readonly seconds: number; readonly nseconds: number } }): string {
  return `${attributes.ctime.seconds}.${attributes.ctime.nseconds}`;
}

export class NfsClientCache implements NfsAttributeObserver {
  private readonly inodes = new Map<string, CachedInode>();
  private readonly names = new Map<string, Map<string, CachedName>>();
  private revisions = 0;

  constructor(private readonly options: NfsCacheOptions, private readonly nowMs: () => number) {}

  get closeToOpen(): boolean {
    return this.options.closeToOpen;
  }

  private bounds(type: Ftype3): { min: number; max: number } {
    return type === Ftype3.NF3DIR
      ? { min: this.options.directoryMinSeconds * 1000, max: this.options.directoryMaxSeconds * 1000 }
      : { min: this.options.regularMinSeconds * 1000, max: this.options.regularMaxSeconds * 1000 };
  }

  observed(handle: NfsFileHandle, attributes: Fattr3 | null): void {
    if (attributes) this.refresh(bytesToHex(handle), attributes, false);
  }

  changed(handle: NfsFileHandle, change: WccData): void {
    const key = bytesToHex(handle);
    const known = this.inodes.get(key);
    if (!change.after) {
      this.inodes.delete(key);
      return;
    }
    const oursAlone = known !== undefined && change.before !== null && changeOf(change.before) === changeOf(known.attributes);
    this.refresh(key, change.after, oursAlone);
  }

  private refresh(key: string, attributes: Fattr3, oursAlone: boolean): void {
    const now = this.nowMs();
    const { min, max } = this.bounds(attributes.type);
    const known = this.inodes.get(key);
    if (!known || (!oursAlone && changeOf(known.attributes) !== changeOf(attributes))) {
      this.inodes.set(key, { attributes, readAtMs: now, timeoutMs: min, timeoutSetAtMs: now, revision: ++this.revisions });
      return;
    }
    if (now >= known.timeoutSetAtMs + known.timeoutMs) known.timeoutMs = Math.min(known.timeoutMs * 2, max);
    known.timeoutSetAtMs = now;
    known.readAtMs = now;
    known.attributes = attributes;
  }

  freshAttributes(handle: NfsFileHandle): Fattr3 | null {
    const known = this.inodes.get(bytesToHex(handle));
    return known && this.nowMs() < known.readAtMs + known.timeoutMs ? known.attributes : null;
  }

  nameIn(directory: NfsFileHandle, name: string): { readonly handle: NfsFileHandle | null } | null {
    if (this.options.lookups === 'none') return null;
    const key = bytesToHex(directory);
    const entry = this.names.get(key)?.get(name);
    if (!entry || entry.directoryRevision !== this.inodes.get(key)?.revision) return null;
    return entry.handle === null && this.options.lookups === 'positive' ? null : entry;
  }

  remember(directory: NfsFileHandle, name: string, handle: NfsFileHandle | null): void {
    const key = bytesToHex(directory);
    const revision = this.inodes.get(key)?.revision;
    if (revision === undefined) return;
    const names = this.names.get(key) ?? new Map<string, CachedName>();
    names.set(name, { handle, directoryRevision: revision });
    this.names.set(key, names);
  }

  forgetName(directory: NfsFileHandle, name: string): void {
    this.names.get(bytesToHex(directory))?.delete(name);
  }

  forgetHandle(directory: NfsFileHandle, name: string): boolean {
    const names = this.names.get(bytesToHex(directory));
    return names !== undefined && names.get(name)?.handle != null && names.delete(name);
  }
}
