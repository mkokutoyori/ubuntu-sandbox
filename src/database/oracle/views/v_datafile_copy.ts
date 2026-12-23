import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { datafileCopiesOf } from './DatafileCopySource';
import { SEEDED_CREATION_SCN, SEEDED_CREATION_TIME } from './_datafileHeader';

const CONTROL_FILE_BLOCK = 16384;
const DATA_BLOCK = 8192;

registerView({
  name: 'V$DATAFILE_COPY',
  comment: 'RMAN image copies of datafiles',
  query({ instance, storage }) {
    const files = storage.getAllTablespaces().filter(tablespace => tablespace.type !== 'TEMPORARY').flatMap(tablespace => tablespace.datafiles.map((file, index) => ({ creation: file.creation, relative: index + 1 })));
    const instant = (epochMs: number): string => new Date(epochMs).toISOString();
    return queryResult(
      [
        col.num('RECID'), col.num('STAMP'), col.str('NAME', 513), col.str('TAG', 32), col.num('FILE#'), col.num('RFILE#'),
        col.num('CREATION_CHANGE#'), col.date('CREATION_TIME'), col.num('RESETLOGS_CHANGE#'), col.date('RESETLOGS_TIME'), col.num('INCREMENTAL_LEVEL'),
        col.num('CHECKPOINT_CHANGE#'), col.date('CHECKPOINT_TIME'), col.num('ABSOLUTE_FUZZY_CHANGE#'), col.num('RECOVERY_FUZZY_CHANGE#'), col.date('RECOVERY_FUZZY_TIME'),
        col.str('ONLINE_FUZZY', 3), col.str('BACKUP_FUZZY', 3), col.num('MARKED_CORRUPT'), col.num('MEDIA_CORRUPT'), col.num('LOGICALLY_CORRUPT'),
        col.num('BLOCKS'), col.num('BLOCK_SIZE'), col.num('OLDEST_OFFLINE_RANGE'), col.str('DELETED', 3), col.str('STATUS', 1), col.date('COMPLETION_TIME'),
        col.str('CONTROLFILE_TYPE', 1), col.str('KEEP', 3), col.date('KEEP_UNTIL'), col.str('KEEP_OPTIONS', 11), col.str('SCANNED', 3), col.str('IS_RECOVERY_DEST_FILE', 3),
        col.num('RMAN_STATUS_RECID'), col.num('RMAN_STATUS_STAMP'), col.str('CONVERTED_FILE', 3), col.str('SAME_ENDIAN', 3), col.num('FOREIGN_DBID'), col.str('PLUGGED_READONLY', 3),
        col.num('PLUGIN_CHANGE#'), col.num('PLUGIN_RESETLOGS_CHANGE#'), col.date('PLUGIN_RESETLOGS_TIME'), col.str('BACKED_BY_VSS', 3), col.num('CON_ID'),
      ],
      datafileCopiesOf(instance.deviceId).map(copy => {
        const file = files[copy.fileNo - 1];
        const incarnation = instance.incarnationAt(copy.completedAt);
        const blockSize = copy.fileNo === 0 ? CONTROL_FILE_BLOCK : DATA_BLOCK;
        const owner = instance.getRuntimeState().rmanStatus.find(row => row.rowType === 'COMMAND' && row.startTime <= copy.completedAt && (row.endTime === null || row.endTime >= copy.completedAt));
        return [
          copy.recid, instance.stampAt(copy.completedAt), copy.name, copy.tag === '' ? null : copy.tag, copy.fileNo, copy.fileNo === 0 ? 0 : file?.relative ?? copy.fileNo,
          file?.creation?.scn ?? SEEDED_CREATION_SCN, file?.creation === undefined ? SEEDED_CREATION_TIME.toISOString() : instant(file.creation.timeMs), incarnation.resetScn, incarnation.resetTime.toISOString(), copy.incrementalLevel,
          copy.checkpointScn, instant(copy.checkpointTime), 0, 0, null, 'NO', 'NO', 0, 0, 0,
          Math.ceil(copy.bytes / blockSize), blockSize, 0, copy.status === 'D' ? 'YES' : 'NO', copy.status, instant(copy.completedAt),
          copy.fileNo === 0 ? 'B' : null, copy.keep ? 'YES' : 'NO', copy.keepUntil === null ? null : instant(copy.keepUntil), copy.keep ? (copy.keepLogs ? 'LOGS' : 'NOLOGS') : null, 'YES', copy.name.includes('/fast_recovery_area/') ? 'YES' : 'NO',
          owner?.recid ?? 0, owner?.stamp ?? 0, 'NO', null, 0, 'NO', 0, 0, null, 'NO', 0,
        ];
      }),
    );
  },
});
