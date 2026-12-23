import type { LogDiskSpec } from '../../../FirewallProfile';

export function gibibytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)}GiB`;
}

export function partitionDevice(disk: LogDiskSpec): string {
  return `${disk.device}1`;
}

export function partitionLabel(serial: string): string {
  let hash = 0x811c9dc5;
  for (const character of serial) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 0x01000193) >>> 0;
  }
  return (hash.toString(16) + serial.slice(-8)).toUpperCase().padStart(8, '0').slice(0, 8);
}

const SYSTEM_DISK: readonly string[] = [
  'Disk SYSTEM(boot)               2.0GiB    type: IDE [Virtio Disk] dev: /dev/vda',
  '  partition          231.0MiB,  87.0MiB free  mounted: Y  label:  dev: /dev/vda1(boot) start: 2048',
  '  partition            1.6GiB,   1.6GiB free  mounted: Y  label:  dev: /dev/vda2(boot) start: 526336',
  '  partition ref:   3  63.0MiB,  62.0MiB free  mounted: N  label:  dev: /dev/vda3 start: 4063232',
];
const DISK_REFERENCE_WIDTH = 3;
const DISK_LABEL_WIDTH = 16;
const PARTITION_START_SECTOR = 2048;

export function renderDiskList(
  disk: LogDiskSpec, serial: string, usedBytes: number,
): string {
  const free = Math.max(0, disk.partitionBytes - usedBytes);
  const reference = (value: number): string => String(value).padStart(DISK_REFERENCE_WIDTH);
  return [
    `Disk ${disk.label.padEnd(DISK_LABEL_WIDTH)}ref: ${reference(disk.partitionRef - 1)}  ${gibibytes(disk.capacityBytes)}`
    + `    type: ${disk.type} [${disk.model}] dev: ${disk.device}`,
    `  partition ref: ${reference(disk.partitionRef)}  ${gibibytes(disk.partitionBytes)},`
    + `  ${gibibytes(free)} free  mounted: Y  label: LOGUSEDX${partitionLabel(serial)}`
    + ` dev: ${partitionDevice(disk)} start: ${PARTITION_START_SECTOR}`,
  ].join('\n');
}

export function renderDeviceDisks(disk: LogDiskSpec | undefined, serial: string, usedBytes: number): string {
  return [
    ...SYSTEM_DISK, '',
    ...(disk === undefined ? [] : [renderDiskList(disk, serial, usedBytes), '']),
    `Total available disks: ${disk === undefined ? 1 : 2}`,
    `Max SSD disks: 8  Available storage disks: ${disk === undefined ? 0 : 1}`,
  ].join('\n');
}

export function renderScanRequest(disk: LogDiskSpec): string {
  return `scan requested for: ${disk.partitionRef}/${disk.label}`
    + ` (device=${partitionDevice(disk)})\nThis action requires the unit to reboot.`;
}
