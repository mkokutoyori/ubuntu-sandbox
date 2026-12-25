/**
 * IRmanOracleContext — Adapter interface between RmanSession and the
 * outside world (VFS, OracleInstance).
 */

import type { DataColumn } from '@/database/oracle/commands/QueryResultRenderer';
import type { DescribedObject } from '@/database/oracle/commands/DescribeObject';
import type { StandbyCriterion } from '@/database/oracle/dataguard/StandbyContact';
import type { ShippedDatabaseFile } from '@/database/oracle/ShippedDatabaseFile';
import type { MountedDatabaseDescription } from '@/adapters/OracleDatabaseDuplication';
import type { FlashbackTarget } from '@/database/oracle/OracleInstance';
import type { OracleBlockCorruptionType } from '@/database/oracle/events';
import type { ByteRange } from '@/network/devices/linux/VirtualFileSystem';
import type { ControlFileOrigin } from '@/database/oracle/storage/MountedControlFile';
import type { ControlFileRecords } from '@/database/oracle/storage/ControlFileImage';
import type { RegisteredIncarnation } from '@/database/oracle/storage/IncarnationLineage';
import type { DbId } from '../values/DbId';
import type { BackupDatafileRecord, RmanOutputLine, RmanStatusKey, RmanStatusRow } from '@/database/oracle/events';
import type { Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { RmanAuditRecord } from '../audit/RmanAuditClassifier';
import type { FrozenCheckpoint } from '@/database/oracle/OracleStorage';
import type { OnlineRedoLog } from '@/database/oracle/OracleInstance';
import type { SegmentBlocksByKind } from '@/database/oracle/storage/SegmentCatalog';

import type { FailureRegistry } from '@/database/oracle/diagnostics/FailureRegistry';

export interface DatafileInfo {
  readonly fileNo:     number;
  readonly path:       string;
  readonly sizeBytes:  number;
  readonly tablespace: string;
  readonly readOnly?:  boolean;
  readonly offline?:   boolean;
  readonly needsRecovery?: boolean;
  readonly frozenCheckpointScn?: number;
  readonly frozenCheckpointTimeMs?: number;
  readonly restoredCheckpointScn?: number;
  readonly creation?: FrozenCheckpoint;
  readonly copyTag?: string;
}

export interface TempfileInfo {
  readonly fileNo:       number;
  readonly path:         string;
  readonly sizeBytes:    number;
  readonly tablespace:   string;
  readonly autoextend:   boolean;
  readonly maxSizeBytes: number;
}

export type BlockCorruptionType = OracleBlockCorruptionType;

export interface KnownBlockCorruption {
  readonly fileNo: number;
  readonly blocks: number;
  readonly block?: number;
  readonly seenByBackup?: boolean;
}

export interface SegmentOwnership {
  readonly owner: string;
  readonly name: string;
  readonly type: string;
}

export interface ArchivedLogRecord {
  readonly thread:   number;
  readonly sequence: number;
  readonly path:     string;
  readonly firstScn: number;
  readonly nextScn:  number;
  readonly firstTime?: number;
  readonly recid?: number;
  readonly key?: number;
  readonly nextTime?: number;
  readonly expired?: boolean;
  readonly unavailable?: boolean;
  readonly incarnation?: number;
  readonly unmetByStandbys?: ReadonlyArray<StandbyCriterion>;
  readonly endOfRedo?: boolean;
}

export type ArchivedLogKeys = (logs: ReadonlyArray<ArchivedLogRecord>) => ReadonlyArray<ArchivedLogRecord>;

export type WriteDisposition = 'replace' | 'create-new';

export interface VfsAdapter {
  /**
   * `declaredSizeBytes`, when given, is the logical size the backup
   * piece should report to `ls -l`/`du`/`stat` even though `data` may
   * be a much smaller (or empty) physical placeholder — real backup
   * pieces can be gigabytes, too large to actually buffer in memory.
   */
  writeFile(path: string, data: Uint8Array, declaredSizeBytes?: number, disposition?: WriteDisposition): Result<void, RmanError>;
  readFile(path:  string):                   Result<Uint8Array, RmanError>;
  fileExists(path: string):                  boolean;
  deleteFile(path: string):                  Result<void, RmanError>;
  availableBytes():                          number;
  ensureDirectory?(path: string):            Result<void, RmanError>;
  directoryExists?(path: string):            boolean;
  overwrittenRanges?(path: string):          readonly ByteRange[];
  setOverwrittenRanges?(path: string, ranges: readonly ByteRange[]): void;
  listFilesRecursively?(dir: string):        ReadonlyArray<string>;
}

/** Ce que `CONNECT TARGET user/pass@id` porte avant le `@`. */
export interface RmanCredentials {
  readonly username: string;
  readonly password: string;
  /** TARGET et AUXILIARY ouvrent une session SYSDBA ; CATALOG non. */
  readonly asSysdba: boolean;
}

export type ConnectTargetOutcome =
  | { readonly ok: true; readonly dbName: string; readonly dbId: number; readonly remote: boolean }
  | { readonly ok: false; readonly error: string };

export type ConnectPeerOutcome =
  | {
      readonly ok: true;
      readonly dbName: string;
      readonly dbId: number;
      readonly remote: boolean;
      readonly runSql: (statement: string) => SqlStatementOutcome;
      readonly querySql: (statement: string) => SqlQueryOutcome;
      readonly context: IRmanOracleContext;
    }
  | { readonly ok: false; readonly error: string };

export interface MountedControlFilePort {
  readonly origin: ControlFileOrigin;
  readonly behindDatafiles: boolean;
  records(): ControlFileRecords;
  adopt(image: Partial<ControlFileRecords>, keepsBackup: (setId: number) => boolean): void;
  takeImplicitCrosscheck(): boolean;
  databaseRecovered(): void;
  recordLogsLeftOnDisk(fromScn: number): readonly string[];
  recallBackup(handle: string, setId: number, pieceId: number): void;
}

export interface HostCommandOutcome {
  readonly output: string;
  readonly exitCode: number;
}

export interface ChannelSessionDescription {
  readonly module?: string;
  readonly clientInfo?: string | null;
}

export interface IRmanOracleContext {
  readonly dbId:    DbId;
  readonly dbName:  string;
  hostZoneName?(): string;
  hostNowMs?(): number;
  spendHostTime?(ms: number): void;
  readonly vfs:     VfsAdapter;
  runHostCommand?(command: string): HostCommandOutcome;
  getDatafiles():   ReadonlyArray<DatafileInfo>;
  getTempfiles?():  ReadonlyArray<TempfileInfo>;
  getSpfileParam(name: string): string | undefined;
  /** Optional: archivelog file paths the engine may delete after a
   *  `BACKUP ARCHIVELOG ALL DELETE INPUT`. Empty by default. */
  getArchivelogPaths?(): ReadonlyArray<string>;
  getArchivedLogs?(): ReadonlyArray<ArchivedLogRecord>;
  nameArchivedLogs?(keyed: ArchivedLogKeys): void;
  /** `CATALOG ARCHIVELOG` — fait connaitre au fichier de controle un
   *  journal qu'il n'avait pas enregistre. */
  catalogArchivedLog?(path: string): boolean;
  /** Optional: a virtual control-file path (used by BACKUP CURRENT CONTROLFILE). */
  getControlFilePath?(): string;
  getControlFilePaths?(): ReadonlyArray<string>;
  /** Optional: instance lifecycle state used to gate CONNECT/RESTORE/RECOVER. */
  getInstanceState?(): 'SHUTDOWN' | 'NOMOUNT' | 'MOUNT' | 'OPEN';
  isArchiveLogMode?(): boolean;
  archiveCurrentLog?(): boolean;
  /** Whether a datafile is offline (its own flag or its tablespace's): a restore of an online file under an open database is refused. */
  isDatafileOffline?(fileNo: number): boolean;
  isDatafileInBackupMode?(fileNo: number): boolean;
  isOpenReadOnly?(): boolean;
  standbyState?(): 'MOUNTED' | 'OPEN' | null;
  hasStandbyFor?(criterion: StandbyCriterion): boolean;
  /** Marks a datafile as restored from a backup older than the control file (needs media recovery) or recovered. */
  setDatafileCopyTag?(fileNo: number, tag: string): void;
  setDatafileNeedsRecovery?(fileNo: number, needsRecovery: boolean, restoredCheckpoint?: FrozenCheckpoint): void;
  getOnlineRedo?(): ReadonlyArray<OnlineRedoLog>;
  /**
   * Resolve a `user/pass@identifier` target through Oracle Net, opening
   * the same TCP connection `sqlplus` opens. Absent on contexts with no
   * device to dial from, in which case CONNECT stays local.
   */
  connectTarget?(identifier: string, credentials?: RmanCredentials): ConnectTargetOutcome;
  connectPeer?(identifier: string, credentials?: RmanCredentials): ConnectPeerOutcome;
  connectLocalPeer?(): IRmanOracleContext;
  disconnect?(): void;
  receiveDatafile?(file: ShippedDatabaseFile): Result<string, RmanError>;
  describeMountedDatabase?(): MountedDatabaseDescription | null;
  readServerFile?(path: string): Result<string, RmanError>;
  removeServerFile?(path: string): void;
  netServiceName?(): string | undefined;
  checkpointDatafiles?(): void;
  getCurrentScn?(): number;
  getCheckpointScn?(): number;
  getNormalCloseCheckpointScn?(): number | undefined;
  getDatafileFreeBytes?(): ReadonlyMap<number, number> | undefined;
  getDatafileSegmentBlocks?(): ReadonlyMap<number, SegmentBlocksByKind> | undefined;
  getDatafileChangedBytes?(incrementalStartScns: ReadonlyMap<number, number>): ReadonlyMap<number, number> | undefined;
  switchChangeTrackingBitmap?(): void;
  changeTrackingCovers?(parentCheckpointScn: number): boolean;
  restartChangeTracking?(): void;
  getCheckpointTime?(): Date;
  markIncompleteRecovery?(throughScn?: number): void;
  resetToIncarnation?(key: number): string | null;
  readSpfile?(): string | null;
  spfileInUse?(): string | null;
  defaultSpfilePath?(): string;
  startupWithoutParameterFile?(mode?: 'NOMOUNT' | 'MOUNT'): readonly string[];
  mountedControlFile?(): MountedControlFilePort | undefined;
  getFlashbackState?(): { readonly on: boolean; readonly oldestScn?: number; readonly oldestTimeMs?: number };
  recoveredToTheEnd?(): void;
  flashbackDatabase?(target: FlashbackTarget): string;
  getRestorePoints?(): ReadonlyArray<{ name: string; scn: number; time: Date; guarantee: boolean; preserved?: boolean }>;
  getIncarnations?(): ReadonlyArray<RegisteredIncarnation>;
  runSqlStatement?(statement: string): SqlStatementOutcome;
  querySqlStatement?(statement: string): SqlQueryOutcome;
  reportSqlStatement?(statement: string): SqlReportOutcome;
  describeObject?(objectName: string): DescribeOutcome;
  recordBackupPiece?(piece: RecordedBackupPiece): void;
  recordAggregateInput?(blocks: number, startedAt: number, updatedAt: number): void;
  recordBackupPieceDeleted?(handle: string): void;
  recordBackupPieceExpired?(handle: string, expired: boolean): void;
  attachRmanSession?(): number | null;
  detachRmanSession?(): void;
  openChannelSession?(): number | null;
  closeChannelSession?(sid: number): void;
  isChannelSessionOpen?(sid: number): boolean;
  describeChannelSession?(sid: number, description: ChannelSessionDescription): void;
  createRmanStatusRow?(row: Omit<RmanStatusRow, 'recid' | 'stamp'>): RmanStatusKey | null;
  updateRmanStatusRow?(row: RmanStatusRow): void;
  setRmanStatusRow?(key: RmanStatusKey | null): void;
  recordRmanOutput?(line: Omit<RmanOutputLine, 'recid' | 'stamp'>): void;
  expireRmanOutput?(keptDays: number): void;
  setRmanClientInfo?(info: string | null): void;
  recordAudit?(record: RmanAuditRecord): void;
  recordArchivedLogDeleted?(path: string): void;
  recordArchivedLogExpired?(path: string, expired: boolean): void;
  recordArchivedLogUnavailable?(path: string, unavailable: boolean): void;
  recordBlockCorruption?(fileNo: number, blocks: number, type: BlockCorruptionType, found?: { block?: number; seenByBackup?: boolean }): void;
  getBlockCorruptions?(): ReadonlyArray<KnownBlockCorruption>;
  getSegmentAt?(fileNo: number, block: number): SegmentOwnership | undefined;
  getSessionTracePath?(): string | undefined;
  recordBlockMediaRecovery?(): void;
  recordControlFileAutobackup?(handle: string): void;
  recordControlFileAutobackupFailure?(reason: readonly string[], byServer: boolean): void;
  recordMediaRecovery?(target: string, archivedPaths: readonly string[], onlineSequences: readonly number[], complete: boolean): void;
  getDatafilesRefusedAtOpen?(): ReadonlySet<number>;
  getFailureRegistry?(): FailureRegistry | undefined;
  clearBlockCorruption?(fileNo: number, block?: number): void;
  /** Fichiers touches par une ecriture NOLOGGING depuis leur derniere sauvegarde. */
  getUnrecoverableFiles?(): ReadonlyArray<{ fileNo: number; path: string }>;
  clearUnrecoverable?(tablespace: string): void;
  recordBackupCorruption?(entry: {
    setStamp: number; fileNo: number; block?: number; blocks: number;
    markedCorrupt: boolean; type: BlockCorruptionType; kind: 'BACKUPSET' | 'COPY';
  }): void;
  getRecoveryAreaUsedBytes?(): number;
}

export type SqlStatementOutcome =
  | { readonly ok: true;  readonly lines: readonly string[] }
  | { readonly ok: false; readonly error: string };

export type SqlReportOutcome =
  | { readonly ok: true;  readonly columns: readonly DataColumn[] | null }
  | { readonly ok: false; readonly error: string };

export type DescribeOutcome =
  | { readonly ok: true;  readonly described: DescribedObject }
  | { readonly ok: false; readonly error: string };

export type SqlQueryOutcome =
  | { readonly ok: true;  readonly columns: readonly string[]; readonly rows: ReadonlyArray<ReadonlyArray<unknown>> }
  | { readonly ok: false; readonly error: string };

export interface RecordedBackupPiece {
  readonly setId:       number;
  readonly pieceId:     number;
  readonly setCount?:   number;
  readonly pieceNo?:    number;
  readonly sectionBlocks?: number;
  readonly copyNo?:     number;
  readonly type:        'FULL' | 'INCREMENTAL' | 'ARCHIVELOG' | 'CONTROLFILE' | 'SPFILE';
  readonly handle:      string;
  readonly bytes:       number;
  readonly startedAt:   number;
  readonly completedAt: number;
  readonly tag?: string;
  readonly incrementalLevel?: 0 | 1 | null;
  readonly controlfileIncluded?: boolean;
  readonly controlfileCheckpointScn?: number;
  readonly spfileIncluded?: boolean;
  readonly datafiles?: ReadonlyArray<BackupDatafileRecord>;
  readonly archivedLogs?: ReadonlyArray<{ thread: number; sequence: number; firstScn: number; nextScn: number }>;
  readonly inputBytes?: number;
}
