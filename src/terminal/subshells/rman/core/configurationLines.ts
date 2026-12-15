import type { RmanCommandContext } from '../commands/types';
import { snapshotControlfilePath } from './snapshotControlfile';
import { CONTROLFILE_AUTOBACKUP_DEFAULT } from '../session/RmanConfig';

export type ConfiguredScope =
  | 'RETENTION_POLICY' | 'DEFAULT_DEVICE_TYPE'
  | 'CONTROLFILE_AUTOBACKUP' | 'CONTROLFILE_AUTOBACKUP_FORMAT' | 'CHANNEL'
  | 'BACKUP_OPTIMIZATION' | 'DEVICE_TYPE' | 'DATAFILE_BACKUP_COPIES' | 'ARCHIVELOG_BACKUP_COPIES'
  | 'MAXSETSIZE' | 'ENCRYPTION_FOR_DATABASE' | 'ENCRYPTION_ALGORITHM' | 'COMPRESSION_ALGORITHM'
  | 'EXCLUDE' | 'ARCHIVELOG_DELETION_POLICY' | 'SNAPSHOT_CONTROLFILE' | 'AUXNAME' | 'DB_UNIQUE_NAME'
  | 'AUXILIARY_CHANNEL' | 'ENCRYPTION_FOR_TABLESPACE';

export interface ConfigurationLine {
  readonly scope: ConfiguredScope;
  readonly text: string;
}

export const DEFAULT_MARK = ' # default';

function spacedSize(text: string): string {
  return text.replace(/(\d)([KMGT])\b/gi, (_, digits: string, unit: string) => `${digits} ${unit.toUpperCase()}`);
}

function line(scope: ConfiguredScope, text: string, isDefault: boolean): ConfigurationLine {
  return { scope, text: `${text}${isDefault ? DEFAULT_MARK : ''}` };
}

