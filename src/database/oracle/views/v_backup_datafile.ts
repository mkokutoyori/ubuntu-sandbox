import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { backupSets } from './v_backup_set';
import { SEEDED_CREATION_SCN, SEEDED_CREATION_TIME } from './_datafileHeader';

registerView({
  name: 'V$BACKUP_DATAFILE',
  comment: 'Backup history per datafile',
  query({ instance, runtime, storage }) {
    const files = storage.getAllTablespaces().filter(tablespace => tablespace.type !== 'TEMPORARY').flatMap(tablespace => tablespace.datafiles);
    const rows: (string | number | null)[][] = [];
    let recId = 1;
    for (const b of backupSets(runtime.backups)) {
      const stamp = instance.stampAt(b.completedAt);
      const completion = new Date(b.completedAt).toISOString();
      const incarnation = instance.incarnationAt(b.completedAt);
      const resetTime = incarnation.resetTime.toISOString();
      const creationOf = (fileNo: number): readonly [number, string | null] => {
        const creation = files[fileNo - 1]?.creation;
        return creation === undefined ? [SEEDED_CREATION_SCN, SEEDED_CREATION_TIME.toISOString()] : [creation.scn, new Date(creation.timeMs).toISOString()];
      };
      const row = (file: { fileNo: number; level: number | null; incrementalChange: number; checkpoint: number; datafileBlocks: number; blocks: number; blockSize: number; blocksRead: number; usedChangeTracking: boolean }): (string | number | null)[] => [
        recId++, stamp, instance.stampAt(b.startedAt), b.setCount, file.fileNo, ...creationOf(file.fileNo), incarnation.resetScn, resetTime,
        file.level, file.incrementalChange, file.checkpoint, completion, 0, 0, 0, 0, file.datafileBlocks, file.blocks, file.blockSize, 0, completion,
        file.fileNo === 0 ? 'B' : null, file.usedChangeTracking ? 'YES' : 'NO', file.blocksRead, 'NO', 0, 'NO', 0, 0, null, b.sectionBlocks, 'NO', 0, 'NO', 'NO', null, 0,
      ];
      const setBlocks = Math.max(1, Math.round(b.bytes / 8192));
      for (const df of b.datafiles) {
        rows.push(row({
          fileNo: df.fileNo, level: b.type === 'INCREMENTAL' ? b.incrementalLevel : null, incrementalChange: df.incrementalChangeScn ?? 0,
          checkpoint: df.checkpointScn, datafileBlocks: df.datafileBlocks ?? setBlocks, blocks: df.blocks ?? setBlocks, blockSize: 8192, blocksRead: df.blocksRead ?? df.blocks ?? setBlocks,
          usedChangeTracking: df.usedChangeTracking ?? false,
        }));
      }
      if (b.controlfileIncluded) {
        const controlfileBlocks = Math.max(1, Math.round(b.bytes / 16384));
        rows.push(row({ fileNo: 0, level: null, incrementalChange: 0, checkpoint: b.controlfileCheckpointScn ?? 0, datafileBlocks: controlfileBlocks, blocks: controlfileBlocks, blockSize: 16384, blocksRead: controlfileBlocks, usedChangeTracking: false }));
      }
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
