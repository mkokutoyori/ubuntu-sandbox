import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate, oracleTimestamp } from '../../engine/catalog/DataType';
import { findView, registerView } from './registry';

const COLUMNS: ReadonlyArray<readonly [string, 'n' | 'd' | 't' | 's']> = [
  ['AUDIT_TYPE', 's'],
  ['SESSION_ID', 'n'],
  ['PROXY_SESSIONID', 'n'],
  ['STATEMENTID', 'n'],
  ['ENTRYID', 'n'],
  ['EXTENDED_TIMESTAMP', 't'],
  ['GLOBAL_UID', 's'],
  ['DB_USER', 's'],
  ['CLIENT_ID', 's'],
  ['ECONTEXT_ID', 's'],
  ['EXT_NAME', 's'],
  ['OS_USER', 's'],
  ['USERHOST', 's'],
  ['OS_PROCESS', 's'],
  ['TERMINAL', 's'],
  ['INSTANCE_NUMBER', 'n'],
  ['OBJECT_SCHEMA', 's'],
  ['OBJECT_NAME', 's'],
  ['POLICY_NAME', 's'],
  ['NEW_OWNER', 's'],
  ['NEW_NAME', 's'],
  ['ACTION', 'n'],
  ['STATEMENT_TYPE', 's'],
  ['AUDIT_OPTION', 's'],
  ['TRANSACTIONID', 's'],
  ['RETURNCODE', 'n'],
  ['SCN', 'n'],
  ['COMMENT_TEXT', 's'],
  ['SQL_BIND', 's'],
  ['SQL_TEXT', 's'],
  ['OBJ_PRIVILEGE', 's'],
  ['SYS_PRIVILEGE', 's'],
  ['ADMIN_OPTION', 's'],
  ['OS_PRIVILEGE', 's'],
  ['GRANTEE', 's'],
  ['PRIV_USED', 's'],
  ['SES_ACTIONS', 's'],
  ['LOGOFF_TIME', 'd'],
  ['LOGOFF_LREAD', 'n'],
  ['LOGOFF_PREAD', 'n'],
  ['LOGOFF_LWRITE', 'n'],
  ['LOGOFF_DLOCK', 's'],
  ['SESSION_CPU', 'n'],
  ['OBJ_EDITION_NAME', 's'],
  ['DBID', 'n'],
  ['RLS_INFO', 's'],
  ['CURRENT_USER', 's'],
];

const STANDARD_SOURCE: Readonly<Record<string, string>> = {
  SESSION_ID: 'SESSIONID', DB_USER: 'USERNAME', OS_USER: 'OS_USERNAME', OBJECT_SCHEMA: 'OWNER', OBJECT_NAME: 'OBJ_NAME',
  STATEMENT_TYPE: 'ACTION_NAME', STATEMENTID: 'STATEMENTID', ENTRYID: 'ENTRYID', RETURNCODE: 'RETURNCODE', SQL_TEXT: 'SQL_TEXT',
  SQL_BIND: 'SQL_BIND', COMMENT_TEXT: 'COMMENT_TEXT', PRIV_USED: 'PRIV_USED', SCN: 'SCN', EXTENDED_TIMESTAMP: 'EXTENDED_TIMESTAMP',
};

const FGA_SOURCE: Readonly<Record<string, string>> = { COMMENT_TEXT: 'COMMENT$TEXT' };

function project(
  rows: ReadonlyArray<ReadonlyArray<unknown>>, header: ReadonlyArray<string>, mapping: Readonly<Record<string, string>>,
  auditType: string,
): (string | number | null)[][] {
  return rows.map(row => COLUMNS.map(([name]) => {
    if (name === 'AUDIT_TYPE') return auditType;
    const source = header.indexOf(mapping[name] ?? name);
    return source < 0 ? null : (row[source] as string | number | null);
  }));
}

registerView({
  name: 'DBA_COMMON_AUDIT_TRAIL',
  comment: 'Standard and fine-grained audit records',
  query(context) {
    const standard = findView('DBA_AUDIT_TRAIL')!.query(context);
    const fine = findView('DBA_FGA_AUDIT_TRAIL')!.query(context);
    const columns = COLUMNS.map(([name, kind]) => ({
      name, dataType: kind === 'n' ? oracleNumber(38) : kind === 'd' ? oracleDate() : kind === 't' ? oracleTimestamp(6) : oracleVarchar2(4000),
    }));
    return queryResult(columns, [
      ...project(standard.rows, standard.columns.map(c => c.name), STANDARD_SOURCE, 'Standard Audit'),
      ...project(fine.rows, fine.columns.map(c => c.name), FGA_SOURCE, 'Fine-Grained Audit'),
    ]);
  },
});
