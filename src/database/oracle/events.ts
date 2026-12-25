import type { DdlLogEntry } from './alert/DdlLog';
import type { CursorBind } from './cursor/CursorBinds';
import type { AdministrativeRole } from './security/OracleSession';
/**
 * Oracle — reactive event taxonomy (Phase 7 of the reactive refactor).
 *
 * Topics are scoped by `deviceId` so multiple Oracle-bearing servers
 * coexist on the shared bus without cross-talk.
 *
 * The `OracleFilesystemSync` adapter subscribes to these and centralises
 * the FS materialisation.
 */

import type { InstanceState } from './OracleInstance';
import type { StatisticIncrements } from './statistics/SystemStatistics';
import type { Errno } from '@/network/core/Errno';

// ── Identity ───────────────────────────────────────────────────────────

export interface OracleDeviceRef {
  deviceId: string;
  sid: string;
}

// ── Instance lifecycle ─────────────────────────────────────────────────

export interface OracleInstanceStateChangedPayload extends OracleDeviceRef {
  oldState: InstanceState;
  newState: InstanceState;
}

export interface OracleBackgroundProcessStartedPayload extends OracleDeviceRef {
  name: string;
  pid: number;
  sessionSid: number;
  description: string;
}

export interface OracleBackgroundProcessStoppedPayload extends OracleDeviceRef {
  name: string;
  pid: number;
}

export interface OracleServerProcessStartedPayload extends OracleDeviceRef {
  pid: number;
  sessionSid: number;
  username: string;
  command: string;
}

export interface OracleServerProcessStoppedPayload extends OracleDeviceRef {
  pid: number;
  sessionSid: number;
}

export interface OracleAlertLogEntryAddedPayload extends OracleDeviceRef {
  line: string;
  text: string;
}

export interface OracleParameterChangedPayload extends OracleDeviceRef {
  key: string;
  oldValue: string | undefined;
  newValue: string;
  scope: 'MEMORY' | 'SPFILE' | 'BOTH';
}

export interface RedoLogSwitchClosedLog {
  sequence: number;
  firstScn: number;
  firstTime: number;
  nextScn: number;
  nextTime: number;
  resetlogsId: number;
}

export interface OracleRedoLogSwitchedPayload extends OracleDeviceRef {
  oldGroup: number;
  newGroup: number;
  sequence: number;
  closed?: RedoLogSwitchClosedLog;
}

export interface OracleArchiveLogCreatedPayload extends OracleDeviceRef {
  sequence: number;
  path: string;
  scn: number;
  redo: readonly unknown[];
  resetlogsId: number;
  firstScn?: number;
  firstTime?: number;
  nextTime?: number;
  /** SWITCH : l'instance l'a genere. CATALOG / RFS : elle l'a seulement enregistre. */
  origin?: 'SWITCH' | 'CATALOG' | 'RFS';
  creator?: string;
}

export interface OracleArchiveLogShippedPayload extends OracleDeviceRef {
  destId: number;
  service: string;
  creator: string;
  path: string;
}

// ── Session / transaction / DML / DDL ──────────────────────────────────

export interface OracleSessionConnectedPayload extends OracleDeviceRef {
  sessionId: string;
  schema: string;
  role?: string;
}

export interface OracleSessionDisconnectedPayload extends OracleDeviceRef {
  sessionId: string;
}

/**
 * `sid` here is the numeric V$SESSION.SID (session id), a different concept
 * from `OracleDeviceRef.sid` (the string instance SID, e.g. "ORCL") — so
 * this deliberately doesn't extend OracleDeviceRef.
 */
export interface OracleSessionDeadConnectionPayload {
  deviceId: string;
  sid: number;
  rolledBack: boolean;
}

export interface OracleSessionRef extends OracleDeviceRef {
  sessionId: string;
}

export interface OracleTxnStartedPayload extends OracleSessionRef {
  txId: number;
  readOnly?: boolean;
  name?: string;
}

export interface OracleTxnCommittedPayload extends OracleSessionRef {
  txId: number;
  durationMs: number;
}

export interface OracleTxnRolledBackPayload extends OracleSessionRef {
  txId: number;
}

export interface OracleTxnUndoMeasuredPayload extends OracleSessionRef {
  txId: number;
  usedUrec: number;
  usedUblk: number;
}

