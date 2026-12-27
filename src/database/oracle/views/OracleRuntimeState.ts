import type { CursorBind } from '../cursor/CursorBinds';
import type { OracleBlockCorruptionType } from '../events';
import { hostNowMs } from '../time/OracleHostClock';
import type { BackupDatafileRecord, RmanOutputLine, RmanStatusKey, RmanStatusRow } from '../events';
import { StatisticsLedger } from '../statistics/SystemStatistics';
/**
 * OracleRuntimeState — event-fed collections that back the dynamic
 * V$/GV$/DBA_HIST_ views.
 *
 * The runtime state is intentionally *passive*: it owns the data
 * structures (sessions, waits, locks, sql cache, latches, …) but never
 * decides when they change. Mutations are driven by actors subscribed to
 * the same `oracle.*` event bus the instance publishes to — see
 * `actors/OracleRuntimeStateActor.ts`.
 *
 * View files read snapshots from this object. They never reach back into
 * the storage or instance to invent rows; if a view has no event source
 * yet, it returns its static schema-only empty set.
 */



export interface RuntimeSessionRecord {
  sessionId: string;
  sid: number;
  serial: number;
  username: string;
  schema: string;
  role?: string;
  program: string;
  type: 'USER' | 'BACKGROUND';
  status: 'ACTIVE' | 'INACTIVE';
  logonTime: number;
  inTransaction: boolean;
}

export interface RuntimeWaitRecord {
  sid: number;
  event: string;
  waitClass: string;
  seq: number;
  waitTimeMicros: number;
  timestamp: number;
}

export interface RuntimePlanLine {
  lineId: number;
  depth: number;
  operation: string;
  options: string;
  objectOwner: string | null;
  objectName: string | null;
  cardinality: number;
  cost: number;
}

export interface RuntimeSqlRecord {
  sqlId: string;
  hashValue: number;
  commandType: number;
  text: string;
  parsingSchema: string;
  module: string | null;
  action: string | null;
  parseCalls: number;
  executions: number;
  elapsedMicros: number;
  cpuMicros: number;
  bufferGets: number;
  diskReads: number;
  rowsProcessed: number;
  firstLoadTime: number;
  lastLoadTime: number;
  loads: number;
  invalidations: number;
  invalidated: boolean;
  binds: readonly CursorBind[];
  bindsCapturedAt: number;
}

export interface RuntimeTransactionRecord {
  txId: number;
  sessionId: string;
  startedAt: number;
  status: 'ACTIVE' | 'COMMITTED' | 'ROLLED_BACK';
  usedUblk: number;
  usedUrec: number;
  readOnly: boolean;
  name: string | null;
}

export interface RuntimeLockRecord {
  sid: number;
  sessionId: string;
  type: string;
  id1: number;
  id2: number;
  lmode: number;
  request: number;
  block: number;
  schema: string;
  table: string;
}

export interface RuntimeArchivedLogRecord {
  recid: number;
  name: string;
  sequence: number;
  thread: number;
  resetlogsId: number;
  firstScn: number;
  nextScn: number;
  firstTime: number;
  nextTime: number;
  blocks?: number;
  deleted?: boolean;
  expired?: boolean;
  unavailable?: boolean;
  creator?: string;
  registrar?: string;
  endOfRedo?: boolean;
}

export interface RuntimeShippedLogRecord extends RuntimeArchivedLogRecord {
  readonly destId: number;
}

export interface RuntimeLogHistoryRecord {
  recid: number;
  thread: number;
  sequence: number;
  firstScn: number;
  firstTime: number;
  nextScn: number;
  nextTime: number;
  resetlogsId: number;
}

export interface RuntimeBlockCorruptionRecord {
  fileNo: number;
  block: number;
  blocks: number;
  changeScn: number;
  type: OracleBlockCorruptionType;
  seenByBackup?: boolean;
}

export interface RuntimeBackupCorruptionRecord {
  recid: number;
  setStamp: number;
  piece: number;
  fileNo: number;
  block: number;
  blocks: number;
  changeScn: number;
  markedCorrupt: boolean;
  type: OracleBlockCorruptionType;
  kind: 'BACKUPSET' | 'COPY';
}

export interface RuntimeNonloggedRecord {
  tablespace: string;
  blocks: number;
  startScn: number;
  endScn: number;
  reason: string;
}

export interface RuntimeAlertRecord {
  ts: number;
  line: string;
}

export interface RuntimeLatchRecord {
  sid: number;
  latch: string;
  level: number;
  kind: 'acquired' | 'released' | 'sleep';
  spinCount: number;
  ts: number;
}

export interface RuntimeBackupRecord {
  setId: number;
  pieceId: number;
  setCount: number;
  pieceNo: number;
  sectionBlocks: number;
  copyNo?: number;
  type: string;
  handle: string;
  bytes: number;
  startedAt: number;
  completedAt: number;
  status: string;
  tag: string;
  incrementalLevel: 0 | 1 | null;
  controlfileIncluded: boolean;
  controlfileCheckpointScn?: number;
  spfileModifiedAt?: number;
  datafiles: ReadonlyArray<BackupDatafileRecord>;
  archivedLogs: ReadonlyArray<{ thread: number; sequence: number; firstScn: number; nextScn: number }>;
  inputBytes: number;
  rmanStatus: RmanStatusKey | null;
}

