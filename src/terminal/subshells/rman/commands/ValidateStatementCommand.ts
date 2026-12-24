import { err, ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { JobBuilder } from '../job/JobBuilder';
import type { RmanJob } from '../job/types';
import { RMAN_ERRORS, rmanMessage, rmanStack } from '../core/RmanMessages';
import { excludedFromWholeDatabase } from './BackupCommand';
import { channelRateBytes } from '../core/channelLimits';
import { channelSettingsInForce } from '../core/channelAllocation';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { parseValidateStatement, type NamedDatafile, type ValidationTarget } from './validateStatement';

type ValidationOptions = Parameters<typeof JobBuilder.validate>[0];

export class ValidateStatementCommand implements IRmanCommand<void> {
  readonly name = 'VALIDATE';

  execute([statement]: string[], cmdCtx: RmanCommandContext): Result<void, RmanError> {
    const parsed = parseValidateStatement(statement);
    if (parsed === null) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, statement)));
    if (parsed.namesDevice) return cmdCtx.engine.run(JobBuilder.refusedBeforeChannel(JobBuilder.validate({ scope: 'DATABASE' }), rmanMessage(RMAN_ERRORS.RMAN_06950, 'DEVICE TYPE')));
    if (parsed.plusArchivelog && parsed.target.kind === 'BACKUPSET') {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'validate', formatFailureTime(rmanWall(cmdCtx.ctx))), RMAN_ERRORS.RMAN_00600_PLUS_ARCHIVELOG));
    }
    const rate = channelRateBytes(channelSettingsInForce(cmdCtx.userChannels, cmdCtx.config?.snapshot()).options);
    const run = (options: ValidationOptions): Result<void, RmanError> => {
      const job: RmanJob = JobBuilder.validate({
        ...options, checkLogical: parsed.checkLogical,
        skipReadOnly: parsed.skip.has('READONLY'), skipOffline: parsed.skip.has('OFFLINE'), skipInaccessible: parsed.skip.has('INACCESSIBLE'),
      });
      const whole = options.scope === 'DATABASE' ? JobBuilder.withoutTablespaces(job, excludedFromWholeDatabase(cmdCtx, parsed.noExclude ? 'NOEXCLUDE' : '')) : job;
      return cmdCtx.engine.run(rate === undefined ? whole : JobBuilder.withRate(whole, rate));
    };
    if (parsed.plusArchivelog) {
      const logs = run({ scope: 'ARCHIVELOG' });
      if (!logs.ok || cmdCtx.engine.lastRunFailed()) return logs;
    }
    const options = optionsOf(parsed.target, cmdCtx);
    return run(parsed.sectionSize === undefined ? options : { ...options, sectionSize: parsed.sectionSize });
  }
}

function optionsOf(target: ValidationTarget, { ctx }: RmanCommandContext): ValidationOptions {
  const numberOf = ({ name }: NamedDatafile): string => String(ctx.getDatafiles().find(file => file.path === name)?.fileNo ?? name);
  switch (target.kind) {
    case 'DATABASE': return { scope: 'DATABASE' };
    case 'TABLESPACE': return { scope: 'TABLESPACE', tablespace: target.names.join(',') };
    case 'DATAFILE': return {
      scope: 'DATAFILE', fileNos: target.files.map(numberOf),
      ...(target.files.some(file => file.blocks.length > 0) ? { blocks: target.files.flatMap(file => file.blocks.map(block => ({ fileNo: Number(numberOf(file)), block }))) } : {}),
    };
    case 'CORRUPTION_LIST': return { scope: 'CORRUPTION_LIST' };
    case 'BACKUPSET': return { scope: 'BACKUPSET', bsKeys: target.keys };
    case 'ARCHIVELOG': return { scope: 'ARCHIVELOG', archivedLogs: target.range };
    case 'COPY_OF_DATABASE': return { scope: 'COPY', allFiles: true };
    case 'COPY_OF_TABLESPACE': return { scope: 'COPY', tablespace: target.names.join(',') };
    case 'COPY_OF_DATAFILE': return { scope: 'COPY', fileNos: target.files.map(numberOf) };
    case 'DATAFILECOPY':
    case 'CONTROLFILECOPY': return {
      scope: target.kind === 'DATAFILECOPY' ? 'COPY' : 'CONTROLFILECOPY',
      ...(target.paths === undefined ? {} : { copyPaths: target.paths }), ...(target.tag === undefined ? {} : { tag: target.tag }), ...(target.like === undefined ? {} : { like: target.like }),
    };
    default: return { scope: target.kind };
  }
}
