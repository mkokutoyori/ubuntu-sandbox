/**
 * ValidateCommand — VALIDATE without writing a piece.
 *
 *   VALIDATE DATABASE
 *   VALIDATE TABLESPACE <name>
 *   VALIDATE DATAFILE  <n>
 *   VALIDATE BACKUPSET <bsKey>
 *   VALIDATE CHECK LOGICAL <scope>
 *   BACKUP VALIDATE [CHECK LOGICAL] <scope>
 *
 * Uses the engine's BACKUP_VALIDATED path so the channel allocation,
 * progress messages and JOB_COMPLETED emit pipeline are exercised — the
 * only difference from BACKUP VALIDATE is the scoping (whole DB vs one
 * tablespace / datafile / explicit backupset).
 *
 * VALIDATE BACKUPSET checks that the catalog actually has the key; on
 * miss it returns RMAN_06004 (piece not found) without spawning a job.
 */

import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';

export type ValidateScope = 'DATABASE' | 'TABLESPACE' | 'DATAFILE' | 'BACKUPSET' | 'CONTROLFILE' | 'SPFILE' | 'COPY_OF_DATAFILE' | 'COPY_OF_TABLESPACE' | 'DATAFILECOPY';

export class ValidateCommand implements IRmanCommand<void> {
  readonly name = 'VALIDATE';

  constructor(
    private readonly scope: ValidateScope,
    private readonly checkLogical = false,
    private readonly flavor: 'BACKUP' | 'VALIDATE' = 'VALIDATE',
  ) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<void, RmanError> {
    const { engine } = cmdCtx;
    switch (this.scope) {
      case 'DATABASE':
        return engine.run(JobBuilder.validate({ scope: 'DATABASE', checkLogical: this.checkLogical, flavor: this.flavor }));
      case 'TABLESPACE': {
        const ts = (args[0] ?? '').toUpperCase();
        if (!ts) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_VALIDATE_TABLESPACE));
        return engine.run(JobBuilder.validate({
          scope: 'TABLESPACE', tablespace: ts,
          checkLogical: this.checkLogical, flavor: this.flavor,
        }));
      }
      case 'DATAFILE': {
        const n = Number(args[0]);
        if (!Number.isFinite(n)) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_VALIDATE_DATAFILE));
        }
        return engine.run(JobBuilder.validate({
          scope: 'DATAFILE', fileNo: n,
          checkLogical: this.checkLogical, flavor: this.flavor,
        }));
      }
      case 'CONTROLFILE':
      case 'SPFILE':
        return engine.run(JobBuilder.validate({ scope: this.scope }));
      case 'COPY_OF_DATAFILE':
        return engine.run(JobBuilder.validate({ scope: 'COPY', fileNo: Number(args[0]) }));
      case 'COPY_OF_TABLESPACE':
        return engine.run(JobBuilder.validate({ scope: 'COPY', tablespace: args[0] ?? '' }));
      case 'DATAFILECOPY':
        return engine.run(JobBuilder.validate({ scope: 'COPY', ...(args[0] === undefined ? {} : { copyPath: args[0] }) }));
      case 'BACKUPSET': {
        const n = Number(args[0]);
        if (!Number.isFinite(n)) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_VALIDATE_BACKUPSET));
        }
        return engine.run(JobBuilder.validate({
          scope: 'BACKUPSET', bsKey: n,
          checkLogical: this.checkLogical, flavor: this.flavor,
        }));
      }
    }
  }
}
