import type { ColumnMeta } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate, oracleTimestamp } from '../../engine/catalog/DataType';
import type { AuditEntry } from '../OracleCatalog';
import { auditActionNumber } from '../security/audit/classic/AuditActionCatalog';
import { OBJECT_ACTION_COLUMNS } from '../security/audit/classic/AuditOptionCatalog';

type Cell = string | number | null;

interface ProjectionContext {
  dbId: number;
  instanceNumber: number;
  logoffOf(sessionId: number): AuditEntry | undefined;
}

interface ColumnSpec {
  meta: ColumnMeta;
  value(entry: AuditEntry, context: ProjectionContext): Cell;
}

const str = (name: string, length: number): ColumnMeta => ({ name, dataType: oracleVarchar2(length) });
const num = (name: string): ColumnMeta => ({ name, dataType: oracleNumber(38) });
const date = (name: string): ColumnMeta => ({ name, dataType: oracleDate() });

const OBJECT_PRIVILEGE_POSITIONS = [
  'ALTER', 'AUDIT', 'COMMENT', 'DELETE', 'GRANT', 'INDEX', 'INSERT', 'LOCK', 'CREATE', 'SELECT', 'UPDATE',
  'REFERENCES', 'EXECUTE', 'VIEW', 'DROP', 'ANALYZE', 'CREATE', 'READ', 'WRITE', 'KEEP SEQUENCE', 'ENQUEUE',
  'DEQUEUE', 'UNDER', 'ON COMMIT', 'REWRITE', 'UPSERT', 'DEBUG', 'FLASHBACK', 'MERGE', 'USE', 'FLASHBACK ARCHIVE',
  'DIRECTORY EXECUTE',
];

const SESSION_SUMMARY_ACTIONS = ['ALTER', 'AUDIT', 'COMMENT', 'DELETE', 'GRANT', 'INDEX', 'INSERT', 'LOCK', 'RENAME', 'SELECT', 'UPDATE', 'REFERENCES', 'EXECUTE'];

function objectPrivilegeMask(entry: AuditEntry): string | null {
  if (entry.objPrivilege === null) return null;
  const granted = new Set(entry.objPrivilege.split(','));
  return OBJECT_PRIVILEGE_POSITIONS.map(name => (granted.has(name) ? 'Y' : '-')).join('').padEnd(32, '-');
}

const OBJECT_ACTION_OF_NAME: ReadonlyMap<string, string> = new Map([
  ...OBJECT_ACTION_COLUMNS.map(({ action }) => [action, action] as [string, string]),
  ['GRANT OBJECT', 'GRANT'], ['AUDIT OBJECT', 'AUDIT'], ['ALTER TABLE', 'ALTER'], ['ALTER SEQUENCE', 'ALTER'],
  ['EXECUTE PROCEDURE', 'EXECUTE'], ['PL/SQL EXECUTE', 'EXECUTE'],
]);

function sessionSummary(entry: AuditEntry): string | null {
  const action = OBJECT_ACTION_OF_NAME.get(entry.actionName);
  if (action === undefined || entry.objName === null) return null;
  const cells = SESSION_SUMMARY_ACTIONS.map(name => (name === action ? (entry.returncode === 0 ? 'S' : 'F') : '-'));
  return `${cells.join('')}---`;
}