export interface OracleDmlExecutedPayload extends OracleSessionRef {
  schema: string;
  table: string;
  rowsAffected: number;
}

export interface OracleDdlExecutedPayload extends OracleSessionRef {
  schema: string;
  kind: string;
  name: string;
  owner?: string | null;
}

export interface OracleErrorRaisedPayload extends OracleSessionRef {
  code: number;
  message: string;
}

// ── Wait, latch, lock, SQL parse, backup, service events ──────────────
//
// These are the canonical "view-feeding" events: the runtime-state actor
// listens for them and updates the collections backing V$SESSION_WAIT,
// V$LOCK, V$LATCHHOLDER, V$SQLSTATS, V$BACKUP_SET, V$ACTIVE_SERVICES,
// etc. Emitters publish onto the same bus the instance owns.

/** `sid` is the numeric V$SESSION.SID, not OracleDeviceRef's string instance SID. */
export interface OracleWaitRecordedPayload {
  deviceId: string;
  sid: number;
  sessionId?: string;
  event: string;
  waitClass: string;
  waitTimeMicros: number;
  /** Set when the wait is bound to a known SQL cursor. */
  sqlId?: string;
}

/** `sid` is the numeric V$SESSION.SID, not OracleDeviceRef's string instance SID. */
export interface OracleLatchEventPayload {
  deviceId: string;
  sid: number;
  latch: string;
  level: number;
  /** acquired / released / sleep. */
  kind: 'acquired' | 'released' | 'sleep';
  spinCount?: number;
}

/** `sid` is the numeric V$SESSION.SID, not OracleDeviceRef's string instance SID. */
export interface OracleLockEventPayload {
  deviceId: string;
  sid: number;
  sessionId: string;
  type: string;
  id1: number;
  id2: number;
  lmode: number;
  request: number;
  schema?: string;
  table?: string;
  kind: 'acquired' | 'released' | 'wait';
}

export interface OracleSqlParsedPayload extends OracleSessionRef {
  sqlId: string;
  hashValue: number;
  text: string;
  commandType: number | null;
  parsingSchema: string;
  module: string | null;
  action: string | null;
  hardParse: boolean;
  binds: readonly CursorBind[];
}

export interface OracleStatisticsNotedPayload extends OracleSessionRef {
  increments: StatisticIncrements;
}

export interface OracleSqlParseFailedPayload extends OracleSessionRef {
  sqlId: string;
  hardParse: boolean;
}

export interface OracleSqlExecutedPayload extends OracleSessionRef {
  sqlId: string;
  elapsedMicros: number;
  cpuMicros: number;
  bufferGets: number;
  diskReads: number;
  rowsProcessed: number;
}

export interface BackupDatafileRecord {
  readonly fileNo: number;
  readonly checkpointScn: number;
  readonly incrementalChangeScn?: number;
  readonly datafileBlocks?: number;
  readonly blocks?: number;
  readonly blocksRead?: number;
  readonly usedChangeTracking?: boolean;
}

export interface OracleBackupRecordedPayload extends OracleDeviceRef {
  /** RMAN-style identifiers carried for V$BACKUP_SET / V$BACKUP_PIECE. */
  setId: number;
  pieceId: number;
  setCount?: number;
  pieceNo?: number;
  sectionBlocks?: number;
  copyNo?: number;
  type: 'FULL' | 'INCREMENTAL' | 'ARCHIVELOG' | 'CONTROLFILE' | 'SPFILE';
  handle: string;
  bytes: number;
  startedAt: number;
  completedAt: number;
  status: 'COMPLETED' | 'FAILED';
  tag?: string;
  incrementalLevel?: 0 | 1 | null;
  controlfileIncluded?: boolean;
  controlfileCheckpointScn?: number;
  spfileModifiedAt?: number;
  datafiles?: ReadonlyArray<BackupDatafileRecord>;
  archivedLogs?: ReadonlyArray<{ thread: number; sequence: number; firstScn: number; nextScn: number }>;
  inputBytes?: number;
  rmanStatus?: RmanStatusKey;
}

export interface RmanStatusKey {
  readonly recid: number;
  readonly stamp: number;
}

