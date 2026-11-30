import { isSystemPrivilege } from '../../systemPrivileges';

export const STATEMENT_SHORTCUTS: Readonly<Record<string, readonly string[]>> = {
  'ALTER SYSTEM': ['ALTER SYSTEM'],
  'CLUSTER': ['CREATE CLUSTER', 'ALTER CLUSTER', 'DROP CLUSTER', 'TRUNCATE CLUSTER'],
  'CONTEXT': ['CREATE CONTEXT', 'DROP CONTEXT'],
  'DATABASE LINK': ['CREATE DATABASE LINK', 'ALTER DATABASE LINK', 'DROP DATABASE LINK'],
  'DIMENSION': ['CREATE DIMENSION', 'ALTER DIMENSION', 'DROP DIMENSION'],
  'DIRECTORY': ['CREATE DIRECTORY', 'DROP DIRECTORY'],
  'INDEX': ['CREATE INDEX', 'ALTER INDEX', 'ANALYZE INDEX', 'DROP INDEX'],
  'MATERIALIZED VIEW': ['CREATE MATERIALIZED VIEW', 'ALTER MATERIALIZED VIEW', 'DROP MATERIALIZED VIEW'],
  'NETWORK': [],
  'DIRECT_PATH LOAD': ['DIRECT PATH LOAD'],
  'NOT EXISTS': [],
  'OUTLINE': ['CREATE OUTLINE', 'ALTER OUTLINE', 'DROP OUTLINE'],
  'PLUGGABLE DATABASE': ['CREATE PLUGGABLE DATABASE', 'ALTER PLUGGABLE DATABASE', 'DROP PLUGGABLE DATABASE'],
  'PROCEDURE': ['CREATE FUNCTION', 'CREATE LIBRARY', 'CREATE PACKAGE', 'CREATE PACKAGE BODY', 'CREATE PROCEDURE', 'DROP FUNCTION', 'DROP LIBRARY', 'DROP PACKAGE', 'DROP PROCEDURE'],
  'PROFILE': ['CREATE PROFILE', 'ALTER PROFILE', 'DROP PROFILE'],
  'PUBLIC DATABASE LINK': ['CREATE PUBLIC DATABASE LINK', 'ALTER PUBLIC DATABASE LINK', 'DROP PUBLIC DATABASE LINK'],
  'PUBLIC SYNONYM': ['CREATE PUBLIC SYNONYM', 'DROP PUBLIC SYNONYM'],
  'ROLE': ['CREATE ROLE', 'ALTER ROLE', 'DROP ROLE', 'SET ROLE'],
  'ROLLBACK SEGMENT': ['CREATE ROLLBACK SEGMENT', 'ALTER ROLLBACK SEGMENT', 'DROP ROLLBACK SEGMENT'],
  'SEQUENCE': ['CREATE SEQUENCE', 'DROP SEQUENCE'],
  'SESSION': ['LOGON'],
  'SYNONYM': ['CREATE SYNONYM', 'DROP SYNONYM'],
  'SYSTEM AUDIT': ['SYSTEM AUDIT', 'SYSTEM NOAUDIT'],
  'SYSTEM GRANT': ['SYSTEM GRANT', 'SYSTEM REVOKE'],
  'TABLE': ['CREATE TABLE', 'DROP TABLE', 'TRUNCATE TABLE'],
  'TABLESPACE': ['CREATE TABLESPACE', 'ALTER TABLESPACE', 'DROP TABLESPACE'],
  'TRIGGER': ['CREATE TRIGGER', 'ALTER TRIGGER', 'DROP TRIGGER'],
  'TYPE': ['CREATE TYPE', 'CREATE TYPE BODY', 'ALTER TYPE', 'DROP TYPE', 'DROP TYPE BODY'],
  'USER': ['CREATE USER', 'ALTER USER', 'DROP USER'],
  'VIEW': ['CREATE VIEW', 'DROP VIEW'],
  'ALTER SEQUENCE': ['ALTER SEQUENCE'],
  'ALTER TABLE': ['ALTER TABLE'],
  'COMMENT TABLE': ['COMMENT'],
  'DELETE TABLE': ['DELETE'],
  'EXECUTE DIRECTORY': ['EXECUTE DIRECTORY'],
  'EXECUTE PROCEDURE': ['EXECUTE PROCEDURE', 'CALL'],
  'GRANT DIRECTORY': ['GRANT OBJECT', 'REVOKE OBJECT'],
  'GRANT PROCEDURE': ['GRANT OBJECT', 'REVOKE OBJECT'],
  'GRANT SEQUENCE': ['GRANT OBJECT', 'REVOKE OBJECT'],
  'GRANT TABLE': ['GRANT OBJECT', 'REVOKE OBJECT'],
  'GRANT TYPE': ['GRANT OBJECT', 'REVOKE OBJECT'],
  'INSERT TABLE': ['INSERT'],
  'LOCK TABLE': ['LOCK'],
  'READ DIRECTORY': ['READ DIRECTORY'],
  'SELECT SEQUENCE': ['SELECT SEQUENCE'],
  'SELECT TABLE': ['SELECT'],
  'UPDATE TABLE': ['UPDATE'],
  'WRITE DIRECTORY': ['WRITE DIRECTORY'],
};

