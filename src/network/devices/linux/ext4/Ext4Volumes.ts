import type { DiskPartition } from '@/network/devices/host/hardware/StorageDevice';
import { defaultSettings, type TunableSettings } from './Superblock';

const settings = new WeakMap<DiskPartition, TunableSettings>();

export const EXT_FILESYSTEMS: ReadonlySet<string> = new Set(['ext2', 'ext3', 'ext4']);

export function settingsOf(partition: DiskPartition, createdMs: number): TunableSettings {
  const known = settings.get(partition);
  if (known !== undefined) return known;
  const fresh = defaultSettings(createdMs);
  settings.set(partition, fresh);
  return fresh;
}

export function checkReasonAtMount(partition: DiskPartition, { maximumMountCount, mountCount, intervalSeconds, lastCheckedMs }: TunableSettings, nowMs: number): string | null {
  const name = partition.label === '' ? `/dev/${partition.name}` : partition.label;
  if (maximumMountCount > 0 && mountCount >= maximumMountCount) return `${name} has been mounted ${mountCount} times without being checked, check forced.`;
  if (intervalSeconds > 0 && nowMs >= lastCheckedMs + intervalSeconds * 1000) {
    return `${name} has gone ${Math.floor((nowMs - lastCheckedMs) / 86_400_000)} days without being checked, check forced.`;
  }
  return null;
}

export function mountAtBoot(partition: DiskPartition, createdMs: number, nowMs: number): string | null {
  const current = settingsOf(partition, createdMs);
  const reason = checkReasonAtMount(partition, current, nowMs);
  if (reason !== null) {
    current.mountCount = 0;
    current.lastCheckedMs = nowMs;
  }
  current.mountCount += 1;
  return reason;
}
