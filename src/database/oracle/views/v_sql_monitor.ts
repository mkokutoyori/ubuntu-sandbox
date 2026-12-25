import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { registerView } from './registry';
import type { RuntimeSqlRecord } from './OracleRuntimeState';

const COLUMNS: readonly ColumnSpec[] = [
  ['KEY', 'num'], ['REPORT_ID', 'num'], ['STATUS', 'str', 19], ['USER#', 'num'], ['USERNAME', 'str', 128], ['MODULE', 'str', 64], ['ACTION', 'str', 64],
  ['SERVICE_NAME', 'str', 64], ['CLIENT_IDENTIFIER', 'str', 64], ['CLIENT_INFO', 'str', 64], ['PROGRAM', 'str', 48], ['PLSQL_ENTRY_OBJECT_ID', 'num'],
  ['PLSQL_ENTRY_SUBPROGRAM_ID', 'num'], ['PLSQL_OBJECT_ID', 'num'], ['PLSQL_SUBPROGRAM_ID', 'num'], ['FIRST_REFRESH_TIME', 'date'], ['LAST_REFRESH_TIME', 'date'],
  ['REFRESH_COUNT', 'num'], ['DBOP_EXEC_ID', 'num'], ['DBOP_NAME', 'str', 30], ['SID', 'num'], ['PROCESS_NAME', 'str', 5], ['SQL_ID', 'str', 13],
  ['SQL_TEXT', 'str', 2000], ['IS_FULL_SQLTEXT', 'str', 1], ['SQL_EXEC_START', 'date'], ['SQL_EXEC_ID', 'num'], ['SQL_PLAN_HASH_VALUE', 'num'],
  ['SQL_FULL_PLAN_HASH_VALUE', 'num'], ['EXACT_MATCHING_SIGNATURE', 'num'], ['FORCE_MATCHING_SIGNATURE', 'num'], ['SQL_CHILD_ADDRESS', 'raw', 8],
  ['SESSION_SERIAL#', 'num'], ['PX_IS_CROSS_INSTANCE', 'str', 1], ['PX_MAXDOP', 'num'], ['PX_MAXDOP_INSTANCES', 'num'], ['PX_SERVERS_REQUESTED', 'num'],
  ['PX_SERVERS_ALLOCATED', 'num'], ['PX_SERVER#', 'num'], ['PX_SERVER_GROUP', 'num'], ['PX_SERVER_SET', 'num'], ['PX_QCINST_ID', 'num'], ['PX_QCSID', 'num'],
  ['ERROR_NUMBER', 'str', 40], ['ERROR_FACILITY', 'str', 4], ['ERROR_MESSAGE', 'str', 256], ['BINDS_XML', 'clob'], ['OTHER_XML', 'clob'], ['ELAPSED_TIME', 'num'],
  ['QUEUING_TIME', 'num'], ['CPU_TIME', 'num'], ['FETCHES', 'num'], ['BUFFER_GETS', 'num'], ['DISK_READS', 'num'], ['DIRECT_WRITES', 'num'],
  ['IO_INTERCONNECT_BYTES', 'num'], ['PHYSICAL_READ_REQUESTS', 'num'], ['PHYSICAL_READ_BYTES', 'num'], ['PHYSICAL_WRITE_REQUESTS', 'num'], ['PHYSICAL_WRITE_BYTES', 'num'],
  ['APPLICATION_WAIT_TIME', 'num'], ['CONCURRENCY_WAIT_TIME', 'num'], ['CLUSTER_WAIT_TIME', 'num'], ['USER_IO_WAIT_TIME', 'num'], ['PLSQL_EXEC_TIME', 'num'],
  ['JAVA_EXEC_TIME', 'num'], ['RM_LAST_ACTION', 'str', 48], ['RM_LAST_ACTION_REASON', 'str', 128], ['RM_LAST_ACTION_TIME', 'date'], ['RM_CONSUMER_GROUP', 'str', 128],
  ['CON_ID', 'num'], ['CON_NAME', 'str', 128], ['ECID', 'str', 64], ['IS_ADAPTIVE_PLAN', 'str', 1], ['IS_FINAL_PLAN', 'str', 1], ['IN_DBOP_NAME', 'str', 30],
  ['IN_DBOP_EXEC_ID', 'num'], ['IO_CELL_UNCOMPRESSED_BYTES', 'num'], ['IO_CELL_OFFLOAD_ELIGIBLE_BYTES', 'num'], ['IO_CELL_OFFLOAD_RETURNED_BYTES', 'num'],
  ['CURRENT_USER#', 'num'], ['CURRENT_USERNAME', 'str', 128],
];

const MONITORED_FROM_MICROS = 5_000_000;
const FIRST_EXECUTION_ID = 16_777_216;
const SQL_TEXT_LIMIT = 2000;
const BLOCK_BYTES = 8192;

const hinted = (text: string, hint: string): boolean => new RegExp(`/\\*\\+[^*]*\\b${hint}\\b`, 'i').test(text);

function isMonitored(sql: RuntimeSqlRecord): boolean {
  if (hinted(sql.text, 'NO_MONITOR')) return false;
  return hinted(sql.text, 'MONITOR') || sql.elapsedMicros / Math.max(1, sql.executions) >= MONITORED_FROM_MICROS;
}

registerView({
  name: 'V$SQL_MONITOR',
  comment: 'Real-time SQL monitor',
  query({ runtime, instance }) {
    const monitored = [...runtime.sqlCache.values()].filter(isMonitored).sort((a, b) => b.lastLoadTime - a.lastLoadTime);
    return queryResult(columnsOf(COLUMNS), rowsOf(COLUMNS, monitored.map(sql => ({
      STATUS: sql.executions === 0 ? 'EXECUTING' : sql.commandType === 3 ? 'DONE (ALL ROWS)' : 'DONE',
      USERNAME: sql.parsingSchema, CURRENT_USERNAME: sql.parsingSchema, MODULE: sql.module, ACTION: sql.action,
      SQL_ID: sql.sqlId, SQL_PLAN_HASH_VALUE: instance.planCache.hashOf(sql.sqlId), SQL_TEXT: sql.text.slice(0, SQL_TEXT_LIMIT), IS_FULL_SQLTEXT: sql.text.length <= SQL_TEXT_LIMIT ? 'Y' : 'N',
      SQL_EXEC_START: new Date(sql.lastLoadTime).toISOString(), SQL_EXEC_ID: FIRST_EXECUTION_ID + Math.max(0, sql.executions - 1),
      FIRST_REFRESH_TIME: new Date(sql.lastLoadTime).toISOString(), LAST_REFRESH_TIME: new Date(sql.lastLoadTime).toISOString(),
      ELAPSED_TIME: sql.elapsedMicros, CPU_TIME: sql.cpuMicros, BUFFER_GETS: sql.bufferGets, DISK_READS: sql.diskReads, PHYSICAL_READ_BYTES: sql.diskReads * BLOCK_BYTES,
    }))));
  },
});
