import { newGuid } from '@/powershell/runtime/newGuid';
import type { RemoteNode, RemoteVolume, RemoteVolumeInformation } from '../RemoteVolume';
import { ERROR_FILE_NOT_FOUND, ERROR_WRITE_PROTECT } from '../win32ErrorText';
import type { WindowsFileSystem, WinFSEntry } from '../WindowsFileSystem';
import { entryAt, frozenTree } from './FrozenTree';
import { differencesWithLive, treeFromDifferences, type VolumeDifferences } from './ShadowCopyDifferences';

const DEVICE_PREFIX = 'HarddiskVolumeShadowCopy';
const DEFAULT_STORAGE_SHARE = 0.1;

export const GLOBAL_ROOT = '\\\\?\\GLOBALROOT';

export type ShadowCopyKind = 'ClientAccessible' | 'ApplicationRollback';

export interface ShadowCopy {
  readonly id: string;
  readonly setId: string;
  readonly volume: string;
  readonly deviceNumber: number;
  readonly createdMs: number;
  readonly kind: ShadowCopyKind;
  readonly root: WinFSEntry;
}

export interface SavedShadowCopies {
  readonly copies: ReadonlyArray<Omit<ShadowCopy, 'root'> & VolumeDifferences>;
  readonly maximums: ReadonlyArray<readonly [string, number]>;
  readonly nextDevice: number;
}

export interface ShadowStorage {
  readonly volume: string;
  readonly usedBytes: number;
  readonly maximumBytes: number;
  readonly capacityBytes: number;
}

const shadowDevicePath = (shadow: ShadowCopy): string => `${GLOBAL_ROOT}\\Device\\${DEVICE_PREFIX}${shadow.deviceNumber}`;

const nodeOf = (entry: WinFSEntry): RemoteNode => ({
  name: entry.name,
  isDirectory: entry.type === 'directory',
  size: entry.size,
  modified: entry.mtime.getTime(),
  created: entry.ctime.getTime(),
  attributes: [...entry.attributes],
});

export class ShadowCopyStore implements RemoteVolume {
  readonly remote = GLOBAL_ROOT;

  private readonly shadows: ShadowCopy[] = [];
  private readonly maximums = new Map<string, number>();
  private nextDevice = 1;

  constructor(private readonly fs: WindowsFileSystem, private readonly nowMs: () => number) {}

  devicePathOf(shadow: ShadowCopy): string { return shadowDevicePath(shadow); }

  create(volume: string, kind: ShadowCopyKind = 'ClientAccessible'): ShadowCopy | null {
    const live = this.fs.resolve(`${volume}\\`);
    if (live === null) return null;
    const shadow: ShadowCopy = {
      id: `{${newGuid()}}`, setId: `{${newGuid()}}`, volume, kind,
      deviceNumber: this.nextDevice++, createdMs: this.nowMs(), root: frozenTree(live),
    };
    this.shadows.push(shadow);
    if (kind === 'ClientAccessible') this.makeRoom(volume);
    return shadow;
  }

  copies(): readonly ShadowCopy[] { return this.shadows; }

  list(path: string): ReturnType<RemoteVolume['list']> {
    const entry = this.locate(path);
    if (entry === null) return { ok: false, error: ERROR_FILE_NOT_FOUND };
    return { ok: true, entries: [...entry.children.values()].map(nodeOf) };
  }

  release(shadow: ShadowCopy): void {
    const index = this.shadows.indexOf(shadow);
    if (index >= 0) this.shadows.splice(index, 1);
  }

  saved(): SavedShadowCopies | undefined {
    if (this.shadows.length === 0) return undefined;
    return {
      copies: this.shadows.map(({ root, ...identity }) => ({ ...identity, ...differencesWithLive(root, this.fs.resolve(`${identity.volume}\\`)) })),
      maximums: [...this.maximums],
      nextDevice: this.nextDevice,
    };
  }

