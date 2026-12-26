/**
 * V$TRANSACTION — active transactions, derived from the live runtime
 * transaction map maintained by OracleRuntimeStateActor. One row per
 * still-active txId; COMMITTED / ROLLED_BACK entries are pruned by
 * the actor.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { transactionXid } from '../storage/UndoSegments';
import { renderDateFormat } from '../functions/dateFormatModel';
import { hostWallDate } from '../time/OracleHostClock';

const START_TIME_FORMAT = 'MM/DD/YY HH24:MI:SS';

registerView({
  name: 'V$TRANSACTION',
  comment: 'Active transactions',
  query({ runtime, instance }) {
    const rows: (string | number | null)[][] = [];
    for (const t of runtime.transactions.values()) {
      if (t.status !== 'ACTIVE' || t.readOnly || t.usedUrec === 0) continue;
      const { usn: xidusn, slot: xidslot, sqn: xidsqn } = transactionXid(t.txId);
      rows.push([
        `0x${t.txId.toString(16).padStart(12, '0').toUpperCase()}`,
        xidusn, xidslot, xidsqn,
        t.status,
        renderDateFormat(hostWallDate(instance.hostClock(), t.startedAt), START_TIME_FORMAT),
        t.usedUblk, t.usedUrec, t.name,
      ]);
    }
    return queryResult(
      [
        { name: 'ADDR', dataType: oracleVarchar2(16) },
        { name: 'XIDUSN', dataType: oracleNumber(10) },
        { name: 'XIDSLOT', dataType: oracleNumber(10) },
        { name: 'XIDSQN', dataType: oracleNumber(10) },
        { name: 'STATUS', dataType: oracleVarchar2(16) },
        { name: 'START_TIME', dataType: oracleVarchar2(20) },
        { name: 'USED_UBLK', dataType: oracleNumber(10) },
        { name: 'USED_UREC', dataType: oracleNumber(10) },
        { name: 'NAME', dataType: oracleVarchar2(256) },
      ],
      rows,
    );
  },
});
