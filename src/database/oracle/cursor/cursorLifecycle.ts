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
