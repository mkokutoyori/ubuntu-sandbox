/**
 * RmanJobEngine — orchestrates a RmanJob end-to-end.
 *
 * Lifecycle for every job:
 *   1. JOB_STARTED on the bus.
 *   2. Channel pool allocation (emits CHANNEL_ALLOCATED). On failure →
 *      JOB_FAILED + ok(undefined).
 *   3. Each step emits PROGRESS_UPDATED in order.
 *   4. Operation-specific work emits BACKUP_PIECE_CREATED, BACKUP_SET_
 *      COMPLETE, RESTORE_DATAFILE_*, RECOVER_*, CROSSCHECK_DONE,
 *      CATALOG_UPDATED (via the catalog's own stream forwarded by the
 *      session).
 *   5. Channel release (in finally) emits CHANNEL_RELEASED.
 *   6. JOB_COMPLETED on success; JOB_FAILED on any step error.
 *
 * The engine never throws — every error becomes a JOB_FAILED event.
 */


import { dbUniqueNameOf } from '../core/databaseRole';
import { KEPT_FOREVER, keepAttributes, type KeepLimit } from '../catalog/keep';
import { recidOf } from '../catalog/recovery/CatalogedRepository';
import { rangesWithoutBlocks, type DamagedBlock } from '@/database/oracle/storage/DamagedBlocks';
import { renderDatafileImage } from '@/database/oracle/storage/DatafileImage';
import { openNoarchivelogBackupIsAllowed } from './NoarchivelogBackupPolicy';
import { ok, err, type Result } from '../core/Result';
import { rmanErrorMessage, type RmanError } from '../core/RmanError';
import type { IRmanJobEngine } from './IRmanJobEngine';
import type { IChannelPool } from '../channel/IChannelPool';
import type { IRmanCatalogRepository } from '../catalog/IRmanCatalogRepository';
import { catalogRecoveryAreaFiles, rememberUncataloged } from '../commands/CatalogCommand';
import { IMPLICIT_CROSSCHECK_STEP } from '../core/automaticChannelSession';
import type {
  IRmanOracleContext, ArchivedLogRecord, BlockCorruptionType, DatafileInfo,
} from '../integration/IRmanOracleContext';
import {
  bannerIsIntact, restoreFailureLines, validateBackupPiece, checkBackupPieceHeader, damagedDatafileBlocks, datafileFault, setValidationLines, setValidationOpening, type PieceVerdict,
} from '../core/pieceValidation';
import { archivedLogFromPath } from '../core/archivedLogNaming';
import type { RmanEventBus } from '../reactive/RmanEventBus';
import type { RmanJob } from './types';
import type { RmanEvent, ValidatedFile } from '../core/types';
import type { ArchivedLogEntry, DatafileEntry, BackupSet, BackupPiece } from '../catalog/types';
import { BackupSetFactory } from '../catalog/BackupSetFactory';
import { RmanTag } from '../values/RmanTag';
import { Scn } from '../values/Scn';
import { dropBackupSet } from '../core/dropBackupSet';
import { archivedLogStamp, formatElapsed, formatFailureTime, formatOracleDate, generatePieceName, oracleStamp, rmanCurrentScn, rmanNowMs, rmanWall, rmanWallDay, simulateBackupElapsedMs } from '../core/pureUtils';
import { omfDatafileCopyPath, type OmfBackupKind } from '@/database/oracle/storage/OracleManagedFiles';
import { ORACLE_CONFIG, ORACLE_ERRORS, oracleError, oracleErrorCode, missingFileOsLines, osAdditionalInformation } from '@/database/oracle/OracleConfig';
import { NOTHING_TO_VALIDATE, NO_ARCHIVED_LOG, excludedFromWholeBackup, NO_BACKUP, NO_BACKUP_SET, NO_CONTROLFILE_COPY, NO_DATAFILE_COPY, copiesInListingOrder } from '../core/datafileCopyListing';
import { datafileSetOpening, filesPerSetLimit, groupArchivedLogsPerSet, groupDatafilesPerSet, validationSetOpening } from '../core/datafileSetGrouping';
import { FIRST_AUTOMATIC_CHANNEL, type JobChannel } from '../core/channelAllocation';
import { channelRateBytes, maxPieceSizeBytes } from '../core/channelLimits';
import { channelTally } from '../core/channelTally';
import { crosscheckableSets, isCrosscheckable } from '../core/availabilityChange';
import { runOnChannels, type ChannelFailure, type ChannelWork, type FailureOutcome, type WorkItem } from './channelScheduler';
import { availableCopiesOf, listedPieces, pieceNumberOf, restrictedTo, pieceReadLines, readableCopyOf } from '../core/backupSetCopies';
import type { FlashbackTarget } from '@/database/oracle/OracleInstance';
import { IncarnationLineage } from '@/database/oracle/storage/IncarnationLineage';
import { newestSupplierOf, restoreSuppliers } from '../core/restoreSuppliers';
import { snapshotControlfilePath } from '../core/snapshotControlfile';
import { nextAutobackupSequence, resolveFormatSpec, type ImageCopyKind } from '../core/formatSpec';
import { imageCopyBody, renderBackupPieceImage, parseBackupPieceImage } from '../core/BackupPieceImage';
import { archivedLogLines, backupSetLines, backupSummaryLines, restorePreviewLines } from '../core/backupSetReport';
import { renderControlFileImage, controlFileBody, latestControlFileVersion, type ControlFileImage } from '@/database/oracle/storage/ControlFileImage';
import { parseRedoStream } from '@/database/oracle/storage/RedoStream';



import { datafileCheckpointScn, firstRedoGap, rollForward, type RedoSource } from '../core/mediaRecovery';
import { parseSize } from '@/database/oracle/views/_fileSize';
import { obsoleteSetsInRecoveryArea } from '../policy/ReclaimableBackups';
import { binaryCompressedBytes } from '../policy/binaryCompression';
import type { IRetentionPolicy } from '../policy/IRetentionPolicy';
import { BackupKey } from '../values/BackupKey';
import { JobBuilder } from './JobBuilder';
import { Duplication, type DuplicationRequest } from './Duplication';
import { completedWithin, parseCompletedClause } from '../core/completedTime';
import { parseRmanTime } from '../core/completedTime';
import { likeRegExp } from '@/database/oracle/functions/likePattern';
import { parseFileBlocks, type FileBlock } from '../core/fileBlocks';
import { archivedLogIdentity, archivedLogOfSequence, archivedLogTimeFailure, currentIncarnationScn, inCurrentIncarnation, isBackupOf, parseArchivedLogRange, redoOrder, selectArchivedLogs, timesBackedUp, type ArchivedLogTimeError } from '../core/archivedLogRange';
import { archivedLogKeptLines, deletionPolicyAllows, parseDeletionRule } from '../policy/archivedLogDeletionPolicy';
import { RMAN_CURRENT_LOG_ARCHIVED, RMAN_ERRORS, rmanAutobackupCreateFailed, rmanDatabaseNotMounted, OS_ERROR_NO_SUCH_FILE, rmanFailure, rmanBareMessage, rmanInstanceDown, rmanMessage, rmanStack } from '../core/RmanMessages';
import { unknownTargetFailure } from '../core/unknownTarget';

type SystemFile = 'CONTROLFILE' | 'SPFILE';

interface CrosscheckedObject {
  readonly found: boolean;
  readonly record: () => void;
  readonly object: Omit<Extract<RmanEvent, { type: 'CROSSCHECK_PIECE' }>, 'type' | 'jobId' | 'status'>;
}

interface ValidationOutcome {
  readonly files: ReadonlyArray<ValidatedFile>;
  readonly bytesRead?: number;
  readonly listing?: 'copies' | 'archived logs';
}

interface SetIdentity {
  readonly number: number;
  readonly at: Date;
}

interface BackupTerms {
  readonly deleteInput: boolean;
  readonly compressed: boolean;
  readonly encrypted: boolean;
  readonly tag: RmanTag;
  readonly isControlfile: boolean;
  readonly isSpfile: boolean;
  readonly isArchivelog: boolean;
  readonly isAutobackup: boolean;
  readonly isDatafileBackup: boolean;
  readonly keep: Pick<BackupSet, 'keepUntilMs' | 'keepForever' | 'keepLogs'>;
  readonly incLevel: 0 | 1 | undefined;
  readonly omfKind: OmfBackupKind;
  readonly maxPieceSize: number | undefined;
  readonly duplex: number;
}

interface BackupUnit {
  readonly job: RmanJob;
  readonly what: string;
  readonly datafiles: ReadonlyArray<DatafileInfo>;
  readonly logs?: ReadonlyArray<ArchivedLogRecord>;
  readonly opening?: (channelId: string) => ReadonlyArray<string>;
}

interface WeighedItem extends WorkItem {
  readonly weight: number;
}

const SET_OPENING_STEP = /^channel ORA_DISK_1: starting\b/;
const CONTROLFILE_SET_BYTES = 9_650_176;
const SPFILE_SET_BYTES = 4_096;
const SYSTEM_FILE_NUMBER = 1;
const CONTROLFILE_COPY_OBJECT = 'DC 0';
const VALIDATION_MS = 1_000;
const SPFILE_VALIDATION_MS = 1;
const PIECE_OPENING_MS = 1;

function validationInput(file: { readonly fileNo: number; readonly path: string }): string {
  return `input datafile file number=${String(file.fileNo).padStart(5, '0')} name=${file.path}`;
}

function excludedTablespacesOf(params: Readonly<Record<string, string>>): ReadonlySet<string> {
  return new Set((params.excludeTablespaces ?? '').split(',').map(name => name.trim().toUpperCase()).filter(Boolean));
}

export class RmanJobEngine implements IRmanJobEngine {
  private readonly _cancelled = new Set<string>();
  // Set once an actual RESTORE has put datafiles back at an older
  // checkpoint; only then does the following RECOVER genuinely need
  // archivelogs to catch back up to the current SCN. A RECOVER invoked
  // on its own (no preceding RESTORE this session) has no known gap to
  // bridge, matching the many real-world call sites that recover a
  // still-current datafile after a routine offline/online cycle.
  private _pendingRecoveryGap = false;

  constructor(
    private readonly _bus:     RmanEventBus,
    private readonly _pool:    IChannelPool,
    private readonly _catalog: IRmanCatalogRepository,
    private readonly _ctx:     IRmanOracleContext,
    private readonly _retention: () => IRetentionPolicy | undefined = () => undefined,
    private readonly _snapshotControlfile: () => string | undefined = () => undefined,
    private readonly _usesCatalog: () => boolean = () => false,
    private readonly _channels: () => ReadonlyArray<JobChannel> = () => [{ name: FIRST_AUTOMATIC_CHANNEL, options: undefined, format: undefined }],
  ) {}

  private _setIdentity: SetIdentity | undefined = undefined;
  private _lastSetNumber = 0;
  private _channelFailure: ChannelFailure | null = null;

  scriptName: string | null = null;

  lastRunFailed(): boolean { return this._lastRunFailed; }

