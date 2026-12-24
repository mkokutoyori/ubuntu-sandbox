/**
 * BackupSetFactory — produces frozen BackupSet objects.
 *
 * Allocates a fresh BackupKey, picks a checkpoint SCN, wraps the
 * caller-supplied datafiles, and seals everything with Object.freeze.
 */

import { simulationNowMs } from '@/network/core/SystemClock';

import { BackupKey } from '../values/BackupKey';
import { RmanTag } from '../values/RmanTag';
import { Scn } from '../values/Scn';
import { DbId } from '../values/DbId';
import type { ArchivedLogEntry, BackupSet, BackupPiece, DatafileEntry, BackupType, DeviceType } from './types';

export interface BackupSetSpec {
  readonly type:        BackupType;
  readonly level:       0 | 1;
  readonly dbId?:       DbId;
  readonly tag?:        RmanTag;
  readonly path:        string;
  readonly sizeBytes:   number;
  readonly datafiles:   ReadonlyArray<DatafileEntry>;
  readonly archivedLogs?: ReadonlyArray<ArchivedLogEntry>;
  readonly compressed?: boolean;
  readonly encrypted?:  boolean;
  readonly deviceType?: DeviceType;
  readonly autobackup?: boolean;
  readonly spfileIncluded?: boolean;
  readonly keepForever?: boolean;
  readonly keepUntilMs?: number;
  readonly keepLogs?:   boolean;
  readonly nowMs?:      number;
  readonly scn?:        number;
  readonly elapsedMs?:  number;
  readonly extraPieces?: ReadonlyArray<{ readonly path: string; readonly sizeBytes: number }>;
  readonly copyPaths?: ReadonlyArray<string>;
  readonly sections?: number;
  setCount?:   number;
}

export const BackupSetFactory = {
  createBackupSet(spec: BackupSetSpec): BackupSet {
    const now  = spec.nowMs ?? simulationNowMs();
    const key  = BackupKey.next();
    const tag  = spec.tag ?? RmanTag.generate();
    const scnR = Scn.of(spec.scn ?? 1_892_354);
    const scn  = scnR.ok ? scnR.value : Scn.ZERO;
    const dbId = spec.dbId ?? DbId.DEFAULT;

    const piece: BackupPiece = Object.freeze({
      key,
      bsKey:          key.bsKey,
      status:         'AVAILABLE' as const,
      path:           spec.path,
      tag,
      deviceType:     spec.deviceType ?? 'DISK',
      sizeBytes:      spec.sizeBytes,
      checkpointScn:  scn,
      completionTime: now,
      compressed:     spec.compressed ?? false,
      encrypted:      spec.encrypted  ?? false,
    });

    const extra: BackupPiece[] = (spec.extraPieces ?? []).map(more => Object.freeze({ ...piece, key: BackupKey.nextPiece(key.bsKey), path: more.path, sizeBytes: more.sizeBytes }));

    const duplicates: BackupPiece[] = (spec.copyPaths ?? []).map((path, index) => Object.freeze({ ...piece, key: BackupKey.nextCopy(key.bsKey, index + 2), path }));

    return Object.freeze({
      bsKey:          key.bsKey,
      type:           spec.type,
      level:          spec.level,
      dbId,
      tag,
      pieces:         Object.freeze([piece, ...extra, ...duplicates]),
      startTime:      now - (spec.elapsedMs ?? 15_000),
      completionTime: now,
      sizeBytes:      spec.sizeBytes + extra.reduce((total, more) => total + more.sizeBytes, 0),
      datafiles:      Object.freeze([...spec.datafiles]),
      archivedLogs:   spec.archivedLogs === undefined ? undefined : Object.freeze([...spec.archivedLogs]),
      autobackup:     spec.autobackup,
      spfileIncluded: spec.spfileIncluded ?? spec.autobackup,
      keepForever:    spec.keepForever,
      keepUntilMs:    spec.keepUntilMs,
      keepLogs:       spec.keepLogs,
      setCount:       spec.setCount,
      sections:       spec.sections,
    });
  },
};
