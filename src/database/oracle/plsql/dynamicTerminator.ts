import { ORACLE_ERRORS } from '../OracleConfig';
import { OracleLexer } from '../OracleLexer';
import { OracleParser } from '../OracleParser';

const PLSQL_UNIT = /^\s*(?:begin|declare|<<|create\s+(?:or\s+replace\s+)?(?:(?:non)?editionable\s+)?(?:procedure|function|package|trigger|type|library)\b)/i;

const REFUSALS: readonly (readonly [RegExp, string])[] = [
  [/^alter\s+(?:table|index)\b[\s\S]*\brename\s+to\s+\S+$/i, ORACLE_ERRORS.ORA_14047],
  [/^alter\s+table\s+\S+\s+(?:add|modify)\b/i, ORACLE_ERRORS.ORA_01735],
  [/^alter\s+index\b/i, ORACLE_ERRORS.ORA_02243],
  [/^create\s+(?:unique\s+|bitmap\s+)?index\b/i, ORACLE_ERRORS.ORA_02158],
  [/^create\s+(?:global\s+temporary\s+)?table\b(?![\s\S]*\bas\s+(?:select|with)\b)/i, ORACLE_ERRORS.ORA_00922],
  [/^(?:create|alter)\s+(?:user|role)\b/i, ORACLE_ERRORS.ORA_00922],
  [/^alter\s+(?:session|system)\s+set\b/i, ORACLE_ERRORS.ORA_00922],
  [/^drop\s+(?:user|role)\b/i, ORACLE_ERRORS.ORA_00921],
  [/^create\s+(?:or\s+replace\s+)?directory\b/i, ORACLE_ERRORS.ORA_00901],
  [/^truncate\b/i, ORACLE_ERRORS.ORA_03291],
  [/^analyze\b/i, ORACLE_ERRORS.ORA_00905],
  [/^commit\b/i, ORACLE_ERRORS.ORA_02185],
  [/^rollback\b/i, ORACLE_ERRORS.ORA_02181],
];

const OUTSIDE_THE_SQL_PARSER = /^(?:call\b|drop\s+(?:procedure|function|package|trigger|type|library)\b)/i;

function parses(statement: string): boolean {
  try {
    new OracleParser().parse(new OracleLexer().tokenize(statement));
    return true;
  } catch {
    return false;
  }
}

export function terminatorRefusal(dynamicStatement: string): string | null {
  if (!/;\s*$/.test(dynamicStatement) || PLSQL_UNIT.test(dynamicStatement)) return null;
  const statement = dynamicStatement.replace(/[;\s]+$/, '').trim();
  if (!OUTSIDE_THE_SQL_PARSER.test(statement) && !parses(statement)) return null;
  return REFUSALS.find(([form]) => form.test(statement))?.[1] ?? ORACLE_ERRORS.ORA_00933;
}