export const TABLE_1_SHORTCUTS: readonly string[] = [
  'ALTER SYSTEM', 'CLUSTER', 'CONTEXT', 'DATABASE LINK', 'DIMENSION', 'DIRECTORY', 'INDEX', 'MATERIALIZED VIEW',
  'NOT EXISTS', 'OUTLINE', 'PLUGGABLE DATABASE', 'PROCEDURE', 'PROFILE', 'PUBLIC DATABASE LINK', 'PUBLIC SYNONYM',
  'ROLE', 'ROLLBACK SEGMENT', 'SEQUENCE', 'SESSION', 'SYNONYM', 'SYSTEM AUDIT', 'SYSTEM GRANT', 'TABLE',
  'TABLESPACE', 'TRIGGER', 'TYPE', 'USER', 'VIEW',
];

export const OBJECT_AUDIT_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  TABLE: ['ALTER', 'AUDIT', 'COMMENT', 'DELETE', 'FLASHBACK', 'GRANT', 'INDEX', 'INSERT', 'LOCK', 'RENAME', 'SELECT', 'UPDATE'],
  VIEW: ['AUDIT', 'COMMENT', 'DELETE', 'FLASHBACK', 'GRANT', 'INSERT', 'LOCK', 'RENAME', 'SELECT', 'UPDATE'],
  SEQUENCE: ['ALTER', 'AUDIT', 'GRANT', 'SELECT'],
  PROCEDURE: ['AUDIT', 'EXECUTE', 'GRANT'],
  FUNCTION: ['AUDIT', 'EXECUTE', 'GRANT'],
  PACKAGE: ['AUDIT', 'EXECUTE', 'GRANT'],
  'MATERIALIZED VIEW': ['ALTER', 'AUDIT', 'COMMENT', 'DELETE', 'INDEX', 'INSERT', 'LOCK', 'SELECT', 'UPDATE'],
  'MINING MODEL': ['AUDIT', 'COMMENT', 'GRANT', 'RENAME', 'SELECT'],
  DIRECTORY: ['AUDIT', 'GRANT', 'READ'],
  LIBRARY: ['EXECUTE', 'GRANT'],
  TYPE: ['ALTER', 'AUDIT', 'GRANT'],
};

export const OBJECT_ACTION_COLUMNS: readonly { column: string; action: string }[] = [
  { column: 'ALT', action: 'ALTER' }, { column: 'AUD', action: 'AUDIT' }, { column: 'COM', action: 'COMMENT' },
  { column: 'DEL', action: 'DELETE' }, { column: 'GRA', action: 'GRANT' }, { column: 'IND', action: 'INDEX' },
  { column: 'INS', action: 'INSERT' }, { column: 'LOC', action: 'LOCK' }, { column: 'REN', action: 'RENAME' },
  { column: 'SEL', action: 'SELECT' }, { column: 'UPD', action: 'UPDATE' }, { column: 'EXE', action: 'EXECUTE' },
  { column: 'FBK', action: 'FLASHBACK' }, { column: 'REA', action: 'READ' },
];

const ROLE_OPTIONS: ReadonlySet<string> = new Set(['CONNECT', 'RESOURCE', 'DBA']);

export type AuditOptionKind = 'statement' | 'privilege' | 'object';

export function classifyAuditOption(option: string): AuditOptionKind | null {
  const upper = option.toUpperCase();
  if (upper in STATEMENT_SHORTCUTS) return 'statement';
  if (isSystemPrivilege(upper) || ROLE_OPTIONS.has(upper)) return 'privilege';
  return null;
}

export function isObjectAuditAction(action: string): boolean {
  return Object.values(OBJECT_AUDIT_ACTIONS).some(list => list.includes(action.toUpperCase()));
}

export function objectActionsFor(objectType: string): readonly string[] | null {
  return OBJECT_AUDIT_ACTIONS[objectType.toUpperCase()] ?? null;
}

export function statementShortcutsCovering(action: string): string[] {
  const upper = action.toUpperCase();
  return Object.entries(STATEMENT_SHORTCUTS).filter(([, covered]) => covered.includes(upper)).map(([name]) => name);
}
