import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { BackupSet } from '../catalog/types';
import type { IRmanCommand, RmanCommandContext } from './types';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { RMAN_ERRORS, rmanFailure, rmanMessage, rmanStack } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { unknownTargetFailure } from '../core/unknownTarget';

export type SwitchScope = 'DATABASE' | 'TABLESPACE' | 'DATAFILE';

export class SwitchCommand implements IRmanCommand<string[]> {
  readonly name = 'SWITCH';
  constructor(private readonly scope: SwitchScope) {}

  execute(args: string[], { ctx, catalog }: RmanCommandContext): Result<string[], RmanError> {
    if (ctx.runSqlStatement === undefined) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SWITCH_HOST));
    }
    const failureLine = rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'switch to copy', formatFailureTime(rmanWall(ctx)));
    const known = ctx.getDatafiles();
    const unknown = unknownTargetFailure(known, this.scope === 'DATAFILE' ? { fileNo: args[0] } : this.scope === 'TABLESPACE' ? { tablespace: args[0] } : {}, [failureLine]);
    if (unknown !== null) return err(unknown);
    const files = this.targets(args[0], known);
    if (files.length === 0) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_SWITCH_NO_DATAFILE, this.scope));
    }
    const instance = ctx.getInstanceState?.();
    if (instance === 'NOMOUNT') {
      return err(rmanStack(failureLine, ORACLE_ERRORS.ORA_01507));
    }
    if (instance === 'OPEN') {
      const online = files.find(file => ctx.isDatafileOffline?.(file.fileNo) !== true);
      if (online !== undefined) {
        return err(rmanStack(failureLine, rmanMessage(RMAN_ERRORS.RMAN_06572, online.fileNo)));
      }
    }
    const snapshot = catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const lines: string[] = [''];
    for (const file of files) {
      const copy = this.latestCopy(snapshot.value.sets, file.fileNo);
      if (copy === undefined) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_06571, file.fileNo));
      }
      const copyPath = copy.pieces[0].path;
      const renamed = ctx.runSqlStatement(`ALTER DATABASE RENAME FILE '${file.path}' TO '${copyPath}'`);
      if (renamed.ok === false) return err(rmanFailure(RMAN_ERRORS.RMAN_01009, renamed.error));
      const entry = copy.datafiles.find(held => held.fileNo === file.fileNo);
      ctx.setDatafileNeedsRecovery?.(file.fileNo, true, entry === undefined ? undefined : { scn: entry.ckpScn.value, timeMs: entry.ckpTime });
      const deleted = catalog.deleteBackupSet(copy.bsKey);
      if (deleted.ok === false) return deleted;
      lines.push(`datafile ${file.fileNo} switched to datafile copy "${copyPath}"`);
    }
    lines.push('');
    return ok(lines);
  }

  private targets(argument: string | undefined, datafiles: ReadonlyArray<{ fileNo: number; path: string; tablespace: string }>) {
    if (this.scope === 'DATABASE') return datafiles;
    if (this.scope === 'DATAFILE') return datafiles.filter(file => file.fileNo === Number(argument));
    return datafiles.filter(file => file.tablespace.toUpperCase() === (argument ?? '').toUpperCase());
  }

  private latestCopy(sets: readonly BackupSet[], fileNo: number): BackupSet | undefined {
    return sets
      .filter(set => set.type === 'DATAFILECOPY' && set.datafiles.some(entry => entry.fileNo === fileNo)
        && set.pieces[0]?.status === 'AVAILABLE')
      .sort((a, b) => b.bsKey - a.bsKey)[0];
  }
}