  restore({ copies, maximums, nextDevice }: SavedShadowCopies): void {
    this.shadows.splice(0, this.shadows.length, ...copies.map(({ held, added, ...identity }) => (
      { ...identity, root: treeFromDifferences(this.fs.resolve(`${identity.volume}\\`), { held, added }) })));
    this.maximums.clear();
    for (const [volume, bytes] of maximums) this.maximums.set(volume, bytes);
    this.nextDevice = nextDevice;
  }

  storageOf(volume: string): ShadowStorage {
    const capacityBytes = this.fs.getDriveCapacity(volume);
    return {
      volume, capacityBytes,
      usedBytes: this.shadows.filter(shadow => shadow.volume === volume).reduce((sum, shadow) => sum + this.differenceOf(shadow), 0),
      maximumBytes: this.maximums.get(volume) ?? Math.floor(capacityBytes * DEFAULT_STORAGE_SHARE),
    };
  }

  limitStorage(volume: string, maximumBytes: number): void {
    this.maximums.set(volume, maximumBytes);
    this.makeRoom(volume);
  }

  stat(path: string): ReturnType<RemoteVolume['stat']> {
    const entry = this.locate(path);
    return entry === null ? { ok: false, error: ERROR_FILE_NOT_FOUND } : { ok: true, node: nodeOf(entry), canonical: path };
  }

  read(path: string): ReturnType<RemoteVolume['read']> {
    const entry = this.locate(path);
    return entry?.type === 'file' ? { ok: true, content: entry.content } : { ok: false, error: ERROR_FILE_NOT_FOUND };
  }

  write(): ReturnType<RemoteVolume['write']> { return this.readOnly(); }
  mkdir(): ReturnType<RemoteVolume['mkdir']> { return this.readOnly(); }
  remove(): ReturnType<RemoteVolume['remove']> { return this.readOnly(); }
  removeDirectory(): ReturnType<RemoteVolume['removeDirectory']> { return this.readOnly(); }
  rename(): ReturnType<RemoteVolume['rename']> { return this.readOnly(); }
  setAttributes(): ReturnType<RemoteVolume['setAttributes']> { return this.readOnly(); }
  setModified(): ReturnType<RemoteVolume['setModified']> { return this.readOnly(); }

  volumeInfo(): { ok: boolean; volume: RemoteVolumeInformation } {
    return { ok: true, volume: { label: '', serial: this.fs.getVolumeSerialNumber('C'), capacity: this.fs.getDriveCapacity('C'), free: 0 } };
  }

  private readOnly(): { ok: false; error: string } { return { ok: false, error: ERROR_WRITE_PROTECT }; }

  private locate(path: string): WinFSEntry | null {
    const match = /^Device\\HarddiskVolumeShadowCopy(\d+)(?:\\(.*))?$/i.exec(path);
    const shadow = match === null ? undefined : this.shadows.find(held => held.deviceNumber === Number(match[1]));
    return shadow === undefined ? null : entryAt(shadow.root, match?.[2] ?? '');
  }

  private differenceOf(shadow: ShadowCopy): number {
    const live = this.fs.resolve(`${shadow.volume}\\`);
    return live === null ? 0 : changedBytes(shadow.root, live);
  }

  private makeRoom(volume: string): void {
    for (;;) {
      const held = this.shadows.filter(shadow => shadow.volume === volume && shadow.kind === 'ClientAccessible');
      const storage = this.storageOf(volume);
      if (held.length === 0 || storage.usedBytes <= storage.maximumBytes) return;
      this.release(held[0]);
    }
  }
}

function changedBytes(frozen: WinFSEntry, live: WinFSEntry | undefined): number {
  if (frozen.type === 'file') {
    const same = live !== undefined && live.type === 'file' && live.size === frozen.size && live.mtime.getTime() === frozen.mtime.getTime();
    return same ? 0 : frozen.size;
  }
  let changed = 0;
  for (const [key, child] of frozen.children) changed += changedBytes(child, live?.children.get(key));
  return changed;
}
