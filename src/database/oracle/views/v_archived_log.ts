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
import { contactApplied } from '../dataguard/StandbyContact';
import type { RuntimeArchivedLogRecord } from './OracleRuntimeState';

registerView({
  name: 'V$ARCHIVED_LOG',
  comment: 'Archived log information',
  query({ instance, runtime }) {
    if (!instance.archiveLogMode) {
      return queryResult(columns(), []);
    }
    const row = (log: RuntimeArchivedLogRecord, destId: number, standby: boolean, applied: boolean) => {
      const incarnation = instance.incarnationOfResetlogsId(log.resetlogsId);
      return [
        log.recid, instance.stampAt(log.nextTime), log.name, log.thread, log.sequence, log.resetlogsId,
        new Date(log.firstTime), log.firstScn, log.nextScn, new Date(log.nextTime),
        'YES', log.deleted ? 'YES' : 'NO', log.deleted ? 'D' : log.expired ? 'X' : log.unavailable ? 'U' : 'A',
        archivedLogBlocks(log), REDO_BLOCK_SIZE, new Date(log.nextTime), destId, standby ? 'YES' : 'NO', applied ? 'YES' : 'NO',
        incarnation.resetScn, incarnation.resetTime, log.creator ?? 'ARCH', log.registrar ?? 'ARCH',
      ];
    };
    const rows = [
      ...runtime.archivedLogs.map((log) => ({ recid: log.recid, cells: row(log, log.registrar === 'RFS' ? 2 : 1, false, instance.logIsApplied(log)) })),
      ...runtime.shippedLogs.map((log) => ({ recid: log.recid, cells: row(log, log.destId, true, contactApplied(instance.getTransportState(log.destId)?.contact ?? null, log)) })),
    ];
    return queryResult(columns(), rows.sort((left, right) => left.recid - right.recid).map(({ cells }) => cells));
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
    { name: 'CREATOR', dataType: oracleVarchar2(7) },
    { name: 'REGISTRAR', dataType: oracleVarchar2(7) },
  ];
}
