import type { RmanError } from './RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStack, rmanStackAfter } from './RmanMessages';
import { formatFailureTime, formatOracleDate } from './pureUtils';

const ANNOUNCING_VERBS: ReadonlySet<string> = new Set(['backup', 'restore', 'recover', 'validate']);

function failedCommand(statement: string): string {
  const text = statement.trim().replace(/;$/, '').trim();
  const block = /^RUN\s*\{\s*(.*?)\s*;?\s*\}$/i.exec(text);
  if (block !== null) return failedCommand(block[1].split(';')[0]);
  const words = text.split(/\s+/);
  const first = (words[0] ?? '').toLowerCase();
  if (first === 'change') return (words[words.length - 1] ?? first).toLowerCase();
  if (first === 'alter') return 'sql statement';
  return first;
}

export function notConnectedToTargetError(statement: string, at: Date): RmanError {
  const command = failedCommand(statement);
  const failure = rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, command, formatFailureTime(at));
  const tail = command === 'crosscheck' ? [RMAN_ERRORS.RMAN_12010] : [];
  const stack = [failure, ...tail, RMAN_ERRORS.RMAN_06171_TARGET];
  return ANNOUNCING_VERBS.has(command)
    ? rmanStackAfter([`Starting ${command} at ${formatOracleDate(at)}`], ...stack)
    : rmanStack(...stack);
}
