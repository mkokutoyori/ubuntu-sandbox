import type { DiskPartition } from '@/network/devices/host/hardware/StorageDevice';
import { partitionUuid } from '@/network/devices/host/hardware/partitionUuid';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { TunableSettings } from './Superblock';

const MAGIC = 'E2UNDO02';

interface VolumeState {
  readonly uuid: string;
  readonly label: string;
  readonly settings: TunableSettings;
}

export interface UndoRecord {
  readonly before: VolumeState;
  readonly after: VolumeState | null;
}

const stateOf = (partition: DiskPartition, settings: TunableSettings): VolumeState => ({ uuid: partitionUuid(partition), label: partition.label, settings: { ...settings } });

export const recordOf = (content: string): UndoRecord | null => (content.startsWith(MAGIC) ? JSON.parse(content.slice(MAGIC.length)) as UndoRecord : null);

export function startUndoFile(
  vfs: VirtualFileSystem, path: string, partition: DiskPartition, settings: TunableSettings, owner: { readonly uid: number; readonly gid: number },
): string | null {
  const existing = vfs.readFile(path);
  if (existing !== null && existing !== '' && recordOf(existing) === null) return 'Undo file corrupt';
  if (existing) return null;
  const record: UndoRecord = { before: stateOf(partition, settings), after: null };
  return vfs.writeFile(path, MAGIC + JSON.stringify(record), owner.uid, owner.gid, 0o177) === false ? 'No such file or directory' : null;
}

export function finishUndoFile(vfs: VirtualFileSystem, path: string, partition: DiskPartition, settings: TunableSettings): void {
  const inode = vfs.resolveInode(path);
  const record = inode === null ? null : recordOf(inode.content);
  if (inode === null || record === null) return;
  vfs.writeFile(path, MAGIC + JSON.stringify({ ...record, after: stateOf(partition, settings) }), inode.uid, inode.gid, 0o177);
}

export function restore(partition: DiskPartition, settings: TunableSettings, { uuid, label, settings: past }: VolumeState): void {
  Object.assign(settings, past);
  partition.uuid = uuid;
  partition.label = label;
}
