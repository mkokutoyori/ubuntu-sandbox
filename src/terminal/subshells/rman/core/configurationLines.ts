import type { RmanCommandContext } from '../commands/types';
import type { IRmanOracleContext } from '../integration/IRmanOracleContext';
import { snapshotControlfilePath } from './snapshotControlfile';
import { DEFAULT_OUTPUT_KEPT_DAYS, type RmanConfig } from '../session/RmanConfig';

export type ConfiguredScope =
  | 'RETENTION_POLICY' | 'DEFAULT_DEVICE_TYPE'
  | 'CONTROLFILE_AUTOBACKUP' | 'CONTROLFILE_AUTOBACKUP_FORMAT' | 'CHANNEL'
  | 'BACKUP_OPTIMIZATION' | 'DEVICE_TYPE' | 'DATAFILE_BACKUP_COPIES' | 'ARCHIVELOG_BACKUP_COPIES'
  | 'MAXSETSIZE' | 'ENCRYPTION_FOR_DATABASE' | 'ENCRYPTION_ALGORITHM' | 'COMPRESSION_ALGORITHM'
  | 'EXCLUDE' | 'ARCHIVELOG_DELETION_POLICY' | 'SNAPSHOT_CONTROLFILE' | 'AUXNAME' | 'DB_UNIQUE_NAME'
  | 'IGNORED_CHANNEL' | 'RMAN_OUTPUT' | 'AUXILIARY_CHANNEL' | 'ENCRYPTION_FOR_TABLESPACE';

export interface ConfigurationLine {
  readonly scope: ConfiguredScope;
  readonly text: string;
  readonly record?: string;
  readonly device?: string;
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

const deviceSelector = (device: string, number = ''): string => [...(device === 'DISK' ? [] : [device]), ...(number === '' ? [] : [number])].join(' ');

const TAPE_SCOPES: readonly ConfiguredScope[] = ['CONTROLFILE_AUTOBACKUP_FORMAT', 'DATAFILE_BACKUP_COPIES', 'ARCHIVELOG_BACKUP_COPIES'];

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
  RMAN_OUTPUT: 'RMAN OUTPUT',
  ARCHIVELOG_DELETION_POLICY: 'ARCHIVELOG DELETION POLICY',
  SNAPSHOT_CONTROLFILE: 'SNAPSHOT CONTROLFILE NAME',
};

export const TAPE = 'SBT_TAPE';
const CHANNEL_IGNORED = 'configuration for %s channel %s is ignored';

function channelOptionsText(options: string): string {
  return spacedSize(options).replace(/\bFORMAT\s+'/i, "FORMAT   '").replace(/\bPARMS\s+(['"])/i, 'PARMS  $1');
}

function spacedSize(text: string): string {
  return text.replace(/(\d)([KMGT])\b/gi, (_, digits: string, unit: string) => `${digits} ${unit.toUpperCase()}`);
}

