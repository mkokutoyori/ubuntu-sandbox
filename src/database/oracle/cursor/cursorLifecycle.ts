import type { Statement } from '../../engine/parser/ASTNode';
import { auditActionNumber } from '../security/audit/classic/AuditActionCatalog';

export const FIRST_SQL_EXEC_ID = 16_777_216;

export const ANONYMOUS_BLOCK_COMMAND_TYPE = auditActionNumber('PL/SQL EXECUTE');

export const CALL_COMMAND_TYPE = auditActionNumber('CALL METHOD');

const SHARED_CURSOR_ACTIONS: Readonly<Record<string, string>> = {
  SelectStatement: 'SELECT',
  InsertStatement: 'INSERT',
  UpdateStatement: 'UPDATE',
  DeleteStatement: 'DELETE',
  MergeStatement: 'MERGE',
  LockTableStatement: 'LOCK',
  SetTransactionStatement: 'SET TRANSACTION',
  ExplainPlanStatement: 'EXPLAIN',
  SetRoleStatement: 'SET ROLE',
};

export function sharedCursorCommandType(statement: Statement): number | null {
  const action = SHARED_CURSOR_ACTIONS[statement.type];
  return action === undefined ? null : auditActionNumber(action);
}

const STATEMENT_ACTIONS: Readonly<Record<string, string>> = {
  ...SHARED_CURSOR_ACTIONS,
  CreateTableStatement: 'CREATE TABLE', DropTableStatement: 'DROP TABLE', AlterTableStatement: 'ALTER TABLE',
  TruncateTableStatement: 'TRUNCATE TABLE', CreateIndexStatement: 'CREATE INDEX', DropIndexStatement: 'DROP INDEX',
  AlterIndexStatement: 'ALTER INDEX', CreateSequenceStatement: 'CREATE SEQUENCE', AlterSequenceStatement: 'ALTER SEQUENCE',
  CreateClusterStatement: 'CREATE CLUSTER', AlterClusterStatement: 'ALTER CLUSTER', DropClusterStatement: 'DROP CLUSTER', TruncateClusterStatement: 'TRUNCATE CLUSTER',
  DropSequenceStatement: 'DROP SEQUENCE', CreateViewStatement: 'CREATE VIEW', AlterViewStatement: 'ALTER VIEW',
  DropViewStatement: 'DROP VIEW', CreateUserStatement: 'CREATE USER', AlterUserStatement: 'ALTER USER',
  DropUserStatement: 'DROP USER', CreateRoleStatement: 'CREATE ROLE', AlterRoleStatement: 'ALTER ROLE',
  DropRoleStatement: 'DROP ROLE', CreateTriggerStatement: 'CREATE TRIGGER', AlterTriggerStatement: 'ALTER TRIGGER',
  DropTriggerStatement: 'DROP TRIGGER', CreateTablespaceStatement: 'CREATE TABLESPACE',
  AlterTablespaceStatement: 'ALTER TABLESPACE', DropTablespaceStatement: 'DROP TABLESPACE',
  CreateDiskgroupStatement: 'CREATE DISKGROUP', AlterDiskgroupStatement: 'ALTER DISKGROUP',
  DropDiskgroupStatement: 'DROP DISKGROUP', AlterSystemStatement: 'ALTER SYSTEM', AlterDatabaseStatement: 'ALTER DATABASE',
  AlterSessionStatement: 'ALTER SESSION', CreateProfileStatement: 'CREATE PROFILE', AlterProfileStatement: 'ALTER PROFILE',
  DropProfileStatement: 'DROP PROFILE', AlterResourceCostStatement: 'ALTER RESOURCE COST', CommentStatement: 'COMMENT',
  RenameStatement: 'RENAME', CreateTypeStatement: 'CREATE TYPE', AlterTypeStatement: 'ALTER TYPE', CreateDirectoryStatement: 'CREATE DIRECTORY',
  DropDirectoryStatement: 'DROP DIRECTORY', CreateContextStatement: 'CREATE CONTEXT', DropContextStatement: 'DROP CONTEXT',
  CreateMaterializedViewStatement: 'CREATE MATERIALIZED VIEW', AlterMaterializedViewStatement: 'ALTER MATERIALIZED VIEW',
  DropMaterializedViewStatement: 'DROP MATERIALIZED VIEW', CreateMviewLogStatement: 'CREATE MATERIALIZED VIEW LOG',
  AlterMviewLogStatement: 'ALTER MATERIALIZED VIEW LOG', DropMviewLogStatement: 'DROP MATERIALIZED VIEW LOG', CommitStatement: 'COMMIT', RollbackStatement: 'ROLLBACK',
  SavepointStatement: 'SAVEPOINT', SetConstraintsStatement: 'SET CONSTRAINTS', CreateRestorePointStatement: 'CREATE RESTORE POINT',
  DropRestorePointStatement: 'DROP RESTORE POINT', CreateFlashbackArchiveStatement: 'CREATE FLASHBACK ARCHIVE',
  DropFlashbackArchiveStatement: 'DROP FLASHBACK ARCHIVE', CreateAuditPolicyStatement: 'CREATE AUDIT POLICY',
  AlterAuditPolicyStatement: 'ALTER AUDIT POLICY', DropAuditPolicyStatement: 'DROP AUDIT POLICY',
  AdministerKeyManagementStatement: 'ADMINISTER KEY MANAGEMENT', StartupStatement: 'DATABASE STARTUP',
  ShutdownStatement: 'DATABASE SHUTDOWN',
};

