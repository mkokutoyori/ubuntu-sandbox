import { STATEMENT_SHORTCUTS, TABLE_1_SHORTCUTS } from './AuditOptionCatalog';
import { refusedBeforeAuditing } from '../unified/UnifiedAuditTarget';

export interface StatementAuditOption {
  auditOption: string;
  userName: string | null;
  success: string;
  failure: string;
}

export interface ObjectAuditMode {
  success: 'A' | 'S' | '-';
  failure: 'A' | 'S' | '-';
}

export interface AuditSubject {
  user: string;
  action: string;
  returncode: number;
  objectOwner: string | null;
  objectName: string | null;
  objectType: string | null;
  privilegesUsed: readonly string[];
}

export interface ClassicAuditSource {
  statementOptions(): readonly StatementAuditOption[];
  sessionOptions(): readonly StatementAuditOption[];
  objectMode(owner: string, name: string, action: string): ObjectAuditMode | undefined;
}

const OBJECT_ACTION_OF: Readonly<Record<string, string>> = {
  'ALTER TABLE': 'ALTER', 'ALTER SEQUENCE': 'ALTER', COMMENT: 'COMMENT',
  DELETE: 'DELETE', INSERT: 'INSERT', UPDATE: 'UPDATE', SELECT: 'SELECT', LOCK: 'LOCK',
  EXECUTE: 'EXECUTE', CALL: 'EXECUTE', 'EXECUTE PROCEDURE': 'EXECUTE', 'SELECT SEQUENCE': 'SELECT',
  'GRANT OBJECT': 'GRANT', 'REVOKE OBJECT': 'GRANT', 'AUDIT OBJECT': 'AUDIT', 'NOAUDIT OBJECT': 'AUDIT', 'RENAME': 'RENAME', FLASHBACK: 'FLASHBACK',
  'READ DIRECTORY': 'READ', 'CREATE INDEX': 'INDEX',
};

const GRANT_SHORTCUT_TYPES: Readonly<Record<string, readonly string[]>> = {
  'GRANT TABLE': ['TABLE', 'VIEW', 'MATERIALIZED VIEW'],
  'GRANT PROCEDURE': ['PROCEDURE', 'FUNCTION', 'PACKAGE'],
  'GRANT SEQUENCE': ['SEQUENCE'],
  'GRANT TYPE': ['TYPE'],
  'GRANT DIRECTORY': ['DIRECTORY'],
};

const NOT_EXISTS_CODES: ReadonlySet<number> = new Set([942, 4043, 1418]);

const DDL_ACTIONS: RegExp = /^(CREATE|ALTER|DROP|TRUNCATE|ANALYZE|GRANT|REVOKE|SYSTEM|AUDIT|NOAUDIT|COMMENT|RENAME|SET ROLE)\b/;

function optionValue(option: StatementAuditOption, returncode: number): string {
  return returncode === 0 ? option.success : option.failure;
}

function optionCovers(option: string, subject: AuditSubject): boolean {
  const upper = option.toUpperCase();
  if (upper !== 'NOT EXISTS' && refusedBeforeAuditing(subject.action, subject.returncode)) return false;
  if (upper === 'ALL' || upper === 'ALL STATEMENTS') {
    return TABLE_1_SHORTCUTS.some(name => (STATEMENT_SHORTCUTS[name] ?? []).includes(subject.action));
  }
  if (upper === 'ALL PRIVILEGES') return subject.privilegesUsed.length > 0;
  if (upper === 'NOT EXISTS') return NOT_EXISTS_CODES.has(subject.returncode);
  const covered = STATEMENT_SHORTCUTS[upper];
  if (covered !== undefined) {
    if (!covered.includes(subject.action)) return false;
    const grantTarget = GRANT_SHORTCUT_TYPES[upper];
    return grantTarget === undefined || (subject.objectType !== null && grantTarget.includes(subject.objectType));
  }
  return subject.privilegesUsed.includes(upper);
}

function userMatches(option: StatementAuditOption, user: string): boolean {
  return option.userName === null || option.userName.toUpperCase() === user.toUpperCase();
}

export interface AuditDecision {
  audited: boolean;
  privilegeUsed: string | null;
}

export function decideClassicAudit(subject: AuditSubject, source: ClassicAuditSource): AuditDecision {
  const privilegeUsed = subject.privilegesUsed[0] ?? null;
  const candidates = [...source.statementOptions(), ...source.sessionOptions()];
  for (const option of candidates) {
    if (!userMatches(option, subject.user)) continue;
    if (optionValue(option, subject.returncode) === 'NOT SET') continue;
    if (optionCovers(option.auditOption, subject)) return { audited: true, privilegeUsed };
  }
  const objectAction = OBJECT_ACTION_OF[subject.action];
  if (objectAction !== undefined && subject.objectOwner !== null && subject.objectName !== null) {
    const mode = source.objectMode(subject.objectOwner, subject.objectName, objectAction);
    if (mode !== undefined) {
      const value = subject.returncode === 0 ? mode.success : mode.failure;
      if (value !== '-') return { audited: true, privilegeUsed };
    }
  }
  return { audited: false, privilegeUsed };
}

export function isDdlAction(action: string): boolean {
  return DDL_ACTIONS.test(action);
}
