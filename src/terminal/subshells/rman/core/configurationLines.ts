import type { RmanCommandContext } from '../commands/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { snapshotControlfilePath } from './snapshotControlfile';
import type { RmanConfig } from '../session/RmanConfig';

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
  readonly record?: string;
}

export type ConfigurationSource = Pick<RmanCommandContext, 'policy' | 'config'> & {
  readonly ctx: Pick<IRmanOracleContext, 'getDatafiles' | 'dbName'>;
};

export interface StoredConfigurationRecord {
  readonly conf: number;
  readonly name: string;
  readonly value: string;
}

export const DEFAULT_MARK = ' # default';

export const recordKey = (scope: ConfiguredScope, selector = ''): string => (selector === '' ? scope : `${scope} ${selector}`);

const RECORD_NAMES: Readonly<Partial<Record<ConfiguredScope, string>>> = {
  RETENTION_POLICY: 'RETENTION POLICY',
  BACKUP_OPTIMIZATION: 'BACKUP OPTIMIZATION',
  DEFAULT_DEVICE_TYPE: 'DEFAULT DEVICE TYPE TO',
  CONTROLFILE_AUTOBACKUP: 'CONTROLFILE AUTOBACKUP',
  CONTROLFILE_AUTOBACKUP_FORMAT: 'CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE',
  DEVICE_TYPE: 'DEVICE TYPE',
  DATAFILE_BACKUP_COPIES: 'DATAFILE BACKUP COPIES FOR DEVICE TYPE',
  ARCHIVELOG_BACKUP_COPIES: 'ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE',
  CHANNEL: 'CHANNEL',
  MAXSETSIZE: 'MAXSETSIZE TO',
  ENCRYPTION_FOR_DATABASE: 'ENCRYPTION FOR DATABASE',
  ENCRYPTION_ALGORITHM: 'ENCRYPTION ALGORITHM',
  COMPRESSION_ALGORITHM: 'COMPRESSION ALGORITHM',
  DB_UNIQUE_NAME: 'DB_UNIQUE_NAME',
  ARCHIVELOG_DELETION_POLICY: 'ARCHIVELOG DELETION POLICY',
  SNAPSHOT_CONTROLFILE: 'SNAPSHOT CONTROLFILE NAME',
};

function spacedSize(text: string): string {
  return text.replace(/(\d)([KMGT])\b/gi, (_, digits: string, unit: string) => `${digits} ${unit.toUpperCase()}`);
}

