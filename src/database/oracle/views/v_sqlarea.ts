/**
 * V$SQLAREA — shared SQL area aggregate.
 *
 * Same backing store as V$SQL/V$SQLSTATS (`runtime.sqlCache`) so the
 * three views stay coherent. Each parent cursor (uniquely identified by
 * SQL_ID in this simulator) has a single child, hence VERSION_COUNT = 1.
 * SORTS is not separately tracked — a conservative 0 is reported until
 * the sort accounting is modelled.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleClob } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { firstThousandSqlText } from './sqlId';

registerView({
  name: 'V$SQLAREA',
  comment: 'Shared SQL area',
  query({ runtime, instance }) {
    return queryResult(
      [
        { name: 'SQL_TEXT', dataType: oracleVarchar2(1000) },
        { name: 'SQL_FULLTEXT', dataType: oracleClob() },
        { name: 'SQL_ID', dataType: oracleVarchar2(13) },
        { name: 'HASH_VALUE', dataType: oracleNumber() },
        { name: 'PLAN_HASH_VALUE', dataType: oracleNumber() },
        { name: 'LOADED_VERSIONS', dataType: oracleNumber() },
        { name: 'OBJECT_STATUS', dataType: oracleVarchar2(19) },
        { name: 'COMMAND_TYPE', dataType: oracleNumber() },
        { name: 'VERSION_COUNT', dataType: oracleNumber(10) },
        { name: 'PARSE_CALLS', dataType: oracleNumber(20) },
        { name: 'EXECUTIONS', dataType: oracleNumber(20) },
        { name: 'SORTS', dataType: oracleNumber(20) },
        { name: 'DISK_READS', dataType: oracleNumber(20) },
        { name: 'BUFFER_GETS', dataType: oracleNumber(20) },
        { name: 'ROWS_PROCESSED', dataType: oracleNumber(20) },
        { name: 'MODULE', dataType: oracleVarchar2(64) },
        { name: 'ACTION', dataType: oracleVarchar2(64) },
      ],
      [...runtime.sqlCache.values()].map(s => [
        firstThousandSqlText(s.text), s.text, s.sqlId, s.hashValue, instance.planCache.hashOf(s.sqlId), 1, s.invalidated ? 'INVALID_UNAUTH' : 'VALID', s.commandType, 1, s.parseCalls, s.executions, 0, s.diskReads, s.bufferGets, s.rowsProcessed, s.module, s.action,
      ])
    );
  },
});
