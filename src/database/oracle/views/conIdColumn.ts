import type { ResultSet } from '../../engine/executor/ResultSet';
import { oracleNumber } from '../../engine/catalog/DataType';

const WHOLE_CDB = 0;
const CURRENT_CONTAINER = 1;

const VIEWS_WITH_CON_ID: ReadonlyMap<string, number> = new Map([
  ...[
    'DBA_BLOCKERS', 'V$ACTIVE_INSTANCES', 'V$ARCHIVE_GAP', 'V$ASM_ALIAS', 'V$CONTROLFILE_RECORD_SECTION', 'V$DATABASE_BLOCK_CORRUPTION', 'V$FIXED_TABLE', 'V$FIXED_VIEW_DEFINITION',
    'V$FLASHBACK_DATABASE_LOG', 'V$FLASHBACK_DATABASE_STAT', 'V$FLASH_RECOVERY_AREA_USAGE', 'V$GLOBAL_TRANSACTION', 'V$LATCHHOLDER', 'V$LICENSE', 'V$LOG', 'V$MEMORY_TARGET_ADVICE',
    'V$MUTEX_SLEEP', 'V$NLS_VALID_VALUES', 'V$OPTION', 'V$PGASTAT', 'V$PQ_SYSSTAT', 'V$PQ_TQSTAT', 'V$PX_SESSION', 'V$QUEUE', 'V$RECOVERY_AREA_USAGE', 'V$RECOVERY_FILE_DEST',
    'V$RECOVERY_FILE_STATUS', 'V$RECOVERY_LOG', 'V$RECOVERY_STATUS', 'V$SESSTAT', 'V$SESS_IO', 'V$SGAINFO', 'V$SGA_DYNAMIC_FREE_MEMORY', 'V$SGA_RESIZE_OPS', 'V$SQLTEXT', 'V$SQLTEXT_WITH_NEWLINES', 'V$SQL_WORKAREA_HISTOGRAM',
    'V$SYSMETRIC', 'V$SYSMETRIC_HISTORY', 'V$SYSSTAT', 'V$TIMEZONE_NAMES', 'V$TRANSACTION_ENQUEUE',
  ].map((name): [string, number] => [name, WHOLE_CDB]),
  ...[
    'V$LISTENER_NETWORK', 'V$MYSTAT', 'V$NLS_PARAMETERS', 'V$PQ_SESSTAT', 'V$RESOURCE_LIMIT', 'V$ROLLNAME', 'V$SESS_TIME_MODEL', 'V$STATNAME',
  ].map((name): [string, number] => [name, CURRENT_CONTAINER]),
]);

export function withConIdColumn(name: string, result: ResultSet): ResultSet {
  const value = VIEWS_WITH_CON_ID.get(name.toUpperCase().replace(/^V_\$/, 'V$'));
  if (value === undefined || !result.isQuery || result.columns.some(c => c.name === 'CON_ID')) return result;
  return {
    ...result,
    columns: [...result.columns, { name: 'CON_ID', dataType: oracleNumber() }],
    rows: result.rows.map(row => [...row, value]),
  };
}
