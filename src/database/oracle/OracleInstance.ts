/**
 * OracleInstance — Simulates an Oracle database instance.
 *
 * Manages instance state (SHUTDOWN → NOMOUNT → MOUNT → OPEN),
 * background processes, SGA/PGA parameters, and redo log groups.
 */


import { ORACLE_CREATED_FILE_MODE } from './storage/OracleFileModes';
import type { UtlFileStatus } from './UtlFileEngine';
import { fileTextByteLength } from '@/crypto/encoding';
import { AlertLog } from './alert/AlertLog';
import { DdlLog } from './alert/DdlLog';
import { GlobalContextStore, type ContextValue } from './security/ApplicationContexts';
import { flattenRowStrings } from '../engine/storage/flattenRowStrings';
import { KNOWN_PARAMETER_NAMES } from './knownParameterNames';
import { oracleStampAt } from './time/RedoTimestamp';
import { archivedLogPath, defaultLogArchiveFormat, logArchiveFormatIsUnique } from './storage/ArchivedLogNaming';
import { ChangeTrackingFile } from './storage/ChangeTrackingFile';
import { omfChangeTrackingPath, omfDatafileCopyPath, omfFlashbackLogPath } from './storage/OracleManagedFiles';
import type { Errno } from '@/network/core/Errno';
import { parameterDefinition } from './parameterDefinitions';
import { AdvisorTasks } from './advisor/AdvisorTasks';
import { hostZoneOf, DEFAULT_HOST_CLOCK, hostAuditStamp, hostOffsetSpec, hostWallDate, type OracleHostClock, hostNowDate, hostNowMs, withHostClock } from './time/OracleHostClock';
import { wallTimestampOf } from './functions/dateSupport';
import { SysGuidSequence } from './identity/SysGuidSequence';
import { ORACLE_HOME_VERSION_LINE } from './commands/OracleRelease';
import { SYSLOG_LEVEL_PARAMETERS, SyslogLevel } from './security/audit/SyslogLevel';
import { OsAuditTrail, type OsAuditProcess } from './security/audit/OsAuditTrail';
import type { AuditKernelIdentity, AuditProcessIdentity } from './security/audit/OsAuditFile';
import type { OracleTimeZoneSpec } from './time/OracleTimeZone';

import type { RedoRecord, SegmentRedo } from './storage/RedoStream';
import type { SegmentPlacements } from './storage/SegmentRedo';
import type { UndoRecord } from './transaction/TransactionManager';
import type { OracleDatabaseConfig } from '../engine/types/DatabaseConfig';
import { corruptBlockLines, datafileFailure, lostDatafileLines, oracleFailure } from './OracleFailure';
import type { DamagedBlock } from './storage/DamagedBlocks';
import { blocksOfRows } from './storage/BlockModel';
import { TdeKeystore, type KeystoreConfiguration } from './security/TdeKeystore';
import { FailureRegistry, type FailureFinding } from './diagnostics/FailureRegistry';
import { defaultOracleConfig } from '../engine/types/DatabaseConfig';
import { BACKGROUND_PROCESS_DESCRIPTIONS, backgroundProcessCommand, oracleErrorCode, ORACLE_CONFIG, ORACLE_OS_USER, ORACLE_ERRORS, diagnosticHome, genericServerParameterFilePath, missingFileOsLines, oracleError, osErrorLines, parameterFilePath, sessionTraceFileName, TNS_ERRORS } from './OracleConfig';
import { BIG_INTEGER_PARAMETER, BOOLEAN_PARAMETER, bytesDisplay, effectiveParameterValues, parameterBytes } from './views/_params';
import { DEFAULT_BUFFER_CACHE, JAVA_POOL, LARGE_POOL, SGA_COMPONENTS, SHARED_IO_POOL, SHARED_POOL, STREAMS_POOL, SystemGlobalArea } from './memory/SystemGlobalArea';
import { MountedControlFile } from './storage/MountedControlFile';
import { inconsistentControlFiles, latestControlFileVersion, type ControlFileCopy, type ControlFileRecords } from './storage/ControlFileImage';
import type { SavedInstanceRecords } from './persistence/SavedInstanceRecords';
import { parseRedoStream, renderRedoStream } from './storage/RedoStream';
import { declaredBytesOfImage, REDO_BLOCK_SIZE, redoBlocksHolding, redoBlocksOfFile } from './storage/OracleFileSize';
import type { RecoveryRunner } from './commands/RecoveryRunner';
import { derivedSessions } from './staticParameters';
import { ALL_INSTANCES, PARAMETERS_THE_INSTANCE_WRITES_FROM_MEMORY, ServerParameterFile, databaseCreationParameterFile, isInstanceTunedParameter, parameterFileTimestamp, parameterItems, renderMemoryParameterFile, type MemoryParameterLine } from './ServerParameterFile';
import { OracleError } from '../engine/types/DatabaseError';
import { ListenerControl } from './listener/ListenerControl';
import { DEFAULT_LISTENER, LISTENER_PARAMETER_FILE, sameListener, type ListenerParameterFile } from './listener/ListenerConfiguration';
import { readConnectAddresses } from '@/network/oracle-net/wire/ConnectDescriptor';
import { DetachedProcessPort, type OsProcessPort } from './process/OsProcessPort';
import { type IEventBus } from '@/events/EventBus';
import { BusHolder } from '@/events/BusHolder';
import type { OracleArchiveLogCreatedPayload, RedoLogSwitchClosedLog } from './events';
import {
  OracleSignalStore,
  makeReadonlyOracleObservables,
  type OracleObservables,
} from './observables';
import { OracleSignalRefreshActor } from './actors/OracleSignalRefreshActor';
import { OracleRuntimeState, type RuntimeArchivedLogRecord } from './views/OracleRuntimeState';
import { OracleRuntimeStateActor } from './actors/OracleRuntimeStateActor';
import { SchedulerSweepActor } from './actors/SchedulerSweepActor';
import { AsmManager } from './asm/AsmManager';
import { AuditJournal } from './security/audit/AuditJournal';
import { SecurityAuditActor } from './security/audit/SecurityAuditActor';
import { NetworkAclManager } from './security/NetworkAclManager';
import { DataRedactionManager } from './security/DataRedactionManager';
import { IndexUsageMonitor } from './metadata/IndexUsageMonitor';
import { TypeRegistry } from './metadata/TypeRegistry';
import { UserActivityTracker } from './security/audit/UserActivityTracker';
import { SystemTriggerRegistry } from './triggers/SystemTriggerRegistry';
import type { IPAddress } from '@/network/core/types';
import { WaitEventEngine } from './wait/WaitEventEngine';
import { ResourceManager } from './resource/ResourceManager';
import { AwrSnapshotManager } from './awr/AwrSnapshotManager';
import { PlanCache } from './plan/PlanCache';
import { StatisticsManager } from './statistics/StatisticsManager';
import { MultitenantManager } from './multitenant/PluggableDatabase';
import { DataGuardConfiguration, type ProtectionMode } from './dataguard/DataGuardConfiguration';
import { readArchiveDestinations, type ArchiveDestination } from './dataguard/ArchiveDestination';
import { STANDBY_CRITERIA, contactApplied, dataGuardMembers, type StandbyCriterion, type ReceivedRedo, type ShippedLogBranch, type StandbyContact, type StandbyStatusRequest, type TransportState } from './dataguard/StandbyContact';
import { DataGuardJournal, archivingSpan } from './dataguard/DataGuardJournal';
import type { SynchronousRedoPort, CommitSynchronization } from './dataguard/SynchronousRedoPort';
import { ReplicationManager } from './replication/Replication';
import { FLASHBACK_LOG_BYTES, FlashbackLogs, type DiscardedFlashbackLogs, type FlashbackLogEntry, type FlashbackLogFile, type RestorePoint } from './storage/FlashbackLogs';
import { IncarnationLineage } from './storage/IncarnationLineage';
import { FlashbackArchiveManager } from './flashback/FlashbackArchive';
import { ResultCacheManager } from './resultcache/ResultCache';
import { InMemoryManager } from './resultcache/InMemoryManager';
import { LockManager } from './lock/LockManager';
import { LockActor } from './lock/LockActor';
import type { FrozenCheckpoint, OracleStorage } from './OracleStorage';
import { BufferCache } from './storage/BufferCache';
import { EMPTY_RMAN_CONFIGURATION, type RmanConfigurationSection } from './storage/RmanConfigurationSection';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { BACKGROUND_SERVICE, DatabaseServiceRegistry, ROOT_CONTAINER_ID, USERS_SERVICE, type DatabaseService } from './services/DatabaseServiceRegistry';

export interface DatabaseIncarnation {
  key: number;
  resetScn: number;
  resetTime: Date;
  status: 'CURRENT' | 'PARENT' | 'ORPHAN';
  priorKey: number;
}

function databaseIdOf(seed: string): number {
  let hash = 0x811c9dc5;
  for (const character of seed) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return 1_000_000_000 + (hash % 3_000_000_000);
}

export interface OnlineLogGroupFiles {
  readonly group: number;
  readonly members: readonly string[];
  readonly sizeBytes: number;
}

export interface DuplicatedControlFile {
  readonly databaseName: string;
  readonly identity: DatabaseIdentity;
  readonly redoGroups: readonly OnlineLogGroupFiles[];
  readonly becomesNewDatabase: boolean;
}

export interface ControlFileCreation {
  readonly databaseName: string;
  readonly resetlogs: boolean;
  readonly archiveLogMode: boolean;
  readonly redoGroups: readonly OnlineLogGroupFiles[];
}

export interface DatabaseIdentity {
  readonly name?: string;
  readonly dbid: number;
  readonly scn: number;
  readonly incarnations: readonly DatabaseIncarnation[];
  readonly archiveLogMode?: boolean;
  readonly forceLogging?: boolean;
  readonly changeTracking?: { readonly path: string; readonly sizeBytes: number };
}

export interface OnlineRedoLog {
  readonly sequence: number;
  readonly firstScn: number;
  readonly nextScn: number;
  readonly members: ReadonlyArray<string>;
  readonly records: ReadonlyArray<RedoRecord>;
}

export interface OpenableDatafile {
  readonly fileNo: number;
  readonly path: string;
  readonly offline?: boolean;
  readonly needsRecovery?: boolean;
  readonly inOnlineBackup?: boolean;
  readonly restoredCheckpointScn?: number;
  readonly readOnly?: boolean;
  readonly tablespace?: string;
}

export type InstanceState = 'SHUTDOWN' | 'NOMOUNT' | 'MOUNT' | 'OPEN';

const CHANGE_TRACKING_WRITER = 'CTWR';
const RECOVERY_WRITER = 'RVWR';
const BROKER_MONITOR = 'DMON';
const BROKER_INSTANCE_SLAVE = 'INSV';
const BROKER_RESOURCE_GUARD = 'RSM0';
const BROKER_NET_SLAVES = ['NSV0', 'NSV1'];
const FAST_START_FAILOVER_PINGER = 'FSFP';
const BROKER_CONFIGURATION_FILES = [['dg_broker_config_file1', 'dr1'], ['dg_broker_config_file2', 'dr2']] as const;
const brokerConfigurationFile = (prefix: string, uniqueName: string): string => `${ORACLE_CONFIG.DBS_DIR}/${prefix}${uniqueName}.dat`;

function changeTrackingCreationFailure(path: string, errno: Errno): string {
  const cause = errno === 'EEXIST' ? [ORACLE_ERRORS.ORA_27038] : [ORACLE_ERRORS.ORA_27040, ...osErrorLines(errno, 1)];
  return [ORACLE_ERRORS.ORA_19751, oracleError(ORACLE_ERRORS.ORA_19750, path), ...cause].join('\n');
}

export interface OracleHostIdentity {
  readonly hostName: string;
  readonly address: IPAddress | null;
  readonly kernel: AuditKernelIdentity | null;
}

const UNKNOWN_KERNEL: AuditKernelIdentity = { sysname: 'Linux', release: '', version: '', machine: 'x86_64' };

const FIRST_ORACLE_PID = 2;

export const IDLE_INSTANCE_ORACLE_PID = 0;

const LOOPBACK_HOST: OracleHostIdentity = { hostName: 'localhost', address: null, kernel: null };

export interface BackgroundProcess {
  name: string;
  pid: number;
  readonly sid: number;
  orapid: number;
  description: string;
}

export interface OracleProcessEntry {
  readonly orapid: number;
  readonly spid: number | null;
  readonly pname: string | null;
  readonly program: string;
  readonly osUser: string | null;
  readonly background: boolean;
  readonly description: string | null;
}

export interface ServerProcess {
  pid: number;
  orapid: number;
  sessionSid: number;
  serial: number;
  username: string;
  osUser: string;
  local: boolean;
  traceIdentifier?: string;
}

export interface RedoLogGroup {
  group: number;
  status: 'CURRENT' | 'ACTIVE' | 'INACTIVE' | 'UNUSED';
  members: string[];
  sizeBytes: number;
  sequence: number;
  firstScn?: number;
  firstTime?: number;
  nextScn?: number;
  nextTime?: number;
}

export type FlashbackTarget =
  | { readonly kind: 'SCN' | 'TIMESTAMP'; readonly value: number; readonly before: boolean }
  | { readonly kind: 'RESTORE_POINT'; readonly name: string; readonly before: boolean }
  | { readonly kind: 'RESETLOGS' };

export type RemovedTablespace = { readonly name: string; readonly type: 'PERMANENT' | 'TEMPORARY' | 'UNDO'; readonly datafiles: string[] };

export type RestorePointOptions = {
  readonly guarantee: boolean;
  readonly preserve?: boolean;
  readonly asOf?: { readonly kind: 'SCN' | 'TIMESTAMP'; readonly value: number };
};

export interface StandbyLogGroup {
  group: number;
  thread: number;
  members: string[];
  bytes: number;
  dbid: string | null;
  sequence: number;
  used: number;
  archived: 'YES' | 'NO';
  status: 'UNASSIGNED' | 'ACTIVE';
}

interface ScnMoment { readonly scn: number; readonly timeMs: number }

const SCN_TIME_PRECISION_MS = 3_000;
const SCN_TIMELINE_LENGTH = 4_096;
const INITIAL_SCN = 1_000_000;

const RMAN_DUMMY_DATABASE = 'DUMMY';
const RMAN_DUMMY_SGA_TARGET = '1G';

export interface StartupOptions {
  readonly force?: boolean;
  readonly restrict?: boolean;
  readonly pfile?: string;
  readonly withoutParameterFile?: boolean;
}

const RELATIVE_FILE_STRIDE = 4194304;

export interface CorruptBlockRead {
  readonly file: { readonly fileNo: number; readonly path: string };
  readonly damage: DamagedBlock;
  readonly processId: number;
  readonly segment: { readonly owner: string; readonly name: string; readonly kind: 'Table' | 'Index'; readonly objectId: number; readonly tablespace: string; readonly tablespaceNo: number };
}

const AUTOBACKUP_WARNING = [
  '********************  WARNING **************************',
  'The errors during server control file autobackup are not',
  'fatal, as it is attempted after sucessful completion of',
  'the command. However, it is recomended to take an RMAN',
  'control file backup as soon as possible because the',
  'autobackup failed with the following error:',
];
const STARTUP_MOUNT = 'ALTER DATABASE   MOUNT';
const STARTUP_OPEN = 'ALTER DATABASE OPEN';
const SHUTDOWN_CLOSE = 'ALTER DATABASE CLOSE NORMAL';
const SHUTDOWN_DISMOUNT = 'ALTER DATABASE DISMOUNT';

export type ServerProgramOutcome = { readonly stdout: string; readonly stderr: string } | { readonly errno: Errno };
export type ServerProgramRunner = (argv: readonly [path: string, ...args: string[]], directory: string, environment: Readonly<Record<string, string>>) => ServerProgramOutcome;

export class OracleInstance {
  readonly config: OracleDatabaseConfig;
  private _state: InstanceState = 'SHUTDOWN';
  private _startupTime: Date | null = null;
  private _backgroundProcesses: BackgroundProcess[] = [];
  private _redoLogGroups: RedoLogGroup[] = [];
  private _currentRedoGroup: number = 1;
  private _redoSequence: number = 1;
  private readonly _alertLog = new AlertLog(() => this._hostClock);
  private readonly ddlLog = new DdlLog(() => this._hostClock);
  private _parameters: Map<string, string> = new Map();
  private _archiveLogMode: boolean;
  private _osProcesses: OsProcessPort = new DetachedProcessPort();

  setOsProcessPort(port: OsProcessPort): void {
    this._osProcesses = port;
  }

  private spawnBackgroundProcess(name: string, sid: number, orapid = this.freeOraclePid()): BackgroundProcess {
    return { name, sid, pid: this.spawnBackgroundOsProcess(name), orapid, description: BACKGROUND_PROCESS_DESCRIPTIONS[name] };
  }

  private spawnBackgroundOsProcess(name: string): number {
    const command = backgroundProcessCommand(name, this.config.sid);
    const pid = this._osProcesses.spawn(command);
    this._osProcesses.name(pid, command.toLowerCase());
    return pid;
  }

  private spawnServerOsProcess(local: boolean): number {
    const pid = this._osProcesses.spawn(this.serverProcessCommand(local));
    this._osProcesses.name(pid, `oracle_${pid}_${this.config.sid.toLowerCase()}`);
    return pid;
  }

  private takenOraclePids(): Set<number> {
    return new Set([...this._backgroundProcesses, ...this._serverProcesses.values()].map(process => process.orapid));
  }

  private freeOraclePid(): number {
    const taken = this.takenOraclePids();
    let orapid = FIRST_ORACLE_PID;
    while (taken.has(orapid)) orapid += 1;
    return orapid;
  }

  private freeOraclePidFromTop(): number {
    const taken = this.takenOraclePids();
    let orapid = this.highestOraclePid();
    while (taken.has(orapid)) orapid -= 1;
    return orapid;
  }

  private freeBackgroundSidFromTop(): number {
    const taken = new Set(this._backgroundProcesses.map(process => process.sid));
    let sid = Number(this.getParameter('sessions') ?? this.config.maxSessions);
    while (taken.has(sid)) sid -= 1;
    return sid;
  }

  highestOraclePid(): number {
    return Number(this.getParameter('processes') ?? 300) - 1;
  }

  /**
   * Background processes whose death is fatal to the instance. Killing any
   * of them from the OS terminates the whole instance — equivalent to a
   * SHUTDOWN ABORT — exactly as real Oracle does when PMON/SMON/LGWR/DBWn/
   * CKPT die. Every other background process (RECO/MMON/MMNL/ARCn/…) is
   * non-fatal: PMON simply restarts it under a fresh pid.
   */
  private static readonly CRITICAL_BG_PROCESSES: ReadonlySet<string> = new Set([
    'PMON', 'SMON', 'DBW0', 'LGWR', 'CKPT',
  ]);

  /** ORA error each critical background process raises when it dies, used
   *  in the alert-log "terminating the instance due to error N" banner. */
  private static readonly BG_TERMINATION_ERROR: Readonly<Record<string, number>> = {
    PMON: 472, SMON: 474, LGWR: 470, DBW0: 471, CKPT: 469,
  };

  // ── Database identity & SCN ──────────────────────────────────────
  /** DBID — computed once per database like CREATE DATABASE does (lazy
   *  so the deviceId injected after construction participates, giving
   *  every device a distinct, stable identifier). */
  private _dbid: number | null = null;
  private _databaseName: string | null = null;
  private _awaitsNewDbId = false;

  get databaseName(): string { return this._databaseName ?? this.config.sid; }

  private controlFileCopies(): ControlFileCopy[] {
    return this.getControlFilePaths().map((path) => ({ path, text: this.readDeviceFile(path) }));
  }

  get controlFileSequence(): number {
    return latestControlFileVersion(this.controlFileCopies());
  }

  private controlFileVersionMismatch(): string | null {
    const found = inconsistentControlFiles(this.controlFileCopies());
    return found === null ? null
      : oracleError(ORACLE_ERRORS.ORA_00214, found.newer.path, String(found.newer.version), found.older.path, String(found.older.version));
  }

  private controlFileRefusal(): string | null {
    return this.controlFileVersionMismatch() ?? this.databaseNameMismatch();
  }

  private databaseNameMismatch(): string | null {
    const wanted = (this.getParameter('db_name') ?? this.databaseName).toUpperCase();
    return wanted === this.databaseName.toUpperCase() ? null : oracleError(ORACLE_ERRORS.ORA_01103, this.databaseName.toUpperCase(), wanted);
  }

  adoptDuplicatedDatabase(source: DuplicatedControlFile): void {
    this._databaseName = source.databaseName;
    this.adoptIdentity(source.identity);
    this._currentScn = source.identity.scn;
    this._checkpointScn = source.identity.scn;
    this._changeBaselineScn = source.identity.scn;
    this._awaitsNewDbId = source.becomesNewDatabase;
    this.replaceOnlineLogs(source.redoGroups);
    this.forgetControlFileRecords();
    this._crashed = false;
    this._resetlogsRequired = false;
    this._recoveredThroughScn = undefined;
    this._receivedDatafileScns.clear();
    this._standbyScn = null;
    this._appliedRedoScn = 0;
    this._appliedSequence = 0;
    this._endOfRedo = 'NONE';
    this._activated = false;
  }

  recreateControlFile(creation: ControlFileCreation): void {
    this.atHostTime(() => {
      const current = this.getCurrentIncarnation();
      this._databaseName = creation.databaseName;
      if (this._awaitsNewDbId) {
        this._dbid = databaseIdOf(`${this._deviceId}:${creation.databaseName}:${this._hostClock.nowMs()}`);
        this._awaitsNewDbId = false;
      }
      this._archiveLogMode = creation.archiveLogMode;
      this._incarnations = [{ ...current, key: 1, priorKey: 0, status: 'CURRENT' }];
      if (creation.resetlogs) this.replaceOnlineLogs(creation.redoGroups);
      this.forgetControlFileRecords();
      this._resetlogsRequired = creation.resetlogs;
      this._recoveredThroughScn = undefined;
      this.controlFile.created();
      this.getBus().publish({ topic: 'oracle.controlfile.created', payload: this.ref() });
      this.transitionTo('MOUNT');
    });
  }

  private replaceOnlineLogs(groups: readonly OnlineLogGroupFiles[]): void {
    this._redoLogGroups = groups.map((group) => ({ group: group.group, members: [...group.members], sizeBytes: group.sizeBytes, status: 'UNUSED', sequence: 0 }));
    this._redoSequence = 1;
    this._currentRedoGroup = Math.min(...groups.map((group) => group.group));
    this._redoBuffer = [];
    this._archivedThroughScn = this._currentScn;
  }

  private forgetControlFileRecords(): void {
    const runtime = this.getRuntimeState();
    for (const records of [runtime.archivedLogs, runtime.logHistory, runtime.backups, runtime.backupCorruptions, runtime.rmanStatus]) records.splice(0, records.length);
  }