export interface RuntimeRmanStatusRecord extends RmanStatusRow {
  inputBytes: number;
  outputBytes: number;
  outputDeviceType: string | null;
}

export interface RuntimeLongopsRecord {
  sid: number;
  serial: number;
  username: string;
  opname: string;
  target: string;
  targetDesc: string;
  sofar: number;
  totalwork: number;
  units: string;
  context: number;
  startedAt: number;
  ts: number;
}

export interface RuntimeSessionMetricRecord {
  sid: number;
  metric: string;
  value: number;
  ts: number;
}

export interface RuntimeDbLinkRecord {
  sid: number;
  dbLink: string;
  owner: string;
  loggedOn: boolean;
  inTransaction: boolean;
  updateSent: boolean;
  heterogeneous: boolean;
  protocol: string;
}

function countersOver(statistics: StatisticsLedger) {
  return {
    dml: 0,
    ddl: 0,
    errors: 0,
    redoSwitches: 0,
    archiveLogs: 0,
    get commits(): number { return statistics.systemValue('user commits'); },
    get rollbacks(): number { return statistics.systemValue('user rollbacks'); },
    get logonsCumulative(): number { return statistics.systemValue('logons cumulative'); },
    get parseTotal(): number { return statistics.systemValue('parse count (total)'); },
    get parseHard(): number { return statistics.systemValue('parse count (hard)'); },
    get executions(): number { return statistics.systemValue('execute count'); },
  };
}

export class OracleRuntimeState {
  readonly sessions = new Map<string, RuntimeSessionRecord>();
  readonly openDbLinks = new Map<string, RuntimeDbLinkRecord>();
  readonly waitHistory: RuntimeWaitRecord[] = [];
  readonly sqlCache = new Map<string, RuntimeSqlRecord>();

  planProvider: ((sqlText: string, parsingSchema: string) => RuntimePlanLine[] | null) | null = null;
  readonly transactions = new Map<number, RuntimeTransactionRecord>();
  readonly undoReleasedAt = new Map<number, number>();
  readonly locks: RuntimeLockRecord[] = [];
  readonly archivedLogs: RuntimeArchivedLogRecord[] = [];
  readonly shippedLogs: RuntimeShippedLogRecord[] = [];
  readonly logHistory: RuntimeLogHistoryRecord[] = [];
  readonly blockCorruptions: RuntimeBlockCorruptionRecord[] = [];
  readonly backupCorruptions: RuntimeBackupCorruptionRecord[] = [];
  readonly nonloggedRanges: RuntimeNonloggedRecord[] = [];
  readonly alertEntries: RuntimeAlertRecord[] = [];
  readonly latches: RuntimeLatchRecord[] = [];
  readonly backups: RuntimeBackupRecord[] = [];
  readonly rmanStatus: RuntimeRmanStatusRecord[] = [];
  readonly rmanOutput: RmanOutputLine[] = [];
  readonly longops: RuntimeLongopsRecord[] = [];
  readonly sessionMetrics: RuntimeSessionMetricRecord[] = [];
  /** Listener state mirrored from oracle.listener.event. */
  listenerState: 'running' | 'stopped' = 'stopped';
  listenerEndpoint = '';

  /** Aggregated counters maintained by the actor. */
  readonly statistics = new StatisticsLedger();

  readonly counters = countersOver(this.statistics);

  /** Time the actor first subscribed — used as a baseline for histories. */
  startedAt: number = hostNowMs();
}

/**
 * Memory budget per collection. Picked to keep a long-lived simulator
 * stable: a session that submits ≈100 queries/s will accumulate at most
 * a few MB of runtime state, then plateau.
 *
 * `maxEntriesByCollection` caps array lengths and `sqlCacheMaxEntries`
 * caps the SQL cache (LRU eviction). `historyTtlMs` is consulted by the
 * actor's drain loop to evict anything older than the window.
 */
export interface RuntimeStateBudget {
  readonly waitHistory: number;
  readonly alertEntries: number;
  readonly latches: number;
  readonly backups: number;
  readonly rmanStatus: number;
  readonly rmanOutput: number;
  readonly longops: number;
  readonly sessionMetrics: number;
  readonly archivedLogs: number;
  readonly logHistory: number;
  readonly sqlCacheMaxEntries: number;
  /** Drop anything older than this from time-stamped histories. */
  readonly historyTtlMs: number;
}

export const DEFAULT_RUNTIME_BUDGET: RuntimeStateBudget = Object.freeze({
  waitHistory: 1000,
  alertEntries: 500,
  latches: 500,
  backups: 200,
  rmanStatus: 1000,
  rmanOutput: 32768,
  longops: 200,
  sessionMetrics: 1000,
  archivedLogs: 500,
  logHistory: 500,
  sqlCacheMaxEntries: 500,
  historyTtlMs: 60 * 60 * 1000, // 1 hour
});
