import type { FrozenCheckpoint, OracleStorage, TablespaceMeta } from '../OracleStorage';
import type { OracleInstance } from '../OracleInstance';
import { datafileCheckpoint, type DatafileCheckpoint } from './_datafileCheckpoint';

export const SEEDED_CREATION_SCN = 100;
export const SEEDED_CREATION_TIME = new Date('2026-01-01T00:00:00Z');

export interface DatafileHeader {
  readonly fileNo: number;
  readonly path: string;
  readonly tablespace: TablespaceMeta;
  readonly offline: boolean;
  readonly offlineNormal: boolean;
  readonly missing: boolean;
  readonly needsRecovery: boolean;
  readonly checkpoint: DatafileCheckpoint;
  readonly size: string;
  readonly fuzzy: boolean;
  readonly creation?: FrozenCheckpoint;
}

export function datafileHeaders(storage: OracleStorage, instance: OracleInstance): DatafileHeader[] {
  return storage.listDatafiles().flatMap((file): DatafileHeader[] => {
    const state = storage.datafileState(file.fileNo);
    if (state === null) return [];
    const { entry, tablespace } = state;
    const onDisk: FrozenCheckpoint | undefined = entry.restoredCheckpoint ?? entry.frozenCheckpoint;
    return [{
      fileNo: file.fileNo,
      path: file.path,
      tablespace,
      offline: file.offline,
      offlineNormal: tablespace.status === 'OFFLINE' && entry.needsRecovery !== true,
      missing: instance.datafileIsMissing(file.path),
      needsRecovery: entry.needsRecovery === true,
      checkpoint: datafileCheckpoint({ frozenCheckpoint: onDisk }, instance),
      size: entry.size,
      fuzzy: tablespace.status === 'ONLINE' && !file.offline && entry.needsRecovery !== true && (instance.state === 'OPEN' || instance.needsCrashRecovery),
      creation: entry.creation,
    }];
  });
}
