/**
 * V$BACKUP — per-datafile online backup status, from real storage.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';

registerView({
  name: 'V$BACKUP',
  comment: 'Online backup status',
  query({ storage }) {
    return queryResult(
      [
        { name: 'FILE#', dataType: oracleNumber(10) },
        { name: 'STATUS', dataType: oracleVarchar2(18) },
        { name: 'CHANGE#', dataType: oracleNumber(20) },
        { name: 'TIME', dataType: oracleDate() },
        { name: 'CON_ID', dataType: oracleNumber(10) },
      ],
      storage.numberedDatafiles()
        .filter(({ entry, tablespace }) => entry.offline !== true && tablespace.status !== 'OFFLINE')
        .map(({ fileNo, entry: { onlineBackup: mark } }) => [fileNo, mark?.active === true ? 'ACTIVE' : 'NOT ACTIVE', mark?.scn ?? 0, mark === undefined ? null : new Date(mark.timeMs), 0]),
    );
  },
});
