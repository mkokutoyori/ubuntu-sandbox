import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { backupSets } from './v_backup_set';

registerView({
  name: 'V$BACKUP_DATAFILE',
  comment: 'Backup history per datafile',
  query({ instance, runtime }) {
    const rows: (string | number | null)[][] = [];
    let recId = 1;
    for (const b of backupSets(runtime.backups)) {
      const stamp = instance.stampAt(b.completedAt);
      const completion = new Date(b.completedAt).toISOString();
      const row = (fileNo: number, level: number | null, checkpoint: number, blockSize: number, blocks: number): (string | number | null)[] => [
        recId++, stamp, instance.stampAt(b.startedAt), b.setId, fileNo, 0, completion, 0, completion,
        level, 0, checkpoint, completion, 0, 0, 0, 0, blocks, blocks, blockSize, 0, completion,
        fileNo === 0 ? 'B' : null, 'NO', blocks, 'NO', 0, 'NO', 0, 0, null, 0, 'NO', 0, 'NO', 'NO', null, 0,
      ];
      for (const df of b.datafiles) rows.push(row(df.fileNo, b.type === 'INCREMENTAL' ? b.incrementalLevel : null, df.checkpointScn, 8192, Math.max(1, Math.round(b.bytes / 8192))));
      if (b.controlfileIncluded) rows.push(row(0, null, 0, 16384, Math.max(1, Math.round(b.bytes / 16384))));
    }
    return queryResult(
      [
        col.num('RECID'), col.num('STAMP'), col.num('SET_STAMP'), col.num('SET_COUNT'), col.num('FILE#'),
        col.num('CREATION_CHANGE#'), col.date('CREATION_TIME'), col.num('RESETLOGS_CHANGE#'), col.date('RESETLOGS_TIME'),
        col.num('INCREMENTAL_LEVEL'), col.num('INCREMENTAL_CHANGE#'), col.num('CHECKPOINT_CHANGE#'), col.date('CHECKPOINT_TIME'),
        col.num('ABSOLUTE_FUZZY_CHANGE#'), col.num('MARKED_CORRUPT'), col.num('MEDIA_CORRUPT'), col.num('LOGICALLY_CORRUPT'),
        col.num('DATAFILE_BLOCKS'), col.num('BLOCKS'), col.num('BLOCK_SIZE'), col.num('OLDEST_OFFLINE_RANGE'), col.date('COMPLETION_TIME'),
        col.str('CONTROLFILE_TYPE', 1), col.str('USED_CHANGE_TRACKING', 3), col.num('BLOCKS_READ'), col.str('USED_OPTIMIZATION', 3),
        col.num('FOREIGN_DBID'), col.str('PLUGGED_READONLY', 3), col.num('PLUGIN_CHANGE#'), col.num('PLUGIN_RESETLOGS_CHANGE#'),
        col.date('PLUGIN_RESETLOGS_TIME'), col.num('SECTION_SIZE'), col.str('UNDO_OPTIMIZED', 3), col.num('BLOCKS_SKIPPED_IN_CELL'),
        col.str('BACKED_BY_PDB', 3), col.str('SPARSE_BACKUP', 3), col.str('GUID', 32), col.num('CON_ID'),
      ],
      rows,
    );
  },
});
