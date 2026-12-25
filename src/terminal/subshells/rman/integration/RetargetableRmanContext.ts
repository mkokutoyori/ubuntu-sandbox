import { clientCharacterSetIn, receivedDescription, type ClientCharacterSet } from '@/database/oracle/nls/ClientCharacterSet';
import type { StandbyCriterion } from '@/database/oracle/dataguard/StandbyContact';
import type { FlashbackTarget } from '@/database/oracle/OracleInstance';
import type {
  ChannelSessionDescription, HostCommandOutcome, IRmanOracleContext, VfsAdapter, DatafileInfo, TempfileInfo, ConnectTargetOutcome, ConnectPeerOutcome, RecordedBackupPiece,
  MountedControlFilePort, SqlStatementOutcome, SqlQueryOutcome, SqlReportOutcome, DescribeOutcome, RmanCredentials, ArchivedLogKeys, ArchivedLogRecord, BlockCorruptionType, KnownBlockCorruption, SegmentOwnership,
} from './IRmanOracleContext';
import type { RmanOutputLine, RmanStatusKey, RmanStatusRow } from '@/database/oracle/events';
import type { RmanAuditRecord } from '../audit/RmanAuditClassifier';
import type { FrozenCheckpoint } from '@/database/oracle/OracleStorage';
import type { OnlineRedoLog } from '@/database/oracle/OracleInstance';
import type { SegmentBlocksByKind } from '@/database/oracle/storage/SegmentCatalog';
import type { FailureRegistry } from '@/database/oracle/diagnostics/FailureRegistry';
import type { ShippedDatabaseFile } from '@/database/oracle/ShippedDatabaseFile';
import type { MountedDatabaseDescription } from '@/adapters/OracleDatabaseDuplication';
import type { Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { DbId } from '../values/DbId';
import type { Equipment } from '@/network';
import { LinuxRmanContext } from './LinuxRmanContext';

export class RetargetableRmanContext implements IRmanOracleContext {
  private _current: LinuxRmanContext;
  private readonly _opened: LinuxRmanContext[] = [];
  private _archivedLogKeys: ArchivedLogKeys = logs => logs;

  constructor(
    private readonly _localDevice: Equipment,
    initial: LinuxRmanContext,
    private readonly _onRetarget?: (deviceId: string) => void,
    private readonly _launchingUser?: string,
    private readonly characterSet: ClientCharacterSet = clientCharacterSetIn({ kind: 'unset' }),
  ) {
    this._current = initial;
    this._opened.push(initial);
  }

  disconnect(): void {
    for (const context of this._opened.splice(0)) context.disconnect();
  }

  get dbId(): DbId { return this._current.dbId; }
  get dbName(): string { return this._current.dbName; }
  hostZoneName(): string { return this._current.hostZoneName?.() ?? 'UTC'; }
  hostNowMs(): number { return this._current.hostNowMs(); }
  spendHostTime(ms: number): void { this._current.spendHostTime?.(ms); }
  runHostCommand(command: string): HostCommandOutcome { return this._current.runHostCommand(command); }
  get vfs(): VfsAdapter { return this._current.vfs; }

  getDatafiles(): ReadonlyArray<DatafileInfo> { return this._current.getDatafiles(); }
  getTempfiles(): ReadonlyArray<TempfileInfo> { return this._current.getTempfiles?.() ?? []; }
  getSpfileParam(name: string): string | undefined { return this._current.getSpfileParam(name); }
  getArchivelogPaths(): ReadonlyArray<string> { return this._current.getArchivelogPaths(); }
  getArchivedLogs(): ReadonlyArray<ArchivedLogRecord> { return this._archivedLogKeys(this._current.getArchivedLogs()); }
  nameArchivedLogs(keyed: ArchivedLogKeys): void { this._archivedLogKeys = keyed; }
  archiveCurrentLog(): boolean { return this._current.archiveCurrentLog?.() ?? false; }
  catalogArchivedLog(path: string): boolean { return this._current.catalogArchivedLog(path); }
  getControlFilePath(): string { return this._current.getControlFilePath(); }
  getControlFilePaths(): ReadonlyArray<string> { return this._current.getControlFilePaths(); }
  getInstanceState(): 'SHUTDOWN' | 'NOMOUNT' | 'MOUNT' | 'OPEN' {
    return this._current.getInstanceState();
  }
  isArchiveLogMode(): boolean { return this._current.isArchiveLogMode?.() ?? true; }
  isDatafileInBackupMode(fileNo: number): boolean { return this._current.isDatafileInBackupMode?.(fileNo) ?? false; }
  isDatafileOffline(fileNo: number): boolean { return this._current.isDatafileOffline(fileNo); }
  isOpenReadOnly(): boolean { return this._current.isOpenReadOnly(); }
  hasStandbyFor(criterion: StandbyCriterion): boolean { return this._current.hasStandbyFor(criterion); }
  standbyState(): 'MOUNTED' | 'OPEN' | null { return this._current.standbyState(); }
  setDatafileCopyTag(fileNo: number, tag: string): void { this._current.setDatafileCopyTag?.(fileNo, tag); }
  setDatafileNeedsRecovery(fileNo: number, needsRecovery: boolean, restoredCheckpoint?: FrozenCheckpoint): void { this._current.setDatafileNeedsRecovery(fileNo, needsRecovery, restoredCheckpoint); }
  getOnlineRedo(): ReadonlyArray<OnlineRedoLog> { return this._current.getOnlineRedo(); }
  getRecoveryAreaUsedBytes(): number { return this._current.getRecoveryAreaUsedBytes(); }
  receiveDatafile(file: ShippedDatabaseFile): Result<string, RmanError> { return this._current.receiveDatafile(file); }
  describeMountedDatabase(): MountedDatabaseDescription | null { return this._current.describeMountedDatabase(); }
  readServerFile(path: string): Result<string, RmanError> { return this._current.readServerFile(path); }
  removeServerFile(path: string): void { this._current.removeServerFile(path); }
  netServiceName(): string | undefined { return this._current.netServiceName(); }
  checkpointDatafiles(): void { this._current.checkpointDatafiles(); }
  getCurrentScn(): number { return this._current.getCurrentScn(); }
  getCheckpointScn(): number | undefined { return this._current.getCheckpointScn?.(); }
  getNormalCloseCheckpointScn(): number | undefined { return this._current.getNormalCloseCheckpointScn?.(); }
  getDatafileFreeBytes(): ReadonlyMap<number, number> | undefined { return this._current.getDatafileFreeBytes?.(); }
  getDatafileSegmentBlocks(): ReadonlyMap<number, SegmentBlocksByKind> | undefined { return this._current.getDatafileSegmentBlocks?.(); }
  getDatafileChangedBytes(incrementalStartScns: ReadonlyMap<number, number>): ReadonlyMap<number, number> | undefined { return this._current.getDatafileChangedBytes?.(incrementalStartScns); }
  switchChangeTrackingBitmap(): void { this._current.switchChangeTrackingBitmap?.(); }
  changeTrackingCovers(parentCheckpointScn: number): boolean { return this._current.changeTrackingCovers?.(parentCheckpointScn) ?? false; }
  restartChangeTracking(): void { this._current.restartChangeTracking?.(); }
  getCheckpointTime(): Date | undefined { return this._current.getCheckpointTime?.(); }
  markIncompleteRecovery(throughScn?: number): void { this._current.markIncompleteRecovery(throughScn); }
  resetToIncarnation(key: number): string | null { return this._current.resetToIncarnation(key); }
  readSpfile(): string | null { return this._current.readSpfile?.() ?? null; }
  spfileInUse(): string | null { return this._current.spfileInUse(); }
  defaultSpfilePath(): string { return this._current.defaultSpfilePath(); }
  startupWithoutParameterFile(mode?: 'NOMOUNT' | 'MOUNT'): readonly string[] { return this._current.startupWithoutParameterFile(mode); }
  mountedControlFile(): MountedControlFilePort | undefined { return this._current.mountedControlFile(); }
  recoveredToTheEnd(): void { this._current.recoveredToTheEnd?.(); }
  getFlashbackState() { return this._current.getFlashbackState?.() ?? { on: false }; }
  flashbackDatabase(target: FlashbackTarget): string { return this._current.flashbackDatabase?.(target) ?? ''; }
  getRestorePoints() { return this._current.getRestorePoints?.() ?? []; }
  getIncarnations() { return this._current.getIncarnations(); }
  runSqlStatement(statement: string): SqlStatementOutcome {
    return this._current.runSqlStatement(statement);
  }
  querySqlStatement(statement: string): SqlQueryOutcome { return this._current.querySqlStatement(statement); }
  reportSqlStatement(statement: string): SqlReportOutcome {
    const outcome = this._current.reportSqlStatement(this.sent(statement));
    if (outcome.ok === false) return { ok: false, error: this.received(outcome.error) };
    return { ok: true, columns: outcome.columns?.map((column) => ({ ...column, name: this.received(column.name), texts: column.texts.map((text) => this.received(text)) })) ?? null };
  }
  describeObject(objectName: string): DescribeOutcome {
    const outcome = this._current.describeObject(this.sent(objectName));
    if (outcome.ok === false) return { ok: false, error: this.received(outcome.error) };
    return { ok: true, described: receivedDescription(outcome.described, (text) => this.received(text)) };
  }
  private sent(typed: string): string { return this.characterSet.toServer(this.characterSet.typed(typed)); }
  private received(text: string): string { return this.characterSet.shown(this.characterSet.fromServer(text)); }
  recordBackupPiece(piece: RecordedBackupPiece): void { this._current.recordBackupPiece(piece); }
  recordAggregateInput(blocks: number, startedAt: number, updatedAt: number): void { this._current.recordAggregateInput?.(blocks, startedAt, updatedAt); }
  recordBackupPieceDeleted(handle: string): void { this._current.recordBackupPieceDeleted(handle); }
  recordBackupPieceExpired(handle: string, expired: boolean): void { this._current.recordBackupPieceExpired(handle, expired); }
  attachRmanSession(): number | null { return this._current.attachRmanSession(); }
  detachRmanSession(): void { this._current.detachRmanSession(); }
  openChannelSession(): number | null { return this._current.openChannelSession(); }
  closeChannelSession(sid: number): void { this._current.closeChannelSession(sid); }
  isChannelSessionOpen(sid: number): boolean { return this._current.isChannelSessionOpen(sid); }
  describeChannelSession(sid: number, description: ChannelSessionDescription): void { this._current.describeChannelSession(sid, description); }
  createRmanStatusRow(row: Omit<RmanStatusRow, 'recid' | 'stamp'>): RmanStatusKey | null { return this._current.createRmanStatusRow(row); }
  updateRmanStatusRow(row: RmanStatusRow): void { this._current.updateRmanStatusRow(row); }
  setRmanStatusRow(key: RmanStatusKey | null): void { this._current.setRmanStatusRow(key); }
  recordRmanOutput(line: Omit<RmanOutputLine, 'recid' | 'stamp'>): void { this._current.recordRmanOutput(line); }
  expireRmanOutput(keptDays: number): void { this._current.expireRmanOutput(keptDays); }
  setRmanClientInfo(info: string | null): void { this._current.setRmanClientInfo(info); }
  recordAudit(record: RmanAuditRecord): void { this._current.recordAudit(record); }
  recordArchivedLogDeleted(path: string): void { this._current.recordArchivedLogDeleted(path); }
  recordArchivedLogExpired(path: string, expired: boolean): void { this._current.recordArchivedLogExpired?.(path, expired); }
  recordArchivedLogUnavailable(path: string, unavailable: boolean): void { this._current.recordArchivedLogUnavailable?.(path, unavailable); }
  recordBlockCorruption(fileNo: number, blocks: number, type: BlockCorruptionType, found?: { block?: number; seenByBackup?: boolean }): void {
    this._current.recordBlockCorruption(fileNo, blocks, type, found);
  }
  recordMediaRecovery(target: string, archivedPaths: readonly string[], onlineSequences: readonly number[], complete: boolean): void {
    this._current.recordMediaRecovery(target, archivedPaths, onlineSequences, complete);
  }
  getDatafilesRefusedAtOpen(): ReadonlySet<number> { return this._current.getDatafilesRefusedAtOpen(); }
  getFailureRegistry(): FailureRegistry | undefined { return this._current.getFailureRegistry(); }
  getSegmentAt(fileNo: number, block: number): SegmentOwnership | undefined { return this._current.getSegmentAt(fileNo, block); }
  getSessionTracePath(): string | undefined { return this._current.getSessionTracePath(); }
  recordControlFileAutobackup(handle: string): void { this._current.recordControlFileAutobackup(handle); }
  recordControlFileAutobackupFailure(reason: readonly string[], byServer: boolean): void { this._current.recordControlFileAutobackupFailure(reason, byServer); }
  recordBlockMediaRecovery(): void { this._current.recordBlockMediaRecovery(); }
  getBlockCorruptions(): ReadonlyArray<KnownBlockCorruption> {
    return this._current.getBlockCorruptions();
  }
  clearBlockCorruption(fileNo: number, block?: number): void { this._current.clearBlockCorruption(fileNo, block); }
  getUnrecoverableFiles(): ReadonlyArray<{ fileNo: number; path: string }> {
    return this._current.getUnrecoverableFiles();
  }
  clearUnrecoverable(tablespace: string): void { this._current.clearUnrecoverable(tablespace); }
  recordBackupCorruption(entry: {
    setStamp: number; fileNo: number; block?: number; blocks: number;
    markedCorrupt: boolean; type: BlockCorruptionType; kind: 'BACKUPSET' | 'COPY';
  }): void {
    this._current.recordBackupCorruption(entry);
  }

  connectLocalPeer(): IRmanOracleContext {
    const peer = LinuxRmanContext.forDevice(this._localDevice, this._launchingUser);
    this._opened.push(peer);
    return peer;
  }

  connectPeer(identifier: string, credentials?: RmanCredentials): ConnectPeerOutcome {
    const resolved = LinuxRmanContext.forTarget(this._localDevice, identifier, credentials, this._launchingUser);
    if (resolved.ok === false) return { ok: false, error: resolved.error };
    const peer = resolved.ctx;
    this._opened.push(peer);
    return {
      ok: true,
      dbName: peer.dbName,
      dbId: peer.dbId.value,
      remote: resolved.remote,
      runSql: (statement: string) => peer.runSqlStatement(statement),
      querySql: (statement: string) => peer.querySqlStatement(statement),
      context: peer,
    };
  }

  connectTarget(identifier: string, credentials?: RmanCredentials): ConnectTargetOutcome {
    const resolved = LinuxRmanContext.forTarget(this._localDevice, identifier, credentials, this._launchingUser);
    if (resolved.ok === false) return { ok: false, error: resolved.error };
    this._current = resolved.ctx;
    this._opened.push(resolved.ctx);
    this._onRetarget?.(resolved.deviceId);
    return {
      ok: true,
      dbName: resolved.ctx.dbName,
      dbId: resolved.ctx.dbId.value,
      remote: resolved.remote,
    };
  }
}
