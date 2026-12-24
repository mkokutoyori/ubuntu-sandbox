import type { AuditContextStatement, AuditPolicyStatement, AuditStatement, NoauditStatement, Statement } from '../../../../engine/parser/ASTNode';
import type { AuditedObject } from '../AuditedAccess';
import { expandAuditOptions } from '../classic/AuditOptionCatalog';

const NO_OBJECT: AuditedObject = { owner: null, name: null };

const UNOWNED_OBJECT: ReadonlySet<string> = new Set([
  'USER', 'ROLE', 'PROFILE', 'TABLESPACE', 'DISKGROUP',
]);

const MANDATORY_STATEMENTS: ReadonlySet<string> = new Set([
  'AuditStatement', 'NoauditStatement', 'CreateAuditPolicyStatement', 'AlterAuditPolicyStatement',
  'DropAuditPolicyStatement', 'AuditPolicyStatement', 'AuditContextStatement',
]);

const MANDATORY_PACKAGE_OWNERS: ReadonlyMap<string, string> = new Map([['DBMS_AUDIT_MGMT', 'AUDSYS'], ['DBMS_FGA', 'SYS']]);

const DML_ACTIONS: ReadonlySet<string> = new Set(['SELECT', 'INSERT', 'UPDATE', 'DELETE']);

const MISSING_RELATION = 942;

export function auditedPolicyAction(statement: Statement): string | null {
  switch (statement.type) {
    case 'CreateAuditPolicyStatement': return 'CREATE AUDIT POLICY';
    case 'AlterAuditPolicyStatement': return 'ALTER AUDIT POLICY';
    case 'DropAuditPolicyStatement': return 'DROP AUDIT POLICY';
    case 'AuditStatement': return 'AUDIT';
    case 'NoauditStatement': return 'NOAUDIT';
    case 'AuditPolicyStatement': return (statement as AuditPolicyStatement).disable ? 'NOAUDIT' : 'AUDIT';
    case 'AuditContextStatement': return (statement as AuditContextStatement).disable ? 'NOAUDIT' : 'AUDIT';
    default: return null;
  }
}

function targetsObject(statement: Statement): boolean {
  const audit = statement as AuditStatement | NoauditStatement;
  return audit.onObject !== undefined || audit.onSpecial !== undefined;
}

export function mandatorilyAudited(statement: Statement): boolean {
  if (!MANDATORY_STATEMENTS.has(statement.type)) return false;
  return (statement.type !== 'AuditStatement' && statement.type !== 'NoauditStatement') || !targetsObject(statement);
}

export function mandatorilyAuditedPackageOwner(name: string): string | null {
  return MANDATORY_PACKAGE_OWNERS.get(name.toUpperCase()) ?? null;
}

export function auditedOptionsOf(statement: Statement): { options: readonly string[]; users: readonly string[] } | null {
  if ((statement.type !== 'AuditStatement' && statement.type !== 'NoauditStatement') || targetsObject(statement)) return null;
  const audit = statement as AuditStatement | NoauditStatement;
  return {
    options: expandAuditOptions((audit.auditOptions ?? [audit.auditOption]).map(option => option.toUpperCase())),
    users: (audit.byUsers ?? (audit.byUser ? [audit.byUser] : [])).map(user => user.toUpperCase()),
  };
}

export function unifiedObjectOf(statement: Statement, action: string, found: AuditedObject): AuditedObject {
  if (sessionAction(statement) !== null || statement.type === 'SetRoleStatement') return NO_OBJECT;
  switch (statement.type) {
    case 'CreateAuditPolicyStatement':
    case 'AlterAuditPolicyStatement':
    case 'DropAuditPolicyStatement':
      return { owner: 'SYS', name: found.name };
    case 'AuditPolicyStatement':
      return { owner: 'SYS', name: (statement as AuditPolicyStatement).policyName.toUpperCase() };
    case 'AuditContextStatement': {
      const context = statement as AuditContextStatement;
      return { owner: context.namespace.toUpperCase(), name: context.attributes.join(',').toUpperCase() };
    }
    case 'AuditStatement':
    case 'NoauditStatement':
      return NO_OBJECT;
    case 'CreateDirectoryStatement':
    case 'DropDirectoryStatement':
      return { owner: 'SYS', name: found.name };
    default:
  }
  if ((statement as { isPublic?: boolean }).isPublic === true) return { owner: 'PUBLIC', name: found.name };
  if (found.name === null) return NO_OBJECT;
  return UNOWNED_OBJECT.has(action.replace(/^\w+ /, '')) ? { owner: null, name: found.name } : found;
}

const SESSION_ACTIONS: Readonly<Record<string, string>> = {
  CommitStatement: 'COMMIT', RollbackStatement: 'ROLLBACK', AlterSessionStatement: 'ALTER SESSION', SetTransactionStatement: 'SET TRANSACTION',
};

const UNIFIED_NAMES: Readonly<Record<string, string>> = { LOCK: 'LOCK TABLE', EXPLAIN: 'EXPLAIN PLAN', 'EXECUTE PROCEDURE': 'EXECUTE' };

export function sessionAction(statement: Statement): string | null {
  return SESSION_ACTIONS[statement.type] ?? null;
}

export function unifiedActionName(action: string): string {
  return UNIFIED_NAMES[action] ?? action;
}

export function transactionText(text: string): string {
  return /^\s*(?:commit|rollback)\s*$/i.test(text) ? text.trim().toUpperCase() : text;
}

export function refusedBeforeAuditing(action: string, returncode: number): boolean {
  return returncode === MISSING_RELATION && DML_ACTIONS.has(action);
}
