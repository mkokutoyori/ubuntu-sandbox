import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate, oracleTimestamp } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import type { FgaAuditRecord } from '../OracleCatalog';

type Cell = string | number | null;

const META = [
  { name: 'SESSION_ID', dataType: oracleNumber(38) }, { name: 'TIMESTAMP', dataType: oracleDate() },
  { name: 'DB_USER', dataType: oracleVarchar2(128) }, { name: 'OS_USER', dataType: oracleVarchar2(255) },
  { name: 'USERHOST', dataType: oracleVarchar2(128) }, { name: 'CLIENT_ID', dataType: oracleVarchar2(128) },
  { name: 'ECONTEXT_ID', dataType: oracleVarchar2(64) }, { name: 'EXT_NAME', dataType: oracleVarchar2(4000) },
  { name: 'OBJECT_SCHEMA', dataType: oracleVarchar2(128) }, { name: 'OBJECT_NAME', dataType: oracleVarchar2(128) },
  { name: 'POLICY_NAME', dataType: oracleVarchar2(128) }, { name: 'SCN', dataType: oracleNumber(38) },
  { name: 'SQL_TEXT', dataType: oracleVarchar2(2000) }, { name: 'SQL_BIND', dataType: oracleVarchar2(2000) },
  { name: 'COMMENT$TEXT', dataType: oracleVarchar2(4000) }, { name: 'STATEMENT_TYPE', dataType: oracleVarchar2(7) },
  { name: 'EXTENDED_TIMESTAMP', dataType: oracleTimestamp(6) }, { name: 'PROXY_SESSIONID', dataType: oracleNumber(38) },
  { name: 'GLOBAL_UID', dataType: oracleVarchar2(32) }, { name: 'INSTANCE_NUMBER', dataType: oracleNumber(38) },
  { name: 'OS_PROCESS', dataType: oracleVarchar2(16) }, { name: 'TRANSACTIONID', dataType: oracleVarchar2(16) },
  { name: 'STATEMENTID', dataType: oracleNumber(38) }, { name: 'ENTRYID', dataType: oracleNumber(38) },
  { name: 'OBJ_EDITION_NAME', dataType: oracleVarchar2(128) }, { name: 'DBID', dataType: oracleNumber(38) },
  { name: 'RLS_INFO', dataType: oracleVarchar2(4000) }, { name: 'CURRENT_USER', dataType: oracleVarchar2(128) },
];

export function fgaTrailRows(records: readonly FgaAuditRecord[], dbId: number, trail: 'DB' | 'XML'): Cell[][] {
  return records.filter(f => (f.trail ?? 'DB') === trail).map((f, index) => [
    f.sessionId, f.timestamp.toISOString(), f.dbUser, f.osUser, 'localhost', null, null, null, f.objectSchema, f.objectName,
    f.policyName, f.scn ?? null, f.sqlText, f.sqlBind ?? null, null, f.statementType, f.timestamp.toISOString(), null, null, 1, null, null,
    f.statementId ?? null, f.entryId ?? index + 1, null, dbId, null, f.dbUser,
  ]);
}

registerView({
  name: 'DBA_FGA_AUDIT_TRAIL',
  comment: 'Fine-grained audit trail',
  query({ catalog, instance }) {
    return queryResult(META, fgaTrailRows(catalog.getFgaTrail(), instance.getDbId(), 'DB'));
  },
});

registerView({
  name: 'V$XML_AUDIT_TRAIL',
  comment: 'Fine-grained audit records written to the XML trail',
  query({ catalog, instance }) {
    return queryResult(META, fgaTrailRows(catalog.getFgaTrail(), instance.getDbId(), 'XML'));
  },
});
