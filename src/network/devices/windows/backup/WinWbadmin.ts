import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';
import { askLine } from '../WinCommandInput';
import type { WinFileCommandContext } from '../WinFileCommands';
import { driveLetterOf, uncRootOf } from '../windowsPath';
import { ERROR_ACCESS_DENIED } from '../win32ErrorText';
import type { ExistingFilePolicy } from './BackupImage';
import { versionIdentifier, type BackupRequest, type BackupVersion, type WindowsImageBackup } from './WindowsImageBackup';

export interface WbadminMachine {
  readonly backup: WindowsImageBackup;
  readonly mayBackUp: boolean;
  localTime(ms: number): Date;
  nowMs(): number;
  requestRestart(): void;
}

const BANNER = 'wbadmin 1.0 - Backup command-line tool\n(C) Copyright Microsoft Corporation. All rights reserved.\n';

const COMMANDS = `---- Commands Supported ----

START BACKUP              -- Runs a one-time backup.
GET VERSIONS              -- Lists details of backups that can be recovered
                              from a specified location.
GET ITEMS                 -- Lists items contained in a backup.
GET STATUS                -- Reports the status of the currently running
                              operation.
START RECOVERY            -- Runs a recovery.
START SYSTEMSTATEBACKUP   -- Runs a system state backup.
START SYSTEMSTATERECOVERY -- Runs a system state recovery.`;

const SYNTAX: Readonly<Record<string, string>> = {
  'start backup': `Syntax: WBADMIN START BACKUP
    [-backupTarget:{<BackupTargetLocation> | <TargetNetworkShare>}]
    [-include:<ItemsToInclude>]
    [-nonRecurseInclude:<ItemsToInclude>]
    [-exclude:<ItemsToExclude>]
    [-nonRecurseExclude:<ItemsToExclude>]
    [-allCritical]
    [-systemState]
    [-noVerify]
    [-user:<UserName>]
    [-password:<Password>]
    [-noInheritAcl]
    [-vssFull | -vssCopy]
    [-quiet]`,
  'get versions': `Syntax: WBADMIN GET VERSIONS
    [-backupTarget:{<BackupDestinationVolume> | <NetworkSharePath>}]
    [-machine:<BackupMachineName>]`,
  'get items': `Syntax: WBADMIN GET ITEMS
    -version:<VersionIdentifier>
    [-backupTarget:{<BackupDestinationVolume> | <NetworkSharePath>}]
    [-machine:<BackupMachineName>]`,
  'get status': 'Syntax: WBADMIN GET STATUS',
  'start recovery': `Syntax: WBADMIN START RECOVERY
    -version:<VersionIdentifier>
    -items:{<VolumesToRecover> | <AppsToRecover> | <FilesOrFoldersToRecover>}
    -itemtype:{Volume | App | File}
    [-backupTarget:{<VolumeHostingBackup> | <NetworkShareHostingBackup>}]
    [-machine:<BackupMachineName>]
    [-recoveryTarget:{<TargetVolumeForRecovery> | <TargetPathForRecovery>}]
    [-recursive]
    [-overwrite:{Overwrite | CreateCopy | Skip}]
    [-notRestoreAcl]
    [-skipBadClusterCheck]
    [-noRollForward]
    [-quiet]`,
  'start systemstatebackup': 'Syntax: WBADMIN START SYSTEMSTATEBACKUP\n    -backupTarget:<VolumeName>\n    [-quiet]',
  'start systemstaterecovery': `Syntax: WBADMIN START SYSTEMSTATERECOVERY
    -version:<VersionIdentifier>
    [-backupTarget:{<VolumeHostingBackup> | <NetworkShareHostingBackup>}]
    [-machine:<BackupMachineName>]
    [-quiet]`,
};

