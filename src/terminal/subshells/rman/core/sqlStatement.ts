import type { RmanError } from './RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStack } from './RmanMessages';

const SQL_OPENING = /^(?:SELECT|INSERT|UPDATE|MERGE|TRUNCATE|COMMIT|ROLLBACK|SAVEPOINT|LOCK|CALL|COMMENT|RENAME|PURGE|ANALYZE|AUDIT|NOAUDIT|EXPLAIN\s+PLAN|(?:DIS)?ASSOCIATE\s+STATISTICS|DELETE\s+FROM|FLASHBACK\s+TABLE|SET\s+(?:CONSTRAINTS?|ROLE|TRANSACTION)|(?:GRANT|REVOKE)(?!\s+(?:CATALOG|REGISTER))|CREATE(?=\s+\S)(?!\s+(?:VIRTUAL\s+)?CATALOG|\s+(?:OR\s+REPLACE\s+)?(?:GLOBAL|SCRIPT))|DROP(?=\s+\S)(?!\s+(?:CATALOG|DATABASE)))(?![\w$#])/i;
const PLSQL_OPENING = /^(?:BEGIN|DECLARE)(?![\w$#])/i;
const DESCRIBE_OPENING = /^DESC(?:RIBE)?(?![\w$#])(?!\s+CATALOG\b)/i;
const DESCRIBED_NAME = `(?:"[^"]+"|[A-Za-z_][\\w$#]*)`;
const DESCRIBE_STATEMENT = new RegExp(`^DESC(?:RIBE)?\\s+(${DESCRIBED_NAME}(?:\\.${DESCRIBED_NAME})?(?:@[\\w.$#]+)?)`, 'i');
const OBJECT_NAME_KINDS = 'double-quoted-string, identifier, single-quoted-string';
const AFTER_OBJECT_NAME = 'newline, @, dot, ;';

export const PLSQL_TERMINATOR = '/';

export type SqlOpening = 'statement' | 'block';

export function sqlOpeningOf(text: string): SqlOpening | null {
  const typed = text.trimStart();
  if (PLSQL_OPENING.test(typed)) return 'block';
  return SQL_OPENING.test(typed) ? 'statement' : null;
}

export function isDescribeStatement(text: string): boolean {
  return DESCRIBE_OPENING.test(text.trimStart());
}

export function isDatabaseStatement(text: string): boolean {
  return sqlOpeningOf(text) !== null || isDescribeStatement(text);
}

export function databaseStatementText(text: string): string {
  const typed = text.trim();
  return sqlOpeningOf(typed) === 'block' || !typed.endsWith(';') ? typed : typed.slice(0, -1).trimEnd();
}

export function describedObjectName(statement: string): string | null {
  return DESCRIBE_STATEMENT.exec(statement.trim())?.[1] ?? null;
}

export function describeSyntaxError(statement: string): RmanError | null {
  if (!isDescribeStatement(statement)) return null;
  const text = databaseStatementText(statement);
  const named = DESCRIBE_STATEMENT.exec(text);
  const start = named === null ? /^\S+\s*/.exec(text)![0].length : named[0].length + /^\s*/.exec(text.slice(named[0].length))![0].length;
  const word = /^\S+/.exec(text.slice(start))?.[0];
  if (named !== null && word === undefined) return null;
  const list = named === null ? OBJECT_NAME_KINDS : AFTER_OBJECT_NAME;
  return rmanStack(
    RMAN_ERRORS.RMAN_00558,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, word === undefined ? ';' : 'identifier', list),
    ...(word === undefined ? [] : [rmanMessage(RMAN_ERRORS.RMAN_01008_BAD_IDENTIFIER, word)]),
    rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, start + 1),
  );
}