export function configurationLines(cmdCtx: RmanCommandContext, withTouchedTapeDefault = false): ConfigurationLine[] {
  const { policy, config } = cmdCtx;
  const c = config?.snapshot();
  const retention   = c?.retentionPolicy.describe() ?? policy.describe();
  const optim       = c?.backupOptimization ? 'ON' : 'OFF';
  const typedDefault = c?.defaultDeviceType ?? 'DISK';
  const customDevice = typedDefault === 'DISK' || typedDefault === 'SBT' ? null : typedDefault;
  const defDev      = customDevice !== null ? 'DISK' : typedDefault === 'SBT' ? 'SBT_TAPE' : 'DISK';
  const quotedDev   = customDevice !== null ? `'${customDevice}'` : defDev === 'DISK' ? defDev : `'${defDev}'`;
  const cfAuto      = c?.controlfileAutobackup === false ? 'OFF' : 'ON';
  const cfFormat    = c?.controlfileAutobackupFormat ?? '%F';
  const parallel    = c?.deviceParallelism ?? 1;
  const backupType  = c?.defaultBackupType ?? 'BACKUPSET';
  const backupTypeFirst = c?.backupTypeFirst ?? false;
  const dfCopies    = c?.datafileBackupCopies ?? 1;
  const arCopies    = c?.archivelogBackupCopies ?? 1;
  const maxSize     = spacedSize(c?.maxSetSize ?? 'UNLIMITED');
  const encDb       = c?.encryptionForDatabase ? 'ON' : 'OFF';
  const encAlg      = c?.encryptionAlgorithm ?? 'AES128';
  const compAlg     = c?.compressionAlgorithm ?? 'BASIC';
  const compOptimize = c?.compressionOptimizeForLoad ?? true;
  const arDelPolRaw = c?.archivelogDeletionPolicy ?? 'NONE';
  const arDelPol    = arDelPolRaw === 'APPLIED_ON_ALL_STANDBY' ? 'APPLIED ON ALL STANDBY'
                   :  arDelPolRaw === 'BACKED_UP'             ? 'BACKED UP'
                   :                                            'NONE';
  const channelFormat = c?.channelFormat;
  const defaultChannelOptions = c?.channelOptions.get('');
  const defaultChannelLine: ConfigurationLine[] = channelFormat === undefined && defaultChannelOptions === undefined ? []
    : [{ scope: 'CHANNEL', text: `CONFIGURE CHANNEL DEVICE TYPE ${defDev}${channelFormat === undefined ? '' : ` FORMAT   '${channelFormat}'`}${defaultChannelOptions === undefined ? '' : ` ${spacedSize(defaultChannelOptions)}`};` }];
  const numberedChannelLines: ConfigurationLine[] = [...(c?.channelOptions ?? [])]
    .filter(([selector]) => selector !== '')
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([selector, options]): ConfigurationLine => ({ scope: 'CHANNEL', text: `CONFIGURE CHANNEL ${selector} DEVICE TYPE ${defDev} ${spacedSize(options)};` }));
  const channelFormatLines: ConfigurationLine[] = [...defaultChannelLine, ...numberedChannelLines];
  const excluded = c?.excludedTablespaces;
  const excludedLines = excluded && excluded.size > 0 ? [...excluded].sort().map(ts => `CONFIGURE EXCLUDE FOR TABLESPACE '${ts}';`) : [];
  const auxnameLines = [...(c?.auxnames ?? [])].sort(([a], [b]) => a - b).flatMap(([fileNo, name]) => {
    const file = cmdCtx.ctx.getDatafiles().find(entry => entry.fileNo === fileNo);
    return file === undefined ? [] : [`CONFIGURE AUXNAME FOR DATAFILE '${file.path}' TO '${name}';`];
  });
  const dbUniqueNameLines = [...(c?.dbUniqueNames ?? [])].map(([name, identifier]) => `CONFIGURE DB_UNIQUE_NAME '${name}' CONNECT IDENTIFIER  '${identifier}';`);
  const tape = c?.tapeDevice ?? null;
  const tapeDeviceLines: ConfigurationLine[] = tape !== null
    ? [line('DEVICE_TYPE', `CONFIGURE DEVICE TYPE 'SBT_TAPE' ${tape.backupTypeFirst ? `BACKUP TYPE TO ${tape.backupType} PARALLELISM ${tape.parallelism}` : `PARALLELISM ${tape.parallelism} BACKUP TYPE TO ${tape.backupType}`};`, false)]
    : withTouchedTapeDefault && c?.tapeDeviceTouched === true ? [line('DEVICE_TYPE', 'CONFIGURE DEVICE TYPE SBT_TAPE PARALLELISM 1 BACKUP TYPE TO BACKUPSET;', true)] : [];
  const autobackupDefault = c?.controlfileAutobackupDefault ?? CONTROLFILE_AUTOBACKUP_DEFAULT;

  return [
    line('RETENTION_POLICY', `CONFIGURE RETENTION POLICY TO ${retention};`, retention === 'REDUNDANCY 1'),
    line('BACKUP_OPTIMIZATION', `CONFIGURE BACKUP OPTIMIZATION ${optim};`, optim === 'OFF'),
    line('DEFAULT_DEVICE_TYPE', `CONFIGURE DEFAULT DEVICE TYPE TO ${quotedDev};`, defDev === 'DISK' && customDevice === null),
    line('CONTROLFILE_AUTOBACKUP', `CONFIGURE CONTROLFILE AUTOBACKUP ${cfAuto};`, (cfAuto === 'ON') === autobackupDefault),
    ...(tape === null ? [] : [line('CONTROLFILE_AUTOBACKUP_FORMAT', "CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE SBT_TAPE TO '%F';", true)]),
    ...(customDevice === null ? [] : [line('CONTROLFILE_AUTOBACKUP_FORMAT', `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE ${customDevice} TO '%F';`, true)]),
    line('CONTROLFILE_AUTOBACKUP_FORMAT', `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE ${defDev} TO '${cfFormat}';`, cfFormat === '%F'),
    ...tapeDeviceLines,
    ...(customDevice === null ? [] : [line('DEVICE_TYPE', `CONFIGURE DEVICE TYPE ${customDevice} PARALLELISM 1 BACKUP TYPE TO BACKUPSET;`, true)]),
    line('DEVICE_TYPE', `CONFIGURE DEVICE TYPE DISK ${backupTypeFirst ? `BACKUP TYPE TO ${backupType} PARALLELISM ${parallel}` : `PARALLELISM ${parallel} BACKUP TYPE TO ${backupType}`};`, parallel === 1 && backupType === 'BACKUPSET'),
    ...(tape === null ? [] : [line('DATAFILE_BACKUP_COPIES', 'CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE SBT_TAPE TO 1;', true)]),
    ...(customDevice === null ? [] : [line('DATAFILE_BACKUP_COPIES', `CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE ${customDevice} TO 1;`, true)]),
    line('DATAFILE_BACKUP_COPIES', `CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE ${defDev} TO ${dfCopies};`, dfCopies === 1),
    ...(tape === null ? [] : [line('ARCHIVELOG_BACKUP_COPIES', 'CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE SBT_TAPE TO 1;', true)]),
    ...(customDevice === null ? [] : [line('ARCHIVELOG_BACKUP_COPIES', `CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE ${customDevice} TO 1;`, true)]),
    line('ARCHIVELOG_BACKUP_COPIES', `CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE ${defDev} TO ${arCopies};`, arCopies === 1),
    ...channelFormatLines.map((entry): ConfigurationLine => line(entry.scope, entry.text, false)),
    line('MAXSETSIZE', `CONFIGURE MAXSETSIZE TO ${maxSize};`, maxSize === 'UNLIMITED'),
    line('ENCRYPTION_FOR_DATABASE', `CONFIGURE ENCRYPTION FOR DATABASE ${encDb};`, encDb === 'OFF'),
    line('ENCRYPTION_ALGORITHM', `CONFIGURE ENCRYPTION ALGORITHM '${encAlg}';`, encAlg === 'AES128'),
    line('COMPRESSION_ALGORITHM', `CONFIGURE COMPRESSION ALGORITHM '${compAlg}' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD ${compAlg === 'BASIC' && compOptimize ? 'TRUE ' : compOptimize ? 'TRUE' : 'FALSE'};`, compAlg === 'BASIC' && compOptimize),
    ...dbUniqueNameLines.map((text): ConfigurationLine => line('DB_UNIQUE_NAME', text, false)),
    ...excludedLines.map((text): ConfigurationLine => line('EXCLUDE', text, false)),
    ...auxnameLines.map((text): ConfigurationLine => line('AUXNAME', text, false)),
    line('ARCHIVELOG_DELETION_POLICY', `CONFIGURE ARCHIVELOG DELETION POLICY TO ${arDelPol};`, arDelPol === 'NONE'),
    line('SNAPSHOT_CONTROLFILE', `CONFIGURE SNAPSHOT CONTROLFILE NAME TO '${snapshotControlfilePath(c?.snapshotControlfile, cmdCtx.ctx.dbName)}';`, c?.snapshotControlfile === undefined),
  ];
}

