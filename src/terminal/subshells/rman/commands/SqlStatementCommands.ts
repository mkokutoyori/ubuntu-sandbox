import type { IRmanCommand, RmanCommandContext } from './types';
import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStack, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { queryListing } from '../core/queryListing';
import { describedObjectName, describeSyntaxError, sqlOpeningOf } from '../core/sqlStatement';
import { describedColumnLines } from '@/database/oracle/commands/DescribeLayout';
import { objectNameParts } from '@/database/oracle/commands/SqlPlusObjectName';
import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '@/database/oracle/OracleConfig';

const DESCRIBE_LINESIZE = 80;
const PLSQL_COMPILATION_ERROR = oracleErrorCode(ORACLE_ERRORS.ORA_06550);
const CALL_STACK_LINE = /^ORA-06512: /;

const APPLICATION_ERROR = /^ORA-(20\d{3}): /;
const UNNAMED_APPLICATION_ERROR = '20000';

function asRecoveryManagerError(line: string): string[] {
  const code = APPLICATION_ERROR.exec(line)?.[1];
  if (code === undefined) return [line];
  if (code === UNNAMED_APPLICATION_ERROR) return [];
  return [RMAN_ERRORS[`RMAN_${code}` as keyof typeof RMAN_ERRORS] ?? line];
}

function failedStatement(command: string, ctx: RmanCommandContext, cause: string, preamble: readonly string[] = []): RmanError {
  const lines = [rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, command, formatFailureTime(rmanWall(ctx.ctx))), ...cause.split('\n').filter(line => !CALL_STACK_LINE.test(line)).flatMap(asRecoveryManagerError)];
  return preamble.length === 0 ? rmanStack(...lines) : rmanStackAfter([...preamble], ...lines);
}

function blockFailure(message: string | undefined): string | null {
  const lines = message?.split('\n') ?? [];
  const first = lines.findIndex(line => oracleErrorCode(line) !== 0);
  return first < 0 ? null : lines.slice(first).join('\n');
}

function rejectedBlockTrace(block: string): string[] {
  const [first, ...rest] = block.split('\n');
  return ['', `DBGSQL:     TARGET> ${first}`, ...rest.map(line => `DBGSQL:     ${line}`), 'DBGSQL:     ', `DBGSQL:        sqlcode = ${PLSQL_COMPILATION_ERROR}`];
}

export class SqlStatementCommand implements IRmanCommand<string[]> {
  readonly name = 'SQL STATEMENT';

  execute([statement]: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const outcome = ctx.ctx.fetchSqlStatement?.(statement) ?? { ok: false as const, error: ORACLE_ERRORS.ORA_01034 };
    const failure = outcome.ok === false ? outcome.error : blockFailure(outcome.result.message);
    if (failure !== null) {
      const rejected = sqlOpeningOf(statement) === 'block' && oracleErrorCode(failure) === PLSQL_COMPILATION_ERROR;
      return err(failedStatement('sql statement', ctx, failure, rejected ? rejectedBlockTrace(statement) : []));
    }
    return ok(outcome.ok && outcome.result.isQuery ? queryListing(outcome.result, outcome.formats) : ['Statement processed']);
  }
}

export class DescribeCommand implements IRmanCommand<string[]> {
  readonly name = 'DESCRIBE';

  execute([statement]: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const refused = describeSyntaxError(statement);
    if (refused !== null) return err(refused);
    const name = describedObjectName(statement)!;
    const described = ctx.ctx.describeSqlObject?.(name) ?? { kind: 'missing' as const, error: ORACLE_ERRORS.ORA_01034 };
    if (described.kind === 'columns') {
      const [heading, rule, ...rows] = describedColumnLines(described.columns, DESCRIBE_LINESIZE);
      return ok([heading, rule, ...rows.map(row => row.padEnd(rule.length))]);
    }
    if (described.kind !== 'missing') return err(failedStatement('DESCRIBE', ctx, RMAN_ERRORS.RMAN_06897));
    const missing = oracleErrorCode(described.error) === oracleErrorCode(ORACLE_ERRORS.ORA_04043);
    return err(failedStatement('DESCRIBE', ctx, missing ? oracleError(ORACLE_ERRORS.ORA_04043, quotedName(name)) : described.error));
  }
}

function quotedName(name: string): string {
  return objectNameParts(name).map(part => (part.startsWith('"') ? part : `"${part.toUpperCase()}"`)).join('.');
}
