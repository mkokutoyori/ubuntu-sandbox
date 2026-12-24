import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { backupSets } from './v_backup_set';

registerView({
  name: 'V$BACKUP_REDOLOG',
  comment: 'Archived redo logs covered by backups',
  query({ instance, runtime }) {
    const rows: (string | number | null)[][] = [];
    let recId = 1;
    for (const b of backupSets(runtime.backups).filter(set => set.type === 'ARCHIVELOG')) {
      const stamp = instance.stampAt(b.completedAt);
      for (const log of b.archivedLogs) {
        const archived = runtime.archivedLogs.find(record => record.thread === log.thread && record.sequence === log.sequence && record.firstScn === log.firstScn);
        const incarnation = archived === undefined ? instance.getCurrentIncarnation() : instance.incarnationOfResetlogsId(archived.resetlogsId);
        rows.push([
          recId++, stamp, instance.stampAt(b.startedAt), b.setCount, log.thread, log.sequence, incarnation.resetScn, incarnation.resetTime.toISOString(),
          log.firstScn, new Date(archived?.firstTime ?? b.startedAt).toISOString(), log.nextScn, new Date(archived?.nextTime ?? b.completedAt).toISOString(),
          Math.max(1, Math.ceil(b.bytes / Math.max(1, b.archivedLogs.length) / 512)), 512, 'NO', 0, 0,
        ]);
      }
    }
    return queryResult(
      [
        col.num('RECID'), col.num('STAMP'), col.num('SET_STAMP'), col.num('SET_COUNT'), col.num('THREAD#'), col.num('SEQUENCE#'),
        col.num('RESETLOGS_CHANGE#'), col.date('RESETLOGS_TIME'), col.num('FIRST_CHANGE#'), col.date('FIRST_TIME'),
        col.num('NEXT_CHANGE#'), col.date('NEXT_TIME'), col.num('BLOCKS'), col.num('BLOCK_SIZE'), col.str('TERMINAL', 3),
        col.num('SECTION_SIZE'), col.num('CON_ID'),
      ],
      rows,
    );
  },
});
