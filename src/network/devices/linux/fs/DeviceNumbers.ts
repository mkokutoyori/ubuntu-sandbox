export interface DeviceNumber {
  readonly major: number;
  readonly minor: number;
}

export const SCSI_DISK_MAJOR = 8;
export const LOOP_MAJOR = 7;
export const CDROM_MAJOR = 11;
const PARTITIONS_PER_DISK = 16;
const LOW_MINOR_BITS = 0xff;

export function blockDeviceNumber(name: string): DeviceNumber | null {
  const disk = /^sd([a-p])(\d*)$/.exec(name);
  if (disk !== null) return { major: SCSI_DISK_MAJOR, minor: (disk[1].charCodeAt(0) - 'a'.charCodeAt(0)) * PARTITIONS_PER_DISK + Number(disk[2]) };
  const numbered = /^(loop|sr)(\d+)$/.exec(name);
  if (numbered === null) return null;
  return { major: numbered[1] === 'loop' ? LOOP_MAJOR : CDROM_MAJOR, minor: Number(numbered[2]) };
}

export function encodeDevice({ major, minor }: DeviceNumber): number {
  return (minor & LOW_MINOR_BITS) | (major << 8) | ((minor & ~LOW_MINOR_BITS) << 12);
}
