/**
 * V$SESSION_LONGOPS — long-running operation progress per session.
 *
 * Snapshots `runtime.longops`, which is populated by
 * `oracle.session.longops` events (typically published by RMAN, data
 * pump, or `DBMS_APPLICATION_INFO.SET_SESSION_LONGOPS`).
 */



import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';

registerView({
  name: 'V$SESSION_LONGOPS',
  comment: 'Long-running operations',
  query({ runtime }) {
    return queryResult(
      [
        col.num('SID'), col.num('SERIAL#'), col.str('OPNAME', 64), col.str('TARGET', 260), col.str('TARGET_DESC', 32),
        col.num('SOFAR'), col.num('TOTALWORK'), col.str('UNITS', 32),
        col.date('START_TIME'), col.date('LAST_UPDATE_TIME'), col.date('TIMESTAMP'),
        col.num('TIME_REMAINING'), col.num('ELAPSED_SECONDS'), col.num('CONTEXT'), col.str('MESSAGE', 512), col.str('USERNAME', 128),
        col.str('SQL_ADDRESS', 16), col.num('SQL_HASH_VALUE'), col.str('SQL_ID', 13), col.num('SQL_PLAN_HASH_VALUE'),
        col.date('SQL_EXEC_START'), col.num('SQL_EXEC_ID'), col.num('SQL_PLAN_LINE_ID'),
        col.str('SQL_PLAN_OPERATION', 30), col.str('SQL_PLAN_OPTIONS', 30), col.num('QCSID'), col.num('CON_ID'),
      ],
      runtime.longops.map(operation => {
        const elapsedSeconds = Math.round((operation.ts - operation.startedAt) / 1000);
        const remaining = operation.sofar > 0 ? Math.round(elapsedSeconds * (operation.totalwork - operation.sofar) / operation.sofar) : null;
        const subject = [operation.targetDesc, operation.target].filter(part => part !== '').join(' ');
        return [
          operation.sid, operation.serial, operation.opname, operation.target || null, operation.targetDesc || null,
          operation.sofar, operation.totalwork, operation.units,
          new Date(operation.startedAt).toISOString(), new Date(operation.ts).toISOString(), null,
          remaining, elapsedSeconds, operation.context,
          `${operation.opname}: ${subject}: ${operation.sofar} out of ${operation.totalwork} ${operation.units} done`,
          operation.username, '00', 0, null, 0, null, null, null, null, null, 0, 0,
        ];
      })
    );
  },
});
