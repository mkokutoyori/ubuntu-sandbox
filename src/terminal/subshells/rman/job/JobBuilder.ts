/**
 * JobBuilder — declarative construction of RmanJob with the canonical
 * Oracle step messages. Each builder returns a frozen RmanJob.
 */

import type { ArchivedLogRange } from '../core/archivedLogRange';
import { simulationNowMs } from '@/network/core/SystemClock';

import type { RmanJob, JobStep } from './types';
import type { RmanOperation } from '../core/types';
import { RETENTION_POLICY_APPLIED, retentionPolicyLines } from '../core/RmanMessages';

let _jobCounter = 1;

interface RestoreOpts {
  tag?: string; preview?: boolean; summary?: boolean; validate?: boolean; header?: boolean;
  untilScn?: number; untilTime?: string; untilRestorePoint?: string; oddConvertPatterns?: number; newnames?: Record<number, string>;
}

export const JobBuilder = {
  continuingSet(job: RmanJob): RmanJob {
    return Object.freeze({ ...job, params: { ...job.params, continuesSet: 'true' } });
  },

  splitIntoPieces(job: RmanJob): RmanJob {
    return Object.freeze({ ...job, steps: Object.freeze([]), params: { ...job.params, splitPieces: 'true' } });
  },

  withSectionSize(job: RmanJob, bytes: number): RmanJob {
    return Object.freeze({ ...job, steps: Object.freeze([]), params: { ...job.params, sectionSize: String(bytes) } });
  },

  withDuplex(job: RmanJob, copies: number, formats: ReadonlyArray<string> = []): RmanJob {
    return Object.freeze({ ...job, params: { ...job.params, duplex: String(copies), ...(formats.length > 1 ? { formats: JSON.stringify(formats) } : {}) } });
  },

  withCompressionAlgorithm(job: RmanJob, algorithm: string): RmanJob {
    return Object.freeze({ ...job, params: { ...job.params, compressionAlgorithm: algorithm } });
  },

  withDestination(job: RmanJob, destination: string): RmanJob {
    return Object.freeze({ ...job, params: { ...job.params, destination } });
  },

  withSystemFiles(job: RmanJob, systemFiles: 'controlfile' | 'controlfile and spfile'): RmanJob {
    return Object.freeze({ ...job, params: { ...job.params, systemFiles } });
  },

  withRate(job: RmanJob, bytesPerSecond: number): RmanJob {
    return Object.freeze({ ...job, params: { ...job.params, rate: String(bytesPerSecond) } });
  },

  withFilesPerSet(job: RmanJob, filesPerSet: number): RmanJob {
    return Object.freeze({ ...job, params: { ...job.params, filesPerSet: String(filesPerSet) } });
  },

  withMaxSetSize(job: RmanJob, bytes: number): RmanJob {
    return Object.freeze({ ...job, params: { ...job.params, maxSetSize: String(bytes) } });
  },

  refused(job: RmanJob, refusal: string): RmanJob {
    return Object.freeze({ ...job, steps: Object.freeze([]), params: { ...job.params, refusal } });
  },

  onTape(job: RmanJob, deviceType = 'SBT'): RmanJob {
    return Object.freeze({ ...job, steps: Object.freeze([]), params: { ...job.params, deviceType } });
  },

  withBanner(job: RmanJob, banner: { start: boolean; finish: boolean }): RmanJob {
    return Object.freeze({
      ...job,
      params: {
        ...job.params,
        ...(banner.start ? {} : { withoutStartBanner: 'true' }),
        ...(banner.finish ? {} : { withoutFinishBanner: 'true' }),
      },
    });
  },

  backupDatabase(opts: {
    tag?: string; format?: string; compressed?: boolean; deleteInput?: boolean; skipReadOnly?: boolean; skipOffline?: boolean; skipInaccessible?: boolean; notBackedUpSince?: string;
    keepForever?: boolean; keepUntilTime?: string; keepLogs?: 'required' | 'none';
    maxPieceSize?: number; encrypted?: boolean;
    notBackedUpNTimes?: number;
    excludeTablespaces?: ReadonlyArray<string>;
    asCopy?: boolean;
    maxCorrupt?: string;
    refusal?: string;
  } = {}): RmanJob {
    const params: Record<string, string> = {};
    if (opts.refusal)          params.refusal       = opts.refusal;
    if (opts.maxCorrupt)       params.maxCorrupt    = opts.maxCorrupt;
    if (opts.tag)              params.tag           = opts.tag;
    if (opts.format)           params.format        = opts.format;
    if (opts.compressed)       params.compressed    = 'true';
    if (opts.deleteInput)      params.deleteInput   = 'true';
    if (opts.skipReadOnly)     params.skipReadOnly  = 'true';
    if (opts.skipOffline)      params.skipOffline   = 'true';
    if (opts.skipInaccessible) params.skipInaccessible = 'true';
    if (opts.notBackedUpSince) params.notBackedUpSince = opts.notBackedUpSince;
    if (opts.keepForever)      params.keepForever   = 'true';
    if (opts.keepUntilTime)    params.keepUntilTime = opts.keepUntilTime;
    if (opts.keepLogs) params.keepLogs = opts.keepLogs;
    if (opts.maxPieceSize !== undefined) params.maxPieceSize = String(opts.maxPieceSize);
    if (opts.encrypted)        params.encrypted     = 'true';
    if (opts.notBackedUpNTimes !== undefined) params.notBackedUpNTimes = String(opts.notBackedUpNTimes);
    if (opts.excludeTablespaces && opts.excludeTablespaces.length > 0) {
      params.excludeTablespaces = opts.excludeTablespaces.map(s => s.toUpperCase()).join(',');
    }
    if (opts.asCopy) params.asCopy = 'true';
    return _make('BACKUP_DATABASE', opts.asCopy || opts.keepForever || opts.refusal || opts.deleteInput || opts.skipReadOnly || opts.skipOffline || opts.skipInaccessible || opts.notBackedUpSince || opts.notBackedUpNTimes !== undefined ? [] : [
      { name: 'start_backup',  pct: 10, message: `channel ORA_DISK_1: starting${opts.compressed ? ' compressed' : ''} full datafile backup set` },
      { name: 'specify_files', pct: 20, message: 'channel ORA_DISK_1: specifying datafile(s) in backup set' },
    ], params);
  },

  backupArchivelog(opts: { skipInaccessible?: boolean; plusArchivelog?: boolean; deleteInput?: boolean; deletionRule?: string; tag?: string; format?: string; range?: ArchivedLogRange; archiveCurrent?: boolean; notBackedUpNTimes?: number; keepForever?: boolean; keepUntilTime?: string; keepLogs?: 'required' | 'none' } = {}): RmanJob {
    const params: Record<string, string> = {};
    if (opts.keepForever) params.keepForever = 'true';
    if (opts.keepUntilTime) params.keepUntilTime = opts.keepUntilTime;
    if (opts.keepLogs) params.keepLogs = opts.keepLogs;
    if (opts.deleteInput)        params.deleteInput = 'true';
    if (opts.deletionRule)       params.deletionRule = opts.deletionRule;
    if (opts.tag)                params.tag         = opts.tag;
    if (opts.format)             params.format      = opts.format;
    if (opts.skipInaccessible)   params.skipInaccessible = 'true';
    if (opts.plusArchivelog)     params.plusArchivelog = 'true';
    if (opts.range?.fromScn !== undefined)       params.fromScn       = String(opts.range.fromScn);
    if (opts.range?.untilScn !== undefined)      params.untilScn      = String(opts.range.untilScn);
    if (opts.range?.fromSequence !== undefined)  params.fromSequence  = String(opts.range.fromSequence);
    if (opts.range?.untilSequence !== undefined) params.untilSequence = String(opts.range.untilSequence);
    if (opts.range?.sequence !== undefined)      params.sequence      = String(opts.range.sequence);
    if (opts.range?.thread !== undefined)        params.thread        = String(opts.range.thread);
    if (opts.archiveCurrent)                     params.archiveCurrent = 'true';
    if (opts.notBackedUpNTimes !== undefined)    params.notBackedUpNTimes = String(opts.notBackedUpNTimes);
    return _make('BACKUP_ARCHIVELOG', [], params);
  },

  /** Incremental level 0 (full baseline) or level 1 (changes since 0). */
  backupIncremental(level: number, opts: { skipReadOnly?: boolean; skipOffline?: boolean; skipInaccessible?: boolean; tag?: string; format?: string; cumulative?: boolean; compressed?: boolean; notBackedUpNTimes?: number; maxCorrupt?: string; forRecoverOfCopy?: boolean; tablespaces?: ReadonlyArray<string>; fileNos?: ReadonlyArray<number>; keepForever?: boolean; keepUntilTime?: string; keepLogs?: 'required' | 'none' } = {}): RmanJob {
    const params: Record<string, string> = { incrementalLevel: String(level) };
    if (opts.keepForever) params.keepForever = 'true';
    if (opts.keepUntilTime) params.keepUntilTime = opts.keepUntilTime;
    if (opts.keepLogs) params.keepLogs = opts.keepLogs;
    if (opts.tablespaces && opts.tablespaces.length > 0) params.tablespace = opts.tablespaces.map(s => s.toUpperCase()).join(',');
    if (opts.fileNos && opts.fileNos.length > 0) params.fileNo = opts.fileNos.join(',');
    if (opts.maxCorrupt) params.maxCorrupt = opts.maxCorrupt;
    if (opts.forRecoverOfCopy) params.forRecoverOfCopy = 'true';
    if (opts.tag) params.tag = opts.tag;
    if (opts.format) params.format = opts.format;
    if (opts.cumulative) params.cumulative = 'true';
    if (opts.skipReadOnly) params.skipReadOnly = 'true';
    if (opts.skipOffline) params.skipOffline = 'true';
    if (opts.skipInaccessible) params.skipInaccessible = 'true';
    if (opts.compressed) params.compressed = 'true';
    if (opts.notBackedUpNTimes !== undefined) params.notBackedUpNTimes = String(opts.notBackedUpNTimes);
    return _make('BACKUP_DATABASE', !opts.forRecoverOfCopy || (level !== 0 && level !== 1) ? [] : [
      { name: 'start_backup',  pct: 10, message: `channel ORA_DISK_1: starting incremental level ${level} datafile backup set` },
      { name: 'specify_files', pct: 20, message: 'channel ORA_DISK_1: specifying datafile(s) in backup set' },
    ], params);
  },

  autobackupControlfile(opts: { format?: string } = {}): RmanJob {
    const params: Record<string, string> = { what: 'controlfile', autobackup: 'true' };
    if (opts.format) params.format = opts.format;
    return _make('AUTOBACKUP_CONTROLFILE', [], params);
  },

  backupControlfile(opts: { tag?: string; format?: string; asCopy?: boolean; keepForever?: boolean; keepUntilTime?: string; keepLogs?: 'required' | 'none'; withSpfile?: boolean; continuesSet?: boolean } = {}): RmanJob {
    const params: Record<string, string> = { what: 'controlfile' };
    if (opts.continuesSet) params.continuesSet = 'true';
    if (opts.withSpfile) params.withSpfile = 'true';
    if (opts.keepForever) params.keepForever = 'true';
    if (opts.keepUntilTime) params.keepUntilTime = opts.keepUntilTime;
    if (opts.keepLogs) params.keepLogs = opts.keepLogs;
    if (opts.tag) params.tag = opts.tag;
    if (opts.format) params.format = opts.format;
    if (opts.asCopy) params.asCopy = 'true';
    return _make('BACKUP_DATABASE', opts.asCopy ? [] : [
      { name: 'start_backup',  pct: 10, message: 'channel ORA_DISK_1: starting full datafile backup set' },
      { name: 'specify_files', pct: 20, message: 'channel ORA_DISK_1: specifying datafile(s) in backup set' },
      { name: 'controlfile',   pct: 50, message: 'including current control file in backup set' },
      ...(opts.withSpfile ? [{ name: 'spfile', pct: 55, message: 'including current SPFILE in backup set' }] : []),
    ], params);
  },

  /** BACKUP VALIDATE DATABASE — no piece written, no catalog change. */
  /** VALIDATE (12c+) — scope-aware validation without backup write. */
  validate(opts: {
    scope: 'DATABASE' | 'TABLESPACE' | 'DATAFILE' | 'BACKUPSET' | 'CONTROLFILE' | 'SPFILE' | 'COPY' | 'CONTROLFILECOPY' | 'ARCHIVELOG' | 'RECOVERY_AREA' | 'RECOVERY_FILES' | 'PLUGGABLE';
    allFiles?: boolean;
    pluggable?: string;
    skipReadOnly?: boolean;
    skipInaccessible?: boolean;
    skipOffline?: boolean;
    tablespace?: string;
    copyPath?: string;
    fileNo?: number;
    sectionSize?: number;
    blocks?: readonly number[];
    bsKey?: number;
    checkLogical?: boolean;
    /** `BACKUP VALIDATE` lit les memes fichiers et n'ecrit aucune piece :
     *  seules ses lignes de banniere different de `VALIDATE`. */
    flavor?: 'BACKUP' | 'VALIDATE';
  }): RmanJob {
    const params: Record<string, string> = { validate: 'true', validateScope: opts.scope };
    if (opts.checkLogical) params.checkLogical = 'true';
    if (opts.pluggable !== undefined) params.pluggable = opts.pluggable;
    if (opts.skipReadOnly) params.skipReadOnly = 'true';
    if (opts.skipInaccessible) params.skipInaccessible = 'true';
    if (opts.skipOffline) params.skipOffline = 'true';
    if (opts.allFiles) params.allFiles = 'true';
    if (opts.tablespace) params.tablespace = opts.tablespace.toUpperCase();
    if (opts.fileNo !== undefined) params.fileNo = String(opts.fileNo);
    if (opts.sectionSize !== undefined && opts.sectionSize > 0) params.sectionSize = String(opts.sectionSize);
    if (opts.blocks !== undefined) params.blocks = opts.blocks.join(',');
    if (opts.bsKey !== undefined)  params.bsKey  = String(opts.bsKey);
    if (opts.copyPath !== undefined) params.copyPath = opts.copyPath;
    if (opts.flavor === 'BACKUP') {
      return _make('BACKUP_DATABASE', opts.scope === 'CONTROLFILE' || opts.scope === 'SPFILE' ? [] : [
        { name: 'start_validate', pct: 10, message: 'channel ORA_DISK_1: starting full datafile backup set' },
        { name: 'validate_what', pct: 60, message: 'channel ORA_DISK_1: specifying datafile(s) in backup set' },
      ], params);
    }
    return _make('VALIDATE', ['BACKUPSET', 'CONTROLFILE', 'SPFILE', 'COPY', 'CONTROLFILECOPY', 'ARCHIVELOG', 'RECOVERY_AREA', 'RECOVERY_FILES', 'PLUGGABLE'].includes(opts.scope) ? [] : [
      { name: 'start_validate', pct: 10, message: 'channel ORA_DISK_1: starting validation of datafile' },
      { name: 'validate_what',  pct: 60, message: 'channel ORA_DISK_1: specifying datafile(s) for validation' },
    ], params);
  },

  validateArchivedLogsAsBackup(opts: { afterSequence?: number } = {}): RmanJob {
    const params: Record<string, string> = { validate: 'true', validateScope: 'ARCHIVELOG', backupFlavor: 'true', archiveCurrent: 'true' };
    if (opts.afterSequence !== undefined) params.afterSequence = String(opts.afterSequence);
    return _make('BACKUP_DATABASE', [], params);
  },

  backupDatafile(fileNos: number | ReadonlyArray<number>, opts: { tag?: string; format?: string; maxPieceSize?: number; compressed?: boolean; deleteInput?: boolean; skipReadOnly?: boolean; skipOffline?: boolean; skipInaccessible?: boolean; notBackedUpSince?: string; asCopy?: boolean; notBackedUpNTimes?: number; maxCorrupt?: string; keepForever?: boolean; keepUntilTime?: string; keepLogs?: 'required' | 'none' } = {}): RmanJob {
    const list = Array.isArray(fileNos) ? fileNos : [fileNos as number];
    const params: Record<string, string> = { fileNo: list.join(',') };
    if (opts.keepForever) params.keepForever = 'true';
    if (opts.keepUntilTime) params.keepUntilTime = opts.keepUntilTime;
    if (opts.keepLogs) params.keepLogs = opts.keepLogs;
    if (opts.maxCorrupt) params.maxCorrupt = opts.maxCorrupt;
    if (opts.tag)        params.tag        = opts.tag;
    if (opts.format)     params.format     = opts.format;
    if (opts.compressed) params.compressed = 'true';
    if (opts.deleteInput) params.deleteInput = 'true';
    if (opts.maxPieceSize !== undefined) params.maxPieceSize = String(opts.maxPieceSize);
    if (opts.skipReadOnly) params.skipReadOnly = 'true';
    if (opts.skipOffline) params.skipOffline = 'true';
    if (opts.skipInaccessible) params.skipInaccessible = 'true';
    if (opts.notBackedUpSince) params.notBackedUpSince = opts.notBackedUpSince;
    if (opts.asCopy)     params.asCopy     = 'true';
    if (opts.notBackedUpNTimes !== undefined) params.notBackedUpNTimes = String(opts.notBackedUpNTimes);
    return _make('BACKUP_DATABASE', opts.asCopy || opts.keepForever || opts.deleteInput || opts.skipReadOnly || opts.skipOffline || opts.skipInaccessible || opts.notBackedUpSince || opts.notBackedUpNTimes !== undefined ? [] : [
      { name: 'start_backup',  pct: 10, message: `channel ORA_DISK_1: starting${opts.compressed ? ' compressed' : ''} full datafile backup set` },
      { name: 'specify_file',  pct: 20, message: 'channel ORA_DISK_1: specifying datafile(s) in backup set' },
    ], params);
  },

  backupSpfile(opts: { tag?: string; format?: string; keepForever?: boolean; keepUntilTime?: string; keepLogs?: 'required' | 'none' } = {}): RmanJob {
    const params: Record<string, string> = { what: 'spfile' };
    if (opts.keepForever) params.keepForever = 'true';
    if (opts.keepUntilTime) params.keepUntilTime = opts.keepUntilTime;
    if (opts.keepLogs) params.keepLogs = opts.keepLogs;
    if (opts.tag)    params.tag    = opts.tag;
    if (opts.format) params.format = opts.format;
    return _make('BACKUP_DATABASE', [
      { name: 'start_backup', pct: 10, message: 'channel ORA_DISK_1: starting full datafile backup set' },
      { name: 'specify_files', pct: 20, message: 'channel ORA_DISK_1: specifying datafile(s) in backup set' },
      { name: 'spfile',       pct: 50, message: 'including current SPFILE in backup set' },
    ], params);
  },

  backupTablespace(tsName: string | ReadonlyArray<string>, opts: { tag?: string; format?: string; maxPieceSize?: number; asCopy?: boolean; compressed?: boolean; deleteInput?: boolean; skipReadOnly?: boolean; skipOffline?: boolean; skipInaccessible?: boolean; notBackedUpSince?: string; notBackedUpNTimes?: number; maxCorrupt?: string; keepForever?: boolean; keepUntilTime?: string; keepLogs?: 'required' | 'none' } = {}): RmanJob {
    const list = (Array.isArray(tsName) ? tsName : [tsName as string]).map(s => s.toUpperCase());
    const params: Record<string, string> = { tablespace: list.join(',') };
    if (opts.keepForever) params.keepForever = 'true';
    if (opts.keepUntilTime) params.keepUntilTime = opts.keepUntilTime;
    if (opts.keepLogs) params.keepLogs = opts.keepLogs;
    if (opts.maxCorrupt) params.maxCorrupt = opts.maxCorrupt;
    if (opts.tag)    params.tag    = opts.tag;
    if (opts.format) params.format = opts.format;
    if (opts.asCopy) params.asCopy = 'true';
    if (opts.compressed) params.compressed = 'true';
    if (opts.deleteInput) params.deleteInput = 'true';
    if (opts.maxPieceSize !== undefined) params.maxPieceSize = String(opts.maxPieceSize);
    if (opts.skipReadOnly) params.skipReadOnly = 'true';
    if (opts.skipOffline) params.skipOffline = 'true';
    if (opts.skipInaccessible) params.skipInaccessible = 'true';
    if (opts.notBackedUpSince) params.notBackedUpSince = opts.notBackedUpSince;
    if (opts.notBackedUpNTimes !== undefined) params.notBackedUpNTimes = String(opts.notBackedUpNTimes);
    return _make('BACKUP_TABLESPACE', opts.asCopy || opts.keepForever || opts.deleteInput || opts.skipReadOnly || opts.skipOffline || opts.skipInaccessible || opts.notBackedUpSince || opts.notBackedUpNTimes !== undefined ? [] : [
      { name: 'start_backup', pct: 10, message: `channel ORA_DISK_1: starting${opts.compressed ? ' compressed' : ''} full datafile backup set` },
      { name: 'backup_ts',    pct: 50, message: 'channel ORA_DISK_1: specifying datafile(s) in backup set' },
    ], params);
  },

  backupCopies(opts: { scope: 'database' | 'datafile' | 'tablespace' | 'all' | 'name' | 'controlfile'; fileNos?: ReadonlyArray<number>; tablespaces?: ReadonlyArray<string>; copyPath?: string; copyPaths?: ReadonlyArray<string>; tag?: string; format?: string }): RmanJob {
    const params: Record<string, string> = { copies: opts.scope };
    if (opts.copyPaths !== undefined) params.copyPaths = opts.copyPaths.join('\n');
    if (opts.fileNos) params.fileNo = opts.fileNos.join(',');
    if (opts.tablespaces) params.tablespace = opts.tablespaces.join(',');
    if (opts.copyPath !== undefined) params.copyPath = opts.copyPath;
    if (opts.tag) params.tag = opts.tag;
    if (opts.format) params.format = opts.format;
    return _make('BACKUP_DATABASE', [], params);
  },

  backupBackupsets(opts: { keys?: ReadonlyArray<number>; fromTag?: string; completed?: string; notBackedUpNTimes?: number; deleteInput?: boolean; format?: string; destination?: string; fraOnly?: boolean }): RmanJob {
    const params: Record<string, string> = { what: 'backupsets' };
    if (opts.fraOnly) params.fraOnly = 'true';
    if (opts.keys !== undefined) params.keys = opts.keys.join(',');
    if (opts.fromTag !== undefined) params.fromTag = opts.fromTag;
    if (opts.completed !== undefined) params.completed = opts.completed;
    if (opts.notBackedUpNTimes !== undefined) params.notBackedUpNTimes = String(opts.notBackedUpNTimes);
    if (opts.deleteInput) params.deleteInput = 'true';
    if (opts.format) params.format = opts.format;
    if (opts.destination !== undefined) params.destination = opts.destination;
    return _make('BACKUP_DATABASE', [], params);
  },

  /** BACKUP RECOVERY AREA — sauve toute la FRA (FULL+archives+CF). */
  backupRecoveryArea(opts: { tag?: string; format?: string; destination?: string } = {}): RmanJob {
    const params: Record<string, string> = { what: 'recoveryArea' };
    if (opts.destination !== undefined) params.destination = opts.destination;
    if (opts.tag)    params.tag    = opts.tag;
    if (opts.format) params.format = opts.format;
    return _make('BACKUP_DATABASE', [], params);
  },

  restoreDatabase(opts: RestoreOpts = {}): RmanJob {
    const params: Record<string, string> = {};
    if (opts.tag)      params.tag      = opts.tag;
    if (opts.preview)  params.preview  = 'true';
    if (opts.summary)  params.summary  = 'true';
    if (opts.validate) params.validate = 'true';
    if (opts.header)   params.header   = 'true';
    if (opts.untilScn !== undefined)  params.untilScn  = String(opts.untilScn);
    if (opts.untilTime !== undefined) params.untilTime = opts.untilTime;
    if (opts.untilRestorePoint !== undefined) params.untilRestorePoint = opts.untilRestorePoint;
    if (opts.oddConvertPatterns !== undefined) params.oddConvertPatterns = String(opts.oddConvertPatterns);
    if (opts.newnames !== undefined) params.newnames = JSON.stringify(opts.newnames);
    return _make('RESTORE_DATABASE', [], Object.keys(params).length ? params : undefined);
  },

  restoreTablespace(ts: string, opts: RestoreOpts = {}): RmanJob {
    const params: Record<string, string> = { tablespace: ts.toUpperCase() };
    if (opts.tag)      params.tag      = opts.tag;
    if (opts.preview)  params.preview  = 'true';
    if (opts.summary)  params.summary  = 'true';
    if (opts.validate) params.validate = 'true';
    if (opts.header)   params.header   = 'true';
    if (opts.untilScn !== undefined)  params.untilScn  = String(opts.untilScn);
    if (opts.untilTime !== undefined) params.untilTime = opts.untilTime;
    if (opts.untilRestorePoint !== undefined) params.untilRestorePoint = opts.untilRestorePoint;
    if (opts.oddConvertPatterns !== undefined) params.oddConvertPatterns = String(opts.oddConvertPatterns);
    if (opts.newnames !== undefined) params.newnames = JSON.stringify(opts.newnames);
    return _make('RESTORE_DATABASE', [], params);
  },

  restoreDatafile(fileNos: number | ReadonlyArray<number>, opts: RestoreOpts = {}): RmanJob {
    const params: Record<string, string> = { fileNo: (Array.isArray(fileNos) ? fileNos : [fileNos as number]).join(',') };
    if (opts.tag)      params.tag      = opts.tag;
    if (opts.preview)  params.preview  = 'true';
    if (opts.summary)  params.summary  = 'true';
    if (opts.validate) params.validate = 'true';
    if (opts.header)   params.header   = 'true';
    if (opts.untilScn !== undefined)  params.untilScn  = String(opts.untilScn);
    if (opts.untilTime !== undefined) params.untilTime = opts.untilTime;
    if (opts.untilRestorePoint !== undefined) params.untilRestorePoint = opts.untilRestorePoint;
    if (opts.oddConvertPatterns !== undefined) params.oddConvertPatterns = String(opts.oddConvertPatterns);
    if (opts.newnames !== undefined) params.newnames = JSON.stringify(opts.newnames);
    return _make('RESTORE_DATABASE', [], params);
  },

  restoreArchivelog(range: { fromSequence?: number; untilSequence?: number; sequence?: number; thread?: number; fromScn?: number; untilScn?: number; fromTime?: number; untilTime?: number; like?: string; timeError?: string; validate?: boolean; preview?: boolean; summary?: boolean; statement?: string } = {}): RmanJob {
    const params: Record<string, string> = {};
    if (range.timeError !== undefined) params.timeError = range.timeError;
    if (range.validate) params.validate = 'true';
    if (range.summary) params.summary = 'true';
    if (range.preview) params.preview = 'true';
    if (range.like !== undefined) params.like = range.like;
    if (range.statement !== undefined) params.statement = range.statement;
    for (const key of ['fromSequence', 'untilSequence', 'sequence', 'thread', 'fromScn', 'untilScn', 'fromTime', 'untilTime'] as const) {
      if (range[key] !== undefined) params[key] = String(range[key]);
    }
    return _make('RESTORE_ARCHIVELOG', [], Object.keys(params).length ? params : undefined);
  },

  duplicateDatabase(targetDbName: string, auxnames: ReadonlyMap<number, string> = new Map()): RmanJob {
    return _make('DUPLICATE_DATABASE', [
      { name: 'set_auxiliary',    pct: 20, message: `contents of Memory Script: { set newname for datafiles }` },
      { name: 'restore_clone',    pct: 60, message: 'restore clone database' },
      { name: 'switch_clone',     pct: 80, message: 'switch clone datafile' },
    ], { auxiliary: targetDbName, ...(auxnames.size === 0 ? {} : { auxnames: [...auxnames].map(([fileNo, name]) => `${fileNo}=${name}`).join('\n') }) });
  },

  duplicateForStandby(opts: {
    fromActive?: boolean; doRecover?: boolean; noFilenameCheck?: boolean;
  } = {}): RmanJob {
    const params: Record<string, string> = { forStandby: 'true' };
    if (opts.fromActive)      params.fromActive      = 'true';
    if (opts.doRecover)       params.doRecover       = 'true';
    if (opts.noFilenameCheck) params.noFilenameCheck = 'true';
    const steps: JobStep[] = [
      { name: 'standby_controlfile', pct: 25,
        message: 'contents of Memory Script:\n{\n   restore clone standby controlfile;\n'
          + '   sql clone "alter database mount standby database";\n}\nexecuting Memory Script' },
    ];
    if (opts.fromActive) {
      steps.push({ name: 'copy_active', pct: 50, message: 'duplicating Online Logs' });
    }
    return _make('DUPLICATE_DATABASE', steps, params);
  },

  flashbackDatabase(opts: { kind: 'SCN' | 'TIME' | 'SEQUENCE' | 'RESTORE_POINT' | 'RESETLOGS'; value?: string; thread?: number; before: boolean; preview?: boolean }): RmanJob {
    const params: Record<string, string> = { flashbackKind: opts.kind, before: String(opts.before) };
    if (opts.value !== undefined) params.flashbackValue = opts.value;
    if (opts.thread !== undefined) params.thread = String(opts.thread);
    if (opts.preview) params.preview = 'true';
    return _make('FLASHBACK_DATABASE', [], params);
  },

  recoverDatabase(opts: {
    untilScn?: number; untilTime?: string; untilCancel?: boolean; untilRestorePoint?: string;
    tablespace?: string; fileNo?: number | ReadonlyArray<number>; noRedo?: boolean; preview?: boolean;
  } = {}): RmanJob {
    const params: Record<string, string> = {};
    if (opts.noRedo) return _make('RECOVER_DATABASE', [], { noRedo: 'true' });
    if (opts.untilScn !== undefined)  params.untilScn   = String(opts.untilScn);
    if (opts.untilTime !== undefined) params.untilTime  = opts.untilTime;
    if (opts.untilCancel)             params.untilCancel = 'true';
    if (opts.untilRestorePoint !== undefined) params.untilRestorePoint = opts.untilRestorePoint;
    if (opts.tablespace !== undefined) params.tablespace = opts.tablespace.toUpperCase();
    if (opts.fileNo     !== undefined) params.fileNo     = (Array.isArray(opts.fileNo) ? opts.fileNo : [opts.fileNo as number]).join(',');
    if (opts.preview) params.preview = 'true';
    return _make('RECOVER_DATABASE', [], params);
  },

  crosscheck(
    scope: 'BACKUP' | 'ARCHIVELOG' | 'COPY' | 'DATAFILECOPY' | 'CONTROLFILECOPY' = 'BACKUP',
    of: { fileNos?: string; tablespaces?: string; setKeys?: string; pieceKeys?: string; logs?: string; emptyMessage?: string; withoutLogs?: boolean } = {},
  ): RmanJob {
    const params: Record<string, string> = { scope };
    if (of.fileNos) params.fileNos = of.fileNos;
    if (of.tablespaces) params.tablespaces = of.tablespaces;
    if (of.setKeys) params.setKeys = of.setKeys;
    if (of.withoutLogs) params.withoutLogs = 'true';
    if (of.pieceKeys) params.pieceKeys = of.pieceKeys;
    if (of.logs) params.logs = of.logs;
    if (of.emptyMessage) params.emptyMessage = of.emptyMessage;
    return _make('CROSSCHECK', [], params);
  },

  blockRecover(opts: { scope: 'CORRUPTION_LIST' | 'DATAFILE'; fileNo?: number; blocks?: ReadonlyArray<{ readonly fileNo: number; readonly block: number }>; tag?: string; source?: 'BACKUPSET' | 'DATAFILECOPY'; until?: { scn?: number; time?: string; sequence?: number } }): RmanJob {
    const params: Record<string, string> = { blockScope: opts.scope };
    if (opts.fileNo !== undefined) params.fileNo = String(opts.fileNo);
    if (opts.blocks !== undefined) params.blocks = opts.blocks.map(({ fileNo, block }) => `${fileNo}:${block}`).join(',');
    if (opts.tag !== undefined) params.fromTag = opts.tag;
    if (opts.source !== undefined) params.blockSource = opts.source;
    if (opts.until?.scn !== undefined) params.untilScn = String(opts.until.scn);
    if (opts.until?.time !== undefined) params.untilTime = opts.until.time;
    if (opts.until?.sequence !== undefined) params.untilSequence = String(opts.until.sequence);
    return _make('BLOCK_RECOVER', [], params);
  },

  recoverCopy(opts: { tag?: string; fileNo?: number } = {}): RmanJob {
    const params: Record<string, string> = {};
    if (opts.tag) params.tag = opts.tag;
    if (opts.fileNo !== undefined) params.fileNo = String(opts.fileNo);
    return _make('RECOVER_COPY', [], params);
  },

  deleteExpired(): RmanJob {
    return _make('DELETE_EXPIRED', []);
  },

  /**
   * deleteObsolete with an explicit set of bsKeys to delete. Callers
   * (DeleteCommand) compute the list via the active IRetentionPolicy.
   */
  deleteObsolete(setKeys: number[] = [], emptyMessage?: string, mode: { retention?: boolean; requireKeys?: boolean; policyDescription?: string; listing?: ReadonlyArray<string>; preview?: boolean; expired?: boolean; silentListing?: boolean; logRecids?: ReadonlyArray<number>; uncatalog?: boolean } = {}): RmanJob {
    const params: Record<string, string> = { setKeys: setKeys.join(',') };
    if (emptyMessage) params.emptyMessage = emptyMessage;
    if (mode.requireKeys) params.requireKeys = 'true';
    if (mode.preview) params.preview = 'true';
    if (mode.expired) params.expired = 'true';
    if (mode.uncatalog) params.uncatalog = 'true';
    if (mode.logRecids !== undefined && mode.logRecids.length > 0) params.obsoleteLogs = mode.logRecids.join(',');
    if (mode.retention || mode.silentListing) params.pieceListing = 'false';
    return _make('DELETE_OBSOLETE', mode.retention ? [
      ...(mode.policyDescription ? retentionPolicyLines(mode.policyDescription) : [RETENTION_POLICY_APPLIED]).map((message, index) => (
        { name: index === 0 ? 'retention_policy' : 'retention_policy_value', pct: 30 + 10 * index, message, beforeChannel: true })),
      ...(mode.listing && mode.listing.length > 0
        ? [{ name: 'obsolete_listing', pct: 70, message: ['Deleting the following obsolete backups and copies:', ...mode.listing].join('\n') }]
        : []),
    ] : [], params);
  },
};

function _make(
  operation: RmanOperation,
  steps: JobStep[],
  params?: Record<string, string>,
): RmanJob {
  return Object.freeze({
    id:        `JOB-${_jobCounter++}`,
    operation,
    steps:     Object.freeze(steps.map(s => Object.freeze({ ...s }))),
    startedAt: simulationNowMs(),
    params:    params ? Object.freeze({ ...params }) : undefined,
  });
}
