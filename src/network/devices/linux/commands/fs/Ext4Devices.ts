import type { DiskPartition } from '@/network/devices/host/hardware/StorageDevice';
import { partitionUuid } from '@/network/devices/host/hardware/partitionUuid';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { formatLocalTime } from '../../system/SystemInfo';
import { EXT_FILESYSTEMS, settingsOf } from '../../ext4/Ext4Volumes';
import { inodesOf } from '../../ext4/TreeCensus';
import { RESERVED_INODES, type SuperblockFacts, type SuperblockNames } from '../../ext4/Superblock';

export const E2FSPROGS_RELEASE = '1.46.5 (30-Dec-2021)';
export const BAD_MAGIC = 'Bad magic number in super-block';
export const NO_SUPERBLOCK = "Couldn't find valid filesystem superblock.\n";

export interface OpenedVolume {
  readonly partition: DiskPartition;
  readonly facts: SuperblockFacts;
}

export type Opened = OpenedVolume | { readonly refusal: string };

const createdMsOf = (ctx: LinuxCommandContext): number => ctx.executor.vfs.resolveInode('/usr')?.mtime ?? 0;

export function openVolume(ctx: LinuxCommandContext, device: string): Opened {
  const { executor } = ctx;
  const partitions = executor.hardware.storage.flatMap((disk) => disk.partitions);
  const tag = /^(LABEL|UUID)=(.*)$/.exec(device);
  const path = tag === null ? executor.vfs.normalizePath(device, executor.getCwd()) : '';
  const partition = partitions.find((part) => (tag === null ? `/dev/${part.name}` === path : tag[1] === 'LABEL' ? part.label === tag[2] : partitionUuid(part) === tag[2]));
  if (partition === undefined && !executor.vfs.exists(path)) return { refusal: 'No such file or directory' };
  if (executor.userMgr.currentUid !== 0) return { refusal: 'Permission denied' };
  if (partition === undefined || !EXT_FILESYSTEMS.has(partition.fsType)) return { refusal: BAD_MAGIC };
  const nowMs = executor.serviceMgr.nowUsec() / 1000;
  const createdMs = createdMsOf(ctx);
  const settings = settingsOf(partition, createdMs);
  const mount = executor.mountTable.list().find((entry) => entry.source === `/dev/${partition.name}` && !entry.isBind)?.target ?? null;
  const tree = partition.mountPoint || '/nonexistent';
  const isRoot = tree === '/';
  return {
    partition,
    facts: {
      sizeBytes: partition.sizeBytes, uuid: partitionUuid(partition), label: partition.label, lastMountedOn: settings.lastMountedOn ?? partition.mountPoint, isMounted: mount !== null, createdMs,
      freeBytes: isRoot ? executor.vfs.freeBytes('/') : partition.sizeBytes - executor.vfs.bytesUnder(tree),
      usedInodes: isRoot ? executor.vfs.usedInodes() : RESERVED_INODES + inodesOf(executor.vfs.censusOf(tree)),
      mountedMs: settings.mountedMs ?? executor.lifecycle.bootedAt()?.getTime() ?? createdMs, writtenMs: nowMs, settings,
    },
  };
}

export function namesOf(ctx: LinuxCommandContext): SuperblockNames {
  const { userMgr, serviceMgr } = ctx.executor;
  return {
    user: (uid) => userMgr.getAllUsers().find((account) => account.uid === uid)?.username ?? null,
    group: (gid) => userMgr.getGroupByGid(gid)?.name ?? null,
    ctime: (ms) => formatLocalTime('%c', ms, serviceMgr.zone()),
  };
}
