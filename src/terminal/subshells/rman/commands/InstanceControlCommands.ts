import type { IRmanCommand, RmanCommandContext } from './types';
import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import { RMAN_CONNECTED_NOT_STARTED, RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, rmanMessage, rmanStack, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';

function delegate(
  ctx: RmanCommandContext,
  statement: string,
): Result<string[], RmanError> {
  const outcome = ctx.ctx.runSqlStatement?.(statement);
  if (!outcome) {
    return ok([
      ...RMAN_ERROR_STACK_HEADER,
      RMAN_ERRORS.RMAN_03002_COMPILATION,
      rmanMessage(RMAN_ERRORS.RMAN_06403_SQL_UNAVAILABLE, statement),
    ]);
  }
  if (outcome.ok === false) {
    return ok([
      ...RMAN_ERROR_STACK_HEADER,
      RMAN_ERRORS.RMAN_03002_COMPILATION,
      outcome.error,
    ]);
  }
  return ok(outcome.lines.filter(Boolean));
}

const SGA_LINE_WIDTH = 38;

function sgaLine(line: string): string {
  const parsed = /^(.*?)\s+(\d+)\s+bytes\s*$/i.exec(line.trim());
  if (parsed === null) return line;
  const [, label, digits] = parsed;
  return `${label}${digits.padStart(SGA_LINE_WIDTH - label.length)} bytes`;
}

function oracleErrors(lines: readonly string[]): string[] {
  return lines.filter(l => /^ORA-\d/.test(l));
}

const SHUTDOWN_STAGES: Readonly<Record<string, readonly string[]>> = {
  OPEN: ['database closed', 'database dismounted', 'Oracle instance shut down'],
  MOUNT: ['database dismounted', 'Oracle instance shut down'],
  NOMOUNT: ['Oracle instance shut down'],
};

export class ShutdownCommand implements IRmanCommand<string[]> {
  readonly name = 'SHUTDOWN';
  execute(args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const mode = (args[0] ?? 'NORMAL').toUpperCase();
    const state = ctx.ctx.getInstanceState?.() ?? 'OPEN';
    if (state === 'SHUTDOWN') return ok([ORACLE_ERRORS.ORA_01034]);
    const done = delegate(ctx, `SHUTDOWN ${mode}`);
    if (done.ok === false) return done;
    if (done.value.some(l => l.startsWith('RMAN-'))) return done;
    if (ctx.ctx.getInstanceState?.() !== 'SHUTDOWN') {
      const failures = oracleErrors(done.value);
      return ok(failures.length > 0 ? failures : done.value);
    }
    return ok([...(mode === 'ABORT' ? SHUTDOWN_STAGES.NOMOUNT : SHUTDOWN_STAGES[state])]);
  }
}

const WITHOUT_PARAMETER_FILE = 'starting Oracle instance without parameter file for retrieval of spfile';
const SGA_LINE = /Total System Global Area|Fixed Size|Variable Size|Database Buffers|Redo Buffers/i;

export function sgaBlock(report: readonly string[]): string[] {
  const sga = report.filter(line => SGA_LINE.test(line)).map(sgaLine);
  return sga.length === 0 ? [] : ['', sga[0], '', ...sga.slice(1)];
}

export class StartupCommand implements IRmanCommand<string[]> {
  readonly name = 'STARTUP';
  execute(args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const mode = (args[0] ?? '').split(/('[^']*')/).map(part => (part.startsWith("'") ? part : part.toUpperCase())).join('').replace(/\bDBA\b/, 'RESTRICT').trim().replace(/\s+/g, ' ');
    const forced = mode.startsWith('FORCE');
    const stateOf = (): string => ctx.ctx.getInstanceState?.() ?? 'SHUTDOWN';
    const before = stateOf();
    const wanted = /\bNOMOUNT\b/.test(mode) ? 'NOMOUNT' : /\bMOUNT\b/.test(mode) ? 'MOUNT' : 'OPEN';
    if (before !== 'SHUTDOWN' && !forced) return this.carryOn(before, wanted, ctx);
    const done = delegate(ctx, mode ? `STARTUP ${mode}` : 'STARTUP');
    if (done.ok === false) return done;
    if (done.value.some(l => l.startsWith('RMAN-'))) return done;
    const failures = oracleErrors(done.value);
    const connected = before === 'SHUTDOWN' && !forced && !ctx.connection?.announcedNotStarted ? [RMAN_CONNECTED_NOT_STARTED] : [];
    if (ctx.connection !== undefined) ctx.connection.announcedNotStarted = false;
    if (stateOf() === 'SHUTDOWN' && done.value.some(line => line.startsWith('LRM-00109')) && !/\bPFILE\b/.test(mode)) {
      return this.startWithoutParameterFile([...connected, ...done.value.map((line, index) => (index === 0 ? `startup failed: ${line}` : line)), '', WITHOUT_PARAMETER_FILE], wanted, ctx);
    }
    const lines = stateOf() === 'SHUTDOWN' ? [] : [...connected, 'Oracle instance started', ...stagesReached('NOMOUNT', stateOf())];
    if (failures.length > 0) return this.refused(lines, failures, ctx);
    return ok([...lines, ...(stateOf() === 'SHUTDOWN' ? [] : sgaBlock(done.value))]);
  }

  private carryOn(from: string, wanted: string, ctx: RmanCommandContext): Result<string[], RmanError> {
    const failures: string[] = [];
    for (const [state, statement] of [['NOMOUNT', 'ALTER DATABASE MOUNT'], ['MOUNT', 'ALTER DATABASE OPEN']]) {
      if (failures.length > 0 || ctx.ctx.getInstanceState?.() !== state || (state === 'NOMOUNT' && wanted === 'NOMOUNT') || (state === 'MOUNT' && wanted !== 'OPEN')) continue;
      const outcome = ctx.ctx.runSqlStatement?.(statement);
      if (outcome?.ok === false) failures.push(...outcome.error.split('\n'));
    }
    const lines = ['database is already started', ...stagesReached(from, ctx.ctx.getInstanceState?.() ?? from)];
    return failures.length > 0 ? this.refused(lines, failures, ctx) : ok(lines);
  }

  private startWithoutParameterFile(lines: readonly string[], wanted: string, ctx: RmanCommandContext): Result<string[], RmanError> {
    const report = ctx.ctx.startupWithoutParameterFile?.(wanted === 'OPEN' ? undefined : wanted as 'NOMOUNT' | 'MOUNT') ?? [];
    const failures = oracleErrors(report);
    const shown = [...lines, 'Oracle instance started'];
    return failures.length > 0 ? this.refused(shown, failures, ctx) : ok([...shown, ...sgaBlock(report)]);
  }

  private refused(lines: readonly string[], failures: readonly string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    return err(rmanStackAfter([...lines], rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'startup', formatFailureTime(rmanWall(ctx.ctx))), ...failures));
  }
}

function stagesReached(from: string, to: string): string[] {
  const reached = [];
  if (from === 'NOMOUNT' && (to === 'MOUNT' || to === 'OPEN')) reached.push('database mounted');
  if (from !== 'OPEN' && to === 'OPEN') reached.push('database opened');
  return reached;
}

export class AlterStatementCommand implements IRmanCommand<string[]> {
  readonly name = 'ALTER';
  execute(args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const statement = args[0] ?? '';
    const outcome = ctx.ctx.runSqlStatement?.(statement);
    const failed = outcome?.ok === false ? outcome.error : (outcome?.lines ?? []).find(line => /^ORA-\d/.test(line));
    if (failed === undefined) return ok(['Statement processed']);
    const code = /^ORA-(\d+)/.exec(failed)?.[1];
    return err(rmanStack(
      rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'sql statement', formatFailureTime(rmanWall(ctx.ctx))),
      failed,
      ...(code === undefined ? [] : [`Help: https://docs.oracle.com/error-help/db/ora-${code}/`]),
    ));
  }
}
