import type { DiskPartition } from './StorageDevice';
import { uuidFromSeed } from './HardwareIdentity';

const seededUuid = (part: DiskPartition): string => uuidFromSeed(`filesystem:${part.name}`);

export function partitionUuid(part: DiskPartition): string {
  return part.uuid || seededUuid(part);
}

export function partitionPartUuid(part: DiskPartition): string {
  return uuidFromSeed(`partition:${part.uuidAtFormat || seededUuid(part)}`);
}
