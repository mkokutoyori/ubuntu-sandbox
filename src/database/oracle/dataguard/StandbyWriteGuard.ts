import { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';

const WRITING_VERBS = [
  'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'TRUNCATE',
  'CREATE', 'DROP', 'RENAME', 'GRANT', 'REVOKE', 'FLASHBACK', 'LOCK',
];

const ADMIN_PREFIXES = [
  'ALTER DATABASE', 'ALTER SYSTEM', 'ALTER SESSION', 'ALTER PLUGGABLE DATABASE',
];

const SERVED_ON_A_STANDBY = /^\s*(?:CREATE\s+(?:S?PFILE|CONTROLFILE|(?:CLEAN\s+)?RESTORE\s+POINT)|DROP\s+RESTORE\s+POINT|FLASHBACK\s+(?:STANDBY\s+)?DATABASE)\b/i;

const CHANGES_ROWS = /^\s*(?:INSERT|UPDATE|DELETE|MERGE)\b/i;

const SWITCH_LOGFILE = /^\s*ALTER\s+SYSTEM\s+(?=SWITCH\s+LOGFILE\b)/i;

const UP_TO_THE_OBJECT = /^\s*(?:INSERT\s+INTO|UPDATE|DELETE(?:\s+FROM)?|MERGE\s+INTO|TRUNCATE\s+TABLE|DROP\s+TABLE|CREATE\s+USER|LOCK\s+TABLE)\s+(?:(?:"[^"]+"|[\w$#]+)\.)?/i;

const REFUSED_BY_A_RECURSIVE_STATEMENT = /^\s*(?:DROP|TRUNCATE)\s/i;

/**
 * Une standby physique n'accepte AUCUNE modification de donnees ni de
 * schema : c'est ce qui la distingue d'une copie qui derive. Les ordres
 * d'administration — dont la bascule elle-meme — restent recevables.
 */
export function standbyRefusesStatement(sql: string): boolean {
  if (SERVED_ON_A_STANDBY.test(sql)) return false;
  if (SWITCH_LOGFILE.test(sql)) return true;
  const upper = sql.trim().toUpperCase();
  if (ADMIN_PREFIXES.some(p => upper.startsWith(p))) return false;
  if (upper.startsWith('ALTER')) return true;
  return WRITING_VERBS.some(v => upper === v || /^\s/.test(upper.slice(v.length)) && upper.startsWith(v));
}

export function mountedRefusesChange(sql: string): boolean { return CHANGES_ROWS.test(sql); }

function refusedAt(sql: string): number {
  if (/^\s*ALTER\s+TABLESPACE\s/i.test(sql)) return sql.trimEnd().length - 1;
  return (SWITCH_LOGFILE.exec(sql) ?? UP_TO_THE_OBJECT.exec(sql))?.[0].length ?? 0;
}

export function readOnlyRefusal(sql: string): OracleError {
  const lines = REFUSED_BY_A_RECURSIVE_STATEMENT.test(sql)
    ? [oracleError(ORACLE_ERRORS.ORA_00604, 1), ORACLE_ERRORS.ORA_16000]
    : [ORACLE_ERRORS.ORA_16000];
  return new OracleError(oracleErrorCode(lines[0]), lines.join('\n').replace(/^ORA-\d+: /, ''), refusedAt(sql));
}