const SPECS: Readonly<Record<string, ColumnSpec>> = {
  OS_USERNAME: { meta: str('OS_USERNAME', 255), value: e => e.osUsername },
  USERNAME: { meta: str('USERNAME', 128), value: e => e.username },
  USERHOST: { meta: str('USERHOST', 128), value: e => e.userhost },
  TERMINAL: { meta: str('TERMINAL', 255), value: e => e.terminal },
  TIMESTAMP: { meta: date('TIMESTAMP'), value: e => e.timestamp.toISOString() },
  OWNER: { meta: str('OWNER', 128), value: e => e.objOwner },
  OBJ_NAME: { meta: str('OBJ_NAME', 128), value: e => e.objName },
  ACTION: { meta: num('ACTION'), value: e => auditActionNumber(e.actionName) },
  ACTION_NAME: { meta: str('ACTION_NAME', 28), value: e => e.actionName },
  NEW_OWNER: { meta: str('NEW_OWNER', 128), value: () => null },
  NEW_NAME: { meta: str('NEW_NAME', 128), value: () => null },
  OBJ_PRIVILEGE: { meta: str('OBJ_PRIVILEGE', 32), value: e => objectPrivilegeMask(e) },
  SYS_PRIVILEGE: { meta: str('SYS_PRIVILEGE', 40), value: e => e.sysPrivilege },
  ADMIN_OPTION: { meta: str('ADMIN_OPTION', 1), value: e => e.adminOption },
  GRANTEE: { meta: str('GRANTEE', 128), value: e => e.grantee },
  AUDIT_OPTION: { meta: str('AUDIT_OPTION', 40), value: e => e.auditOption },
  SES_ACTIONS: { meta: str('SES_ACTIONS', 19), value: e => sessionSummary(e) },
  LOGOFF_TIME: { meta: date('LOGOFF_TIME'), value: (e, c) => c.logoffOf(e.sessionId)?.timestamp.toISOString() ?? null },
  LOGOFF_LREAD: { meta: num('LOGOFF_LREAD'), value: (e, c) => c.logoffOf(e.sessionId)?.logoff?.logicalReads ?? null },
  LOGOFF_PREAD: { meta: num('LOGOFF_PREAD'), value: (e, c) => c.logoffOf(e.sessionId)?.logoff?.physicalReads ?? null },
  LOGOFF_LWRITE: { meta: num('LOGOFF_LWRITE'), value: (e, c) => c.logoffOf(e.sessionId)?.logoff?.logicalWrites ?? null },
  LOGOFF_DLOCK: { meta: str('LOGOFF_DLOCK', 40), value: (e, c) => nullableText(c.logoffOf(e.sessionId)?.logoff?.deadlocks) },
  COMMENT_TEXT: { meta: str('COMMENT_TEXT', 4000), value: e => e.commentText ?? null },
  SESSIONID: { meta: num('SESSIONID'), value: e => e.sessionId },
  ENTRYID: { meta: num('ENTRYID'), value: e => e.entryId },
  STATEMENTID: { meta: num('STATEMENTID'), value: e => e.statementId },
  RETURNCODE: { meta: num('RETURNCODE'), value: e => e.returncode },
  PRIV_USED: { meta: str('PRIV_USED', 40), value: e => e.privUsed },
  CLIENT_ID: { meta: str('CLIENT_ID', 128), value: () => null },
  ECONTEXT_ID: { meta: str('ECONTEXT_ID', 64), value: () => null },
  SESSION_CPU: { meta: num('SESSION_CPU'), value: (e, c) => c.logoffOf(e.sessionId)?.logoff?.cpuCentiseconds ?? null },
  EXTENDED_TIMESTAMP: { meta: { name: 'EXTENDED_TIMESTAMP', dataType: oracleTimestamp(6) }, value: e => e.timestamp.toISOString() },
  PROXY_SESSIONID: { meta: num('PROXY_SESSIONID'), value: () => null },
  GLOBAL_UID: { meta: str('GLOBAL_UID', 32), value: () => null },
  INSTANCE_NUMBER: { meta: num('INSTANCE_NUMBER'), value: (_e, c) => c.instanceNumber },
  OS_PROCESS: { meta: str('OS_PROCESS', 16), value: e => e.osProcess ?? null },
  TRANSACTIONID: { meta: str('TRANSACTIONID', 16), value: () => null },
  SCN: { meta: num('SCN'), value: e => e.scn },
  SQL_BIND: { meta: str('SQL_BIND', 2000), value: () => null },
  SQL_TEXT: { meta: str('SQL_TEXT', 2000), value: e => e.sqlText },
  OBJ_EDITION_NAME: { meta: str('OBJ_EDITION_NAME', 128), value: () => null },
  DBID: { meta: num('DBID'), value: (_e, c) => c.dbId },
  RLS_INFO: { meta: str('RLS_INFO', 4000), value: () => null },
  CURRENT_USER: { meta: str('CURRENT_USER', 128), value: e => e.username },
};

function nullableText(value: number | undefined): string | null {
  return value === undefined ? null : String(value);
}

export const DBA_AUDIT_TRAIL_COLUMNS = [
  'OS_USERNAME', 'USERNAME', 'USERHOST', 'TERMINAL', 'TIMESTAMP', 'OWNER', 'OBJ_NAME', 'ACTION', 'ACTION_NAME',
  'NEW_OWNER', 'NEW_NAME', 'OBJ_PRIVILEGE', 'SYS_PRIVILEGE', 'ADMIN_OPTION', 'GRANTEE', 'AUDIT_OPTION', 'SES_ACTIONS',
  'LOGOFF_TIME', 'LOGOFF_LREAD', 'LOGOFF_PREAD', 'LOGOFF_LWRITE', 'LOGOFF_DLOCK', 'COMMENT_TEXT', 'SESSIONID',
  'ENTRYID', 'STATEMENTID', 'RETURNCODE', 'PRIV_USED', 'CLIENT_ID', 'ECONTEXT_ID', 'SESSION_CPU', 'EXTENDED_TIMESTAMP',
  'PROXY_SESSIONID', 'GLOBAL_UID', 'INSTANCE_NUMBER', 'OS_PROCESS', 'TRANSACTIONID', 'SCN', 'SQL_BIND', 'SQL_TEXT',
  'OBJ_EDITION_NAME', 'DBID', 'RLS_INFO', 'CURRENT_USER',
] as const;