const OPTIONS: Readonly<Record<string, readonly string[]>> = {
  'start backup': ['backuptarget', 'include', 'exclude', 'allcritical', 'systemstate', 'noverify', 'vssfull', 'vsscopy', 'quiet'],
  'get versions': ['backuptarget', 'machine'],
  'get items': ['version', 'backuptarget', 'machine'],
  'get status': [],
  'start recovery': ['version', 'items', 'itemtype', 'backuptarget', 'machine', 'recoverytarget', 'recursive', 'overwrite', 'notrestoreacl', 'quiet'],
  'start systemstatebackup': ['backuptarget', 'quiet'],
  'start systemstaterecovery': ['version', 'backuptarget', 'machine', 'quiet'],
};

const NETWORK_NOTE = `Note: The backed up data cannot be securely protected at this destination.
Backups stored on a remote shared folder might be accessible by other
people on the network. You should only save your backups to a location
where you trust the other users who have access to the location or on a
network that has additional security precautions in place.
`;

const SYSTEM_WRITERS = ['System Writer', 'Registry Writer', 'COM+ REGDB Writer', 'WMI Writer'];

const POLICIES: Readonly<Record<string, ExistingFilePolicy>> = { overwrite: 'Overwrite', createcopy: 'CreateCopy', skip: 'Skip' };

class Refusal extends Error {}

const commaList = (text: string | undefined): string[] => (text ?? '').split(',').map(part => part.trim()).filter(part => part !== '');

function sizeText(bytes: number): string {
  const units = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return unit === 0 ? `${value} ${units[0]}` : `${value.toFixed(2)} ${units[unit]}`;
}

export async function cmdWbadmin(ctx: WinFileCommandContext, machine: WbadminMachine, args: string[]): Promise<string> {
  const output: string[] = [BANNER];
  try {
    await dispatch(ctx, machine, args, output);
  } catch (refusal) {
    if (!(refusal instanceof Refusal)) throw refusal;
    ctx.setExitCode(-1);
    output.push(`ERROR - ${refusal.message}`);
  }
  return output.join('\n');
}