export type RmanStatusRowType = 'SESSION' | 'COMMAND' | 'RECURSIVE OPERATION';

export const RMAN_AUTOBACKUP_OPERATION = 'CONTROL FILE AND SPFILE AUTOBACK';

export interface RmanStatusRow extends RmanStatusKey {
  readonly parent: RmanStatusKey | null;
  readonly session: RmanStatusKey | null;
  readonly rowLevel: number;
  readonly rowType: RmanStatusRowType;
  readonly commandId: string;
  readonly operation: string;
  readonly status: string;
  readonly startTime: number;
  readonly endTime: number | null;
  readonly objectType: string | null;
  readonly optimized: boolean;
  readonly readBytes: number;
  readonly rmanSid: number;
  readonly clientSessionId: string;
}

export interface RmanOutputLine {
  readonly recid: number;
  readonly stamp: number;
  readonly session: RmanStatusKey;
  readonly owner: RmanStatusKey | null;
  readonly output: string;
  readonly rmanSid: number;
}

export interface OracleRmanStatusPayload extends OracleDeviceRef {
  row: RmanStatusRow;
}

export interface OracleRmanOutputPayload extends OracleDeviceRef {
  line: RmanOutputLine;
}

export interface OracleRmanOutputExpiredPayload extends OracleDeviceRef {
  beforeStamp: number;
}

export interface OracleBackupDeletedPayload extends OracleDeviceRef {
  handle: string;
}

export interface OracleBackupExpiredPayload extends OracleDeviceRef {
  handle: string;
  expired: boolean;
}

export interface OracleArchiveLogDeletedPayload extends OracleDeviceRef {
  path: string;
}

export interface OracleArchiveLogExpiredPayload extends OracleDeviceRef {
  path: string;
  expired: boolean;
}

export interface OracleArchiveLogUnavailablePayload extends OracleDeviceRef {
  path: string;
  unavailable: boolean;
}

export type OracleBlockCorruptionType = 'CHECKSUM' | 'CORRUPT' | 'LOGICAL' | 'ALL ZERO';

export interface OracleBlockCorruptionFoundPayload extends OracleDeviceRef {
  fileNo: number;
  block?: number;
  blocks: number;
  type: OracleBlockCorruptionType;
  seenByBackup?: boolean;
}

export interface OracleDataGuardSwitchoverRequestedPayload extends OracleDeviceRef {
  target: string;
  accept(issue: string): void;
}

export interface OracleStandbyContactRequestedPayload extends OracleDeviceRef {
  destId: number;
}

export interface OracleStandbyManagedRecoveryChangedPayload extends OracleDeviceRef {
  active: boolean;
}

export interface OracleStandbyRedoReceivedPayload extends OracleDeviceRef {
  name: string;
  thread: number;
  sequence: number;
  scn: number;
  body: string;
  firstScn?: number;
}

export interface OracleNonloggedBlockRecordedPayload extends OracleDeviceRef {
  tablespace: string;
  blocks: number;
  scn: number;
  reason: string;
}

export interface OracleNonloggedBlockClearedPayload extends OracleDeviceRef {
  tablespace: string;
}

export interface OracleBackupCorruptionFoundPayload extends OracleDeviceRef {
  setStamp: number;
  fileNo: number;
  blocks: number;
  block?: number;
  markedCorrupt: boolean;
  type: OracleBlockCorruptionType;
  kind: 'BACKUPSET' | 'COPY';
}

export interface OracleBlockCorruptionRepairedPayload extends OracleDeviceRef {
  fileNo: number;
  block?: number;
}

export interface OracleListenerEventPayload extends OracleDeviceRef {
  listener: string;
  state: 'running' | 'stopped';
  endpoint: string;
  port?: number;
}

export interface OracleSessionLongopsPayload extends OracleDeviceRef {
  session: { sid: number; serial: number; username: string };
  opname: string;
  target: string;
  targetDesc?: string;
  sofar: number;
  totalwork: number;
  units: string;
  context?: number;
  startedAt?: number;
  updatedAt?: number;
}

/** `sid` is the numeric V$SESSION.SID, not OracleDeviceRef's string instance SID. */
export interface OracleSessionMetricPayload {
  deviceId: string;
  sid: number;
  metricName: string;
  value: number;
}

