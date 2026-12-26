import type { StorageDevice } from '@/network/devices/host/hardware/StorageDevice';
import { partitionPartUuid, partitionUuid } from '@/network/devices/host/hardware/partitionUuid';
import { NULL_UUID } from '../ext4/Superblock';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import { blockDeviceNumber } from './DeviceNumbers';

const DISK_GROUP = 6;
const NODE_MODE = 0o660;

function linksIn(vfs: VirtualFileSystem, directory: string, names: ReadonlyMap<string, string>): void {
  for (const { name } of vfs.listDirectory(directory) ?? []) if (name !== '.' && name !== '..') vfs.deleteFile(`${directory}/${name}`);
  if (names.size === 0) return;
  vfs.mkdirp(directory, 0o755, 0, 0);
  for (const [name, device] of names) vfs.createSymlink(`${directory}/${name}`, `../../${device}`, 0, 0);
}

export function nameDisksByContent(vfs: VirtualFileSystem, storage: readonly StorageDevice[]): void {
  const partitions = storage.flatMap((disk) => disk.partitions).filter(({ fsType }) => fsType !== '');
  linksIn(vfs, '/dev/disk/by-uuid', new Map(partitions.filter((part) => partitionUuid(part) !== NULL_UUID).map((part) => [partitionUuid(part), part.name])));
  linksIn(vfs, '/dev/disk/by-partuuid', new Map(partitions.map((part) => [partitionPartUuid(part), part.name])));
  linksIn(vfs, '/dev/disk/by-label', new Map(partitions.filter(({ label }) => label !== '').map(({ label, name }) => [label.replace(/[/ ]/g, (ch) => `\\x${ch.charCodeAt(0).toString(16)}`), name])));
}

export function createBlockDevices(vfs: VirtualFileSystem, storage: readonly StorageDevice[]): void {
  for (const { name, partitions } of storage) {
    for (const node of [name, ...partitions.map((part) => part.name)]) {
      const number = blockDeviceNumber(node);
      if (number !== null) vfs.createDevice(`/dev/${node}`, 'blockdev', number.major, number.minor, NODE_MODE, 0, DISK_GROUP);
    }
  }
  nameDisksByContent(vfs, storage);
}

export function procPartitions(storage: readonly StorageDevice[]): string {
  const rows = storage.flatMap(({ name, sizeBytes, partitions }) => [{ name, sizeBytes }, ...partitions]).map(({ name, sizeBytes }) => {
    const { major, minor } = blockDeviceNumber(name) ?? { major: 0, minor: 0 };
    return `${String(major).padStart(4)}  ${String(minor).padStart(7)} ${String(Math.floor(sizeBytes / 1024)).padStart(10)} ${name}\n`;
  });
  return `major minor  #blocks  name\n\n${rows.join('')}`;
}
