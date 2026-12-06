import type { RmanError } from './RmanError';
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
