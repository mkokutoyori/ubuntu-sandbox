import type { IRmanCommand, RmanCommandContext } from './types';
import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import { RMAN_CONNECTED_NOT_STARTED, RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, rmanMessage, rmanStack } from '../core/RmanMessages';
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

export class ShutdownCommand implements IRmanCommand<string[]> {
  readonly name = 'SHUTDOWN';
  execute(args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const mode = (args[0] ?? 'NORMAL').toUpperCase();
    if (ctx.ctx.getInstanceState?.() === 'SHUTDOWN') return ok([ORACLE_ERRORS.ORA_01034]);
    const done = delegate(ctx, `SHUTDOWN ${mode}`);
    if (done.ok === false) return done;
    if (done.value.some(l => l.startsWith('RMAN-'))) return done;
    if (ctx.ctx.getInstanceState?.() !== 'SHUTDOWN') {
      const failures = oracleErrors(done.value);
      return ok(failures.length > 0 ? failures : done.value);
    }
    if (mode === 'ABORT') return ok(['Oracle instance shut down']);
    return ok(['database closed', 'database dismounted', 'Oracle instance shut down']);
  }
}

export class StartupCommand implements IRmanCommand<string[]> {
  readonly name = 'STARTUP';
  execute(args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const mode = (args[0] ?? '').toUpperCase();
    const wasDown = (ctx.ctx.getInstanceState?.() ?? 'SHUTDOWN') === 'SHUTDOWN';
    if (!wasDown && mode !== 'FORCE') return ok(['database is already started']);
    const done = delegate(ctx, mode ? `STARTUP ${mode}` : 'STARTUP');
    if (done.ok === false) return done;
    if (done.value.some(l => l.startsWith('RMAN-'))) return done;
    const sga = done.value.filter(l =>
      /Total System Global Area|Fixed Size|Variable Size|Database Buffers|Redo Buffers/i.test(l)).map(sgaLine);
    const reached = ctx.ctx.getInstanceState?.() ?? 'SHUTDOWN';
    const lines = reached === 'SHUTDOWN' ? [] : [...(wasDown && mode !== 'FORCE' ? [RMAN_CONNECTED_NOT_STARTED] : []), 'Oracle instance started'];
    if (reached === 'MOUNT' || reached === 'OPEN') lines.push('database mounted');
    if (reached === 'OPEN') lines.push('database opened');
    if (reached !== 'SHUTDOWN' && sga.length > 0) lines.push('', sga[0], '', ...sga.slice(1));
    return ok([...lines, ...oracleErrors(done.value)]);
  }
}

export class AlterDatabaseMountCommand implements IRmanCommand<string[]> {
  readonly name = 'ALTER DATABASE MOUNT';
  execute(_args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const done = delegate(ctx, 'ALTER DATABASE MOUNT');
    if (done.ok === false) return done;
    if (done.value.some(l => l.startsWith('RMAN-'))) return done;
    const failed = done.value.find(l => /^ORA-/.test(l));
    return ok(failed ? ['Statement processed', failed] : ['Statement processed']);
  }
}

export class AlterDatabaseOpenCommand implements IRmanCommand<string[]> {
  readonly name = 'ALTER DATABASE OPEN';
  execute(args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const resetlogs = (args[0] ?? '').toUpperCase() === 'RESETLOGS';
    const done = delegate(ctx, resetlogs ? 'ALTER DATABASE OPEN RESETLOGS' : 'ALTER DATABASE OPEN');
    if (done.ok === false) return done;
    if (done.value.some(l => l.startsWith('RMAN-'))) return done;
    const failed = done.value.find(l => /^ORA-/.test(l));
    if (failed) return ok(['Statement processed', failed]);
    const lines = ['Statement processed'];
    if (resetlogs) lines.push('database opened', 'new database incarnation registered');
    return ok(lines);
  }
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