  withDictionaryOpen(work: () => void): void {
    const state = this._state;
    this._state = 'OPEN';
    try { work(); } finally { this._state = state; }
  }
  /** System Change Number — one monotonic stream per database. Every
   *  commit advances it; checkpoints stamp the current value into the
   *  datafile headers (V$DATAFILE / V$DATAFILE_HEADER agree by design). */
  private _currentScn = INITIAL_SCN;
  private _resetlogsRequired = false;
  private _recoveredThroughScn: number | undefined;
  private _incarnations: DatabaseIncarnation[] = [{ key: 1, resetScn: 1, resetTime: hostNowDate(), status: 'CURRENT', priorKey: 0 }];
  private _checkpointScn = 1_000_000;
  private _normalCloseCheckpointScn: number | undefined;
  private _checkpointTime = hostNowDate();

  // ── Reactive (Phase 7) ───────────────────────────────────────────
  /** Bus override; an instance with no host publishes on its own. */
  private _bus: IEventBus | null = null;
  private readonly _ownBus = new BusHolder();
  /** deviceId scoping the events emitted by this instance. */
  private _deviceId: string = 'default';
  /** Reactive signal store + read-only view exposed to UI consumers. */
  private readonly _signalStore = new OracleSignalStore();
  readonly observables: OracleObservables = makeReadonlyOracleObservables(this._signalStore);
  /** Refresh actor bridging oracle.* events → signal store. (Re-)attached
   *  whenever the bus or deviceId changes. */
  private _refreshActor: OracleSignalRefreshActor | null = null;
  /** Runtime state feeding the dynamic V$/GV$ views, maintained by an
   *  event-driven actor. Exposed via `getRuntimeState()` so the catalog
   *  can hand it to view files at query time. */
  private readonly _runtimeState = new OracleRuntimeState();
  private _runtimeStateActor: OracleRuntimeStateActor | null = null;
  /** Real ASM machinery — empty by default; CREATE DISKGROUP populates it. */
  readonly asm: AsmManager = new AsmManager();
  /** Security audit journal — fed by the SecurityAuditActor on bus events.
   *  Surfaces forensic data through the DBA_* security views. Shares the
   *  instance SCN stream so DDL/DML history SCNs are coherent with
   *  V$DATABASE.CURRENT_SCN instead of running a private counter. */
  private readonly _auditJournal = new AuditJournal(undefined, () => this.advanceScn());
  private _securityAuditActor: SecurityAuditActor | null = null;
  private _userActivity: UserActivityTracker | null = null;
  /** Database-level event-trigger catalogue + executor. */
  readonly systemTriggers = new SystemTriggerRegistry();
  private _instanceEventListener: ((event: 'STARTUP' | 'SHUTDOWN') => void) | null = null;

  private _crashed = false;
  private _abortListener: (() => void) | null = null;

  get needsCrashRecovery(): boolean { return this._crashed; }

  onAbort(listener: () => void): void { this._abortListener = listener; }

  onInstanceEvent(listener: (event: 'STARTUP' | 'SHUTDOWN') => void): void { this._instanceEventListener = listener; }
  /** Wait-event engine — feeds V$SESSION_EVENT / V$SYSTEM_EVENT / V$EVENT_HISTOGRAM. */
  private _waitEngine: WaitEventEngine | null = null;
  /** Resource Manager — plans, consumer groups, mappings, directives. */
  readonly resourceManager = new ResourceManager();
  readonly advisorTasks = new AdvisorTasks(() => hostWallDate(this._hostClock));
  /** AWR snapshot manager — DBA_HIST_SNAPSHOT and friends. */
  readonly awrManager = new AwrSnapshotManager(this);
  /** SQL plan cache — feeds V$SQL_PLAN. Populated by the executor.
   *  Sized generously so a fresh database with demo schemas does not
   *  evict every plan before user activity starts. */
  readonly planCache = new PlanCache(2000);
  readonly multitenant = new MultitenantManager();
  readonly databaseServices = new DatabaseServiceRegistry(() => hostNowDate());
  readonly dataGuard = new DataGuardConfiguration();
  readonly replication = new ReplicationManager();
  readonly flashbackArchive = new FlashbackArchiveManager();
  readonly resultCache = new ResultCacheManager();
  readonly bufferCache = new BufferCache();
  readonly sga = new SystemGlobalArea();
  readonly globalContexts = new GlobalContextStore();
  readonly inMemory = new InMemoryManager();
  readonly lockManager = new LockManager();
  private _lockActor: LockActor | null = null;
  readonly indexValidations = new Map<number, import('./statistics/IndexValidation').IndexValidation>();
  statistics: StatisticsManager | null = null;
  scheduler: import('./scheduler/SchedulerManager').SchedulerManager | null = null;
  private _schedulerSweepActor: SchedulerSweepActor | null = null;
  attachScheduler(s: import('./scheduler/SchedulerManager').SchedulerManager): void {
    this.scheduler = s;
    this._schedulerSweepActor?.stop();
    this._schedulerSweepActor = null;
    if (this._state === 'OPEN') this.ensureSchedulerSweep();
  }
  attachStatistics(storage: OracleStorage): StatisticsManager {
    if (!this.statistics) this.statistics = new StatisticsManager(storage);
    return this.statistics;
  }
  /** Network ACL administration (DBMS_NETWORK_ACL_ADMIN). */
  readonly networkAcls = new NetworkAclManager();
  /** Data Redaction policies (DBMS_REDACT). */
  readonly redaction = new DataRedactionManager();
  /** Oracle object-type catalogue (DBA_TYPES / DBA_TYPE_ATTRS / DBA_COLL_TYPES). */
  readonly types = new TypeRegistry();
  /** External-table catalogue (DBA_EXTERNAL_TABLES / DBA_EXTERNAL_LOCATIONS). */
  /** Index usage monitor (ALTER INDEX … MONITORING USAGE) — attached
   *  to storage by OracleDatabase once it's available. The reference
   *  to storage is captured so we can rebuild the monitor whenever
   *  the bus or deviceId changes. */
  private _indexUsage: IndexUsageMonitor | null = null;
  private _indexUsageStorage: OracleStorage | null = null;
  attachIndexUsageMonitor(storage: OracleStorage): IndexUsageMonitor {
    this._indexUsageStorage = storage;
    if (this._indexUsage) this._indexUsage.stop();
    this._indexUsage = new IndexUsageMonitor(this.getBus(), this._deviceId, storage);
    this._indexUsage.start();
    return this._indexUsage;
  }
  getIndexUsageMonitor(): IndexUsageMonitor | null { return this._indexUsage; }

  constructor(config?: Partial<OracleDatabaseConfig>) {
    this.config = { ...defaultOracleConfig(), ...config };
    this._archiveLogMode = this.config.archiveLogMode;
    this.resourceManager.bindPlanParameter(() => this.getParameter('resource_manager_plan') ?? '');
    this.initParameters();
    this.initRedoLogs();
    this.defineInstanceServices();
    this.reattachRefreshActor();
  }

  /** Inject (or replace) the bus this instance publishes to. */
  setEventBus(bus: IEventBus | null): void {
    this._bus = bus;
    this.reattachRefreshActor();
    for (const rebind of this._busRebinders) rebind(this.getBus());
  }

  private readonly _busRebinders: Array<(bus: IEventBus) => void> = [];

  onBusChanged(rebind: (bus: IEventBus) => void): void {
    this._busRebinders.push(rebind);
    rebind(this.getBus());
  }

  private _liveSessionProvider: (() => Array<{
    sid: number; serial: number; username: string;
    listContextEntries(): ContextValue[];
    module: string | null; action: string | null;
    clientInfo: string | null; clientIdentifier: string | null;
    containerId: number;
    service: string;
    auditSessionId: number;
    transport: 'beq' | 'tcp';
    authenticationType: string;
    clientCharacterSet: string;
    networkServices: { readonly encryption: string | null; readonly integrity: string | null } | null;
    networkProtocol: string | null;
    sqlTrace: import('./session/SqlTrace').SqlTraceSettings | null;
    userenv(attribute: string): string | number | null;
  }>) | null = null;
  setLiveSessionProvider(fn: NonNullable<typeof this._liveSessionProvider>): void {
    this._liveSessionProvider = fn;
  }
  getLiveSessions(): ReturnType<NonNullable<typeof this._liveSessionProvider>> {
    return this._liveSessionProvider?.() ?? [];
  }
  /** Set the deviceId scoping all `oracle.*` events from this instance. */
  setDeviceId(deviceId: string): void {
    this._deviceId = deviceId;
    this.reattachRefreshActor();
  }

  /**
   * Host-filesystem reader injected by the layer that owns the device
   * (terminal wiring). Lets SQL like CREATE SPFILE FROM PFILE read
   * init.ora files from the device VFS without the database layer
   * importing network/Equipment (dependency inversion).
   */
  private _deviceFileReader: ((path: string) => string | null) | null = null;
  setDeviceFileReader(fn: (path: string) => string | null): void {
    this._deviceFileReader = fn;
  }
  /** Read a file from the host device VFS, or null when unavailable. */
  readDeviceFile(path: string): string | null {
    return this._deviceFileReader?.(path) ?? null;
  }
  hasDeviceFilesystem(): boolean {
    return this._deviceFileReader !== null;
  }

  /**
   * Host-filesystem writer / remover, injected by the same wiring as the
   * reader. They let UTL_FILE (and any future server-side file producer)
   * materialise files on the device VFS so the OS shell sees exactly what
   * PL/SQL wrote — without the database layer importing network/Equipment.
   */
  private _deviceFileWriter: ((path: string, content: string, mode?: number) => boolean | Errno) | null = null;
  setDeviceFileWriter(fn: (path: string, content: string, mode?: number) => boolean | Errno): void {
    this._deviceFileWriter = fn;
  }
  /** Write (create/overwrite) a file on the host device VFS. */
  writeDeviceFile(path: string, content: string, mode?: number): boolean {
    return this.createDeviceFile(path, content, mode) === null;
  }

  createDeviceFile(path: string, content: string, mode?: number): Errno | null {
    const outcome = this._deviceFileWriter?.(path, content, mode) ?? false;
    if (outcome === true) return null;
    return outcome === false ? 'ENOENT' : outcome;
  }

  private _deviceFileRemover: ((path: string) => boolean) | null = null;
  setDeviceFileRemover(fn: (path: string) => boolean): void {
    this._deviceFileRemover = fn;
  }
  /** Remove a file from the host device VFS. */
  removeDeviceFile(path: string): boolean {
    return this._deviceFileRemover?.(path) ?? false;
  }

  private _deviceFileStatus: ((path: string) => UtlFileStatus | null) | null = null;

  setDeviceFileStatus(fn: (path: string) => UtlFileStatus | null): void {
    this._deviceFileStatus = fn;
  }

  deviceFileStatus(path: string): UtlFileStatus {
    const known = this._deviceFileStatus?.(path);
    if (known) return known;
    const content = this.readDeviceFile(path);
    return content === null ? { kind: 'absent', size: 0 } : { kind: 'regular', size: fileTextByteLength(content) };
  }

  private _serverProgramRunner: ServerProgramRunner | null = null;
  setServerProgramRunner(run: ServerProgramRunner): void {
    this._serverProgramRunner = run;
  }

  runServerProgram(...argv: readonly [path: string, ...args: string[]]): ServerProgramOutcome {
    const { SID, HOME, BASE } = ORACLE_CONFIG;
    const environment = { HOME: '/home/oracle', LOGNAME: 'oracle', USER: 'oracle', ORACLE_BASE: BASE, ORACLE_HOME: HOME, ORACLE_SID: SID, PATH: '' };
    return this._serverProgramRunner?.(argv, `${HOME}/dbs`, environment) ?? { errno: 'ENOENT' };
  }

  private _osCommandRunner: ((cmd: string) => { output: string; exitCode: number } | null) | null = null;
  setOsCommandRunner(fn: (cmd: string) => { output: string; exitCode: number } | null): void {
    this._osCommandRunner = fn;
  }
  /** Run an OS command on the host (DBMS_SCHEDULER EXECUTABLE jobs). */
  runOsCommand(cmd: string): { output: string; exitCode: number } | null {
    return this._osCommandRunner?.(cmd) ?? null;
  }

  /**
   * Datafile enumeration injected by OracleDatabase (the instance does
   * not own the storage layer). Combined with the existence probe, it
   * lets the open-time header check verify each datafile still exists
   * on the host filesystem — like DBWR identifying/locking the files
   * when the database opens.
   */
  private _datafileLister: (() => OpenableDatafile[]) | null = null;
  setDatafileLister(fn: () => OpenableDatafile[]): void {
    this._datafileLister = fn;
  }

  private _hostClock: OracleHostClock = DEFAULT_HOST_CLOCK;
  private _databaseTimeZone: OracleTimeZoneSpec | null = null;

  setHostClock(clock: OracleHostClock): void {
    this._hostClock = clock;
  }

  private _hostIdentity: () => OracleHostIdentity = () => LOOPBACK_HOST;

  setHostIdentity(identity: () => OracleHostIdentity): void {
    this._hostIdentity = identity;
  }

  private _hostResolver: (name: string) => IPAddress | null = () => null;

  setHostResolver(resolver: (name: string) => IPAddress | null): void {
    this._hostResolver = resolver;
  }

  hostName(): string {
    return this._hostIdentity().hostName;
  }

  readonly keystore = new TdeKeystore({
    read: (path) => this.readDeviceFile(path),
    write: (path, content, mode) => this.createDeviceFile(path, content, mode) === null,
    makeDirectory: (path) => this._deviceDirectoryMaker?.(path) ?? true,
    now: () => hostNowDate(),
    configuration: () => this.keystoreConfiguration(),
  });

