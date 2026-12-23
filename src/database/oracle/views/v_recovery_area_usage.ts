/**
 * V$RECOVERY_AREA_USAGE — FRA usage broken down by file type.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { recoveryAreaUsage } from '../storage/RecoveryArea';

registerView({
  name: 'V$RECOVERY_AREA_USAGE',
  comment: 'FRA usage per file type',
  query({ instance, runtime }) {
    const reclaimable = instance.recoveryAreaReclaimableBytes();
    const usage = recoveryAreaUsage(
      instance.getParameter('db_recovery_file_dest') ?? '',
      instance.getParameter('db_recovery_file_dest_size'),
      runtime,
      instance.getFlashbackLogFiles().length);
    const total = Math.max(1, usage.limitBytes);
    const percent = (bytes: number): number => Math.round((bytes / total) * 10_000) / 100;
    return queryResult(
      [
        col.str('FILE_TYPE', 20),
        col.num('PERCENT_SPACE_USED'),
        col.num('PERCENT_SPACE_RECLAIMABLE'),
        col.num('NUMBER_OF_FILES'),
      ],
      [
        ['CONTROL FILE', 0, 0, 0],
        ['REDO LOG', 0, 0, 0],
        ['ARCHIVED LOG', percent(usage.archivedLogBytes), 0, usage.archivedLogCount],
        ['BACKUP PIECE', percent(usage.backupPieceBytes), percent(reclaimable), usage.backupPieceCount],
        ['IMAGE COPY', 0, 0, 0],
        ['FLASHBACK LOG', percent(usage.flashbackLogBytes), 0, usage.flashbackLogCount],
        ['FOREIGN ARCHIVED LOG', 0, 0, 0],
        ['AUXILIARY DATAFILE COPY', 0, 0, 0],
      ]
    );
  },
});