/** Logical storage events — emitted whenever the on-disk layout changes. */
export interface OracleTablespaceDatafile {
  path: string;
  size: string;
  autoextend: boolean;
}

export interface OracleTablespaceCreatedPayload extends OracleDeviceRef {
  name: string;
  type: 'PERMANENT' | 'TEMPORARY' | 'UNDO';
  datafiles: OracleTablespaceDatafile[];
}

export interface OracleTablespaceDroppedPayload extends OracleDeviceRef {
  name: string;
  type: 'PERMANENT' | 'TEMPORARY' | 'UNDO';
  /** Datafile paths that were attached to the tablespace at DROP time. */
  datafiles: string[];
  /** Whether the DROP included `INCLUDING DATAFILES` — drives FS removal. */
  removeDatafiles: boolean;
  managedFiles?: readonly string[];
}

export interface OracleDatafileCopyRequestedPayload extends OracleDeviceRef {
  fromPath: string;
  toPath: string;
  sizeBytes: number;
  reuse: boolean;
  managed: boolean;
  refuse(errno: Errno, reachable: boolean): void;
}

export interface OracleDatafileRenamedPayload extends OracleDeviceRef {
  tablespace: string;
  oldPath: string;
  newPath: string;
  onDisk: 'CONTROL_FILE_ONLY' | 'MOVE' | 'COPY';
}

export interface OracleDatafileResizedPayload extends OracleDeviceRef {
  tablespace: string;
  path: string;
  size: string;
}

export interface OracleDatafileAutoextendChangedPayload extends OracleDeviceRef {
  tablespace: string;
  path: string;
  autoextend: boolean;
}

export interface OracleDatafileDroppedPayload extends OracleDeviceRef {
  tablespace: string;
  path: string;
}

export interface OracleDatafileAddedPayload extends OracleDeviceRef {
  tablespace: string;
  type: 'PERMANENT' | 'TEMPORARY' | 'UNDO';
  path: string;
  size: string;
  autoextend: boolean;
}

export interface OracleFlashbackLogsDiscardedPayload extends OracleDeviceRef {
  images: readonly number[];
  files: readonly string[];
}

export interface OracleChangeTrackingFileRequestedPayload extends OracleDeviceRef {
  path: string;
  sizeBytes: number;
  reuse: boolean;
  managed: boolean;
  refuse(errno: Errno): void;
}

export interface OracleChangeTrackingFileRemovedPayload extends OracleDeviceRef {
  path: string;
}

export interface OracleBrokerFilesRequestedPayload extends OracleDeviceRef {
  paths: readonly string[];
}

export interface OracleFlashbackRestoreRequestedPayload extends OracleDeviceRef {
  image: number;
  file: string;
  accept(ok: boolean): void;
}

export interface OracleOnlineLogChangedPayload extends OracleDeviceRef {
  group: number;
  members: readonly string[];
  sizeBytes: number;
  dropped: boolean;
}

export interface OracleStandbyLogChangedPayload extends OracleDeviceRef {
  group: number;
  members: readonly string[];
  sizeBytes: number;
  dropped: boolean;
}

export interface OracleTablespaceStatusChangedPayload extends OracleDeviceRef {
  name: string;
  oldStatus: 'ONLINE' | 'OFFLINE' | 'READ ONLY';
  newStatus: 'ONLINE' | 'OFFLINE' | 'READ ONLY';
}

export interface OracleTablespaceEncryptedPayload extends OracleDeviceRef {
  name: string;
}

export interface OracleCheckpointCompletedPayload extends OracleDeviceRef {
  scn: number;
}

export interface OracleTablespaceRenamedPayload extends OracleDeviceRef {
  oldName: string;
  newName: string;
}

export interface OracleAsmDiskgroupCreatedPayload extends OracleDeviceRef {
  groupNumber: number;
  name: string;
  redundancy: 'EXTERNAL' | 'NORMAL' | 'HIGH';
}

export interface OracleAsmDiskgroupDroppedPayload extends OracleDeviceRef {
  name: string;
  diskPaths: string[];
}

export interface OracleAsmDiskAddedPayload extends OracleDeviceRef {
  diskgroup: string;
  diskNumber: number;
  diskName: string;
  path: string;
  sizeMb: number;
}

