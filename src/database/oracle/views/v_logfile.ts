/**
 * V$LOGFILE — redo log members, from the live instance.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'V$LOGFILE',
  comment: 'Redo log members',
  query({ instance }) {
    const rows: (string | number | null)[][] = [];
    for (const g of instance.getRedoLogGroups()) {
      for (const m of g.members) {
        rows.push([g.group, null, 'ONLINE', m, 'NO', 0]);
      }
    }
    return queryResult(
      [
        { name: 'GROUP#', dataType: oracleNumber(10) },
        { name: 'STATUS', dataType: oracleVarchar2(7) },
        { name: 'TYPE', dataType: oracleVarchar2(7) },
        { name: 'MEMBER', dataType: oracleVarchar2(513) },
        { name: 'IS_RECOVERY_DEST_FILE', dataType: oracleVarchar2(3) },
        { name: 'CON_ID', dataType: oracleNumber() },
      ],
      rows
    );
  },
});
