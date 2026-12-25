import type { Statement } from '../../engine/parser/ASTNode';
import { auditActionNumber } from '../security/audit/classic/AuditActionCatalog';
import { statementAction } from './cursorLifecycle';

const CALL_INTERFACE_CODES: Readonly<Record<string, number>> = {
  'CREATE TABLE': 1, 'SET ROLE': 2, INSERT: 3, SELECT: 4, UPDATE: 5, 'DROP ROLE': 6, 'DROP VIEW': 7, 'DROP TABLE': 8, DELETE: 9, 'CREATE VIEW': 10,
  'DROP USER': 11, 'CREATE ROLE': 12, 'CREATE SEQUENCE': 13, 'ALTER SEQUENCE': 14, 'DROP SEQUENCE': 16, 'CREATE USER': 19, 'CREATE INDEX': 20,
  'DROP INDEX': 21, 'ALTER TABLE': 26, EXPLAIN: 27, 'GRANT OBJECT': 28, 'SYSTEM GRANT': 28, 'REVOKE OBJECT': 29, 'SYSTEM REVOKE': 29,
  'CREATE SYNONYM': 30, 'CREATE PUBLIC SYNONYM': 30, 'DROP SYNONYM': 31, 'DROP PUBLIC SYNONYM': 31, 'SET TRANSACTION': 33, 'PL/SQL EXECUTE': 34,
  LOCK: 35, RENAME: 37, COMMENT: 38, 'AUDIT OBJECT': 39, 'SYSTEM AUDIT': 39, 'NOAUDIT OBJECT': 40, 'SYSTEM NOAUDIT': 40, 'ALTER INDEX': 41,
  'ALTER SESSION': 52, 'ALTER USER': 53, COMMIT: 54, ROLLBACK: 55, SAVEPOINT: 56,
};

export function sqlFunctionCodeOf(action: string): number {
  return CALL_INTERFACE_CODES[action] ?? auditActionNumber(action);
}

export function sqlFunctionCode(statement: Statement): number {
  return sqlFunctionCodeOf(statementAction(statement));
}
