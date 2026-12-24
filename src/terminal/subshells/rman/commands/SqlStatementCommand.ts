import { describedColumnsTable } from '@/database/oracle/commands/DescribeObject';
import { identifierNamed, objectNameParts } from '@/database/oracle/commands/SqlPlusObjectName';
import { SYS_PACKAGE_NAMES } from '@/database/oracle/naming/SysPackages';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '@/database/oracle/OracleConfig';
import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStackAfter } from '../core/RmanMessages';
import { DEFAULT_NUMBER_WIDTH, queryReport } from '../core/queryReport';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { isPlsqlBlock } from '../core/sqlStatement';
import type { IRmanCommand, RmanCommandContext } from './types';

const UNKNOWN_OBJECT = 4043;
const LINE_WIDTH = 80;
const CALL_STACK_ERROR = 6512;
const PLSQL_COMPILATION_ERROR = 6550;
const USER_ERRORS = { first: 20000, last: 20999 };

function failure(command: string, ctx: RmanCommandContext, preamble: string[], ...cause: readonly string[]): RmanError {
  return rmanStackAfter(preamble, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, command, formatFailureTime(rmanWall(ctx.ctx))), ...cause);
}

function isSuppliedPackage(objectName: string): boolean {
  const names = objectNameParts(objectName).map(identifierNamed);
  return SYS_PACKAGE_NAMES.has(names[names.length - 1]) && (names.length === 1 || names[0] === 'SYS');
}

const quotedName = (objectName: string): string => objectNameParts(objectName).map(part => `"${identifierNamed(part)}"`).join('.');

function namedByRman(line: string): string {
  const code = oracleErrorCode(line);
  if (code < USER_ERRORS.first || code > USER_ERRORS.last) return line;
  return Object.entries(RMAN_ERRORS).find(([name]) => name === `RMAN_${code}`)?.[1] ?? line;
}

function tracedBlock(block: string): string[] {
  const [first, ...rest] = block.trimStart().replace(/^(\w+)[ \t]?/, '$1 ').split('\n');
  return ['', `DBGSQL:     TARGET> ${first}`, ...rest.map(line => `DBGSQL:     ${line}`), 'DBGSQL:     ', `DBGSQL:        sqlcode = ${PLSQL_COMPILATION_ERROR}`];
}

export class SqlStatementCommand implements IRmanCommand<string[]> {
  readonly name = 'SQL_STATEMENT';

  execute([statement = '']: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const outcome = ctx.ctx.reportSqlStatement?.(statement.replace(/^[a-z]+/i, verb => verb.toLowerCase())) ?? { ok: false as const, error: ORACLE_ERRORS.ORA_01034 };
    if (outcome.ok === true) return ok(outcome.columns === null ? ['Statement processed'] : queryReport(outcome.columns, ctx.setNumberWidth?.value ?? DEFAULT_NUMBER_WIDTH));
    const cause = outcome.error.split('\n').filter(line => oracleErrorCode(line) !== CALL_STACK_ERROR && oracleErrorCode(line) !== USER_ERRORS.first).map(namedByRman);
    const compiled = oracleErrorCode(outcome.error) !== PLSQL_COMPILATION_ERROR;
    return err(failure('sql statement', ctx, compiled || !isPlsqlBlock(statement) ? [] : tracedBlock(statement), ...cause));
  }
}

export class DescribeCommand implements IRmanCommand<string[]> {
  readonly name = 'DESCRIBE';

  execute([objectName = '']: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const refused = (error: string): Result<string[], RmanError> => err(failure('DESCRIBE', ctx, [], error));
    const outcome = ctx.ctx.describeObject?.(objectName);
    if (outcome === undefined) return refused(ORACLE_ERRORS.ORA_01034);
    if (outcome.ok === false) return refused(outcome.error);
    const { described } = outcome;
    if (described.kind === 'missing' && isSuppliedPackage(objectName)) return refused(RMAN_ERRORS.RMAN_06897);
    if (described.kind === 'missing') return refused(oracleErrorCode(described.error) === UNKNOWN_OBJECT ? oracleError(ORACLE_ERRORS.ORA_04043, quotedName(objectName)) : described.error);
    if (described.kind !== 'columns') return refused(RMAN_ERRORS.RMAN_06897);
    const [names, dashes, ...rows] = describedColumnsTable(described.columns, LINE_WIDTH);
    return ok([names, dashes, ...rows.map(row => row.padEnd(LINE_WIDTH))]);
  }
}