async function dispatch(ctx: WinFileCommandContext, machine: WbadminMachine, args: string[], output: string[]): Promise<void> {
  if (args.length === 0) throw new Refusal('Command incomplete. See the list below.\nFor Help for this command, type WBADMIN <command> /?.\n\n' + COMMANDS);
  if (args[0] === '/?') { output.push(COMMANDS); return; }
  const verb = args.slice(0, 2).join(' ').toLowerCase();
  const syntax = SYNTAX[verb];
  if (syntax === undefined) throw new Refusal(`Command syntax incorrect. Error: ${args[1] ?? args[0]}. See the command\nsyntax below.\n\n${COMMANDS}`);
  const wrong = (text: string): Refusal => new Refusal(`Command syntax incorrect. Error: ${text}. See the command\nsyntax below.\n\n${syntax}`);
  const options = new Map<string, string>();
  for (const word of args.slice(2)) {
    const parsed = /^[-/]([A-Za-z]+)(?::(.*))?$/s.exec(word);
    if (parsed === null || !OPTIONS[verb].includes(parsed[1].toLowerCase())) throw wrong(word);
    options.set(parsed[1].toLowerCase(), (parsed[2] ?? '').replace(/^"(.*)"$/, '$1'));
  }
  if (!machine.mayBackUp) throw new Refusal(ERROR_ACCESS_DENIED);
  const need = (name: string): string => {
    const value = options.get(name.toLowerCase());
    if (value === undefined || value === '') throw wrong(`-${name}`);
    return value;
  };
  const agreed = async (question: string): Promise<boolean> => {
    if (options.has('quiet')) return true;
    output.push(question);
    const answer = await askLine(ctx, output, '[Y] Yes [N] No ');
    return (answer ?? '').trim().toLowerCase().startsWith('y');
  };
  const chosen = (): BackupVersion => {
    const version = machine.backup.find(need('version'), options.get('backuptarget'), options.get('machine'));
    if (version === null) throw new Refusal('No backup was found.');
    return version;
  };
  const shortTime = (ms: number): string => formatDotNetDate(machine.localTime(ms), 'M/d/yyyy h:mm tt');

  switch (verb) {
    case 'get versions': {
      const versions = machine.backup.versions(options.get('backuptarget'), options.get('machine'));
      if (versions.length === 0) throw new Refusal('No backup was found.\n');
      for (const version of versions) output.push(describe(version, shortTime(version.createdMs)));
      return;
    }
    case 'get items':
      output.push(itemsOf(chosen()));
      return;
    case 'get status':
      throw new Refusal('No operation is currently in progress.');
    case 'start backup':
    case 'start systemstatebackup': {
      const target = need('backupTarget');
      const request: BackupRequest = {
        target,
        include: commaList(options.get('include')).map(path => ctx.fs.normalizePath(path, ctx.cwd)).map(path => (path.length === 3 ? path.slice(0, 2) : path)),
        exclude: commaList(options.get('exclude')).map(path => ctx.fs.normalizePath(path, ctx.cwd)),
        systemState: options.has('systemstate') || verb === 'start systemstatebackup',
        bareMetal: options.has('allcritical'),
      };
      if (request.include.length === 0 && !request.systemState && !request.bareMetal) throw wrong('-include');
      if (request.include.includes(`${driveLetterOf(target)}:`)) throw wrong('-backupTarget');
      await runBackup(machine, request, output, agreed, verb === 'start systemstatebackup', shortTime);
      return;
    }
    case 'start recovery': {
      if (need('itemtype').toLowerCase() !== 'file') throw wrong(`-itemtype:${options.get('itemtype')}`);
      const existing = POLICIES[(options.get('overwrite') ?? 'CreateCopy').toLowerCase()];
      if (existing === undefined) throw wrong(`-overwrite:${options.get('overwrite')}`);
      await runRecovery(machine, chosen(), commaList(need('items')), {
        folder: options.has('recoverytarget') ? need('recoveryTarget') : null,
        recursive: options.has('recursive'), existing, restoreAcl: !options.has('notrestoreacl'),
      }, output, agreed, shortTime);
      return;
    }
    case 'start systemstaterecovery': {
      const version = chosen();
      if (!version.systemState) throw new Refusal('No backup was found.');
      if (!await agreed('Do you want to start the system state recovery operation?')) return;
      const refusal = machine.backup.recoverSystemState(version);
      if (refusal !== null) throw new Refusal(refusal);
      output.push('A computer restart is required to complete the system state recovery operation.', 'Press [Y] to restart the computer now.');
      const answer = await askLine(ctx, output, '[Y] Yes ');
      if ((answer ?? '').trim().toLowerCase().startsWith('y')) machine.requestRestart();
    }
  }
}

function describe(version: BackupVersion, time: string): string {
  const remote = uncRootOf(version.target) !== null;
  const kinds = ['Volume(s)', 'File(s)', ...(version.systemState ? ['Application(s)', 'System State'] : []), ...(version.bareMetal ? ['Bare Metal Recovery'] : [])];
  return [
    `Backup time: ${time}`,
    remote ? `Backup location: Network Share labeled ${version.target}` : `Backup target: Fixed Disk labeled ${version.target}`,
    `Version identifier: ${versionIdentifier(version.createdMs)}`,
    `Can recover: ${kinds.join(', ')}`,
    ...(version.snapshotId === undefined ? [] : [`Snapshot ID: ${version.snapshotId}`]),
    '',
  ].join('\n');
}

const itemsOf = (version: BackupVersion): string => version.volumes
  .map(({ volume, file, selections }) => `Volume ID = {${file.replace(/\.vhdx$/, '')}}\nVolume '', mounted at ${volume}${selections.includes('') ? '' : ' (Selected Files)'}\n`)
  .join('\n');

