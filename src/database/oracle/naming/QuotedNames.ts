import type { ResultSet } from '../../engine/executor/ResultSet';

const EXACT_CASE_BASE = 0xe000;
const EXACT_CASE_SPAN = 0x1000;
const EXACT_CASE = /[\uE000-\uEFFF]/;
const EXACT_CASES = /[\uE000-\uEFFF]/g;
const PASSWORD_BEFORE = /\b(?:identified\s+by|replace|values)\s*$/i;
const STATEMENT_WITHOUT_NAMES = /^\s*alter\s+(?:system|session|database)\b/i;
const QUOTED_LITERAL_CLOSERS: Readonly<Record<string, string>> = { '[': ']', '{': '}', '(': ')', '<': '>' };

const keptByUpperCase = (character: string): string => {
  const code = character.charCodeAt(0);
  return code < EXACT_CASE_SPAN && character.toUpperCase() !== character ? String.fromCharCode(EXACT_CASE_BASE + code) : character;
};

export const exactName = (written: string): string => Array.from(written, keptByUpperCase).join('');

export const writtenName = (text: string): string =>
  EXACT_CASE.test(text) ? text.replace(EXACT_CASES, (character) => String.fromCharCode(character.charCodeAt(0) - EXACT_CASE_BASE)) : text;

export const spelledName = (typed: string): string => typed.replace(/"([^"]*)"/g, (_quoted, name: string) => exactName(name));

export const nameArgument = (text: string): string => {
  const typed = text.trim();
  return typed.length > 1 && typed.startsWith('"') && typed.endsWith('"') ? exactName(typed.slice(1, -1)) : typed.toUpperCase();
};

function endOfAlternativeLiteral(sql: string, quote: number): number {
  const opener = sql[quote + 1];
  const end = sql.indexOf(`${QUOTED_LITERAL_CLOSERS[opener] ?? opener}'`, quote + 2);
  return end < 0 ? sql.length : end + 2;
}

function endOfLiteral(sql: string, quote: number): number {
  if (/[^\w$#]n?q$|^n?q$/i.test(sql.slice(Math.max(0, quote - 3), quote))) return endOfAlternativeLiteral(sql, quote);
  const end = sql.indexOf("'", quote + 1);
  return end < 0 ? sql.length : end + 1;
}

const after = (sql: string, closer: string, from: number): number => {
  const end = sql.indexOf(closer, from);
  return end < 0 ? sql.length : end + closer.length;
};

export function withExactNames(sql: string): string {
  if (!sql.includes('"') || STATEMENT_WITHOUT_NAMES.test(sql)) return sql;
  let result = '';
  let kept = 0;
  let at = 0;
  while (at < sql.length) {
    const character = sql[at];
    if (character === "'") at = endOfLiteral(sql, at);
    else if (character === '-' && sql[at + 1] === '-') at = after(sql, '\n', at);
    else if (character === '/' && sql[at + 1] === '*') at = after(sql, '*/', at + 2);
    else if (character === '"') {
      const end = after(sql, '"', at + 1);
      if (!PASSWORD_BEFORE.test(sql.slice(Math.max(0, at - 40), at))) {
        result += sql.slice(kept, at) + exactName(sql.slice(at, end));
        kept = end;
      }
      at = end;
    } else at++;
  }
  return result + sql.slice(kept);
}

export function withWrittenNames(result: ResultSet): ResultSet {
  const written = (value: unknown): unknown => (typeof value === 'string' ? writtenName(value) : value);
  return {
    ...result,
    columns: result.columns.map((column) => ({ ...column, name: writtenName(column.name), ...(column.alias === undefined ? {} : { alias: writtenName(column.alias) }) })),
    rows: result.rows.some((row) => !Object.isFrozen(row) && row.some((value) => typeof value === 'string' && EXACT_CASE.test(value))) ? result.rows.map((row) => row.map(written) as typeof row) : result.rows,
    ...(result.message === undefined ? {} : { message: writtenName(result.message) }),
    ...(result.serverOutputLines === undefined ? {} : { serverOutputLines: result.serverOutputLines.map(writtenName) }),
    ...(result.warnings === undefined ? {} : { warnings: result.warnings.map(writtenName) }),
    ...(result.implicitResults === undefined ? {} : { implicitResults: result.implicitResults.map(withWrittenNames) }),
  };
}
