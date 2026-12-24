const RMAN_OWN_FORMS = /^(?:(?:CREATE|DROP|UPGRADE)\s+(?:VIRTUAL\s+(?:PRIVATE\s+)?)?CATALOG|DROP\s+DATABASE|(?:CREATE|REPLACE)(?:\s+OR\s+REPLACE)?\s+(?:GLOBAL\s+)?SCRIPT|GRANT\s+(?:CATALOG|REGISTER)|REVOKE\s+(?:CATALOG|REGISTER|ALL\s+PRIVILEGES\s+FROM))(?![\w$#])/i;
const SQL_OPENING = /^(?:ALTER|ANALYZE|ASSOCIATE\s+STATISTICS|AUDIT|CALL|COMMENT|COMMIT|CREATE|DELETE\s+FROM|DISASSOCIATE\s+STATISTICS|DROP|EXPLAIN\s+PLAN|FLASHBACK\s+TABLE|GRANT|INSERT|LOCK|MERGE|NOAUDIT|PURGE|RENAME|REVOKE|ROLLBACK|SAVEPOINT|SELECT|SET\s+(?:ROLE|CONSTRAINTS?|TRANSACTION)|TRUNCATE|UPDATE)(?![\w$#])/i;
const PLSQL_OPENING = /^\s*(?:BEGIN|DECLARE)(?![\w$#])/i;
const DESCRIBE_OPENING = /^DESC(?:RIBE)?(?![\w$#])/i;

export function isPlsqlBlock(text: string): boolean {
  return PLSQL_OPENING.test(text);
}

export function isDescribe(text: string): boolean {
  return DESCRIBE_OPENING.test(text.trim());
}

export function isSqlStatement(text: string): boolean {
  const statement = text.trim();
  return isPlsqlBlock(statement) || (SQL_OPENING.test(statement) && !RMAN_OWN_FORMS.test(statement));
}

export function isQuery(text: string): boolean {
  return /^\s*SELECT(?![\w$#])/i.test(text);
}

export function endsWithItsLine(line: string): boolean {
  return closesPlsqlBlock(line) || ((isDescribe(line) || /^\s*SET\s+ECHO(?![\w$#])/i.test(line)) && !line.trimEnd().endsWith(';'));
}

export function closesPlsqlBlock(line: string): boolean {
  return /^\/\s*$/.test(line);
}
