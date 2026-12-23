/**
 * V$ARCHIVED_LOG — archived redo logs derived from the runtime state
 * (one row per `oracle.archive-log.created` event, no rows when
 * NOARCHIVELOG).
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { archivedLogBlocks } from '../storage/RecoveryArea';
import { REDO_BLOCK_SIZE } from '../storage/OracleFileSize';
import { registerView } from './registry';

registerView({
  name: 'V$ARCHIVED_LOG',
  comment: 'Archived log information',
  query({ instance, runtime }) {
    if (!instance.archiveLogMode) {
      return queryResult(columns(), []);
    }
    return queryResult(
      columns(),
      runtime.archivedLogs.map((l) => [
        l.recid,
        instance.stampAt(l.nextTime),
        l.name,
        l.thread,
        l.sequence,
        l.resetlogsId,
        new Date(l.firstTime),
        l.firstScn,
        l.nextScn,
        new Date(l.nextTime),
        'YES',
        l.deleted ? 'YES' : 'NO',
        l.deleted ? 'D' : l.expired ? 'X' : l.unavailable ? 'U' : 'A',
        archivedLogBlocks(l),
        REDO_BLOCK_SIZE,
        new Date(l.nextTime),
        1,
        'NO',
        instance.databaseRole === 'PHYSICAL STANDBY' && l.sequence <= instance.appliedSequence ? 'YES' : 'NO',
        instance.incarnationOfResetlogsId(l.resetlogsId).resetScn,
        instance.incarnationOfResetlogsId(l.resetlogsId).resetTime,
      ])
    );
  },
});

function columns() {
  return [
    { name: 'RECID', dataType: oracleNumber(10) },
    { name: 'STAMP', dataType: oracleNumber(10) },
    { name: 'NAME', dataType: oracleVarchar2(513) },
    { name: 'THREAD#', dataType: oracleNumber(10) },
    { name: 'SEQUENCE#', dataType: oracleNumber(10) },
    { name: 'RESETLOGS_ID', dataType: oracleNumber(10) },
    { name: 'FIRST_TIME', dataType: oracleDate() },
    { name: 'FIRST_CHANGE#', dataType: oracleNumber(20) },
    { name: 'NEXT_CHANGE#', dataType: oracleNumber(20) },
    { name: 'NEXT_TIME', dataType: oracleDate() },
    { name: 'ARCHIVED', dataType: oracleVarchar2(3) },
    { name: 'DELETED', dataType: oracleVarchar2(3) },
    { name: 'STATUS', dataType: oracleVarchar2(1) },
    { name: 'BLOCKS', dataType: oracleNumber(20) },
    { name: 'BLOCK_SIZE', dataType: oracleNumber(10) },
    { name: 'COMPLETION_TIME', dataType: oracleDate() },
    { name: 'DEST_ID', dataType: oracleNumber(10) },
    { name: 'STANDBY_DEST', dataType: oracleVarchar2(3) },
    { name: 'APPLIED', dataType: oracleVarchar2(9) },
    { name: 'RESETLOGS_CHANGE#', dataType: oracleNumber(20) },
    { name: 'RESETLOGS_TIME', dataType: oracleDate() },
  ];
}