export function configurationLines(cmdCtx: ConfigurationSource): ConfigurationLine[] {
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
  const defaultDevice = customDevice ?? (typedDefault === 'SBT' ? TAPE : 'DISK');
  const quoted      = (device: string): string => (device === 'DISK' ? device : `'${device}'`);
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
  const arDelPol    = c?.archivelogDeletionPolicy ?? 'NONE';
  const tape = c?.tapeDevice ?? null;
  const tapeSettings = c?.tapeSettings;
  const channelLine = (device: string, number: string, options: string): ConfigurationLine => ({
    scope: 'CHANNEL', device, record: recordKey('CHANNEL', deviceSelector(device, number)),
    text: `CONFIGURE CHANNEL ${number === '' ? '' : `${number} `}DEVICE TYPE ${quoted(device)} ${channelOptionsText(options)};`,
  });
  const diskChannels: ReadonlyArray<readonly [string, string]> = [
    ...[...(c?.channelOptions ?? [])].filter(([number]) => number !== ''),
    ...(c?.channelFormat === undefined && c?.channelOptions.get('') === undefined ? []
      : [['', [...(c.channelFormat === undefined ? [] : [`FORMAT '${c.channelFormat}'`]), ...(c.channelOptions.get('') === undefined ? [] : [c.channelOptions.get('')])].join(' ')] as const]),
  ];
  const tapeChannels = tapeSettings?.channelOptions ?? [];
  const channelLines = inRecordOrder([
    ...diskChannels.map(([number, options]) => channelLine('DISK', number, options)),
    ...tapeChannels.map(([number, options]) => channelLine(TAPE, number, options)),
  ]);
  const ignoredChannels = channelLines.flatMap((entry): ConfigurationLine[] => {
    const number = /^CONFIGURE CHANNEL (\d+) /.exec(entry.text)?.[1];
    const width = entry.device === TAPE ? tape?.parallelism ?? 1 : parallel;
    return number === undefined || Number(number) <= width ? [] : [{ scope: 'IGNORED_CHANNEL', text: CHANNEL_IGNORED.replace('%s', entry.device ?? '').replace('%s', number) }];
  });
  const excluded = c?.excludedTablespaces;
  const excludedLines = excluded && excluded.size > 0 ? [...excluded].sort().map(ts => `CONFIGURE EXCLUDE FOR TABLESPACE '${ts}';`) : [];
  const auxnameLines = [...(c?.auxnames ?? [])].sort(([a], [b]) => a - b).flatMap(([fileNo, name]) => {
    const file = cmdCtx.ctx.getDatafiles().find(entry => entry.fileNo === fileNo);
    return file === undefined ? [] : [`CONFIGURE AUXNAME FOR DATAFILE '${file.path}' TO '${name}';`];
  });
  const dbUniqueNameLines = inRecordOrder([...(c?.dbUniqueNames ?? [])].map(([name, identifier]): ConfigurationLine => ({ scope: 'DB_UNIQUE_NAME', record: recordKey('DB_UNIQUE_NAME', name), text: `CONFIGURE DB_UNIQUE_NAME '${name}' CONNECT IDENTIFIER  '${identifier}';` })));
  const usesTape = defaultDevice === TAPE || tape !== null || tapeChannels.length > 0
    || TAPE_SCOPES.some(scope => recorded(recordKey(scope, TAPE)));
  const configuredDevices = inRecordOrder([
    { scope: 'DEVICE_TYPE', text: 'DISK', record: recordKey('DEVICE_TYPE', 'DISK') }, { scope: 'DEVICE_TYPE', text: TAPE, record: recordKey('DEVICE_TYPE', TAPE) },
  ]).filter(entry => recorded(entry.record ?? '')).map(entry => entry.text);
  const devices = [...new Set([...configuredDevices, defaultDevice, 'DISK', ...(usesTape ? [TAPE] : [])])];
  const perDevice = (scope: ConfiguredScope, text: (device: string, name: string) => string, selectorOf = deviceSelector): ConfigurationLine[] => {
    const entries = devices.map(device => ({ device, isStored: recorded(recordKey(scope, selectorOf(device))) }))
      .map(({ device, isStored }) => ({ isStored, entry: line(scope, `${text(device, isStored ? quoted(device) : device)};`, selectorOf(device)) }));
    return [
      ...inRecordOrder(entries.filter(({ isStored }) => isStored).map(({ entry }) => entry)),
      ...(scope === 'CONTROLFILE_AUTOBACKUP_FORMAT' ? ignoredChannels : []),
      ...entries.filter(({ isStored }) => !isStored).map(({ entry }) => entry),
    ];
  };
  const deviceTypeText = (device: string, name: string): string => {
    const settings = device === 'DISK' ? { parallelism: parallel, backupType, backupTypeFirst } : device === TAPE && tape !== null ? tape : { parallelism: 1, backupType: 'BACKUPSET', backupTypeFirst: false };
    const width = `PARALLELISM ${settings.parallelism}`;
    const type = `BACKUP TYPE TO ${settings.backupType}`;
    return `CONFIGURE DEVICE TYPE ${name} ${settings.backupTypeFirst ? `${type} ${width}` : `${width} ${type}`}`;
  };
  const settingOf = <T,>(device: string, disk: T, onTape: T | undefined, otherwise: T): T => (device === 'DISK' ? disk : device === TAPE ? onTape ?? otherwise : otherwise);

  const compressionRecorded = recorded(recordKey('COMPRESSION_ALGORITHM'));

  return [
    line('RETENTION_POLICY', `CONFIGURE RETENTION POLICY TO ${retention};`),
    line('BACKUP_OPTIMIZATION', `CONFIGURE BACKUP OPTIMIZATION ${optim};`),
    line('DEFAULT_DEVICE_TYPE', `CONFIGURE DEFAULT DEVICE TYPE TO ${quoted(defaultDevice)};`),
    line('CONTROLFILE_AUTOBACKUP', `CONFIGURE CONTROLFILE AUTOBACKUP ${cfAuto};`),
    ...perDevice('CONTROLFILE_AUTOBACKUP_FORMAT', (device, name) => `CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE ${name} TO '${settingOf(device, cfFormat, tapeSettings?.autobackupFormat, '%F')}'`),
    ...perDevice('DEVICE_TYPE', deviceTypeText, device => device),
    ...perDevice('DATAFILE_BACKUP_COPIES', (device, name) => `CONFIGURE DATAFILE BACKUP COPIES FOR DEVICE TYPE ${name} TO ${settingOf(device, dfCopies, tapeSettings?.datafileBackupCopies, 1)}`),
    ...perDevice('ARCHIVELOG_BACKUP_COPIES', (device, name) => `CONFIGURE ARCHIVELOG BACKUP COPIES FOR DEVICE TYPE ${name} TO ${settingOf(device, arCopies, tapeSettings?.archivelogBackupCopies, 1)}`),
    ...channelLines,
    line('MAXSETSIZE', `CONFIGURE MAXSETSIZE TO ${maxSize};`),
    line('ENCRYPTION_FOR_DATABASE', `CONFIGURE ENCRYPTION FOR DATABASE ${encDb};`),
    line('ENCRYPTION_ALGORITHM', `CONFIGURE ENCRYPTION ALGORITHM '${encAlg}';`),
    line('COMPRESSION_ALGORITHM', `CONFIGURE COMPRESSION ALGORITHM '${compAlg}' AS OF RELEASE 'DEFAULT' OPTIMIZE FOR LOAD ${compAlg === 'BASIC' && compOptimize && !compressionRecorded ? 'TRUE ' : compOptimize ? 'TRUE' : 'FALSE'};`),
    line('RMAN_OUTPUT', `CONFIGURE RMAN OUTPUT TO KEEP FOR ${c?.outputKeptDays ?? DEFAULT_OUTPUT_KEPT_DAYS} DAYS;`),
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