  run(job: RmanJob): Result<void, RmanError> {
    const start = rmanNowMs(this._ctx);
    this._lastRunFailed = false;
    this._channelFailure = null;

    if (this._cancelled.has(job.id)) {
      return err({ code: 'JOB_CANCELLED', message: `Job ${job.id} was cancelled`, jobId: job.id });
    }

    this._bus.emit({ type: 'JOB_STARTED', jobId: job.id, operation: job.operation, startedAt: start, ...(job.params?.withoutStartBanner === 'true' ? { withoutBanner: true } : {}), ...(job.params?.continuesSet === 'true' ? { continuesSet: true } : {}) });

    if ((job.operation === 'BACKUP_ARCHIVELOG' || job.params?.backupFlavor === 'true') && job.params?.archiveCurrent === 'true' && this._ctx.archiveCurrentLog?.() === true) {
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'archive_current', pct: 5, message: RMAN_CURRENT_LOG_ARCHIVED });
    }

    const oversizedSet = this._maxSetSizeRefusal(job);
    if (oversizedSet !== null) {
      this._emitFailed(job, oversizedSet, start);
      return ok(undefined);
    }
    if (job.params?.deviceType === 'SBT') {
      this._emitFailed(job, rmanStack(oracleError(ORACLE_ERRORS.ORA_19554, 'SBT_TAPE', ''), ORACLE_ERRORS.ORA_27211, osAdditionalInformation(2)), start);
      return ok(undefined);
    }
    if (job.params?.deviceType !== undefined && job.params.deviceType !== 'DISK') {
      this._emitFailed(job, rmanStack(oracleError(ORACLE_ERRORS.ORA_19554, job.params.deviceType, ''), ORACLE_ERRORS.ORA_27001), start);
      return ok(undefined);
    }

    if (job.params?.refusalBeforeChannel !== undefined) {
      this._emitFailed(job, rmanStack(job.params.refusalBeforeChannel), start);
      return ok(undefined);
    }

    this._implicitCrosscheck(job);
    for (const step of job.steps.filter(step => step.beforeChannel === true)) {
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: step.name, pct: step.pct, message: step.message });
    }

    // 1. Allocate channel
    const chanResult = this._pool.allocate();
    if (chanResult.ok === false) {
      this._emitFailed(job, chanResult.error, start);
      return ok(undefined);
    }
    const channel = chanResult.value;

    if (job.params?.refusal !== undefined && !job.operation.startsWith('BACKUP')) {
      this._pool.release(channel);
      this._emitFailed(job, rmanStack(job.params.refusal), start);
      return ok(undefined);
    }

    const unknownTarget = this._unmountedControlFile(job) ?? this._unknownTarget(job);
    if (unknownTarget !== null) {
      this._pool.release(channel);
      this._emitFailed(job, unknownTarget, start);
      return ok(undefined);
    }

    try {
      this._announceKeep(job);
      this._announceExclusions(job);
      this._warnOfBackupMode(job);
      const ownOpenings = this._opensItsOwnSets(job);
      for (const step of job.steps.filter(step => step.beforeChannel !== true && !ownOpenings)) {
        if (this._cancelled.has(job.id)) {
          this._bus.emit({ type: 'JOB_CANCELLED', jobId: job.id, operation: job.operation });
          return ok(undefined);
        }
        this._bus.emit({
          type: 'PROGRESS_UPDATED',
          jobId: job.id, stepName: step.name, pct: step.pct, message: step.message,
        });
      }

      // 3. Operation-specific work
      const opResult = this._executeOperation(job, channel.id);
      this._pool.release(channel);
      if (opResult.ok === false) {
        this._emitFailed(job, opResult.error, start);
        return ok(undefined);
      }

      // 4. JOB_COMPLETED — emitted after the channel is released so the
      //    SubShell sees CHANNEL_RELEASED before the "Finished" line.
      this._bus.emit({
        type: 'JOB_COMPLETED', jobId: job.id, operation: job.operation,
        elapsedMs: rmanNowMs(this._ctx) - start,
        ...(job.params?.withoutFinishBanner === 'true' ? { withoutBanner: true } : {}),
      });
    } catch (e) {
      this._pool.release(channel);
      this._emitFailed(job, { code: 'JOB_TIMEOUT', message: String(e), jobId: job.id }, start);
    }
    return ok(undefined);
  }

  private _implicitCrosscheck(job: RmanJob): void {
    if (job.operation !== 'RESTORE_DATABASE' && job.operation !== 'RECOVER_DATABASE') return;
    if (this._ctx.getInstanceState?.() !== 'MOUNT' || this._ctx.mountedControlFile?.()?.takeImplicitCrosscheck() !== true) return;
    const say = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: IMPLICIT_CROSSCHECK_STEP, pct: 5, message }); };
    const today = (): string => formatOracleDate(rmanWall(this._ctx));
    const crosscheck = (kind: 'backup' | 'copy', pieces: ReadonlyArray<BackupPiece>, present: (piece: BackupPiece) => boolean): void => {
      say(`Starting implicit crosscheck ${kind} at ${today()}`);
      const channel = this._pool.allocate();
      if (channel.ok) this._pool.release(channel.value);
      for (const piece of pieces) this._recordCrosscheckVerdict(piece, present(piece));
      const width = this._channels().length;
      say([...pieces.flatMap((_, index) => channelTally(index, pieces.length, width) ?? []).map(count => `Crosschecked ${count} objects`), `Finished implicit crosscheck ${kind} at ${today()}`, ''].join('\n'));
    };
    const recorded = this._catalog.listAll();
    const sets = recorded.ok ? recorded.value.sets : [];
    const isCopy = (set: BackupSet): boolean => set.type === 'DATAFILECOPY' || set.type === 'CONTROLFILECOPY';
    const piecesOf = (chosen: ReadonlyArray<BackupSet>): BackupPiece[] => chosen.flatMap(set => set.pieces).filter(isCrosscheckable);
    crosscheck('backup', piecesOf(sets.filter(set => !isCopy(set))), piece => checkBackupPieceHeader(this._ctx.vfs, piece.path).fault === null);
    crosscheck('copy', piecesOf(sets.filter(isCopy)), piece => this._ctx.vfs.fileExists(piece.path));
    const cataloged = catalogRecoveryAreaFiles({ ctx: this._ctx, catalog: this._catalog });
    say(['searching for all files in the recovery area', 'cataloging files...',
      ...(cataloged.length === 0 ? ['no files cataloged'] : ['cataloging done', '', 'List of Cataloged Files', '=======================', ...cataloged.map(path => `File Name: ${path}`)]), ''].join('\n'));
  }

  private _opensItsOwnSets(job: RmanJob): boolean {
    const datafileBackup = job.operation === 'BACKUP_DATABASE' || job.operation === 'BACKUP_TABLESPACE';
    return datafileBackup && job.params?.what === undefined && job.params?.validate !== 'true' && job.params?.refusal === undefined && this._channels().length > 1;
  }

  private _keepTerms(params: Readonly<Record<string, string>>): Pick<BackupSet, 'keepUntilMs' | 'keepForever' | 'keepLogs'> {
    const limit: KeepLimit = params.keepForever === 'true' ? 'forever'
      : params.keepUntilTime === undefined ? undefined
        : parseRmanTime(params.keepUntilTime, rmanNowMs(this._ctx), this._ctx.hostZoneName?.()) ?? undefined;
    return limit === undefined ? {} : { ...keepAttributes(limit), keepLogs: params.keepLogs !== 'none' };
  }

  private _announceKeep(job: RmanJob): void {
    const params = job.params ?? {};
    const keep = this._keepTerms(params);
    if (keep.keepForever === true && !this._usesCatalog()) return;
    if (keep.keepForever !== true && keep.keepUntilMs === undefined) return;
    const lines = [
      keep.keepUntilMs === undefined ? KEPT_FOREVER : `backup will be obsolete on date ${formatOracleDate(rmanWall(this._ctx, keep.keepUntilMs))}`,
      params.keepLogs === 'required' ? 'archived logs required to recover from this backup will be backed up' : 'archived logs will not be kept or backed up',
    ];
    lines.forEach(message => this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'keep', pct: 5, message }));
  }

  private _announceExclusions(job: RmanJob): void {
    const excluded = excludedTablespacesOf(job.params ?? {});
    const files = this._ctx.getDatafiles().filter(file => excluded.has(file.tablespace.toUpperCase()));
    if (files.length === 0) return;
    this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'excluded_files', pct: 5, message: files.map(file => excludedFromWholeBackup(file.fileNo)).join('\n') });
  }

  private _warnOfBackupMode(job: RmanJob): void {
    const readsDatafiles = job.operation === 'BACKUP_DATABASE' || job.operation === 'BACKUP_TABLESPACE' || job.operation === 'VALIDATE';
    if (!readsDatafiles || job.params?.what !== undefined || job.params?.refusal !== undefined) return;
    const files = this._selectedDatafiles(job.params ?? {}).filter(file => this._ctx.isDatafileInBackupMode?.(file.fileNo) === true);
    if (files.length === 0) return;
    this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'backup_mode', pct: 5, message: files.map(file => rmanMessage(RMAN_ERRORS.RMAN_06554, file.fileNo)).join('\n') });
  }

  private _unmountedControlFile(job: RmanJob): RmanError | null {
    const repositoryOnly = job.operation === 'CROSSCHECK' || job.operation === 'DELETE_OBSOLETE' || job.operation === 'DELETE_EXPIRED';
    if (this._ctx.getInstanceState?.() !== 'NOMOUNT') return null;
    return job.operation === 'VALIDATE' || (repositoryOnly && !this._usesCatalog()) ? rmanDatabaseNotMounted() : null;
  }

  private _unknownTarget(job: RmanJob): RmanError | null {
    const scoped = job.operation === 'BACKUP_DATABASE' || job.operation === 'BACKUP_TABLESPACE' || job.operation === 'RESTORE_DATABASE'
      || job.operation === 'RECOVER_DATABASE' || job.operation === 'VALIDATE';
    const state = this._ctx.getInstanceState?.();
    if (!scoped || state === 'SHUTDOWN' || state === 'NOMOUNT') return null;
    return unknownTargetFailure(this._ctx.getDatafiles(), job.params ?? {});
  }

  private _lastRunFailed = false;

  cancel(jobId: string): void { this._cancelled.add(jobId); }

  // ── Operation dispatch ──────────────────────────────────────────

  private _executeOperation(job: RmanJob, channelId: string): Result<void, RmanError> {
    // `BACKUP VALIDATE` porte l'operation BACKUP pour ses lignes de
    // banniere, mais fait le travail de VALIDATE : une seule implantation.
    if (job.params?.validate === 'true' && job.operation === 'BACKUP_DATABASE') {
      return this._doValidate(job);
    }
    switch (job.operation) {
      case 'BACKUP_DATABASE':    return this._doBackup(job, 'database');
      case 'AUTOBACKUP_CONTROLFILE': return this._doBackup(job, 'controlfile');
      case 'BACKUP_ARCHIVELOG':  return this._doBackup(job, 'archivelog');
      case 'BACKUP_TABLESPACE':  return this._doBackup(job, `tablespace ${job.params?.tablespace ?? 'USERS'}`);
      case 'VALIDATE':           return this._doValidate(job);
      case 'BLOCK_RECOVER':      return this._doBlockRecover(job);
      case 'RECOVER_COPY':       return this._doRecoverCopy(job);
      case 'RESTORE_DATABASE':   return this._doRestore(job, channelId);
      case 'RESTORE_ARCHIVELOG': return this._doRestoreArchivelog(job);
      case 'RECOVER_DATABASE':   return this._doRecover(job);
      case 'FLASHBACK_DATABASE': return this._doFlashback(job);
      case 'DUPLICATE_DATABASE': return this._doDuplicate(job);
      case 'CROSSCHECK':         return this._doCrosscheck(job);
      case 'DELETE_EXPIRED':     return this._doDeleteExpired(job);
      case 'DELETE_OBSOLETE':    return this._doDeleteObsolete(job);
      default:                   return ok(undefined);
    }
  }

  private _headerCheckpoint(df: DatafileInfo, jobScn: number): { ckpScn: Scn; ckpTime: number } {
    const frozen = df.frozenCheckpointScn === undefined ? null : Scn.of(df.frozenCheckpointScn);
    if (frozen !== null && frozen.ok) return { ckpScn: frozen.value, ckpTime: df.frozenCheckpointTimeMs ?? rmanNowMs(this._ctx) };
    const current = Scn.of(jobScn);
    return { ckpScn: current.ok ? current.value : Scn.ZERO, ckpTime: rmanNowMs(this._ctx) };
  }

  private _selectedDatafiles(params: Readonly<Record<string, string>>): ReadonlyArray<DatafileInfo> {
    const fileFilters = params.fileNo ? params.fileNo.split(',').map(s => Number(s.trim())).filter(Number.isFinite) : null;
    const tsFilters = params.tablespace ? params.tablespace.split(',').map(s => s.trim().toUpperCase()) : null;
    const tsExclusions = excludedTablespacesOf(params);
    const rankOf = (df: DatafileInfo): number => fileFilters?.indexOf(df.fileNo) ?? tsFilters?.indexOf(df.tablespace.toUpperCase()) ?? 0;
    return this._ctx.getDatafiles().filter(df => {
      if (tsExclusions.has(df.tablespace.toUpperCase())) return false;
      if (fileFilters && !fileFilters.includes(df.fileNo)) return false;
      if (tsFilters   && !tsFilters.includes(df.tablespace.toUpperCase())) return false;
      return true;
    }).sort((a, b) => rankOf(a) - rankOf(b) || a.fileNo - b.fileNo);
  }

  private _maxSetSizeRefusal(job: RmanJob): RmanError | null {
    const limit = job.params?.maxSetSize === undefined ? undefined : Number(job.params.maxSetSize);
    if (limit === undefined || job.params?.what === 'controlfile' || job.params?.what === 'spfile' || job.operation === 'BACKUP_ARCHIVELOG') return null;
    if (limit < 1024 || limit > 2048 * 1_073_741_824) return rmanStack(RMAN_ERRORS.RMAN_06192);
    const oversized = this._selectedDatafiles(job.params ?? {}).find(file => file.sizeBytes > limit);
    return oversized === undefined ? null : rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06183, oversized.path, oversized.fileNo));
  }

  private _doBackup(job: RmanJob, what: string): Result<void, RmanError> {
    const params = job.params ?? {};
    const channels = this._channels();
    if (params.copies !== undefined) return this._runWork(job, [this._soloItem(job, channel => this._backupCopies(job, channel, what))]);
    if (params.what === 'recoveryArea') return this._doBackupRecoveryArea(job);
    if (params.what === 'backupsets') return this._doBackupBackupsets(job);
    const instanceState = this._ctx.getInstanceState?.();
    const isControlfile = params.what === 'controlfile';
    const isSpfile = params.what === 'spfile';
    const isArchivelog = job.operation === 'BACKUP_ARCHIVELOG';
    if (instanceState === 'SHUTDOWN') return err(rmanInstanceDown(false));
    if (instanceState === 'NOMOUNT') return err(isSpfile ? rmanStack(RMAN_ERRORS.RMAN_06098) : rmanDatabaseNotMounted());
    if (params.refusal !== undefined) return err(rmanStack(params.refusal));
    if (params.deleteInput === 'true' && !isArchivelog && !isControlfile && !isSpfile) return err(rmanStack(RMAN_ERRORS.RMAN_06030));
    if (params.keepForever === 'true' && !this._usesCatalog()) return err(rmanFailure(RMAN_ERRORS.RMAN_06522));
    if (params.incrementalLevel !== undefined && params.incrementalLevel !== '0' && params.incrementalLevel !== '1') return err(rmanFailure(RMAN_ERRORS.RMAN_06011, params.incrementalLevel));
    const pieceLimits = channels.map(channel => this._onChannel(job, channel).params?.maxPieceSize).filter(limit => limit !== undefined).map(Number);
    if (pieceLimits.some(limit => limit < 1024 || limit > 2048 * 1_073_741_824)) return err(rmanFailure(RMAN_ERRORS.RMAN_06192));
    if (params.sectionSize !== undefined && pieceLimits.length > 0) return err(rmanStack(RMAN_ERRORS.RMAN_06808));
    if (job.operation === 'BACKUP_DATABASE' && !isControlfile && !isSpfile && this._ctx.isArchiveLogMode?.() === false
      && this._ctx.getInstanceState?.() === 'OPEN' && !openNoarchivelogBackupIsAllowed()) {
      return err(rmanStack(RMAN_ERRORS.RMAN_06149));
    }

    const tag = params.tag ? RmanTag.of(params.tag) : RmanTag.generate(rmanWall(this._ctx));
    const tagged: RmanJob = { ...job, params: { ...params, tag: tag.label } };
    if (isControlfile || isSpfile) return this._runWork(job, [this._unitItem({ job: tagged, what, datafiles: [] })]);
    if (isArchivelog) {
      const logs = this._logsOfBackup(params);
      const present = this._presentArchivedLogs(job, logs);
      if (present.ok === false) return present;
      return this._runWork(job, this._archivedLogItems(tagged, what, channels.length, present.value));
    }
    if (params.splitPieces !== undefined && channels.length === 1) return this._doBackupInPieces(tagged, what);

    const parallel = channels.length > 1;
    const asCopy = params.asCopy === 'true';
    let datafiles: ReadonlyArray<DatafileInfo> = asCopy && !parallel ? this._selectedDatafiles(params) : [...this._selectedDatafiles(params)].sort((a, b) => b.sizeBytes - a.sizeBytes);
    const eligible = this._eligibleDatafiles(job, datafiles);
    if (eligible.ok === false) return eligible;
    datafiles = eligible.value;
    if (datafiles.length === 0) return ok(undefined);
    this._ctx.switchChangeTrackingBitmap?.();
    if (params.sectionSize !== undefined) return this._doBackupSections(tagged, what, datafiles);

    const opened = !this._opensItsOwnSets(job) && job.steps.some(step => SET_OPENING_STEP.test(step.message));
    const items = this._incrementalGroups(tagged, datafiles, tag).flatMap(group => this._datafileItems(group.job, what, group.datafiles, channels.length));
    const [first] = items;
    if (opened && first !== undefined) items[0] = this._unitItem({ ...first.unit, opening: undefined }, first.weight);
    return this._withAggregateInput(datafiles, () => this._runWork(job, parallel ? this._withSystemFiles(tagged, what, items) : items));
  }

  private _eligibleDatafiles(job: RmanJob, candidates: ReadonlyArray<DatafileInfo>): Result<ReadonlyArray<DatafileInfo>, RmanError> {
    const params = job.params ?? {};
    let datafiles = candidates;
    if (params.skipReadOnly === 'true' || params.skipOffline === 'true' || params.skipInaccessible === 'true' || params.notBackedUpSince !== undefined || params.notBackedUpNTimes !== undefined) {
      const offline = params.skipOffline === 'true' ? datafiles.filter(df => df.offline === true) : [];
      const inaccessible = params.skipInaccessible === 'true' ? datafiles.filter(df => !offline.includes(df) && !this._ctx.vfs.fileExists(df.path)) : [];
      const skipped = [...offline, ...inaccessible];
      const readOnly = params.skipReadOnly === 'true' ? datafiles.filter(df => df.readOnly === true && !skipped.includes(df)) : [];
      const sinceMs = params.notBackedUpSince === undefined ? null : parseRmanTime(params.notBackedUpSince, rmanNowMs(this._ctx), this._ctx.hostZoneName?.()) ?? null;
      const recentBackup = (fileNo: number): number | undefined => {
        const catalogued = this._catalog.listAll();
        if (sinceMs === null || catalogued.ok === false) return undefined;
        return Math.max(-1, ...catalogued.value.sets
          .filter(set => (set.type === 'FULL' || set.type === 'INCREMENTAL_0' || set.type === 'INCREMENTAL_1') && set.completionTime >= sinceMs && set.datafiles.some(entry => entry.fileNo === fileNo))
          .map(set => set.completionTime));
      };
      const recent = datafiles.filter(df => !readOnly.includes(df)).map(df => ({ df, at: recentBackup(df.fileNo) })).filter((entry): entry is { df: DatafileInfo; at: number } => entry.at !== undefined && entry.at >= 0);
      const wantedCopies = params.notBackedUpNTimes === undefined ? null : Number(params.notBackedUpNTimes);
      const closedCheckpoint = this._ctx.getInstanceState?.() === 'OPEN' ? undefined : this._ctx.getNormalCloseCheckpointScn?.();
      const identicalBackupsOf = (fileNo: number, unchangedSince: number): number => {
        const catalogued = this._catalog.listAll();
        if (catalogued.ok === false) return 0;
        return catalogued.value.sets.filter(set => (set.type === 'FULL' || set.type === 'INCREMENTAL_0' || set.type === 'INCREMENTAL_1')
          && set.datafiles.some(entry => entry.fileNo === fileNo && entry.ckpScn.value >= unchangedSince)).length;
      };
      const covered = wantedCopies === null ? [] : datafiles
        .filter(df => !readOnly.includes(df) && !recent.some(entry => entry.df === df))
        .flatMap(df => {
          const unchangedSince = df.frozenCheckpointScn ?? closedCheckpoint;
          return unchangedSince === undefined ? [] : [{ df, count: identicalBackupsOf(df.fileNo, unchangedSince) }];
        })
        .filter(entry => entry.count >= wantedCopies);
      const lines = [
        ...offline.map(df => `skipping offline file ${df.fileNo}`),
        ...inaccessible.flatMap(df => [`could not access datafile ${df.fileNo}`, `skipping inaccessible file ${df.fileNo}`]),
        ...readOnly.map(df => `skipping read-only file ${df.fileNo}`),
        ...recent.map(entry => `skipping datafile ${entry.df.fileNo}; already backed up on ${formatOracleDate(rmanWall(this._ctx, entry.at))}`),
        ...covered.map(entry => `skipping datafile ${entry.df.fileNo}; already backed up ${entry.count} time(s)`),
      ];
      if (lines.length > 0) this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'skip_files', pct: 5, message: lines.join('\n') });
      datafiles = datafiles.filter(df => !skipped.includes(df) && !readOnly.includes(df) && !recent.some(entry => entry.df === df) && !covered.some(entry => entry.df === df));
      if (datafiles.length === 0) return ok(datafiles);
      const compromised = [...new Set(skipped.map(df => df.tablespace.toUpperCase()))];
      if (compromised.length > 0) this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'skip_warning', pct: 6, message: compromised.map(name => rmanMessage(RMAN_ERRORS.RMAN_06060, name)).join('\n') });
    }
    const unreadable = datafiles.filter(df => !this._ctx.vfs.fileExists(df.path));
    if (unreadable.length > 0) {
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'unreadable_header', pct: 6, message: unreadable.map(df => rmanMessage(RMAN_ERRORS.RMAN_06169, df.fileNo, 4)).join('\n') });
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06056, unreadable[0].fileNo)));
    }
    return ok(datafiles);
  }

  private _withAggregateInput(datafiles: ReadonlyArray<DatafileInfo>, work: () => Result<void, RmanError>): Result<void, RmanError> {
    const startedAt = rmanNowMs(this._ctx);
    const outcome = work();
    const blockSize = Number(this._ctx.getSpfileParam('db_block_size') ?? 8192) || 8192;
    if (outcome.ok) this._ctx.recordAggregateInput?.(datafiles.reduce((blocks, file) => blocks + Math.ceil(file.sizeBytes / blockSize), 0), startedAt, rmanNowMs(this._ctx));
    return outcome;
  }

  private _incrementalGroups(job: RmanJob, datafiles: ReadonlyArray<DatafileInfo>, tag: RmanTag): ReadonlyArray<{ job: RmanJob; datafiles: ReadonlyArray<DatafileInfo> }> {
    const params = job.params ?? {};
    if (params.forRecoverOfCopy === 'true') {
      if (this._channels().length === 1 || this._copiesOfTag(tag).length > 0) return [{ job, datafiles }];
      this._announceOrphans(job, datafiles);
      const { forRecoverOfCopy: _update, incrementalLevel: _level, ...rest } = params;
      return [{ job: { ...job, params: { ...rest, asCopy: 'true' } }, datafiles }];
    }
    if (params.incrementalLevel !== '1') return [{ job, datafiles }];
    const level0Checkpoints = this._incrementalStartScns(datafiles, true);
    const orphans = datafiles.filter(df => (level0Checkpoints.get(df.fileNo) ?? 0) === 0);
    if (orphans.length === 0) return [{ job, datafiles }];
    this._announceOrphans(job, orphans);
    const parented = datafiles.filter(df => !orphans.includes(df));
    return ([['0', orphans], ['1', parented]] as const)
      .filter(([, group]) => group.length > 0)
      .map(([incrementalLevel, group]) => ({ job: { ...job, params: { ...params, incrementalLevel } }, datafiles: group }));
  }

  private _announceOrphans(job: RmanJob, orphans: ReadonlyArray<DatafileInfo>): void {
    this._bus.emit({
      type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'no_parent', pct: 5,
      message: [...orphans].sort((a, b) => a.fileNo - b.fileNo).map(df => `no parent backup or copy of datafile ${df.fileNo} found`).join('\n'),
    });
  }

  private _datafileItems(job: RmanJob, what: string, datafiles: ReadonlyArray<DatafileInfo>, channels: number): Array<WeighedItem & { readonly unit: BackupUnit }> {
    const params = job.params ?? {};
    const weightOf = (files: ReadonlyArray<DatafileInfo>): number => files.reduce((total, df) => total + df.sizeBytes, 0);
    const item = (files: ReadonlyArray<DatafileInfo>, opening: BackupUnit['opening']): WeighedItem & { readonly unit: BackupUnit } => this._unitItem({ job, what, datafiles: files, opening }, weightOf(files));
    if (params.asCopy === 'true') return channels === 1 ? [item(datafiles, undefined)] : datafiles.map(df => item([df], undefined));
    const requested = Number(params.filesPerSet ?? 0);
    const groups = requested > 0 || channels > 1 ? groupDatafilesPerSet(datafiles, filesPerSetLimit(datafiles.length, requested, channels)) : [datafiles];
    const level = params.incrementalLevel === undefined ? undefined : Number(params.incrementalLevel) as 0 | 1;
    return groups.map(group => item(group, channelId => datafileSetOpening(params.compressed === 'true', level, channelId)));
  }

  private _withSystemFiles(job: RmanJob, what: string, items: ReadonlyArray<WeighedItem>): ReadonlyArray<WorkItem> {
    const { systemFiles, ...params } = job.params ?? {};
    if (systemFiles === undefined) return items;
    const { tag, format, destination } = params;
    const common = { tag, format };
    const placed = (built: RmanJob): RmanJob => ({ ...built, id: job.id, params: { ...built.params, ...(destination === undefined ? {} : { destination }) } });
    const systemItem = (built: RmanJob, weight: number): WeighedItem => this._unitItem({
      job: placed(built), what, datafiles: [],
      opening: channelId => built.steps.map(step => step.message.replace(FIRST_AUTOMATIC_CHANNEL, channelId)),
    }, weight);
    return [
      ...items, systemItem(JobBuilder.backupControlfile(common), CONTROLFILE_SET_BYTES),
      ...(systemFiles === 'controlfile' ? [] : [systemItem(JobBuilder.backupSpfile(common), SPFILE_SET_BYTES)]),
    ].sort((a, b) => b.weight - a.weight);
  }

  private _missingArchivedLog(path: string): RmanError {
    return rmanStack(RMAN_ERRORS.RMAN_06059, oracleError(ORACLE_ERRORS.ORA_19625, path), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7));
  }

  private _archivedLogItems(job: RmanJob, what: string, channels: number, logs: ReadonlyArray<ArchivedLogRecord>): ReadonlyArray<WorkItem> {
    const weightOf = (group: ReadonlyArray<ArchivedLogRecord>): number => this._bytesOf(group.map(log => log.path));
    const groups = channels === 1 || logs.length === 0 ? [logs] : [...groupArchivedLogsPerSet(logs, log => weightOf([log]), channels, Number(job.params?.filesPerSet ?? 0))].sort((a, b) => weightOf(b) - weightOf(a));
    return groups.map(group => this._unitItem({ job, what, datafiles: [], logs: group }));
  }

  private _unitItem(unit: BackupUnit, weight = 0): WeighedItem & { readonly unit: BackupUnit } {
    return { unit, weight, steps: [channel => this._identified(this._newSetIdentity(), this._backupUnit({ ...unit, job: this._onChannel(unit.job, channel) }, channel.name))] };
  }

  private _soloItem(job: RmanJob, work: (channelId: string) => ChannelWork): WorkItem {
    return { steps: [channel => this._identified(this._newSetIdentity(), work(channel.name))] };
  }

  private _onChannel(job: RmanJob, channel: JobChannel): RmanJob {
    const params = job.params ?? {};
    if (params.autobackup === 'true') return job;
    const maxPieceSize = params.asCopy === 'true' ? undefined : maxPieceSizeBytes(channel.options);
    const rate = params.asCopy === 'true' ? undefined : channelRateBytes(channel.options);
    return {
      ...job,
      params: {
        ...params,
        ...(params.format === undefined && channel.format !== undefined ? { format: channel.format } : {}),
        ...(params.maxPieceSize === undefined && maxPieceSize !== undefined ? { maxPieceSize: String(maxPieceSize) } : {}),
        ...(params.rate === undefined && rate !== undefined ? { rate: String(rate) } : {}),
      },
    };
  }

  private _newSetIdentity(): SetIdentity {
    this._lastSetNumber = Math.max(BackupKey.peekBsKey(), this._lastSetNumber + 1);
    return { number: this._lastSetNumber, at: rmanWall(this._ctx) };
  }

  private *_identified(identity: SetIdentity, work: ChannelWork): ChannelWork {
    for (;;) {
      this._setIdentity = identity;
      const step = work.next();
      if (step.done === true) return step.value;
      yield step.value;
    }
  }

  private _runWork(job: RmanJob, items: ReadonlyArray<WorkItem>): Result<void, RmanError> {
    this._lastSetNumber = 0;
    const failures = runOnChannels(this._channels(), items, {
      now: () => rmanNowMs(this._ctx),
      spend: ms => this._ctx.spendHostTime?.(ms),
      classify: error => this._channelFailureOutcome(error),
      overcome: (failure, outcome) => this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'channel_failure', pct: 50,
        message: [
          this._channelFailureLine(failure), rmanErrorMessage(failure.error),
          outcome === 'RUN_ELSEWHERE' ? `channel ${failure.channel.name} disabled, job failed on it will be run on another channel` : 'continuing other job steps, job failed will not be re-run',
        ].join('\n'),
      }),
    });
    this._setIdentity = undefined;
    const [first, ...others] = failures;
    if (first === undefined) return ok(undefined);
    this._channelFailure = first;
    if (others.length === 0) return err(first.error);
    return err({ ...first.error, message: [rmanErrorMessage(first.error), ...others.flatMap(failure => [this._channelFailureLine(failure), rmanErrorMessage(failure.error)])].join('\n') } as RmanError);
  }

  private _channelFailureLine(failure: ChannelFailure): string {
    return rmanMessage(RMAN_ERRORS.RMAN_03009_BACKUP_CHANNEL, 'backup', failure.channel.name, formatFailureTime(rmanWall(this._ctx, failure.at)));
  }

  private _channelFailureOutcome(error: RmanError): FailureOutcome {
    const [firstLine] = rmanErrorMessage(error).split('\n');
    if (!firstLine.startsWith('ORA-')) return 'FATAL';
    return oracleErrorCode(firstLine) === oracleErrorCode(ORACLE_ERRORS.ORA_19504) ? 'RUN_ELSEWHERE' : 'NOT_RERUN';
  }

  private _termsOf(job: RmanJob): BackupTerms {
    const params = job.params ?? {};
    const isControlfile = params.what === 'controlfile';
    const isSpfile = params.what === 'spfile';
    const isArchivelog = job.operation === 'BACKUP_ARCHIVELOG';
    const isAutobackup = isControlfile && params.autobackup === 'true';
    const incLevel = params.incrementalLevel === undefined ? undefined : Number(params.incrementalLevel) as 0 | 1;
    return {
      deleteInput: params.deleteInput === 'true', compressed: params.compressed === 'true', encrypted: params.encrypted === 'true',
      tag: params.tag ? RmanTag.of(params.tag) : RmanTag.generate(rmanWall(this._ctx)),
      isControlfile, isSpfile, isArchivelog, isAutobackup, isDatafileBackup: !isControlfile && !isSpfile && !isArchivelog, incLevel,
      keep: this._keepTerms(params),
      omfKind: isAutobackup ? 'autobackup'
        : isControlfile ? (params.withSpfile === 'true' ? 'controlfile-spfile' : 'controlfile')
          : isSpfile ? 'spfile'
            : isArchivelog ? 'archivelog'
              : incLevel === 0 ? 'datafile-incremental-0'
                : incLevel === 1 ? 'datafile-incremental-1' : 'datafile-full',
      maxPieceSize: params.maxPieceSize ? Number(params.maxPieceSize) : undefined,
      duplex: isControlfile || isSpfile || params.asCopy === 'true' ? 1 : Math.max(1, Number(params.duplex ?? 1)),
    };
  }

  private *_backupUnit(unit: BackupUnit, channelId: string): ChannelWork {
    const { job, what, datafiles } = unit;
    const params = job.params ?? {};
    const { deleteInput, compressed, encrypted, tag, isControlfile, isSpfile, isArchivelog, isAutobackup, isDatafileBackup, keep, incLevel, omfKind, maxPieceSize, duplex } = this._termsOf(job);
    for (const message of unit.opening?.(channelId) ?? []) this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'start_backup', pct: 10, message });
    // `%f` et `%N` ne valent que pour une COPIE IMAGE, qui porte un seul
    // fichier : un jeu de sauvegarde en couvre plusieurs, et il n'y
    // aurait aucun fichier ni aucun tablespace a nommer.
    const fichierUnique = params.asCopy === 'true' && datafiles.length === 1
      ? { fileNumber: datafiles[0].fileNo, tablespace: datafiles[0].tablespace }
      : undefined;
    // Le controle de corruption lit le disque AVANT le point de
    // controle : celui-ci reecrit l'image entiere du datafile depuis la
    // memoire, donc il effacerait ce qu'on cherche a constater.
    if (!isControlfile && !isSpfile && !isArchivelog) {
      const refus = this._refuseCorruptDatafiles(job, datafiles, channelId);
      if (refus !== null) return refus;
    }
    const basePath = this._resolvePath(params.format, tag, omfKind, 1, isControlfile && params.asCopy === 'true' && !isAutobackup ? { imageCopy: 'controlfile' } : fichierUnique, 1, params.destination);

    const backedUpLogs = unit.logs ?? [];
    const cumulative = params.cumulative === 'true';
    const freeBytes = (isControlfile || isSpfile || isArchivelog) ? undefined : this._ctx.getDatafileFreeBytes?.();
    const occupiedBytesOf = (df: DatafileInfo): number => this._backupSetBytesOf([df], freeBytes);
    const rawSize = isControlfile
      ? 9_650_176
      : isSpfile
        ? 4_096
        : isArchivelog
          ? Math.max(1, this._bytesOf(backedUpLogs.map(log => log.path)))
          : (this._backupSetBytesOf(datafiles, freeBytes) || 1_000_000);
    const inputBytes = isDatafileBackup ? datafiles.reduce((total, df) => total + df.sizeBytes, 0) : rawSize;
    const isIncrementalLevel1 = incLevel === 1 && isDatafileBackup;
    const incrementalStartScns = isIncrementalLevel1 ? this._incrementalStartScns(datafiles, cumulative) : undefined;
    const changedBytes = incrementalStartScns === undefined ? undefined : this._ctx.getDatafileChangedBytes?.(incrementalStartScns);
    const blockSize = Number(this._ctx.getSpfileParam('db_block_size') ?? 8192) || 8192;
    const writtenBytesOf = (df: DatafileInfo): number => {
      const changed = changedBytes?.get(df.fileNo);
      return changed === undefined ? occupiedBytesOf(df) : Math.max(blockSize, changed);
    };
    const readsOnlyChangedBlocks = (df: DatafileInfo): boolean => changedBytes !== undefined && (this._ctx.changeTrackingCovers?.(incrementalStartScns?.get(df.fileNo) ?? 0) ?? false);
    const readBytesOf = (df: DatafileInfo): number => readsOnlyChangedBlocks(df) ? writtenBytesOf(df) : occupiedBytesOf(df);
    const totalSize = changedBytes === undefined ? rawSize : Math.max(1, datafiles.reduce((total, df) => total + writtenBytesOf(df), 0));
    const scannedBytes = isIncrementalLevel1 ? datafiles.reduce((total, df) => total + readBytesOf(df), 0) : 0;
    const blocksOf = (bytes: number): number => Math.max(1, Math.ceil(bytes / blockSize));
    const datafileRecords = isDatafileBackup ? datafiles.map(df => ({
      fileNo: df.fileNo, checkpointScn: 0, incrementalChangeScn: incrementalStartScns?.get(df.fileNo) ?? 0,
      datafileBlocks: blocksOf(df.sizeBytes), blocks: blocksOf(writtenBytesOf(df)), blocksRead: blocksOf(readBytesOf(df)),
      usedChangeTracking: readsOnlyChangedBlocks(df),
    })) : [];

    if (!isControlfile && !isSpfile && !isArchivelog && params.asCopy !== 'true') {
      for (const df of datafiles) {
        this._bus.emit({
          type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'input_datafile', pct: 25,
          message: `input datafile file number=${String(df.fileNo).padStart(5, '0')} name=${df.path}`,
        });
      }
    }
    if (isArchivelog && backedUpLogs.length === 0) {
      if (params.sequence !== undefined && params.fromSequence === undefined && params.untilSequence === undefined) {
        return err(rmanStack(RMAN_ERRORS.RMAN_20242));
      }
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'no_archivelog', pct: 25, message: NO_ARCHIVED_LOG });
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'no_archivelog', pct: 25, message: 'backup cancelled because there are no files to backup' });
      return ok(undefined);
    }
    if (isArchivelog) {
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'start_archivelog', pct: 10, message: `channel ${channelId}: starting archived log backup set` });
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'specify_archivelogs', pct: 30, message: `channel ${channelId}: specifying archived log(s) in backup set` });
      backedUpLogs.forEach((log, i) => {
        this._bus.emit({
          type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'input_archivelog', pct: 25,
          message: `input archived log thread=${log.thread} sequence=${log.sequence} RECID=${log.recid ?? i + 1} STAMP=${archivedLogStamp(this._ctx, log)}`,
        });
      });
    }
    const jobScn = rmanCurrentScn(this._ctx);
    const dfEntries: DatafileEntry[] = (isControlfile || isSpfile || isArchivelog) ? [] : datafiles.map(df => Object.freeze({
      fileNo: df.fileNo, level: incLevel ?? (0 as 0 | 1), ...this._headerCheckpoint(df, jobScn), path: df.path,
      ...(incrementalStartScns === undefined ? {} : { startScn: incrementalStartScns.get(df.fileNo) ?? 0 }),
    }));

    // BACKUP ... FOR RECOVER OF COPY : le premier tour n'a aucune copie
    // a mettre a jour, donc il en POSE une (niveau 0). Les tours
    // suivants produisent le niveau 1 qui lui sera applique.
    let posePremiereCopie = false;
    if (params.forRecoverOfCopy === 'true') {
      posePremiereCopie = this._copiesOfTag(tag).length === 0;
      if (posePremiereCopie) {
        for (const df of datafiles) {
          this._bus.emit({
            type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'no_parent', pct: 15,
            message: `no parent backup or copy of datafile ${df.fileNo} found`,
          });
        }
      }
    }

    if (isControlfile && params.asCopy === 'true' && !isAutobackup) {
      const copySize = 9_650_176;
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'copy_controlfile', pct: 30,
        message: `channel ${channelId}: starting datafile copy\ncopying current control file`,
      });
      const written = this._ctx.vfs.writeFile(
        basePath,
        new TextEncoder().encode(renderBackupPieceImage(`[ORACLE RMAN CONTROLFILE COPY - ${copySize} bytes]`, { datafiles: {}, scn: this._ctx.getCurrentScn?.() })),
        copySize, 'create-new');
      if (!written.ok) return written;
      const elapsedMs = simulateBackupElapsedMs(copySize);
      yield elapsedMs;
      const copy = BackupSetFactory.createBackupSet({
        scn: jobScn, type: 'CONTROLFILECOPY', level: 0, path: basePath,
        sizeBytes: copySize, tag, setCount: this._setIdentity?.number, nowMs: rmanNowMs(this._ctx), elapsedMs,
        datafiles: [], compressed, encrypted,
      });
      this._bus.emit({
        type: 'BACKUP_PIECE_CREATED', jobId: job.id, channelId,
        piece: { key: copy.pieces[0].key, tag, path: basePath, sizeBytes: copySize, checkpointScn: copy.pieces[0].checkpointScn },
        copy: { recid: recidOf(copy.pieces[0]), stamp: oracleStamp(this._ctx, copy.pieces[0].completionTime) },
      });
      const recorded = this._catalog.recordBackupSet(copy);
      if (!recorded.ok) return recorded;
      this._bus.emit({ type: 'BACKUP_SET_COMPLETE', jobId: job.id, channelId, bsKey: copy.bsKey, tag, sizeBytes: copySize, elapsedMs });
      return ok(undefined);
    }

    // BACKUP AS COPY — un DATAFILECOPY par datafile, pas de set agrégé.
    // Chaque copie va dans son propre BackupSet de type DATAFILECOPY.
    if ((params.asCopy === 'true' || posePremiereCopie)
      && !isControlfile && !isSpfile && !isArchivelog) {
      const ckpR = Scn.of(jobScn);
      const ckp = ckpR.ok ? ckpR.value : Scn.ZERO;
      this._ctx.checkpointDatafiles?.();
      const imagesCopiees = this._readDatafileImages(datafiles);
      for (const df of datafiles) {
        const copyPath = this._resolvePath(params.format, tag, 'datafile-copy', 1, { fileNumber: df.fileNo, tablespace: df.tablespace, imageCopy: 'datafile' }, 1, params.destination);
        this._bus.emit({
          type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'copy_datafile', pct: 30,
          message: `channel ${channelId}: starting datafile copy\ninput datafile file number=${String(df.fileNo).padStart(5, '0')} name=${df.path}`,
        });
        const missingCopyDestination = this._missingDestination(params.destination, 'datafile copy');
        if (missingCopyDestination !== null) return missingCopyDestination;
        // Une copie image EST le datafile : elle porte son image, sans
        // quoi elle ne serait restaurable ni applicable a rien.
        const corps = renderBackupPieceImage(
          `[ORACLE RMAN DATAFILE COPY - ${df.sizeBytes} bytes]`,
          { datafiles: { [df.path]: imagesCopiees[df.path] ?? '' },
            scn: this._ctx.getCurrentScn?.() },
        );
        const writeR = this._ctx.vfs.writeFile(
          copyPath, new TextEncoder().encode(corps), df.sizeBytes, 'create-new');
        if (!writeR.ok) return writeR;
        const elapsedMs = simulateBackupElapsedMs(df.sizeBytes);
        yield elapsedMs;
        const set = BackupSetFactory.createBackupSet({
          scn: jobScn,
          type: 'DATAFILECOPY', level: 0, path: copyPath,
          sizeBytes: df.sizeBytes, tag, setCount: this._setIdentity?.number, nowMs: rmanNowMs(this._ctx), elapsedMs,
          datafiles: [Object.freeze({
            fileNo: df.fileNo, level: 0 as 0 | 1,
            ...this._headerCheckpoint(df, ckp.value), path: df.path,
          })],
          compressed, encrypted,
        });
        this._bus.emit({
          type: 'BACKUP_PIECE_CREATED', jobId: job.id, channelId,
          piece: { key: set.pieces[0].key, tag, path: copyPath, sizeBytes: df.sizeBytes, checkpointScn: set.pieces[0].checkpointScn },
          copy: { recid: recidOf(set.pieces[0]), stamp: oracleStamp(this._ctx, set.pieces[0].completionTime) },
        });
        const recR = this._catalog.recordBackupSet(set);
        if (!recR.ok) return recR;
        this._bus.emit({ type: 'BACKUP_SET_COMPLETE', jobId: job.id, channelId, bsKey: set.bsKey, tag, sizeBytes: df.sizeBytes, elapsedMs });
      }
      return ok(undefined);
    }

    const type = isControlfile  ? 'CONTROLFILE'
              : isSpfile        ? 'SPFILE'
              : isArchivelog    ? 'ARCHIVELOG'
              : incLevel === 0  ? 'INCREMENTAL_0'
              : incLevel === 1  ? 'INCREMENTAL_1'
              :                   'FULL';
    const level = incLevel ?? 0;


    if (!isControlfile && !isSpfile) this._ctx.checkpointDatafiles?.();
    const image = (isControlfile || isSpfile)
      ? null
      : isArchivelog
        ? { datafiles: {}, archivedLogs: this._readArchivedLogImages(backedUpLogs), scn: this._ctx.getCurrentScn?.() }
        : { datafiles: this._readDatafileImages(datafiles), scn: this._ctx.getCurrentScn?.() };
    const storedSize = compressed && image !== null
      ? binaryCompressedBytes(totalSize, renderBackupPieceImage('', image), params.compressionAlgorithm ?? 'BASIC')
      : totalSize;
    const pieceCount = maxPieceSize ? Math.max(1, Math.ceil(storedSize / maxPieceSize)) : 1;
    const pieceSize  = maxPieceSize ? Math.min(maxPieceSize, storedSize) : storedSize;
    const usedPaths = new Set<string>();
    const oneSet = pieceCount > 1 && duplex === 1 && !isControlfile;
    const heldPieces: Array<{ path: string; sizeBytes: number }> = [];
    for (let i = 1; i <= pieceCount; i++) {
      const candidate = i === 1
        ? basePath
        : this._resolvePath(params.format, tag, omfKind, i, fichierUnique, 1, params.destination);
      const path = usedPaths.has(candidate) ? `${candidate}.p${i}` : candidate;
      usedPaths.add(path);
      const size = i === pieceCount
        ? (storedSize - pieceSize * (pieceCount - 1))
        : pieceSize;
      this._bus.emit({ type: 'BACKUP_PIECE_STARTED', jobId: job.id, channelId, what, pieceNo: i });
      yield 0;
      const body = isControlfile
        ? renderControlFileImage(`[ORACLE RMAN BACKUP PIECE - ${size} bytes]`, this._controlFileImage(isAutobackup || isSpfile || params.withSpfile === 'true'))
        : renderBackupPieceImage(
          `[ORACLE RMAN BACKUP PIECE - ${size} bytes]`, i === 1 ? image : null, size);
      const writeResult = this._writePieceFile({ ...params, format: params.format || undefined, asCopy: 'false' }, path, body, size);
      if (!writeResult.ok) return writeResult;
      const duplicatePaths: string[] = [];
      for (let copy = 2; copy <= duplex; copy++) {
        const formats = params.formats === undefined ? [] : JSON.parse(params.formats) as string[];
        const wanted = formats.length === 0 ? params.format : formats[Math.min(copy - 1, formats.length - 1)];
        const candidateCopy = this._resolvePath(wanted, tag, omfKind, i, fichierUnique, copy, params.destination);
        const copyPath = usedPaths.has(candidateCopy) || duplicatePaths.includes(candidateCopy) ? `${candidateCopy}.c${copy}` : candidateCopy;
        const copyWritten = this._ctx.vfs.writeFile(copyPath, new TextEncoder().encode(body), size, 'create-new');
        if (!copyWritten.ok) return copyWritten;
        duplicatePaths.push(copyPath);
      }
      if (isControlfile) {
        const snapshot = this._writeSnapshotControlfile();
        if (!snapshot.ok) return snapshot;
      }

      if (oneSet) {
        heldPieces.push({ path, sizeBytes: size });
        yield this._withThrottle(job, size, simulateBackupElapsedMs(size)).elapsedMs;
        this._bus.emit({ type: 'BACKUP_PIECE_CREATED', jobId: job.id, channelId, pieceNo: i, piece: { key: { _tag: 'BackupKey', bsKey: BackupKey.peekBsKey(), bpKey: i, copy: 1 }, tag, path, sizeBytes: size, checkpointScn: Scn.ZERO } });
        continue;
      }
      const readBytes = i === 1 ? Math.max(size, scannedBytes) : size;
      const paced = this._withThrottle(job, readBytes, simulateBackupElapsedMs(readBytes));
      const elapsedMs = paced.elapsedMs;
      yield elapsedMs;
      const set = BackupSetFactory.createBackupSet({
        scn: jobScn,
        type, level, path, sizeBytes: size, tag, setCount: this._setIdentity?.number, nowMs: rmanNowMs(this._ctx), elapsedMs,
        datafiles: i === 1 ? dfEntries : [],
        copyPaths: duplicatePaths,
        compressed, encrypted, autobackup: isAutobackup, spfileIncluded: isAutobackup || (isControlfile && params.withSpfile === 'true'),
        archivedLogs: isArchivelog ? backedUpLogs.map(log => ({
          thread: log.thread, sequence: log.sequence, lowScn: log.firstScn, lowTime: log.firstTime ?? rmanNowMs(this._ctx),
          nextScn: log.nextScn, nextTime: log.nextTime ?? rmanNowMs(this._ctx), incarnation: log.incarnation,
        })) : undefined,
        ...keep,
      });

      this._bus.emit({
        type: 'BACKUP_PIECE_CREATED', jobId: job.id, channelId,
        piece: { key: set.pieces[0].key, tag, path, sizeBytes: size, checkpointScn: set.pieces[0].checkpointScn },
        ...(duplicatePaths.length > 0 ? { duplicates: duplicatePaths } : {}),
      });

      const recR = this._catalog.recordBackupSet(set);
      if (!recR.ok) return recR;
      this._ctx.recordBackupPiece?.({
        setId: set.bsKey, setCount: set.setCount, pieceId: set.pieces[0].key.bpKey,
        type: isControlfile ? 'CONTROLFILE'
          : isSpfile       ? 'SPFILE'
          : isArchivelog   ? 'ARCHIVELOG'
          : incLevel === undefined ? 'FULL' : 'INCREMENTAL',
        handle: path, bytes: size,
        startedAt: set.startTime, completedAt: set.completionTime,
        tag: tag.label, incrementalLevel: incLevel ?? null, controlfileIncluded: isControlfile, ...(isControlfile ? { controlfileCheckpointScn: jobScn } : {}), spfileIncluded: isSpfile || set.spfileIncluded === true,
        datafiles: i === 1 ? datafileRecords.map(record => ({ ...record, checkpointScn: jobScn })) : [],
        archivedLogs: i === 1 && isArchivelog
          ? backedUpLogs.map(log => ({ thread: log.thread, sequence: log.sequence, firstScn: log.firstScn, nextScn: log.nextScn }))
          : [],
        inputBytes: i === 1 ? inputBytes : 0,
      });

      if (isAutobackup) this._ctx.recordControlFileAutobackup?.(path);

      for (const duplicate of set.pieces.filter(piece => piece.key.copy > 1)) {
        this._ctx.recordBackupPiece?.({
          setId: set.bsKey, setCount: set.setCount, pieceId: duplicate.key.bpKey, copyNo: duplicate.key.copy,
          type: isControlfile ? 'CONTROLFILE' : isSpfile ? 'SPFILE' : isArchivelog ? 'ARCHIVELOG' : incLevel === undefined ? 'FULL' : 'INCREMENTAL',
          handle: duplicate.path, bytes: size, startedAt: set.startTime, completedAt: set.completionTime,
          tag: tag.label, incrementalLevel: incLevel ?? null, controlfileIncluded: isControlfile, ...(isControlfile ? { controlfileCheckpointScn: jobScn } : {}), spfileIncluded: isSpfile || set.spfileIncluded === true, datafiles: [], archivedLogs: [],
        });
      }

      this._bus.emit({ type: 'BACKUP_SET_COMPLETE', jobId: job.id, channelId, bsKey: set.bsKey, tag, sizeBytes: size, ...paced });
    }

    if (oneSet) {
      const totalMs = simulateBackupElapsedMs(Math.max(storedSize, scannedBytes));
      const set = BackupSetFactory.createBackupSet({
        scn: jobScn,
        type, level, path: heldPieces[0].path, sizeBytes: heldPieces[0].sizeBytes, tag, setCount: this._setIdentity?.number, nowMs: rmanNowMs(this._ctx), elapsedMs: totalMs,
        extraPieces: heldPieces.slice(1),
        datafiles: dfEntries,
        compressed, encrypted, autobackup: isAutobackup, spfileIncluded: isAutobackup,
        archivedLogs: isArchivelog ? backedUpLogs.map(log => ({
          thread: log.thread, sequence: log.sequence, lowScn: log.firstScn, lowTime: log.firstTime ?? rmanNowMs(this._ctx),
          nextScn: log.nextScn, nextTime: log.nextTime ?? rmanNowMs(this._ctx), incarnation: log.incarnation,
        })) : undefined,
        ...keep,
      });
      const recorded = this._catalog.recordBackupSet(set);
      if (!recorded.ok) return recorded;
      for (const [index, piece] of set.pieces.entries()) {
        this._ctx.recordBackupPiece?.({
          setId: set.bsKey, setCount: set.setCount, pieceId: piece.key.bpKey, pieceNo: pieceNumberOf(set, index),
          type: isSpfile ? 'SPFILE' : isArchivelog ? 'ARCHIVELOG' : incLevel === undefined ? 'FULL' : 'INCREMENTAL',
          handle: piece.path, bytes: piece.sizeBytes,
          startedAt: set.startTime, completedAt: set.completionTime,
          tag: tag.label, incrementalLevel: incLevel ?? null, controlfileIncluded: false,
          datafiles: index === 0 ? datafileRecords.map(record => ({ ...record, checkpointScn: jobScn })) : [],
          archivedLogs: index === 0 && isArchivelog
            ? backedUpLogs.map(log => ({ thread: log.thread, sequence: log.sequence, firstScn: log.firstScn, nextScn: log.nextScn }))
            : [],
          inputBytes: index === 0 ? inputBytes : 0,
        });
      }
      this._bus.emit({ type: 'BACKUP_SET_COMPLETE', jobId: job.id, channelId, bsKey: set.bsKey, tag, sizeBytes: storedSize, ...this._withThrottle(job, Math.max(storedSize, scannedBytes), totalMs) });
    }

    // Une sauvegarde rend a nouveau recuperables les fichiers qu'une
    // ecriture NOLOGGING avait laisses sans redo : c'est exactement ce
    // que REPORT UNRECOVERABLE cesse alors de signaler.
    if (!isControlfile && !isSpfile && !isArchivelog) {
      for (const ts of new Set(datafiles.map(df => df.tablespace))) {
        this._ctx.clearUnrecoverable?.(ts);
      }
    }

    this._refreshControlFiles();

    if (isArchivelog && deleteInput) {
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'delete_input', pct: 95, message: `channel ${channelId}: deleting archived log(s)` });
      const rule = parseDeletionRule(params.deletionRule);
      const recorded = this._catalog.listAll();
      for (const [i, log] of backedUpLogs.entries()) {
        if (!deletionPolicyAllows(rule, recorded.ok ? recorded.value.sets : [], log)) {
          this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'delete_input', pct: 95, message: archivedLogKeptLines(rule, log).join('\n') });
          continue;
        }
        this._ctx.vfs.deleteFile(log.path);
        this._ctx.recordArchivedLogDeleted?.(log.path);
        this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'delete_input', pct: 95, message: `archived log file name=${log.path} RECID=${log.recid ?? i + 1} STAMP=${archivedLogStamp(this._ctx, log)}` });
        this._bus.emit({ type: 'ARCHIVELOG_DELETED', jobId: job.id, path: log.path });
      }
    }

    return ok(undefined);
  }

  private _writePieceFile(params: Readonly<Record<string, string | undefined>>, path: string, body: string, size: number): Result<void, RmanError> {
    if (params.format === undefined && params.destination === undefined) {
      let overflow = this._recoveryAreaOverflow(size);
      if (overflow) { this._reclaimObsolete(size); overflow = this._recoveryAreaOverflow(size); }
      if (overflow) return err(overflow);
    }
    const written = this._missingDestination(params.destination, params.asCopy === 'true' ? 'datafile copy' : 'backup piece')
      ?? this._ctx.vfs.writeFile(path, new TextEncoder().encode(body), size, 'create-new');
    if (written.ok === true) return ok(undefined);
    return err(params.autobackup === 'true' ? rmanAutobackupCreateFailed(written.error) : written.error);
  }

  private _doBackupSections(job: RmanJob, what: string, datafiles: ReadonlyArray<DatafileInfo>): Result<void, RmanError> {
    const params = job.params ?? {};
    const channels = this._channels().length;
    const blockSize = Number(this._ctx.getSpfileParam('db_block_size') ?? 8192) || 8192;
    const sectionBlocks = Math.max(4, Math.ceil(Number(params.sectionSize) / blockSize));
    const blocksOf = (file: DatafileInfo): number => Math.max(1, Math.ceil(file.sizeBytes / blockSize));
    const { sectionSize: _section, ...unsectioned } = params;
    const items = this._incrementalGroups(job, datafiles, RmanTag.of(params.tag)).flatMap(group => {
      const sectioned = group.datafiles.filter(file => blocksOf(file) > sectionBlocks);
      const small = group.datafiles.filter(file => !sectioned.includes(file));
      const smallJob: RmanJob = { ...group.job, params: { ...unsectioned, ...(group.job.params?.incrementalLevel === undefined ? {} : { incrementalLevel: group.job.params.incrementalLevel }) } };
      const opening = (channelId: string): ReadonlyArray<string> => datafileSetOpening(params.compressed === 'true', this._termsOf(group.job).incLevel, channelId);
      const smallItems = small.length === 0 ? []
        : params.asCopy === 'true' ? this._datafileItems(smallJob, what, small, Math.max(2, channels))
          : groupDatafilesPerSet(small, filesPerSetLimit(group.datafiles.length, Number(params.filesPerSet ?? 0), channels), group.datafiles.length)
            .map(files => this._unitItem({ job: smallJob, what, datafiles: files, opening }, files.reduce((total, file) => total + file.sizeBytes, 0)));
      return [
        ...sectioned.map(file => this._sectionedItem(group.job, what, file, blocksOf(file), sectionBlocks, blockSize)),
        ...smallItems,
      ];
    }).sort((a, b) => b.weight - a.weight);
    return this._withAggregateInput(datafiles, () => this._runWork(job, channels > 1 ? this._withSystemFiles(job, what, items) : items));
  }

  private _sectionedItem(job: RmanJob, what: string, file: DatafileInfo, blocks: number, sectionBlocks: number, blockSize: number): WeighedItem {
    const params = job.params ?? {};
    const { compressed, encrypted, tag, incLevel, omfKind, keep } = this._termsOf(job);
    const asCopy = params.asCopy === 'true';
    const count = Math.ceil(blocks / sectionBlocks);
    const written = new Map<number, { path: string; sizeBytes: number }>();
    let identity: SetIdentity | undefined;
    let copyPath: string | undefined;
    let startedAt = 0;
    let prepared: { image: { datafiles: Record<string, string>; scn: number | undefined }; occupied: number; ratio: number; scn: number; startScn: number; tracked: boolean } | undefined;
    const prepare = (): NonNullable<typeof prepared> => {
      if (prepared !== undefined) return prepared;
      startedAt = rmanNowMs(this._ctx);
      const scn = rmanCurrentScn(this._ctx);
      this._ctx.checkpointDatafiles?.();
      const image = { datafiles: this._readDatafileImages([file]), scn: this._ctx.getCurrentScn?.() };
      const occupiedBytes = this._backupSetBytesOf([file], this._ctx.getDatafileFreeBytes?.());
      const starts = incLevel === 1 ? this._incrementalStartScns([file], params.cumulative === 'true') : undefined;
      const changed = starts === undefined ? undefined : this._ctx.getDatafileChangedBytes?.(starts)?.get(file.fileNo);
      const kept = changed === undefined ? occupiedBytes : Math.max(blockSize, changed);
      const stored = compressed ? binaryCompressedBytes(kept, renderBackupPieceImage('', image), params.compressionAlgorithm ?? 'BASIC') : kept;
      const startScn = starts?.get(file.fileNo) ?? 0;
      prepared = {
        image, occupied: Math.max(1, Math.min(blocks, Math.ceil(occupiedBytes / blockSize))), ratio: stored / Math.max(1, occupiedBytes), scn, startScn,
        tracked: changed !== undefined && (this._ctx.changeTrackingCovers?.(startScn) ?? false),
      };
      return prepared;
    };
    const catalogue = (): Result<void, RmanError> => {
      const { scn, startScn, tracked, occupied } = prepare();
      const pieces = [...written].sort(([a], [b]) => a - b).map(([, piece]) => piece);
      const elapsedMs = rmanNowMs(this._ctx) - startedAt;
      const incrementalStart = incLevel === 1 ? this._incrementalStartScns([file], params.cumulative === 'true').get(file.fileNo) ?? 0 : undefined;
      const entry = Object.freeze({ fileNo: file.fileNo, level: incLevel ?? (0 as 0 | 1), ...this._headerCheckpoint(file, scn), path: file.path, ...(incrementalStart === undefined ? {} : { startScn: incrementalStart }) });
      if (asCopy) {
        return this._catalog.recordBackupSet(BackupSetFactory.createBackupSet({
          scn, type: 'DATAFILECOPY', level: 0, path: pieces[0].path, sizeBytes: file.sizeBytes, tag, setCount: identity?.number, nowMs: rmanNowMs(this._ctx), elapsedMs,
          datafiles: [entry], compressed, encrypted,
        }));
      }
      const set = BackupSetFactory.createBackupSet({
        scn, type: incLevel === undefined ? 'FULL' : incLevel === 0 ? 'INCREMENTAL_0' : 'INCREMENTAL_1', level: incLevel ?? 0,
        path: pieces[0].path, sizeBytes: pieces[0].sizeBytes, extraPieces: pieces.slice(1), tag, setCount: identity?.number, nowMs: rmanNowMs(this._ctx), elapsedMs,
        datafiles: [entry], sections: count, compressed, encrypted, ...keep,
      });
      const recorded = this._catalog.recordBackupSet(set);
      if (!recorded.ok) return recorded;
      const storedBlocks = Math.ceil(set.sizeBytes / blockSize);
      for (const [index, piece] of set.pieces.entries()) {
        this._ctx.recordBackupPiece?.({
          setId: set.bsKey, setCount: set.setCount, pieceId: piece.key.bpKey, pieceNo: index + 1, sectionBlocks,
          type: incLevel === undefined ? 'FULL' : 'INCREMENTAL', handle: piece.path, bytes: piece.sizeBytes,
          startedAt: set.startTime, completedAt: set.completionTime, tag: tag.label, incrementalLevel: incLevel ?? null, controlfileIncluded: false,
          datafiles: index > 0 ? [] : [{
            fileNo: file.fileNo, checkpointScn: scn, incrementalChangeScn: startScn, datafileBlocks: blocks, blocks: storedBlocks,
            blocksRead: tracked ? storedBlocks : occupied, usedChangeTracking: tracked,
          }],
          archivedLogs: [], inputBytes: index > 0 ? 0 : file.sizeBytes,
        });
      }
      this._ctx.clearUnrecoverable?.(file.tablespace);
      this._refreshControlFiles();
      return ok(undefined);
    };
    const section = function* (this: RmanJobEngine, channel: JobChannel, index: number): ChannelWork {
      const own = this._onChannel(job, channel);
      const channelId = channel.name;
      const say = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'backup_sections', pct: 30, message }); };
      const first = index * sectionBlocks + 1;
      const last = Math.min(blocks, (index + 1) * sectionBlocks);
      const { image, occupied, ratio } = prepare();
      const input = `input datafile file number=${String(file.fileNo).padStart(5, '0')} name=${file.path}`;
      say([...(asCopy ? [`channel ${channelId}: starting datafile copy`] : datafileSetOpening(compressed, incLevel, channelId)), input, `backing up blocks ${first} through ${last}`].join('\n'));
      const refusal = this._refuseCorruptDatafiles(own, [file], channelId);
      if (refusal !== null) return refusal;
      const usedBlocks = Math.max(1, Math.min(last, occupied) - first + 1);
      const size = asCopy ? (last - first + 1) * blockSize : Math.max(blockSize, Math.ceil(usedBlocks * ratio) * blockSize);
      const readBytes = asCopy ? size : Math.max(size, tracksChanges() ? size : usedBlocks * blockSize);
      if (!asCopy) this._bus.emit({ type: 'BACKUP_PIECE_STARTED', jobId: job.id, channelId, what, pieceNo: index + 1 });
      yield 0;
      const paced = this._withThrottle(own, readBytes, simulateBackupElapsedMs(readBytes));
      if (asCopy) {
        if (copyPath === undefined) {
          const target = this._resolvePath(own.params?.format, tag, 'datafile-copy', 1, { fileNumber: file.fileNo, tablespace: file.tablespace, imageCopy: 'datafile' }, 1, own.params?.destination);
          const wrote = this._writePieceFile(own.params ?? {}, target, renderBackupPieceImage(`[ORACLE RMAN DATAFILE COPY - ${file.sizeBytes} bytes]`, image), file.sizeBytes);
          if (!wrote.ok) return wrote;
          copyPath = target;
        }
        yield paced.elapsedMs;
        written.set(index, { path: copyPath, sizeBytes: file.sizeBytes });
        say(`output file name=${copyPath} tag=${tag.label}\nchannel ${channelId}: datafile copy complete, elapsed time: ${formatElapsed(paced.elapsedMs)}`);
      } else {
        const path = this._resolvePath(own.params?.format, tag, omfKind, index + 1, undefined, 1, own.params?.destination);
        const wrote = this._writePieceFile(own.params ?? {}, path, renderBackupPieceImage(`[ORACLE RMAN BACKUP PIECE - ${size} bytes]`, index === 0 ? image : null), size);
        if (!wrote.ok) return wrote;
        yield paced.elapsedMs;
        written.set(index, { path, sizeBytes: size });
        this._bus.emit({ type: 'BACKUP_PIECE_CREATED', jobId: job.id, channelId, pieceNo: index + 1, piece: { key: { _tag: 'BackupKey', bsKey: BackupKey.peekBsKey(), bpKey: index + 1, copy: 1 }, tag, path, sizeBytes: size, checkpointScn: Scn.ZERO } });
        this._bus.emit({ type: 'BACKUP_SET_COMPLETE', jobId: job.id, channelId, bsKey: BackupKey.peekBsKey(), tag, sizeBytes: size, ...paced });
      }
      return written.size === count ? catalogue() : ok(undefined);
    };
    const tracksChanges = (): boolean => prepare().tracked;
    return {
      weight: file.sizeBytes,
      steps: Array.from({ length: count }, (_, index) => (channel: JobChannel) => {
        identity ??= this._newSetIdentity();
        return this._identified(identity, section.call(this, channel, index));
      }),
    };
  }

  private _doBackupInPieces(job: RmanJob, what: string): Result<void, RmanError> {
    const params = job.params ?? {};
    const { splitPieces: _split, tablespace: _tablespaces, ...rest } = params;
    const files = [...this._selectedDatafiles(params)].sort((a, b) => b.sizeBytes - a.sizeBytes);
    this._ctx.switchChangeTrackingBitmap?.();
    return this._runWork(job, files.map(file => this._unitItem({
      job: { ...job, params: { ...rest, fileNo: String(file.fileNo) } }, what, datafiles: [file],
      opening: channelId => datafileSetOpening(params.compressed === 'true', undefined, channelId),
    })));
  }

  private _withThrottle(job: RmanJob, bytes: number, elapsedMs: number): { elapsedMs: number; throttleMs?: number } {
    const rate = job.params?.rate === undefined ? 0 : Number(job.params.rate);
    if (!(rate > 0)) return { elapsedMs };
    const throttleMs = Math.ceil(bytes / rate) * 1000;
    return { elapsedMs: elapsedMs + throttleMs, throttleMs };
  }

  private _doBackupBackupsets(job: RmanJob): Result<void, RmanError> {
    const params = job.params ?? {};
    const snapshot = this._catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const say = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'backup_backupsets', pct: 30, message }); };
    const imageTypes: ReadonlySet<string> = new Set(['DATAFILECOPY', 'CONTROLFILECOPY']);
    const root = this._recoveryAreaRoot();
    const backupSets = snapshot.value.sets.filter(set => !imageTypes.has(set.type) && (params.fraOnly !== 'true' || set.pieces.some(piece => piece.path.startsWith(root))));
    const wantedKeys = params.keys === undefined ? undefined : params.keys.split(',').map(Number);
    if (wantedKeys?.some(key => !backupSets.some(set => set.bsKey === key)) === true) return err(rmanStack(RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159));
    const window = params.completed === undefined ? null : parseCompletedClause(params.completed, rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
    const selected = backupSets.filter(set => (wantedKeys === undefined || wantedKeys.includes(set.bsKey))
      && (params.fromTag === undefined || set.tag.label === params.fromTag.toUpperCase())
      && (window === null || completedWithin(window, set.completionTime)));
    if (selected.length === 0) {
      say([NO_BACKUP_SET, 'backup cancelled because there are no files to backup'].join('\n'));
      return ok(undefined);
    }
    const copyNumbers = (set: BackupSet): number[] => [...new Set(set.pieces.filter(piece => piece.status === 'AVAILABLE').map(piece => piece.key.copy))].sort((a, b) => a - b);
    const threshold = params.notBackedUpNTimes === undefined ? undefined : Number(params.notBackedUpNTimes);
    const timesBackedUp = (set: BackupSet): number => copyNumbers(set).length - (params.fraOnly === 'true' ? 1 : 0);
    const skipped = threshold === undefined ? [] : selected.filter(set => timesBackedUp(set) >= threshold);
    if (skipped.length > 0) say(skipped.map(set => `skipping backup set key ${set.bsKey}; already backed up ${timesBackedUp(set)} time(s)`).join('\n'));
    const work = selected.filter(candidate => !skipped.includes(candidate));
    return this._runWork(job, work.map(set => ({ steps: [channel => this._identified(this._newSetIdentity(), this._backupBackupset(this._onChannel(job, channel), set, copyNumbers(set), channel.name))] })));
  }

  private *_backupBackupset(job: RmanJob, set: BackupSet, copies: ReadonlyArray<number>, channelId: string): ChannelWork {
    const params = job.params ?? {};
    const say = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'backup_backupsets', pct: 30, message }); };
      const sources = set.pieces.filter(piece => piece.status === 'AVAILABLE' && piece.key.copy === copies[0]).sort((a, b) => a.key.bpKey - b.key.bpKey);
      const added: BackupSet['pieces'][number][] = [];
      for (const [index, source] of sources.entries()) {
        const target = this._resolvePath(params.format, set.tag, 'backupset-copy', index + 1, undefined, copies.length + 1, params.destination);
        const missing = this._missingDestination(params.destination, 'backup piece');
        if (missing !== null) return missing;
        say([
          `channel ${channelId}: input backup set: count=${set.setCount ?? set.bsKey}, stamp=${oracleStamp(this._ctx, set.completionTime)}, piece=${index + 1}`,
          `channel ${channelId}: starting piece ${index + 1} at ${formatOracleDate(rmanWall(this._ctx))}`,
          `channel ${channelId}: backup piece ${source.path}`,
        ].join('\n'));
        const body = this._ctx.vfs.readFile(source.path);
        const written = this._ctx.vfs.writeFile(target, body.ok ? body.value : new Uint8Array(0), source.sizeBytes, 'create-new');
        if (!written.ok) return written;
        const elapsedMs = simulateBackupElapsedMs(source.sizeBytes);
        yield elapsedMs;
        added.push(Object.freeze({ ...source, key: BackupKey.nextCopy(set.bsKey, copies.length + 1), path: target, completionTime: rmanNowMs(this._ctx) }));
        say([
          `piece handle=${target} comment=NONE`,
          `channel ${channelId}: finished piece ${index + 1} at ${formatOracleDate(rmanWall(this._ctx))}`,
          `channel ${channelId}: backup piece complete, elapsed time: ${formatElapsed(elapsedMs)}`,
        ].join('\n'));
      }
      if (params.deleteInput === 'true') {
        for (const piece of set.pieces) {
          this._ctx.vfs.deleteFile(piece.path);
          this._bus.emit({ type: 'BACKUP_PIECE_DELETED', jobId: job.id, path: piece.path, bpKey: recidOf(piece), stamp: oracleStamp(this._ctx, piece.completionTime) });
        }
        this._catalog.recordBackupSet(Object.freeze({ ...set, pieces: Object.freeze(added) }));
      } else {
        this._catalog.recordBackupSet(Object.freeze({ ...set, pieces: Object.freeze([...set.pieces, ...added]) }));
      }
    return ok(undefined);
  }

  private _recoveryAreaRoot(): string {
    return `${(this._ctx.getSpfileParam('db_recovery_file_dest') ?? ORACLE_CONFIG.FRA).replace(/\/+$/, '')}/`;
  }

  private _doBackupRecoveryArea(job: RmanJob): Result<void, RmanError> {
    const params = job.params ?? {};
    const snapshot = this._catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const say = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'backup_recovery_area', pct: 30, message }); };
    const root = this._recoveryAreaRoot();
    const logs = this._archivedLogs().filter(log => log.path.startsWith(root));
    const copies = snapshot.value.sets.filter(set => set.type === 'DATAFILECOPY' && set.pieces.some(piece => piece.path.startsWith(root)));
    const sets = snapshot.value.sets.filter(set => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY' && set.pieces.some(piece => piece.path.startsWith(root)));
    const notices = [logs.length === 0 ? NO_ARCHIVED_LOG : '', copies.length === 0 ? NO_DATAFILE_COPY : '', sets.length === 0 ? NO_BACKUP_SET : ''].filter(line => line !== '');
    if (notices.length > 0) say(notices.join('\n'));
    if (notices.length === 3) {
      say('backup cancelled because there are no files to backup');
      return ok(undefined);
    }
    if (params.destination === undefined) return err(rmanStack(RMAN_ERRORS.RMAN_06603));
    const sub = (built: RmanJob): RmanJob => Object.freeze({ ...built, id: job.id, params: { ...built.params, destination: params.destination as string } });
    if (logs.length > 0) {
      const pending = logs.filter(log => timesBackedUp(snapshot.value.sets, log) < 1);
      const covered = logs.filter(log => !pending.includes(log));
      const ranges: string[] = [];
      for (const log of covered) {
        const last = ranges.length === 0 ? undefined : /^skipping archived logs of thread (\d+) from sequence (\d+) to (\d+);/.exec(ranges[ranges.length - 1]);
        if (last !== null && last !== undefined && Number(last[1]) === log.thread && Number(last[3]) + 1 === log.sequence) ranges[ranges.length - 1] = `skipping archived logs of thread ${log.thread} from sequence ${last[2]} to ${log.sequence}; already backed up`;
        else ranges.push(`skipping archived logs of thread ${log.thread} from sequence ${log.sequence} to ${log.sequence}; already backed up`);
      }
      if (ranges.length > 0) say(ranges.join('\n'));
      if (pending.length > 0) {
        const done = this._doBackup(sub(JobBuilder.backupArchivelog({ notBackedUpNTimes: 1, range: { fromSequence: Math.min(...pending.map(log => log.sequence)), untilSequence: Math.max(...pending.map(log => log.sequence)) } })), 'archivelog');
        if (!done.ok) return done;
      }
    }
    if (copies.length > 0) {
      const sourcesOf = (set: BackupSet): string[] => set.pieces.map(piece => piece.path);
      const backedUp = (set: BackupSet): number => snapshot.value.sets.filter(candidate => candidate.sourceCopies?.some(path => sourcesOf(set).includes(path)) === true).length;
      const covered = copies.filter(set => backedUp(set) >= 1);
      if (covered.length > 0) say(covered.map(set => `skipping datafile copy ${set.pieces[0].path}; already backed up ${backedUp(set)} time(s)`).join('\n'));
      const pending = copies.filter(set => !covered.includes(set));
      if (pending.length > 0) {
        const done = this._doBackup(sub(JobBuilder.backupCopies({ scope: 'all', copyPaths: pending.map(set => set.pieces[0].path) })), 'datafile copies');
        if (!done.ok) return done;
      }
    }
    if (sets.length > 0) {
      const done = this._doBackupBackupsets(sub(JobBuilder.backupBackupsets({ notBackedUpNTimes: 1, fraOnly: true })));
      if (!done.ok) return done;
    }
    return ok(undefined);
  }

  private *_backupCopies(job: RmanJob, channelId: string, what: string): ChannelWork {
    const params = job.params ?? {};
    const snapshot = this._catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const say = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'backup_copies', pct: 30, message }); };
    const tag = params.tag ? RmanTag.of(params.tag) : RmanTag.generate(rmanWall(this._ctx));
    const known = this._ctx.getDatafiles();
    const jobScn = rmanCurrentScn(this._ctx);
    if (params.copies === 'controlfile') {
      const copy = [...snapshot.value.sets].reverse().find(set => set.type === 'CONTROLFILECOPY');
      if (copy === undefined) return err(rmanStack(RMAN_ERRORS.RMAN_20220));
      say([`channel ${channelId}: starting full datafile backup set`, `channel ${channelId}: specifying datafile(s) in backup set`, `input control file copy name=${copy.pieces[0].path}`].join('\n'));
      return yield* this._writeCopyBackupSet(job, channelId, what, tag, jobScn, [], this._controlFileImage(false), 'CONTROLFILE', params.format, params.destination);
    }
    const copies = snapshot.value.sets.filter(set => set.type === 'DATAFILECOPY');
    if (params.copies === 'all') {
      if (copies.length === 0) return err(rmanStack(RMAN_ERRORS.RMAN_20230));
    }
    const absolute = params.copyPath === undefined ? undefined : params.copyPath.startsWith('/') ? params.copyPath : `${ORACLE_CONFIG.HOME}/dbs/${params.copyPath}`;
    if (params.copies === 'name' && !copies.some(set => set.pieces.some(piece => piece.path === absolute))) {
      return err(rmanStack(RMAN_ERRORS.RMAN_20230, rmanMessage(RMAN_ERRORS.RMAN_06015, absolute ?? '')));
    }
    const wantedFiles = params.copies === 'database'
      ? known.map(file => file.fileNo)
      : params.copies === 'datafile'
        ? (params.fileNo ?? '').split(',').map(Number)
        : params.copies === 'tablespace'
          ? known.filter(file => (params.tablespace ?? '').toUpperCase().split(',').includes(file.tablespace.toUpperCase())).map(file => file.fileNo)
          : undefined;
    if (params.copies === 'datafile' || params.copies === 'tablespace') {
      const unknown = unknownTargetFailure(known, { fileNo: params.fileNo, tablespace: params.tablespace });
      if (unknown !== null) return err(unknown);
    }
    const newestFirst = [...copies].reverse();
    const restrictedTo = params.copyPaths === undefined ? undefined : params.copyPaths.split('\n');
    const chosen = new Map<number, BackupSet>();
    for (const set of newestFirst) {
      const fileNo = set.datafiles[0]?.fileNo;
      if (fileNo === undefined || chosen.has(fileNo)) continue;
      if (wantedFiles !== undefined && !wantedFiles.includes(fileNo)) continue;
      if (absolute !== undefined && !set.pieces.some(piece => piece.path === absolute)) continue;
      if (restrictedTo !== undefined && !set.pieces.some(piece => restrictedTo.includes(piece.path))) continue;
      chosen.set(fileNo, set);
    }
    if (wantedFiles !== undefined) {
      const missing = wantedFiles.filter(fileNo => !chosen.has(fileNo));
      if (missing.length > 0) {
        say(missing.map(fileNo => `no copy of datafile ${fileNo} found`).join('\n'));
        if (chosen.size === 0) return err(rmanStack(RMAN_ERRORS.RMAN_06587));
        if (params.copies === 'database') return ok(undefined);
      }
    }
    const sizeOf = (fileNo: number): number => known.find(file => file.fileNo === fileNo)?.sizeBytes ?? 0;
    const ordered = [...chosen.entries()].sort((a, b) => sizeOf(b[0]) - sizeOf(a[0]) || a[0] - b[0]);
    say([`channel ${channelId}: starting full datafile backup set`, ...ordered.flatMap(([fileNo, set]) => [`channel ${channelId}: including datafile copy of datafile ${String(fileNo).padStart(5, '0')} in backup set`, `input file name=${set.pieces[0].path}`])].join('\n'));
    const datafiles: Record<string, string> = {};
    const entries: DatafileEntry[] = [];
    for (const [fileNo, set] of ordered) {
      const original = known.find(file => file.fileNo === fileNo);
      const read = this._ctx.vfs.readFile(set.pieces[0].path);
      const path = original?.path ?? set.datafiles[0].path;
      if (read.ok) datafiles[path] = new TextDecoder().decode(read.value);
      entries.push(Object.freeze({ ...set.datafiles[0], path }));
    }
    return yield* this._writeCopyBackupSet(job, channelId, what, tag, jobScn, entries, { datafiles, scn: this._ctx.getCurrentScn?.() }, 'FULL', params.format, params.destination, ordered.map(([, set]) => set.pieces[0].path));
  }

  private *_writeCopyBackupSet(
    job: RmanJob, channelId: string, what: string, tag: RmanTag, jobScn: number, entries: ReadonlyArray<DatafileEntry>,
    image: ControlFileImage | { datafiles: Record<string, string>; scn?: number }, type: 'FULL' | 'CONTROLFILE', format: string | undefined,
    destination?: string, sourceCopies?: ReadonlyArray<string>,
  ): ChannelWork {
    const isControlfile = type === 'CONTROLFILE';
    const path = this._resolvePath(format, tag, isControlfile ? 'controlfile-spfile' : 'datafile-full', 1, undefined, 1, destination);
    const size = Math.max(1, entries.reduce((total, entry) => total + (this._ctx.getDatafiles().find(file => file.fileNo === entry.fileNo)?.sizeBytes ?? 0), 0)) || 9_650_176;
    if (format === undefined && destination === undefined) {
      let overflow = this._recoveryAreaOverflow(size);
      if (overflow) { this._reclaimObsolete(size); overflow = this._recoveryAreaOverflow(size); }
      if (overflow) return err(overflow);
    }
    this._bus.emit({ type: 'BACKUP_PIECE_STARTED', jobId: job.id, channelId, what, pieceNo: 1 });
    const missingDestination = this._missingDestination(destination, 'backup piece');
    if (missingDestination !== null) return missingDestination;
    const body = isControlfile
      ? renderControlFileImage(`[ORACLE RMAN BACKUP PIECE - ${size} bytes]`, image as ControlFileImage)
      : renderBackupPieceImage(`[ORACLE RMAN BACKUP PIECE - ${size} bytes]`, image as { datafiles: Record<string, string>; scn?: number });
    const written = this._ctx.vfs.writeFile(path, new TextEncoder().encode(body), size, 'create-new');
    if (!written.ok) return written;
    const elapsedMs = simulateBackupElapsedMs(size);
    yield elapsedMs;
    const created = BackupSetFactory.createBackupSet({ scn: jobScn, type, level: 0, path, sizeBytes: size, tag, nowMs: rmanNowMs(this._ctx), elapsedMs, datafiles: entries });
    const set = sourceCopies === undefined ? created : Object.freeze({ ...created, sourceCopies });
    this._bus.emit({ type: 'BACKUP_PIECE_CREATED', jobId: job.id, channelId, piece: { key: set.pieces[0].key, tag, path, sizeBytes: size, checkpointScn: set.pieces[0].checkpointScn } });
    const recorded = this._catalog.recordBackupSet(set);
    if (!recorded.ok) return recorded;
    this._bus.emit({ type: 'BACKUP_SET_COMPLETE', jobId: job.id, channelId, bsKey: set.bsKey, tag, sizeBytes: size, elapsedMs });
    this._refreshControlFiles();
    return ok(undefined);
  }

  private _readDatafileImages(
    datafiles: ReadonlyArray<{ path: string }>,
  ): Record<string, string> {
    const out: Record<string, string> = {};
    for (const df of datafiles) {
      const read = this._ctx.vfs.readFile(df.path);
      if (read.ok) out[df.path] = new TextDecoder().decode(read.value);
    }
    return out;
  }

  private readonly _restoredCheckpoints = new Map<number, { readonly scn: number; readonly timeMs: number }>();

  private _datafileInSet(set: BackupSet, df: DatafileInfo): string | undefined {
    const path = set.datafiles.find(entry => entry.fileNo === df.fileNo)?.path ?? df.path;
    for (const piece of set.pieces) {
      const body = parseBackupPieceImage(this._readText(piece.path))?.datafiles[path];
      if (body !== undefined) return body;
    }
    return undefined;
  }

  private _newestImages(sets: ReadonlyArray<BackupSet>): Record<string, string> {
    const newestFirst = [...sets].sort((x, y) => y.completionTime - x.completionTime || y.bsKey - x.bsKey);
    const images: Record<string, string> = {};
    for (const set of newestFirst) {
      for (const piece of set.pieces) {
        for (const [path, body] of Object.entries(parseBackupPieceImage(this._readText(piece.path))?.datafiles ?? {})) images[path] ??= body;
      }
    }
    return images;
  }

  private _logsOfBackup(params: Readonly<Record<string, string>>): ReadonlyArray<ArchivedLogRecord> {
    const number = (key: string): number | undefined => (params[key] === undefined ? undefined : Number(params[key]));
    const selected = selectArchivedLogs(this._archivedLogs(), {
      fromSequence: number('fromSequence'), untilSequence: number('untilSequence'),
      sequence: number('sequence'), thread: number('thread'), fromScn: number('fromScn'), untilScn: number('untilScn'),
    }, undefined, inCurrentIncarnation(this._ctx)).filter(log => log.expired !== true);
    const times = number('notBackedUpNTimes');
    if (times === undefined) return selected;
    const snapshot = this._catalog.listAll();
    return snapshot.ok ? selected.filter(log => timesBackedUp(snapshot.value.sets, log) < times) : selected;
  }

  private _availableArchivedLogSets(): BackupSet[] {
    const snap = this._catalog.listAll();
    if (snap.ok === false) return [];
    return snap.value.sets.filter(set => set.type === 'ARCHIVELOG').flatMap(set => availableCopiesOf(set) ?? []);
  }

  private _archivedLogs(): ReadonlyArray<ArchivedLogRecord> {
    const declares = this._ctx.getArchivedLogs?.();
    if (declares !== undefined) return [...declares].sort(redoOrder(this._ctx));
    const paths = this._ctx.getArchivelogPaths?.() ?? [];
    return paths.map((p, i) => archivedLogFromPath(p, i)).sort(redoOrder(this._ctx));
  }

  private _archivedLogsOfRepository(afterScn = 0): ReadonlyArray<ArchivedLogRecord> {
    const known = this._archivedLogs();
    const snapshot = this._catalog.listAll();
    if (snapshot.ok === false) return known;
    const entryIdentity = (entry: ArchivedLogEntry): string => archivedLogIdentity({ thread: entry.thread, sequence: entry.sequence, firstScn: entry.lowScn, incarnation: entry.incarnation });
    const recovered = new Map<string, ArchivedLogRecord>(known.map(log => [archivedLogIdentity(log), log]));
    for (const set of snapshot.value.sets) {
      if (set.type !== 'ARCHIVELOG') continue;
      const entries = set.archivedLogs ?? [];
      if (entries.every(entry => entry.nextScn <= afterScn || recovered.has(entryIdentity(entry)))) continue;
      for (const piece of set.pieces) {
        const read = this._ctx.vfs.readFile(piece.path);
        if (read.ok === false) continue;
        const paths = Object.keys(parseBackupPieceImage(new TextDecoder().decode(read.value))?.archivedLogs ?? {});
        entries.forEach((entry, index) => {
          const key = entryIdentity(entry);
          if (recovered.has(key) || paths[index] === undefined) return;
          recovered.set(key, { thread: entry.thread, sequence: entry.sequence, path: paths[index], firstScn: entry.lowScn, nextScn: entry.nextScn, firstTime: entry.lowTime, nextTime: entry.nextTime, incarnation: entry.incarnation });
        });
      }
    }
    return [...recovered.values()].sort(redoOrder(this._ctx));
  }

  private _readArchivedLogImages(logs: ReadonlyArray<ArchivedLogRecord> = this._archivedLogs()): Record<string, string> {
    const out: Record<string, string> = {};
    for (const log of logs) {
      const read = this._ctx.vfs.readFile(log.path);
      if (read.ok) out[log.path] = new TextDecoder().decode(read.value);
    }
    return out;
  }

  private _incrementalStartScns(files: ReadonlyArray<DatafileInfo>, cumulative: boolean): Map<number, number> {
    const catalogued = this._catalog.listAll();
    const parents = catalogued.ok
      ? catalogued.value.sets.filter(set => (set.type === 'INCREMENTAL_0' || (!cumulative && set.type === 'INCREMENTAL_1')) && set.pieces.some(piece => piece.status === 'AVAILABLE'))
      : [];
    const starts = new Map<number, number>();
    for (const file of files) {
      const checkpoints = parents.flatMap(set => set.datafiles.filter(entry => entry.fileNo === file.fileNo).map(entry => entry.ckpScn.value));
      starts.set(file.fileNo, checkpoints.length === 0 ? 0 : Math.max(...checkpoints));
    }
    return starts;
  }

  private _backupSetBytesOf(files: ReadonlyArray<DatafileInfo>, free: ReadonlyMap<number, number> | undefined): number {
    return files.reduce((total, file) => total + Math.max(0, file.sizeBytes - (free?.get(file.fileNo) ?? 0)), 0);
  }

  private _bytesOf(paths: ReadonlyArray<string>): number {
    let total = 0;
    for (const path of paths) {
      const read = this._ctx.vfs.readFile(path);
      if (read.ok) total += read.value.length;
    }
    return total;
  }

  private _restoreArchivedLogFromBackup(log: ArchivedLogRecord): string | null {
    const snap = this._catalog.listAll();
    if (snap.ok === false) return null;
    const { path } = log;
    for (const set of snap.value.sets) {
      if (set.type !== 'ARCHIVELOG' || !this._mayHold(set, [log])) continue;
      for (const piece of set.pieces) {
        const read = this._ctx.vfs.readFile(piece.path);
        if (read.ok === false) continue;
        const image = parseBackupPieceImage(new TextDecoder().decode(read.value));
        const body = image?.archivedLogs?.[path];
        if (body === undefined) continue;
        const written = this._ctx.vfs.writeFile(path, new TextEncoder().encode(body));
        if (written.ok) return piece.path;
      }
    }
    return null;
  }

  private _readText(path: string): string | null {
    const read = this._ctx.vfs.readFile(path);
    return read.ok ? new TextDecoder().decode(read.value) : null;
  }

  private _readDatafile(path: string): string | null {
    const text = this._readText(path);
    return text === null ? null : imageCopyBody(text);
  }

  private _lineage(): IncarnationLineage {
    return new IncarnationLineage(this._ctx);
  }

  private _archivedRedo(logs: ReadonlyArray<ArchivedLogRecord>): RedoSource[] {
    const lineage = this._lineage();
    return logs.flatMap((log): RedoSource[] => {
      const text = this._readText(log.path);
      if (text === null) return [];
      const ceiling = lineage.redoCeiling(log) ?? log.firstScn;
      const image = parseBackupPieceImage(text);
      const closedBeforeCeiling = (image?.scn ?? log.nextScn) < ceiling;
      return [{
        sequence: log.sequence, firstScn: log.firstScn, nextScn: Math.min(log.nextScn, ceiling),
        image: closedBeforeCeiling ? image : null, records: parseRedoStream(text).filter(record => record.scn < ceiling),
      }];
    });
  }

  private _onlineRedo(): RedoSource[] {
    if (!this._lineage().lastOpenedIsHeld || this._ctx.mountedControlFile?.()?.behindDatafiles === true) return [];
    return (this._ctx.getOnlineRedo?.() ?? [])
      .flatMap(log => log.members.filter(member => this._ctx.vfs.fileExists(member)).slice(0, 1).map(path => ({ ...log, path })))
      .map(log => ({ path: log.path, sequence: log.sequence, firstScn: log.firstScn, nextScn: log.nextScn, image: null, records: log.records }));
  }

  private _redoAvailable(logs: ReadonlyArray<ArchivedLogRecord>): RedoSource[] {
    const archived = this._archivedRedo(logs);
    return [...archived, ...this._onlineRedo().filter(group => !archived.some(log => log.sequence === group.sequence && log.firstScn === group.firstScn))];
  }

  private _recoveryStartScn(df: DatafileInfo): number {
    const restored = this._restoredCheckpoints.get(df.fileNo)?.scn;
    const stamped = datafileCheckpointScn(this._readDatafile(df.path));
    if (stamped !== undefined && restored !== undefined) return Math.max(stamped, restored);
    return stamped ?? restored ?? this._ctx.getCheckpointScn?.() ?? 0;
  }

  private _recoveryBound(params: Readonly<Record<string, string>>, sources: () => ReadonlyArray<RedoSource>): number {
    const bound = params.untilTime === undefined ? null : parseRmanTime(params.untilTime, rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
    if (bound === null) return params.untilScn === undefined ? Number.POSITIVE_INFINITY : Number(params.untilScn) - 1;
    const later = sources().flatMap(source => source.records.filter(record => record.atMs !== undefined && record.atMs > bound).map(record => record.scn - 1));
    const lineage = this._lineage();
    const laterLogs = this._archivedLogsOfRepository().filter(log => lineage.holdsRedo(log) && log.firstTime !== undefined && log.firstTime > bound).map(log => log.firstScn);
    return Math.min(Number.POSITIVE_INFINITY, ...later, ...laterLogs);
  }

  private _logClosedAfter(untilTime: string | undefined): { untilScn?: number } {
    const bound = untilTime === undefined ? null : parseRmanTime(untilTime, rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
    const lineage = this._lineage();
    const covering = bound === null ? [] : this._archivedLogsOfRepository().filter(log => lineage.holdsRedo(log) && log.nextTime !== undefined && log.nextTime >= bound).map(log => log.nextScn);
    return covering.length === 0 ? {} : { untilScn: Math.min(...covering) };
  }

  private _writeSnapshotControlfile(): Result<void, RmanError> {
    const path = snapshotControlfilePath(this._snapshotControlfile(), this._ctx.dbName);
    const directory = path.slice(0, path.lastIndexOf('/'));
    this._ctx.vfs.ensureDirectory?.(directory);
    const body = renderControlFileImage('[ORACLE SNAPSHOT CONTROL FILE]', this._controlFileImage());
    return this._ctx.vfs.writeFile(path, new TextEncoder().encode(body));
  }

  private _controlFileImage(withSpfile = false): ControlFileImage {
    const snap = this._catalog.listAll();
    const spfile = withSpfile ? this._ctx.readSpfile?.() ?? null : null;
    return {
      ...(spfile === null ? {} : { spfile }),
      dbName: this._ctx.dbName,
      dbId: this._ctx.dbId.value,
      datafiles: this._ctx.getDatafiles().map(df => ({
        fileNo: df.fileNo, path: df.path, sizeBytes: df.sizeBytes, tablespace: df.tablespace,
      })),
      backupSets: snap.ok ? [...snap.value.sets] : [],
      ...this._ctx.mountedControlFile?.()?.records(),
      version: this._controlFileVersion(),
    };
  }

  private _controlFileVersion(): number {
    const textOf = (path: string): string | null => {
      const read = this._ctx.vfs.fileExists(path) ? this._ctx.vfs.readFile(path) : null;
      return read?.ok === true ? new TextDecoder().decode(read.value) : null;
    };
    return latestControlFileVersion((this._ctx.getControlFilePaths?.() ?? []).map((path) => ({ path, text: textOf(path) })));
  }

  private _refreshControlFiles(): void {
    const paths = this._ctx.getControlFilePaths?.() ?? [];
    if (paths.length === 0) return;
    const current = this._controlFileImage();
    const image = { ...current, version: (current.version ?? 0) + 1 };
    paths.forEach((path, index) => {
      if (this._ctx.vfs.fileExists(path)) this._ctx.vfs.writeFile(path, new TextEncoder().encode(controlFileBody(index, image)));
    });
  }

  restoreControlFilesFromImage(image: ControlFileImage): number {
    const paths = this._ctx.getControlFilePaths?.() ?? [];
    paths.forEach((path, index) => {
      this._ctx.vfs.writeFile(path, new TextEncoder().encode(controlFileBody(index, image)));
    });
    const recorded = image.backupSets.map(raw => raw as BackupSet).filter(set => set && typeof set === 'object' && Array.isArray(set.pieces));
    const keys = new Set(recorded.map(set => set.bsKey));
    const snapshot = this._catalog.listAll();
    const present = snapshot.ok ? snapshot.value.sets : [];
    for (const set of present.filter(candidate => !keys.has(candidate.bsKey))) {
      if (this._catalog.deleteBackupSet(set.bsKey).ok) rememberUncataloged(this._catalog, set);
    }
    const missing = recorded.filter(set => !present.some(candidate => candidate.bsKey === set.bsKey));
    const restored = missing.filter(set => this._catalog.recordBackupSet(set).ok).length;
    this._ctx.mountedControlFile?.()?.adopt(image, setId => keys.has(setId));
    return restored;
  }

  private _recoveryAreaOverflow(sizeBytes: number): RmanError | null {
    const limitText = this._ctx.getSpfileParam('db_recovery_file_dest_size');
    const limit = parseSize(limitText);
    if (limit <= 0) return null;
    const used = this._ctx.getRecoveryAreaUsedBytes?.() ?? 0;
    if (used + sizeBytes <= limit) return null;
    return {
      code: 'VFS_NO_SPACE',
      message: [ORACLE_ERRORS.ORA_19809, oracleError(ORACLE_ERRORS.ORA_19804, sizeBytes, limit)].join('\n'),
      available: Math.max(0, limit - used),
    };
  }

  /** Resolve a piece file path from an optional FORMAT template + tag. */
  private _resolvePath(
    format: string | undefined, tag: RmanTag, kind: OmfBackupKind, pieceNumber = 1,
    seul?: { fileNumber?: number; tablespace?: string; imageCopy?: ImageCopyKind }, copyNumber = 1, destination?: string,
  ): string {
    if (!format) {
      const dest = destination ?? this._ctx.getSpfileParam('db_recovery_file_dest') ?? ORACLE_CONFIG.FRA;
      const path = kind === 'datafile-copy' && seul?.tablespace !== undefined
        ? omfDatafileCopyPath(dest, dbUniqueNameOf(this._ctx), seul.tablespace)
        : generatePieceName(dbUniqueNameOf(this._ctx), tag, dest, kind, rmanWall(this._ctx), oracleStamp(this._ctx, rmanNowMs(this._ctx)));
      if (destination === undefined || this._ctx.vfs.directoryExists?.(destination) !== false) this._ctx.vfs.ensureDirectory?.(path.slice(0, path.lastIndexOf('/')));
      return path;
    }
    const at = this._setIdentity?.at ?? rmanWall(this._ctx);
    return resolveFormatSpec(format, {
      autobackupSequence: format.includes('%F') ? this._nextAutobackupSequence(format, at) : undefined,
      dbName:       this._ctx.dbName,
      dbId:         this._ctx.dbId.value,
      activationId: this._ctx.dbId.value % 1_000_000_000,
      setNumber:    this._setIdentity?.number ?? BackupKey.peekBsKey(),
      pieceNumber,
      copyNumber,
      logSequence:  1,
      logThread:    1,
      at,
      fileNumber:   seul?.fileNumber,
      tablespace:   seul?.tablespace,
      imageCopy:    seul?.imageCopy,
    });
  }

  private _nextAutobackupSequence(format: string, day: Date): number {
    const snapshot = this._catalog.listAll();
    const catalogued = snapshot.ok ? snapshot.value.sets.flatMap(set => set.pieces.map(piece => piece.path)) : [];
    const directory = format.slice(0, format.lastIndexOf('/'));
    const onDisk = directory !== '' && !directory.includes('%') ? this._ctx.vfs.listFilesRecursively?.(directory) ?? [] : [];
    return nextAutobackupSequence(format, this._ctx.dbId.value, day, [...catalogued, ...onDisk]);
  }

  private _missingDestination(destination: string | undefined, object: string): Result<never, RmanError> | null {
    if (destination === undefined || this._ctx.vfs.directoryExists?.(destination) !== false) return null;
    return err(rmanStack(oracleError(ORACLE_ERRORS.ORA_01264, object), ORACLE_ERRORS.ORA_01262, OS_ERROR_NO_SUCH_FILE));
  }

  private _untilBeforeResetlogs(params: Readonly<Record<string, string>>): RmanError | null {
    const bound = params.untilTime === undefined ? null : parseRmanTime(params.untilTime, rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
    const resetTime = this._lineage().current?.resetTime.getTime();
    if (bound !== null && resetTime !== undefined && currentIncarnationScn(this._ctx) > 1 && bound < resetTime) return rmanStack(RMAN_ERRORS.RMAN_20207);
    if (bound !== null || params.untilScn === undefined) return null;
    const resetScn = currentIncarnationScn(this._ctx);
    return resetScn > 0 && Number(params.untilScn) <= resetScn ? rmanStack(RMAN_ERRORS.RMAN_20208) : null;
  }

  private _withRestorePointScn(params: Readonly<Record<string, string>>): Result<Readonly<Record<string, string>>, RmanError> {
    if (params.untilRestorePoint === undefined) return ok(params);
    const point = (this._ctx.getRestorePoints?.() ?? []).find(candidate => candidate.name === params.untilRestorePoint);
    if (point === undefined) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06749, params.untilRestorePoint)));
    return ok({ ...params, untilScn: String(point.scn) });
  }

  private readonly _pieceVerdicts = new Map<string, PieceVerdict>();

  private _doRestore(job: RmanJob, channelId: string): Result<void, RmanError> {
    this._pieceVerdicts.clear();
    const resolved = this._withRestorePointScn(job.params ?? {});
    if (resolved.ok === false) return resolved;
    const params = resolved.value;
    if (params.oddConvertPatterns !== undefined) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06588, params.oddConvertPatterns)));
    const beforeResetlogs = this._untilBeforeResetlogs(params);
    if (beforeResetlogs !== null) return err(beforeResetlogs);
    // PREVIEW et VALIDATE n'ecrivent aucun datafile : l'exigence de
    // l'etat MOUNT ne porte que sur la forme qui en REECRIT.
    const lectureSeule = params.preview === 'true' || params.validate === 'true';
    const inst = this._ctx.getInstanceState?.();
    const scopedFiles = params.fileNo !== undefined || params.tablespace !== undefined ? this._selectedDatafiles(params) : null;
    if (!lectureSeule && inst === 'OPEN') {
      const inScope = (scopedFiles ?? this._ctx.getDatafiles())
        .filter(df => this._ctx.isDatafileOffline?.(df.fileNo) !== true);
      const online = inScope[0];
      if (online !== undefined) {
        const catalogued = this._catalog.listAll();
        const supplier = catalogued.ok ? newestSupplierOf(catalogued.value.sets, online.fileNo) : undefined;
        const piece = supplier?.pieces[0];
        if (supplier !== undefined && piece !== undefined) {
          this._bus.emit({
            type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'restore_set', pct: 30,
            message: `channel ${channelId}: starting datafile backup set restore\nchannel ${channelId}: specifying datafile(s) to restore from backup set`,
          });
          for (const df of inScope.filter(file => supplier.datafiles.some(entry => entry.fileNo === file.fileNo))) {
            this._bus.emit({ type: 'RESTORE_DATAFILE_STARTED', jobId: job.id, channelId, fileNo: df.fileNo, to: df.path });
          }
          this._bus.emit({
            type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'restore_piece', pct: 40,
            message: `channel ${channelId}: reading from backup piece ${piece.path}`,
          });
        }
        return err(rmanStack(
          oracleError(ORACLE_ERRORS.ORA_19870, piece?.path ?? '').trimEnd(),
          rmanMessage(ORACLE_ERRORS.ORA_19573, online.fileNo),
          ORACLE_ERRORS.ORA_19890,
          ORACLE_ERRORS.ORA_45909));
      }
    } else if (inst === 'SHUTDOWN') {
      return err(rmanInstanceDown(true));
    } else if (!lectureSeule && inst === 'NOMOUNT') {
      return err(rmanDatabaseNotMounted());
    }
    const snap = this._catalog.listAll();
    if (snap.ok === false) return snap;
    const lineage = this._lineage();
    const recorded = snap.value.sets.filter(set => lineage.holdsBackup(set.startTime, set.pieces[0]?.checkpointScn.value ?? 0));
    let sets = recorded.filter(set => set.datafiles.length > 0 && set.type !== 'INCREMENTAL_1');
    if (params.tag) sets = sets.filter(s => s.tag.label.toUpperCase() === params.tag);
    const restoreTablespace = params.tablespace ? params.tablespace.toUpperCase() : undefined;
    const restoreFileNo = params.fileNo ? params.fileNo : undefined;
    const requestedFiles = params.fileNo?.split(',').map(part => Number(part.trim())) ?? [];
    const requestedSpaces = params.tablespace?.toUpperCase().split(',').map(part => part.trim()) ?? [];
    const requestRank = (df: DatafileInfo): number => requestedFiles.length > 0 ? requestedFiles.indexOf(df.fileNo) : requestedSpaces.indexOf(df.tablespace.toUpperCase());
    const requestedTargets = [...this._selectedDatafiles(params)].sort((a, b) => requestRank(a) - requestRank(b));

    // SET UNTIL SCN/TIME (PITR) — only backup sets checkpointed at or
    // before the requested bound are eligible; a later set would restore
    // data past the point-in-time the operator asked to recover to.
    if (params.untilScn !== undefined || params.untilTime !== undefined) {
      const untilScn  = params.untilScn !== undefined ? Number(params.untilScn) : undefined;
      const untilTimeMs = params.untilTime !== undefined ? parseRmanTime(params.untilTime, rmanNowMs(this._ctx), this._ctx.hostZoneName?.()) : null;
      sets = sets.filter(s => {
        if (untilScn !== undefined) return s.pieces[0].checkpointScn.value <= untilScn;
        if (untilTimeMs !== null) return s.completionTime <= untilTimeMs;
        return true;
      });
    }
    sets = sets.flatMap(set => availableCopiesOf(set) ?? []);
    const copiesOf = (fileNo: number): BackupSet[] => recorded.filter(set => set.type === 'DATAFILECOPY' && set.pieces[0]?.status === 'AVAILABLE' && set.datafiles.some(entry => entry.fileNo === fileNo) && this._ctx.vfs.fileExists(set.pieces[0].path));
    const unsaved = requestedTargets.filter(df => !sets.some(set => set.datafiles.some(entry => entry.fileNo === df.fileNo)) && copiesOf(df.fileNo).length === 0);
    const created = params.tag === undefined ? unsaved.filter(df => df.creation !== undefined) : [];
    const uncovered = unsaved.filter(df => !created.includes(df));
    const restoreTargets = requestedTargets.filter(df => !created.includes(df));
    if (uncovered.length > 0) {
      return err(rmanStack(
        RMAN_ERRORS.RMAN_06026_ABORT,
        ...uncovered.map(df => df.fileNo).sort((a, b) => b - a).map(fileNo => rmanMessage(RMAN_ERRORS.RMAN_06023_DATAFILE, fileNo))));
    }

    const suppliers = restoreSuppliers(sets, restoreTargets.map(df => df.fileNo));
    const supplyOf = (set: BackupSet): BackupSet => ({ ...set, datafiles: set.datafiles.filter(entry => restoreTargets.some(df => df.fileNo === entry.fileNo) && newestSupplierOf(sets, entry.fileNo) === set) });
    if (params.preview === 'true') {
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'preview', pct: 60,
        message: restorePreviewLines(suppliers.map(supplyOf), this._archivedLogs().filter(log => lineage.holdsRedo(log)),
          params.untilScn !== undefined ? Number(params.untilScn) : undefined, this._ctx, this._ctx.dbName, params.summary === 'true',
          this._availableArchivedLogSets(), new Map(restoreTargets.filter(df => df.readOnly === true && df.frozenCheckpointScn !== undefined).map(df => [df.fileNo, df.frozenCheckpointScn as number]))).join('\n'),
      });
      return ok(undefined);
    }
    // RESTORE ... VALIDATE repond a la meme question que VALIDATE
    // BACKUPSET — « ce jeu est-il restaurable ? » — et doit donc lire
    // les pieces par le meme predicat, sans rien ecrire sur le disque.
    if (params.validate === 'true' && params.header === 'true') {
      for (const set of suppliers) {
        const block = setValidationLines(this._ctx.vfs, set, FIRST_AUTOMATIC_CHANNEL);
        if ('fault' in block) return err({ code: 'ERROR_STACK', message: block.fault });
      }
      const shown = suppliers.map(supplyOf);
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'validate_header', pct: 30, message: [...backupSetLines(shown, this._ctx), 'validation succeeded for backup piece'].join('\n') });
      this._bus.emit({ type: 'VALIDATION_REPORT', jobId: job.id, files: [], elapsedMs: 1_000, completion: 'none' });
      return ok(undefined);
    }
    if (params.validate === 'true') return this._validateWithFailover(job, sets.filter(set => set.type !== 'DATAFILECOPY'), restoreTargets.filter(df => sets.some(set => set.type !== 'DATAFILECOPY' && set.datafiles.some(entry => entry.fileNo === df.fileNo))));

    const newnames: Readonly<Record<number, string>> = params.newnames === undefined ? {} : JSON.parse(params.newnames) as Record<number, string>;
    const tsFilter   = restoreTablespace;
    const fileFilter = restoreFileNo;
    const datafiles  = restoreTargets;
    for (const df of created) this._createDatafile(job, df, newnames[df.fileNo] ?? df.path);
    if (requestedTargets.length === 0 && (tsFilter || fileFilter !== undefined)) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_06023_RESTORE_SCOPE));
    }

    const backupSets = sets.filter(set => set.type !== 'DATAFILECOPY');
    const supplierOf = (df: DatafileInfo): BackupSet | undefined => newestSupplierOf(backupSets, df.fileNo);
    const untilScnBound = params.untilScn !== undefined ? Number(params.untilScn) : undefined;
    const checkpointOf = (set: BackupSet, fileNo: number): number => set.datafiles.find(entry => entry.fileNo === fileNo)?.ckpScn.value ?? set.pieces[0]?.checkpointScn.value ?? 0;
    const newestCopy = (df: DatafileInfo): BackupSet | undefined => recorded
      .filter(set => set.type === 'DATAFILECOPY' && set.pieces[0]?.status === 'AVAILABLE' && set.datafiles.some(entry => entry.fileNo === df.fileNo)
        && this._ctx.vfs.fileExists(set.pieces[0].path) && (untilScnBound === undefined || checkpointOf(set, df.fileNo) <= untilScnBound))
      .sort((a, b) => checkpointOf(b, df.fileNo) - checkpointOf(a, df.fileNo) || b.bsKey - a.bsKey)[0];
    const copyWins = (df: DatafileInfo): boolean => {
      const copy = newestCopy(df);
      const set = supplierOf(df);
      return copy !== undefined && (set === undefined || this._readableSetOrNone(set).length === 0 || checkpointOf(copy, df.fileNo) >= checkpointOf(set, df.fileNo));
    };
    const alreadyRestored = datafiles.filter(df => this._alreadyRestored(df, copyWins(df) ? newestCopy(df) : supplierOf(df)));
    if (alreadyRestored.length > 0) {
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'restore_skipped', pct: 10,
        message: alreadyRestored.map(df => `skipping datafile ${df.fileNo}; already restored to file ${df.path}`).join('\n'),
      });
    }
    const pending = datafiles.filter(df => !alreadyRestored.includes(df));
    if (pending.length === 0) {
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'restore_not_done', pct: 90,
        message: 'restore not done; all files read only, offline, excluded, or already restored',
      });
      return ok(undefined);
    }
    const copyFiles = pending.filter(df => copyWins(df));
    for (const df of copyFiles) {
      const copy = newestCopy(df) as BackupSet;
      const destination = newnames[df.fileNo] ?? df.path;
      const number = String(df.fileNo).padStart(5, '0');
      const copyMs = simulateBackupElapsedMs(df.sizeBytes);
      const content = this._ctx.vfs.readFile(copy.pieces[0].path);
      this._ctx.vfs.writeFile(destination, content.ok ? new TextEncoder().encode(imageCopyBody(new TextDecoder().decode(content.value))) : new TextEncoder().encode(`[ORACLE DATAFILE - ${df.tablespace} tablespace]`));
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'restore_from_copy', pct: 40,
        message: [`channel ${channelId}: restoring datafile ${number}`,
          `input datafile copy RECID=${recidOf(copy.pieces[0])} STAMP=${oracleStamp(this._ctx, copy.pieces[0].completionTime)} file name=${copy.pieces[0].path}`,
          `destination for restore of datafile ${number}: ${destination}`,
          `channel ${channelId}: copied datafile copy of datafile ${number}, elapsed time: ${formatElapsed(copyMs)}`,
          `output file name=${destination} RECID=0 STAMP=0`].join('\n'),
      });
      this._ctx.spendHostTime?.(copyMs);
      if (destination === df.path) {
        this._noteRestored(df, copy);
      }
    }
    const outcome = this._restoreWithFailover(job, backupSets, pending.filter(df => !copyFiles.includes(df)), newnames, params.tag === undefined);
    if (outcome.ok === false) return outcome;
    this._pendingRecoveryGap = true;
    this._ctx.restartChangeTracking?.();
    return ok(undefined);
  }

  private _verdictOf(path: string): PieceVerdict {
    const known = this._pieceVerdicts.get(path);
    if (known !== undefined) return known;
    const verdict = validateBackupPiece(this._ctx.vfs, path);
    this._pieceVerdicts.set(path, verdict);
    return verdict;
  }

  private _readableSetOrNone(set: BackupSet): BackupSet[] {
    const readable = readableCopyOf(set, piece => this._verdictOf(piece.path).fault === null);
    return readable === null ? [] : [readable];
  }

  private _faultOf(set: BackupSet): PieceVerdict {
    const verdicts = set.pieces.map(piece => this._verdictOf(piece.path));
    return verdicts.find(verdict => verdict.fault !== null) ?? verdicts[0];
  }

  private _nothingLeftToRestore(files: ReadonlyArray<DatafileInfo>): RmanError {
    return rmanStack(
      RMAN_ERRORS.RMAN_06026_ABORT,
      ...files.map(df => df.fileNo).sort((a, b) => b - a).map(fileNo => rmanMessage(RMAN_ERRORS.RMAN_06023_DATAFILE, fileNo)));
  }

  private _restoreWithFailover(job: RmanJob, sets: ReadonlyArray<BackupSet>, files: ReadonlyArray<DatafileInfo>, newnames: Readonly<Record<number, string>>, mayCreate: boolean): Result<void, RmanError> {
    let candidates = sets;
    let remaining = files;
    while (remaining.length > 0) {
      const suppliers = restoreSuppliers(candidates, remaining.map(df => df.fileNo));
      const groups = suppliers.map(set => ({ set, files: remaining.filter(df => newestSupplierOf(candidates, df.fileNo) === set) }));
      const orphans = remaining.filter(df => !groups.some(group => group.files.includes(df)));
      const lost = orphans.filter(df => !mayCreate || df.creation === undefined);
      if (lost.length > 0) return err(this._nothingLeftToRestore(lost));
      for (const df of orphans) this._createDatafile(job, df, newnames[df.fileNo] ?? df.path);
      const sectioned = suppliers.some(set => set.sections !== undefined);
      const rank = (group: typeof groups[number]): number => (sectioned ? Math.min(...group.files.map(df => df.fileNo)) : group.set.bsKey);
      const unreadable = groups.filter(({ set }) => this._readableSetOrNone(set).length === 0);
      const outcome = this._runWork(job, [...groups].sort((x, y) => rank(x) - rank(y)).flatMap(group => {
        if (unreadable.includes(group)) return [{ steps: [(channel: JobChannel) => this._failToRestoreSet(job, channel.name, group.set, group.files, newnames)] }];
        const [set] = this._readableSetOrNone(group.set);
        if (set.sections === undefined) return [{ steps: [(channel: JobChannel) => this._restoreSet(job, channel.name, set, group.files, newnames)] }];
        const [file] = group.files;
        const pending = { sections: set.sections };
        return set.pieces.slice(0, set.sections).map((_piece, index) => ({ steps: [(channel: JobChannel) => this._restoreSection(job, channel.name, set, file, newnames, index, pending)] }));
      }));
      if (outcome.ok === false) return outcome;
      if (unreadable.length > 0) this._say(job, 'failover', 'failover to previous backup\n');
      candidates = candidates.filter(set => !unreadable.some(group => group.set === set));
      remaining = unreadable.flatMap(group => group.files);
    }
    return ok(undefined);
  }

  private _validateWithFailover(job: RmanJob, sets: ReadonlyArray<BackupSet>, files: ReadonlyArray<DatafileInfo>): Result<void, RmanError> {
    let candidates = sets;
    let remaining = files;
    const read: BackupSet[] = [];
    while (remaining.length > 0) {
      const lost = remaining.filter(df => newestSupplierOf(candidates, df.fileNo) === undefined);
      if (lost.length > 0) return err(this._nothingLeftToRestore(lost));
      const suppliers = restoreSuppliers(candidates, remaining.map(df => df.fileNo));
      const failed = suppliers.filter(set => this._readableSetOrNone(set).length === 0);
      const readable = suppliers.flatMap(set => this._readableSetOrNone(set));
      const validated = this._runWork(job, suppliers.map(set => ({
        steps: [(channel: JobChannel) => (failed.includes(set) ? this._unreadableSetValidation(job, channel.name, set) : this._setValidation(job, channel.name, this._readableSetOrNone(set)[0]))],
      })));
      if (validated.ok === false) return validated;
      read.push(...readable);
      const unread = remaining.filter(df => failed.includes(newestSupplierOf(candidates, df.fileNo) as BackupSet));
      if (failed.length > 0) this._say(job, 'failover', 'failover to previous backup\n');
      candidates = candidates.filter(set => !failed.includes(set));
      remaining = unread;
    }
    this._reportBytesRead(job, read);
    return ok(undefined);
  }

  private *_unreadableSetValidation(job: RmanJob, channelId: string, set: BackupSet): ChannelWork {
    const verdict = this._faultOf(set);
    this._say(job, 'validate_set', setValidationOpening(set, channelId));
    yield PIECE_OPENING_MS;
    this._say(job, 'validate_set', [`channel ${channelId}: reading from backup piece ${verdict.path}`, ...restoreFailureLines(channelId, verdict)].join('\n'));
    return ok(undefined);
  }

  private _createDatafile(job: RmanJob, df: DatafileInfo, destination: string): void {
    const creation = df.creation ?? { scn: 0, timeMs: rmanNowMs(this._ctx) };
    const banner = `[ORACLE DATAFILE - ${df.tablespace} tablespace - ${Math.max(1, Math.round(df.sizeBytes / 1048576))}M]`;
    const body = renderDatafileImage(banner, { tablespace: df.tablespace, checkpointScn: creation.scn, tables: [] });
    this._ctx.vfs.writeFile(destination, new TextEncoder().encode(body));
    this._say(job, 'create_datafile', `creating datafile file number=${df.fileNo} name=${destination}`);
    if (destination === df.path) {
      this._ctx.setDatafileNeedsRecovery?.(df.fileNo, true, creation);
      this._restoredCheckpoints.set(df.fileNo, creation);
    } else this._catalog.recordBackupSet(this._restoredCopyOf(df, undefined, destination));
  }

  private _alreadyRestored(df: DatafileInfo, source: BackupSet | undefined): boolean {
    const held = source?.datafiles.find(entry => entry.fileNo === df.fileNo)?.ckpScn.value;
    const header = df.restoredCheckpointScn ?? (df.readOnly === true && df.needsRecovery !== true ? df.frozenCheckpointScn : undefined);
    return held !== undefined && held === header && this._ctx.vfs.fileExists(df.path) && bannerIsIntact(this._readDatafile(df.path) ?? '', 'ORACLE DATAFILE');
  }

  private _isSettled(df: DatafileInfo): boolean {
    return df.readOnly === true && df.frozenCheckpointScn !== undefined && df.needsRecovery !== true;
  }

  private _noteRestored(df: DatafileInfo, set: BackupSet | undefined): void {
    const entry = set?.datafiles.find(held => held.fileNo === df.fileNo);
    const checkpoint = { scn: entry?.ckpScn.value ?? 0, timeMs: entry?.ckpTime ?? set?.completionTime ?? rmanNowMs(this._ctx) };
    const settled = df.readOnly === true && df.frozenCheckpointScn === checkpoint.scn;
    this._ctx.setDatafileNeedsRecovery?.(df.fileNo, !settled, checkpoint);
    if (settled) this._restoredCheckpoints.delete(df.fileNo);
    else this._restoredCheckpoints.set(df.fileNo, checkpoint);
  }

  private *_restoreSection(
    job: RmanJob, channel: string, set: BackupSet, file: DatafileInfo, newnames: Readonly<Record<number, string>>, index: number, pending: { sections: number },
  ): ChannelWork {
    const [reading, ...finished] = pieceReadLines(channel, set, set.pieces[index], index + 1);
    const destination = newnames[file.fileNo] ?? file.path;
    this._say(job, 'restore_section', [
      `channel ${channel}: starting datafile backup set restore`,
      `channel ${channel}: specifying datafile(s) to restore from backup set`,
      `channel ${channel}: restoring datafile ${String(file.fileNo).padStart(5, '0')} to ${destination}`,
      `channel ${channel}: restoring section ${index + 1} of ${set.sections}`,
      reading,
    ].join('\n'));
    const elapsedMs = simulateBackupElapsedMs(set.pieces[index].sizeBytes);
    yield elapsedMs;
    pending.sections -= 1;
    if (pending.sections === 0) this._writeRestored(job, set, file, destination);
    this._say(job, 'restore_section_done', [...finished, `channel ${channel}: restore complete, elapsed time: ${formatElapsed(elapsedMs)}`].join('\n'));
    return ok(undefined);
  }

  private _writeRestored(job: RmanJob, set: BackupSet | undefined, df: DatafileInfo, destination: string): void {
    const sizeMb = Math.max(1, Math.round(df.sizeBytes / 1048576));
    const saved = set === undefined ? undefined : this._datafileInSet(set, df);
    this._ctx.vfs.writeFile(destination, new TextEncoder().encode(saved ?? `[ORACLE DATAFILE - ${df.tablespace} tablespace - ${sizeMb}M]`));
    if (destination === df.path) this._noteRestored(df, set);
    else this._catalog.recordBackupSet(this._restoredCopyOf(df, set, destination));
    this._bus.emit({ type: 'RESTORE_DATAFILE_COMPLETED', jobId: job.id, fileNo: df.fileNo, elapsedMs: simulateBackupElapsedMs(df.sizeBytes), inSet: true });
  }

  private _announceSetRestore(job: RmanJob, channel: string, files: ReadonlyArray<DatafileInfo>, destinationOf: (df: DatafileInfo) => string): void {
    this._bus.emit({
      type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'restore_set', pct: 30,
      message: `channel ${channel}: starting datafile backup set restore\nchannel ${channel}: specifying datafile(s) to restore from backup set`,
    });
    for (const df of files) this._bus.emit({ type: 'RESTORE_DATAFILE_STARTED', jobId: job.id, channelId: channel, fileNo: df.fileNo, to: destinationOf(df) });
  }

  private *_failToRestoreSet(job: RmanJob, channel: string, set: BackupSet, files: ReadonlyArray<DatafileInfo>, newnames: Readonly<Record<number, string>>): ChannelWork {
    this._announceSetRestore(job, channel, files, df => newnames[df.fileNo] ?? df.path);
    const verdict = this._faultOf(set);
    this._say(job, 'restore_piece', `channel ${channel}: reading from backup piece ${verdict.path}`);
    yield 0;
    this._say(job, 'restore_piece_failed', restoreFailureLines(channel, verdict).join('\n'));
    return ok(undefined);
  }

  private *_restoreSet(job: RmanJob, channel: string, set: BackupSet | undefined, files: ReadonlyArray<DatafileInfo>, newnames: Readonly<Record<number, string>>): ChannelWork {
    const destinationOf = (df: DatafileInfo): string => newnames[df.fileNo] ?? df.path;
    this._announceSetRestore(job, channel, files, destinationOf);
    const reads = (set?.pieces ?? []).map((piece, index) => pieceReadLines(channel, set as BackupSet, piece, index + 1));
    const [firstRead = []] = reads;
    if (firstRead.length > 0) this._say(job, 'restore_piece', firstRead[0]);
    let elapsedMs = 0;
    for (const df of files) elapsedMs += simulateBackupElapsedMs(df.sizeBytes);
    yield elapsedMs;
    for (const df of files) this._writeRestored(job, set, df, destinationOf(df));
    this._say(job, 'restore_set_done', [...firstRead.slice(1), ...reads.slice(1).flat(), `channel ${channel}: restore complete, elapsed time: ${formatElapsed(elapsedMs)}`].join('\n'));
    return ok(undefined);
  }

  private _restoredCopyOf(df: DatafileInfo, set: BackupSet | undefined, destination: string): BackupSet {
    const entry = set?.datafiles.find(held => held.fileNo === df.fileNo);
    return BackupSetFactory.createBackupSet({
      scn: entry?.ckpScn.value ?? this._ctx.getCurrentScn?.() ?? 0,
      type: 'DATAFILECOPY', level: 0, path: destination, sizeBytes: df.sizeBytes, tag: RmanTag.of(''), nowMs: rmanNowMs(this._ctx), elapsedMs: 0,
      datafiles: [Object.freeze({ fileNo: df.fileNo, level: 0 as 0 | 1, ckpScn: entry?.ckpScn ?? Scn.ZERO, ckpTime: rmanNowMs(this._ctx), path: destination })],
    });
  }

  private _doRestoreArchivelog(job: RmanJob): Result<void, RmanError> {
    const params = job.params ?? {};
    const inst = this._ctx.getInstanceState?.();
    if (inst === 'SHUTDOWN') return err(rmanInstanceDown(true));
    const number = (key: string): number | undefined => (params[key] === undefined ? undefined : Number(params[key]));
    if (params.like !== undefined) return err(rmanStack(RMAN_ERRORS.RMAN_06141));
    if (params.timeError !== undefined) return err(rmanStack(...archivedLogTimeFailure(params.timeError as ArchivedLogTimeError)));
    const wanted = selectArchivedLogs(this._archivedLogsOfRepository(), {
      fromSequence: number('fromSequence'), untilSequence: number('untilSequence'), sequence: number('sequence'), thread: number('thread'), fromScn: number('fromScn'),
      untilScn: number('untilScn'), fromTime: number('fromTime'), untilTime: number('untilTime'),
    }, undefined, inCurrentIncarnation(this._ctx));
    const bySpecification = ['fromScn', 'untilScn', 'fromTime', 'untilTime'].some(key => params[key] !== undefined);
    if (wanted.length === 0) return err(rmanStack(bySpecification ? RMAN_ERRORS.RMAN_06027 : RMAN_ERRORS.RMAN_20242));
    const absent = wanted.filter(log => !this._ctx.vfs.fileExists(log.path));
    const unavailable: ArchivedLogRecord[] = [];
    const validating = params.validate === 'true';
    const say = (stepName: string, message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName, pct: 60, message }); };
    const missingStack = (logs: ReadonlyArray<ArchivedLogRecord>): RmanError => rmanStack(
      RMAN_ERRORS.RMAN_06026_ABORT,
      ...[...logs].sort((a, b) => b.sequence - a.sequence).map(l => rmanMessage(RMAN_ERRORS.RMAN_06025, l.thread, l.sequence, l.firstScn)));
    if (params.preview === 'true') {
      const snapshot = this._catalog.listAll();
      const held = snapshot.ok ? snapshot.value.sets : [];
      const backedUp = absent.filter(log => timesBackedUp(held, log) > 0);
      const holders = held.filter(set => set.type === 'ARCHIVELOG' && backedUp.some(log => timesBackedUp([set], log) > 0));
      const needed = (set: BackupSet): NonNullable<BackupSet['archivedLogs']> => (set.archivedLogs ?? []).filter(row => backedUp.some(log => isBackupOf(row, log)));
      const reported = holders.map(set => ({ ...set, archivedLogs: needed(set) }));
      const unbacked = absent.filter(log => !backedUp.includes(log)).map(log => rmanBareMessage(RMAN_ERRORS.RMAN_06025, log.thread, log.sequence, log.firstScn));
      if (unbacked.length > 0) say('preview_no_backup', unbacked.join('\n'));
      if (reported.length > 0) say('preview_backup_sets', ['', ...(params.summary === 'true' ? backupSummaryLines(reported, this._ctx) : backupSetLines(reported, this._ctx)).slice(0, -1)].join('\n'));
      const onDisk = wanted.filter(log => this._ctx.vfs.fileExists(log.path));
      if (onDisk.length > 0) say('preview_archivelogs', archivedLogLines(onDisk, dbUniqueNameOf(this._ctx), this._ctx).slice(reported.length > 0 ? 1 : 0, validating ? undefined : -1).join('\n'));
      if (!validating) return ok(undefined);
    }
    if (validating) {
      const snapshot = this._catalog.listAll();
      const sets = snapshot.ok ? snapshot.value.sets : [];
      const holders = new Set<BackupSet>();
      for (const log of absent) {
        const holder = sets.find(set => set.type === 'ARCHIVELOG' && timesBackedUp([set], log) > 0);
        if (holder === undefined) unavailable.push(log); else holders.add(holder);
      }
      if (unavailable.length > 0) return err(missingStack(unavailable));
      if (params.preview !== 'true' && holders.size > 0) say('validate_gap', '');
      const scanned = this._runWork(job, wanted.filter(log => this._ctx.vfs.fileExists(log.path)).map(log => ({
        steps: [(channel: JobChannel) => this._validationWork(job, [`channel ${channel.name}: scanning archived log ${log.path}`], PIECE_OPENING_MS, () => undefined)],
      })));
      return scanned.ok === false || holders.size === 0 ? scanned : this._validateSets(job, [...holders]);
    }
    for (const log of wanted.filter(entry => this._ctx.vfs.fileExists(entry.path))) {
      say('archivelog_on_disk', `archived log for thread ${log.thread} with sequence ${log.sequence} is already on disk as file ${log.path}`);
    }
    const inBackup = this._archivedLogsBySet(absent);
    unavailable.push(...absent.filter(log => ![...inBackup.values()].some(held => held.includes(log))));
    if (unavailable.length > 0) return err(missingStack(unavailable));
    if (inBackup.size === 0) {
      say('restore_not_done', 'restore not done; all files read only, offline, excluded, or already restored');
      return ok(undefined);
    }
    say('restore_gap', '');
    return this._runWork(job, [...inBackup].map(([set, held]) => ({ steps: [channel => this._restoreArchivedLogs(job, channel.name, set, held)] })));
  }

  private _auxiliaryContext: IRmanOracleContext | null = null;

  setAuxiliaryContext(ctx: IRmanOracleContext | null): void {
    this._auxiliaryContext = ctx;
  }

  private _doDuplicate(job: RmanJob): Result<void, RmanError> {
    const auxiliary = this._auxiliaryContext;
    if (auxiliary === null) return err(rmanStack(RMAN_ERRORS.RMAN_05501, RMAN_ERRORS.RMAN_06174));
    const resolved = this._withRestorePointScn(job.params ?? {});
    if (resolved.ok === false) return resolved;
    const params = resolved.value;
    const untilRefusal = this._untilBeforeResetlogs(params);
    const bound = this._recoveryBound(params, () => this._archivedRedo(this._archivedLogs()));
    const snapshot = this._catalog.listAll();
    return new Duplication(
      {
        ...(JSON.parse(params.request ?? '{}') as Omit<DuplicationRequest, 'newNames' | 'untilScn'>),
        newNames: new Map(JSON.parse(params.newNames ?? '[]') as [number, string][]),
        ...(Number.isFinite(bound) ? { untilScn: bound + 1 } : this._logClosedAfter(params.untilTime)),
      },
      {
        target: this._ctx, auxiliary, targetSidOf: channel => this._pool.sidOf(channel), channels: this._channels().length, untilRefusal,
        backupSets: snapshot.ok ? snapshot.value.sets : [],
        resetlogsIdOf: log => {
          const incarnation = this._ctx.getIncarnations?.().find(candidate => candidate.key === log.incarnation);
          return incarnation === undefined ? undefined : oracleStamp(this._ctx, incarnation.resetTime.getTime());
        },
        archivedLogs: () => this._archivedLogsOfRepository().filter(log => this._lineage().holdsRedo(log)),
        say: line => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'duplicate', pct: 50, message: line }); },
      },
    ).run();
  }

  private _untilBeforeCheckpoint(params: Readonly<Record<string, string>>): RmanError | null {
    const checkpointScn = this._ctx.getCheckpointScn?.();
    const checkpointTime = this._ctx.getCheckpointTime?.();
    const bound = params.untilTime === undefined ? null : parseRmanTime(params.untilTime, rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
    if (bound !== null && checkpointTime !== undefined && bound < checkpointTime.getTime()) {
      return rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06555, formatOracleDate(rmanWall(this._ctx, bound))));
    }
    if (bound === null && params.untilScn !== undefined && checkpointScn !== undefined && Number(params.untilScn) <= checkpointScn) {
      return rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06556, 1, params.untilScn));
    }
    return null;
  }

  private _openDatabaseRecoveryFailure(job: RmanJob, params: Readonly<Record<string, string>>): RmanError | null {
    const online = this._ctx.getDatafiles().find(df => this._ctx.isDatafileOffline?.(df.fileNo) === false);
    if (online === undefined) return null;
    const bound = params.untilTime === undefined ? null : parseRmanTime(params.untilTime, rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
    const wall = rmanWall(this._ctx, bound ?? rmanNowMs(this._ctx));
    const pad = (n: number): string => String(n).padStart(2, '0');
    const until = bound !== null ? ` until time '${wall.getFullYear()}/${pad(wall.getMonth() + 1)}/${pad(wall.getDate())} ${pad(wall.getHours())}:${pad(wall.getMinutes())}:${pad(wall.getSeconds())}'`
      : params.untilScn !== undefined ? ` until change ${params.untilScn}`
      : params.untilCancel === 'true' ? ' until cancel'
      : '';
    this._say(job, 'media_recovery_failed', 'starting media recovery\nmedia recovery failed');
    return rmanStack(
      ORACLE_ERRORS.ORA_00283,
      rmanMessage(RMAN_ERRORS.RMAN_11003, `alter database recover\n if needed start${until}`),
      ORACLE_ERRORS.ORA_00283,
      oracleError(ORACLE_ERRORS.ORA_01124, online.fileNo),
      oracleError(ORACLE_ERRORS.ORA_01110, online.fileNo, online.path));
  }

  private _doFlashback(job: RmanJob): Result<void, RmanError> {
    const params = job.params ?? {};
    const say = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'flashback', pct: 50, message }); };
    const state = this._ctx.getFlashbackState?.() ?? { on: false };
    const before = params.before === 'true';
    let target: { kind: 'SCN' | 'TIMESTAMP'; value: number };
    let guaranteed = false;
    if (params.flashbackKind === 'RESETLOGS') {
      return this._flashBackTo(say, { kind: 'RESETLOGS' });
    }
    if (params.flashbackKind === 'RESTORE_POINT') {
      const wanted = params.flashbackValue ?? '';
      const point = (this._ctx.getRestorePoints?.() ?? []).find(candidate => candidate.name === wanted);
      if (point === undefined) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06749, wanted)));
      if (!state.on && !point.guarantee) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06756, wanted)));
      guaranteed = point.guarantee;
      target = { kind: 'SCN', value: point.scn };
    } else if (params.flashbackKind === 'SEQUENCE') {
      const log = archivedLogOfSequence(this._ctx.getArchivedLogs?.() ?? [], Number(params.thread ?? 1), Number(params.flashbackValue), inCurrentIncarnation(this._ctx));
      if (log === undefined) return err(rmanStack(RMAN_ERRORS.RMAN_20206));
      target = { kind: 'SCN', value: log.firstScn };
    } else if (params.flashbackKind === 'TIME') {
      const parsed = parseRmanTime(params.flashbackValue ?? '', rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
      if (parsed === null || parsed === undefined) return err(rmanStack(ORACLE_ERRORS.ORA_01858));
      target = { kind: 'TIMESTAMP', value: parsed };
    } else {
      target = { kind: 'SCN', value: Number(params.flashbackValue) };
    }
    if (params.preview === 'true') {
      if (!state.on && !guaranteed) say('Flashback database logging is not on.');
      else if (state.on && !guaranteed) {
        if (!this._reachedByFlashbackLogs(state, target)) say('Not enough flashback database log data to do FLASHBACK.');
      }
      return ok(undefined);
    }
    const beforeResetlogs = target.kind === 'SCN' && !guaranteed ? this._untilBeforeResetlogs({ untilScn: String(target.value) }) : null;
    const mounted = this._ctx.getInstanceState?.() === 'MOUNT';
    if (mounted && state.on && beforeResetlogs !== null) return err(beforeResetlogs);
    if (mounted && state.on && !this._reachedByFlashbackLogs(state, target)) return err(rmanStack(RMAN_ERRORS.RMAN_06796));
    if (params.flashbackKind === 'RESTORE_POINT') return this._flashBackTo(say, { kind: 'RESTORE_POINT', name: params.flashbackValue ?? '', before });
    return this._flashBackTo(say, { ...target, before });
  }

  private _reachedByFlashbackLogs(state: { readonly oldestScn?: number; readonly oldestTimeMs?: number }, target: { readonly kind: 'SCN' | 'TIMESTAMP'; readonly value: number }): boolean {
    const oldest = target.kind === 'SCN' ? state.oldestScn : state.oldestTimeMs;
    return oldest !== undefined && target.value >= oldest;
  }

  private _flashBackTo(say: (message: string) => void, target: FlashbackTarget): Result<void, RmanError> {
    say('starting media recovery');
    const outcome = this._ctx.flashbackDatabase?.(target);
    if (outcome === undefined || /^ORA-/.test(outcome)) {
      say('media recovery failed');
      return err(rmanStack(outcome ?? ORACLE_ERRORS.ORA_01034));
    }
    say('media recovery complete, elapsed time: 00:00:01');
    return ok(undefined);
  }

  private _doRecover(job: RmanJob): Result<void, RmanError> {
    const inst = this._ctx.getInstanceState?.();
    const resolved = this._withRestorePointScn(job.params ?? {});
    if (resolved.ok === false) return resolved;
    const params = resolved.value;
    const beforeResetlogs = this._untilBeforeResetlogs(params);
    if (beforeResetlogs !== null) return err(beforeResetlogs);
    const beforeCheckpoint = inst === 'OPEN' && params.tablespace === undefined && params.fileNo === undefined ? this._untilBeforeCheckpoint(params) : null;
    if (beforeCheckpoint !== null) return err(beforeCheckpoint);
    if (params.preview === 'true' && inst !== 'SHUTDOWN' && inst !== 'NOMOUNT') return this._previewRecover(job, params);
    const targets = this._selectedDatafiles(params);
    const missing = inst === 'SHUTDOWN' || inst === 'NOMOUNT' ? undefined : targets.find(df => !this._ctx.vfs.fileExists(df.path));
    if (missing !== undefined) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06094, missing.fileNo)));
    const mounted = inst !== 'SHUTDOWN' && inst !== 'NOMOUNT';
    if (params.noRedo !== 'true' && !mounted) this._say(job, 'start_recover', 'starting media recovery');
    if (inst === 'SHUTDOWN') return err(rmanInstanceDown(false));
    if (inst === 'NOMOUNT') return err(rmanDatabaseNotMounted());
    const openRecovery = inst === 'OPEN' && params.noRedo !== 'true' && params.tablespace === undefined && params.fileNo === undefined ? this._openDatabaseRecoveryFailure(job, params) : null;
    if (openRecovery !== null) return err(openRecovery);
    if (inst === 'OPEN' && (params.tablespace !== undefined || params.fileNo !== undefined) && this._ctx.isDatafileOffline !== undefined) {
      const inScope = this._selectedDatafiles(params);
      const online = inScope.find(df => this._ctx.isDatafileOffline?.(df.fileNo) === false);
      if (online !== undefined) {
        this._say(job, 'media_recovery_failed', 'starting media recovery\nmedia recovery failed');
        return err(rmanStack(
          ORACLE_ERRORS.ORA_00283,
          rmanMessage(RMAN_ERRORS.RMAN_11003, `alter database recover\n if needed datafile ${online.fileNo}`),
          ORACLE_ERRORS.ORA_00283,
          oracleError(ORACLE_ERRORS.ORA_01124, online.fileNo),
          oracleError(ORACLE_ERRORS.ORA_01110, online.fileNo, online.path)));
      }
    }
    if (params.untilScn !== undefined || params.untilTime !== undefined || params.untilCancel === 'true') {
      this._ctx.markIncompleteRecovery?.();
    }
    const stale = targets.filter(df => !this._isSettled(df));
    if (params.tablespace === undefined && params.fileNo === undefined && stale.length < targets.length) {
      this._say(job, 'not_processed', targets.filter(df => this._isSettled(df)).map(df => `datafile ${df.fileNo} not processed because file is read-only`).join('\n') + '\n');
    }
    return this._rollForward(job, stale.length === 0 ? targets : stale, params);
  }

  private _rollForward(job: RmanJob, targets: ReadonlyArray<DatafileInfo>, params: Readonly<Record<string, string>>): Result<void, RmanError> {
    const incrementals = this._applyIncrementals(job, targets, params);
    if (incrementals.ok === false) return incrementals;
    if (params.noRedo === 'true') return ok(undefined);
    this._say(job, 'start_recover', `${incrementals.value > 0 ? '\n' : ''}starting media recovery`);
    const startOf = new Map(targets.map(df => [df.fileNo, this._recoveryStartScn(df)]));
    const startScn = targets.length === 0 ? 0 : Math.min(...startOf.values());
    const online = this._onlineRedo();
    const lineage = this._lineage();
    const controlFile = this._ctx.mountedControlFile?.();
    const usesBackupControlFile = controlFile?.origin === 'BACKUP';
    const orphan = lineage.lastOpenedIsHeld && controlFile?.behindDatafiles !== true ? undefined : targets.find(df => df.needsRecovery !== true && !this._restoredCheckpoints.has(df.fileNo));
    if (orphan !== undefined) return err(this._orphanDatafile(job, orphan));
    const leftOnDisk = usesBackupControlFile ? controlFile.recordLogsLeftOnDisk(startScn) : [];
    const known = this._archivedLogsOfRepository(startScn).filter(log => log.nextScn > startScn && lineage.holdsRedo(log));
    const bound = this._recoveryBound(params, () => [...this._archivedRedo(known), ...online]);
    const logs = known.filter(log => log.firstScn < bound);
    const startedFrom = Scn.of(startScn);
    this._bus.emit({ type: 'RECOVER_STARTED', jobId: job.id, fromScn: startedFrom.ok ? startedFrom.value : Scn.ZERO });
    const onDisk = logs.filter(log => this._ctx.vfs.fileExists(log.path));
    const onlineAsArchived = usesBackupControlFile
      ? online.filter(group => group.path !== undefined && group.nextScn > startScn && group.firstScn < bound && !logs.some(log => log.sequence === group.sequence && log.firstScn === group.firstScn)) : [];
    const listed = onDisk.filter(log => !leftOnDisk.includes(log.path));
    if (listed.length + onlineAsArchived.length > 0) this._say(job, 'logs_needed', '');
    for (const group of onlineAsArchived) {
      this._bus.emit({ type: 'ARCHIVELOG_APPLIED', jobId: job.id, thread: 1, sequence: group.sequence, path: group.path ?? '', firstScn: group.firstScn, nextScn: group.nextScn });
    }
    for (const log of listed) {
      this._bus.emit({ type: 'ARCHIVELOG_APPLIED', jobId: job.id, thread: log.thread, sequence: log.sequence, path: log.path, firstScn: log.firstScn, nextScn: log.nextScn });
    }
    const isOnline = (log: ArchivedLogRecord): boolean => !usesBackupControlFile && online.some(group => group.sequence === log.sequence && group.firstScn === log.firstScn);
    const absent = logs.filter(log => !onDisk.includes(log) && !isOnline(log));
    const inBackup = this._archivedLogsBySet(absent);
    const lost = absent.filter(log => ![...inBackup.values()].some(held => held.includes(log)));
    if (lost.length > 0) {
      return err(rmanStack(RMAN_ERRORS.RMAN_06053, ...lost.map(log => rmanMessage(RMAN_ERRORS.RMAN_06025, log.thread, log.sequence, log.firstScn))));
    }
    const reachable = bound === Number.POSITIVE_INFINITY ? rmanCurrentScn(this._ctx) : Math.min(bound, rmanCurrentScn(this._ctx));
    const gap = this._ctx.getOnlineRedo === undefined && !this._pendingRecoveryGap ? null : firstRedoGap([...logs.map(log => ({ ...log, nextScn: Math.min(log.nextScn, (lineage.redoCeiling(log) ?? log.nextScn) + 1) })), ...online], startScn, reachable);
    const restored = new Set<ArchivedLogRecord>();
    const announced = new Set<ArchivedLogRecord>([...onDisk.filter(log => !isOnline(log)), ...[...inBackup.values()].map(held => held[0])]);
    const replayed = logs.filter(log => !isOnline(log));
    let position = 0;
    const announceReplayed = (): void => {
      const lines: string[] = [];
      for (; position < replayed.length && (onDisk.includes(replayed[position]) || restored.has(replayed[position])); position++) {
        if (announced.has(replayed[position])) lines.push(applied(replayed[position]));
      }
      if (lines.length > 0) this._say(job, 'logs_applied', lines.join('\n'));
    };
    const applied = (log: ArchivedLogRecord): string => `archived log file name=${log.path} thread=${log.thread} sequence=${log.sequence}`;
    if (inBackup.size > 0) {
      const outcome = this._runWork(job, [...inBackup].map(([set, held]) => ({ steps: [channel => this._restoreLogsForRecovery(job, channel.name, set, held, () => { held.forEach(log => restored.add(log)); announceReplayed(); })] })));
      if (outcome.ok === false) return outcome;
    }
    announceReplayed();
    if (onlineAsArchived.length > 0) this._say(job, 'logs_applied', onlineAsArchived.map(group => `archived log file name=${group.path} thread=1 sequence=${group.sequence}`).join('\n'));
    const elapsedMs = simulateBackupElapsedMs(this._bytesOf(logs.map(log => log.path)));
    const redo = this._redoAvailable(logs);
    const limit = gap === null ? bound : gap.startingScn;
    const rollFile = (df: DatafileInfo): void => {
      const text = this._readDatafile(df.path);
      if (text === null) return;
      const body = rollForward(text, df.path, startOf.get(df.fileNo) ?? startScn, redo, limit);
      if (body !== this._readText(df.path)) this._rewriteDatafile(df.path, body);
    };
    const journal = (complete: boolean): void => this._ctx.recordMediaRecovery?.(
      targets.length === this._ctx.getDatafiles().length ? 'start' : `datafile ${targets.map(df => df.fileNo).join(' , ')}`,
      logs.filter(log => !isOnline(log)).map(log => log.path),
      online.filter(group => group.nextScn > startScn && group.firstScn < bound).map(group => group.sequence),
      complete,
    );
    if (gap !== null) {
      const consistent = usesBackupControlFile && this._coversTheDatabase(targets) && [...startOf.values()].every(scn => scn < gap.startingScn);
      if (consistent) controlFile.databaseRecovered();
      if (consistent || !lineage.lastOpenedIsHeld) this._ctx.markIncompleteRecovery?.(gap.startingScn);
      journal(false);
      for (const df of targets) {
        rollFile(df);
        const checkpoint = { scn: Math.max(gap.startingScn, startOf.get(df.fileNo) ?? startScn), timeMs: rmanNowMs(this._ctx) };
        this._restoredCheckpoints.set(df.fileNo, checkpoint);
        this._ctx.setDatafileNeedsRecovery?.(df.fileNo, true, checkpoint);
      }
      this._say(job, 'log_not_found', `unable to find archived log\narchived log thread=1 sequence=${gap.sequence}`);
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06054, 1, gap.sequence, gap.startingScn)));
    }
    for (const df of targets) {
      rollFile(df);
      this._ctx.setDatafileNeedsRecovery?.(df.fileNo, false);
      this._restoredCheckpoints.delete(df.fileNo);
    }
    const temporary = [...restored].filter(log => this._isInRecoveryArea(log.path));
    for (const log of temporary) {
      this._say(job, 'log_deleted', `channel default: deleting archived log(s)\narchived log file name=${log.path} RECID=${log.recid ?? log.sequence} STAMP=${archivedLogStamp(this._ctx, log)}`);
      this._ctx.vfs.deleteFile(log.path);
    }
    this._ctx.spendHostTime?.(elapsedMs);
    if (usesBackupControlFile && this._coversTheDatabase(targets)) controlFile.databaseRecovered();
    const reached = Scn.of(bound === Number.POSITIVE_INFINITY ? reachable : bound);
    if (Number.isFinite(bound)) this._ctx.markIncompleteRecovery?.(bound);
    else if (this._coversTheDatabase(targets)) this._ctx.recoveredToTheEnd?.();
    this._bus.emit({ type: 'RECOVER_COMPLETED', jobId: job.id, toScn: reached.ok ? reached.value : Scn.ZERO, elapsedMs });
    if (onDisk.length === 0 && inBackup.size === 0 && onlineAsArchived.length === 0) this._say(job, 'no_logs_needed', '');
    journal(true);
    this._pendingRecoveryGap = false;
    return ok(undefined);
  }

  private _coversTheDatabase(targets: ReadonlyArray<DatafileInfo>): boolean {
    return this._ctx.getDatafiles().every(df => targets.includes(df) || this._isSettled(df) || targets.some(target => target.fileNo === df.fileNo));
  }

  private _orphanDatafile(job: RmanJob, df: DatafileInfo): RmanError {
    this._say(job, 'media_recovery_failed', 'media recovery failed');
    return rmanStack(
      ORACLE_ERRORS.ORA_00283,
      rmanMessage(RMAN_ERRORS.RMAN_11003, `alter database recover\n if needed start${this._ctx.mountedControlFile?.()?.origin === 'BACKUP' ? ' until cancel using backup controlfile' : ''}`),
      ORACLE_ERRORS.ORA_00283,
      oracleError(ORACLE_ERRORS.ORA_19909, df.fileNo),
      oracleError(ORACLE_ERRORS.ORA_01110, df.fileNo, df.path));
  }

  private _nextIncremental(df: DatafileInfo, reached: number, untilScn: number): { readonly set: BackupSet; readonly ckpScn: number } | undefined {
    const snapshot = this._catalog.listAll();
    if (snapshot.ok === false) return undefined;
    const lineage = this._lineage();
    return snapshot.value.sets.filter(set => set.type === 'INCREMENTAL_1' && lineage.holdsBackup(set.startTime, set.pieces[0]?.checkpointScn.value ?? 0))
      .flatMap(set => set.datafiles.filter(entry => entry.fileNo === df.fileNo && (entry.startScn ?? 0) <= reached && entry.ckpScn.value > reached && entry.ckpScn.value <= untilScn)
        .map(entry => ({ set, ckpScn: entry.ckpScn.value })))
      .sort((a, b) => b.ckpScn - a.ckpScn || b.set.bsKey - a.set.bsKey)
      .find(({ set }) => availableCopiesOf(set) !== null && this._readableSet(set) !== null);
  }

  private _readableSet(set: BackupSet): BackupSet | null {
    const available = availableCopiesOf(set);
    return available === null ? null : readableCopyOf(available, piece => validateBackupPiece(this._ctx.vfs, piece.path).fault === null);
  }

  private _applyIncrementals(job: RmanJob, targets: ReadonlyArray<DatafileInfo>, params: Readonly<Record<string, string>>): Result<number, RmanError> {
    const bound = this._recoveryBound(params, () => []);
    let applied = 0;
    for (;;) {
      const groups = new Map<BackupSet, DatafileInfo[]>();
      for (const df of targets.filter(file => file.needsRecovery === true || this._restoredCheckpoints.has(file.fileNo))) {
        const next = this._nextIncremental(df, this._recoveryStartScn(df), bound);
        if (next !== undefined) groups.set(next.set, [...(groups.get(next.set) ?? []), df]);
      }
      if (groups.size === 0) return ok(applied);
      const outcome = this._runWork(job, [...groups].map(([set, files]) => ({ steps: [channel => this._applyIncrementalSet(job, channel.name, this._readableSet(set) ?? set, files)] })));
      if (outcome.ok === false) return outcome;
      applied += groups.size;
    }
  }

  private *_applyIncrementalSet(job: RmanJob, channel: string, set: BackupSet, files: ReadonlyArray<DatafileInfo>): ChannelWork {
    const reads = set.pieces.map((piece, index) => pieceReadLines(channel, set, piece, index + 1));
    this._say(job, 'restore_incremental', [
      `channel ${channel}: starting incremental datafile backup set restore`,
      `channel ${channel}: specifying datafile(s) to restore from backup set`,
      ...files.map(df => `destination for restore of datafile ${String(df.fileNo).padStart(5, '0')}: ${df.path}`),
      reads[0][0],
    ].join('\n'));
    const elapsedMs = simulateBackupElapsedMs(set.pieces.reduce((total, piece) => total + piece.sizeBytes, 0));
    yield elapsedMs;
    for (const df of files) {
      const body = this._datafileInSet(set, df);
      const entry = set.datafiles.find(held => held.fileNo === df.fileNo);
      if (body !== undefined) this._rewriteDatafile(df.path, body);
      if (entry === undefined) continue;
      const checkpoint = { scn: entry.ckpScn.value, timeMs: entry.ckpTime };
      this._restoredCheckpoints.set(df.fileNo, checkpoint);
      this._ctx.setDatafileNeedsRecovery?.(df.fileNo, true, checkpoint);
    }
    this._say(job, 'incremental_applied', [...reads[0].slice(1), ...reads.slice(1).flat(), `channel ${channel}: restore complete, elapsed time: ${formatElapsed(elapsedMs)}`].join('\n'));
    return ok(undefined);
  }

  private _say(job: RmanJob, stepName: string, message: string): void {
    this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName, pct: 60, message });
  }

  private _isInRecoveryArea(path: string): boolean {
    const area = this._ctx.getSpfileParam('db_recovery_file_dest');
    return area !== undefined && area !== '' && path.startsWith(`${area.replace(/\/$/, '')}/`);
  }

  private _mayHold(set: BackupSet, logs: ReadonlyArray<ArchivedLogRecord>): boolean {
    return set.archivedLogs === undefined || set.archivedLogs.some(entry => logs.some(log => isBackupOf(entry, log)));
  }

  private _archivedLogsBySet(logs: ReadonlyArray<ArchivedLogRecord>): Map<BackupSet, ArchivedLogRecord[]> {
    const held = new Map<BackupSet, ArchivedLogRecord[]>();
    if (logs.length === 0) return held;
    const carried = this._availableArchivedLogSets().filter(set => this._mayHold(set, logs)).map(set => ({
      set, paths: new Set(set.pieces.flatMap(piece => Object.keys(parseBackupPieceImage(this._readText(piece.path))?.archivedLogs ?? {}))),
    }));
    for (const log of logs) {
      const supplier = carried.find(({ paths }) => paths.has(log.path));
      if (supplier !== undefined) held.set(supplier.set, [...(held.get(supplier.set) ?? []), log]);
    }
    return held;
  }

  private *_restoreLogsForRecovery(job: RmanJob, channel: string, set: BackupSet, logs: ReadonlyArray<ArchivedLogRecord>, onRestored: () => void): ChannelWork {
    const outcome = yield* this._restoreArchivedLogs(job, channel, set, logs);
    if (outcome.ok) onRestored();
    return outcome;
  }

  private *_restoreArchivedLogs(job: RmanJob, channel: string, set: BackupSet, logs: ReadonlyArray<ArchivedLogRecord>): ChannelWork {
    const [piece] = set.pieces;
    this._say(job, 'restore_logs', [
      `channel ${channel}: starting archived log restore to default destination`,
      ...logs.flatMap(log => [`channel ${channel}: restoring archived log`, `archived log thread=${log.thread} sequence=${log.sequence}`]),
      `channel ${channel}: reading from backup piece ${piece.path}`,
    ].join('\n'));
    const elapsedMs = simulateBackupElapsedMs(piece.sizeBytes);
    yield elapsedMs;
    for (const log of logs) this._restoreArchivedLogFromBackup(log);
    this._say(job, 'logs_restored', [
      `channel ${channel}: piece handle=${piece.path} tag=${piece.tag.label}`,
      `channel ${channel}: restored backup piece 1`,
      `channel ${channel}: restore complete, elapsed time: ${formatElapsed(elapsedMs)}`,
    ].join('\n'));
    return ok(undefined);
  }

  private _maxCorruptOf(params: Readonly<Record<string, string>>): Map<number, number> {
    const limites = new Map<number, number>();
    for (const paire of (params.maxCorrupt ?? '').split(',')) {
      const [fichier, limite] = paire.split(':');
      if (fichier && limite) limites.set(Number(fichier), Number(limite));
    }
    return limites;
  }

  private _refuseCorruptDatafiles(
    job: RmanJob,
    datafiles: ReadonlyArray<DatafileInfo>,
    channelId: string,
  ): Result<void, RmanError> | null {
    const params = job.params ?? {};
    const limites = this._maxCorruptOf(params);
    const kind = params.asCopy === 'true' ? 'COPY' : 'BACKUPSET';
    const setStamp = oracleStamp(this._ctx, rmanNowMs(this._ctx));
    const blockSize = Number(this._ctx.getSpfileParam('db_block_size') ?? 8192) || 8192;
    for (const df of datafiles) {
      const defaut = datafileFault(this._ctx.vfs, df, params.checkLogical === 'true');
      const limit = limites.get(df.fileNo) ?? 0;
      if (defaut === null) {
        const damaged = damagedDatafileBlocks(this._ctx.vfs, df, blockSize);
        this._recordDamagedBlocks(df.fileNo, damaged, true);
        if (damaged.length === 0) continue;
        if (damaged.length > limit) return err(rmanStack(oracleError(ORACLE_ERRORS.ORA_19566, limit, df.path)));
        for (const { block, type } of damaged) this._ctx.recordBackupCorruption?.({ setStamp, fileNo: df.fileNo, block, blocks: 1, markedCorrupt: true, type, kind });
        continue;
      }
      const blocs = Math.max(1, Math.ceil(df.sizeBytes / blockSize));
      // Les blocs sont corrompus DANS LA BASE dans les deux cas :
      // V$DATABASE_BLOCK_CORRUPTION les porte, refus ou non.
      this._ctx.recordBlockCorruption?.(df.fileNo, blocs, defaut);
      if (blocs > limit) {
        return err(rmanStack(oracleError(ORACLE_ERRORS.ORA_19566, limit, df.path)));
      }
      // Tolere : ils partent DANS la piece, marques corrompus — et
      // c'est cela seul que V$BACKUP_CORRUPTION enregistre, puisqu'un
      // jeu refuse n'a produit aucune sauvegarde a decrire.
      this._ctx.recordBackupCorruption?.({
        setStamp, fileNo: df.fileNo, blocks: blocs,
        markedCorrupt: true, type: defaut, kind,
      });
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'maxcorrupt', pct: 40,
        message: `channel ${channelId}: backing up blocks marked corrupt in datafile ${df.fileNo}`,
      });
    }
    return null;
  }

  private _rewriteDatafile(path: string, body: string): void {
    const overwritten = this._ctx.vfs.overwrittenRanges?.(path) ?? [];
    this._ctx.vfs.writeFile(path, new TextEncoder().encode(body));
    if (overwritten.length > 0) this._ctx.vfs.setOverwrittenRanges?.(path, overwritten);
  }

  private _recordDamagedBlocks(fileNo: number, damaged: readonly DamagedBlock[], seenByBackup: boolean): void {
    const present = new Set(damaged.map(({ block }) => block));
    for (const known of this._ctx.getBlockCorruptions?.() ?? []) {
      if (known.fileNo === fileNo && !present.has(known.block ?? 1)) this._ctx.clearBlockCorruption?.(fileNo, known.block);
    }
    for (const { block, type } of damaged) this._ctx.recordBlockCorruption?.(fileNo, 1, type, { block, ...(seenByBackup ? { seenByBackup } : {}) });
  }

  private _blockKindAt(fileNo: number, block: number): 'data' | 'index' | 'empty' {
    const segment = this._ctx.getSegmentAt?.(fileNo, block);
    if (segment === undefined) return 'empty';
    return segment.type.startsWith('INDEX') ? 'index' : 'data';
  }

  private _doValidate(job: RmanJob): Result<void, RmanError> {
    const params = job.params ?? {};
    if (params.validateScope === 'BACKUPSET') return this._validateBackupset(job, (params.bsKeys ?? '').split(',').map(Number));
    if (params.validateScope === 'CONTROLFILE' || params.validateScope === 'SPFILE') return this._validateSystemFile(job, params.validateScope);
    if (params.validateScope === 'COPY') return this._validateDatafileCopies(job);
    if (params.validateScope === 'CONTROLFILECOPY') return this._validateControlfileCopies(job);
    if (params.validateScope === 'ARCHIVELOG' || params.validateScope === 'RECOVERY_AREA' || params.validateScope === 'RECOVERY_FILES') return this._validateRecoveryFiles(job, params.validateScope);
    const wantedBlocks = params.validateScope === 'CORRUPTION_LIST' ? this._corruptBlocksOnRecord() : parseFileBlocks(params.blocks);
    const wantedIn = (fileNo: number): ReadonlySet<number> | undefined => {
      const blocks = wantedBlocks.filter(entry => entry.fileNo === fileNo);
      return blocks.length === 0 ? undefined : new Set(blocks.map(({ block }) => block));
    };
    if (params.validateScope === 'CORRUPTION_LIST' && wantedBlocks.length === 0) {
      this._say(job, 'validate_nothing', NOTHING_TO_VALIDATE);
      return ok(undefined);
    }
    const selected = this._selectedDatafiles(params.validateScope === 'CORRUPTION_LIST' ? { fileNo: [...new Set(wantedBlocks.map(({ fileNo }) => fileNo))].join(',') } : params);
    if (selected.length === 0) return err(rmanFailure(RMAN_ERRORS.RMAN_06023_VALIDATE_SCOPE));
    const eligible = this._eligibleDatafiles(job, [...selected].sort((a, b) => b.sizeBytes - a.sizeBytes));
    if (eligible.ok === false) return eligible;
    const datafiles = eligible.value;
    if (datafiles.length === 0) return ok(undefined);
    const blockSize = Number(this._ctx.getSpfileParam('db_block_size') ?? 8192) || 8192;
    const highScn = this._ctx.getCurrentScn?.() ?? 0;
    const checkLogical = params.checkLogical === 'true';
    const defauts = new Map<number, BlockCorruptionType>();
    const damagedByFile = new Map<number, readonly DamagedBlock[]>();
    const freeBytes = this._ctx.getDatafileFreeBytes?.();
    const segmentBlocks = this._ctx.getDatafileSegmentBlocks?.();
    const files: ValidatedFile[] = datafiles.map(df => {
      const wanted = wantedIn(df.fileNo);
      const defaut = datafileFault(this._ctx.vfs, df, checkLogical);
      if (defaut !== null) defauts.set(df.fileNo, defaut);
      const blocksExamined = Math.max(1, Math.ceil(df.sizeBytes / blockSize));
      const blocksUsed = Math.min(blocksExamined, Math.ceil(this._backupSetBytesOf([df], freeBytes) / blockSize));
      const kinds = defaut === null ? segmentBlocks?.get(df.fileNo) : undefined;
      const damaged = defaut === null ? damagedDatafileBlocks(this._ctx.vfs, df, blockSize).filter(({ block }) => wanted === undefined || wanted.has(block)) : [];
      damagedByFile.set(df.fileNo, damaged);
      const status = defaut === null && damaged.length === 0 ? 'OK' as const : 'FAILED' as const;
      const lostTo = (kind: 'data' | 'index' | 'empty'): number => damaged.filter(({ block }) => this._blockKindAt(df.fileNo, block) === kind).length;
      const known = new Set((this._ctx.getBlockCorruptions?.() ?? []).filter(entry => entry.fileNo === df.fileNo && entry.seenByBackup === true).map(entry => entry.block));
      const marked = damaged.filter(({ block }) => known.has(block)).length;
      if (wanted !== undefined && defaut === null) {
        const sound = [...wanted].filter(block => !damaged.some(entry => entry.block === block));
        const countOf = (kind: 'data' | 'index' | 'empty'): number => sound.filter(block => this._blockKindAt(df.fileNo, block) === kind).length;
        return {
          fileNo: df.fileNo, path: df.path, status, markedCorrupt: marked, failingBlocks: damaged.length - marked, emptyBlocks: countOf('empty'),
          blocksExamined: wanted.size, highScn: df.frozenCheckpointScn ?? highScn, dataBlocks: countOf('data'), indexBlocks: countOf('index'),
        };
      }
      const dataBlocks = Math.min(kinds?.data ?? 0, blocksUsed);
      const indexBlocks = Math.min(kinds?.index ?? 0, blocksUsed - dataBlocks);
      return {
        fileNo: df.fileNo, path: df.path,
        status,
        markedCorrupt: defaut === null ? marked : blocksExamined,
        ...(defaut === null ? { failingBlocks: damaged.length - marked } : {}),
        emptyBlocks: defaut === null ? blocksExamined - blocksUsed - lostTo('empty') : 0,
        blocksExamined, highScn: df.frozenCheckpointScn ?? highScn,
        dataBlocks: dataBlocks - lostTo('data'), indexBlocks: indexBlocks - lostTo('index'),
      };
    });
    const sectionBlocks = params.sectionSize === undefined ? 0 : Math.max(1, Math.floor(Number(params.sectionSize) / blockSize));
    const channels = this._channels().length;
    const reported = (wanted: ReadonlyArray<DatafileInfo>): ValidatedFile[] => files.filter(file => wanted.some(df => df.fileNo === file.fileNo)).sort((a, b) => a.fileNo - b.fileNo);
    const items = sectionBlocks > 0
      ? datafiles.map(df => this._validationSections(job, reported([df])[0], sectionBlocks, blockSize))
      : (channels === 1 ? [datafiles] : groupDatafilesPerSet(datafiles, filesPerSetLimit(datafiles.length, 0, channels), datafiles.length, job.operation === 'VALIDATE' ? 'lightest' : 'heaviest'))
        .map(group => this._validationItem(job, 'datafile', group.map(df => validationInput(df)), { files: reported(group), bytesRead: reported(group).reduce((total, file) => total + file.blocksExamined * blockSize, 0) }));
    const validated = this._runWork(job, datafiles.some(df => df.fileNo === SYSTEM_FILE_NUMBER) ? [...items, ...this._systemFileValidations(job)] : items);
    if (validated.ok === false) return validated;
    let corruptFiles = 0;
    for (const f of files) {
      const fault = defauts.get(f.fileNo);
      const damaged = damagedByFile.get(f.fileNo) ?? [];
      if (fault !== undefined) this._ctx.recordBlockCorruption?.(f.fileNo, f.blocksExamined, fault);
      else if (wantedIn(f.fileNo) === undefined) this._recordDamagedBlocks(f.fileNo, damaged, false);
      else for (const { block, type } of damaged) this._ctx.recordBlockCorruption?.(f.fileNo, 1, type, { block });
      if (fault !== undefined || damaged.length > 0) corruptFiles++;
    }
    if (corruptFiles > 0) {
      const trace = this._ctx.getSessionTracePath?.();
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'validate_corrupt', pct: 95,
        message: ['validate found one or more corrupt blocks', ...(trace === undefined ? [] : [`See trace file ${trace} for details`])].join('\n'),
      });
    }
    return ok(undefined);
  }

  private _corruptBlocksOnRecord(): FileBlock[] {
    return (this._ctx.getBlockCorruptions?.() ?? []).flatMap(({ fileNo, block }) => (block === undefined ? [] : [{ fileNo, block }]));
  }

  private _validateSystemFile(job: RmanJob, which: 'CONTROLFILE' | 'SPFILE'): Result<void, RmanError> {
    return this._runWork(job, [this._systemFileValidation(job, [which])]);
  }

  private _validationItem(job: RmanJob, kind: 'datafile' | 'archived log', inputs: ReadonlyArray<string>, report: ValidationOutcome): WorkItem {
    const asBackup = job.operation === 'BACKUP_DATABASE';
    return {
      steps: [channel => this._validationWork(job, [...validationSetOpening(kind, asBackup, channel.name), ...inputs], VALIDATION_MS, () => this._reportValidation(job, channel.name, report))],
    };
  }

  private *_validationWork(job: RmanJob, opening: ReadonlyArray<string>, elapsedMs: number, finish: () => void): ChannelWork {
    for (const message of opening) this._say(job, 'validate_input', message);
    yield elapsedMs;
    finish();
    return ok(undefined);
  }

  private _reportValidation(job: RmanJob, channelId: string, { files, bytesRead, listing }: ValidationOutcome): void {
    this._bus.emit({
      type: 'VALIDATION_REPORT', jobId: job.id, channelId, files, ...this._withThrottle(job, bytesRead ?? 0, VALIDATION_MS),
      ...(job.operation === 'BACKUP_DATABASE' ? { completion: 'backup set' as const } : {}), ...(listing === undefined ? {} : { listing }), ...(bytesRead === undefined ? {} : { bytesRead }),
    });
  }

  private _validationSections(job: RmanJob, file: ValidatedFile, sectionBlocks: number, blockSize: number): WorkItem {
    const total = file.blocksExamined;
    const count = Math.ceil(total / sectionBlocks);
    if (count === 1) return this._validationItem(job, 'datafile', [validationInput(file)], { files: [file], bytesRead: total * blockSize });
    let unread = count;
    return {
      steps: Array.from({ length: count }, (_, section) => (channel: JobChannel) => this._validationWork(job, [
        ...validationSetOpening('datafile', job.operation === 'BACKUP_DATABASE', channel.name), validationInput(file),
        `validating blocks ${section * sectionBlocks + 1} through ${Math.min(total, (section + 1) * sectionBlocks)}`,
      ], VALIDATION_MS, () => {
        unread--;
        this._reportValidation(job, channel.name, unread > 0 ? { files: [] } : { files: [{ ...file, blocksExamined: total - (count - 1) }], bytesRead: total * blockSize });
      })),
    };
  }

  private _validateDatafileCopies(job: RmanJob): Result<void, RmanError> {
    const copies = this._datafileCopiesToValidate(job);
    if (copies.ok === false) return copies;
    return copies.value.length === 0 ? ok(undefined) : this._runWork(job, this._datafileCopyValidations(job, copies.value));
  }

  private _datafileCopiesToValidate(job: RmanJob): Result<ReadonlyArray<BackupSet>, RmanError> {
    const params = job.params ?? {};
    const snap = this._catalog.listAll();
    if (snap.ok === false) return snap;
    const note = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'validate_copies', pct: 30, message }); };
    const known = this._ctx.getDatafiles();
    const wantedFiles = params.allFiles === 'true'
      ? known.map(file => file.fileNo)
      : params.fileNo !== undefined
      ? params.fileNo.split(',').map(Number)
      : params.tablespace !== undefined
        ? known.filter(file => params.tablespace?.split(',').includes(file.tablespace.toUpperCase())).map(file => file.fileNo)
        : undefined;
    if (wantedFiles !== undefined) {
      const unknown = unknownTargetFailure(known, { fileNo: params.fileNo, tablespace: params.tablespace });
      if (unknown !== null) return err(unknown);
    }
    const allCopies = snap.value.sets.filter(set => set.type === 'DATAFILECOPY');
    const named = this._copiesNamed(params, allCopies);
    if (named.ok === false) return named;
    const copies = named.value.filter(set => wantedFiles === undefined || set.datafiles.some(entry => wantedFiles.includes(entry.fileNo)));
    if (wantedFiles !== undefined) {
      const missing = wantedFiles.filter(fileNo => !copies.some(set => set.datafiles.some(entry => entry.fileNo === fileNo)));
      if (missing.length > 0) {
        note(missing.map(fileNo => `no copy of datafile ${fileNo} found`).join('\n'));
        if (missing.length === wantedFiles.length || params.tablespace === undefined) return err(rmanStack(RMAN_ERRORS.RMAN_06587));
      }
    }
    if (copies.length === 0) {
      note([NO_DATAFILE_COPY, NOTHING_TO_VALIDATE].join('\n'));
    }
    return ok(copies);
  }

  private _copiesNamed(params: Readonly<Record<string, string>>, known: ReadonlyArray<BackupSet>): Result<ReadonlyArray<BackupSet>, RmanError> {
    if (params.fromTag !== undefined) {
      const tagged = known.filter(set => set.tag.label.toUpperCase() === params.fromTag.toUpperCase());
      return tagged.length === 0 ? err(rmanStack(RMAN_ERRORS.RMAN_20232)) : ok(tagged);
    }
    if (params.like !== undefined) {
      const like = likeRegExp(params.like);
      return ok(known.filter(set => set.pieces.some(piece => like.test(piece.path))));
    }
    if (params.copyPaths === undefined) return ok(known);
    const paths = (JSON.parse(params.copyPaths) as string[]).map(path => (path.startsWith('/') ? path : `${ORACLE_CONFIG.HOME}/dbs/${path}`));
    const unknown = paths.find(path => !known.some(set => set.pieces.some(piece => piece.path === path)));
    if (unknown !== undefined) {
      const datafile = params.validateScope === 'COPY';
      return err(rmanStack(datafile ? RMAN_ERRORS.RMAN_20230 : RMAN_ERRORS.RMAN_20220, rmanMessage(datafile ? RMAN_ERRORS.RMAN_06015 : RMAN_ERRORS.RMAN_06090, unknown)));
    }
    return ok(known.filter(set => set.pieces.some(piece => paths.includes(piece.path))));
  }

  private _datafileCopyValidations(job: RmanJob, copies: ReadonlyArray<BackupSet>): ReadonlyArray<WorkItem> {
    const known = this._ctx.getDatafiles();
    const blockSize = Number(this._ctx.getSpfileParam('db_block_size') ?? 8192) || 8192;
    const highScn = this._ctx.getCurrentScn?.() ?? 0;
    const files: ValidatedFile[] = [];
    for (const set of copies) {
      for (const entry of set.datafiles) {
        const path = set.pieces[0]?.path ?? '';
        const original = known.find(file => file.fileNo === entry.fileNo);
        const text = this._ctx.vfs.readFile(path);
        const body = text.ok ? new TextDecoder().decode(text.value) : '';
        const blocksExamined = Math.max(1, Math.ceil((original?.sizeBytes ?? body.length) / blockSize));
        const blocksUsed = Math.min(blocksExamined, Math.ceil(body.length / blockSize));
        files.push({ fileNo: entry.fileNo, path, status: 'OK', markedCorrupt: 0, emptyBlocks: blocksExamined - blocksUsed, blocksExamined, highScn });
      }
    }
    const channels = this._channels().length;
    const inFileOrder = files.sort((a, b) => a.fileNo - b.fileNo);
    const groups = channels === 1 ? [inFileOrder] : groupDatafilesPerSet(inFileOrder.map(file => ({ ...file, sizeBytes: file.blocksExamined * blockSize })), filesPerSetLimit(files.length, 0, channels), files.length, 'lightest');
    return groups.map(group => ({
      steps: [(channel: JobChannel) => this._validationWork(job, [
        `channel ${channel.name}: starting validation of datafile`,
        ...group.flatMap(file => [`channel ${channel.name}: including datafile copy of datafile ${String(file.fileNo).padStart(5, '0')} in backup set`, `input file name=${file.path}`]),
      ], VALIDATION_MS, () => this._reportValidation(job, channel.name, { files: [...group].sort((a, b) => a.fileNo - b.fileNo), listing: 'copies' }))],
    }));
  }

  private _validateControlfileCopies(job: RmanJob): Result<void, RmanError> {
    const snap = this._catalog.listAll();
    if (snap.ok === false) return snap;
    const named = this._copiesNamed(job.params ?? {}, snap.value.sets.filter(set => set.type === 'CONTROLFILECOPY'));
    if (named.ok === false) return named;
    const copies = named.value;
    if (copies.length === 0) return err(rmanStack(RMAN_ERRORS.RMAN_20220));
    const files: ValidatedFile[] = copiesInListingOrder(copies).map(set => {
      const path = set.pieces[0]?.path ?? '';
      const read = this._ctx.vfs.readFile(path);
      return { fileNo: 0, path, status: 'OK', markedCorrupt: 0, emptyBlocks: 0, blocksExamined: Math.max(1, Math.ceil((read.ok ? read.value.length : 0) / 16384)), highScn: 0 };
    });
    if (files.length > this._channels().length) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06184, CONTROLFILE_COPY_OBJECT)));
    return this._runWork(job, files.map(file => ({
      steps: [(channel: JobChannel) => this._validationWork(job, [
        ...validationSetOpening('datafile', false, channel.name), `input control file copy name=${file.path}`,
      ], VALIDATION_MS, () => this._reportValidation(job, channel.name, { files: [file], listing: 'copies' }))],
    })));
  }

  private _validateRecoveryFiles(job: RmanJob, scope: 'ARCHIVELOG' | 'RECOVERY_AREA' | 'RECOVERY_FILES'): Result<void, RmanError> {
    const params = job.params ?? {};
    const range = parseArchivedLogRange(params.archivedLogs ?? 'ALL', rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
    if (range.timeError !== undefined) return err(rmanStack(...archivedLogTimeFailure(range.timeError)));
    const snap = this._catalog.listAll();
    if (snap.ok === false) return snap;
    const area = this._ctx.getSpfileParam('db_recovery_file_dest');
    const inScope = (path: string): boolean => scope !== 'RECOVERY_AREA' || (area !== undefined && path.startsWith(`${area}/`));
    const afterSequence = params.afterSequence === undefined ? undefined : Number(params.afterSequence);
    const selected = selectArchivedLogs(this._archivedLogs(), range, undefined, inCurrentIncarnation(this._ctx))
      .filter(log => inScope(log.path) && (afterSequence === undefined || log.sequence > afterSequence));
    const logs = this._presentArchivedLogs(job, selected);
    if (logs.ok === false) return logs;
    const sets = snap.value.sets.filter(set => set.pieces.some(piece => inScope(piece.path)));
    const copies = scope === 'ARCHIVELOG' ? [] : sets.filter(set => set.type === 'DATAFILECOPY');
    const holdsBackupSets = scope === 'RECOVERY_FILES' || sets.some(set => set.type !== 'DATAFILECOPY' && set.type !== 'CONTROLFILECOPY');
    if (selected.length === 0) this._say(job, 'validate_recovery_files', NO_ARCHIVED_LOG);
    if (scope !== 'ARCHIVELOG') {
      if (copies.length === 0) this._say(job, 'validate_recovery_files', NO_DATAFILE_COPY);
      this._say(job, 'validate_recovery_files', holdsBackupSets ? rmanMessage(RMAN_ERRORS.RMAN_06917) : NO_BACKUP_SET);
    }
    if (logs.value.length === 0 && copies.length === 0) {
      if (!holdsBackupSets || scope === 'ARCHIVELOG') this._say(job, 'validate_recovery_files', NOTHING_TO_VALIDATE);
      return ok(undefined);
    }
    return this._runWork(job, [...this._archivedLogValidations(job, logs.value), ...(copies.length === 0 ? [] : this._datafileCopyValidations(job, copies))]);
  }

  private _presentArchivedLogs(job: RmanJob, logs: ReadonlyArray<ArchivedLogRecord>): Result<ReadonlyArray<ArchivedLogRecord>, RmanError> {
    const missing = logs.filter(log => !this._ctx.vfs.fileExists(log.path));
    if (missing.length > 0 && job.params?.skipInaccessible !== 'true') return err(this._missingArchivedLog(missing[0].path));
    for (const log of missing) {
      this._say(job, 'skip_files', `archived log ${log.path} not found or out of sync with catalog\nskipping inaccessible file ${log.path}\n${RMAN_ERRORS.RMAN_06061}`);
    }
    return ok(logs.filter(log => !missing.includes(log)));
  }

  private _archivedLogValidations(job: RmanJob, logs: ReadonlyArray<ArchivedLogRecord>): ReadonlyArray<WorkItem> {
    if (logs.length === 0) return [];
    const files: ValidatedFile[] = logs.map(log => {
      const read = this._ctx.vfs.readFile(log.path);
      return { fileNo: log.sequence, thread: log.thread, path: log.path, status: 'OK', markedCorrupt: 0, emptyBlocks: 0, blocksExamined: Math.max(1, Math.ceil((read.ok ? read.value.length : 0) / 512)), highScn: 0 };
    });
    const channels = this._channels().length;
    const groups = channels === 1 ? [logs] : groupArchivedLogsPerSet(logs, log => this._bytesOf([log.path]), channels, 0);
    return groups.map(group => this._validationItem(job, 'archived log',
      group.map(log => `input archived log thread=${log.thread} sequence=${log.sequence} RECID=${log.recid ?? logs.indexOf(log) + 1} STAMP=${archivedLogStamp(this._ctx, log)}`),
      { files: group.map(log => files[logs.indexOf(log)]), listing: 'archived logs' }));
  }

  private _validateBackupset(job: RmanJob, keys: ReadonlyArray<number>): Result<void, RmanError> {
    const snap = this._catalog.listAll();
    if (snap.ok === false) return snap;
    const sets = keys.map(key => snap.value.sets.find(set => set.bsKey === key));
    if (!sets.every(set => set !== undefined)) return err(rmanStack(RMAN_ERRORS.RMAN_20215, RMAN_ERRORS.RMAN_06159));
    const emptied = sets.find(set => !set.pieces.some(isCrosscheckable));
    if (emptied !== undefined) return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06160, emptied.bsKey)));
    return this._validateSets(job, sets);
  }

  private _systemFileValidations(job: RmanJob): ReadonlyArray<WorkItem> {
    if (this._channels().length === 1) return [this._systemFileValidation(job, ['CONTROLFILE', 'SPFILE'])];
    const order: ReadonlyArray<SystemFile> = job.operation === 'VALIDATE' ? ['SPFILE', 'CONTROLFILE'] : ['CONTROLFILE', 'SPFILE'];
    return order.map(file => this._systemFileValidation(job, [file]));
  }

  private _systemFileValidation(job: RmanJob, included: ReadonlyArray<SystemFile>): WorkItem {
    const asBackup = job.operation === 'BACKUP_DATABASE';
    const elapsedMs = included.includes('CONTROLFILE') ? VALIDATION_MS : SPFILE_VALIDATION_MS;
    const controlBytes = (this._ctx.getControlFilePaths?.() ?? []).reduce((size, path) => {
      const read = this._ctx.vfs.readFile(path);
      return Math.max(size, read.ok ? read.value.length : 0);
    }, 0);
    const spfileBytes = this._ctx.readSpfile?.()?.length ?? 0;
    const row = (type: string, blocks: number): string => `${type.padEnd(12)} ${'OK'.padEnd(6)} ${'0'.padEnd(14)} ${String(blocks).padEnd(15)}`;
    const inputs = included.map(file => (file === 'SPFILE' ? 'including current SPFILE in backup set' : `including current control file ${asBackup ? 'in backup set' : 'for validation'}`));
    return {
      steps: [channel => this._validationWork(job, [...validationSetOpening('datafile', asBackup, channel.name), ...inputs], elapsedMs, () => this._say(job, 'validate_control_spfile', [
        `channel ${channel.name}: ${asBackup ? 'backup set' : 'validation'} complete, elapsed time: ${formatElapsed(elapsedMs)}`,
        'List of Control File and SPFILE', '===============================',
        'File Type    Status Blocks Failing Blocks Examined', '------------ ------ -------------- ---------------',
        ...(included.includes('SPFILE') ? [row('SPFILE', Math.max(1, Math.ceil(spfileBytes / 8192)))] : []),
        ...(included.includes('CONTROLFILE') ? [row('Control File', Math.max(1, Math.ceil(controlBytes / 16384)))] : []),
      ].join('\n')))],
    };
  }

  private _validateSets(job: RmanJob, sets: ReadonlyArray<BackupSet>): Result<void, RmanError> {
    const validated = this._runWork(job, sets.map(set => ({ steps: [channel => this._setValidation(job, channel.name, set)] })));
    if (validated.ok === false) return validated;
    this._reportBytesRead(job, sets);
    return ok(undefined);
  }

  private *_setValidation(job: RmanJob, channelId: string, set: BackupSet): ChannelWork {
    const block = setValidationLines(this._ctx.vfs, set, channelId);
    if ('fault' in block) return err({ code: 'ERROR_STACK', message: block.fault });
    this._say(job, 'validate_set', block.starting);
    yield PIECE_OPENING_MS;
    this._say(job, 'validate_set', block.reading);
    yield VALIDATION_MS;
    this._say(job, 'validate_set', block.closing.join('\n'));
    return ok(undefined);
  }

  private _reportBytesRead(job: RmanJob, sets: ReadonlyArray<BackupSet>): void {
    const bytesRead = sets.reduce((total, set) => total + set.pieces.reduce((sum, piece) => sum + piece.sizeBytes, 0), 0);
    this._bus.emit({ type: 'VALIDATION_REPORT', jobId: job.id, files: [], elapsedMs: VALIDATION_MS, completion: 'none', bytesRead });
  }

  private _copiesOfTag(tag: RmanTag): ReadonlyArray<BackupSet> {
    const snap = this._catalog.listAll();
    if (snap.ok === false) return [];
    return snap.value.sets.filter(s =>
      s.type === 'DATAFILECOPY' && s.tag.label.toUpperCase() === tag.label.toUpperCase());
  }

  private _previewRecover(job: RmanJob, params: Record<string, string>): Result<void, RmanError> {
    const UNBOUNDED_SCN = '18446744073709551615';
    const start = this._ctx.getCheckpointScn?.() ?? 0;
    const needed = this._archivedLogsOfRepository(start).filter(log => log.nextScn > start);
    const onDisk = needed.filter(log => this._ctx.vfs.fileExists(log.path));
    const missing = needed.filter(log => !onDisk.includes(log) && this._restoreArchivedLogFromBackup(log) === null);
    const lines = [
      ...(onDisk.length === 0 || missing.length > 0 ? [''] : []),
      ...missing.map(log => rmanBareMessage(RMAN_ERRORS.RMAN_06025, log.thread, log.sequence, log.firstScn)),
      ...(onDisk.length > 0 ? archivedLogLines(onDisk, dbUniqueNameOf(this._ctx), this._ctx).slice(0, -1) : []),
      ...(needed.length === 0 ? [`archived logs generated after SCN ${start} not found in repository`] : []),
      `recovery will be done up to SCN ${UNBOUNDED_SCN}`,
      `Media recovery start SCN is ${start}`,
      `Recovery must be done beyond SCN ${UNBOUNDED_SCN} to clear datafile fuzziness`,
    ];
    this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'preview', pct: 60, message: lines.join('\n') });
    return ok(undefined);
  }

  private _doRecoverCopy(job: RmanJob): Result<void, RmanError> {
    const params = job.params ?? {};
    const etiquette = params.tag;
    const fileFilter = params.fileNo === undefined ? undefined : Number(params.fileNo);
    const snap = this._catalog.listAll();
    if (snap.ok === false) return snap;
    const copies = snap.value.sets.filter(s => {
      if (s.type !== 'DATAFILECOPY') return false;
      if (etiquette && s.tag.label.toUpperCase() !== etiquette.toUpperCase()) return false;
      if (fileFilter !== undefined) return s.datafiles[0]?.fileNo === fileFilter;
      return true;
    });
    if (copies.length === 0) {
      for (const df of this._ctx.getDatafiles()) {
        if (fileFilter !== undefined && df.fileNo !== fileFilter) continue;
        this._bus.emit({
          type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'no_copy', pct: 40,
          message: `no copy of datafile ${df.fileNo} found to recover`,
        });
      }
      return ok(undefined);
    }
    const increments = snap.value.sets.filter(s =>
      s.type === 'INCREMENTAL_1'
      && (!etiquette || s.tag.label.toUpperCase() === etiquette.toUpperCase()));
    if (increments.length === 0) {
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'no_increment', pct: 40,
        message: 'no incremental backup found to apply to the copies',
      });
      return ok(undefined);
    }
    const images = this._newestImages(increments);
    for (const copie of copies) {
      const entree = copie.datafiles[0];
      if (entree === undefined) continue;
      const image = images[entree.path];
      if (image === undefined) continue;
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'apply_increment', pct: 60,
        message: 'channel ORA_DISK_1: starting incremental datafile backup set restore\n'
          + `destination for restore of datafile ${String(entree.fileNo).padStart(5, '0')}: `
          + `${copie.pieces[0].path}`,
      });
      const corps = renderBackupPieceImage(
        `[ORACLE RMAN DATAFILE COPY - ${copie.sizeBytes} bytes]`,
        { datafiles: { [entree.path]: image }, scn: this._ctx.getCurrentScn?.() },
      );
      const ecrit = this._ctx.vfs.writeFile(
        copie.pieces[0].path, new TextEncoder().encode(corps), copie.sizeBytes);
      if (ecrit.ok === false) return ecrit;
      this._bus.emit({
        type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'applied', pct: 80,
        message: 'channel ORA_DISK_1: datafile copy complete, elapsed time: 00:00:01',
      });
    }
    return ok(undefined);
  }

  private _doBlockRecover(job: RmanJob): Result<void, RmanError> {
    const etat = this._ctx.getInstanceState?.();
    if (etat === 'SHUTDOWN') return err(rmanInstanceDown(false));
    if (etat === 'NOMOUNT') return err(rmanDatabaseNotMounted());
    const params = job.params ?? {};
    const blockSize = Number(this._ctx.getSpfileParam('db_block_size') ?? 8192) || 8192;
    const asked = parseFileBlocks(params.blocks);
    const requested = params.blocks !== undefined ? [...new Set(asked.map(entry => entry.fileNo))] : params.fileNo !== undefined ? [Number(params.fileNo)] : [];
    if (params.blockScope === 'DATAFILE') {
      for (const fileNo of requested) {
        const unknown = unknownTargetFailure(this._ctx.getDatafiles(), { fileNo: String(fileNo) });
        if (unknown !== null) return err(unknown);
      }
      if (params.blocks === undefined) return err(rmanStack(RMAN_ERRORS.RMAN_05060));
    }
    const registre = this._ctx.getBlockCorruptions?.() ?? [];
    const filesByNo = new Map(this._ctx.getDatafiles().map(df => [df.fileNo, df]));
    const damagedIn = (fileNo: number): DamagedBlock[] => {
      const file = filesByNo.get(fileNo);
      return file === undefined || datafileFault(this._ctx.vfs, file, false) !== null ? [] : damagedDatafileBlocks(this._ctx.vfs, file, blockSize);
    };
    const wantedBlocks = params.blockScope === 'CORRUPTION_LIST' ? registre.map(entry => ({ fileNo: entry.fileNo, block: entry.block ?? 1 })) : asked;
    const cibles = [...new Set(wantedBlocks.map(entry => entry.fileNo))].flatMap(fileNo => {
      const damaged = damagedIn(fileNo);
      const repaired = wantedBlocks.filter(entry => entry.fileNo === fileNo && damaged.some(({ block }) => block === entry.block)).map(entry => entry.block);
      if (repaired.length > 0) return [{ fileNo, blocks: repaired.length, repaired: new Set(repaired) }];
      return damaged.length === 0 && registre.some(entry => entry.fileNo === fileNo) ? [{ fileNo, blocks: 1, repaired: undefined }] : [];
    });
    if (cibles.length === 0) {
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'media_recovery', pct: 50, message: 'starting media recovery\nmedia recovery complete, elapsed time: 00:00:00' });
      return ok(undefined);
    }
    const beforeResetlogs = this._untilBeforeResetlogs(params);
    if (beforeResetlogs !== null) return err(beforeResetlogs);
    const snap = this._catalog.listAll();
    if (snap.ok === false) return snap;
    const sequenceLog = params.untilSequence === undefined ? undefined : archivedLogOfSequence(this._archivedLogs(), Number(params.thread ?? 1), Number(params.untilSequence), inCurrentIncarnation(this._ctx));
    const boundScn = params.untilScn !== undefined ? Number(params.untilScn) : sequenceLog?.firstScn;
    const boundMs = params.untilTime === undefined ? null : parseRmanTime(params.untilTime, rmanNowMs(this._ctx), this._ctx.hostZoneName?.());
    const fromCopy = params.blockSource === 'DATAFILECOPY';
    const wantedTag = params.fromTag?.toUpperCase();
    const sources = snap.value.sets.filter(set => (fromCopy ? set.type === 'DATAFILECOPY' : set.type !== 'DATAFILECOPY')
      && (wantedTag === undefined || set.tag.label.toUpperCase() === wantedTag)
      && (boundScn === undefined || set.pieces[0].checkpointScn.value <= boundScn)
      && (boundMs === null || set.completionTime <= boundMs)
      && set.pieces.every(p => (fromCopy ? this._ctx.vfs.fileExists(p.path) : validateBackupPiece(this._ctx.vfs, p.path).fault === null)));
    const covered = (fileNo: number): BackupSet | undefined => [...sources].reverse().find(set => set.datafiles.some(entry => entry.fileNo === fileNo));
    const missing = cibles.find(cible => covered(cible.fileNo) === undefined);
    if (missing !== undefined) {
      return err(rmanStack(RMAN_ERRORS.RMAN_06026_ABORT, rmanMessage(RMAN_ERRORS.RMAN_06023_DATAFILE, missing.fileNo)));
    }
    if (!fromCopy) {
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'restoring_blocks', pct: 20, message: 'channel ORA_DISK_1: restoring block(s)' });
      this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'specifying_blocks', pct: 30, message: 'channel ORA_DISK_1: specifying block(s) to restore from backup set' });
    }
    const redo = this._redoAvailable(this._archivedLogs());
    for (const cible of cibles) {
      const df = filesByNo.get(cible.fileNo);
      const source = covered(cible.fileNo);
      if (df === undefined || source === undefined) {
        return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06023_DATAFILE, cible.fileNo)));
      }
      const content = fromCopy ? this._ctx.vfs.readFile(source.pieces[0].path) : undefined;
      const image = content === undefined ? this._datafileInSet(source, df) : content.ok ? imageCopyBody(new TextDecoder().decode(content.value)) : undefined;
      if (image === undefined) {
        return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_06023_DATAFILE, cible.fileNo)));
      }
      const startScn = datafileCheckpointScn(image) ?? source.pieces[0].checkpointScn.value;
      if (cible.repaired === undefined) {
        const written = this._ctx.vfs.writeFile(df.path, new TextEncoder().encode(rollForward(image, df.path, startScn, redo, Number.POSITIVE_INFINITY)));
        if (written.ok === false) return written;
      } else {
        this._ctx.vfs.setOverwrittenRanges?.(df.path, rangesWithoutBlocks(this._ctx.vfs.overwrittenRanges?.(df.path) ?? [], cible.repaired, blockSize));
      }
      this._bus.emit({
        type: 'BLOCK_RESTORED', jobId: job.id,
        fileNo: cible.fileNo, blocks: cible.blocks, from: source.pieces[0].path, tag: source.tag.label, fromCopy,
      });
      if (cible.repaired === undefined) this._ctx.clearBlockCorruption?.(cible.fileNo);
      else for (const block of cible.repaired) this._ctx.clearBlockCorruption?.(cible.fileNo, block);
    }
    this._ctx.recordBlockMediaRecovery?.();
    if (!fromCopy) this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'block_restore_done', pct: 60, message: 'channel ORA_DISK_1: block restore complete, elapsed time: 00:00:01' });
    this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'media_recovery', pct: 80, message: 'starting media recovery\nmedia recovery complete, elapsed time: 00:00:01' });
    return ok(undefined);
  }

  private _doCrosscheck(job?: RmanJob): Result<void, RmanError> {
    const scope = (job?.params?.scope ?? 'BACKUP').toUpperCase();
    const jobId = job?.id ?? '';
    const checks: CrosscheckedObject[] = [];
    const logs = this._archivedLogs().filter(log => log.unavailable !== true);
    const settle = (): Result<void, RmanError> => {
      const channels = this._channels().length;
      checks.forEach((check, index) => {
        check.record();
        this._bus.emit({ type: 'CROSSCHECK_PIECE', jobId, status: check.found ? 'AVAILABLE' : 'EXPIRED', ...check.object });
        if (channelTally(index, checks.length, channels) === undefined) return;
        const ofChannel = checks.filter((_, other) => other % channels === index % channels);
        const available = ofChannel.filter(entry => entry.found).length;
        this._bus.emit({ type: 'CROSSCHECK_DONE', available, expired: ofChannel.length - available });
      });
      return ok(undefined);
    };
    const crosscheckArchivedLogs = (): void => {
      for (const log of logs) {
        if (wantedLogs !== undefined && !wantedLogs.has(log.path)) continue;
        const found = this._ctx.vfs.fileExists(log.path);
        checks.push({
          found, record: () => { if (found === (log.expired === true)) this._ctx.recordArchivedLogExpired?.(log.path, !found); },
          object: { kind: 'archived log', path: log.path, thread: log.thread, sequence: log.sequence, recid: log.recid, stamp: archivedLogStamp(this._ctx, log) },
        });
      }
    };
    const crosscheckCopies = (...types: ReadonlyArray<'DATAFILECOPY' | 'CONTROLFILECOPY'>): void => {
      const recorded = this._catalog.listAll();
      if (recorded.ok === false) return;
      const wanted = crosscheckableSets(recorded.value.sets).filter(set => types.some(type => type === set.type) && (setKeys === undefined || setKeys.has(set.bsKey)));
      for (const set of copiesInListingOrder(wanted)) {
        const [piece] = set.pieces;
        const found = this._ctx.vfs.fileExists(piece.path);
        checks.push({
          found, record: () => this._recordCrosscheckVerdict(piece, found),
          object: { kind: set.type === 'CONTROLFILECOPY' ? 'control file copy' : 'datafile copy', path: piece.path, recid: recidOf(piece), stamp: oracleStamp(this._ctx, piece.completionTime) },
        });
      }
    };
    const say = (message: string): void => { this._bus.emit({ type: 'PROGRESS_UPDATED', jobId, stepName: 'crosscheck', pct: 50, message }); };
    const emptyMessage = job?.params?.emptyMessage;
    if (emptyMessage !== undefined && scope !== 'BACKUP') { if (emptyMessage !== '') say(emptyMessage); return ok(undefined); }
    const setKeys = job?.params?.setKeys === undefined ? undefined : new Set(job.params.setKeys.split(',').map(Number));
    const pieceKeys = job?.params?.pieceKeys?.split(',').map(Number);
    const wantedLogs = job?.params?.logs === undefined ? undefined : new Set(job.params.logs.split('\n'));
    if (scope === 'COPY') {
      const catalogued = this._catalog.listAll();
      const holds = (type: 'DATAFILECOPY' | 'CONTROLFILECOPY'): boolean => catalogued.ok && crosscheckableSets(catalogued.value.sets).some(entry => entry.type === type && (setKeys === undefined || setKeys.has(entry.bsKey)));
      if (!holds('DATAFILECOPY')) say(NO_DATAFILE_COPY);
      if (!holds('CONTROLFILECOPY')) say(NO_CONTROLFILE_COPY);
      const withLogs = job?.params?.withoutLogs !== 'true';
      if (withLogs && logs.length === 0) say(NO_ARCHIVED_LOG);
      crosscheckCopies('DATAFILECOPY', 'CONTROLFILECOPY');
      if (withLogs) crosscheckArchivedLogs();
      return settle();
    }
    if (scope === 'DATAFILECOPY' || scope === 'CONTROLFILECOPY') {
      const type = scope;
      const copies = this._catalog.listAll();
      if (copies.ok === false || !crosscheckableSets(copies.value.sets).some(entry => entry.type === type)) {
        say(type === 'DATAFILECOPY' ? NO_DATAFILE_COPY : NO_CONTROLFILE_COPY);
        return ok(undefined);
      }
      crosscheckCopies(type);
      return settle();
    }
    if (scope === 'ARCHIVELOG') {
      if (logs.length === 0) {
        say(NO_ARCHIVED_LOG);
        return ok(undefined);
      }
      crosscheckArchivedLogs();
      return settle();
    }
    const snap = this._catalog.listAll();
    if (snap.ok === false) return snap;
    const fileNos = job?.params?.fileNos;
    const tablespaces = job?.params?.tablespaces;
    const known = this._ctx.getDatafiles();
    const unknown = unknownTargetFailure(known, { fileNo: fileNos, tablespace: tablespaces });
    if (unknown !== null) return err(unknown);
    if (emptyMessage !== undefined) { say(emptyMessage); return ok(undefined); }
    const wanted = fileNos !== undefined || tablespaces !== undefined
      ? new Set(known.filter(file => (fileNos ?? '').split(',').some(part => Number(part.trim()) === file.fileNo)
        || (tablespaces ?? '').toUpperCase().split(',').some(part => part.trim() === file.tablespace.toUpperCase())).map(file => file.fileNo))
      : undefined;
    const keptSets = wanted === undefined
      ? undefined
      : new Set(snap.value.sets.filter(set => set.type !== 'ARCHIVELOG' && set.type !== 'CONTROLFILE' && set.datafiles.some(entry => wanted.has(entry.fileNo))).map(set => set.bsKey));
    const imageCopies = new Set(snap.value.sets.filter(set => set.type === 'DATAFILECOPY' || set.type === 'CONTROLFILECOPY').map(set => set.bsKey));
    const inTypedOrder = pieceKeys === undefined ? snap.value.pieces : [...snap.value.pieces].sort((a, b) => pieceKeys.indexOf(a.key.bpKey) - pieceKeys.indexOf(b.key.bpKey));
    for (const p of inTypedOrder) {
      if (setKeys === undefined && imageCopies.has(p.bsKey)) continue;
      if (keptSets !== undefined && !keptSets.has(p.bsKey)) continue;
      if (setKeys !== undefined && !setKeys.has(p.bsKey)) continue;
      if (pieceKeys !== undefined && !pieceKeys.includes(p.key.bpKey)) continue;
      if (!isCrosscheckable(p)) continue;
      const found = checkBackupPieceHeader(this._ctx.vfs, p.path).fault === null;
      checks.push({
        found, record: () => this._recordCrosscheckVerdict(p, found),
        object: { kind: 'backup piece', path: p.path, recid: recidOf(p), stamp: oracleStamp(this._ctx, p.completionTime) },
      });
    }
    return settle();
  }

  private _recordCrosscheckVerdict(piece: BackupPiece, found: boolean): void {
    if (found === (piece.status !== 'EXPIRED')) return;
    if (found) this._catalog.setSetStatus(piece.bsKey, 'AVAILABLE', [piece.key.bpKey]);
    else this._catalog.expirePiece(piece.key);
    this._ctx.recordBackupPieceExpired?.(piece.path, !found);
  }

  private _doDeleteExpired(job: RmanJob): Result<void, RmanError> {
    const expired = this._catalog.listExpired();
    if (expired.ok === false) return expired;
    const keys = [...new Set(expired.value.map(p => p.bsKey))];
    return this._deleteBackupSets({ ...job, params: { ...job.params, pieceKeys: expired.value.map(p => p.key.bpKey).join(',') } }, keys, NO_BACKUP, true);
  }

  private _doDeleteObsolete(job: RmanJob): Result<void, RmanError> {
    const keys = (job.params?.setKeys ?? '').split(',').filter(Boolean).map(Number);
    const logRecids = (job.params?.obsoleteLogs ?? '').split(',').filter(Boolean).map(Number);
    return this._deleteBackupSets(job, keys, job.params?.emptyMessage, job.params?.expired === 'true', logRecids, job.params?.uncatalog === 'true');
  }

  private _deleteBackupSets(job: RmanJob, bsKeys: readonly number[], emptyMessage?: string, expired = false, logRecids: readonly number[] = [], uncatalog = false): Result<void, RmanError> {
    const snapshot = this._catalog.listAll();
    if (snapshot.ok === false) return snapshot;
    const pieceKeys = job.params?.pieceKeys === undefined ? undefined : new Set(job.params.pieceKeys.split(',').map(Number));
    const doomed = bsKeys.flatMap(bsKey => snapshot.value.sets.find(s => s.bsKey === bsKey) ?? [])
      .map(set => (pieceKeys === undefined ? set : restrictedTo(set, set.pieces.filter(piece => pieceKeys.has(piece.key.bpKey)))));
    const listed = listedPieces(snapshot.value.sets, doomed);
    if (listed.length > 0 && job.params?.pieceListing !== 'false') this._bus.emit({ type: 'DELETE_LISTING', pieces: listed });
    if (job.params?.preview === 'true') return ok(undefined);
    const deletions: RmanEvent[] = [];
    const doomedLogs = (this._ctx.getArchivedLogs?.() ?? []).filter(log => logRecids.includes(log.recid ?? -1));
    const timeline = [
      ...doomed.map(set => ({ at: set.completionTime, order: set.bsKey, set, log: undefined as ArchivedLogRecord | undefined })),
      ...doomedLogs.map(log => ({ at: log.nextTime ?? 0, order: log.recid ?? 0, set: undefined as BackupSet | undefined, log })),
    ];
    if (doomedLogs.length > 0) timeline.sort((a, b) => a.at - b.at || a.order - b.order);
    for (const step of timeline) {
      if (step.log !== undefined) {
        this._ctx.vfs.deleteFile(step.log.path);
        this._ctx.recordArchivedLogDeleted?.(step.log.path);
        deletions.push({
          type: 'PROGRESS_UPDATED', jobId: job.id, stepName: 'deleted_archived_log', pct: 90,
          message: `deleted archived log\narchived log file name=${step.log.path} RECID=${step.log.recid ?? 0} STAMP=${archivedLogStamp(this._ctx, step.log)}`,
        });
        continue;
      }
      const set = step.set as BackupSet;
      const dropped = uncatalog ? this._uncatalogBackupSet(set) : this._dropBackupSet(set);
      for (const piece of dropped) {
        deletions.push({
          type: 'BACKUP_PIECE_DELETED', jobId: job.id, path: piece.path,
          bpKey: recidOf(piece), stamp: oracleStamp(this._ctx, piece.completionTime), ...(uncatalog ? { uncataloged: true } : {}),
          ...(set.type === 'DATAFILECOPY' ? { copyKind: 'datafile copy' as const } : set.type === 'CONTROLFILECOPY' ? { copyKind: 'control file copy' as const } : {}),
        });
      }
    }
    const kind = uncatalog ? { kind: 'UNCATALOG' as const } : expired ? { kind: 'EXPIRED' as const } : {};
    if (deletions.length === 0) this._bus.emit({ type: 'DELETE_DONE', deleted: 0, emptyMessage, ...kind });
    deletions.forEach((deletion, index) => {
      this._bus.emit(deletion);
      const tally = channelTally(index, deletions.length, this._channels().length);
      if (tally !== undefined) this._bus.emit({ type: 'DELETE_DONE', deleted: tally, ...(index + 1 < deletions.length ? { moreToCome: true } : {}), ...kind });
    });
    return ok(undefined);
  }

  private _dropBackupSet(set: BackupSet): readonly BackupSet['pieces'][number][] {
    return dropBackupSet(this._ctx, this._catalog, set);
  }

  private _uncatalogBackupSet(set: BackupSet): readonly BackupSet['pieces'][number][] {
    if (this._catalog.deleteBackupSet(set.bsKey, set.pieces.map(piece => piece.key.bpKey)).ok) rememberUncataloged(this._catalog, set);
    return set.pieces;
  }

  private _reclaimObsolete(neededBytes: number): void {
    const policy = this._retention();
    const snapshot = this._catalog.listAll();
    if (!policy || snapshot.ok === false) return;
    const limit = parseSize(this._ctx.getSpfileParam('db_recovery_file_dest_size'));
    const destination = this._ctx.getSpfileParam('db_recovery_file_dest') ?? ORACLE_CONFIG.FRA;
    for (const set of obsoleteSetsInRecoveryArea(snapshot.value.sets, policy, destination, rmanNowMs(this._ctx))) {
      if ((this._ctx.getRecoveryAreaUsedBytes?.() ?? 0) + neededBytes <= limit) return;
      this._dropBackupSet(set);
    }
  }

  private _emitFailed(job: RmanJob, error: RmanError, start: number): void {
    this._lastRunFailed = true;
    if (job.params?.autobackup === 'true') this._ctx.recordControlFileAutobackupFailure?.(rmanErrorMessage(error).split('\n'), job.params.byServer === 'true');
    this._bus.emit({
      type: 'JOB_FAILED', jobId: job.id, operation: job.operation,
      error, elapsedMs: rmanNowMs(this._ctx) - start,
      ...(this.scriptName === null ? {} : { scriptName: this.scriptName }),
      ...(job.params?.plusArchivelog === 'true' ? { failedCommand: 'backup plus archivelog' } : {}),
      ...(this._channelFailure === null ? {} : { channelId: this._channelFailure.channel.name, failedAtMs: this._channelFailure.at }),
    });
  }
}