async function runBackup(
  machine: WbadminMachine, request: BackupRequest, output: string[], agreed: (question: string) => Promise<boolean>, stateOnly: boolean, shortTime: (ms: number) => string,
): Promise<void> {
  const volumes = [...new Set([...request.include.map(path => `${driveLetterOf(path)}:`), ...(request.bareMetal ? ['C:'] : [])])];
  const named = volumes.map(volume => `(${volume})${request.include.includes(volume) || (request.bareMetal && volume === 'C:') ? '' : ' (Selected Files)'}`).join(',');
  if (uncRootOf(request.target) !== null) output.push('', NETWORK_NOTE);
  output.push('Retrieving volume information...');
  output.push(stateOnly ? `This will back up the system state from volume(s) (C:) to ${request.target}.` : `This will back up ${[named, ...(request.systemState ? ['System State'] : [])].filter(Boolean).join(',')} to ${request.target}.`);
  if (!await agreed('Do you want to start the backup operation?')) return;
  const done = machine.backup.run(request);
  if (typeof done === 'string') throw new Refusal(done);
  if (!stateOnly) output.push(`The backup operation to ${request.target} is starting.`);
  output.push('Creating a shadow copy of the volumes specified for backup...');
  if (request.systemState) output.push(...SYSTEM_WRITERS.map(writer => `The backup of files reported by '${writer}' is complete.`));
  for (const volume of volumes) {
    if (request.include.includes(volume)) output.push(`Creating a backup of volume (${volume}), copied (100%).`);
    else output.push(`Please wait while files to backup for volume (${volume}) are identified.`, 'This might take several minutes.', 'Scanning the file system...', `Found (${done.files}) files.`, `Creating a backup of volume (${volume}), copied (100%).`);
  }
  output.push('Summary of the backup operation:', '------------------', '', 'The backup operation successfully completed.');
  if (request.systemState) output.push(`The backup of the system state successfully completed [${shortTime(done.version.createdMs)}].`);
  output.push(...volumes.map(volume => `The backup of volume (${volume}) completed successfully.`));
  output.push('Log of files successfully backed up:', done.log, '');
}

async function runRecovery(
  machine: WbadminMachine, version: BackupVersion, items: readonly string[],
  options: { folder: string | null; recursive: boolean; existing: ExistingFilePolicy; restoreAcl: boolean },
  output: string[], agreed: (question: string) => Promise<boolean>, shortTime: (ms: number) => string,
): Promise<void> {
  const parent = items[0].slice(0, Math.max(3, items[0].lastIndexOf('\\')));
  const folder = options.folder ?? parent;
  const shown = `${folder.replace(/\\+$/, '')}\\`;
  output.push('Retrieving volume information...', `You have chosen to recover the file(s) ${items.join(', ')} from the`, `backup created on ${shortTime(version.createdMs)} to ${folder}.`);
  if (!await agreed('Do you want to continue?')) return;
  const done = machine.backup.recover(version, items, options.folder, {
    recursive: options.recursive, existing: options.existing, restoreAcl: options.restoreAcl,
    copyPrefix: `${formatDotNetDate(machine.localTime(machine.nowMs()), 'yyyy-MM-dd HH-mm')} Copy of`,
  });
  if (typeof done === 'string') throw new Refusal(done);
  output.push('Preparing to recover files...', '');
  output.push(...items.map(item => `Successfully recovered ${item} to ${shown}.`));
  output.push(...done.failed.map(({ path, error }) => `${path}: ${error}`));
  output.push('The recovery operation completed.', 'Summary of the recovery operation:', '--------------------', '');
  output.push(...items.map(item => `Recovery of ${item} to ${shown} successfully completed.`));
  output.push(`Total bytes recovered: ${sizeText(done.bytes)}`, `Total files recovered: ${done.recovered.length}`, `Total files failed: ${done.failed.length}`, '');
  output.push('Log of files successfully recovered:', done.log, '');
}