export interface OracleAsmDiskDroppedPayload extends OracleDeviceRef {
  diskgroup: string;
  diskName: string;
  path: string;
}

export interface OracleServerParameterFileWrittenPayload extends OracleDeviceRef {
  path: string;
  text: string;
}

export interface OracleAuditOsFileAppendedPayload extends OracleDeviceRef {
  path: string;
  text: string;
  created: boolean;
  timestamp: Date;
}

export interface OracleAuditSyslogSentPayload extends OracleDeviceRef {
  level: string;
  ident: string;
  spid: number;
  message: string;
}

export interface OracleAuditRecordedPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  actionName: string;
  objOwner: string | null;
  objName: string | null;
  returncode: number;
  sqlText: string | null;
  timestamp: Date;
  osUsername: string;
  userhost: string;
  terminal: string;
  audited: boolean;
  sysOperation: boolean;
  spid: number | null;
}

// ── Security & forensic events ────────────────────────────────────────
//
// These topics are emitted by the SecurityAuditActor and downstream
// detectors. They drive (a) the DBA_* security views and (b) the
// `$ORACLE_BASE/admin/<sid>/security/` log files written by
// OracleFilesystemSync. Producers fire — consumers subscribe.

export interface OracleConnectionTracedPayload extends OracleDeviceRef {
  sessionId: number;
  serial: number;
  username: string;
  osUser: string;
  userhost: string;
  terminal: string;
  program: string;
  ipAddress: string;
  networkProtocol: string;
  authenticationMethod: string;
  authenticationType: string;
  /** 0 on success; an ORA error code (1017, 28000, 1045, 2391, …) on failure. */
  returncode: number;
  outcome: 'SUCCESS' | 'FAILURE' | 'LOGOFF';
  role: 'NORMAL' | AdministrativeRole;
  timestamp: Date;
  /** True when the connection occurs outside normal business hours
   *  (configurable via SecurityPolicyConfig.businessHours). */
  offHours: boolean;
}

export interface OracleSensitiveAccessPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  action: 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'TRUNCATE' | 'EXPORT';
  objectSchema: string;
  objectName: string;
  /** Classification recorded against the object in SensitiveObjectRegistry. */
  classification: 'PII' | 'PCI' | 'PHI' | 'FINANCIAL' | 'CREDENTIALS' | 'CUSTOM';
  rowsAffected: number;
  sqlText: string | null;
  timestamp: Date;
  offHours: boolean;
}

export interface OraclePrivilegeExercisedPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  privilege: string;
  /** What the privilege let the user do (CREATE TABLE, GRANT, ALTER SYSTEM, …). */
  action: string;
  objectSchema: string | null;
  objectName: string | null;
  timestamp: Date;
}

export interface OracleSodViolationPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  policyName: string;
  conflictingPrivileges: string[];
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  timestamp: Date;
}

export interface OracleDormantDetectedPayload extends OracleDeviceRef {
  username: string;
  lastLoginAt: Date | null;
  daysSinceLastLogin: number;
  thresholdDays: number;
  accountStatus: string;
  timestamp: Date;
}

export type SecurityAnomalyKind =
  | 'BRUTE_FORCE_ATTEMPT'
  | 'PRIVILEGE_ESCALATION'
  | 'OFF_HOURS_DML'
  | 'MASS_SELECT'
  | 'MASS_DELETE'
  | 'SOD_BREACH'
  | 'SENSITIVE_OBJECT_EXPORT'
  | 'DDL_ON_SYS_OBJECT'
  | 'UNUSUAL_LOGIN_SOURCE'
  | 'DORMANT_ACCOUNT_ACTIVATED'
  | 'FRAUD_PATTERN';

export interface OracleSecurityAnomalyPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  kind: SecurityAnomalyKind;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  evidence: Record<string, string | number | boolean>;
  timestamp: Date;
}

export interface OracleFraudInjectedPayload extends OracleDeviceRef {
  scenario: string;
  /** Free-form summary of what the simulator just did. */
  description: string;
  /** Anomaly kinds the simulator expects the detector to raise. */
  expectedAnomalies: SecurityAnomalyKind[];
  timestamp: Date;
}

export interface OracleDdlHistoryRecordedPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  schema: string;
  /** CREATE TABLE / ALTER USER / DROP INDEX / GRANT / …  */
  kind: string;
  objectType: string | null;
  objectName: string;
  sqlText: string | null;
  /** Monotonic SCN-like sequence allocated by the journal. */
  scn: number;
  timestamp: Date;
}

export interface OracleDmlHistoryRecordedPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  schema: string;
  table: string;
  action: 'INSERT' | 'UPDATE' | 'DELETE' | 'MERGE' | 'SELECT';
  rowsAffected: number;
  sqlText: string | null;
  scn: number;
  txId: number | null;
  timestamp: Date;
}

// ── User-account activity ─────────────────────────────────────────────

export type UserActivityKind =
  | 'CREATED' | 'DROPPED'
  | 'LOCKED' | 'UNLOCKED'
  | 'PASSWORD_CHANGED' | 'PASSWORD_EXPIRED'
  | 'PROFILE_CHANGED' | 'QUOTA_GRANTED';

export interface OracleUserActivityPayload extends OracleDeviceRef {
  username: string;
  kind: UserActivityKind;
  /** SID of the session that triggered the change (0 for system-driven). */
  sessionId: number;
  /** The user that performed the action (often SYS / DBA). */
  performedBy: string;
  /** Free-form contextual data (old / new profile, expiry date, …). */
  detail: Record<string, string | number | boolean>;
  timestamp: Date;
}

export interface OracleSessionIdleSnipedPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  /** Seconds the session sat idle before being sniped. */
  idleSeconds: number;
  /** IDLE_TIME profile limit that was exceeded (in seconds). */
  thresholdSeconds: number;
  timestamp: Date;
}

export interface OracleConsumerGroupSwitchedPayload extends OracleDeviceRef {
  sessionId: number;
  username: string;
  oldGroup: string;
  newGroup: string;
  reason: 'INITIAL' | 'MAPPING' | 'TIME_QUANTUM' | 'MANUAL';
  timestamp: Date;
}

export interface OracleAwrSnapshotCreatedPayload extends OracleDeviceRef {
  snapId: number;
  beginInterval: Date;
  endInterval: Date;
  /** Whether this snapshot was triggered by a manual CREATE_SNAPSHOT
   *  call (versus the automatic MMON cycle). */
  manual: boolean;
  flushLevel: 'TYPICAL' | 'ALL' | 'BASIC';
}

// ── Discriminated union ────────────────────────────────────────────────

