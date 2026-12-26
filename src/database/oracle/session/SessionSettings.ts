import type { AlterSessionStatement, SessionSetting } from '../../engine/parser/ASTNode';
import { SEMI_RESERVED_WORDS, RESERVED_WORDS } from '../../engine/parser/ReservedWords';
import type { OracleError } from '../../engine/types/DatabaseError';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailure, oracleFailureAt } from '../OracleFailure';
import { isNlsParameter } from '../nls/NlsSettings';
import { misspelledParameterValue } from '../parameterValidValues';
import { isStaticParameter } from '../staticParameters';
import { BOOLEAN_PARAMETER, INTEGER_PARAMETER, isSessionModifiable, paramType } from '../views/_params';

const SESSION_CLAUSES: ReadonlySet<string> = new Set([
  'SERVEROUTPUT', 'CURRENT_SCHEMA', 'CONTAINER', 'TIME_ZONE', 'SQL_TRACE', 'EVENTS', 'ISOLATION_LEVEL', 'CONSTRAINTS', 'CONSTRAINT', 'EDITION', 'FLAGGER',
]);

const ISOLATION_LEVELS: readonly string[] = ['SERIALIZABLE', 'READ COMMITTED'];
const CONSTRAINT_MODES: readonly string[] = ['IMMEDIATE', 'DEFERRED', 'DEFAULT'];

type KnownParameter = (name: string) => boolean;

export function isInitializationParameter(name: string): boolean {
  return !SESSION_CLAUSES.has(name) && !name.startsWith('NLS_');
}

function nameFault(setting: SessionSetting, known: KnownParameter): OracleError | null {
  const { name, nameOffset } = setting;
  if (nameOffset === undefined) return null;
  if (setting.nameIsWord === false || (setting.nameIsQuoted !== true && (RESERVED_WORDS.has(name) || SEMI_RESERVED_WORDS.has(name)))) {
    return oracleFailureAt(nameOffset, ORACLE_ERRORS.ORA_00922);
  }
  if (name.startsWith('NLS_')) return isNlsParameter(name) ? null : oracleFailureAt(0, ORACLE_ERRORS.ORA_00922);
  if (SESSION_CLAUSES.has(name)) return null;
  if (!known(name.toLowerCase())) return oracleFailureAt(nameOffset, ORACLE_ERRORS.ORA_02248);
  if (isSessionModifiable(name.toLowerCase())) return null;
  return oracleFailureAt(nameOffset, isStaticParameter(name) ? ORACLE_ERRORS.ORA_02095 : ORACLE_ERRORS.ORA_02096);
}

function missingValue(name: string, type: number): string {
  if (name === 'CURRENT_SCHEMA') return ORACLE_ERRORS.ORA_02421;
  if (name === 'TIME_ZONE') return ORACLE_ERRORS.ORA_02248;
  if (name === 'EVENTS') return ORACLE_ERRORS.ORA_02246;
  if (type === INTEGER_PARAMETER) return ORACLE_ERRORS.ORA_02017;
  return type === BOOLEAN_PARAMETER ? ORACLE_ERRORS.ORA_00922 : ORACLE_ERRORS.ORA_00921;
}

function misspelledClause(name: string, value: string, writtenAs: SessionSetting['writtenAs']): string | null {
  switch (name) {
    case 'CURRENT_SCHEMA': return writtenAs === 'word' ? null : ORACLE_ERRORS.ORA_02421;
    case 'TIME_ZONE': return writtenAs === 'word' || writtenAs === 'string' ? null : ORACLE_ERRORS.ORA_02248;
    case 'EVENTS': return writtenAs === 'string' ? null : ORACLE_ERRORS.ORA_02246;
    case 'ISOLATION_LEVEL': return ISOLATION_LEVELS.includes(value.toUpperCase()) ? null : ORACLE_ERRORS.ORA_02183;
    case 'CONSTRAINT': case 'CONSTRAINTS': return CONSTRAINT_MODES.includes(value.toUpperCase()) ? null : ORACLE_ERRORS.ORA_00905;
    case 'SQL_TRACE': return /^(?:TRUE|FALSE)$/i.test(value) ? null : ORACLE_ERRORS.ORA_00922;
    default: return null;
  }
}

function valueFault(setting: SessionSetting): OracleError | null {
  const { name, value, valueOffset } = setting;
  if (valueOffset === undefined) return null;
  const type = name.startsWith('NLS_') ? 0 : paramType('', name.toLowerCase());
  if (setting.equalSign === false && name !== 'EVENTS') {
    return oracleFailureAt(valueOffset, name === 'SQL_TRACE' && value === undefined ? ORACLE_ERRORS.ORA_00922 : ORACLE_ERRORS.ORA_00927);
  }
  if (value === undefined) return oracleFailureAt(valueOffset, missingValue(name, type));
  const refusal = SESSION_CLAUSES.has(name)
    ? misspelledClause(name, value, setting.writtenAs)
    : misspelledParameterValue(type, value, setting.writtenAs);
  return refusal === null ? null : oracleFailureAt(valueOffset, refusal);
}

export function requireWellFormedSettings(statement: AlterSessionStatement, known: KnownParameter): readonly SessionSetting[] {
  const settings = statement.settings ?? [];
  for (const setting of settings) {
    const fault = nameFault(setting, known) ?? valueFault(setting);
    if (fault !== null) throw fault;
  }
  return settings;
}

const TRACE_SIZE = /^(?:UNLIMITED|\d+[KMG]?)$/i;
const FORBIDDEN_IN_FILE_NAME = /["*/:<>?\\|]/;
const LONGEST_TRACE_IDENTIFIER = 39;
const COMMIT_MODES: ReadonlyMap<string, readonly string[]> = new Map([
  ['COMMIT_WAIT', ['WAIT', 'NOWAIT', 'FORCE_WAIT']], ['COMMIT_LOGGING', ['IMMEDIATE', 'BATCH']],
]);

export function requireAcceptableSessionValue(name: string, value: string): void {
  const refuse = (detail: string, ...values: string[]): never => { throw oracleFailure([ORACLE_ERRORS.ORA_02097, oracleFailure(detail, ...values).message].join('\n')); };
  if (name === 'MAX_DUMP_FILE_SIZE' && !TRACE_SIZE.test(value)) refuse(ORACLE_ERRORS.ORA_04017, value.toUpperCase(), String(value.length), name);
  if (name === 'TRACEFILE_IDENTIFIER') {
    if (value === '.' || FORBIDDEN_IN_FILE_NAME.test(value)) refuse(ORACLE_ERRORS.ORA_48934);
    if (value.length > LONGEST_TRACE_IDENTIFIER) refuse(ORACLE_ERRORS.ORA_48912);
  }
  const modes = COMMIT_MODES.get(name);
  if (modes !== undefined && !modes.includes(value.toUpperCase())) refuse(ORACLE_ERRORS.ORA_43751, '', name.toLowerCase());
}