export function auditOrGrantAction(statement: Statement): string | undefined {
  switch (statement.type) {
    case 'AuditStatement':
    case 'NoauditStatement': {
      const verb = statement.type === 'AuditStatement' ? 'AUDIT' : 'NOAUDIT';
      if (statement.onSpecial?.kind === 'DEFAULT') return `${verb} DEFAULT`;
      return statement.onObject || statement.onSpecial ? `${verb} OBJECT` : `SYSTEM ${verb}`;
    }
    case 'AuditPolicyStatement': return statement.disable ? 'NOAUDIT OBJECT' : 'AUDIT OBJECT';
    case 'GrantStatement':
    case 'RevokeStatement': {
      const verb = statement.type === 'GrantStatement' ? 'GRANT' : 'REVOKE';
      return statement.objectName !== undefined ? `${verb} OBJECT` : `SYSTEM ${verb}`;
    }
    default: return undefined;
  }
}

function variantAction(statement: Statement): string | undefined {
  switch (statement.type) {
    case 'CreateSynonymStatement': return statement.isPublic ? 'CREATE PUBLIC SYNONYM' : 'CREATE SYNONYM';
    case 'DropSynonymStatement': return statement.isPublic ? 'DROP PUBLIC SYNONYM' : 'DROP SYNONYM';
    case 'CreateDbLinkStatement': return statement.isPublic ? 'CREATE PUBLIC DATABASE LINK' : 'CREATE DATABASE LINK';
    case 'DropDbLinkStatement': return statement.isPublic ? 'DROP PUBLIC DATABASE LINK' : 'DROP DATABASE LINK';
    case 'AnalyzeStatement': return `ANALYZE ${statement.target}`;
    case 'CreateControlFileStatement': return 'CREATE CONTROL FILE';
    case 'CreatePfileSpfileStatement': return `CREATE ${statement.target}`;
    case 'FlashbackStatement': return `FLASHBACK ${statement.target}`;
    case 'PluggableDatabaseStatement': return `${statement.operation} PLUGGABLE DATABASE`;
    case 'PurgeStatement': return `PURGE ${statement.target}`;
    default: return auditOrGrantAction(statement);
  }
}

export function statementAction(statement: Statement): string {
  return variantAction(statement) ?? STATEMENT_ACTIONS[statement.type] ?? 'UNKNOWN';
}

export function statementCommandType(statement: Statement): number {
  return auditActionNumber(statementAction(statement));
}

const STATEMENTS_WITHOUT_SESSION_CURSOR: ReadonlySet<string> = new Set([
  'CommitStatement', 'RollbackStatement', 'SavepointStatement', 'AlterSessionStatement', 'AlterSystemStatement',
]);

export function opensSessionCursor(statement: Statement): boolean {
  return !STATEMENTS_WITHOUT_SESSION_CURSOR.has(statement.type);
}

const PARSE_TIME_ERRORS: ReadonlySet<number> = new Set([904, 913, 918, 932, 934, 937, 942, 947, 979, 6550, 46401]);

export function failsAtParse(code: number): boolean {
  return PARSE_TIME_ERRORS.has(code);
}

export type IdleCursor = 'kept' | 'kept-without-child' | 'released';

const KEPT_AFTER_THE_CALL: ReadonlySet<string> = new Set([
  'ExplainPlanStatement', 'CreateIndexStatement', 'AlterIndexStatement',
]);

const KEPT_WITHOUT_CHILD_AFTER_THE_CALL: ReadonlySet<string> = new Set([
  'AlterTableStatement', 'AlterUserStatement', 'AlterSequenceStatement', 'AlterViewStatement', 'TruncateTableStatement',
  'CommentStatement', 'GrantStatement', 'RevokeStatement', 'AnalyzeStatement', 'RenameStatement',
]);

export function idleCursorAfter(statement: Statement, rowCount: number): IdleCursor {
  if (statement.type === 'SelectStatement') return rowCount === 1 ? 'kept' : 'released';
  if (statement.type === 'SetRoleStatement') return statement.mode === 'NONE' ? 'released' : 'kept';
  if (KEPT_AFTER_THE_CALL.has(statement.type)) return 'kept';
  if (KEPT_WITHOUT_CHILD_AFTER_THE_CALL.has(statement.type)) return 'kept-without-child';
  return 'released';
}

export function anonymousBlockOfExecute(command: string): string | null {
  const statement = /^\s*EXEC(?:UTE)?\s+([\s\S]*?);?\s*$/i.exec(command);
  return statement === null ? null : `BEGIN ${statement[1]}; END;\n`;
}