export type OracleDomainEvent =
  | { topic: 'oracle.instance.state-changed';            payload: OracleInstanceStateChangedPayload }
  | { topic: 'oracle.instance.background-process-started'; payload: OracleBackgroundProcessStartedPayload }
  | { topic: 'oracle.instance.background-process-stopped'; payload: OracleBackgroundProcessStoppedPayload }
  | { topic: 'oracle.instance.server-process-started';     payload: OracleServerProcessStartedPayload }
  | { topic: 'oracle.instance.server-process-stopped';     payload: OracleServerProcessStoppedPayload }
  | { topic: 'oracle.instance.alert-log-entry-added';    payload: OracleAlertLogEntryAddedPayload }
  | { topic: 'oracle.instance.ddl-logged';               payload: OracleDeviceRef & { readonly entry: DdlLogEntry } }
  | { topic: 'oracle.listener.connection-logged';        payload: OracleDeviceRef & { readonly listener: string } }
  | { topic: 'oracle.instance.parameter-changed';        payload: OracleParameterChangedPayload }
  | { topic: 'oracle.instance.redo-log-switched';        payload: OracleRedoLogSwitchedPayload }
  | { topic: 'oracle.instance.shared-pool-flushed';      payload: OracleDeviceRef }
  | { topic: 'oracle.archive-log.created';               payload: OracleArchiveLogCreatedPayload }
  | { topic: 'oracle.archive-log.shipped';               payload: OracleArchiveLogShippedPayload }
  | { topic: 'oracle.session.connected';                 payload: OracleSessionConnectedPayload }
  | { topic: 'oracle.session.disconnected';              payload: OracleSessionDisconnectedPayload }
  | { topic: 'oracle.session.dead-connection';           payload: OracleSessionDeadConnectionPayload }
  | { topic: 'oracle.transaction.started';               payload: OracleTxnStartedPayload }
  | { topic: 'oracle.transaction.committed';             payload: OracleTxnCommittedPayload }
  | { topic: 'oracle.transaction.rolled-back';           payload: OracleTxnRolledBackPayload }
  | { topic: 'oracle.transaction.undo-measured';         payload: OracleTxnUndoMeasuredPayload }
  | { topic: 'oracle.dml.executed';                      payload: OracleDmlExecutedPayload }
  | { topic: 'oracle.ddl.executed';                      payload: OracleDdlExecutedPayload }
  | { topic: 'oracle.error.raised';                      payload: OracleErrorRaisedPayload }
  | { topic: 'oracle.wait.recorded';                     payload: OracleWaitRecordedPayload }
  | { topic: 'oracle.latch.event';                       payload: OracleLatchEventPayload }
  | { topic: 'oracle.lock.event';                        payload: OracleLockEventPayload }
  | { topic: 'oracle.sql.parsed';                        payload: OracleSqlParsedPayload }
  | { topic: 'oracle.sql.executed';                      payload: OracleSqlExecutedPayload }
  | { topic: 'oracle.sql.parse-failed';                  payload: OracleSqlParseFailedPayload }
  | { topic: 'oracle.statistics.noted';                  payload: OracleStatisticsNotedPayload }
  | { topic: 'oracle.backup.recorded';                   payload: OracleBackupRecordedPayload }
  | { topic: 'oracle.backup.deleted';                    payload: OracleBackupDeletedPayload }
  | { topic: 'oracle.backup.expired';                    payload: OracleBackupExpiredPayload }
  | { topic: 'oracle.rman.status';                       payload: OracleRmanStatusPayload }
  | { topic: 'oracle.rman.output';                       payload: OracleRmanOutputPayload }
  | { topic: 'oracle.rman.output.expired';               payload: OracleRmanOutputExpiredPayload }
  | { topic: 'oracle.archive-log.deleted';               payload: OracleArchiveLogDeletedPayload }
  | { topic: 'oracle.archive-log.expired';               payload: OracleArchiveLogExpiredPayload }
  | { topic: 'oracle.archive-log.unavailable';           payload: OracleArchiveLogUnavailablePayload }
  | { topic: 'oracle.block-corruption.found';            payload: OracleBlockCorruptionFoundPayload }
  | { topic: 'oracle.block-corruption.repaired';         payload: OracleBlockCorruptionRepairedPayload }
  | { topic: 'oracle.backup-corruption.found';           payload: OracleBackupCorruptionFoundPayload }
  | { topic: 'oracle.standby.redo-received';             payload: OracleStandbyRedoReceivedPayload }
  | { topic: 'oracle.controlfile.created';               payload: OracleDeviceRef }
  | { topic: 'oracle.controlfile.resetlogs-opened';      payload: OracleDeviceRef }
  | { topic: 'oracle.controlfile.autobackup-written';    payload: OracleDeviceRef }
  | { topic: 'oracle.standby.managed-recovery-changed';  payload: OracleStandbyManagedRecoveryChangedPayload }
  | { topic: 'oracle.dataguard.switchover-requested';    payload: OracleDataGuardSwitchoverRequestedPayload }
  | { topic: 'oracle.dataguard.standby-contact-requested'; payload: OracleStandbyContactRequestedPayload }
  | { topic: 'oracle.nonlogged-block.recorded';          payload: OracleNonloggedBlockRecordedPayload }
  | { topic: 'oracle.nonlogged-block.cleared';           payload: OracleNonloggedBlockClearedPayload }
  | { topic: 'oracle.listener.event';                    payload: OracleListenerEventPayload }
  | { topic: 'oracle.audit.os-file-appended';           payload: OracleAuditOsFileAppendedPayload }
  | { topic: 'oracle.audit.syslog-sent';                payload: OracleAuditSyslogSentPayload }
  | { topic: 'oracle.session.longops';                   payload: OracleSessionLongopsPayload }
  | { topic: 'oracle.session.metric';                    payload: OracleSessionMetricPayload }
  | { topic: 'oracle.storage.tablespace-created';        payload: OracleTablespaceCreatedPayload }
  | { topic: 'oracle.storage.tablespace-dropped';        payload: OracleTablespaceDroppedPayload }
  | { topic: 'oracle.storage.datafile-copy-requested';   payload: OracleDatafileCopyRequestedPayload }
  | { topic: 'oracle.storage.datafile-renamed';          payload: OracleDatafileRenamedPayload }
  | { topic: 'oracle.storage.datafile-resized';          payload: OracleDatafileResizedPayload }
  | { topic: 'oracle.storage.datafile-autoextend-changed'; payload: OracleDatafileAutoextendChangedPayload }
  | { topic: 'oracle.storage.datafile-added';            payload: OracleDatafileAddedPayload }
  | { topic: 'oracle.storage.datafile-dropped';          payload: OracleDatafileDroppedPayload }
  | { topic: 'oracle.storage.tablespace-status-changed'; payload: OracleTablespaceStatusChangedPayload }
  | { topic: 'oracle.redo.standby-log-changed';          payload: OracleStandbyLogChangedPayload }
  | { topic: 'oracle.redo.online-log-changed';           payload: OracleOnlineLogChangedPayload }
  | { topic: 'oracle.flashback.image-requested';         payload: OracleDeviceRef }
  | { topic: 'oracle.flashback.logs-discarded';          payload: OracleFlashbackLogsDiscardedPayload }
  | { topic: 'oracle.flashback.restore-requested';       payload: OracleFlashbackRestoreRequestedPayload }
  | { topic: 'oracle.block-change-tracking.file-requested'; payload: OracleChangeTrackingFileRequestedPayload }
  | { topic: 'oracle.dataguard.broker-files-requested'; payload: OracleBrokerFilesRequestedPayload }
  | { topic: 'oracle.block-change-tracking.file-removed';   payload: OracleChangeTrackingFileRemovedPayload }
  | { topic: 'oracle.storage.checkpoint-completed';      payload: OracleCheckpointCompletedPayload }
  | { topic: 'oracle.storage.tablespace-encrypted';      payload: OracleTablespaceEncryptedPayload }
  | { topic: 'oracle.storage.tablespace-renamed';        payload: OracleTablespaceRenamedPayload }
  | { topic: 'oracle.audit.recorded';                    payload: OracleAuditRecordedPayload }
  | { topic: 'oracle.instance.spfile-written';          payload: OracleServerParameterFileWrittenPayload }
  | { topic: 'oracle.asm.diskgroup-created';             payload: OracleAsmDiskgroupCreatedPayload }
  | { topic: 'oracle.asm.diskgroup-dropped';             payload: OracleAsmDiskgroupDroppedPayload }
  | { topic: 'oracle.asm.disk-added';                    payload: OracleAsmDiskAddedPayload }
  | { topic: 'oracle.asm.disk-dropped';                  payload: OracleAsmDiskDroppedPayload }
  | { topic: 'oracle.security.connection-traced';        payload: OracleConnectionTracedPayload }
  | { topic: 'oracle.security.sensitive-access';         payload: OracleSensitiveAccessPayload }
  | { topic: 'oracle.security.sod-violation';            payload: OracleSodViolationPayload }
  | { topic: 'oracle.security.dormant-detected';         payload: OracleDormantDetectedPayload }
  | { topic: 'oracle.security.anomaly-detected';         payload: OracleSecurityAnomalyPayload }
  | { topic: 'oracle.security.fraud-injected';           payload: OracleFraudInjectedPayload }
  | { topic: 'oracle.privilege.exercised';               payload: OraclePrivilegeExercisedPayload }
  | { topic: 'oracle.ddl.history-recorded';              payload: OracleDdlHistoryRecordedPayload }
  | { topic: 'oracle.dml.history-recorded';              payload: OracleDmlHistoryRecordedPayload }
  | { topic: 'oracle.user.activity';                     payload: OracleUserActivityPayload }
  | { topic: 'oracle.session.idle-sniped';               payload: OracleSessionIdleSnipedPayload }
  | { topic: 'oracle.resource.consumer-group-switched';  payload: OracleConsumerGroupSwitchedPayload }
  | { topic: 'oracle.awr.snapshot-created';              payload: OracleAwrSnapshotCreatedPayload };
