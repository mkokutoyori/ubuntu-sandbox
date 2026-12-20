/**
 * V$LOG — online redo log groups, from the live instance. Exposes the
 * canonical 19c column set (THREAD#, ARCHIVED, FIRST_CHANGE#, …) so DBA
 * scripts that filter on those columns work.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import type { OracleInstance, RedoLogGroup } from '../OracleInstance';

const CURRENT_LOG_NEXT_CHANGE = 9295429630892703743;

function logRow(instance: OracleInstance, g: RedoLogGroup): (string | number | Date | null)[] {
  const used = g.status !== 'UNUSED' && g.firstTime !== undefined;
  const nextScn = g.status === 'CURRENT' ? CURRENT_LOG_NEXT_CHANGE : used ? g.nextScn ?? 0 : 0;
  const archived = g.status === 'UNUSED' || (g.status !== 'CURRENT' && instance.archiveLogMode);
  return [
    g.group, 1, g.sequence, g.sizeBytes, 512, g.members.length,
    archived ? 'YES' : 'NO',
    g.status,
    used ? g.firstScn ?? 0 : 0, used ? new Date(g.firstTime!) : null,
    nextScn, used && g.status !== 'CURRENT' && g.nextTime !== undefined ? new Date(g.nextTime) : null,
  ];
}

registerView({
  name: 'V$LOG',
  comment: 'Online redo log groups',
  query({ instance }) {
    return queryResult(
      [
        { name: 'GROUP#', dataType: oracleNumber(10) },
        { name: 'THREAD#', dataType: oracleNumber(10) },
        { name: 'SEQUENCE#', dataType: oracleNumber(10) },
        { name: 'BYTES', dataType: oracleNumber(20) },
        { name: 'BLOCKSIZE', dataType: oracleNumber(10) },
        { name: 'MEMBERS', dataType: oracleNumber(10) },
        { name: 'ARCHIVED', dataType: oracleVarchar2(3) },
        { name: 'STATUS', dataType: oracleVarchar2(16) },
        { name: 'FIRST_CHANGE#', dataType: oracleNumber(20) },
        { name: 'FIRST_TIME', dataType: oracleDate() },
        { name: 'NEXT_CHANGE#', dataType: oracleNumber(20) },
        { name: 'NEXT_TIME', dataType: oracleDate() },
      ],
      instance.getRedoLogGroups().map(g => logRow(instance, g))
    );
  },
});
