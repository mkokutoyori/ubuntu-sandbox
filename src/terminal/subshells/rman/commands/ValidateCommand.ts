import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import type { RmanJob } from '../job/types';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';
import { excludedFromWholeDatabase, parseBackupOptions } from './BackupCommand';
import { channelRateBytes } from '../core/channelLimits';
import { channelSettingsInForce } from '../core/channelAllocation';

export type ValidateScope = 'DATABASE' | 'TABLESPACE' | 'DATAFILE' | 'CONTROLFILE' | 'SPFILE' | 'ARCHIVELOG';

export class ValidateCommand implements IRmanCommand<void> {
  readonly name = 'VALIDATE';

  constructor(
    private readonly scope: ValidateScope,
    private readonly checkLogical = false,
    private readonly plusArchivelog = false,
  ) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<void, RmanError> {
    const rate = channelRateBytes(channelSettingsInForce(cmdCtx.userChannels, cmdCtx.config?.snapshot()).options);
    const engine = { run: (job: RmanJob): Result<void, RmanError> => cmdCtx.engine.run(rate === undefined ? job : JobBuilder.withRate(job, rate)), lastRunFailed: (): boolean => cmdCtx.engine.lastRunFailed() };
    if (this.scope === 'ARCHIVELOG') return engine.run(JobBuilder.validateArchivedLogsAsBackup());
    if (this.plusArchivelog) {
      const before = engine.run(JobBuilder.validateArchivedLogsAsBackup());
      if (!before.ok || engine.lastRunFailed()) return before;
      const lastSequence = Math.max(0, ...(cmdCtx.ctx.getArchivedLogs?.() ?? []).map(log => log.sequence));
      const middle = new ValidateCommand(this.scope, this.checkLogical).execute(args, cmdCtx);
      if (!middle.ok || engine.lastRunFailed()) return middle;
      return engine.run(JobBuilder.validateArchivedLogsAsBackup({ afterSequence: lastSequence }));
    }
    switch (this.scope) {
      case 'DATABASE': {
        const clauses = args[0] ?? '';
        const { skipReadOnly, skipInaccessible, skipOffline } = parseBackupOptions(clauses);
        return engine.run(JobBuilder.withoutTablespaces(
          JobBuilder.validate({ scope: 'DATABASE', checkLogical: this.checkLogical, flavor: 'BACKUP', skipReadOnly, skipInaccessible, skipOffline }),
          excludedFromWholeDatabase(cmdCtx, clauses)));
      }
      case 'TABLESPACE': {
        const ts = (args[0] ?? '').toUpperCase();
        if (!ts) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_VALIDATE_TABLESPACE));
        const skip = (args[1] ?? '').toUpperCase();
        return engine.run(JobBuilder.validate({
          scope: 'TABLESPACE', tablespace: ts,
          checkLogical: this.checkLogical, flavor: 'BACKUP',
          skipReadOnly: skip === 'READONLY', skipInaccessible: skip === 'INACCESSIBLE', skipOffline: skip === 'OFFLINE',
        }));
      }
      case 'DATAFILE': {
        const fileNos = (args[0] ?? '').split(',').map(part => parseInt(part.trim(), 10));
        if (!fileNos.every(Number.isFinite)) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_VALIDATE_DATAFILE));
        }
        return engine.run(JobBuilder.validate({
          scope: 'DATAFILE', fileNos,
          checkLogical: this.checkLogical, flavor: 'BACKUP',
        }));
      }
      case 'CONTROLFILE':
      case 'SPFILE':
        return engine.run(JobBuilder.validate({ scope: this.scope, flavor: 'BACKUP' }));
    }
  }
}
