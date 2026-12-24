import type { RmanError } from './RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStack, rmanStackAfter } from './RmanMessages';
import { isDescribe, isSqlStatement } from './sqlStatement';
import { formatFailureTime, formatOracleDate } from './pureUtils';

const ANNOUNCING_VERBS: ReadonlySet<string> = new Set(['backup', 'restore', 'recover', 'validate']);

function failedCommand(statement: string): string {
  const text = statement.trim().replace(/;$/, '').trim();
  const block = /^RUN\s*\{\s*(.*?)\s*;?\s*\}$/i.exec(text);
  if (block !== null) return failedCommand(block[1].split(';')[0]);
  const words = text.split(/\s+/);
  const first = (words[0] ?? '').toLowerCase();
  if (first === 'change') return (words[words.length - 1] ?? first).toLowerCase();
  if (isSqlStatement(text)) return 'sql statement';
  if (isDescribe(text)) return 'DESCRIBE';
  return first;
}

const CHANNEL_OPENING_VERBS: ReadonlySet<string> = new Set(['crosscheck', 'restore', 'recover', 'validate']);

export function databaseNotCatalogedError(statement: string, at: Date, dbName: string, cause: readonly string[]): RmanError {
  const words = statement.trim().toLowerCase().split(/\s+/);
  const command = words[0] === 'switch' ? 'switch to copy' : failedCommand(statement);
  if (words[0] === 'reset') return rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03009_COMMAND, 'reset database', formatFailureTime(at)), RMAN_ERRORS.RMAN_20001);
  const preamble = ANNOUNCING_VERBS.has(command) ? [`Starting ${command} at ${formatOracleDate(at)}`]
    : command === 'show' ? [`RMAN configuration parameters for database with db_unique_name ${dbName} are:`] : [];
  return rmanStackAfter(preamble, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, command, formatFailureTime(at)),
    ...(CHANNEL_OPENING_VERBS.has(command) ? [RMAN_ERRORS.RMAN_12010] : []), ...(command === 'backup' ? [RMAN_ERRORS.RMAN_03014] : []), ...cause);
}

export function notConnectedToTargetError(statement: string, at: Date): RmanError {
  const command = failedCommand(statement);
  const failure = rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, command, formatFailureTime(at));
  const tail = command === 'crosscheck' ? [RMAN_ERRORS.RMAN_12010] : [];
  const stack = [failure, ...tail, RMAN_ERRORS.RMAN_06171_TARGET];
  if (/^SET\s+COMMAND\s+ID\b/i.test(statement.trim())) return rmanStackAfter(['executing command: SET COMMAND ID'], ...stack);
  return ANNOUNCING_VERBS.has(command)
    ? rmanStackAfter([`Starting ${command} at ${formatOracleDate(at)}`], ...stack)
    : rmanStack(...stack);
}
