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
import type { RmanJob } from '../job/types';
import { RMAN_ERRORS, rmanFailure } from '../core/RmanMessages';
import { sectionSizeBytes } from './BackupCommand';
import { channelRateBytes } from '../core/channelLimits';
import { channelSettingsInForce } from '../core/channelAllocation';

export type ValidateScope = 'DATABASE' | 'TABLESPACE' | 'DATAFILE' | 'DATAFILE_BLOCK' | 'BACKUPSET' | 'CONTROLFILE' | 'SPFILE' | 'COPY_OF_DATAFILE' | 'COPY_OF_TABLESPACE' | 'DATAFILECOPY' | 'COPY_OF_DATABASE' | 'PLUGGABLE' | 'CONTROLFILECOPY' | 'ARCHIVELOG' | 'RECOVERY_AREA' | 'RECOVERY_FILES';

export class ValidateCommand implements IRmanCommand<void> {
  readonly name = 'VALIDATE';

  constructor(
    private readonly scope: ValidateScope,
    private readonly checkLogical = false,
    private readonly flavor: 'BACKUP' | 'VALIDATE' = 'VALIDATE',
    private readonly plusArchivelog = false,
  ) {}

  execute(args: string[], cmdCtx: RmanCommandContext): Result<void, RmanError> {
    const rate = channelRateBytes(channelSettingsInForce(cmdCtx.userChannels, cmdCtx.config?.snapshot()).options);
    const engine = { run: (job: RmanJob): Result<void, RmanError> => cmdCtx.engine.run(rate === undefined ? job : JobBuilder.withRate(job, rate)), lastRunFailed: (): boolean => cmdCtx.engine.lastRunFailed() };
    if (this.scope === 'ARCHIVELOG' && this.flavor === 'BACKUP') return engine.run(JobBuilder.validateArchivedLogsAsBackup());
    if (this.plusArchivelog) {
      const before = engine.run(JobBuilder.validateArchivedLogsAsBackup());
      if (!before.ok || engine.lastRunFailed()) return before;
      const lastSequence = Math.max(0, ...(cmdCtx.ctx.getArchivedLogs?.() ?? []).map(log => log.sequence));
      const middle = new ValidateCommand(this.scope, this.checkLogical, this.flavor).execute(args, cmdCtx);
      if (!middle.ok || engine.lastRunFailed()) return middle;
      return engine.run(JobBuilder.validateArchivedLogsAsBackup({ afterSequence: lastSequence }));
    }
    switch (this.scope) {
      case 'PLUGGABLE':
        return engine.run(JobBuilder.validate({ scope: 'PLUGGABLE', pluggable: (args[0] ?? '').toUpperCase() }));
      case 'DATABASE': {
        const skip = (args[0] ?? '').toUpperCase();
        return engine.run(JobBuilder.validate({ scope: 'DATABASE', checkLogical: this.checkLogical, flavor: this.flavor, skipReadOnly: skip === 'READONLY', skipInaccessible: skip === 'INACCESSIBLE', skipOffline: skip === 'OFFLINE' }));
      }
      case 'TABLESPACE': {
        const ts = (args[0] ?? '').toUpperCase();
        if (!ts) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_VALIDATE_TABLESPACE));
        const skip = (args[1] ?? '').toUpperCase();
        return engine.run(JobBuilder.validate({
          scope: 'TABLESPACE', tablespace: ts,
          checkLogical: this.checkLogical, flavor: this.flavor,
          skipReadOnly: skip === 'READONLY', skipInaccessible: skip === 'INACCESSIBLE', skipOffline: skip === 'OFFLINE',
        }));
      }
      case 'DATAFILE_BLOCK':
      case 'DATAFILE': {
        const fileNos = (args[0] ?? '').split(',').map(part => parseInt(part.trim(), 10));
        if (!fileNos.every(Number.isFinite)) {
          return err(rmanFailure(RMAN_ERRORS.RMAN_01009_VALIDATE_DATAFILE));
        }
        return engine.run(JobBuilder.validate({
          scope: 'DATAFILE', fileNos,
          checkLogical: this.checkLogical, flavor: this.flavor,
          sectionSize: args[1] === undefined || this.scope === 'DATAFILE_BLOCK' ? undefined : sectionSizeBytes(`SECTION SIZE ${args[1]}`),
          blocks: this.scope === 'DATAFILE_BLOCK' ? args[1].split(',').map(Number) : undefined,
        }));
      }
      case 'CONTROLFILE':
      case 'SPFILE':
        return engine.run(JobBuilder.validate({ scope: this.scope, flavor: this.flavor }));
      case 'COPY_OF_DATAFILE':
        return engine.run(JobBuilder.validate({ scope: 'COPY', fileNos: [Number(args[0])] }));
      case 'COPY_OF_TABLESPACE':
        return engine.run(JobBuilder.validate({ scope: 'COPY', tablespace: args[0] ?? '' }));
      case 'COPY_OF_DATABASE':
        return engine.run(JobBuilder.validate({ scope: 'COPY', allFiles: true }));
      case 'CONTROLFILECOPY':
        return engine.run(JobBuilder.validate({ scope: 'CONTROLFILECOPY', ...(args[0] === undefined ? {} : { copyPath: args[0] }) }));
      case 'ARCHIVELOG':
      case 'RECOVERY_AREA':
      case 'RECOVERY_FILES': {
        const sets = cmdCtx.catalog.listAll();
        if (sets.ok === false) return sets;
        const area = cmdCtx.ctx.getSpfileParam('db_recovery_file_dest');
        const logs = cmdCtx.ctx.getArchivedLogs?.() ?? [];
        const logsUnmeasured = this.scope === 'RECOVERY_AREA'
          ? logs.some(log => area !== undefined && log.path.startsWith(`${area}/`))
          : logs.some(log => !cmdCtx.ctx.vfs.fileExists(log.path));
        const holdsFiles = logsUnmeasured
          || (this.scope !== 'ARCHIVELOG' && sets.value.sets.some(set => set.type === 'DATAFILECOPY' || (this.scope === 'RECOVERY_AREA' && set.type !== 'CONTROLFILECOPY')));
        if (holdsFiles) return err(rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, args[0] ?? this.scope));
        return engine.run(JobBuilder.validate({ scope: this.scope }));
      }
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
