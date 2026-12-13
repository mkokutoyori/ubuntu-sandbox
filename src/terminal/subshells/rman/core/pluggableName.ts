import type { RmanError } from './RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStack } from './RmanMessages';
import { formatFailureTime } from './pureUtils';

const PLUGGABLE_NAME = /^(?:(RESTORE)|(RECOVER)(?:\s+COPY\s+OF)?|(VALIDATE)(?:\s+CHECK\s+LOGICAL|\s+COPY\s+OF)?|(LIST)\s+(?:BACKUP|COPY)\s+OF|(CROSSCHECK)\s+(?:BACKUP|COPY)\s+OF|(DELETE)\s+(?:BACKUP|COPY)\s+OF|(REPORT)\s+UNRECOVERABLE)\s+DATABASE\s+([A-Za-z_][\w$#]*)$/i;

const NOT_A_NAME: ReadonlySet<string> = new Set(['root', 'preview', 'validate', 'until', 'from', 'skip', 'noredo', 'delete', 'force', 'check', 'device', 'tag', 'like', 'summary', 'verbose', 'recoverable', 'completed', 'backed', 'for', 'guid', 'by']);

export function pluggableNameOf(statement: string): { readonly verb: string; readonly name: string } | null {
  const match = PLUGGABLE_NAME.exec(statement.trim().replace(/;$/, '').trim());
  if (match === null || NOT_A_NAME.has(match[8].toLowerCase())) return null;
  return { verb: (match.slice(1, 8).find(group => group !== undefined) ?? '').toLowerCase(), name: match[8].toUpperCase() };
}

export function pluggableNameError(verb: string, name: string, at: Date): RmanError {
  return rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, formatFailureTime(at)), rmanMessage(RMAN_ERRORS.RMAN_06813, name));
}
