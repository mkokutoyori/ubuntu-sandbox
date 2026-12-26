import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import { SQL_COUNTERS, type SqlCounters } from '../awr/AwrSnapshot';

const COUNTER_COLUMN: Record<keyof SqlCounters, string> = {
  executions: 'EXECUTIONS', parseCalls: 'PARSE_CALLS', elapsedMicros: 'ELAPSED_TIME', cpuMicros: 'CPU_TIME',
  bufferGets: 'BUFFER_GETS', diskReads: 'DISK_READS', rowsProcessed: 'ROWS_PROCESSED',
};

registerView({
  name: 'DBA_HIST_SQLSTAT',
  comment: 'Historical SQL execution stats',
  query({ instance }) {
    return queryResult(
      [
        col.num('SNAP_ID'), col.num('DBID'), col.num('INSTANCE_NUMBER'), col.str('SQL_ID', 13), col.num('PLAN_HASH_VALUE'), col.str('MODULE', 64), col.str('ACTION', 64), col.str('PARSING_SCHEMA_NAME', 128),
        ...SQL_COUNTERS.flatMap(name => [col.num(`${COUNTER_COLUMN[name]}_TOTAL`), col.num(`${COUNTER_COLUMN[name]}_DELTA`)]),
      ],
      instance.awrManager.getSnapshots().flatMap(snapshot => snapshot.sqlStats.map(sql => [
        snapshot.snapId, instance.getDbId(), snapshot.instanceNumber, sql.sqlId, sql.planHashValue, sql.module, sql.action, sql.parsingSchema,
        ...SQL_COUNTERS.flatMap(name => [sql.total[name], sql.delta[name]]),
      ])),
    );
  },
});
