/**
 * ShowCommand — SHOW ALL. Synchronous render of session configuration.
 */

import { ok, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { snapshotControlfilePath } from '../core/snapshotControlfile';

export type ShowScope =
  | 'ALL' | 'RETENTION_POLICY' | 'DEFAULT_DEVICE_TYPE'
  | 'CONTROLFILE_AUTOBACKUP' | 'CONTROLFILE_AUTOBACKUP_FORMAT' | 'CHANNEL'
  | 'BACKUP_OPTIMIZATION' | 'DEVICE_TYPE' | 'DATAFILE_BACKUP_COPIES' | 'ARCHIVELOG_BACKUP_COPIES'
  | 'MAXSETSIZE' | 'ENCRYPTION_FOR_DATABASE' | 'ENCRYPTION_ALGORITHM' | 'COMPRESSION_ALGORITHM'
  | 'EXCLUDE' | 'ARCHIVELOG_DELETION_POLICY' | 'SNAPSHOT_CONTROLFILE';

type ConfiguredScope = Exclude<ShowScope, 'ALL'>;

interface ConfigurationLine {
  readonly scope: ConfiguredScope;
  readonly text: string;
}

const DEFAULT_MARK = ' # default';
const NO_PARAMETERS = 'RMAN configuration has no stored or default parameters';

function line(scope: ConfiguredScope, text: string, isDefault: boolean): ConfigurationLine {
  return { scope, text: `${text}${isDefault ? DEFAULT_MARK : ''}` };
}

function configurationLines(cmdCtx: RmanCommandContext): ConfigurationLine[] {
  const { policy, config } = cmdCtx;
  const c = config?.snapshot();
  const retention   = c?.retentionPolicy.describe() ?? policy.describe();
  const optim       = c?.backupOptimization ? 'ON' : 'OFF';
  const defDev      = c?.defaultDeviceType ?? 'DISK';
  const cfAuto      = c?.controlfileAutobackup === false ? 'OFF' : 'ON';
  const cfFormat    = c?.controlfileAutobackupFormat ?? '%F';
  const parallel    = c?.deviceParallelism ?? 1;
  const dfCopies    = c?.datafileBackupCopies ?? 1;
  const arCopies    = c?.archivelogBackupCopies ?? 1;
  const maxSize     = c?.maxSetSize ?? 'UNLIMITED';
  const encDb       = c?.encryptionForDatabase ? 'ON' : 'OFF';
  const encAlg      = c?.encryptionAlgorithm ?? 'AES128';
  const compAlg     = c?.compressionAlgorithm ?? 'BASIC';
  const arDelPolRaw = c?.archivelogDeletionPolicy ?? 'NONE';
  const arDelPol    = arDelPolRaw === 'APPLIED_ON_ALL_STANDBY' ? 'APPLIED ON ALL STANDBY'
                   :  arDelPolRaw === 'BACKED_UP'             ? 'BACKED UP'
                   :                                            'NONE';
  const channelFormat = c?.channelFormat;
  const defaultChannelOptions = c?.channelOptions.get('');
  const defaultChannelLine: ConfigurationLine[] = channelFormat === undefined && defaultChannelOptions === undefined ? []
    : [{ scope: 'CHANNEL', text: `CONFIGURE CHANNEL DEVICE TYPE ${defDev}${channelFormat === undefined ? '' : ` FORMAT '${channelFormat}'`}${defaultChannelOptions === undefined ? '' : ` ${defaultChannelOptions}`};` }];
  const numberedChannelLines: ConfigurationLine[] = [...(c?.channelOptions ?? [])]
    .filter(([selector]) => selector !== '')
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([selector, options]): ConfigurationLine => ({ scope: 'CHANNEL', text: `CONFIGURE CHANNEL ${selector} DEVICE TYPE ${defDev} ${options};` }));
  const channelFormatLines: ConfigurationLine[] = [...defaultChannelLine, ...numberedChannelLines];
  const excluded = c?.excludedTablespaces;
  const excludedLines = excluded && excluded.size > 0 ? [...excluded].sort().map(ts => `CONFIGURE EXCLUDE FOR TABLESPACE ${ts};`) : [];
  const autobackupDefault = c?.controlfileAutobackupDefault ?? true;

  return [
    line('RETENTION_POLICY', `CONFIGURE RETENTION POLICY TO ${retention};`, retention === 'REDUNDANCY 1'),
    line('BACKUP_OPTIMIZATION', `CONFIGURE BACKUP OPTIMIZATION ${optim};`, optim === 'OFF'),
    line('DEFAULT_DEVICE_TYPE', `CONFIGURE DEFAULT DEVICE TYPE TO ${defDev};`, defDev === 'DISK'),
    line('CONTROLFILE_AUTOBACKUP', `CONFIGURE CONTROLFILE AUTOBACKUP ${cfAuto};`, (cfAuto === 'ON') === autobackupDefault),
    line('CONTROLFILE_AUTOBACKUP_FORMAT', `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE ${defDev} TO '${cfFormat}';`, cfFormat === '%F'),
    line('DEVICE_TYPE', `CONFIGURE DEVICE TYPE ${defDev} PARALLELISM ${parallel} BACKUP TYPE TO BACKUPSET;`, parallel === 1),
    line('DATAFILE_BACKUP_COPIES', `CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE ${defDev} TO ${dfCopies};`, dfCopies === 1),
    line('ARCHIVELOG_BACKUP_COPIES', `CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE ${defDev} TO ${arCopies};`, arCopies === 1),
    ...channelFormatLines.map((entry): ConfigurationLine => line(entry.scope, entry.text, false)),
    line('MAXSETSIZE', `CONFIGURE MAXSETSIZE TO ${maxSize};`, maxSize === 'UNLIMITED'),
    line('ENCRYPTION_FOR_DATABASE', `CONFIGURE ENCRYPTION FOR DATABASE ${encDb};`, encDb === 'OFF'),
    line('ENCRYPTION_ALGORITHM', `CONFIGURE ENCRYPTION ALGORITHM '${encAlg}';`, encAlg === 'AES128'),
    line('COMPRESSION_ALGORITHM', `CONFIGURE COMPRESSION ALGORITHM '${compAlg}' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD TRUE ;`, compAlg === 'BASIC'),
    ...excludedLines.map((text): ConfigurationLine => line('EXCLUDE', text, false)),
    line('ARCHIVELOG_DELETION_POLICY', `CONFIGURE ARCHIVELOG DELETION POLICY TO ${arDelPol};`, arDelPol === 'NONE'),
    line('SNAPSHOT_CONTROLFILE', `CONFIGURE SNAPSHOT CONTROLFILE NAME TO '${snapshotControlfilePath(c?.snapshotControlfile, cmdCtx.ctx.dbName)}';`, c?.snapshotControlfile === undefined),
  ];
}

