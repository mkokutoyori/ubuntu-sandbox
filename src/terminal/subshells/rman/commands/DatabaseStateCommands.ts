import { recidOf } from '../catalog/recovery/CatalogedRepository';
import { exchangeWithCopy } from '../core/switchedDatafile';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, rmanDatabaseNotMounted, rmanFailure, rmanInstanceDown, rmanMessage, rmanStack } from '../core/RmanMessages';
import { formatFailureTime, oracleStamp, rmanWall } from '../core/pureUtils';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';

export class SwitchDatafileCommand implements IRmanCommand<string[]> {
  readonly name = 'SWITCH DATAFILE';
  execute(args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, catalog, setNewname } = cmdCtx;
    const failureAt = rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'switch', formatFailureTime(rmanWall(ctx)));
    const target = (args[0] ?? 'ALL').toUpperCase();
    const known = ctx.getDatafiles();
    const wanted = target === 'ALL' ? known.filter(file => setNewname?.has(file.fileNo) === true) : known.filter(file => file.fileNo === Number(target));
    if (target !== 'ALL' && setNewname?.has(Number(target)) !== true) return err(rmanStack(failureAt, rmanMessage(RMAN_ERRORS.RMAN_06039, target)));
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const lines: string[] = [];
    for (const file of wanted) {
      const destination = setNewname?.get(file.fileNo) ?? file.path;
      const copy = snapshot.value.sets.find(set => set.type === 'DATAFILECOPY' && set.pieces[0]?.path === destination && set.datafiles.some(entry => entry.fileNo === file.fileNo));
      if (copy === undefined) return err(rmanStack(failureAt, RMAN_ERRORS.RMAN_20230, rmanMessage(RMAN_ERRORS.RMAN_06015, destination)));
      const renamed = ctx.runSqlStatement?.(`ALTER DATABASE RENAME FILE '${file.path}' TO '${destination}'`);
      if (renamed?.ok === false) return err(rmanFailure(RMAN_ERRORS.RMAN_01009, renamed.error));
      const exchanged = exchangeWithCopy(ctx, catalog, file, copy);
      if (exchanged.ok === false) return exchanged;
      lines.push(`datafile ${file.fileNo} switched to datafile copy`, `input datafile copy RECID=${recidOf(copy.pieces[0])} STAMP=${oracleStamp(ctx, copy.pieces[0].completionTime)} file name=${destination}`);
    }
    return ok(lines);
  }
}

export class ResetDatabaseCommand implements IRmanCommand<string[]> {
  readonly name = 'RESET DATABASE';
  execute(args: string[], { ctx, recoveryCatalog }: RmanCommandContext): Result<string[], RmanError> {
    const wanted = args[0] ?? '';
    const state = ctx.getInstanceState?.();
    if (state === 'SHUTDOWN') return err(rmanInstanceDown(false));
    if (state === 'NOMOUNT') return err(rmanDatabaseNotMounted());
    const refused = (cause: string): Result<string[], RmanError> =>
      err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03009_RESET_DATABASE, formatFailureTime(rmanWall(ctx))), cause));
    if (wanted === '') return recoveryCatalog ? ok(['database incarnation already registered']) : refused(RMAN_ERRORS.RMAN_20008);
    const refusal = ctx.resetToIncarnation?.(Number(wanted)) ?? null;
    return refusal === null ? ok([`database reset to incarnation ${wanted}`]) : refused(refusal);
  }
}

export class SqlMacroCommand implements IRmanCommand<string[]> {
  readonly name = 'SQL';
  execute(args: string[], ctx: RmanCommandContext): Result<string[], RmanError> {
    const stmt = (args[0] ?? '').replace(/^["']|["']$/g, '');
    const outcome = stmt === '' ? { ok: false as const, error: ORACLE_ERRORS.ORA_24373 } : ctx.ctx.runSqlStatement?.(stmt);
    const failed = outcome?.ok === false ? outcome.error : (outcome?.lines ?? []).find(l => /^ORA-/.test(l));
    if (failed === undefined) return ok(['sql statement: ' + stmt]);
    const code = /^ORA-(\d+)/.exec(failed)?.[1];
    return ok([
      'sql statement: ' + stmt,
      ...RMAN_ERROR_STACK_HEADER,
      rmanMessage(RMAN_ERRORS.RMAN_03009_SQL, formatFailureTime(rmanWall(ctx.ctx))),
      rmanMessage(RMAN_ERRORS.RMAN_11003, stmt),
      failed,
      ...(code === undefined ? [] : [`Help: https://docs.oracle.com/error-help/db/ora-${code}/`]),
    ]);
  }
}
