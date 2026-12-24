import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { backupSetKeepsOf, type BackupSetKeep } from './DatafileCopySource';
import type { RuntimeBackupRecord } from './OracleRuntimeState';

export function backupSetTypeCode(type: string): 'D' | 'I' | 'L' {
  return type === 'ARCHIVELOG' ? 'L' : type === 'INCREMENTAL' ? 'I' : 'D';
}

export function backupSets(backups: readonly RuntimeBackupRecord[]): RuntimeBackupRecord[] {
  const bySet = new Map<number, RuntimeBackupRecord>();
  for (const backup of backups) if (!bySet.has(backup.setId)) bySet.set(backup.setId, backup);
  return [...bySet.values()];
}

function keepColumns(keep: BackupSetKeep | undefined): [string, string | null, string | null] {
  if (keep === undefined) return ['NO', null, null];
  return ['YES', keep.until === null ? null : new Date(keep.until).toISOString(), keep.options];
}

registerView({
  name: 'V$BACKUP_SET',
  comment: 'RMAN backup sets',
  query({ instance, runtime }) {
    const keeps = backupSetKeepsOf(instance.deviceId);
    return queryResult(
      [
        col.num('RECID'),
        col.num('STAMP'),
        col.num('SET_STAMP'),
        col.num('SET_COUNT'),
        col.str('BACKUP_TYPE', 1),
        col.str('CONTROLFILE_INCLUDED', 3),
        col.num('INCREMENTAL_LEVEL'),
        col.num('PIECES'),
        col.date('START_TIME'),
        col.date('COMPLETION_TIME'),
        col.num('ELAPSED_SECONDS'),
        col.num('BLOCK_SIZE'),
        col.str('INPUT_FILE_SCAN_ONLY', 3),
        col.str('KEEP', 3),
        col.date('KEEP_UNTIL'),
        col.str('KEEP_OPTIONS', 11),
        col.str('MULTI_SECTION', 3),
        col.str('FOR_XTTS', 3),
        col.str('SAME_ENDIAN', 3),
        col.str('INC_DMPFILE', 3),
        col.str('GUID', 32),
        col.num('CON_ID'),
      ],
      backupSets(runtime.backups).map(b => [
        b.setId, instance.stampAt(b.completedAt), instance.stampAt(b.startedAt), b.setCount,
        backupSetTypeCode(b.type),
        b.controlfileIncluded ? 'YES' : 'NO',
        b.type === 'INCREMENTAL' ? b.incrementalLevel : null,
        new Set(runtime.backups.filter(x => x.setId === b.setId).map(x => x.pieceNo)).size,
        new Date(b.startedAt).toISOString(),
        new Date(b.completedAt).toISOString(),
        Math.max(1, Math.round((b.completedAt - b.startedAt) / 1000)),
        b.type === 'ARCHIVELOG' ? 512 : b.controlfileIncluded ? 16384 : 8192,
        'NO', ...keepColumns(keeps.get(b.setId)), b.sectionBlocks > 0 ? 'YES' : 'NO', 'NO', 'YES', 'NO', null, 0,
      ]),
    );
  },
});