  private keystoreConfiguration(): KeystoreConfiguration {
    const root = String(this.getParameter('wallet_root') ?? '');
    const managed = /KEYSTORE_CONFIGURATION\s*=\s*FILE/i.test(String(this.getParameter('tde_configuration') ?? ''));
    if (root !== '') return { directory: `${root}/tde`, displayed: managed ? `${root}/tde/` : '', managed };
    const written = /^\s*ENCRYPTION_WALLET_LOCATION\s*=[\s\S]*?DIRECTORY\s*=\s*([^)\s]+)\s*\)/im.exec(this.readDeviceFile(`${ORACLE_CONFIG.HOME}/network/admin/sqlnet.ora`) ?? '');
    const directory = written?.[1] ?? `${ORACLE_CONFIG.BASE}/admin/${this.config.sid}/wallet`;
    return { directory, displayed: directory, managed: false };
  }

  readonly osAuditTrail = new OsAuditTrail({
    directory: () => String(this.getParameter('audit_file_dest') ?? ORACLE_CONFIG.AUDIT_DIR),
    identity: process => this.auditProcessIdentity(process),
    wallNow: () => hostWallDate(this.hostClock()),
    append: (path, text, created) => this.getBus().publish({
      topic: 'oracle.audit.os-file-appended',
      payload: { ...this.ref(), path, text, created, timestamp: hostNowDate() },
    }),
    stamp: () => hostAuditStamp(this.hostClock()),
    parameter: name => this.getParameter(name),
    sendToSyslog: (level, ident, spid, message) => this.getBus().publish({
      topic: 'oracle.audit.syslog-sent',
      payload: { ...this.ref(), level: level.toString(), ident, spid, message },
    }),
  });

  identifiesDatabase(): boolean {
    return this._state === 'MOUNT' || this._state === 'OPEN';
  }

  private auditProcessIdentity(process: OsAuditProcess): AuditProcessIdentity {
    return {
      instanceName: this.config.sid,
      versionBanner: this.getVersionBanner(),
      oracleHome: ORACLE_CONFIG.HOME,
      nodeName: this.hostName(),
      kernel: this._hostIdentity().kernel ?? UNKNOWN_KERNEL,
      redoThread: process.beforeMount !== true && this.identifiesDatabase() ? 1 : null,
      orapid: process.orapid,
      spid: process.spid,
      image: process.image,
    };
  }

  auditProcessOf(sessionSid: number): OsAuditProcess | null {
    const server = this._serverProcesses.get(sessionSid);
    if (server === undefined) return null;
    const image = server.orapid === IDLE_INSTANCE_ORACLE_PID ? '' : this.serverProcessProgram(server);
    return { spid: server.pid, orapid: server.orapid, image };
  }

  withTransientServerProcess(local: boolean, run: (process: OsAuditProcess) => void): void {
    const spid = this.spawnServerOsProcess(local);
    const orapid = this._state === 'SHUTDOWN' ? IDLE_INSTANCE_ORACLE_PID : this.freeOraclePid();
    const image = orapid === IDLE_INSTANCE_ORACLE_PID ? '' : this.serverProcessProgram({ local });
    try {
      run({ spid, orapid, image });
    } finally {
      this._osProcesses.reap(spid);
      this.osAuditTrail.close(spid);
    }
  }

  hostAddress(): string {
    return this._hostIdentity().address?.toString() ?? '127.0.0.1';
  }

  private atHostTime<T>(run: () => T): T {
    return withHostClock(this._hostClock, run);
  }

  private _recoveryAreaReclaimProbe: (() => number) | null = null;

  setRecoveryAreaReclaimProbe(probe: (() => number) | null): void {
    this._recoveryAreaReclaimProbe = probe;
  }

  recoveryAreaReclaimableBytes(): number {
    return this._recoveryAreaReclaimProbe?.() ?? 0;
  }

  private _rmanConfigurationSource: (() => RmanConfigurationSection) | null = null;

  setRmanConfigurationSource(source: (() => RmanConfigurationSection) | null): void {
    this._rmanConfigurationSource = source;
  }

  rmanConfiguration(): RmanConfigurationSection {
    return this._rmanConfigurationSource?.() ?? EMPTY_RMAN_CONFIGURATION;
  }

  hostClock(): OracleHostClock {
    return this._hostClock;
  }

  private _pendingDatabaseTimeZone: OracleTimeZoneSpec | null = null;

  requestDatabaseTimeZone(spec: OracleTimeZoneSpec): void {
    this._pendingDatabaseTimeZone = spec;
  }

  get timeZone(): OracleTimeZoneSpec {
    this._databaseTimeZone ??= hostOffsetSpec(this._hostClock);
    return this._databaseTimeZone;
  }

  private _hostFileProbe: ((path: string) => boolean | null) | null = null;
  setHostFileProbe(fn: (path: string) => boolean | null): void {
    this._hostFileProbe = fn;
  }

  /**
   * Datafiles missing from the host filesystem. A file deleted while
   * the instance is up does NOT affect a running database (the OS
   * keeps the open inode, as on a real host); the check only runs at
   * OPEN time.
   */
  private missingDatafiles(): { fileNo: number; path: string }[] {
    if (!this._datafileLister || !this._hostFileProbe) return [];
    const missing: { fileNo: number; path: string }[] = [];
    for (const df of this._datafileLister()) {
      const exists = this._hostFileProbe(df.path);
      if (exists === null) return []; // no host filesystem — nothing to check
      if (!exists) missing.push(df);
    }
    return missing;
  }

  readonly failures = new FailureRegistry();

  private _failureFinder: (() => readonly FailureFinding[]) | null = null;
  setFailureFinder(finder: () => readonly FailureFinding[]): void { this._failureFinder = finder; }

  observedFailures(): FailureRegistry {
    this.failures.observe(this._failureFinder?.() ?? [], this._hostClock.nowMs());
    return this.failures;
  }
  private _datafilesRefusedAtOpen: ReadonlySet<number> = new Set();

  get datafilesRefusedAtOpen(): ReadonlySet<number> { return this._datafilesRefusedAtOpen; }

  private _datafileSettler: ((scn: number) => void) | null = null;
  setDatafileSettler(settler: (scn: number) => void): void { this._datafileSettler = settler; }

  private reachedTheEndOfRedo(file: OpenableDatafile): boolean {
    return this.controlFile.origin === 'BACKUP' && !this.controlFile.recoveryDue && this._recoveredThroughScn !== undefined && file.restoredCheckpointScn === this._recoveredThroughScn;
  }

  private datafileObstacleToOpen(resetlogs = false): OracleError | null {
    const datafiles = this._datafileLister?.() ?? [];
    const systemOffline = datafiles.find((file) => file.tablespace === 'SYSTEM' && file.offline === true);
    if (systemOffline !== undefined) return datafileFailure(ORACLE_ERRORS.ORA_01147, systemOffline);
    const required = datafiles.filter((file) => file.offline !== true);
    const missingPaths = new Set(this.missingDatafiles().map((file) => file.path));
    const missing = required.find((file) => missingPaths.has(file.path));
    if (missing !== undefined) {
      this.logAlert(`Errors in file dbw0 trace: ${oracleError(ORACLE_ERRORS.ORA_01157, missing.fileNo).split(' - ')[0]}`);
      return datafileFailure(ORACLE_ERRORS.ORA_01157, missing);
    }
    const staleFiles = required.filter((file) => file.needsRecovery === true && !(this.flashedBack && file.restoredCheckpointScn === this._flashedBackToScn) && !(resetlogs && this.reachedTheEndOfRedo(file)));
    this._datafilesRefusedAtOpen = new Set(staleFiles.map((file) => file.fileNo));
    const stale = staleFiles[0];
    return stale === undefined ? null : datafileFailure(stale.inOnlineBackup === true ? ORACLE_ERRORS.ORA_10873 : ORACLE_ERRORS.ORA_01113, stale);
  }

  private _damagedBlockProbe: ((path: string) => readonly DamagedBlock[]) | null = null;
  setDamagedBlockProbe(probe: (path: string) => readonly DamagedBlock[]): void { this._damagedBlockProbe = probe; }

  damagedBlocksOf(path: string): readonly DamagedBlock[] { return this._damagedBlockProbe?.(path) ?? []; }

  sessionTracePath(processId: number): string {
    return `${ORACLE_CONFIG.DIAG_TRACE}/${sessionTraceFileName(this.config.sid, processId, this.getServerProcessByPid(processId)?.traceIdentifier)}`;
  }

  identifyTraceFile(sessionSid: number, identifier: string): void {
    const process = this._serverProcesses.get(sessionSid);
    if (process !== undefined) process.traceIdentifier = identifier;
  }

  reportCorruptBlock(read: CorruptBlockRead): void {
    const { file, damage, segment } = read;
    const known = this.getRuntimeState().blockCorruptions.some((entry) => entry.fileNo === file.fileNo && entry.block === damage.block);
    const address = file.fileNo * RELATIVE_FILE_STRIDE + damage.block;
    const place = `(file ${file.fileNo}, block ${damage.block})`;
    const trace = this.sessionTracePath(read.processId);
    const now = new Date(this._hostClock.nowMs());
    const two = (value: number): string => String(value).padStart(2, '0');
    this.logAlertEvent([
      `Hex dump of ${place} in trace file ${trace}`,
      `Reading datafile '${file.path}' for corrupt data at rdba: 0x${address.toString(16).padStart(8, '0')} ${place}`,
      `Reread ${place} found same corrupt data (no logical check)`,
    ].join('\n'));
    this.logAlertEvent([
      'Corrupt Block Found',
      `         TIME STAMP (GMT) = ${two(now.getUTCMonth() + 1)}/${two(now.getUTCDate())}/${now.getUTCFullYear()} ${two(now.getUTCHours())}:${two(now.getUTCMinutes())}:${two(now.getUTCSeconds())}`,
      `         CONT = 0, TSN = ${segment.tablespaceNo}, TSNAME = ${segment.tablespace}`,
      `         RFN = ${file.fileNo}, BLK = ${damage.block}, RDBA = ${address}`,
      `         OBJN = ${segment.objectId}, OBJD = ${segment.objectId}, OBJECT = ${segment.name}, SUBOBJECT = `,
      `         SEGMENT OWNER = ${segment.owner}, SEGMENT TYPE = ${segment.kind} Segment`,
      `Errors in file ${trace}:`, ...corruptBlockLines(file, damage.block),
    ].join('\n'));
    if (known) return;
    this.getBus().publish({ topic: 'oracle.block-corruption.found', payload: { ...this.ref(), fileNo: file.fileNo, block: damage.block, blocks: 1, type: damage.type } });
    this.logAlertEvent('Checker run found 1 new persistent data failures');
  }

  private _recoveryRunner: RecoveryRunner | null = null;
  setRecoveryRunner(runner: RecoveryRunner | null): void { this._recoveryRunner = runner; }
  runMediaRecovery(rmanStatement: string): string[] { return this._recoveryRunner?.recover(rmanStatement) ?? [ORACLE_ERRORS.ORA_01034]; }

  hostFileBytes(path: string): number | null {
    const content = this._deviceFileReader?.(path) ?? null;
    return content === null ? null : (declaredBytesOfImage(content) ?? content.length);
  }

  hostFileIsMissing(path: string): boolean { return this._hostFileProbe?.(path) === false; }

  datafilesLostAtCheckpoint(): OpenableDatafile[] {
    if (this._state !== 'OPEN') return [];
    return (this._datafileLister?.() ?? []).filter((file) => file.offline !== true && file.readOnly !== true && this.hostFileIsMissing(file.path));
  }

  terminateOnMediaFailure(file: OpenableDatafile): void {
    const writer = this._backgroundProcesses.find((process) => process.name === 'CKPT');
    this.logAlertEvent([
      `Errors in file ${ORACLE_CONFIG.DIAG_TRACE}/${this.config.sid}_ckpt_${writer?.pid ?? 0}.trc:`, ORACLE_ERRORS.ORA_63999, ...lostDatafileLines(file),
    ].join('\n'));
    this.logAlertEvent('USER (ospid: ): terminating the instance due to ORA error ');
    this.shutdown('ABORT');
    this.logAlertEvent(`Instance terminated by USER, pid = ${writer?.pid ?? 0}`);
  }

  creationPoint(): FrozenCheckpoint {
    return { scn: this._currentScn, timeMs: this._hostClock.nowMs() };
  }

  reportRecreatedTempfile(number: number, path: string): void {
    const fileNo = Number(this.getParameter('db_files') ?? 200) + number;
    const lost = [oracleError(ORACLE_ERRORS.ORA_01157, fileNo), oracleError(ORACLE_ERRORS.ORA_01110, fileNo, path)];
    const writer = this._backgroundProcesses.find((process) => process.name === 'DBW0');
    this.logAlertEvent([
      `Errors in file ${ORACLE_CONFIG.DIAG_TRACE}/${this.config.sid}_dbw0_${writer?.pid ?? 0}.trc:`, ...lost, ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7),
    ].join('\n'));
    this.logAlertEvent([oracleError(ORACLE_ERRORS.ORA_01186, fileNo), ...lost].join('\n'));
    this.logAlertEvent(`File ${fileNo} not verified due to error ORA-01157`);
    this.logAlertEvent(`Re-creating tempfile ${path}`);
  }

  terminate(): void {
    this.shutdown('IMMEDIATE');
    if (this._state !== 'SHUTDOWN') this.shutdown('ABORT');
  }

  datafileIsMissing(path: string): boolean {
    return this.missingDatafiles().some((file) => file.path === path);
  }

  getControlFilePaths(): string[] {
    return (this.getParameter('control_files') ?? '')
      .split(',')
      .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
      .filter(Boolean);
  }

  private logControlFileNotIdentified(path: string): void {
    this.logAlert([ORACLE_ERRORS.ORA_00210, oracleError(ORACLE_ERRORS.ORA_00202, path), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7)].join('\n'));
  }

  private controlFileLostWhileMounted(): string[] | null {
    if (this._state !== 'OPEN' && this._state !== 'MOUNT') return null;
    const lost = this.missingControlFiles()[0];
    return lost === undefined ? null : [ORACLE_ERRORS.ORA_00210, oracleError(ORACLE_ERRORS.ORA_00202, lost), ORACLE_ERRORS.ORA_27041, ...missingFileOsLines(3)];
  }

  private missingControlFiles(): string[] {
    if (!this._hostFileProbe) return [];
    const missing: string[] = [];
    for (const path of this.getControlFilePaths()) {
      const exists = this._hostFileProbe(path);
      if (exists === null) return []; // no host filesystem — nothing to check
      if (!exists) missing.push(path);
    }
    return missing;
  }

  // ── DBID / SCN accessors ──────────────────────────────────────────

  /**
   * Database identifier, as shown by V$DATABASE.DBID and RMAN's
   * `connected to target database: X (DBID=n)`. Real Oracle derives it
   * from the database name and creation timestamp at CREATE DATABASE
   * time; the simulator hashes deviceId+SID so every device gets a
   * distinct but reproducible DBID.
   */
  /**
   * `V$DATABASE.ACTIVATION#` — l'identifiant d'incarnation, que `%a`
   * substitue dans un nom de piece RMAN. Il est DERIVE du DBID plutot
   * que tire au hasard : cette base n'a qu'une incarnation (pas de
   * RESETLOGS), donc une valeur qui changerait d'un appel a l'autre
   * ferait mentir `%a` et `V$DATABASE` l'un envers l'autre.
   */
  getActivationId(): number {
    return this.getDbId() % 1_000_000_000;
  }

  getDbId(): number {
    if (this._dbid === null) {
      this._dbid = databaseIdOf(`${this._deviceId}:${this.config.sid}`);
    }
    return this._dbid;
  }

  /** Current SCN (V$DATABASE.CURRENT_SCN). */
  getCurrentScn(): number { return this._currentScn; }
  getInitialScn(): number { return INITIAL_SCN; }

  scnForQuery(): number { return this._state === 'OPEN' && this.databaseRole === 'PRIMARY' ? this.advanceScn() : this._currentScn; }

  /** Advance the SCN (commits, checkpoints) and return the new value. */
  advanceScn(delta: number = 1): number {
    this._currentScn += delta;
    return this._currentScn;
  }

  /** SCN stamped into every datafile header at the last checkpoint. */
  getCheckpointScn(): number { return this._checkpointScn; }

  private _redoBuffer: RedoRecord[] = [];
  private _scnTimeline: ScnMoment[] = [];
  private _changeBaselineScn = INITIAL_SCN;
  private readonly _lastChangeScn = new Map<string, number>();

  private noteScnMoment(scn: number, timeMs: number): void {
    const last = this._scnTimeline[this._scnTimeline.length - 1];
    if (last !== undefined && timeMs - last.timeMs < SCN_TIME_PRECISION_MS) return;
    this._scnTimeline.push({ scn, timeMs });
    if (this._scnTimeline.length > SCN_TIMELINE_LENGTH) this._scnTimeline.shift();
  }

  private scnMoments(): ScnMoment[] {
    const now = { scn: this._currentScn, timeMs: this._hostClock.nowMs() };
    return [...this._scnTimeline, now].filter(moment => moment.scn <= this._currentScn).sort((a, b) => a.scn - b.scn || a.timeMs - b.timeMs);
  }

  scnAt(timeMs: number): number | null {
    return this.scnMoments().filter(moment => moment.timeMs <= timeMs).at(-1)?.scn ?? null;
  }

  timeOfScn(scn: number): number | null {
    if (scn > this._currentScn) return null;
    const moments = this.scnMoments();
    return scn < moments[0].scn ? null : moments.find(moment => moment.scn >= scn)?.timeMs ?? null;
  }

  lastChangeScn(schema: string, table: string): number {
    return Math.min(this._currentScn, this._lastChangeScn.get(`${schema}.${table}`) ?? this._changeBaselineScn);
  }

  appendRedo(changes: readonly UndoRecord[], scn: number, written: readonly (UndoRecord | SegmentRedo)[] = changes): void {
    const atMs = this._hostClock.nowMs();
    this.noteScnMoment(scn, atMs);
    for (const change of changes) {
      this._lastChangeScn.set(`${change.schema}.${change.table}`, scn);
      for (const row of change.kind === 'update' ? [change.before, change.after] : [change.row]) flattenRowStrings(row);
    }
    for (const change of written) this._redoBuffer.push({ ...change, scn, atMs });
  }

  private _loggedSegments: SegmentPlacements | null = null;

  exchangeLoggedSegments(now: SegmentPlacements): SegmentPlacements {
    const before = this._loggedSegments ?? now;
    this._loggedSegments = now;
    return before;
  }

  appendSegmentRedo(changes: readonly SegmentRedo[]): void {
    if (changes.length === 0) return;
    const scn = this.advanceScn();
    const atMs = this._hostClock.nowMs();
    for (const change of changes) this._redoBuffer.push({ ...change, scn, atMs });
  }

  /**
   * Une ecriture dans un tablespace NOLOGGING ne laisse pas de redo :
   * elle laisse une TRACE, que V$NONLOGGED_BLOCK rend et que
   * REPORT UNRECOVERABLE lit. C'est tout l'objet de ces deux vues.
   */
  /**
   * `CATALOG ARCHIVELOG` : le journal existe depuis longtemps sur le
   * disque, c'est son ENREGISTREMENT dans le fichier de controle qui
   * naît maintenant — d'ou le meme evenement que le switch.
   */
  catalogArchivedLog(
    path: string, sequence: number, scn: number,
    origin: 'CATALOG' | 'RFS' = 'CATALOG',
    shipped: Pick<OracleArchiveLogCreatedPayload, 'firstScn' | 'firstTime' | 'nextTime' | 'creator'> = {},
  ): void {
    const known = this.controlFile.recallLog(path);
    this.getBus().publish({
      topic: 'oracle.archive-log.created',
      payload: {
        ...this.ref(), sequence, path, scn, redo: [], origin, resetlogsId: this.getResetlogsId(), ...(origin === 'CATALOG' && this._databaseRole === 'PHYSICAL STANDBY' ? { creator: 'SRMN' } : shipped),
        ...(known === undefined ? {} : { scn: known.nextScn, resetlogsId: known.resetlogsId, firstScn: known.firstScn, firstTime: known.firstTime, nextTime: known.nextTime }),
      },
    });
    this.measureArchivedLog(path);
  }

  /**
   * RFS — ce que la standby fait du journal que le primaire lui a
   * expedie : elle l'ecrit sur SON disque (par l'adaptateur qui ecoute
   * cet evenement) et l'enregistre dans SON fichier de controle.
   */
  private readonly _transportState = new Map<number, TransportState>();

  /** Ce que V$ARCHIVE_DEST rapporte d'une destination : le RESULTAT, pas la declaration. */
  getTransportState(destId: number): TransportState | undefined {
    return this._transportState.get(destId);
  }

  private _controlfileCorrupt = false;
  private _dictionaryCorrupt = false;

  get controlfileCorrupt(): boolean { return this._controlfileCorrupt; }
  get dictionaryCorrupt(): boolean { return this._dictionaryCorrupt; }

  setCorruption(controlfile: boolean, dictionary: boolean): void {
    this._controlfileCorrupt = controlfile;
    this._dictionaryCorrupt = dictionary;
  }

  private _logfileInaccessible = false;

  get logfileInaccessible(): boolean { return this._logfileInaccessible; }

  setLogfileInaccessible(failed: boolean): void { this._logfileInaccessible = failed; }

  private _datafileWriteError = false;

  get datafileWriteError(): boolean { return this._datafileWriteError; }

  setDatafileWriteError(failed: boolean): void { this._datafileWriteError = failed; }

  private _archiverStuck = false;

  get archiverStuck(): boolean { return this._archiverStuck; }

  setArchiverStuck(stuck: boolean): void { this._archiverStuck = stuck; }

  private _unshippedSince = new Map<number, number>();

  noteUnshippedRedo(destId: number, nowMs: number): void {
    if (!this._unshippedSince.has(destId)) this._unshippedSince.set(destId, nowMs);
  }

  transportLagSeconds(destId: number, nowMs: number): number {
    const since = this._unshippedSince.get(destId);
    return since === undefined ? 0 : Math.max(0, Math.floor((nowMs - since) / 1000));
  }

  recordTransportSuccess(destination: ArchiveDestination, log: { readonly path: string; readonly sequence: number }, creator: string, contact: StandbyContact | null): void {
    const { destId } = destination;
    const standbyName = destination.dbUniqueName ?? destination.target;
    this._unshippedSince.delete(destId);
    this._transportState.set(destId, { status: 'VALID', error: null, sequence: log.sequence, contact });
    this.dataGuard.noteTransport(standbyName, log.sequence);
    this.logAlert(`LNS: Standby redo logfile shipped to ${standbyName} sequence ${log.sequence}`);
    this.getBus().publish({ topic: 'oracle.archive-log.shipped', payload: { ...this.ref(), destId, service: destination.target, creator, path: log.path } });
  }

  recordStandbyContact(destId: number, contact: StandbyContact): void {
    const known = this._transportState.get(destId);
    this._transportState.set(destId, { status: 'VALID', error: null, sequence: known?.sequence ?? 0, contact });
  }

  get dbUniqueName(): string { return (this.getParameter('db_unique_name') ?? this.config.sid).toUpperCase(); }

  standbyStatusRequest(): StandbyStatusRequest {
    return { fromDbUniqueName: this.dbUniqueName, configuration: dataGuardMembers(this.getParameter('log_archive_config')) };
  }

  standbyDestinations(): ArchiveDestination[] {
    return readArchiveDestinations(this.getAllParameters()).filter((destination) => destination.kind === 'SERVICE'
      && (destination.validRole === 'ALL_ROLES' || (destination.validRole === 'PRIMARY_ROLE') === (this._databaseRole === 'PRIMARY')));
  }

  redoMissingFrom(contact: StandbyContact): RuntimeArchivedLogRecord[] {
    const reached = contact.receivedThroughScn;
    if (reached === null || contact.dbid !== this.getDbId()) return [];
    const lineage = new IncarnationLineage(this);
    return this.getRuntimeState().archivedLogs
      .filter((log) => !log.deleted && log.nextScn > reached && lineage.ceilingOf(this.incarnationOfResetlogsId(log.resetlogsId).key) !== null)
      .sort((left, right) => left.nextScn - right.nextScn);
  }

  branchOf(resetlogsId: number): ShippedLogBranch {
    const { resetScn, resetTime } = this.incarnationOfResetlogsId(resetlogsId);
    return { dbid: this.getDbId(), resetScn, resetTimeMs: resetTime.getTime() };
  }

  mayReopen({ destId, reopenSeconds }: ArchiveDestination): boolean {
    const failedAt = this._transportState.get(destId)?.failedAtMs;
    return failedAt === undefined || this._hostClock.nowMs() - failedAt >= reopenSeconds * 1000;
  }

  private askStandbys(destinations: readonly ArchiveDestination[]): void {
    for (const { destId, state } of destinations) {
      if (state === 'ENABLE') this.getBus().publish({ topic: 'oracle.dataguard.standby-contact-requested', payload: { ...this.ref(), destId } });
    }
  }

  recordSynchronousTransportSuccess(destId: number): void {
    this._unshippedSince.delete(destId);
    const connu = this._transportState.get(destId);
    this._transportState.set(destId, { status: 'VALID', error: null, sequence: connu?.sequence ?? 0, contact: connu?.contact ?? null });
  }

  private _synchronousRedoPort: SynchronousRedoPort | null = null;
  private _resynchronizing = false;

  setSynchronousRedoPort(port: SynchronousRedoPort | null): void { this._synchronousRedoPort = port; }

  get protectionMode(): ProtectionMode { return this.dataGuard.protectionMode; }

  private synchronousDestinations() {
    return readArchiveDestinations(this.getAllParameters())
      .filter((d) => d.kind === 'SERVICE' && d.state === 'ENABLE' && d.transport === 'SYNC');
  }

  get protectionLevel(): string {
    if (this._databaseRole !== 'PRIMARY') return 'UNPROTECTED';
    const mode = this.dataGuard.protectionMode;
    if (mode === 'MAXIMUM PERFORMANCE') return mode;
    if (this.synchronousDestinations().length === 0) return 'UNPROTECTED';
    return this._resynchronizing ? 'RESYNCHRONIZATION' : mode;
  }

  setProtectionMode(mode: ProtectionMode): string {
    if (this._databaseRole !== 'PRIMARY') return 'ORA-16009: invalid redo transport destination';
    if (mode !== 'MAXIMUM PERFORMANCE') {
      if (this.synchronousDestinations().length === 0) {
        return 'ORA-16072: a minimum of one standby database destination is required';
      }
      if (mode === 'MAXIMUM PROTECTION' && this._state === 'OPEN') {
        return 'ORA-01126: database must be mounted in this instance and not open in any instance';
      }
    }
    this.dataGuard.setProtectionMode(mode);
    this.logAlert(`Protection mode set to ${mode}`);
    return 'Database altered.';
  }

  commitRedoSynchronously(changes: readonly RedoRecord[], scn: number): CommitSynchronization {
    const port = this._synchronousRedoPort;
    if (port === null || this._databaseRole !== 'PRIMARY' || changes.length === 0) return 'NONE';
    const answer = port.writeCommit(changes, scn);
    if (answer.destinations === 0) return 'NONE';
    if (answer.acknowledged > 0) {
      this._resynchronizing = false;
      return 'OK';
    }
    if (this.dataGuard.protectionMode === 'MAXIMUM PROTECTION') {
      this.logAlert('LGWR: Primary database is in MAXIMUM PROTECTION mode');
      this.logAlert(`LGWR: Log write to the standby failed (${answer.error ?? 'no acknowledgement'}); instance terminated`);
      this.shutdown('ABORT');
      return 'ABORTED';
    }
    this._resynchronizing = true;
    this.logAlert(`LGWR: Standby unreachable (${answer.error ?? 'no acknowledgement'}); redo transport continues asynchronously (${this.dataGuard.protectionMode})`);
    return 'DEGRADED';
  }

  recordTransportFailure(destId: number, error: string): void {
    const connu = this._transportState.get(destId);
    this._transportState.set(destId, {
      status: 'ERROR', error, sequence: connu?.sequence ?? 0, contact: connu?.contact ?? null, failedAtMs: this._hostClock.nowMs(),
    });
    const code = oracleErrorCode(error);
    this.dataGuardJournal.note({ facility: 'Log Transport Services', severity: 'Error', destId, errorCode: code, atMs: this._hostClock.nowMs(), text: `Error ${code} received logging on to the standby` });
    this.logAlert(`Error ${error} received during archiving to LOG_ARCHIVE_DEST_${destId}`);
  }

  private _databaseRole: 'PRIMARY' | 'PHYSICAL STANDBY' = 'PRIMARY';

  get databaseRole(): 'PRIMARY' | 'PHYSICAL STANDBY' { return this._databaseRole; }

  /**
   * SWITCHOVER_STATUS de V$DATABASE : ce que l'operateur interroge
   * AVANT de basculer.
   */
  get switchoverStatus(): string {
    if (this._databaseRole === 'PHYSICAL STANDBY') {
      return { NONE: 'NOT ALLOWED', RECEIVED: 'RECOVERY NEEDED', APPLIED: 'TO PRIMARY' }[this._endOfRedo];
    }
    if (this._state !== 'OPEN') return 'NOT ALLOWED';
    const reached = this.standbyDestinations().filter(({ state }) => state === 'ENABLE').flatMap(({ destId }) => this._transportState.get(destId) ?? []);
    if (reached.length === 0) return 'NOT ALLOWED';
    return reached.some(({ status }) => status === 'VALID') ? 'TO STANDBY' : 'FAILED DESTINATION';
  }

  setDatabaseRole(role: 'PRIMARY' | 'PHYSICAL STANDBY'): void {
    if (this._databaseRole === role) return;
    this._databaseRole = role;
    this.dataGuard.primaryRole = role;
    this.logAlert(`Database role changed to ${role}`);
  }

  private _managedRecovery = false;
  private _openReadOnly = false;
  private _appliedSequence = 0;
  private _endOfRedo: 'NONE' | 'RECEIVED' | 'APPLIED' = 'NONE';
  private _standbyScn: number | null = null;
  private _receivedDatafileScns = new Map<number, number>();
  private _becamePrimaryScn = 0;
  private _activated = false;
  readonly dataGuardJournal = new DataGuardJournal();

  get becamePrimaryScn(): number { return this._becamePrimaryScn; }
  get standbyScn(): number | null { return this._standbyScn; }
  private _appliedRedoScn = 0;
  get appliedRedoScn(): number { return this._appliedRedoScn; }

  noteStandbyDatafile(fileNo: number, scn: number | undefined): void {
    if (this._databaseRole !== 'PHYSICAL STANDBY' || scn === undefined) return;
    this._receivedDatafileScns.set(fileNo, scn);
    this._standbyScn = Math.min(...this._receivedDatafileScns.values());
  }

  logIsApplied(log: { readonly sequence: number; readonly nextScn: number }): boolean {
    if (this._databaseRole === 'PRIMARY') return log.nextScn <= this._becamePrimaryScn;
    return this._standbyScn === null ? log.sequence <= this._appliedSequence : log.nextScn <= this._standbyScn;
  }

  standbysConcerned(criterion: StandbyCriterion): ArchiveDestination[] {
    return this.standbyDestinations().filter(({ binding }) => criterion.includes(' ALL ') || binding === 'MANDATORY');
  }

  logDeliveryUnmet(log: RuntimeArchivedLogRecord): StandbyCriterion[] {
    const shipped = this.getRuntimeState().shippedLogs;
    const delivered = (criterion: StandbyCriterion, destId: number): boolean => criterion.startsWith('APPLIED')
      ? contactApplied(this._transportState.get(destId)?.contact ?? null, log)
      : shipped.some((sent) => sent.destId === destId && sent.sequence === log.sequence && sent.resetlogsId === log.resetlogsId);
    return STANDBY_CRITERIA.filter((criterion) => (criterion.startsWith('APPLIED') && this._databaseRole === 'PHYSICAL STANDBY' && !this.logIsApplied(log))
      || !this.standbysConcerned(criterion).every(({ destId }) => delivered(criterion, destId)));
  }

  standbyContact(): StandbyContact {
    return {
      dbid: this.getDbId(), openMode: this._state === 'OPEN' ? 'OPEN_READ-ONLY' : 'MOUNTED-STANDBY', recovering: this._managedRecovery,
      appliedSequence: this._appliedSequence, recoveredThroughScn: this._standbyScn,
      receivedThroughScn: this.receivedRedo()?.reached ?? null, standbyLogs: this._standbyLogs.length,
    };
  }

  private receivedRedo(): { readonly reached: number; readonly sequence: number; readonly beyond: readonly RuntimeArchivedLogRecord[] } | null {
    if (this._standbyScn === null) return null;
    let reached = this._standbyScn;
    let sequence = this._appliedSequence;
    const waiting = this.getRuntimeState().archivedLogs.filter((log) => log.registrar === 'RFS' && log.nextScn > reached).sort((left, right) => left.nextScn - right.nextScn);
    const beyond = waiting.filter((log) => {
      if (log.sequence !== 1 && log.firstScn > reached) return true;
      reached = Math.max(reached, log.nextScn);
      sequence = log.sequence;
      return false;
    });
    return { reached, sequence, beyond };
  }

  archiveGap(): { readonly low: number; readonly high: number } | null {
    const received = this._databaseRole === 'PHYSICAL STANDBY' ? this.receivedRedo() : null;
    const next = received?.beyond[0];
    if (received === null || next === undefined) return null;
    return { low: received.sequence === 0 ? next.sequence - 1 : received.sequence + 1, high: next.sequence - 1 };
  }

  redoFollowsOn(log: { readonly sequence: number; readonly firstScn?: number }): boolean {
    return this._standbyScn === null || log.firstScn === undefined || log.sequence === 1 || log.firstScn <= this._standbyScn;
  }

  get createdAt(): Date { return new Date(this.getRuntimeState().startedAt); }

  get openReadOnly(): boolean { return this._openReadOnly && this._state === 'OPEN'; }

  applyLagSeconds(): number | null {
    if (!this._managedRecovery && this._appliedSequence === 0) return null;
    const behind = this.getRuntimeState().archivedLogs.find((log) => log.registrar === 'RFS' && !this.logIsApplied(log));
    return behind === undefined ? 0 : Math.max(1, Math.floor((this._hostClock.nowMs() - behind.firstTime) / 1000));
  }

  get managedRecoveryActive(): boolean { return this._managedRecovery; }
  get appliedSequence(): number { return this._appliedSequence; }

  /**
   * MRP — le processus qui, sur une standby, applique ce que le RFS a
   * ecrit. Il ne decide rien lui-meme : il publie, et l'adaptateur qui
   * tient le disque rejoue les journaux recus.
   */
  startManagedRecovery(): string {
    if (this._state !== 'MOUNT' && this._state !== 'OPEN') {
      return ORACLE_ERRORS.ORA_01034;
    }
    if (this._databaseRole !== 'PHYSICAL STANDBY') return ORACLE_ERRORS.ORA_01665;
    if (this._managedRecovery) return ORACLE_ERRORS.ORA_01153;
    this._managedRecovery = true;
    if (this._endOfRedo === 'RECEIVED') this._endOfRedo = 'APPLIED';
    this.noteApplyService('Attempt to start background Managed Standby Recovery process');
    this.noteApplyService('Background Managed Standby Recovery process started');
    this.logAlert('MRP0 started with pid=30, OS id=0');
    this.getBus().publish({
      topic: 'oracle.standby.managed-recovery-changed',
      payload: { ...this.ref(), active: true },
    });
    return 'Database altered.';
  }

  private noteApplyService(text: string): void {
    this.dataGuardJournal.note({ facility: 'Log Apply Services', atMs: this._hostClock.nowMs(), text });
  }

  stopManagedRecovery(): string {
    if (!this._managedRecovery) return ORACLE_ERRORS.ORA_16136;
    this._managedRecovery = false;
    this.logAlert('MRP0: Background Media Recovery cancelled');
    this.getBus().publish({
      topic: 'oracle.standby.managed-recovery-changed',
      payload: { ...this.ref(), active: false },
    });
    return 'Database altered.';
  }

  /**
   * SWITCHOVER — le primaire demande a la standby de prendre le role,
   * puis prend le sien. L'ordre part SUR LE FIL : l'instance publie,
   * l'adaptateur qui tient la machine compose et attend la reponse.
   */
  requestSwitchover(target: string): string {
    if (this._databaseRole !== 'PRIMARY') {
      return 'ORA-16416: Switchover target is not synchronized';
    }
    const obstacle = this.switchoverObstacle(target);
    if (obstacle !== null) return obstacle;
    this.switchLogfile();
    if (this.switchoverTarget(target)?.status !== 'VALID') return ORACLE_ERRORS.ORA_16466;
    let verdict = 'ORA-16664: unable to receive the result from a member';
    this.getBus().publish({
      topic: 'oracle.dataguard.switchover-requested',
      payload: {
        ...this.ref(),
        target: target.toUpperCase(),
        accept: (issue: string) => { verdict = issue; },
      },
    });
    if (verdict === 'Database altered.') {
      const last = this.getRuntimeState().archivedLogs.at(-1);
      this._appliedSequence = last?.sequence ?? 0;
      this._standbyScn = last?.nextScn ?? this._currentScn;
      this._endOfRedo = 'RECEIVED';
      if (last !== undefined) last.endOfRedo = true;
      this.setDatabaseRole('PHYSICAL STANDBY');
      this.logAlert(`Switchover: Complete - Database shutdown required, role is now PHYSICAL STANDBY`);
      this.shutdown('IMMEDIATE');
    }
    return verdict;
  }

  private switchoverTarget(target: string): TransportState | undefined {
    const destination = this.standbyDestinations().find(({ dbUniqueName, target: service }) => (dbUniqueName ?? service).toUpperCase() === target.toUpperCase());
    return destination === undefined ? undefined : this._transportState.get(destination.destId);
  }

  private switchoverObstacle(target: string): string | null {
    this.askStandbys(this.standbyDestinations());
    const reached = this.switchoverTarget(target);
    if (reached?.status !== 'VALID' || reached.contact === null) return ORACLE_ERRORS.ORA_16466;
    return reached.contact.recovering ? null : ORACLE_ERRORS.ORA_16470;
  }

  verifySwitchover(target: string): string {
    const obstacle = this._databaseRole === 'PRIMARY' ? this.switchoverObstacle(target) : ORACLE_ERRORS.ORA_16466;
    if (obstacle !== null) return obstacle;
    if ((this.switchoverTarget(target)?.contact?.standbyLogs ?? 0) > 0) return 'Database altered.';
    this.logAlert('SWITCHOVER VERIFY WARNING: no standby redo logfiles configured. Standby redo logfiles are recommended configuration for physical standby database.');
    return ORACLE_ERRORS.ORA_16475;
  }

  setBrokerCommandPort(port: (command: string) => string): void {
    this._brokerCommandPort = port;
  }

  requestBrokerCommand(command: string): string {
    return this._brokerCommandPort?.(command) ?? '';
  }

  /**
   * FAILOVER — la standby prend le role SANS demander a l'ancien
   * primaire, qui est presume perdu. C'est la difference avec un
   * switchover : aucun aller-retour, et le redo non recu est perdu.
   */
  failover(receivedRedo: 'APPLIED' | 'ABANDONED' = 'APPLIED'): string {
    if (this._databaseRole !== 'PHYSICAL STANDBY') {
      return ORACLE_ERRORS.ORA_16464;
    }
    if (receivedRedo === 'APPLIED' && !this._managedRecovery) this.startManagedRecovery();
    this.takePrimaryRole();
    this._activated = true;
    this.logAlert('Failover: Complete - Database mounted as primary');
    return 'Database altered.';
  }

  /** La seule destination declaree, quand la commande ne la nomme pas. */
  soleStandbyName(): string | null {
    const declares = this.dataGuard.getStandbys();
    return declares.length === 1 ? declares[0].dbUniqueName : null;
  }

  /** Recu PAR la standby, sur le fil : elle devient primaire. */
  acceptSwitchover(): string {
    if (this._databaseRole !== 'PHYSICAL STANDBY') {
      return 'ORA-16416: Switchover target is not synchronized';
    }
    if (!this._managedRecovery) return ORACLE_ERRORS.ORA_16470;
    this.takePrimaryRole();
    this.logAlert('Switchover: Complete - Database is now PRIMARY');
    return 'Database altered.';
  }

  private takePrimaryRole(): void {
    this._managedRecovery = false;
    this._openReadOnly = false;
    this._endOfRedo = 'NONE';
    this._becamePrimaryScn = Math.max(this._currentScn, this._standbyScn ?? 0);
    this._currentScn = this._becamePrimaryScn;
    this._transportState.clear();
    this.transitionTo('MOUNT');
    this.setDatabaseRole('PRIMARY');
    this._redoBuffer = [];
    this._archivedThroughScn = this._becamePrimaryScn;
    this.clearOnlineLogs(this._becamePrimaryScn, this._hostClock.nowMs(), this._appliedSequence + 1);
  }

  noteRedoApplied(sequence: number, scn: number, path: string): void {
    this._appliedSequence = sequence;
    this._standbyScn = scn;
    this._appliedRedoScn = Math.max(this._appliedRedoScn, scn);
    this._endOfRedo = 'NONE';
    this.noteApplyService(`Media Recovery Log ${path}`);
    this.noteApplyService(`Media Recovery Waiting for T-1.S-${sequence + 1}`);
    if (scn > this._currentScn) this._currentScn = scn;
    this.logAlert(`Media Recovery Log applied, sequence ${sequence}`);
  }

  noteStandbyRedoApplied(scn: number): void {
    this._appliedRedoScn = Math.max(this._appliedRedoScn, scn);
    if (scn > this._currentScn) this._currentScn = scn;
  }

  receiveShippedRedo(shipped: ReceivedRedo): void {
    const { thread, sequence, scn, body, firstScn, firstTime, nextTime, creator } = shipped;
    const synchronous = shipped.name.endsWith('.srl');
    if (shipped.branch !== undefined) this.followBranch(shipped.branch);
    const name = synchronous ? shipped.name : this.archivedLogPathFor(sequence);
    if (!synchronous) {
      this.releaseStandbyLog(thread, sequence);
      this.logAlert(`RFS: Archived log thread ${thread} sequence ${sequence}`);
      this.catalogArchivedLog(name, sequence, scn, 'RFS', { firstScn, firstTime, nextTime, creator });
    }
    this.getBus().publish({
      topic: 'oracle.standby.redo-received',
      payload: { ...this.ref(), name, thread, sequence, scn, body, firstScn },
    });
    if (synchronous) this.fillStandbyLog(thread, body.length);
    else this.measureArchivedLog(name);
  }

  private followBranch(branch: ShippedLogBranch): void {
    if (this._databaseRole !== 'PHYSICAL STANDBY' || branch.dbid !== this.getDbId()) return;
    const known = this._incarnations.find(({ resetScn, resetTime }) => resetScn === branch.resetScn && resetTime.getTime() === branch.resetTimeMs);
    const current = this.getCurrentIncarnation();
    if (known !== undefined) {
      if (known !== current && known.resetScn > current.resetScn) this.targetIncarnation(known.key);
      return;
    }
    const key = this.lastOpenedIncarnation().key + 1;
    this._incarnations.push({ key, resetScn: branch.resetScn, resetTime: new Date(branch.resetTimeMs), status: 'CURRENT', priorKey: current.key });
    this.targetIncarnation(key);
    this.logAlert(`RFS: New Archival REDO Branch: ${this.getResetlogsId()}`);
  }

  private _lastArchivedSequence = 0;

  private fillStandbyLog(thread: number, bytes: number): void {
    const group = this._standbyLogs.find((g) => g.thread === thread && g.status === 'ACTIVE')
      ?? this._standbyLogs.find((g) => g.thread === thread && g.status === 'UNASSIGNED');
    if (group === undefined) return;
    group.status = 'ACTIVE';
    group.dbid = String(this.getDbId());
    group.sequence = this._lastArchivedSequence + 1;
    group.archived = 'NO';
    group.used = Math.min(group.bytes, group.used + bytes);
  }

  private releaseStandbyLog(thread: number, sequence: number): void {
    this._lastArchivedSequence = Math.max(this._lastArchivedSequence, sequence);
    for (const group of this._standbyLogs) {
      if (group.thread !== thread || group.status !== 'ACTIVE') continue;
      group.status = 'UNASSIGNED';
      group.dbid = null;
      group.used = 0;
      group.archived = 'NO';
    }
  }

  private _deviceDirectoryMaker: ((path: string) => boolean) | null = null;

  setDeviceDirectoryMaker(make: (path: string) => boolean): void { this._deviceDirectoryMaker = make; }

  createShippedFile(path: string, body: string): Errno | null {
    if (!this.hasDeviceFilesystem()) return null;
    if (this._deviceDirectoryMaker?.(path.slice(0, path.lastIndexOf('/'))) === false) return 'EACCES';
    return this.createDeviceFile(path, body, ORACLE_CREATED_FILE_MODE);
  }

  forgetArchivedLog(path: string): void {
    this.getBus().publish({ topic: 'oracle.archive-log.deleted', payload: { ...this.ref(), path } });
  }

  recordNonlogged(tablespace: string, blocks: number, reason: string): void {
    this.getBus().publish({
      topic: 'oracle.nonlogged-block.recorded',
      payload: { ...this.ref(), tablespace, blocks, scn: this.getCurrentScn(), reason },
    });
  }

  private _archivedThroughScn = 0;

  private redoToArchive(closed: RedoLogSwitchClosedLog): RedoRecord[] {
    const since = this._archivedThroughScn;
    this._archivedThroughScn = closed.nextScn;
    return this._redoBuffer.filter(record => record.scn > since && record.scn <= closed.nextScn);
  }

  private forgetOverwrittenRedo(): void {
    const oldestOnline = Math.min(...this._redoLogGroups.flatMap(group => (group.firstScn === undefined ? [] : [group.firstScn])));
    this._redoBuffer = this._redoBuffer.filter(record => record.scn > oldestOnline);
  }

  getOnlineRedo(): OnlineRedoLog[] {
    return this._redoLogGroups.flatMap((group): OnlineRedoLog[] => {
      const { firstScn, nextScn = Number.POSITIVE_INFINITY } = group;
      if (firstScn === undefined || group.sequence === 0) return [];
      return [{ sequence: group.sequence, firstScn, nextScn, members: [...group.members], records: this._redoBuffer.filter(record => record.scn > firstScn && record.scn <= nextScn) }];
    });
  }
  getCheckpointTime(): Date { return this._checkpointTime; }

  normalCloseCheckpointScn(): number | undefined {
    return this._state === 'OPEN' ? undefined : this._normalCloseCheckpointScn;
  }

  checkpointToFreeze(): FrozenCheckpoint {
    return this.atHostTime(() => ({ scn: this.advanceScn(), timeMs: hostNowDate().getTime() }));
  }

  /**
   * Complete a checkpoint: advance the SCN and stamp it (with the wall
   * clock) into the shared header state every datafile view reads.
   * Triggered by ALTER SYSTEM CHECKPOINT, log switches, OPEN and clean
   * shutdowns — the same events as real Oracle.
   */
  performCheckpoint(): void {
    this.atHostTime(() => {
      this._checkpointScn = this.advanceScn();
      this._checkpointTime = hostNowDate();
      for (const group of this._redoLogGroups) {
        if (group.status === 'ACTIVE') group.status = 'INACTIVE';
      }
      this.logAlert(`Completed checkpoint up to RBA, SCN: ${this._checkpointScn}`);
      this.getBus().publish({
        topic: 'oracle.storage.checkpoint-completed',
        payload: { ...this.ref(), scn: this._checkpointScn },
      });
    });
  }

  /** (Re-)bind the refresh actor whenever bus / deviceId is updated. */
  private reattachRefreshActor(): void {
    if (this._refreshActor) {
      this._refreshActor.stop();
      this._refreshActor = null;
    }
    if (this._runtimeStateActor) {
      this._runtimeStateActor.stop();
      this._runtimeStateActor = null;
    }
    if (this._securityAuditActor) {
      this._securityAuditActor.stop();
      this._securityAuditActor = null;
    }
    if (this._userActivity) {
      this._userActivity.stop();
      this._userActivity = null;
    }
    if (this._waitEngine) {
      this._waitEngine.stop();
      this._waitEngine = null;
    }
    if (this._lockActor) {
      this._lockActor.stop();
      this._lockActor = null;
    }
    if (this._schedulerSweepActor) {
      this._schedulerSweepActor.stop();
      this._schedulerSweepActor = null;
    }
    this._refreshActor = new OracleSignalRefreshActor(this.getBus(), this._deviceId, this._signalStore);
    this._refreshActor.start();
    this._runtimeStateActor = new OracleRuntimeStateActor(this.getBus(), this._deviceId, this._runtimeState);
    this._runtimeStateActor.start();
    this._securityAuditActor = new SecurityAuditActor(
      this.getBus(), this._deviceId, this._auditJournal, undefined, () => hostWallDate(this._hostClock));
    this._securityAuditActor.start();
    this._userActivity = new UserActivityTracker(this.getBus(), this._deviceId, this._auditJournal);
    this._userActivity.start();
    this._waitEngine = new WaitEventEngine(this.getBus(), this._deviceId);
    this._waitEngine.start();
    this._lockActor = new LockActor(this.getBus(), this._deviceId, this.lockManager);
    this._lockActor.start();
    // Reattach the index usage monitor with the current bus/deviceId so
    // its subscription tracks the same scoping the other actors use.
    if (this._indexUsageStorage) {
      if (this._indexUsage) this._indexUsage.stop();
      this._indexUsage = new IndexUsageMonitor(this.getBus(), this._deviceId, this._indexUsageStorage);
      this._indexUsage.start();
    }
    if (this._state === 'OPEN') this.ensureSchedulerSweep();
  }

  private ensureSchedulerSweep(): void {
    if (!this.scheduler) return;
    if (!this._schedulerSweepActor) {
      this._schedulerSweepActor = new SchedulerSweepActor(this.scheduler);
    }
    this._schedulerSweepActor.start();
  }

  /** Read-only handle to the security audit journal. */
  getAuditJournal(): AuditJournal { return this._auditJournal; }
  /** The actor wires bus → journal; exposed so external evaluators reuse it. */
  getSecurityAuditActor(): SecurityAuditActor | null { return this._securityAuditActor; }
  /** Per-user activity ledger (reactive). */
  getUserActivityTracker(): UserActivityTracker | null { return this._userActivity; }
  /** Database-level trigger executor (reactive). */
  /** Wait-event engine (reactive). */
  getWaitEngine(): WaitEventEngine | null { return this._waitEngine; }

  /** Snapshot of the event-fed runtime state used by the V$/GV$ views. */
  getRuntimeState(): OracleRuntimeState { return this._runtimeState; }

  /** Public bus accessor — used by OracleExecutor / SQLPlusSession to
   *  reuse the same bus binding as the instance. */
  getBus(): IEventBus { return this._bus ?? this._ownBus.get(); }
  /** Public deviceId accessor. */
  getDeviceId(): string { return this._deviceId; }
  private ref() { return { deviceId: this._deviceId, sid: this.config.sid }; }

  flushSharedPool(): void {
    this.planCache.clear();
    this.getBus().publish({ topic: 'oracle.instance.shared-pool-flushed', payload: this.ref() });
  }

  /** Centralised state transition — emits oracle.instance.state-changed. */
  private transitionTo(newState: InstanceState): void {
    const oldState = this._state;
    if (oldState === newState) return;
    this._state = newState;
    if (newState === 'SHUTDOWN') for (const listener of this.allListeners()) listener.instanceWentDown();
    if (newState === 'NOMOUNT') this.dataGuardJournal.restart(this._hostClock.nowMs(), this._archiveLogMode);
    this.followStateWithServices(oldState, newState);
    this.getBus().publish({
      topic: 'oracle.instance.state-changed',
      payload: { ...this.ref(), oldState, newState },
    });
    if (newState === 'OPEN') this._instanceEventListener?.('STARTUP');
  }

  // ── State management ─────────────────────────────────────────────

  get state(): InstanceState { return this._state; }
  get startupTime(): Date | null { return this._startupTime; }
  /** RESTRICTED SESSION mode (ALTER SYSTEM ENABLE RESTRICTED SESSION). */
  private _restrictedSession = false;
  get restrictedSession(): boolean { return this._restrictedSession; }
  setRestrictedSession(on: boolean): void { this._restrictedSession = on; }
  /** Monotonic counter feeding SYS_C00<n> auto-constraint / auto-index names. */
  private _sysConstraintCounter = 0;
  private _planCounter = 1;
  nextPlanId(): number { return this._planCounter++; }
  nextSysConstraintId(): number { return this._sysConstraintCounter++; }
  /** Whether a SHUTDOWN is in progress (no new logins). */
  private _shutdownPending = false;
  get shutdownPending(): boolean { return this._shutdownPending; }
  setShutdownPending(on: boolean): void { this._shutdownPending = on; }
  get isOpen(): boolean { return this._state === 'OPEN'; }

  startup(mode?: 'NOMOUNT' | 'MOUNT', { force = false, restrict = false, pfile, withoutParameterFile = false }: StartupOptions = {}): string[] {
    return this.atHostTime(() => {
      const output: string[] = [];
      const now = hostNowDate();

      if (this._state === 'SHUTDOWN' && this._pendingDatabaseTimeZone !== null) {
        this._databaseTimeZone = this._pendingDatabaseTimeZone;
        this._pendingDatabaseTimeZone = null;
      }

      if (force && this._state !== 'SHUTDOWN') {
        output.push(...this.shutdown('ABORT'));
      }

      if (this._state !== 'SHUTDOWN') {
        return [ORACLE_ERRORS.ORA_01081];
      }

      const refused = (withoutParameterFile ? this.adoptMinimalParameters() : this.readParameterFile(pfile)) ?? this.adoptSyslogLevels() ?? this.allocateSga(now);
      if (refused !== null) return refused.split('\n');

      this._startupTime = now;
      // STARTUP RESTRICT opens with RESTRICTED SESSION enabled; any other
      // startup begins unrestricted (ALTER SYSTEM can toggle it later).
      this._restrictedSession = restrict;
      this.logAlert(`Starting ORACLE instance (${restrict ? 'restrict' : 'normal'})`);
      output.push(`ORACLE instance started.`);
      output.push('');

      // NOMOUNT
      this.transitionTo('NOMOUNT');
      this.startBackgroundProcesses();
      this.syncBrokerProcesses();
      output.push(...this.sgaReport());

      if (mode === 'NOMOUNT') {
        this.logAlert('Instance started in NOMOUNT mode');
        return output;
      }

      this.logAlert(STARTUP_MOUNT);
      const missingCtl = this.missingControlFiles();
      if (missingCtl.length > 0) {
        this.logControlFileNotIdentified(missingCtl[0]);
        this.logStatementFailure(STARTUP_MOUNT, ORACLE_ERRORS.ORA_00205);
        output.push(ORACLE_ERRORS.ORA_00205);
        return output;
      }
      const refusal = this.controlFileRefusal();
      if (refusal !== null) {
        this.logStatementFailure(STARTUP_MOUNT, refusal);
        output.push(refusal);
        return output;
      }
      this.transitionTo('MOUNT');
      output.push(`Database mounted.`);
      this.logStatementCompletion(STARTUP_MOUNT);

      if (mode === 'MOUNT') return output;

      // OPEN — DBWR must identify/lock every datafile first. A file
      // deleted from the host filesystem surfaces here (not while the
      // database was running), exactly like the real ORA-01157 ladder;
      // the instance stays MOUNTed for RESTORE/RECOVER.
      this.logAlert(STARTUP_OPEN);
      const obstacle = this.resetlogsRequired ? oracleFailure(ORACLE_ERRORS.ORA_01589) : this.datafileObstacleToOpen();
      if (obstacle !== null) {
        this.logStatementFailure(STARTUP_OPEN, obstacle.message);
        output.push(...obstacle.message.split('\n'));
        return output;
      }
      this.openActivatedStandby();
      this.markOpen();
      this.logStatementCompletion(STARTUP_OPEN);
      output.push(`Database opened.`);
      if (restrict) this.logAlert('Database opened in restricted mode');

      return output;
    });
  }

  /** Shared OPEN transition: redo state, alert log, service events. */
  private markOpen(readOnly = false): void {
    this._openReadOnly = readOnly;
    this._normalCloseCheckpointScn = undefined;
    if (this._crashed) this.logCrashRecovery();
    if (this.controlFile.origin === 'CREATED') this.controlFile.openedWithResetlogs();
    this.transitionTo('OPEN');
    this._crashed = false;
    if (!this._redoLogGroups.some(g => g.status === 'CURRENT')) {
      const current = this._redoLogGroups.find(g => g.group === this._currentRedoGroup) ?? this._redoLogGroups[0];
      this._currentRedoGroup = current.group;
      current.status = 'CURRENT';
      if (current.sequence === 0) current.sequence = this._redoSequence;
      if (current.firstTime === undefined) this.openRedoGroup(current, this.getCurrentScn(), this._hostClock.nowMs());
    }
    this.performCheckpoint();
    this.ensureSchedulerSweep();
    if (this._databaseRole === 'PRIMARY') this.askStandbys(this.standbyDestinations());
  }

  private logCrashRecovery(): void {
    const scn = `0x${this._checkpointScn.toString(16).padStart(16, '0')}`;
    const pending = this._redoBuffer.filter((record) => record.scn > this._checkpointScn);
    const current = this._redoLogGroups.find((group) => group.status === 'CURRENT') ?? this._redoLogGroups[0];
    const groups = this.redoGroupsAfter(this._checkpointScn);
    const first = groups[0] ?? current;
    const bytes = pending.length === 0 ? 0 : renderRedoStream(pending).length;
    const segments = new Map<string, number>();
    for (const record of pending) if ('table' in record) {
      const name = `${record.schema}.${record.table}`;
      segments.set(name, (segments.get(name) ?? 0) + 1);
    }
    const blocks = [...segments.values()].reduce((total, rows) => total + blocksOfRows(rows), 0);
    const kilobytes = Math.ceil(bytes / 1024);
    const startBlock = this.redoBlockOf(first, this._checkpointScn);
    const endBlock = this.redoBlockOf(current, Number.POSITIVE_INFINITY);
    for (const entry of [
      `Beginning crash recovery of 1 threads\n Thread 1: Recovery starting at checkpoint rba (logseq ${first.sequence} block ${startBlock}), scn 0`,
      'Started redo scan',
      `Completed redo scan\n read ${kilobytes} KB redo, ${blocks} data blocks need recovery`,
      `Started redo application at\n Thread 1: logseq ${first.sequence}, block ${startBlock}, offset 0`,
      ...groups.map((group) => this.onlineLogRecoveryEntry(group)),
      `Completed redo application of ${(bytes / 1_048_576).toFixed(2)}MB`,
      `Completed crash recovery at\n Thread 1: RBA ${current.sequence}.${endBlock}.16, nab ${endBlock}, scn ${scn}\n ${blocks} data blocks read, ${blocks} data blocks written, ${kilobytes} redo k-bytes read`,
    ]) this.logAlert(entry);
  }

  private redoGroupsAfter(scn: number): RedoLogGroup[] {
    return this._redoLogGroups
      .filter((group) => group.sequence > 0 && group.firstScn !== undefined && (group.nextScn ?? Number.POSITIVE_INFINITY) > scn)
      .sort((a, b) => a.sequence - b.sequence);
  }

  private redoBlockOf(group: RedoLogGroup, scn: number): number {
    const written = this._redoBuffer.filter((record) => record.scn > (group.firstScn ?? 0) && record.scn <= Math.min(scn, group.nextScn ?? Number.POSITIVE_INFINITY));
    return 2 + (written.length === 0 ? 0 : Math.ceil(renderRedoStream(written).length / REDO_BLOCK_SIZE));
  }

  private onlineLogRecoveryEntry(group: RedoLogGroup): string {
    return [
      `Recovery of Online Redo Log: Thread 1 Group ${group.group} Seq ${group.sequence} Reading mem 0`,
      ...group.members.map((member, index) => `  Mem# ${index}: ${member}`),
    ].join('\n');
  }

  private _mediaRecovery: { readonly startedAt: Date } | null = null;

  get lastMediaRecovery(): { readonly startedAt: Date } | null { return this._mediaRecovery; }

  recordMediaRecovery(target: string, archivedPaths: readonly string[], onlineSequences: readonly number[], complete: boolean): void {
    this.atHostTime(() => {
      this._mediaRecovery = { startedAt: hostNowDate() };
      const statement = `alter database recover\n if needed ${target}`;
      for (const entry of [
        'alter database recover datafile list clear', 'Completed: alter database recover datafile list clear', statement, 'Media Recovery Start',
        ...archivedPaths.map((path) => `Media Recovery Log ${path}`),
        ...this._redoLogGroups.filter((group) => onlineSequences.includes(group.sequence)).map((group) => this.onlineLogRecoveryEntry(group)),
        ...(complete ? [`Media Recovery Complete (${this.config.sid})`, `Completed: ${statement}`] : []),
      ]) this.logAlert(entry);
    });
  }

  private defineInstanceServices(): void {
    this.databaseServices.define({ name: BACKGROUND_SERVICE, networkName: null, kind: 'background' });
    this.databaseServices.define({ name: USERS_SERVICE, networkName: null, kind: 'users' });
    this.databaseService();
  }

  private databaseService(): DatabaseService {
    const name = this._databaseName === null || this._databaseName === this.config.sid ? this.config.serviceName : this.getParameter('db_unique_name') ?? this._databaseName;
    return this.databaseServices.define({ name, networkName: name, kind: 'database' });
  }

  private followStateWithServices(oldState: InstanceState, newState: InstanceState): void {
    if (newState === 'SHUTDOWN') {
      this.keystore.forgetKeys();
      this.databaseServices.instanceStopped();
      return;
    }
    if (oldState === 'SHUTDOWN') this.databaseServices.instanceStarted(this.databaseService());
    if (newState === 'OPEN') {
      this.startOpenDatabaseServices();
      return;
    }
    if (oldState === 'OPEN') {
      for (const service of this.databaseServices.runningServices()) {
        if (service.kind !== 'background' && service.kind !== 'users') this.databaseServices.stop(service);
      }
    }
  }

  private startOpenDatabaseServices(): void {
    this.databaseServices.start(this.databaseService());
    for (const name of this.serviceNamesParameter()) this.databaseServices.start(this.defineNamedService(name));
    for (const pdb of this.multitenant.getAll()) {
      if (pdb.name !== 'PDB$SEED' && (pdb.openMode === 'READ WRITE' || pdb.openMode === 'READ ONLY')) {
        this.pluggableDatabaseOpened(pdb.name);
      }
    }
  }

  private serviceNamesParameter(value = this.getParameter('service_names') ?? ''): string[] {
    return value.split(',').map(name => name.trim()).filter(name => name !== '');
  }

  private defineNamedService(name: string): DatabaseService {
    return this.databaseServices.find(name, ROOT_CONTAINER_ID)
      ?? this.databaseServices.define({ name, networkName: name, kind: 'user' });
  }

  private followServiceNames(oldValue: string | undefined, newValue: string): void {
    if (this._state !== 'OPEN') return;
    const wanted = this.serviceNamesParameter(newValue);
    for (const name of this.serviceNamesParameter(oldValue)) {
      if (wanted.some(other => other.toUpperCase() === name.toUpperCase())) continue;
      const service = this.databaseServices.find(name, ROOT_CONTAINER_ID);
      if (service && service.kind === 'user') this.databaseServices.stop(service);
    }
    for (const name of wanted) this.databaseServices.start(this.defineNamedService(name));
  }

  pluggableDatabaseOpened(name: string): void {
    const pdb = this.multitenant.findByName(name);
    if (!pdb) return;
    const service = this.databaseServices.find(pdb.name, pdb.conId)
      ?? this.databaseServices.define({ name: pdb.name, networkName: pdb.name, kind: 'pluggable', containerId: pdb.conId, containerName: pdb.name });
    this.databaseServices.start(service);
  }

  pluggableDatabaseClosed(name: string): void {
    const pdb = this.multitenant.findByName(name);
    if (!pdb) return;
    for (const service of this.databaseServices.runningServices()) {
      if (service.containerId === pdb.conId) this.databaseServices.stop(service);
    }
  }

  pluggableDatabaseDropped(conId: number): void {
    this.databaseServices.removeContainer(conId);
  }

  listenerRegisteredServices(): string[] {
    if (this._state === 'NOMOUNT' || this._state === 'MOUNT') return [this.databaseService().name];
    if (this._state !== 'OPEN') return [];
    return this.databaseServices.runningServices()
      .flatMap(service => service.networkName === null ? [] : [service.networkName]);
  }

  /** ALTER DATABASE MOUNT — legal only from NOMOUNT (ORA-01100 otherwise). */
  mountDatabase(asStandby = false): void {
    this.atHostTime(() => {
      if (this._state === 'MOUNT' || this._state === 'OPEN') {
        throw new OracleError(1100, 'database already mounted');
      }
      if (this._state !== 'NOMOUNT') {
        throw new OracleError(1034, 'ORACLE not available');
      }
      const missingCtl = this.missingControlFiles();
      if (missingCtl.length > 0) {
        this.logControlFileNotIdentified(missingCtl[0]);
        throw oracleFailure(ORACLE_ERRORS.ORA_00205);
      }
      const refusal = this.controlFileRefusal();
      if (refusal !== null) throw oracleFailure(refusal);
      this.transitionTo('MOUNT');
      if (asStandby) {
        this.setDatabaseRole('PHYSICAL STANDBY');
        this._archiveLogMode = true;
        this.logAlert('Physical standby database mounted');
      }
    });
  }

  /** ALTER DATABASE OPEN — legal only from MOUNT (ORA-01507 / ORA-01531). */
  openDatabase(readOnly = false, resetlogs?: 'RESETLOGS' | 'NORESETLOGS'): void {
    this.atHostTime(() => {
      if (this._state === 'OPEN') {
        throw oracleFailure(ORACLE_ERRORS.ORA_01531);
      }
      if (this._state !== 'MOUNT') {
        throw new OracleError(1507, 'database not mounted');
      }
      if (this._managedRecovery) throw oracleFailure(ORACLE_ERRORS.ORA_10456);
      if (resetlogs === undefined && this.controlFile.origin === 'BACKUP') throw oracleFailure(ORACLE_ERRORS.ORA_01589);
      const obstacle = this.controlFileObstacleToResetlogs() ?? this.datafileObstacleToOpen(resetlogs === 'RESETLOGS');
      if (obstacle !== null) throw obstacle;
      if (resetlogs === 'RESETLOGS' && !this.resetlogsRequired) {
        throw new OracleError(1139, 'RESETLOGS option only valid after an incomplete database recovery');
      }
      if (readOnly && this.resetlogsRequired && !this.flashedBack) throw oracleFailure(ORACLE_ERRORS.ORA_16005);
      if (resetlogs === undefined && this.resetlogsRequired && !readOnly) {
        throw oracleFailure(ORACLE_ERRORS.ORA_01589);
      }
      if (resetlogs === 'NORESETLOGS' && this.resetlogsRequired) {
        throw oracleFailure(ORACLE_ERRORS.ORA_01588);
      }
      if (resetlogs === 'RESETLOGS') this.registerIncarnation();
      this.openActivatedStandby();
      this.markOpen(readOnly);
      if (resetlogs === 'RESETLOGS') this._bus.publish({ topic: 'oracle.controlfile.resetlogs-opened', payload: this.ref() });
    });
  }

  logStatementCompletion(statement: string): void {
    this.logAlertEvent(`Completed: ${statement}`);
  }

  logStatementFailure(statement: string, message: string): void {
    this.logAlertEvent(`ORA-${oracleErrorCode(message)} signalled during: ${statement}...`);
  }

  controlFileAutobackupFailed(reason: readonly string[], byServer: boolean): void {
    const stack = [ORACLE_ERRORS.ORA_19624, ...reason];
    if (!byServer) {
      this.logAlertEvent(['Control file autobackup failed with following error', ...stack, '', ''].join('\n'));
      return;
    }
    const slave = this._backgroundProcesses.find((process) => process.name === 'MMON');
    this.logAlertEvent([...AUTOBACKUP_WARNING, ...stack, '', '********************  END OF WARNING *******************', ''].join('\n'));
    this.logAlertEvent([`Errors in file ${ORACLE_CONFIG.DIAG_TRACE}/${this.config.sid}_m000_${slave?.pid ?? 0}.trc:`, ...stack].join('\n'));
  }

  controlFileAutobackupWritten(handle: string): void {
    this.logAlertEvent(`Control autobackup written to DISK device\n\nhandle '${handle}'\n`);
    this._bus.publish({ topic: 'oracle.controlfile.autobackup-written', payload: this.ref() });
  }

  readonly controlFile = new MountedControlFile();

  get openResetlogsState(): 'NOT ALLOWED' | 'ALLOWED' | 'REQUIRED' {
    if (this.flashedBack) return 'ALLOWED';
    if (this.controlFile.origin === 'BACKUP') return this._recoveredThroughScn === undefined ? 'ALLOWED' : 'REQUIRED';
    return this.resetlogsRequired ? 'REQUIRED' : 'NOT ALLOWED';
  }

  private controlFileObstacleToResetlogs(): OracleError | null {
    if (!this.controlFile.recoveryDue) return null;
    const first = this._datafileLister?.()[0];
    if (first === undefined) return null;
    const reason = this.controlFile.behindDatafiles ? ORACLE_ERRORS.ORA_01190 : this._crashed ? ORACLE_ERRORS.ORA_01194 : ORACLE_ERRORS.ORA_01152;
    return oracleFailure(`${oracleError(reason, first.fileNo)}\n${oracleError(ORACLE_ERRORS.ORA_01110, first.fileNo, first.path)}`);
  }

  controlFileRecords(): ControlFileRecords {
    return {
      archivedLogs: this.getRuntimeState().archivedLogs.map((log) => ({ ...log })),
      incarnations: this._incarnations.map((incarnation) => ({ ...incarnation, resetTime: incarnation.resetTime.getTime() })),
    };
  }

  adoptBackupControlFile(records: Partial<ControlFileRecords>, keepsBackup: (setId: number) => boolean): void {
    const runtime = this.getRuntimeState();
    const kept = new Set((records.archivedLogs ?? runtime.archivedLogs).map((log) => log.name));
    const forgotten = {
      archivedLogs: runtime.archivedLogs.filter((log) => !log.deleted && !kept.has(log.name)),
      backups: runtime.backups.filter((backup) => backup.status !== 'DELETED' && !keepsBackup(backup.setId)),
    };
    if (records.archivedLogs !== undefined) runtime.archivedLogs.splice(0, runtime.archivedLogs.length, ...records.archivedLogs.map((log) => ({ ...log })));
    runtime.backups.splice(0, runtime.backups.length, ...runtime.backups.filter((backup) => keepsBackup(backup.setId)));
    const incarnations = records.incarnations ?? [];
    const behind = incarnations.length > 0 && incarnations.length < this._incarnations.length;
    if (incarnations.length > 0) this._incarnations = incarnations.map((incarnation) => ({ ...incarnation, resetTime: new Date(incarnation.resetTime) }));
    this._recoveredThroughScn = undefined;
    this._resetlogsRequired = true;
    this.controlFile.restoredFromBackup(forgotten, behind);
  }

  recallBackup(handle: string, setId: number, pieceId: number): void {
    const backup = this.controlFile.recallBackup(handle);
    if (backup !== undefined) this.getRuntimeState().backups.push({ ...backup, setId, pieceId });
  }

  recordLogsLeftOnDisk(fromScn: number): string[] {
    const online = new Set(this.controlFile.behindDatafiles ? [] : this._redoLogGroups.map((group) => group.sequence));
    return this.controlFile.unrecordedLogs()
      .filter((log) => log.nextScn > fromScn && log.resetlogsId === this.getResetlogsId() && !online.has(log.sequence) && !this.hostFileIsMissing(log.name))
      .map((log) => {
        this.catalogArchivedLog(log.name, log.sequence, log.nextScn);
        return log.name;
      });
  }

  markIncompleteRecovery(throughScn?: number): void {
    this._resetlogsRequired = true;
    if (throughScn === undefined) return;
    this._recoveredThroughScn = throughScn;
    this._flashedBackToScn = undefined;
  }

  get resetlogsRequired(): boolean { return this._resetlogsRequired || this.getCurrentIncarnation() !== this.lastOpenedIncarnation(); }

  private lastOpenedIncarnation(): DatabaseIncarnation {
    return this._incarnations[this._incarnations.length - 1];
  }

  resetToIncarnation(key: number): string | null {
    if (this._state === 'OPEN') return ORACLE_ERRORS.ORA_19910;
    if (!this._incarnations.some(incarnation => incarnation.key === key)) return oracleError(ORACLE_ERRORS.ORA_19902, key);
    this.targetIncarnation(key);
    this._recoveredThroughScn = undefined;
    return null;
  }

  private targetIncarnation(key: number): void {
    const ancestors = new Set<number>();
    for (let at = this._incarnations.find(incarnation => incarnation.key === key); at !== undefined; at = this._incarnations.find(incarnation => incarnation.key === at?.priorKey)) ancestors.add(at.key);
    for (const incarnation of this._incarnations) incarnation.status = incarnation.key === key ? 'CURRENT' : ancestors.has(incarnation.key) ? 'PARENT' : 'ORPHAN';
  }

  getIncarnations(): ReadonlyArray<DatabaseIncarnation> { return this._incarnations; }

  savedRecords(): SavedInstanceRecords | null {
    const runtime = this.getRuntimeState();
    const failures = this.failures.save();
    const untouched = this._redoSequence === 1 && runtime.archivedLogs.length + runtime.backups.length + runtime.rmanStatus.length + this._standbyLogs.length === 0 && failures === undefined;
    if (untouched) return null;
    return {
      redo: {
        sequence: this._redoSequence,
        currentGroup: this._currentRedoGroup,
        groups: this._redoLogGroups.map((group) => ({ ...group, members: [...group.members] })),
        standbyGroups: this._standbyLogs.map((group) => ({ ...group })),
        archivedThroughScn: this._archivedThroughScn,
        stream: renderRedoStream(this._redoBuffer),
      },
      archivedLogs: runtime.archivedLogs.map((log) => ({ ...log })),
      logHistory: runtime.logHistory.map((log) => ({ ...log })),
      backups: runtime.backups.map((backup) => ({ ...backup })),
      backupCorruptions: runtime.backupCorruptions.map((corruption) => ({ ...corruption })),
      rmanStatus: runtime.rmanStatus.map((row) => ({ ...row })),
      ...(failures === undefined ? {} : { failures }),
    };
  }

  adoptSavedRecords(saved: SavedInstanceRecords): void {
    const runtime = this.getRuntimeState();
    const refill = <T>(target: T[], source: readonly T[]): void => { target.splice(0, target.length, ...source); };
    this._redoSequence = saved.redo.sequence;
    this._currentRedoGroup = saved.redo.currentGroup;
    this._redoLogGroups = saved.redo.groups.map((group) => ({ ...group, members: [...group.members] }));
    this._standbyLogs = saved.redo.standbyGroups.map((group) => ({ ...group }));
    this._archivedThroughScn = saved.redo.archivedThroughScn;
    this._redoBuffer = parseRedoStream(saved.redo.stream);
    refill(runtime.archivedLogs, saved.archivedLogs);
    refill(runtime.logHistory, saved.logHistory);
    refill(runtime.backups, saved.backups);
    refill(runtime.backupCorruptions, saved.backupCorruptions);
    refill(runtime.rmanStatus, saved.rmanStatus);
    if (saved.failures !== undefined) this.failures.load(saved.failures);
  }

  identity(): DatabaseIdentity {
    return {
      ...(this._databaseName === null ? {} : { name: this._databaseName }),
      dbid: this.getDbId(),
      scn: this._currentScn,
      incarnations: this._incarnations.map((incarnation) => ({ ...incarnation })),
      archiveLogMode: this._archiveLogMode,
      forceLogging: this._forceLogging,
      changeTracking: this._changeTracking === null ? undefined : { path: this._changeTracking.path, sizeBytes: this._changeTracking.sizeBytes },
    };
  }

  adoptIdentity(identity: DatabaseIdentity): void {
    this._dbid = identity.dbid;
    if (identity.name !== undefined) this._databaseName = identity.name;
    this._currentScn = Math.max(this._currentScn, identity.scn);
    this._changeBaselineScn = this._currentScn;
    this.noteScnMoment(this._currentScn, this._hostClock.nowMs());
    this._incarnations = identity.incarnations.map((incarnation) => ({ ...incarnation }));
    if (identity.archiveLogMode !== undefined) this._archiveLogMode = identity.archiveLogMode;
    if (identity.forceLogging !== undefined) this._forceLogging = identity.forceLogging;
    if (identity.changeTracking !== undefined) this._changeTracking = new ChangeTrackingFile(identity.changeTracking.path, identity.changeTracking.sizeBytes, this._currentScn);
  }

  getCurrentIncarnation(): DatabaseIncarnation {
    return this._incarnations.find(incarnation => incarnation.status === 'CURRENT') ?? this.lastOpenedIncarnation();
  }

  getResetlogsId(): number {
    return this.stampAt(this.getCurrentIncarnation().resetTime.getTime());
  }

  wallTimestampAt(epochMs: number): string {
    return wallTimestampOf(epochMs, hostZoneOf(this._hostClock));
  }

  stampAt(epochMs: number): number {
    return oracleStampAt(this._hostClock, epochMs);
  }

  get deviceId(): string { return this._deviceId; }

  incarnationAt(epochMs: number): DatabaseIncarnation {
    return [...this._incarnations].reverse().find(incarnation => incarnation.resetTime.getTime() <= epochMs) ?? this._incarnations[0];
  }

  incarnationOfResetlogsId(resetlogsId: number): DatabaseIncarnation {
    return this._incarnations.find(incarnation => this.stampAt(incarnation.resetTime.getTime()) === resetlogsId) ?? this.getCurrentIncarnation();
  }

  archivedLogPathFor(sequence: number, resetlogsId = this.getResetlogsId()): string {
    const params = this.getAllParameters();
    return archivedLogPath(params, {
      thread: 1, sequence, resetlogsId,
      activationId: this.getActivationId(), dbId: this.getDbId(),
    }, {
      oracleHome: ORACLE_CONFIG.HOME,
      dbUniqueName: params.get('db_unique_name') ?? this.config.sid,
      at: hostWallDate(this._hostClock),
      role: this.databaseRole === 'PRIMARY' ? 'PRIMARY_ROLE' : 'STANDBY_ROLE',
    });
  }

  private currentLogIsLost(): boolean {
    const members = this._redoLogGroups.find((group) => group.status === 'CURRENT')?.members ?? [];
    return members.length > 0 && members.every((member) => this.hostFileIsMissing(member));
  }

  private incarnationHolding(scn: number): DatabaseIncarnation {
    const current = this.getCurrentIncarnation();
    if (this._flashedBackToScn === undefined) return current;
    const lineage = new IncarnationLineage(this);
    return this._incarnations.filter(incarnation => incarnation.resetScn <= scn && lineage.ceilingOf(incarnation.key) !== null).at(-1) ?? current;
  }

  private registerIncarnation(): void {
    if (this._recoveredThroughScn !== undefined && !this._activated) this._datafileSettler?.(this._recoveredThroughScn);
    const opened = this.lastOpenedIncarnation();
    const previous = this._recoveredThroughScn === undefined ? opened : this.incarnationHolding(this._recoveredThroughScn);
    const closingScn = this.advanceScn(2);
    const resetScn = Math.min(closingScn, (this._recoveredThroughScn ?? closingScn) + 2);
    const resetAt = this._hostClock.nowMs();
    const lostWithTheServer = this._activated || this.controlFile.origin === 'CREATED' || this.currentLogIsLost();
    const closed = this.closeCurrentLog(closingScn, resetAt);
    if (this._archiveLogMode && !lostWithTheServer) this.archiveClosedLog(closed);
    this._incarnations.push({ key: opened.key + 1, resetScn, resetTime: new Date(resetAt), status: 'CURRENT', priorKey: previous.key });
    this.targetIncarnation(opened.key + 1);
    this._resetlogsRequired = false;
    if (this._flashedBackToScn !== undefined) this.dropTablespacesCreatedAfter(this._flashedBackToScn);
    this._flashedBackToScn = undefined;
    this.controlFile.openedWithResetlogs();
    this._recoveredThroughScn = undefined;
    this._crashed = false;
    this.logAlert(`RESETLOGS after incomplete recovery UNTIL CHANGE ${resetScn - 1}`);
    this.logAlert(`Resetting resetlogs activation ID ${this.getActivationId()}`);
    this.clearOnlineLogs(resetScn, resetAt);
    this._redoBuffer = [];
    this._archivedThroughScn = closingScn;
  }

  private openActivatedStandby(): void {
    if (!this._activated) return;
    this._recoveredThroughScn = this._becamePrimaryScn + 1;
    this.advanceScn(3);
    this.registerIncarnation();
    this._activated = false;
  }

  private clearOnlineLogs(resetScn: number, resetAt: number, sequence = 1): void {
    for (const group of this._redoLogGroups) {
      Object.assign(group, { status: 'UNUSED', sequence: 0, firstScn: undefined, firstTime: undefined, nextScn: undefined, nextTime: undefined });
    }
    const first = this._redoLogGroups.reduce((lowest, group) => (group.group < lowest.group ? group : lowest));
    this._redoSequence = sequence;
    this._currentRedoGroup = first.group;
    first.status = 'CURRENT';
    first.sequence = sequence;
    this.openRedoGroup(first, resetScn, resetAt);
    this.recreateLostOnlineLogs();
  }

  private recreateLostOnlineLogs(): void {
    for (const { group, members, sizeBytes } of this._redoLogGroups) {
      const lost = members.filter((member) => this.hostFileIsMissing(member));
      if (lost.length > 0) this.getBus().publish({ topic: 'oracle.redo.online-log-changed', payload: { ...this.ref(), group, members: lost, sizeBytes, dropped: false } });
    }
  }

  shutdown(mode?: 'NORMAL' | 'IMMEDIATE' | 'TRANSACTIONAL' | 'ABORT'): string[] {
    return this.atHostTime(() => {
      const output: string[] = [];

      if (this._state === 'SHUTDOWN') {
        return [ORACLE_ERRORS.ORA_01034];
      }

      const effectiveMode = mode ?? 'NORMAL';
      const lost = effectiveMode === 'ABORT' ? undefined : this.datafilesLostAtCheckpoint()[0];
      if (lost !== undefined) return lostDatafileLines(lost);
      const controlFileFailure = effectiveMode === 'ABORT' ? null : this.controlFileLostWhileMounted();
      if (controlFileFailure !== null) return controlFileFailure;
      const heldByBackup = effectiveMode === 'ABORT' || this._state !== 'OPEN' ? undefined : this._datafileLister?.().find(file => file.inOnlineBackup === true);
      if (heldByBackup !== undefined) return [oracleError(ORACLE_ERRORS.ORA_01149, String(heldByBackup.fileNo)), oracleError(ORACLE_ERRORS.ORA_01110, String(heldByBackup.fileNo), heldByBackup.path)];
      if (this._state === 'OPEN' && effectiveMode !== 'ABORT') this._instanceEventListener?.('SHUTDOWN');
      this.logAlert(`Shutting down ORACLE instance (${effectiveMode.toLowerCase()})`);

      if (effectiveMode === 'ABORT' && this._state === 'OPEN') {
        this._normalCloseCheckpointScn = undefined;
        this._crashed = true;
        this._abortListener?.();
      }
      if (effectiveMode !== 'ABORT') {
        this.logAlert('Shutting down instance: further logons disabled');
        this.logAlert(SHUTDOWN_CLOSE);
        if (this._state === 'OPEN') {
          this.performCheckpoint();
          this._normalCloseCheckpointScn = this._checkpointScn;
          output.push('Database closed.');
          this.logStatementCompletion(SHUTDOWN_CLOSE);
        } else {
          const notOpen = this._state === 'MOUNT' ? ORACLE_ERRORS.ORA_01109 : ORACLE_ERRORS.ORA_01507;
          this.logStatementFailure(SHUTDOWN_CLOSE, notOpen);
          output.push(notOpen);
        }
        if (this._state === 'OPEN' || this._state === 'MOUNT') {
          output.push('Database dismounted.');
          this.logAlert(SHUTDOWN_DISMOUNT);
          this.logStatementCompletion(SHUTDOWN_DISMOUNT);
        }
      }

      output.push('ORACLE instance shut down.');
      this.logAlert(effectiveMode === 'ABORT' ? 'Instance terminated by USER' : 'Instance shutdown complete');

      // Emit background-process-stopped for each running process BEFORE we
      // tear them down, so subscribers can clean up the device process table.
      for (const p of this._backgroundProcesses) {
        this._osProcesses.reap(p.pid);
        this.getBus().publish({
          topic: 'oracle.instance.background-process-stopped',
          payload: { ...this.ref(), name: p.name, pid: p.pid },
        });
      }
      for (const sp of [...this._serverProcesses.keys()]) {
        this.releaseServerProcess(sp);
      }
      this._managedRecovery = false;
      this.transitionTo('SHUTDOWN');
      this.bufferCache.flush();
      this.globalContexts.reset();
      this._startupTime = null;
      this._restrictedSession = false;
      this._backgroundProcesses = [];

      if (this._schedulerSweepActor) {
        this._schedulerSweepActor.stop();
        this._schedulerSweepActor = null;
      }

      return output;
    });
  }

  // ── Background processes ──────────────────────────────────────────

  private startBackgroundProcesses(): void {
    const names = ['PMON', 'SMON', 'DBW0', 'LGWR', 'CKPT', 'RECO', 'DBRM', 'SVCB', 'MMON', 'MMNL'];
    if (this._archiveLogMode) names.push('ARC0');
    if (this._changeTracking !== null) names.push(CHANGE_TRACKING_WRITER);
    this._backgroundProcesses = [];
    names.forEach((name, index) => this._backgroundProcesses.push(this.spawnBackgroundProcess(name, index + 1)));
    for (const server of this._serverProcesses.values()) {
      if (server.orapid === IDLE_INSTANCE_ORACLE_PID) server.orapid = this.freeOraclePidFromTop();
    }
    for (const p of this._backgroundProcesses) {
      this.getBus().publish({
        topic: 'oracle.instance.background-process-started',
        payload: { ...this.ref(), name: p.name, pid: p.pid, sessionSid: p.sid, description: p.description },
      });
    }
  }

  getBackgroundProcesses(): BackgroundProcess[] {
    return [...this._backgroundProcesses];
  }

  getBackgroundProcessByPid(pid: number): BackgroundProcess | undefined {
    return this._backgroundProcesses.find(p => p.pid === pid);
  }

  /**
   * React to an OS-level kill of one of this instance's background
   * processes (e.g. `kill -9 <ora_pmon pid>`). A critical process death
   * crashes the entire instance — the next startup performs instance
   * (crash) recovery, since no checkpoint was taken. A non-critical
   * process is transparently restarted by PMON under a fresh pid.
   *
   * @returns 'crashed' | 'restarted', or 'unknown' when the pid is not a
   *   live background process of this instance.
   */
  handleBackgroundProcessDeath(pid: number): 'crashed' | 'restarted' | 'unknown' {
    return this.atHostTime(() => {
      if (this._state === 'SHUTDOWN') return 'unknown';
      const proc = this.getBackgroundProcessByPid(pid);
      if (!proc) return 'unknown';

      if (OracleInstance.CRITICAL_BG_PROCESSES.has(proc.name)) {
        // Capture PMON's pid for the banner before shutdown() tears the
        // process list down (PMON itself is the reaper, or the victim).
        const pmonPid = this.getBackgroundProcesses().find(p => p.name === 'PMON')?.pid ?? proc.pid;
        const errno = OracleInstance.BG_TERMINATION_ERROR[proc.name] ?? 474;
        this.logAlert(`${proc.name} (ospid: ${proc.pid}): terminated with error`);
        this.logAlert(`PMON (ospid: ${pmonPid}): terminating the instance due to error ${errno}`);
        this.logAlert(`Instance terminated by PMON, pid = ${pmonPid}`);
        // Fatal death == SHUTDOWN ABORT: skips the checkpoint, leaving the
        // instance needing recovery on the next startup.
        this.shutdown('ABORT');
        return 'crashed';
      }

      // Non-fatal: PMON restarts the dead process. Reap the old pid from the
      // host process table, then advertise the replacement under a new pid.
      this.getBus().publish({
        topic: 'oracle.instance.background-process-stopped',
        payload: { ...this.ref(), name: proc.name, pid: proc.pid },
      });
      this._osProcesses.reap(proc.pid);
      proc.pid = this.spawnBackgroundProcess(proc.name, proc.sid, proc.orapid).pid;
      this.logAlert(`Process termination detected (ospid: ${pid})`);
      this.logAlert(`Restarting dead background process ${proc.name}`);
      this.getBus().publish({
        topic: 'oracle.instance.background-process-started',
        payload: { ...this.ref(), name: proc.name, pid: proc.pid, sessionSid: proc.sid, description: proc.description },
      });
      return 'restarted';
    });
  }

  private _serverProcesses = new Map<number, ServerProcess>();

  serverProcessCommand(local: boolean): string {
    return local
      ? `oracle${this.config.sid} (DESCRIPTION=(LOCAL=YES)(ADDRESS=(PROTOCOL=beq)))`
      : `oracle${this.config.sid} (LOCAL=NO)`;
  }

  spawnServerProcess(args: {
    sessionSid: number; serial: number; username: string; osUser: string; local: boolean;
  }): ServerProcess {
    const orapid = this._state === 'SHUTDOWN' ? IDLE_INSTANCE_ORACLE_PID : this.freeOraclePid();
    const proc: ServerProcess = { pid: this.spawnServerOsProcess(args.local), orapid, ...args };
    this._serverProcesses.set(args.sessionSid, proc);
    this.getBus().publish({
      topic: 'oracle.instance.server-process-started',
      payload: {
        ...this.ref(), pid: proc.pid, sessionSid: proc.sessionSid,
        username: proc.username, command: this.serverProcessCommand(proc.local),
      },
    });
    return proc;
  }

  private readonly _sysGuidSequences = new Map<number, SysGuidSequence>();

  nextSysGuid(sessionSid: number | undefined): string {
    const processId = (sessionSid === undefined ? undefined : this._serverProcesses.get(sessionSid)?.pid) ?? 0;
    let sequence = this._sysGuidSequences.get(processId);
    if (sequence === undefined) {
      sequence = new SysGuidSequence(processId, () => this.hostAddress(), () => this.atHostTime(() => hostNowMs()) * 1000);
      this._sysGuidSequences.set(processId, sequence);
    }
    return sequence.next();
  }

  releaseServerProcess(sessionSid: number): void {
    const proc = this._serverProcesses.get(sessionSid);
    if (!proc) return;
    this._serverProcesses.delete(sessionSid);
    this.ddlLog.forget(sessionSid);
    this._sysGuidSequences.delete(proc.pid);
    this.osAuditTrail.close(proc.pid);
    this._osProcesses.reap(proc.pid);
    this.getBus().publish({
      topic: 'oracle.instance.server-process-stopped',
      payload: { ...this.ref(), pid: proc.pid, sessionSid },
    });
  }

  serverProcessProgram(process: Pick<ServerProcess, 'local'>): string {
    return process.local ? `oracle@${this.hostName()} (TNS V1-V3)` : `oracle@${this.hostName()}`;
  }

  processTable(): OracleProcessEntry[] {
    const pseudo: OracleProcessEntry = { orapid: 1, spid: null, pname: null, program: 'PSEUDO', osUser: null, background: false, description: null };
    const background = this._backgroundProcesses.map((process): OracleProcessEntry => ({
      orapid: process.orapid, spid: process.pid, pname: process.name, program: `oracle@${this.hostName()} (${process.name})`,
      osUser: ORACLE_OS_USER, background: true, description: process.description,
    }));
    const servers = [...this._serverProcesses.values()].map((process): OracleProcessEntry => ({
      orapid: process.orapid, spid: process.pid, pname: null, program: this.serverProcessProgram(process),
      osUser: process.osUser, background: false, description: null,
    }));
    return [pseudo, ...background, ...servers].sort((left, right) => left.orapid - right.orapid);
  }

  getServerProcesses(): ServerProcess[] {
    return [...this._serverProcesses.values()];
  }

  getServerProcess(sessionSid: number): ServerProcess | undefined {
    return this._serverProcesses.get(sessionSid);
  }

  getServerProcessByPid(pid: number): ServerProcess | undefined {
    for (const p of this._serverProcesses.values()) {
      if (p.pid === pid) return p;
    }
    return undefined;
  }

  // ── Redo logs ────────────────────────────────────────────────────

  private initRedoLogs(): void {
    const oradata = `${ORACLE_CONFIG.BASE}/oradata/${this.config.sid}`;
    this._redoLogGroups = [
      { group: 1, status: 'UNUSED', members: [`${oradata}/redo01.log`], sizeBytes: 52428800, sequence: 0 },
      { group: 2, status: 'UNUSED', members: [`${oradata}/redo02.log`], sizeBytes: 52428800, sequence: 0 },
      { group: 3, status: 'UNUSED', members: [`${oradata}/redo03.log`], sizeBytes: 52428800, sequence: 0 },
    ];
  }

  switchLogfile(): string {
    return this.atHostTime(() => {
      if (this._state !== 'OPEN') return this._state === 'SHUTDOWN' ? ORACLE_ERRORS.ORA_01034 : ORACLE_ERRORS.ORA_01109;
      // A log switch triggers a (media-recovery) checkpoint in real Oracle.
      this.performCheckpoint();
      this.advanceRedoLog();
      return `System altered.`;
    });
  }

  archiveUnsentRedo(): void {
    this.atHostTime(() => this.advanceRedoLog());
  }

  private advanceRedoLog(): void {
    const closed = this.closeCurrentLog(this.getCurrentScn(), this._hostClock.nowMs());
    this._redoSequence++;
    const oldGroupNum = this._currentRedoGroup;
    const position = this._redoLogGroups.findIndex(g => g.group === oldGroupNum);
    const nextGroup = this._redoLogGroups[(position + 1) % this._redoLogGroups.length];
    this._currentRedoGroup = nextGroup.group;
    nextGroup.status = 'CURRENT';
    nextGroup.sequence = this._redoSequence;
    this.openRedoGroup(nextGroup, closed.nextScn, closed.nextTime);
    this.logAlert(`Thread 1 advanced to log sequence ${this._redoSequence}`);
    this.getBus().publish({
      topic: 'oracle.instance.redo-log-switched',
      payload: {
        ...this.ref(),
        oldGroup: oldGroupNum,
        newGroup: this._currentRedoGroup,
        sequence: this._redoSequence,
        closed,
      },
    });
    if (this._archiveLogMode) this.archiveClosedLog(closed);
    this.forgetOverwrittenRedo();
  }

  private closeCurrentLog(nextScn: number, nextAt: number): RedoLogSwitchClosedLog {
    const current = this._redoLogGroups.find(g => g.status === 'CURRENT');
    if (current) {
      current.status = 'ACTIVE';
      current.sequence = this._redoSequence;
      current.nextScn = nextScn;
      current.nextTime = nextAt;
    }
    return {
      sequence: this._redoSequence,
      firstScn: current?.firstScn ?? nextScn,
      firstTime: current?.firstTime ?? nextAt,
      nextScn,
      nextTime: nextAt,
      resetlogsId: this.stampAt(this.lastOpenedIncarnation().resetTime.getTime()),
    };
  }

  private archiveClosedLog(closed: RedoLogSwitchClosedLog): void {
    const path = this.archivedLogPathFor(closed.sequence, closed.resetlogsId);
    const redo = this.redoToArchive(closed);
    for (const stage of ['Beginning to archive', 'Completed archiving']) {
      this.dataGuardJournal.note({ facility: 'Log Transport Services', atMs: closed.nextTime, text: `${stage} ${archivingSpan(closed)}` });
    }
    this.getBus().publish({
      topic: 'oracle.archive-log.created',
      payload: {
        ...this.ref(), sequence: closed.sequence, path,
        scn: closed.nextScn, redo, origin: 'SWITCH', resetlogsId: closed.resetlogsId,
        firstScn: closed.firstScn, firstTime: closed.firstTime, nextTime: closed.nextTime,
      },
    });
    this.measureArchivedLog(path, redo);
  }

  private measureArchivedLog(path: string, redo: readonly RedoRecord[] = []): void {
    const record = this.getRuntimeState().archivedLogs.find(log => log.name === path && log.blocks === undefined);
    if (record === undefined) return;
    const onDisk = this.deviceFileStatus(path);
    record.blocks = onDisk.kind === 'regular' ? redoBlocksOfFile(onDisk.size) : redoBlocksHolding(renderRedoStream(redo).length);
  }

  getRedoLogGroups(): RedoLogGroup[] {
    return [...this._redoLogGroups];
  }

  private openRedoGroup(group: RedoLogGroup, scn: number, atMs: number): void {
    group.firstScn = scn;
    group.firstTime = atMs;
    this.noteScnMoment(Math.max(scn, this._currentScn), atMs);
    group.nextScn = undefined;
    group.nextTime = undefined;
  }

  addRedoLogGroup(group: number | null, members: readonly string[], sizeBytes: number): string {
    const number = group ?? Math.max(0, ...this._standbyLogs.map((g) => g.group), ...this._redoLogGroups.map((g) => g.group)) + 1;
    if (this._standbyLogs.some((g) => g.group === number) || this._redoLogGroups.some((g) => g.group === number)) {
      return oracleError(ORACLE_ERRORS.ORA_01184, number);
    }
    this._redoLogGroups.push({ group: number, status: 'UNUSED', members: [...members], sizeBytes, sequence: 0 });
    this.getBus().publish({
      topic: 'oracle.redo.online-log-changed',
      payload: { ...this.ref(), group: number, members: [...members], sizeBytes, dropped: false },
    });
    return 'Database altered.';
  }

  private _redoGroupFailure(code: string, group: RedoLogGroup): string {
    const sid = this.config.sid;
    return `${oracleError(code, group.group, sid, 1)}\n${oracleError(ORACLE_ERRORS.ORA_00312, group.group, 1, group.members[0])}`;
  }

  dropRedoLogGroup(group: number): string {
    const found = this._redoLogGroups.find((g) => g.group === group);
    if (found === undefined) return oracleError(ORACLE_ERRORS.ORA_00359, group);
    if (found.status === 'CURRENT') return this._redoGroupFailure(ORACLE_ERRORS.ORA_01623, found);
    if (found.status === 'ACTIVE') return this._redoGroupFailure(ORACLE_ERRORS.ORA_01624, found);
    this._redoLogGroups = this._redoLogGroups.filter((g) => g.group !== group);
    this.getBus().publish({
      topic: 'oracle.redo.online-log-changed',
      payload: { ...this.ref(), group, members: found.members, sizeBytes: found.sizeBytes, dropped: true },
    });
    return 'Database altered.';
  }

  addRedoMember(group: number, member: string): string {
    const found = this._redoLogGroups.find((g) => g.group === group);
    if (found === undefined) return oracleError(ORACLE_ERRORS.ORA_00359, group);
    found.members.push(member);
    this.getBus().publish({
      topic: 'oracle.redo.online-log-changed',
      payload: { ...this.ref(), group, members: [member], sizeBytes: found.sizeBytes, dropped: false },
    });
    return 'Database altered.';
  }

  renameRedoMember(member: string, renamed: string): void {
    const found = this._redoLogGroups.find((g) => g.members.includes(member));
    if (found !== undefined) found.members = found.members.map((m) => (m === member ? renamed : m));
  }

  managedDatafilePath(tablespace: string, unique?: string, temporary = false): string {
    const destination = this.getParameter('db_create_file_dest') || ORACLE_CONFIG.DBS_DIR;
    return omfDatafileCopyPath(destination, this.getParameter('db_unique_name') ?? this.config.sid, tablespace, unique, temporary ? 'tmp' : 'dbf');
  }

  dropRedoMember(member: string): string {
    const found = this._redoLogGroups.find((g) => g.members.includes(member));
    if (found === undefined) return oracleError(ORACLE_ERRORS.ORA_00360, member);
    if (found.members.length === 1) return oracleError(ORACLE_ERRORS.ORA_00361, member, found.group);
    found.members = found.members.filter((m) => m !== member);
    return 'Database altered.';
  }

  private _standbyLogs: StandbyLogGroup[] = [];

  getStandbyLogs(): readonly StandbyLogGroup[] {
    return this._standbyLogs;
  }

  addStandbyLog(thread: number, group: number | null, members: readonly string[], sizeBytes: number): string {
    const number = group ?? Math.max(0, ...this._standbyLogs.map((g) => g.group), ...this._redoLogGroups.map((g) => g.group)) + 1;
    if (this._standbyLogs.some((g) => g.group === number) || this._redoLogGroups.some((g) => g.group === number)) {
      return `${oracleError(ORACLE_ERRORS.ORA_01184, number)}`;
    }
    this._standbyLogs.push({ group: number, thread, members: [...members], bytes: sizeBytes, dbid: null, sequence: 0, used: 0, archived: 'YES', status: 'UNASSIGNED' });
    this.getBus().publish({
      topic: 'oracle.redo.standby-log-changed',
      payload: { ...this.ref(), group: number, members: [...members], sizeBytes, dropped: false },
    });
    return 'Database altered.';
  }

  dropStandbyLog(group: number): string {
    const found = this._standbyLogs.find((g) => g.group === group);
    if (found === undefined) return `${oracleError(ORACLE_ERRORS.ORA_01185, group)}`;
    this._standbyLogs = this._standbyLogs.filter((g) => g.group !== group);
    this.getBus().publish({
      topic: 'oracle.redo.standby-log-changed',
      payload: { ...this.ref(), group, members: found.members, sizeBytes: found.bytes, dropped: true },
    });
    return 'Database altered.';
  }

  // ── Parameters ───────────────────────────────────────────────────

  /** Tracks which parameters were explicitly changed via ALTER SYSTEM */
  private _modifiedParams: Set<string> = new Set();
  private _spfile = new ServerParameterFile();
  private _creationSpecified: ReadonlySet<string> = new Set();
  private _startupSpecified: ReadonlySet<string> = new Set();
  private readonly _updateComments = new Map<string, string>();

  private initParameters(): void {
    const p = this._parameters;
    const creation = databaseCreationParameterFile(this.config);
    for (const [name, value] of creation.valuesFor(this.config.sid)) p.set(name, value);

    // Core database identity
    p.set('db_unique_name', this.config.sid);
    p.set('instance_name', this.config.sid);
    p.set('service_names', this.config.serviceName);
    // Real Oracle always exposes this parameter; RAC membership
    // (RacClusterRegistry.joinOrCreateCluster) flips it to TRUE and
    // overrides instance_name to the node's own hostname.
    p.set('cluster_database', 'FALSE');

    p.set('undo_management', this.config.undoManagement);
    p.set('undo_retention', '900');
    p.set('sessions', String(derivedSessions(this.config.processes)));

    // Memory
    for (const automaticallyTuned of ['db_cache_size', 'shared_pool_size', 'java_pool_size', 'large_pool_size', 'streams_pool_size', 'memory_target', 'memory_max_target']) p.set(automaticallyTuned, '0');

    // Redo & archiving
    p.set('log_archive_format', defaultLogArchiveFormat());

    // Diagnostics
    p.set('background_dump_dest', `${ORACLE_CONFIG.HOME}/rdbms/log`);
    p.set('user_dump_dest', `${ORACLE_CONFIG.HOME}/rdbms/log`);
    p.set('core_dump_dest', `${diagnosticHome(this.config.sid)}/cdump`);
    p.set('spfile', parameterFilePath('spfile', this.config.sid));
    BROKER_CONFIGURATION_FILES.forEach(([name, prefix]) => p.set(name, brokerConfigurationFile(prefix, this.config.sid)));

    // NLS
    for (const unset of ['nls_calendar', 'nls_currency', 'nls_date_format', 'nls_date_language', 'nls_dual_currency', 'nls_iso_currency', 'nls_numeric_characters', 'nls_sort', 'nls_time_format', 'nls_time_tz_format', 'nls_timestamp_format', 'nls_timestamp_tz_format']) p.set(unset, '');
    p.set('nls_comp', 'BINARY');
    p.set('nls_length_semantics', 'BYTE');
    p.set('nls_nchar_conv_excp', 'FALSE');
    p.set('nls_characterset', 'AL32UTF8');
    p.set('nls_nchar_characterset', 'AL16UTF16');

    // Optimizer
    p.set('optimizer_mode', 'ALL_ROWS');
    p.set('optimizer_index_cost_adj', '100');
    p.set('optimizer_index_caching', '0');
    p.set('cursor_sharing', 'EXACT');
    p.set('statistics_level', 'TYPICAL');
    p.set('client_statistics_level', 'TYPICAL');
    p.set('result_cache_max_size', '0');

    // Security
    p.set('sec_case_sensitive_logon', 'TRUE');
    p.set('sec_max_failed_login_attempts', '10');
    p.set('sec_protocol_error_further_action', '(DROP,3)');
    p.set('sec_return_server_release_banner', 'FALSE');
    p.set('audit_syslog_level', '');
    p.set('audit_sys_operations', 'TRUE');
    p.set('os_authent_prefix', 'ops$');

    // Misc
    p.set('db_files', '200');
    p.set('recyclebin', 'ON');
    p.set('deferred_segment_creation', 'TRUE');
    p.set('filesystemio_options', 'setall');
    p.set('resource_limit', 'TRUE');
    p.set('parallel_max_servers', '40');
    p.set('parallel_min_servers', '0');

    // Environment (stored for SHOW PARAMETER lookups)
    p.set('oracle_home', ORACLE_CONFIG.HOME);
    p.set('oracle_sid', this.config.sid);
    p.set('oracle_base', ORACLE_CONFIG.BASE);

    for (const [k, v] of p) this._defaultParams.set(k, v);
    this._spfile = creation;
    this._creationSpecified = new Set(creation.valuesFor(this.config.sid).keys());
    this._startupSpecified = this._creationSpecified;
  }

  private _defaultParams: Map<string, string> = new Map();

  private _spfilePath: string | null = null;
  private _spfileModifiedAt = hostNowMs();

  get spfileModifiedAt(): number { return this._spfileModifiedAt; }

  get spfileInUse(): string | null { return this._spfilePath; }

  spfileWriteRefusal(scope: 'MEMORY' | 'SPFILE' | 'BOTH' | undefined): string | null {
    if (scope === 'MEMORY' || (scope === undefined && this._spfilePath === null)) return null;
    if (this._spfilePath === null) return ORACLE_ERRORS.ORA_32001;
    if (!this.hostFileIsMissing(this._spfilePath)) return null;
    return [oracleError(ORACLE_ERRORS.ORA_01565, this._spfilePath), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7)].join('\n');
  }

  private adoptMinimalParameters(): string | null {
    const file = new ServerParameterFile();
    for (const [name, value] of [
      ['compatible', this.config.compatibleVersion], ['control_files', `${ORACLE_CONFIG.DBS_DIR}/cntrl${this.config.sid}.dbf`],
      ['db_block_size', String(this.config.dbBlockSize)], ['db_name', RMAN_DUMMY_DATABASE], ['sga_target', RMAN_DUMMY_SGA_TARGET],
    ]) file.set(name, [value], null);
    this._spfile = file;
    this._spfilePath = null;
    return this.restartWithSpecifiedParameters();
  }

  private locateParameterFile(pfile: string | undefined): string | null {
    const own = parameterFilePath('spfile', this.config.sid);
    if (this._hostFileProbe === null || this._hostFileProbe(own) === null) { this._spfilePath = own; return null; }
    if (pfile !== undefined) {
      const given = this.readDeviceFile(pfile);
      if (given === null) return `${oracleError(ORACLE_ERRORS.LRM_00109, pfile)}\n${ORACLE_ERRORS.ORA_01078}`;
      return this.adoptPfile(given);
    }
    for (const path of [own, genericServerParameterFilePath()]) {
      const text = this.readDeviceFile(path);
      if (text === null) continue;
      this._spfile = ServerParameterFile.parse(text);
      this._spfilePath = path;
      return null;
    }
    const init = parameterFilePath('init', this.config.sid);
    const text = this.readDeviceFile(init);
    return text === null ? `${ORACLE_ERRORS.ORA_01078}\n${oracleError(ORACLE_ERRORS.LRM_00109, init)}` : this.adoptPfile(text);
  }

  private adoptPfile(text: string): string | null {
    const pfile = ServerParameterFile.parse(text);
    const redirected = pfile.valuesFor(this.config.sid).get('spfile');
    const target = redirected === undefined ? null : this.readDeviceFile(redirected);
    if (redirected !== undefined && target === null) {
      return [ORACLE_ERRORS.ORA_01078, oracleError(ORACLE_ERRORS.ORA_01565, redirected), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7)].join('\n');
    }
    this._spfile = target === null ? pfile : ServerParameterFile.parse(target);
    this._spfilePath = target === null ? null : redirected ?? null;
    return null;
  }

  private readParameterFile(pfile?: string): string | null {
    return this.locateParameterFile(pfile) ?? this.restartWithSpecifiedParameters();
  }

  private restartWithSpecifiedParameters(): string | null {
    const specified = this._spfile.valuesFor(this.config.sid);
    const format = specified.get('log_archive_format') || defaultLogArchiveFormat();
    if (!logArchiveFormatIsUnique(format)) return ORACLE_ERRORS.ORA_19905;
    const restarted = new Map<string, string>();
    for (const [name, value] of this._defaultParams) {
      if (!this._creationSpecified.has(name) || parameterDefinition(name) === undefined) restarted.set(name, value);
    }
    for (const [name, value] of specified) restarted.set(name, value);
    const databaseName = specified.get('db_name');
    if (databaseName !== undefined && databaseName !== this.config.sid && !specified.has('db_unique_name')) restarted.set('db_unique_name', databaseName);
    if (restarted.get('db_unique_name') !== this.config.sid && !specified.has('service_names')) restarted.set('service_names', restarted.get('db_unique_name') ?? this.config.serviceName);
    BROKER_CONFIGURATION_FILES.filter(([name]) => !specified.has(name)).forEach(([name, prefix]) => restarted.set(name, brokerConfigurationFile(prefix, restarted.get('db_unique_name') ?? this.config.sid)));
    if (!specified.has('sessions')) restarted.set('sessions', String(derivedSessions(Number(restarted.get('processes')))));
    restarted.set('spfile', this._spfilePath ?? '');
    this._parameters = restarted;
    this._startupSpecified = new Set(specified.keys());
    this._modifiedParams.clear();
    this._updateComments.clear();
    return null;
  }

  private _defaultPermanentTablespace = 'USERS';
  private _defaultTempTablespace = 'TEMP';

  getDefaultTablespace(kind: 'PERMANENT' | 'TEMPORARY'): string {
    return kind === 'PERMANENT' ? this._defaultPermanentTablespace : this._defaultTempTablespace;
  }

  setDefaultTablespace(kind: 'PERMANENT' | 'TEMPORARY', name: string): void {
    if (kind === 'PERMANENT') this._defaultPermanentTablespace = name.toUpperCase();
    else this._defaultTempTablespace = name.toUpperCase();
  }

  hasParameter(name: string): boolean {
    const key = name.toLowerCase();
    return this._parameters.has(key) || KNOWN_PARAMETER_NAMES.has(key) || key.startsWith('_') || /^log_archive_dest_(?:state_)?\d+$/.test(key);
  }

  resetParameter(name: string, scope?: 'MEMORY' | 'SPFILE' | 'BOTH', instanceSid: string = ALL_INSTANCES): void {
    this.atHostTime(() => {
      const key = name.toLowerCase();
      const effectiveScope = scope ?? 'SPFILE';
      if (!this.isTargetedBy(instanceSid)) {
        if (effectiveScope !== 'MEMORY' && this._spfile.reset(key, instanceSid)) this.writeServerParameterFile();
        return;
      }
      const oldValue = this._parameters.get(key);
      const baseline = this._defaultParams.get(key);
      if ((effectiveScope === 'MEMORY' || effectiveScope === 'BOTH') && baseline !== undefined) {
        this._parameters.set(key, baseline);
        this._updateComments.delete(key);
      }
      if ((effectiveScope === 'SPFILE' || effectiveScope === 'BOTH') && this._spfile.reset(key, instanceSid)) this.writeServerParameterFile();
      if (effectiveScope !== 'SPFILE') this._modifiedParams.delete(key);
      if (key === 'service_names' && effectiveScope !== 'SPFILE') this.followServiceNames(oldValue, this._parameters.get(key) ?? '');
      this.getBus().publish({
        topic: 'oracle.instance.parameter-changed',
        payload: { ...this.ref(), key, oldValue, newValue: this._parameters.get(key) ?? '', scope: effectiveScope },
      });
    });
  }

  getParameter(name: string): string | undefined {
    return this._parameters.get(name.toLowerCase());
  }

  private isTargetedBy(instanceSid: string): boolean {
    return instanceSid === ALL_INSTANCES || instanceSid === this.config.sid;
  }

  private writeSpfileParameter(key: string, value: string, comment: string | undefined, instanceSid: string): void {
    const bigInteger = parameterDefinition(key)?.type === BIG_INTEGER_PARAMETER;
    this._spfile.set(key, parameterItems(key, value).map((item) => (bigInteger ? parameterBytes(item) : item)), comment ?? null, instanceSid);
    this.writeServerParameterFile();
  }

  setParameter(name: string, value: string, scope?: 'MEMORY' | 'SPFILE' | 'BOTH', comment?: string, instanceSid: string = ALL_INSTANCES): void {
    this.atHostTime(() => {
      const key = name.toLowerCase();
      const written = scope ?? this.defaultParameterScope();
      if (!this.isTargetedBy(instanceSid)) {
        if (written !== 'MEMORY') this.writeSpfileParameter(key, value, comment, instanceSid);
        return;
      }
      const effectiveScope = written;
      const oldValue = this._parameters.get(key);
      if (effectiveScope === 'MEMORY' || effectiveScope === 'BOTH') {
        this._parameters.set(key, value);
        if (comment === undefined) this._updateComments.delete(key);
        else this._updateComments.set(key, comment);
      }
      if (effectiveScope === 'SPFILE' || effectiveScope === 'BOTH') {
        this.writeSpfileParameter(key, value, comment, instanceSid);
      }
      if (effectiveScope !== 'SPFILE') this._modifiedParams.add(key);
      if (key === 'service_names' && effectiveScope !== 'SPFILE') this.followServiceNames(oldValue, value);
      if (key === 'dg_broker_start' && effectiveScope !== 'SPFILE') this.syncBrokerProcesses();
      this.getBus().publish({
        topic: 'oracle.instance.parameter-changed',
        payload: { ...this.ref(), key, oldValue, newValue: value, scope: effectiveScope },
      });
      const destination = /^log_archive_dest_(?:state_)?(\d+)$/.exec(key)?.[1];
      if (destination !== undefined && this._state === 'OPEN' && this._databaseRole === 'PRIMARY' && effectiveScope !== 'SPFILE') {
        this.askStandbys(this.standbyDestinations().filter(({ destId }) => destId === Number(destination)));
      }
    });
  }

  getAllParameters(): Map<string, string> {
    return new Map(this._parameters);
  }

  getSpfileParameters(): Map<string, string> {
    return this._spfile.valuesFor(this.config.sid);
  }

  serverParameterFile(): ServerParameterFile {
    return new ServerParameterFile(this._state !== 'SHUTDOWN' && this._spfilePath === null ? [] : this._spfile.entries());
  }

  serverParameterFilePath(): string {
    return this._spfilePath ?? parameterFilePath('spfile', this.config.sid);
  }

  private defaultParameterScope(): 'MEMORY' | 'BOTH' {
    return this._state !== 'SHUTDOWN' && this._spfilePath === null ? 'MEMORY' : 'BOTH';
  }

  spfileSpecifies(name: string, instanceSid: string = ALL_INSTANCES): boolean {
    return this._spfile.has(name.toLowerCase(), instanceSid);
  }

  adoptServerParameterFile(file: ServerParameterFile): void {
    this._spfile = new ServerParameterFile(file.entries());
  }

  wasSpecifiedAtStartup(name: string): boolean {
    return this._startupSpecified.has(name.toLowerCase());
  }

  parameterUpdateComment(name: string): string | null {
    return this._updateComments.get(name.toLowerCase()) ?? null;
  }

  memoryParameterFile(target: 'PFILE' | 'SPFILE'): string {
    const values = effectiveParameterValues(this);
    const lines: MemoryParameterLine[] = [];
    for (const entry of this._spfile.entries()) {
      if (entry.scope !== this.config.sid || !isInstanceTunedParameter(entry.name)) continue;
      const value = entry.values.join(',');
      lines.push({ name: entry.name, value: /^\d+$/.test(value) ? bytesDisplay(value) : value, ...(entry.comment === null ? {} : { comment: entry.comment }) });
    }
    const written = new Set([...this._startupSpecified, ...this._modifiedParams, ...PARAMETERS_THE_INSTANCE_WRITES_FROM_MEMORY.keys()]);
    for (const name of written) {
      const definition = parameterDefinition(name);
      const value = this._parameters.get(name) ?? values.get(name);
      if (value === undefined || (definition === undefined && !name.startsWith('_'))) continue;
      if (value === '' && !this._startupSpecified.has(name) && !this._modifiedParams.has(name)) continue;
      const items = parameterItems(name, value);
      items.forEach((item, index) => {
        const shown = definition?.type === BIG_INTEGER_PARAMETER ? bytesDisplay(parameterBytes(item))
          : definition?.type === BOOLEAN_PARAMETER ? item.toUpperCase() : item;
        const comment = index === items.length - 1 ? PARAMETERS_THE_INSTANCE_WRITES_FROM_MEMORY.get(name) : undefined;
        lines.push({ name, value: shown, ...(comment === undefined ? {} : { comment }) });
      });
    }
    const header = target === 'PFILE'
      ? `# Oracle init.ora parameter file generated by instance ${this.config.sid} on ${parameterFileTimestamp(hostWallDate(this._hostClock))}`
      : null;
    return renderMemoryParameterFile(lines, target === 'SPFILE' ? `${ALL_INSTANCES}.` : '', header);
  }

  private recordTunedMemory(): void {
    const sid = this.config.sid;
    const tuned: ReadonlyArray<readonly [string, number | string, string?]> = [
      ['__data_transfer_cache_size', 0],
      ['__db_cache_size', this.sga.size(DEFAULT_BUFFER_CACHE)],
      ['__inmemory_ext_roarea', 0],
      ['__inmemory_ext_rwarea', 0],
      ['__java_pool_size', this.sga.size(JAVA_POOL)],
      ['__large_pool_size', this.sga.size(LARGE_POOL)],
      ['__oracle_base', ORACLE_CONFIG.BASE, 'ORACLE_BASE set from environment'],
      ['__pga_aggregate_target', Number(parameterBytes(this._parameters.get('pga_aggregate_target') ?? '0')) || 0],
      ['__sga_target', this.sga.targetSize],
      ['__shared_io_pool_size', this.sga.size(SHARED_IO_POOL)],
      ['__shared_pool_size', this.sga.size(SHARED_POOL)],
      ['__streams_pool_size', this.sga.size(STREAMS_POOL)],
      ['__unified_pga_pool_size', 0],
    ];
    for (const [name, value, comment] of tuned) this._spfile.set(name, [String(value)], comment ?? null, sid);
    this.writeServerParameterFile();
  }

  private writeServerParameterFile(): void {
    if (this._spfilePath === null || this.hostFileIsMissing(this._spfilePath)) return;
    this._spfileModifiedAt = this._hostClock.nowMs();
    this.getBus().publish({
      topic: 'oracle.instance.spfile-written',
      payload: { ...this.ref(), path: this.serverParameterFilePath(), text: this._spfile.render() },
    });
  }

  isParameterModified(name: string): boolean {
    return this._modifiedParams.has(name.toLowerCase());
  }

  sgaReport(): string[] {
    return [
      `Total System Global Area ${padToWidth(String(this.sga.totalSize()), 10, 'right')} bytes`,
      ...this.sga.areas().map((area) => `${padToWidth(area.name, 24)} ${padToWidth(String(area.bytes), 10, 'right')} bytes`),
    ];
  }

  parameterChangeRefusal(name: string, value: string, scope?: 'MEMORY' | 'SPFILE' | 'BOTH'): string | null {
    if (name.toLowerCase() === 'resource_manager_plan') return this.resourceManager.planParameterRefusal(value, (scope ?? (this.spfileInUse === null ? 'MEMORY' : 'BOTH')) !== 'MEMORY');
    if (/^dg_broker_config_file[12]$/i.test(name) && this.brokerRunning) {
      this.logAlert(`Cannot change ${name.toLowerCase()} when dg_broker_start is set to TRUE`);
      return `${ORACLE_ERRORS.ORA_02097}\n${ORACLE_ERRORS.ORA_16573}`;
    }
    return this.resizeMemory(name, value);
  }

  resizeMemory(name: string, value: string): string | null {
    return this.atHostTime(() => {
      const refused = this.sga.resize(name, value, this.config.dbBlockSize, effectiveParameterValues(this), hostNowDate());
      const key = name.toLowerCase();
      if (refused === null && (key === 'sga_target' || SGA_COMPONENTS.some((component) => component.parameter === key))) this.recordTunedMemory();
      return refused;
    });
  }

  private adoptSyslogLevels(): string | null {
    for (const name of SYSLOG_LEVEL_PARAMETERS) {
      const given = this.getParameter(name) ?? '';
      if (given === '') continue;
      if (SyslogLevel.parse(given) === null) return ORACLE_ERRORS.ORA_32028;
      this._parameters.set(name, given.toUpperCase());
    }
    return null;
  }

  private allocateSga(now: Date): string | null {
    const values = effectiveParameterValues(this);
    const maximumSpecified = this._spfile.valuesFor(this.config.sid).has('sga_max_size');
    if (!maximumSpecified) values.delete('sga_max_size');
    const refused = this.sga.allocate(values, this.config.dbBlockSize, now);
    if (refused !== null) return refused;
    if (!maximumSpecified) this._parameters.set('sga_max_size', String(this.sga.maximumTarget));
    this.recordTunedMemory();
    return null;
  }

  // ── Alert log ────────────────────────────────────────────────────

  private logAlert(message: string): void {
    const line = this._alertLog.append(message);
    this.getBus().publish({
      topic: 'oracle.instance.alert-log-entry-added',
      payload: { ...this.ref(), line, text: message },
    });
  }

  logAlertEvent(message: string): void {
    this.atHostTime(() => {
      this.logAlert(message);
    });
  }

  logDdl(sessionSid: number, text: string): void {
    const entry = this.ddlLog.entry(sessionSid, this._serverProcesses.get(sessionSid)?.pid ?? null, text);
    this.getBus().publish({ topic: 'oracle.instance.ddl-logged', payload: { ...this.ref(), entry } });
  }

  noteDiagnosticMessageOf(sessionSid: number): void {
    this.ddlLog.noteMessage(sessionSid);
  }

  getAlertLog(): string[] {
    return this._alertLog.fileLines();
  }

  alertLog(): AlertLog {
    return this._alertLog;
  }

  getListenerLog(): import('./listener/ListenerControl').ListenerConnectionLogEntry[] {
    return [...this._listener.getConnectionLog()];
  }

  // ── Archive log mode ─────────────────────────────────────────────

  /** Supplemental-log toggles, mutated by ALTER DATABASE / TABLE … SUPPLEMENTAL LOG. */
  private _supplementalLog = { min: 'NO' as 'NO' | 'YES' | 'IMPLICIT', pk: false, ui: false, fk: false, all: false };
  /** FORCE LOGGING toggle, mutated by ALTER DATABASE FORCE LOGGING. */
  private _forceLogging = false;
  /** FLASHBACK ON toggle. */
  private _flashbackOn = false;

  get archiveLogMode(): boolean { return this._archiveLogMode; }
  get supplementalLog(): { min: 'NO' | 'YES' | 'IMPLICIT'; pk: boolean; ui: boolean; fk: boolean; all: boolean } {
    return { ...this._supplementalLog };
  }
  get forceLogging(): boolean { return this._forceLogging; }
  get flashbackOn(): boolean { return this._flashbackOn; }

  setSupplementalLog(patch: Partial<{ min: 'NO' | 'YES' | 'IMPLICIT'; pk: boolean; ui: boolean; fk: boolean; all: boolean }>): void {
    this._supplementalLog = { ...this._supplementalLog, ...patch };
  }
  setForceLogging(on: boolean): void { this._forceLogging = on; }
  get flashbackMode(): 'YES' | 'NO' | 'RESTORE POINT ONLY' {
    return this._flashbackOn ? 'YES' : this.guaranteedRestorePoints().length > 0 ? 'RESTORE POINT ONLY' : 'NO';
  }

  private readonly _flashbackLogs = new FlashbackLogs();

  getFlashbackLogs(): readonly FlashbackLogEntry[] { return this._flashbackLogs.held(this._incarnations); }

  getFlashbackLogFiles(): readonly FlashbackLogFile[] { return this._flashbackLogs.allocated; }

  noteFlashbackImage(bytes: number): { readonly entry: FlashbackLogEntry; readonly created: FlashbackLogFile | null } {
    const moment = { scn: this._currentScn, timeMs: hostNowMs(), bytes, incarnation: this.getCurrentIncarnation().key };
    const recorded = this._flashbackLogs.record(moment, () =>
      omfFlashbackLogPath(this.getParameter('db_recovery_file_dest') ?? '', this.getParameter('db_unique_name') ?? this.config.sid));
    this.releaseFlashbackLogs();
    return recorded;
  }

  private guaranteedRestorePoints(): RestorePoint[] { return this._restorePoints.filter(point => point.guarantee); }

  private releaseFlashbackLogs(): void {
    const retentionMs = Number(this.getParameter('db_flashback_retention_target') ?? '1440') * 60_000;
    const discarded: DiscardedFlashbackLogs = this._flashbackLogs.discardBefore(this._flashbackOn ? hostNowMs() - retentionMs : null, this.guaranteedRestorePoints());
    if (discarded.entries.length === 0) return;
    for (const file of discarded.files) this.logAlert(`Deleted Oracle managed file ${file.path}`);
    this.getBus().publish({
      topic: 'oracle.flashback.logs-discarded',
      payload: { ...this.ref(), images: discarded.entries.map(entry => entry.seq), files: discarded.files.map(file => file.path) },
    });
  }

  private syncRecoveryWriter(): void {
    if (this.flashbackMode === 'NO') this.stopOptionalBackgroundProcess(RECOVERY_WRITER);
    else this.startOptionalBackgroundProcess(RECOVERY_WRITER);
  }

  setFlashbackMode(on: boolean): string {
    const refused = (reason: string): string => `${ORACLE_ERRORS.ORA_38706}\n${reason}`;
    if (on && !this._archiveLogMode) return refused(ORACLE_ERRORS.ORA_38707);
    if (on && !this.getParameter('db_recovery_file_dest')) return refused(ORACLE_ERRORS.ORA_38709);
    if (on && this._flashbackOn) return refused(ORACLE_ERRORS.ORA_38713);
    if (this._flashbackOn === on) return 'Database altered.';
    this._flashbackOn = on;
    this.syncRecoveryWriter();
    if (on) this.getBus().publish({ topic: 'oracle.flashback.image-requested', payload: this.ref() });
    else this.releaseFlashbackLogs();
    this.logAlert(on ? `Flashback Database Enabled at SCN ${this._currentScn}` : 'Flashback Database Disabled');
    return 'Database altered.';
  }

  private _changeTracking: ChangeTrackingFile | null = null;

  get changeTracking(): { readonly path: string; readonly sizeBytes: number } | null {
    return this._changeTracking;
  }

  enableBlockChangeTracking(requestedPath: string | null, reuse: boolean, sizeBytes: number): string {
    if (this._state !== 'MOUNT' && this._state !== 'OPEN') return ORACLE_ERRORS.ORA_01507;
    if (this._changeTracking !== null) return ORACLE_ERRORS.ORA_19752;
    const createFileDest = this.getParameter('db_create_file_dest') ?? '';
    if (requestedPath === null && createFileDest === '') return ORACLE_ERRORS.ORA_19773;
    const managed = requestedPath === null;
    const path = requestedPath ?? omfChangeTrackingPath(createFileDest, this.getParameter('db_unique_name') ?? this.config.sid);
    let refusal: Errno | null = null;
    this.getBus().publish({
      topic: 'oracle.block-change-tracking.file-requested',
      payload: { ...this.ref(), path, sizeBytes, reuse, managed, refuse: (errno: Errno) => { refusal = errno; } },
    });
    if (refusal !== null) return changeTrackingCreationFailure(path, refusal);
    this._changeTracking = new ChangeTrackingFile(path, sizeBytes, this.advanceScn());
    this.startOptionalBackgroundProcess(CHANGE_TRACKING_WRITER);
    return 'Database altered.';
  }

  disableBlockChangeTracking(): string {
    if (this._state !== 'MOUNT' && this._state !== 'OPEN') return ORACLE_ERRORS.ORA_01507;
    if (this._changeTracking === null) return ORACLE_ERRORS.ORA_19759;
    const { path } = this._changeTracking;
    this._changeTracking = null;
    this.stopOptionalBackgroundProcess(CHANGE_TRACKING_WRITER);
    this.getBus().publish({ topic: 'oracle.block-change-tracking.file-removed', payload: { ...this.ref(), path } });
    return 'Database altered.';
  }

  switchChangeTrackingBitmap(): void {
    this._changeTracking?.switchBitmap(this.advanceScn());
  }

  changeTrackingCovers(parentCheckpointScn: number): boolean {
    return this._changeTracking?.covers(parentCheckpointScn) ?? false;
  }

  restartChangeTracking(): void {
    this._changeTracking?.restart(this.advanceScn());
  }

  private _brokerCommandPort: ((command: string) => string) | null = null;

  get brokerRunning(): boolean {
    return this._backgroundProcesses.some(({ name }) => name === BROKER_MONITOR);
  }

  private brokerConfigurationFiles(): string[] {
    return BROKER_CONFIGURATION_FILES.map(([name]) => this.getParameter(name) ?? '').filter((path) => path !== '');
  }

  private syncBrokerProcesses(): void {
    const wanted = this._state !== 'SHUTDOWN' && (this.getParameter('dg_broker_start') ?? '').toUpperCase() === 'TRUE';
    if (wanted === this.brokerRunning) return;
    if (!wanted) {
      [FAST_START_FAILOVER_PINGER, ...BROKER_NET_SLAVES, BROKER_RESOURCE_GUARD, BROKER_INSTANCE_SLAVE, BROKER_MONITOR].forEach((name) => this.stopOptionalBackgroundProcess(name));
      this.logAlert('Completed: Data Guard Broker shutdown');
      return;
    }
    this.getBus().publish({ topic: 'oracle.dataguard.broker-files-requested', payload: { ...this.ref(), paths: this.brokerConfigurationFiles() } });
    this.startLoggedBackgroundProcess(BROKER_MONITOR);
    this.logAlert('Starting Data Guard Broker (DMON)');
    this.startLoggedBackgroundProcess(BROKER_INSTANCE_SLAVE);
  }

  guardBrokerResources(pingsForFastStartFailover: boolean): void {
    if (!this.brokerRunning) return;
    this.startLoggedBackgroundProcess(BROKER_RESOURCE_GUARD);
    BROKER_NET_SLAVES.forEach((name) => this.startOptionalBackgroundProcess(name));
    if (pingsForFastStartFailover) this.startOptionalBackgroundProcess(FAST_START_FAILOVER_PINGER);
    else this.stopOptionalBackgroundProcess(FAST_START_FAILOVER_PINGER);
  }

  private startLoggedBackgroundProcess(name: string): void {
    if (this._backgroundProcesses.some((process) => process.name === name)) return;
    this.logAlert(`Starting background process ${name}`);
    this.startOptionalBackgroundProcess(name);
    const started = this._backgroundProcesses.find((process) => process.name === name);
    if (started !== undefined) this.logAlert(`${name} started with pid=${started.orapid}, OS id=${started.pid} `);
  }

  private startOptionalBackgroundProcess(name: string): void {
    if (this._state === 'SHUTDOWN' || this._backgroundProcesses.some(process => process.name === name)) return;
    const process = this.spawnBackgroundProcess(name, this.freeBackgroundSidFromTop());
    this._backgroundProcesses.push(process);
    this.getBus().publish({
      topic: 'oracle.instance.background-process-started',
      payload: { ...this.ref(), name: process.name, pid: process.pid, sessionSid: process.sid, description: process.description },
    });
  }

  private stopOptionalBackgroundProcess(name: string): void {
    const process = this._backgroundProcesses.find(candidate => candidate.name === name);
    if (process === undefined) return;
    this._backgroundProcesses = this._backgroundProcesses.filter(candidate => candidate !== process);
    this._osProcesses.reap(process.pid);
    this.getBus().publish({ topic: 'oracle.instance.background-process-stopped', payload: { ...this.ref(), name: process.name, pid: process.pid } });
  }

  convertToPhysicalStandby(): string {
    if (this._state !== 'MOUNT') return ORACLE_ERRORS.ORA_01126;
    this.setDatabaseRole('PHYSICAL STANDBY');
    this._endOfRedo = 'APPLIED';
    this._activated = false;
    this._standbyScn = null;
    this.resumeStandbyFromFlashback();
    this._resetlogsRequired = false;
    return 'Database altered.';
  }

  private resumeStandbyFromFlashback(): void {
    const scn = this._flashedBackToScn;
    if (scn === undefined) return;
    this._standbyScn = scn;
    this._appliedRedoScn = scn;
    this._currentScn = scn;
    this._datafileSettler?.(scn);
    this._flashedBackToScn = undefined;
    this._recoveredThroughScn = undefined;
    this._resetlogsRequired = false;
  }

  private _restorePoints: RestorePoint[] = [];

  getRestorePoints(): readonly RestorePoint[] {
    return [...this._restorePoints.filter(point => point.preserved), ...this._restorePoints.filter(point => !point.preserved)];
  }

  restorePointStorageBytes(point: RestorePoint): number {
    const pin = point.guarantee ? this._flashbackLogs.pinOf(point) : undefined;
    const files = this.getFlashbackLogFiles();
    return pin === undefined ? 0 : files.slice(files.findIndex(file => file.path === pin.file)).length * FLASHBACK_LOG_BYTES;
  }

  createRestorePoint(name: string, options: RestorePointOptions): string {
    const upper = name.toUpperCase();
    if (this._restorePoints.some(p => p.name === upper)) return oracleError(ORACLE_ERRORS.ORA_38778, upper);
    const refused = (reason: string): string => `${oracleError(ORACLE_ERRORS.ORA_38784, upper)}\n${reason}`;
    const { asOf, guarantee } = options;
    if (asOf !== undefined && guarantee) return ORACLE_ERRORS.ORA_38864;
    const asked = asOf === undefined ? undefined : asOf.kind === 'SCN' ? asOf.value : asOf.value > this._hostClock.nowMs() ? Number.POSITIVE_INFINITY : this.scnAt(asOf.value) ?? 0;
    if (asked !== undefined && asked > this._currentScn) return refused(ORACLE_ERRORS.ORA_38865);
    if (asked !== undefined && asked < this.getCurrentIncarnation().resetScn) return refused(ORACLE_ERRORS.ORA_38866);
    if (guarantee && !this._archiveLogMode) return refused(ORACLE_ERRORS.ORA_38785);
    if (guarantee && !this.getParameter('db_recovery_file_dest')) return refused(ORACLE_ERRORS.ORA_38786);
    this._restorePoints.push({
      name: upper, scn: asked ?? this.advanceScn(), time: hostNowDate(), guarantee, preserved: guarantee || options.preserve === true,
      incarnation: this.getCurrentIncarnation().key,
      ...(asOf?.kind === 'TIMESTAMP' ? { restorePointTime: new Date(asOf.value) } : {}),
    });
    if (guarantee) {
      this.syncRecoveryWriter();
      this.getBus().publish({ topic: 'oracle.flashback.image-requested', payload: this.ref() });
    }
    this.logAlert(`Created ${guarantee ? 'guaranteed ' : ''}restore point ${upper}`);
    return 'Restore point created.';
  }

  dropRestorePoint(name: string): string {
    const upper = name.toUpperCase();
    if (!this._restorePoints.some(p => p.name === upper)) return oracleError(ORACLE_ERRORS.ORA_38780, upper);
    this._restorePoints = this._restorePoints.filter(p => p.name !== upper);
    this.releaseFlashbackLogs();
    this.syncRecoveryWriter();
    this.logAlert(`Drop restore point ${upper}`);
    return 'Restore point dropped.';
  }

  private _flashedBackToScn: number | undefined;
  private _datafileRewinder: ((checkpoint: { readonly scn: number; readonly timeMs: number }) => void) | null = null;
  setDatafileRewinder(rewinder: (checkpoint: { readonly scn: number; readonly timeMs: number }) => void): void { this._datafileRewinder = rewinder; }

  get flashedBack(): boolean { return this._flashedBackToScn !== undefined; }

  private _laterTablespaceRemover: ((scn: number) => readonly RemovedTablespace[]) | null = null;
  setLaterTablespaceRemover(remover: (scn: number) => readonly RemovedTablespace[]): void { this._laterTablespaceRemover = remover; }

  private dropTablespacesCreatedAfter(scn: number): void {
    for (const removed of this._laterTablespaceRemover?.(scn) ?? []) {
      this.getBus().publish({ topic: 'oracle.storage.tablespace-dropped', payload: { ...this.ref(), ...removed, removeDatafiles: true } });
    }
  }

  recoveredToTheEnd(): void {
    if (this._flashedBackToScn === undefined) return;
    this._flashedBackToScn = undefined;
    this._recoveredThroughScn = undefined;
    this._resetlogsRequired = false;
  }

  private flashbackScnOf(target: FlashbackTarget): number | string {
    if (target.kind === 'RESTORE_POINT') {
      const point = this._restorePoints.find(candidate => candidate.name === target.name);
      if (point === undefined) return oracleError(ORACLE_ERRORS.ORA_38780, target.name);
      if (!this._flashbackOn && !point.guarantee) return oracleError(ORACLE_ERRORS.ORA_38782, target.name);
      return target.before ? point.scn - 1 : point.scn;
    }
    const pinned = target.kind === 'SCN' && !target.before && this.guaranteedRestorePoints().some(point => point.scn === target.value);
    if (!this._flashbackOn && !pinned) return ORACLE_ERRORS.ORA_38726;
    if (target.kind === 'RESETLOGS') return this.getCurrentIncarnation().resetScn - 2;
    if (target.kind === 'SCN') return target.before ? target.value - 1 : target.value;
    const instant = target.before ? target.value - 1 : target.value;
    return Math.max(this.scnAt(instant) ?? 0, this.getFlashbackLogs().filter(log => log.timeMs <= instant).at(-1)?.scn ?? 0);
  }

  flashbackDatabase(target: FlashbackTarget): string {
    if (this._state !== 'MOUNT') return ORACLE_ERRORS.ORA_38757;
    const wanted = this.flashbackScnOf(target);
    if (typeof wanted === 'string') return wanted;
    const through = Math.min(wanted, this._currentScn);
    const entry = this.getFlashbackLogs().filter(log => log.scn <= through).at(-1);
    if (entry === undefined) return ORACLE_ERRORS.ORA_38729;
    this.logAlert('Flashback Restore Start');
    let restored = false;
    this.getBus().publish({
      topic: 'oracle.flashback.restore-requested',
      payload: { ...this.ref(), image: entry.seq, file: entry.file, accept: (ok: boolean) => { restored = ok; } },
    });
    if (!restored) return ORACLE_ERRORS.ORA_38754;
    this.logAlert('Flashback Restore Complete');
    this.markIncompleteRecovery(through);
    this._flashedBackToScn = through;
    this._datafileRewinder?.({ scn: through, timeMs: this.timeOfScn(through) ?? entry.timeMs });
    if (this._databaseRole === 'PHYSICAL STANDBY') this.resumeStandbyFromFlashback();
    return 'Flashback complete.';
  }

  setArchiveLogMode(enabled: boolean): string {
    return this.atHostTime(() => {
      if (this._state !== 'MOUNT') {
        return ORACLE_ERRORS.ORA_01126;
      }
      if (!enabled && this._flashbackOn) return ORACLE_ERRORS.ORA_38774;
      if (!enabled && this.guaranteedRestorePoints().length > 0) return ORACLE_ERRORS.ORA_38781;
      this._archiveLogMode = enabled;
      this.logAlert(`Archive log mode ${enabled ? 'enabled' : 'disabled'}`);
      return 'Database altered.';
    });
  }

  // ── Version ──────────────────────────────────────────────────────

  getVersionBanner(): string[] {
    return [
      'Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production',
      ORACLE_HOME_VERSION_LINE,
    ];
  }

  // ── Listener ────────────────────────────────────────────────────

  private readonly _listener = this.createListener(DEFAULT_LISTENER);
  private readonly _namedListeners = new Map<string, ListenerControl>();

  private createListener(name: string): ListenerControl {
    const listener = new ListenerControl({
      name,
      sid: () => this.config.sid,
      instanceState: () => this._state,
      registeredServices: () => this.servicesRegisteredWith(name),
      writeFile: (path, content) => this.writeDeviceFile(path, content),
      hostClock: () => this._hostClock,
      hostName: () => this.hostName(),
      readFile: (path) => this.readDeviceFile(path),
      resolveHost: (name) => this._hostResolver(name),
    });
    listener.setLogSink(() => {
      this.getBus().publish({ topic: 'oracle.listener.connection-logged', payload: { ...this.ref(), listener: name } });
    });
    return listener;
  }

  registerServices(): void {
    for (const listener of [this._listener, ...this._namedListeners.values()]) listener.requestRegistration();
  }

  private servicesRegisteredWith(name: string): string[] {
    if (sameListener(name, DEFAULT_LISTENER)) return this.listenerRegisteredServices();
    const port = this._namedListeners.get(name.toUpperCase())?.port;
    const local = this.getParameter('local_listener') ?? '';
    const reached = readConnectAddresses(local).some((address) => address.port === port);
    return reached ? this.listenerRegisteredServices() : [];
  }

  get listener(): ListenerControl { return this._listener; }

  listenerNamed(name: string): ListenerControl | null {
    return sameListener(name, DEFAULT_LISTENER) ? this._listener : this._namedListeners.get(name.toUpperCase()) ?? null;
  }

  allListeners(): readonly ListenerControl[] {
    return [this._listener, ...this._namedListeners.values()];
  }

  listenerServing(port: number, protocol: 'tcp' | 'tcps' = 'tcp'): ListenerControl | null {
    const candidates = this.allListeners().filter(listener => (protocol === 'tcps' ? listener.tcpsPort : listener.port) === port);
    return candidates.find(listener => listener.running) ?? candidates[0] ?? null;
  }

  get listenerStatus(): 'running' | 'stopped' {
    return this._listener.running ? 'running' : 'stopped';
  }

  listenerParameterFile(): ListenerParameterFile {
    return { path: LISTENER_PARAMETER_FILE, content: this.readDeviceFile(LISTENER_PARAMETER_FILE) };
  }

  startListener(alias: string = DEFAULT_LISTENER, file: ListenerParameterFile = this.listenerParameterFile()): string {
    return this.atHostTime(() => {
      const listener = this.listenerNamed(alias) ?? this.createListener(alias);
      if (listener.running) return oracleError(TNS_ERRORS.TNS_01106, listener.alias);
      if (listener !== this._listener) this._namedListeners.set(alias.toUpperCase(), listener);
      if (!listener.start(alias, file)) return listener.failedStartTranscript().join('\n');
      this.publishListenerState(listener, 'running');
      listener.announceStart();
      return listener.startTranscript().join('\n');
    });
  }

  stopListener(name: string = DEFAULT_LISTENER): string {
    return this.atHostTime(() => {
      const listener = this.listenerNamed(name);
      if (listener === null || !listener.stop()) return TNS_ERRORS.TNS_12541;
      this.publishListenerState(listener, 'stopped');
      return 'The command completed successfully';
    });
  }

  private publishListenerState(listener: ListenerControl, state: 'running' | 'stopped'): void {
    const endpoint = state === 'running' ? `(ADDRESS=(PROTOCOL=tcp)(HOST=${listener.endpointHost})(PORT=${listener.port}))` : '';
    this.getBus().publish({
      topic: 'oracle.listener.event',
      payload: { ...this.ref(), listener: listener.name, state, endpoint, port: listener.port },
    });
  }

  getListenerStatus(): string {
    return (this._listener.running ? this._listener.statusBody() : this._listener.notRunningBody()).join('\n');
  }

  // ── Configuration file content ─────────────────────────────────

  getInitOraContent(): string {
    return databaseCreationParameterFile(this.config).render();
  }

  getTnsNamesContent(): string {
    return [
      `${this.config.sid} =`,
      `  (DESCRIPTION =`,
      `    (ADDRESS = (PROTOCOL = TCP)(HOST = localhost)(PORT = ${ORACLE_CONFIG.PORT}))`,
      `    (CONNECT_DATA =`,
      `      (SERVER = DEDICATED)`,
      `      (SERVICE_NAME = ${this.config.sid})`,
      `    )`,
      `  )`,
    ].join('\n');
  }

  getListenerOraContent(): string {
    return [
      `LISTENER =`,
      `  (DESCRIPTION_LIST =`,
      `    (DESCRIPTION =`,
      `      (ADDRESS = (PROTOCOL = TCP)(HOST = 0.0.0.0)(PORT = 1521))`,
      `    )`,
      `  )`,
      ``,
      `SID_LIST_LISTENER =`,
      `  (SID_LIST =`,
      `    (SID_DESC =`,
      `      (GLOBAL_DBNAME = ${this.config.sid})`,
      `      (ORACLE_HOME = /u01/app/oracle/product/19c/dbhome_1)`,
      `      (SID_NAME = ${this.config.sid})`,
      `    )`,
      `  )`,
      ``,
      `ADR_BASE_LISTENER = /u01/app/oracle`,
    ].join('\n');
  }
}