export const DBA_AUDIT_OBJECT_COLUMNS = [
  'OS_USERNAME', 'USERNAME', 'USERHOST', 'TERMINAL', 'TIMESTAMP', 'OWNER', 'OBJ_NAME', 'ACTION_NAME', 'NEW_OWNER',
  'NEW_NAME', 'SES_ACTIONS', 'COMMENT_TEXT', 'SESSIONID', 'ENTRYID', 'STATEMENTID', 'RETURNCODE', 'PRIV_USED',
  'CLIENT_ID', 'ECONTEXT_ID', 'SESSION_CPU', 'EXTENDED_TIMESTAMP', 'PROXY_SESSIONID', 'GLOBAL_UID', 'INSTANCE_NUMBER',
  'OS_PROCESS', 'TRANSACTIONID', 'SCN', 'SQL_BIND', 'SQL_TEXT', 'OBJ_EDITION_NAME',
] as const;

export const DBA_AUDIT_SESSION_COLUMNS = [
  'OS_USERNAME', 'USERNAME', 'USERHOST', 'TERMINAL', 'TIMESTAMP', 'ACTION_NAME', 'LOGOFF_TIME', 'LOGOFF_LREAD',
  'LOGOFF_PREAD', 'LOGOFF_LWRITE', 'LOGOFF_DLOCK', 'SESSIONID', 'RETURNCODE', 'CLIENT_ID', 'SESSION_CPU',
  'EXTENDED_TIMESTAMP', 'PROXY_SESSIONID', 'GLOBAL_UID', 'INSTANCE_NUMBER', 'OS_PROCESS',
] as const;

export const DBA_AUDIT_STATEMENT_COLUMNS = [
  'OS_USERNAME', 'USERNAME', 'USERHOST', 'TERMINAL', 'TIMESTAMP', 'OWNER', 'OBJ_NAME', 'ACTION_NAME', 'NEW_NAME',
  'OBJ_PRIVILEGE', 'SYS_PRIVILEGE', 'ADMIN_OPTION', 'GRANTEE', 'AUDIT_OPTION', 'SES_ACTIONS', 'COMMENT_TEXT',
  'SESSIONID', 'ENTRYID', 'STATEMENTID', 'RETURNCODE', 'PRIV_USED', 'CLIENT_ID', 'ECONTEXT_ID', 'SESSION_CPU',
  'EXTENDED_TIMESTAMP', 'PROXY_SESSIONID', 'GLOBAL_UID', 'INSTANCE_NUMBER', 'OS_PROCESS', 'TRANSACTIONID', 'SCN',
  'SQL_BIND', 'SQL_TEXT', 'OBJ_EDITION_NAME',
] as const;

export const DBA_AUDIT_EXISTS_COLUMNS = [
  'OS_USERNAME', 'USERNAME', 'USERHOST', 'TERMINAL', 'TIMESTAMP', 'OWNER', 'OBJ_NAME', 'ACTION_NAME', 'NEW_OWNER',
  'NEW_NAME', 'OBJ_PRIVILEGE', 'SYS_PRIVILEGE', 'GRANTEE', 'SESSIONID', 'ENTRYID', 'STATEMENTID', 'RETURNCODE',
  'CLIENT_ID', 'ECONTEXT_ID', 'SESSION_CPU', 'EXTENDED_TIMESTAMP', 'PROXY_SESSIONID', 'GLOBAL_UID', 'INSTANCE_NUMBER',
  'OS_PROCESS', 'TRANSACTIONID', 'SCN', 'SQL_BIND', 'SQL_TEXT', 'OBJ_EDITION_NAME',
] as const;

export function auditTrailColumns(names: readonly string[]): ColumnMeta[] {
  return names.map(name => SPECS[name].meta);
}

export function projectAuditEntries(
  names: readonly string[],
  entries: readonly AuditEntry[],
  context: ProjectionContext,
): Cell[][] {
  return entries.map(entry => names.map(name => SPECS[name].value(entry, context)));
}

const SESSION_ENDINGS: ReadonlySet<string> = new Set(['LOGOFF', 'LOGOFF BY CLEANUP']);

export function endsSession(entry: AuditEntry): boolean {
  return SESSION_ENDINGS.has(entry.actionName);
}

export function isSessionRecord(entry: AuditEntry): boolean {
  return entry.actionName === 'LOGON' || endsSession(entry);
}

export function projectionContext(trail: readonly AuditEntry[], dbId: number, instanceNumber: number): ProjectionContext {
  const logoffs = new Map<number, AuditEntry>();
  for (const entry of trail) if (endsSession(entry)) logoffs.set(entry.sessionId, entry);
  return { dbId, instanceNumber, logoffOf: sessionId => logoffs.get(sessionId) };
}
