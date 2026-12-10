import type { RmanError } from './RmanError';
import { RMAN_VERB_KEYWORDS } from './verbKeywords';
import {
  RMAN_ERRORS, RMAN_LIST_KEYWORDS, RMAN_SCRIPT_BODY_KEYWORDS, RMAN_TOP_LEVEL_KEYWORDS, rmanFailure, rmanMessage, rmanStack,
} from './RmanMessages';

const REFUSED_SINGLE: ReadonlySet<string> = new Set(['PRINT', 'EXIT', 'QUIT', 'CONNECT', 'REGISTER', 'UNREGISTER', 'IMPORT', 'SPOOL', 'LIST', 'RUN']);
const REFUSED_PAIRS: ReadonlySet<string> = new Set(['DROP CATALOG', 'CREATE CATALOG']);

export interface RefusedStatement {
  readonly found: string;
  readonly index: number;
}

export function topLevelSyntaxError(found: string): RmanError {
  return rmanFailure(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, RMAN_TOP_LEVEL_KEYWORDS);
}

export function listSyntaxError(found: string, column: number): RmanError {
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, RMAN_LIST_KEYWORDS),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, column),
  );
}

export function scriptBodySyntaxError(found: string, line: number, column: number): RmanError {
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, RMAN_SCRIPT_BODY_KEYWORDS),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, line, column),
  );
}

export function firstRefusedStatement(text: string): RefusedStatement | null {
  let start = 0;
  let quote: string | null = null;
  for (let i = 0; i <= text.length; i++) {
    const ch = text[i];
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch !== ';' && i !== text.length) continue;
    const statement = text.slice(start, i);
    const lead = statement.length - statement.trimStart().length;
    const words = statement.trim().split(/\s+/);
    const pair = `${words[0] ?? ''} ${words[1] ?? ''}`.toUpperCase();
    if (REFUSED_PAIRS.has(pair)) return { found: pair.toLowerCase(), index: start + lead };
    if (REFUSED_SINGLE.has((words[0] ?? '').toUpperCase())) return { found: words[0].toLowerCase(), index: start + lead };
    start = i + 1;
  }
  return null;
}

export const REPORT_NEED_BACKUP_KEYWORDS = 'application, database, database root, datafile, days, device, incremental, of, pluggable, recovery, redundancy, tablespace, tag, using, with, ;';
const REPORT_NEED_BACKUP_AFTER_SCOPE = 'device, of, tag, using, with, comma, ;';

const VERBS_BEYOND_THE_LISTED_ONES = 'replace, report, reset, restore, resync, revoke, rollback, run, select, send, set, setlimit, show, shutdown, spool, sql, startup, switch, transport, truncate, unregister, update, upgrade, validate, with, summary, verbose, by, file, of';

const KNOWN_KEYWORDS: ReadonlySet<string> = new Set(
  [VERBS_BEYOND_THE_LISTED_ONES, REPORT_NEED_BACKUP_KEYWORDS, REPORT_NEED_BACKUP_AFTER_SCOPE, 'need, backup, window, using, with', RMAN_TOP_LEVEL_KEYWORDS, RMAN_LIST_KEYWORDS, ...Object.values(RMAN_VERB_KEYWORDS)]
    .flatMap(list => list.split(',').map(word => word.trim().toLowerCase()))
    .filter(word => word !== ''));

function identifierError(found: string, list: string, column: number, bad?: string): RmanError {
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, list),
    ...(bad === undefined ? [] : [rmanMessage(RMAN_ERRORS.RMAN_01008_BAD_IDENTIFIER, bad)]),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, column),
  );
}

export function unknownWordSyntaxError(statement: string): RmanError | null {
  const words = statement.trim().split(/\s+/);
  const first = words[0] ?? '';
  const verb = first.toUpperCase();
  if (!KNOWN_KEYWORDS.has(first.toLowerCase()) || !(VERBS_BEYOND_THE_LISTED_ONES.split(', ').concat(RMAN_TOP_LEVEL_KEYWORDS.split(', '))).includes(first.toLowerCase())) {
    const known = KNOWN_KEYWORDS.has(first.toLowerCase());
    return identifierError(known ? first.toLowerCase() : 'identifier', RMAN_TOP_LEVEL_KEYWORDS, statement.indexOf(first) + 1, known ? undefined : first);
  }
  const list = verb === 'LIST' ? RMAN_LIST_KEYWORDS : RMAN_VERB_KEYWORDS[verb];
  const second = words[1];
  if (list === undefined || second === undefined || KNOWN_KEYWORDS.has(second.toLowerCase()) || !/^[A-Za-z_][\w$#]*$/.test(second)) return null;
  return identifierError('identifier', list, statement.indexOf(second, first.length) + 1, second);
}

const LIST_BACKUP_FILTER_KEYWORDS = 'backed, completed, device, for, guid, like, recoverable, tag, ;';

export function listBackupClauseOrderError(statement: string): RmanError | null {
  const afterFilter = /^LIST\s+BACKUP\b.*?\b(?:TAG\s+'[^']*'|COMPLETED\s+(?:BEFORE|AFTER)\s+'[^']*')\s+(SUMMARY|VERBOSE)\b/i.exec(statement);
  if (afterFilter !== null) {
    const word = afterFilter[1];
    return identifierError(word.toLowerCase(), LIST_BACKUP_FILTER_KEYWORDS, afterFilter[0].length - word.length + 1);
  }
  const afterSummary = /^LIST\s+BACKUP\s+(?:SUMMARY|VERBOSE)\s+(OF|BY)\b/i.exec(statement);
  if (afterSummary !== null) {
    const word = afterSummary[1];
    return identifierError(word.toLowerCase(), LIST_BACKUP_FILTER_KEYWORDS, afterSummary[0].length - word.length + 1);
  }
  return null;
}

export function reportNeedBackupSyntaxError(statement: string, clauseStart: number): RmanError {
  const afterScope = /^(?:TABLESPACE\s+[\w$#]+(?:\s*,\s*[\w$#]+)*|DATAFILE\s+\d+(?:\s*,\s*\d+)*)\s+(\S+)/i.exec(statement.slice(clauseStart));
  if (afterScope !== null) {
    const word = afterScope[1];
    const known = KNOWN_KEYWORDS.has(word.toLowerCase());
    return identifierError(known ? word.toLowerCase() : 'identifier', REPORT_NEED_BACKUP_AFTER_SCOPE, clauseStart + afterScope[0].length - word.length + 1, known ? undefined : word);
  }
  const word = statement.slice(clauseStart).trim().split(/\s+/)[0] ?? '';
  const known = KNOWN_KEYWORDS.has(word.toLowerCase());
  return identifierError(known ? word.toLowerCase() : 'identifier', REPORT_NEED_BACKUP_KEYWORDS, clauseStart + 1, known ? undefined : word);
}