export function configurationLines(cmdCtx: ConfigurationSource, withTouchedTapeDefault = false): ConfigurationLine[] {
  const { policy, config } = cmdCtx;
  const c = config?.snapshot();
  const recorded = (record: string): boolean => config?.isRecorded(record) ?? false;
  const line = (scope: ConfiguredScope, text: string, selector = ''): ConfigurationLine => {
    const record = recordKey(scope, selector);
    return { scope, record, text: `${text}${recorded(record) ? '' : DEFAULT_MARK}` };
  };
  const slotOf = (record: string | undefined): number => {
    const slot = record === undefined ? -1 : config?.recordSlots().indexOf(record) ?? -1;
    return slot === -1 ? Number.MAX_SAFE_INTEGER : slot;
  };
  const inRecordOrder = (lines: ConfigurationLine[]): ConfigurationLine[] => [...lines].sort((a, b) => slotOf(a.record) - slotOf(b.record));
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
  const backups     = c?.archivelogDeletionBackups ?? null;
  const arDelPol    = arDelPolRaw === 'APPLIED_ON_ALL_STANDBY' ? 'APPLIED ON ALL STANDBY'
                   :  arDelPolRaw === 'BACKED_UP'             ? `BACKED UP${backups === null ? '' : ` ${backups.times} TIMES TO ${backups.device === 'DISK' ? 'DISK' : "'SBT_TAPE'"}`}`
                   :                                            'NONE';
  const channelFormat = c?.channelFormat;
  const defaultChannelOptions = c?.channelOptions.get('');
  const defaultChannelLine: ConfigurationLine[] = channelFormat === undefined && defaultChannelOptions === undefined ? []
    : [{ scope: 'CHANNEL', record: recordKey('CHANNEL'), text: `CONFIGURE CHANNEL DEVICE TYPE ${defDev}${channelFormat === undefined ? '' : ` FORMAT   '${channelFormat}'`}${defaultChannelOptions === undefined ? '' : ` ${spacedSize(defaultChannelOptions)}`};` }];
  const numberedChannelLines: ConfigurationLine[] = [...(c?.channelOptions ?? [])]
    .filter(([selector]) => selector !== '')
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([selector, options]): ConfigurationLine => ({ scope: 'CHANNEL', record: recordKey('CHANNEL', selector), text: `CONFIGURE CHANNEL ${selector} DEVICE TYPE ${defDev} ${spacedSize(options).replace(/\bFORMAT\s+'/, "FORMAT   '")};` }));
  const channelFormatLines: ConfigurationLine[] = inRecordOrder([...defaultChannelLine, ...numberedChannelLines]);
  const excluded = c?.excludedTablespaces;
  const excludedLines = excluded && excluded.size > 0 ? [...excluded].sort().map(ts => `CONFIGURE EXCLUDE FOR TABLESPACE '${ts}';`) : [];
  const auxnameLines = [...(c?.auxnames ?? [])].sort(([a], [b]) => a - b).flatMap(([fileNo, name]) => {
    const file = cmdCtx.ctx.getDatafiles().find(entry => entry.fileNo === fileNo);
    return file === undefined ? [] : [`CONFIGURE AUXNAME FOR DATAFILE '${file.path}' TO '${name}';`];
  });
  const dbUniqueNameLines = inRecordOrder([...(c?.dbUniqueNames ?? [])].map(([name, identifier]): ConfigurationLine => ({ scope: 'DB_UNIQUE_NAME', record: recordKey('DB_UNIQUE_NAME', name), text: `CONFIGURE DB_UNIQUE_NAME '${name}' CONNECT IDENTIFIER  '${identifier}';` })));
  const tape = c?.tapeDevice ?? null;
  const tapeDeviceLines: ConfigurationLine[] = tape !== null
    ? [line('DEVICE_TYPE', `CONFIGURE DEVICE TYPE 'SBT_TAPE' ${tape.backupTypeFirst ? `BACKUP TYPE TO ${tape.backupType} PARALLELISM ${tape.parallelism}` : `PARALLELISM ${tape.parallelism} BACKUP TYPE TO ${tape.backupType}`};`, 'SBT_TAPE')]
    : withTouchedTapeDefault && c?.tapeDeviceTouched === true ? [line('DEVICE_TYPE', 'CONFIGURE DEVICE TYPE SBT_TAPE PARALLELISM 1 BACKUP TYPE TO BACKUPSET;', 'SBT_TAPE')] : [];

  const compressionRecorded = recorded(recordKey('COMPRESSION_ALGORITHM'));

  return [
    line('RETENTION_POLICY', `CONFIGURE RETENTION POLICY TO ${retention};`),
    line('BACKUP_OPTIMIZATION', `CONFIGURE BACKUP OPTIMIZATION ${optim};`),
    line('DEFAULT_DEVICE_TYPE', `CONFIGURE DEFAULT DEVICE TYPE TO ${quotedDev};`),
    line('CONTROLFILE_AUTOBACKUP', `CONFIGURE CONTROLFILE AUTOBACKUP ${cfAuto};`),
    ...(tape === null ? [] : [line('CONTROLFILE_AUTOBACKUP_FORMAT', "CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE SBT_TAPE TO '%F';", 'SBT_TAPE')]),
    ...(customDevice === null ? [] : [line('CONTROLFILE_AUTOBACKUP_FORMAT', `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE ${customDevice} TO '%F';`, customDevice)]),
    line('CONTROLFILE_AUTOBACKUP_FORMAT', `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE ${defDev} TO '${cfFormat}';`),
    ...tapeDeviceLines,
    ...(customDevice === null ? [] : [line('DEVICE_TYPE', `CONFIGURE DEVICE TYPE ${customDevice} PARALLELISM 1 BACKUP TYPE TO BACKUPSET;`, customDevice)]),
    line('DEVICE_TYPE', `CONFIGURE DEVICE TYPE DISK ${backupTypeFirst ? `BACKUP TYPE TO ${backupType} PARALLELISM ${parallel}` : `PARALLELISM ${parallel} BACKUP TYPE TO ${backupType}`};`, 'DISK'),
    ...(tape === null ? [] : [line('DATAFILE_BACKUP_COPIES', 'CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE SBT_TAPE TO 1;', 'SBT_TAPE')]),
    ...(customDevice === null ? [] : [line('DATAFILE_BACKUP_COPIES', `CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE ${customDevice} TO 1;`, customDevice)]),
    line('DATAFILE_BACKUP_COPIES', `CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE ${defDev} TO ${dfCopies};`),
    ...(tape === null ? [] : [line('ARCHIVELOG_BACKUP_COPIES', 'CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE SBT_TAPE TO 1;', 'SBT_TAPE')]),
    ...(customDevice === null ? [] : [line('ARCHIVELOG_BACKUP_COPIES', `CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE ${customDevice} TO 1;`, customDevice)]),
    line('ARCHIVELOG_BACKUP_COPIES', `CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE ${defDev} TO ${arCopies};`),
    ...channelFormatLines,
    line('MAXSETSIZE', `CONFIGURE MAXSETSIZE TO ${maxSize};`),
    line('ENCRYPTION_FOR_DATABASE', `CONFIGURE ENCRYPTION FOR DATABASE ${encDb};`),
    line('ENCRYPTION_ALGORITHM', `CONFIGURE ENCRYPTION ALGORITHM '${encAlg}';`),
    line('COMPRESSION_ALGORITHM', `CONFIGURE COMPRESSION ALGORITHM '${compAlg}' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD ${compAlg === 'BASIC' && compOptimize && !compressionRecorded ? 'TRUE ' : compOptimize ? 'TRUE' : 'FALSE'};`),
    ...dbUniqueNameLines,
    ...excludedLines.map((text): ConfigurationLine => ({ scope: 'EXCLUDE', text })),
    ...auxnameLines.map((text): ConfigurationLine => ({ scope: 'AUXNAME', text })),
    line('ARCHIVELOG_DELETION_POLICY', `CONFIGURE ARCHIVELOG DELETION POLICY TO ${arDelPol};`),
    line('SNAPSHOT_CONTROLFILE', `CONFIGURE SNAPSHOT CONTROLFILE NAME TO '${snapshotControlfilePath(c?.snapshotControlfile, cmdCtx.ctx.dbName)}';`),
  ];
}

export function storedConfigurationRecords(cmdCtx: ConfigurationSource): StoredConfigurationRecord[] {
  const lines = configurationLines(cmdCtx);
  return (cmdCtx.config?.recordSlots() ?? []).flatMap((record, slot): StoredConfigurationRecord[] => {
    const entry = record === null ? undefined : lines.find(candidate => candidate.record === record);
    const name = entry === undefined ? undefined : RECORD_NAMES[entry.scope];
    if (entry === undefined || name === undefined) return [];
    const body = entry.text.replace(/^CONFIGURE /, '').replace(/;$/, '');
    return [{ conf: slot + 1, name, value: body.slice(name.length + 1) }];
  });
}

export function configurationRecordsOf(config: RmanConfig, dbName: string): StoredConfigurationRecord[] {
  return storedConfigurationRecords({
    config,
    policy: config.snapshot().retentionPolicy,
    ctx: { dbName, getDatafiles: () => [] },
  });
}