export class ShowCommand implements IRmanCommand<string[]> {
  readonly name = 'SHOW';

  constructor(private readonly scope: ShowScope = 'ALL') {}

  execute(_args: string[], cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    const { ctx, userChannels } = cmdCtx;

    const header = `RMAN configuration parameters for database with db_unique_name ${ctx.dbName} are:`;
    if (this.scope === 'CHANNEL') {
      const channelLines = configurationLines(cmdCtx).filter(entry => entry.scope === 'CHANNEL').map(entry => entry.text);
      const lines: string[] = ['', header, ...(channelLines.length === 0 && !(userChannels && userChannels.size > 0) ? [NO_PARAMETERS] : channelLines)];
      if (userChannels && userChannels.size > 0) {
        for (const [alias, h] of userChannels.entries()) {
          lines.push(`allocated channel: ${alias} (SID=${h.sid}, type=${h.deviceType})`);
        }
      }
      lines.push('');
      return ok(lines);
    }

    const entries = configurationLines(cmdCtx);
    if (this.scope !== 'ALL') {
      const matching = entries.filter(entry => entry.scope === this.scope).map(entry => entry.text);
      return ok(['', header, ...(matching.length === 0 ? [NO_PARAMETERS] : matching), '']);
    }
    return ok([
      '',
      header,
      ...entries.map(entry => entry.text),
      '',
    ]);
  }
}
