/**
 * InstanceAdminExecutor — instance / storage administration handlers.
 *
 * Extracted from the OracleExecutor god class (backlog O7). Owns:
 * STARTUP / SHUTDOWN, ALTER SYSTEM, ALTER DATABASE (archivelog mode,
 * MOUNT/OPEN transitions, datafile rename/resize/autoextend), CREATE/
 * DROP/ALTER TABLESPACE, CREATE PFILE/SPFILE, and the ASM diskgroup
 * statements. Storage mutations publish their `oracle.storage.*` /
 * `oracle.asm.*` events here, next to the code that performs them.
 *
 * Device VFS access (CREATE SPFILE FROM PFILE='…') goes through
 * `OracleInstance.readDeviceFile`, whose implementation is injected by
 * the terminal wiring — the database layer no longer imports
 * network/Equipment.
 */

import { SYSLOG_LEVEL_PARAMETERS, SyslogLevel } from '../security/audit/SyslogLevel';
import { ORACLE_CREATED_FILE_MODE } from '../storage/OracleFileModes';
import type { ProtectionMode } from '../dataguard/DataGuardConfiguration';
import { parseOracleTimeZone, timeZoneRefusal } from '../time/OracleTimeZone';
import { type ResultSet, emptyResult } from '../../engine/executor/ResultSet';
import type {
  EncryptionAlgorithmName,
  Expression, StartupStatement, ShutdownStatement, FlashbackStatement, CreateRestorePointStatement, DropRestorePointStatement, AlterSystemStatement,
  AlterDatabaseStatement, CreateTablespaceStatement, DatafileSpec, DropTablespaceStatement,
  AlterTablespaceStatement, AlterTablespaceAction, CreateControlFileStatement, CreatePfileSpfileStatement,
  CreateDiskgroupStatement, DropDiskgroupStatement, AlterDiskgroupStatement,
  AlterTablespaceAction as TablespaceAction, DatafileMove,
} from '../../engine/parser/ASTNode';
import { OracleError } from '../../engine/types/DatabaseError';
import type { DatafileEntry, OracleStorage, TablespaceEncryption, TablespaceMeta, NumberedDatafile } from '../OracleStorage';
import type { OracleCatalog } from '../OracleCatalog';
import { MediaRecovery, managedRecoveryRequest } from '../storage/MediaRecovery';
import { MEDIA_RECOVERY_COMPLETE } from '../commands/RecoveryRunner';
import { OnlineBackup } from '../storage/OnlineBackup';
import { requireDroppableFile } from '../storage/DatafileRemoval';
import type { OracleInstance } from '../OracleInstance';
import type { PrivilegeEnforcer } from '../security/PrivilegeEnforcer';
import { errnoNumber, strerror, type Errno } from '@/network/core/Errno';
import { ORACLE_CONFIG, ORACLE_ERRORS, databaseFilePath, missingDatafilePath, missingFileOsLines, oracleError, oracleErrorCode, osAdditionalInformation, osErrorLines, parameterFilePath } from '../OracleConfig';
import { instantMsOf } from '../functions/dateSupport';
import { hostZoneOf } from '../time/OracleHostClock';
import { DEFAULT_TABLESPACE_ALGORITHM, knownTdeAlgorithm } from '../security/TdeCipher';
import { datafileFailure, oracleFailure, oracleFailureAt } from '../OracleFailure';
import { ServerParameterFile } from '../ServerParameterFile';
import { bytesToBlocks, parseSize } from '../views/_fileSize';
import { changeTrackingFileBytes } from '../storage/ChangeTrackingFile';
import { controlFileBody, controlFileStructureOf, mergeControlFileImage, parseControlFileImage } from '../storage/ControlFileImage';
import { renderControlFileTrace, type ControlFileTraceForm } from '../storage/ControlFileTrace';

const BIGFILE_MINIMUM_BLOCKS = 784;
const DEFAULT_UNIFORM_BYTES = 1024 * 1024;
const SMALLFILE_MINIMUM_BLOCKS = 11;
const TABLESPACE_BLOCK_SIZE = 8192;
import { parameterDefinition } from '../parameterDefinitions';
import { isStaticParameter } from '../staticParameters';
import { misspelledParameterValue, requirePermittedValue } from '../parameterValidValues';
import { BIG_INTEGER_PARAMETER, BOOLEAN_PARAMETER, INTEGER_PARAMETER, isSessionModifiable, paramType } from '../views/_params';
import { disconnectSessionTermination, killSessionTermination, type KillOutcome, type SessionTermination } from '../security/SessionTermination';

export interface InstanceAdminDeps {
  storage: OracleStorage;
  catalog: OracleCatalog;
  instance: OracleInstance;
  privileges: PrivilegeEnforcer;
  connectionLost(): OracleError;
  serverPid?(): number;
  auditShutdown?(mode: ShutdownStatement['mode']): void;
  killSession?(sid: number, serial: number, termination: SessionTermination): KillOutcome | null;
  evaluate?(expression: import('../../engine/parser/ASTNode').Expression): unknown;
}

import { decodeBrokerCommand } from '../dataguard/BrokerCommandCodec';

export const BROKER_COMMAND_PARAMETER = '_dg_broker_command';

const DEFAULT_DB_FILES = '200';
const MANAGE_TABLESPACE_ACTIONS: ReadonlySet<TablespaceAction['kind']> = new Set([
  'ONLINE', 'OFFLINE', 'READ_ONLY', 'READ_WRITE', 'BEGIN_BACKUP', 'END_BACKUP', 'RENAME_TO', 'RENAME_DATAFILE',
  'LOGGING', 'NOLOGGING', 'FORCE_LOGGING', 'NO_FORCE_LOGGING', 'RETENTION',
]);

function fileCreationCause(errno: Errno, reachable: boolean): string[] {
  if (errno === 'EEXIST') return [ORACLE_ERRORS.ORA_27038, osAdditionalInformation(1)];
  return reachable ? [ORACLE_ERRORS.ORA_27040, ...osErrorLines(errno, 1)] : [ORACLE_ERRORS.ORA_27037, ...osErrorLines(errno, 4)];
}

const UNQUOTED_IN_ALERT: ReadonlySet<number> = new Set([INTEGER_PARAMETER, BOOLEAN_PARAMETER, BIG_INTEGER_PARAMETER]);
const ALTER_SYSTEM_OPTIONS: ReadonlySet<string> = new Set([
  'SET', 'RESET', 'FLUSH', 'SWITCH', 'CHECKPOINT', 'KILL', 'DISCONNECT', 'ARCHIVE', 'ENABLE', 'DISABLE', 'SUSPEND', 'RESUME', 'QUIESCE', 'UNQUIESCE',
  'REGISTER', 'DUMP', 'SHUTDOWN', 'CANCEL', 'ENABLE', 'RESTRICTED', 'FLUSH', 'CHECK', 'REWRITE', 'STOP', 'START', 'RELOCATE', 'AFFINITY', 'SECURITY', 'ADD', 'DROP', 'LOGFILE',
]);

const ALTER_DATABASE_OPTIONS: ReadonlySet<string> = new Set([
  'OPEN', 'MOUNT', 'BEGIN', 'ARCHIVELOG', 'NOARCHIVELOG', 'ADD', 'DROP', 'DATAFILE', 'TEMPFILE', 'DEFAULT', 'RENAME', 'MOVE', 'FLASHBACK', 'FORCE', 'NO', 'SET', 'RECOVER', 'CONVERT',
  'COMMIT', 'SWITCHOVER', 'FAILOVER', 'ACTIVATE', 'BACKUP', 'CLEAR', 'CREATE', 'DISABLE', 'ENABLE', 'DISMOUNT', 'END', 'GUARD', 'PREPARE', 'REGISTER', 'RESET', 'SUPPLEMENTAL',
  'CHARACTER', 'NATIONAL', 'UPGRADE', 'ROLLING', 'MIGRATE', 'UNDO', 'COMPATIBLE', 'STANDBY', 'LOGFILE', 'CONTROLFILE', 'READ', 'RESETLOGS', 'NORESETLOGS', 'PLUGGABLE', 'CONTAINER',
  'DATABASE', 'FINISH', 'SUSPEND', 'RESUME', 'ALTER', 'OPEN', 'CANCEL', 'INSTANCE', 'MAXIMIZE', 'ENCRYPTION', 'TABLESPACE', 'SYSTEM', 'LOCAL', 'GLOBAL', 'PRIMARY',
]);

const MANAGED_FILE_SIZE = '100M';
const TEMPORARY_ACTIONS: ReadonlySet<AlterTablespaceAction['kind']> = new Set(['RENAME_TO', 'RENAME_DATAFILE', 'SHRINK_SPACE', 'RESIZE', 'AUTOEXTEND', 'ENCRYPTION', 'FLASHBACK_ON', 'FLASHBACK_OFF', 'DEFAULT_ATTRIBUTES', 'RETENTION', 'TEMPFILE_STATE'] as const);
const allowedOnTemporary = (action: AlterTablespaceAction): boolean => TEMPORARY_ACTIONS.has(action.kind) || ('temporary' in action && action.temporary);

export class InstanceAdminExecutor {
  constructor(private readonly deps: InstanceAdminDeps) {}

  private get storage(): OracleStorage { return this.deps.storage; }
  private get catalog(): OracleCatalog { return this.deps.catalog; }
  private get instance(): OracleInstance { return this.deps.instance; }
  private get onlineBackup(): OnlineBackup { return new OnlineBackup(this.storage, this.instance); }
  private get bus() { return this.instance.getBus(); }
  private get deviceId() { return this.instance.getDeviceId(); }
  private get sid() { return this.instance.config.sid; }

  // ── Instance lifecycle ────────────────────────────────────────────

  executeStartup(stmt: StartupStatement): ResultSet {
    this.deps.privileges.requireAdministrativeConnection();
    if (stmt.force === true && this.instance.state !== 'SHUTDOWN') this.deps.auditShutdown?.('ABORT');
    const report = this.instance.startup(stmt.mode, { force: stmt.force, restrict: stmt.restrict, pfile: stmt.pfile });
    if (this.instance.state === 'OPEN') this.storage.revealUnlistedDatafiles();
    return { ...emptyResult(), report };
  }

  executeRestorePoint(stmt: CreateRestorePointStatement | DropRestorePointStatement): ResultSet {
    const guaranteed = stmt.type === 'CreateRestorePointStatement' ? stmt.guarantee : this.instance.getRestorePoints().some(point => point.guarantee && point.name === stmt.name.toUpperCase());
    if (guaranteed) this.deps.privileges.requireDatabaseAdministrator();
    else this.deps.privileges.requireSystemPrivilege('SELECT ANY DICTIONARY', 'FLASHBACK ANY TABLE');
    const answer = stmt.type === 'CreateRestorePointStatement'
      ? this.instance.createRestorePoint(stmt.name, { guarantee: stmt.guarantee, preserve: stmt.preserve, asOf: stmt.asOf && { kind: stmt.asOf.kind, value: this.momentOf(stmt.asOf.kind, stmt.asOf.expr) } })
      : this.instance.dropRestorePoint(stmt.name);
    return this.completed(answer, 'Restore point ');
  }

  private momentOf(kind: 'SCN' | 'TIMESTAMP', expression: Expression): number {
    const raw = this.deps.evaluate?.(expression);
    return kind === 'SCN' ? Number(raw) : instantMsOf(raw, hostZoneOf(this.instance.hostClock()));
  }

  private changeRole(action: string): string | null {
    if (/^\s*FAILOVER\s+TO\s+\S+\s*$/i.test(action)) return this.instance.failover();
    if (/^\s*ACTIVATE\s+(?:PHYSICAL\s+)?STANDBY\s+DATABASE\s*$/i.test(action)) return this.instance.failover('ABANDONED');
    const committed = /^\s*COMMIT\s+TO\s+SWITCHOVER\s+TO\s+(PRIMARY|PHYSICAL\s+STANDBY)\b/i.exec(action);
    if (committed) {
      if (/PRIMARY/i.test(committed[1])) return this.instance.acceptSwitchover();
      const only = this.instance.soleStandbyName();
      return only === null ? ORACLE_ERRORS.ORA_16466 : this.instance.requestSwitchover(only);
    }
    const switchover = /^\s*SWITCHOVER\s+TO\s+(\S+?)(\s+VERIFY)?\s*$/i.exec(action);
    if (switchover) {
      if (switchover[2] !== undefined) return this.instance.verifySwitchover(switchover[1]);
      return switchover[1].toUpperCase() === 'PRIMARY' ? this.instance.acceptSwitchover() : this.instance.requestSwitchover(switchover[1]);
    }
    const managed = managedRecoveryRequest(action);
    if (managed !== null) return managed === 'CANCEL' ? this.instance.stopManagedRecovery() : this.instance.startManagedRecovery();
    if (/^\s*RECOVER\b/i.test(action)) return this.recoverMedia(action);
    return null;
  }

  private recoverMedia(action: string): string {
    const answer = this.instance.runMediaRecovery(new MediaRecovery(this.storage, this.instance).rmanStatementFor(action));
    return answer[0] === MEDIA_RECOVERY_COMPLETE ? 'Database altered.' : answer.join('\n');
  }

  private completed(answer: string, success: string): ResultSet {
    if (!answer.startsWith(success)) throw oracleFailure(answer);
    return emptyResult(answer);
  }

  executeFlashbackDatabase(stmt: FlashbackStatement): ResultSet {
    this.deps.privileges.requireDatabaseAdministrator();
    const before = stmt.before === true;
    if (stmt.toKind === 'RESETLOGS') return this.completed(this.instance.flashbackDatabase({ kind: 'RESETLOGS' }), 'Flashback complete.');
    if (stmt.toKind === 'RESTORE_POINT') {
      return this.completed(this.instance.flashbackDatabase({ kind: 'RESTORE_POINT', name: stmt.restorePoint ?? '', before }), 'Flashback complete.');
    }
    if ((stmt.toKind !== 'SCN' && stmt.toKind !== 'TIMESTAMP') || stmt.toExpr === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_38724);
    return this.completed(this.instance.flashbackDatabase({ kind: stmt.toKind, value: this.momentOf(stmt.toKind, stmt.toExpr), before }), 'Flashback complete.');
  }

  executeShutdown(stmt: ShutdownStatement): ResultSet {
    this.deps.privileges.requireAdministrativeConnection();
    if (this.instance.state === 'SHUTDOWN') throw oracleFailure(ORACLE_ERRORS.ORA_01034);
    this.deps.auditShutdown?.(stmt.mode);
    return { ...emptyResult(), report: this.instance.shutdown(stmt.mode) };
  }

  private backupControlFile(target: string): ResultSet {
    if (this.instance.state !== 'OPEN' && this.instance.state !== 'MOUNT') throw oracleFailure(ORACLE_ERRORS.ORA_01507);
    const trace = /^TRACE(?:\s+AS\s+'([^']+)'(\s+REUSE)?)?(?:\s+(NORESETLOGS|RESETLOGS))?$/i.exec(target);
    const binary = /^'([^']+)'(\s+REUSE)?$/i.exec(target);
    if (trace === null && binary === null) throw oracleFailure(ORACLE_ERRORS.ORA_00933);
    if (trace !== null) {
      const path = trace[1] ?? this.instance.sessionTracePath(this.deps.serverPid?.() ?? 0);
      if (trace[1] !== undefined && trace[2] === undefined && this.instance.readDeviceFile(path) !== null) {
        throw oracleFailure(ORACLE_ERRORS.ORA_01277, path);
      }
      const text = renderControlFileTrace((trace[3]?.toUpperCase() as ControlFileTraceForm | undefined) ?? null, this.instance, this.storage);
      const earlier = trace[1] === undefined ? this.instance.readDeviceFile(path) ?? '' : '';
      if (!this.instance.writeDeviceFile(path, earlier + text) && this.instance.hasDeviceFilesystem()) {
        throw oracleFailure([
          oracleError(ORACLE_ERRORS.ORA_01278, path), oracleError(ORACLE_ERRORS.ORA_27300, 'open failed', errnoNumber('ENOENT')),
          oracleError(ORACLE_ERRORS.ORA_27301, strerror('ENOENT')), oracleError(ORACLE_ERRORS.ORA_27302, 'SlfFopen1'),
        ].join('\n'));
      }
      if (trace[1] === undefined) this.instance.logAlertEvent(`Backup controlfile written to trace file ${path}`);
    } else if (binary !== null) {
      const path = binary[1];
      if (binary[2] === undefined && this.instance.readDeviceFile(path) !== null) {
        throw this.controlBackupFailure(oracleFailure([oracleError(ORACLE_ERRORS.ORA_01580, path), ORACLE_ERRORS.ORA_27038, osAdditionalInformation(1)].join('\n')));
      }
      const mounted = parseControlFileImage(this.instance.readDeviceFile(this.instance.getControlFilePaths()[0] ?? ''));
      const structure = controlFileStructureOf(this.instance.getParameter('db_name') ?? this.sid, this.instance.getDbId(), this.storage.listDatafiles());
      const image = { ...mergeControlFileImage(mounted, structure), ...this.instance.controlFileRecords() };
      if (!this.instance.writeDeviceFile(path, controlFileBody(0, image), ORACLE_CREATED_FILE_MODE) && this.instance.hasDeviceFilesystem()) {
        throw this.controlBackupFailure(oracleFailure([oracleError(ORACLE_ERRORS.ORA_01580, path), ORACLE_ERRORS.ORA_27040, ...missingFileOsLines(1)].join('\n')));
      }
    }
    return emptyResult('Database altered.');
  }

  private controlBackupFailure(failure: OracleError): OracleError {
    this.instance.logAlertEvent(failure.message);
    return failure;
  }

  private requireLiteralSid(stmt: AlterSystemStatement): void {
    if (stmt.misplacedSidOffset !== undefined) throw oracleFailureAt(stmt.misplacedSidOffset, ORACLE_ERRORS.ORA_01780);
  }

  private requireWritableSpfile(scope: 'MEMORY' | 'SPFILE' | 'BOTH' | undefined): void {
    const refusal = this.instance.spfileWriteRefusal(scope);
    if (refusal !== null) throw oracleFailure(refusal);
  }

  private requireParameterValue(stmt: AlterSystemStatement, name: string, given: string): void {
    const type = paramType(this.instance.getParameter(name) ?? '', name.toLowerCase());
    const refuseAt = (template: string, offset = stmt.valueOffset): never => { throw new OracleError(oracleErrorCode(template), template, offset); };
    const misspelled = misspelledParameterValue(type, given, stmt.writtenAs);
    if (misspelled !== null) refuseAt(misspelled);
    if (type === BIG_INTEGER_PARAMETER && !/^\d+[KMGT]?$/i.test(given)) throw oracleFailure(oracleError(ORACLE_ERRORS.ORA_32005, given));
    if (parameterDefinition(name.toLowerCase())?.systemModifiable === 'DEFERRED' && stmt.scope !== 'SPFILE' && stmt.deferred !== true) refuseAt(ORACLE_ERRORS.ORA_02096, stmt.optionsOffset);
    requirePermittedValue(name, type, given);
  }

  private undoTablespaceRefusal(name: string, given: string): string | null {
    const wanted = given.toUpperCase();
    if (name.toLowerCase() !== 'undo_tablespace' || wanted === '' || this.storage.getAllTablespaces().some(ts => ts.name === wanted && ts.type === 'UNDO')) return null;
    return `${ORACLE_ERRORS.ORA_02097}\n${oracleError(ORACLE_ERRORS.ORA_30012, wanted)}`;
  }

  private journalParameterChange(parameter: string, given: string, stmt: AlterSystemStatement): void {
    const name = parameter.toLowerCase();
    const quoted = !UNQUOTED_IN_ALERT.has(paramType(given, name));
    const options = [
      ...(stmt.comment === undefined ? [] : [`COMMENT='${stmt.comment}'`]),
      ...(stmt.deferred === true ? ['DEFERRED'] : []),
      `SCOPE=${stmt.scope ?? 'BOTH'}`,
      ...(stmt.instanceSid ? [`SID='${stmt.instanceSid}'`] : []),
    ];
    this.instance.logAlertEvent(`ALTER SYSTEM SET ${name}=${quoted ? `'${given}'` : given.toUpperCase()} ${options.join(' ')};`);
  }

  executeAlterSystem(stmt: AlterSystemStatement): ResultSet {
    if (stmt.action === 'UNKNOWN') throw oracleFailure(ORACLE_ERRORS.ORA_00921);
    if (!ALTER_SYSTEM_OPTIONS.has(stmt.action.trim().split(/\s+/)[0].toUpperCase())) throw oracleFailure(ORACLE_ERRORS.ORA_02065);
    this.deps.privileges.requireSystemPrivilege('ALTER SYSTEM');
    if (stmt.action === 'SET' && stmt.parameter && stmt.value !== undefined) {
      const scope = stmt.scope as 'MEMORY' | 'SPFILE' | 'BOTH' | undefined;
      const parameterName = stmt.parameter.replace(/"/g, '');
      if (parameterName.toLowerCase() === BROKER_COMMAND_PARAMETER) {
        return emptyResult(this.instance.requestBrokerCommand(decodeBrokerCommand(stmt.value)));
      }
      if (isStaticParameter(parameterName) && scope !== 'SPFILE') throw oracleFailure(isSessionModifiable(parameterName.toLowerCase()) ? ORACLE_ERRORS.ORA_02096 : ORACLE_ERRORS.ORA_02095);
      if (!this.instance.hasParameter(parameterName)) {
        throw new OracleError(2065, 'illegal option for ALTER SYSTEM');
      }
      const given = stmt.value.replace(/^'|'$/g, '');
      this.requireLiteralSid(stmt);
      this.requireParameterValue(stmt, parameterName, given);
      if (scope !== 'SPFILE' && this.instance.state !== 'SHUTDOWN') {
        const refusal = this.undoTablespaceRefusal(parameterName, given) ?? this.instance.parameterChangeRefusal(parameterName, given, scope);
        if (refusal !== null) throw oracleFailure(refusal);
      }
      this.requireWritableSpfile(scope);
      const isSyslogLevel = SYSLOG_LEVEL_PARAMETERS.includes(parameterName.toLowerCase());
      if (isSyslogLevel && given !== '' && SyslogLevel.parse(given) === null) {
        throw oracleFailure([ORACLE_ERRORS.ORA_32017, ORACLE_ERRORS.ORA_32028].join('\n'));
      }
      this.instance.setParameter(stmt.parameter, isSyslogLevel ? stmt.value.toUpperCase() : stmt.value, scope, stmt.comment, stmt.instanceSid || undefined);
      this.journalParameterChange(parameterName, given, stmt);
      return emptyResult('System altered.');
    }
    if (stmt.action === 'SWITCH LOGFILE') {
      return emptyResult(this.instance.switchLogfile());
    }
    if (stmt.action === 'REGISTER') this.instance.registerServices();
    if (stmt.action === 'CHECKPOINT') {
      // Real checkpoint: advances the SCN and stamps it into the
      // datafile headers (V$DATAFILE / V$DATAFILE_HEADER read it back).
      const lost = this.instance.datafilesLostAtCheckpoint();
      if (lost.length > 0) {
        const failure = this.deps.connectionLost();
        this.instance.terminateOnMediaFailure(lost[0]);
        throw failure;
      }
      this.instance.performCheckpoint();
      return emptyResult('System altered.');
    }
    if (stmt.action === 'FLUSH') {
      const target = stmt.parameter?.toUpperCase();
      if (target === 'REDO') this.flushRedoTo(stmt.value ?? '');
      if (target === 'BUFFER_CACHE' || (target === 'BUFFER_POOL' && ['DEFAULT', 'ALL'].includes(stmt.value ?? ''))) this.instance.bufferCache.flush();
      if (target === 'SHARED_POOL') this.instance.flushSharedPool();
      return emptyResult('System altered.');
    }
    if (stmt.action === 'KILL SESSION' || stmt.action === 'DISCONNECT SESSION') {
      const sessionId = stmt.sessionId ?? '';
      const parts = sessionId.split(',');
      const sid = parseInt(parts[0] ?? '0', 10);
      const serial = parseInt(parts[1] ?? '0', 10);
      const options = { immediate: stmt.immediate === true, noReplay: stmt.noReplay === true, force: stmt.force === true };
      const termination = stmt.action === 'KILL SESSION'
        ? killSessionTermination(options)
        : disconnectSessionTermination({ ...options, postTransaction: stmt.postTransaction === true });
      const sessions = this.deps.catalog.getSecurityEngine()?.sessions;
      const sessionLimit = Number(this.instance.getParameter('sessions') ?? 322);
      const inSlotRange = sid >= 1 && sid <= sessionLimit || sessions?.getSessionBySerial(sid, serial) !== undefined;
      if (!/^\d+,\d+$/.test(sessionId) || serial > 65535 || !inSlotRange) {
        if (options.force) return emptyResult('System altered.');
        throw oracleFailure(ORACLE_ERRORS.ORA_00026);
      }
      const byHost = this.deps.killSession?.(sid, serial, termination);
      const outcome = byHost ?? (sessions?.killSession(sid, serial) ? 'terminated' : 'unknown-session');
      if (outcome === 'current-session') throw oracleFailure(ORACLE_ERRORS.ORA_00027);
      if (outcome === 'unknown-session' && !options.force) throw oracleFailure(ORACLE_ERRORS.ORA_00030);
      return emptyResult('System altered.');
    }
    if (stmt.action === 'ARCHIVE LOG') {
      const target = stmt.parameter ?? 'NEXT';
      if (target === 'START' || target === 'STOP') return emptyResult('Statement processed.');
      if (this.instance.state !== 'MOUNT' && this.instance.state !== 'OPEN') throw oracleFailure(ORACLE_ERRORS.ORA_01507);
      if (!this.instance.archiveLogMode) throw oracleFailure(ORACLE_ERRORS.ORA_00258);
      if (target === 'CURRENT') return emptyResult(this.instance.switchLogfile());
      throw oracleFailure(ORACLE_ERRORS.ORA_00271);
    }
    if (stmt.action === 'ENABLE RESTRICTED SESSION' || stmt.action === 'DISABLE RESTRICTED SESSION') {
      this.instance.setRestrictedSession(stmt.action === 'ENABLE RESTRICTED SESSION');
      return emptyResult('System altered.');
    }
    if (stmt.action === 'RESET') {
      const name = (stmt.parameter ?? '').replace(/"/g, '');
      if (!this.instance.hasParameter(name)) throw new OracleError(2065, 'illegal option for ALTER SYSTEM');
      this.requireWritableSpfile(stmt.scope as 'MEMORY' | 'SPFILE' | 'BOTH' | undefined);
      this.requireLiteralSid(stmt);
      const instanceSid = stmt.instanceSid || undefined;
      if (stmt.scope !== 'MEMORY' && !this.instance.spfileSpecifies(name, instanceSid)) throw oracleFailure(ORACLE_ERRORS.ORA_32010);
      this.instance.resetParameter(name, stmt.scope as 'MEMORY' | 'SPFILE' | 'BOTH' | undefined, instanceSid);
      this.instance.logAlertEvent(`ALTER SYSTEM RESET ${name.toLowerCase()} SCOPE=${stmt.scope ?? 'BOTH'}${instanceSid === undefined ? '' : ` SID='${instanceSid}'`};`);
      return emptyResult('System altered.');
    }
    return emptyResult('System altered.');
  }

  private flushRedoTo(standby: string): void {
    if (this.instance.state !== 'MOUNT') throw oracleFailure(ORACLE_ERRORS.ORA_16445);
    if (!this.instance.archiveLogMode) throw oracleFailure(ORACLE_ERRORS.ORA_00258);
    const named = standby.toUpperCase();
    const destination = this.instance.standbyDestinations().find(entry => (entry.dbUniqueName ?? entry.target).toUpperCase() === named);
    if (destination === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_16474);
    this.instance.archiveUnsentRedo();
  }

  executeAlterDatabase(stmt: AlterDatabaseStatement): ResultSet {
    if (!ALTER_DATABASE_OPTIONS.has(stmt.action.trim().split(/\s+/)[0].toUpperCase())) throw oracleFailure(ORACLE_ERRORS.ORA_02231);
    this.deps.privileges.requireSystemPrivilege('ALTER DATABASE');
    if (stmt.datafileMove !== undefined) return this.moveDatafile(stmt.datafileMove);
    if (stmt.fileRenames !== undefined) return this.renameDatabaseFiles(stmt.fileRenames);
    if (stmt.action === 'ARCHIVELOG') {
      return this.completed(this.instance.setArchiveLogMode(true), 'Database altered.');
    }
    if (stmt.action === 'NOARCHIVELOG') {
      return this.completed(this.instance.setArchiveLogMode(false), 'Database altered.');
    }
    if (stmt.action === 'OPEN') {
      const resetlogs = stmt.details === 'RESETLOGS' || stmt.details === 'NORESETLOGS' ? stmt.details : undefined;
      this.instance.openDatabase(stmt.details === 'READ ONLY', resetlogs);
      this.storage.revealUnlistedDatafiles();
      return emptyResult('Database altered.');
    }
    if (stmt.action === 'MOUNT') {
      this.instance.mountDatabase(stmt.details === 'STANDBY');
      return emptyResult('Database altered.');
    }
    const controlFileBackup = /^\s*BACKUP\s+CONTROLFILE\s+TO\s+(.+)$/is.exec(stmt.action);
    if (controlFileBackup) return this.backupControlFile(controlFileBackup[1].trim());
    const defaultTablespace = /^\s*DEFAULT\s+(TEMPORARY\s+)?TABLESPACE\s+(\S+)\s*$/i.exec(stmt.action);
    if (defaultTablespace) {
      const kind = defaultTablespace[1] === undefined ? 'PERMANENT' : 'TEMPORARY';
      const target = this.storage.getTablespace(defaultTablespace[2]);
      if (!target) throw new OracleError(959, `tablespace '${defaultTablespace[2].toUpperCase()}' does not exist`);
      if (kind === 'TEMPORARY' && target.type !== 'TEMPORARY') throw new OracleError(12902, 'default temporary tablespace must be of TEMPORARY type');
      if (kind === 'PERMANENT' && target.type !== 'PERMANENT') throw new OracleError(12911, 'permanent tablespace cannot be temporary tablespace');
      this.instance.setDefaultTablespace(kind, target.name);
      return emptyResult('Database altered.');
    }
    const rejected = (answer: string): ResultSet => {
      if (answer !== 'Database altered.') throw new OracleError(oracleErrorCode(answer), answer.replace(/^ORA-\d+:\s*/, ''));
      return emptyResult(answer);
    };
    const addOnlineLog = /^\s*ADD\s+LOGFILE\s+(?:THREAD\s+(\d+)\s+)?(?:GROUP\s+(\d+)\s+)?\(?\s*((?:'[^']*'\s*,?\s*)+)\)?\s*SIZE\s+(\d+)\s*([KMG])?\s*$/i.exec(stmt.action);
    if (addOnlineLog) {
      const members = [...addOnlineLog[3].matchAll(/'([^']*)'/g)].map((match) => match[1]);
      const unit = { K: 1024, M: 1048576, G: 1073741824 }[(addOnlineLog[5] ?? '').toUpperCase() as 'K' | 'M' | 'G'] ?? 1;
      return rejected(this.instance.addRedoLogGroup(addOnlineLog[2] === undefined ? null : Number(addOnlineLog[2]), members, Number(addOnlineLog[4]) * unit));
    }
    const addOnlineMember = /^\s*ADD\s+LOGFILE\s+MEMBER\s+'([^']*)'\s+TO\s+GROUP\s+(\d+)\s*$/i.exec(stmt.action);
    if (addOnlineMember) return rejected(this.instance.addRedoMember(Number(addOnlineMember[2]), addOnlineMember[1]));
    const dropOnlineMember = /^\s*DROP\s+LOGFILE\s+MEMBER\s+'([^']*)'\s*$/i.exec(stmt.action);
    if (dropOnlineMember) return rejected(this.instance.dropRedoMember(dropOnlineMember[1]));
    const dropOnlineLog = /^\s*DROP\s+LOGFILE\s+GROUP\s+(\d+)\s*$/i.exec(stmt.action);
    if (dropOnlineLog) return rejected(this.instance.dropRedoLogGroup(Number(dropOnlineLog[1])));
    const addStandbyLog = /^\s*ADD\s+STANDBY\s+LOGFILE\s+(?:THREAD\s+(\d+)\s+)?(?:GROUP\s+(\d+)\s+)?\(?\s*((?:'[^']*'\s*,?\s*)+)\)?\s*SIZE\s+(\d+)\s*([KMG])?\s*$/i.exec(stmt.action);
    if (addStandbyLog) {
      const members = [...addStandbyLog[3].matchAll(/'([^']*)'/g)].map((match) => match[1]);
      const unit = { K: 1024, M: 1048576, G: 1073741824 }[(addStandbyLog[5] ?? '').toUpperCase() as 'K' | 'M' | 'G'] ?? 1;
      const answer = this.instance.addStandbyLog(addStandbyLog[1] === undefined ? 1 : Number(addStandbyLog[1]), addStandbyLog[2] === undefined ? null : Number(addStandbyLog[2]), members, Number(addStandbyLog[4]) * unit);
      if (answer !== 'Database altered.') throw new OracleError(oracleErrorCode(answer), answer.replace(/^ORA-\d+:\s*/, ''));
      return emptyResult(answer);
    }
    const dropStandbyLog = /^\s*DROP\s+STANDBY\s+LOGFILE\s+GROUP\s+(\d+)\s*$/i.exec(stmt.action);
    if (dropStandbyLog) {
      const answer = this.instance.dropStandbyLog(Number(dropStandbyLog[1]));
      if (answer !== 'Database altered.') throw new OracleError(oracleErrorCode(answer), answer.replace(/^ORA-\d+:\s*/, ''));
      return emptyResult(answer);
    }
    if (/^\s*CONVERT\s+TO\s+PHYSICAL\s+STANDBY\s*$/i.test(stmt.action)) {
      const answer = this.instance.convertToPhysicalStandby();
      if (answer !== 'Database altered.') throw new OracleError(oracleErrorCode(answer), answer.replace(/^ORA-\d+:\s*/, ''));
      return emptyResult(answer);
    }
    const roleChange = this.changeRole(stmt.action);
    if (roleChange !== null) return rejected(roleChange);
    const flashbackMode = /^\s*FLASHBACK\s+(ON|OFF)\s*$/i.exec(stmt.action);
    if (flashbackMode) {
      return this.completed(this.instance.setFlashbackMode(flashbackMode[1].toUpperCase() === 'ON'), 'Database altered.');
    }
    const enableTracking = /^\s*ENABLE\s+BLOCK\s+CHANGE\s+TRACKING(?:\s+USING\s+FILE\s+'([^']+)'(\s+REUSE)?)?\s*$/i.exec(stmt.action);
    if (enableTracking) {
      const sizeBytes = changeTrackingFileBytes(this.storage.listDatafiles().map(file => file.sizeBytes));
      return rejected(this.instance.enableBlockChangeTracking(enableTracking[1] ?? null, enableTracking[2] !== undefined, sizeBytes));
    }
    if (/^\s*DISABLE\s+BLOCK\s+CHANGE\s+TRACKING\s*$/i.test(stmt.action)) return rejected(this.instance.disableBlockChangeTracking());
    const forcedLogging = /^\s*(NO\s+)?FORCE\s+LOGGING\s*$/i.exec(stmt.action);
    if (forcedLogging) {
      this.instance.setForceLogging(forcedLogging[1] === undefined);
      return emptyResult('Database altered.');
    }
    const protection = /^\s*SET\s+STANDBY\s+DATABASE\s+TO\s+MAXIMIZE\s+(PROTECTION|AVAILABILITY|PERFORMANCE)\s*$/i.exec(stmt.action);
    if (protection) {
      return emptyResult(this.instance.setProtectionMode(`MAXIMUM ${protection[1].toUpperCase()}` as ProtectionMode));
    }
    const databaseZone = /^\s*SET\s+TIME_ZONE\s*=\s*(.+)$/i.exec(stmt.action);
    if (databaseZone) {
      const spec = parseOracleTimeZone(databaseZone[1]);
      if (spec === null) return emptyResult(timeZoneRefusal(databaseZone[1]));
      this.instance.requestDatabaseTimeZone(spec);
      return emptyResult('Database altered.');
    }
    const onlineBackup = /^\s*(BEGIN|END)\s+BACKUP\s*$/i.exec(stmt.action);
    if (onlineBackup) {
      if (onlineBackup[1].toUpperCase() === 'BEGIN') this.onlineBackup.beginDatabase();
      else this.onlineBackup.endDatabase();
      return emptyResult('Database altered.');
    }
    const fileOutOfBackup = /^\s*DATAFILE\s+((?:\d+|'[^']+')(?:\s*,\s*(?:\d+|'[^']+'))*)\s+END\s+BACKUP\s*$/i.exec(stmt.action);
    if (fileOutOfBackup) {
      this.onlineBackup.endDatafiles((fileOutOfBackup[1].match(/'[^']+'|\d+/g) ?? []).map(designator => this.requireDatafile(designator)));
      return emptyResult('Database altered.');
    }
    const fileChange = /^\s*(DATAFILE|TEMPFILE)\s+((?:\d+|'[^']+')(?:\s*,\s*(?:\d+|'[^']+'))*)\s+(\S.*?)\s*$/i.exec(stmt.action);
    if (fileChange) {
      const designators = fileChange[2].match(/'[^']+'|\d+/g) ?? [];
      if (fileChange[1].toUpperCase() === 'TEMPFILE') this.changeTempfiles(designators, fileChange[3]);
      else this.changeDatafiles(designators, fileChange[3]);
      return emptyResult('Database altered.');
    }
    return emptyResult('Database altered.');
  }

  // ── Datafile maintenance ──────────────────────────────────────────

  private changeDatafiles(designators: readonly string[], clause: string): void {
    const state = /^(ONLINE|OFFLINE)(\s+(?:FOR\s+)?DROP)?$/i.exec(clause);
    if (state) {
      for (const designator of designators) this.applyDatafileState(designator, state[1].toUpperCase() === 'ONLINE', state[2] !== undefined);
      return;
    }
    const paths = designators.map(designator => this.requireDatafile(designator).entry.path);
    for (const path of paths) this.applyFileSizing(path, clause);
  }

  private changeTempfiles(designators: readonly string[], clause: string): void {
    const files = designators.map(designator => this.requireTempfile(designator));
    const state = /^(ONLINE|OFFLINE)$/i.exec(clause)?.[1].toUpperCase();
    const drop = /^DROP(\s+INCLUDING\s+DATAFILES)?$/i.exec(clause);
    for (const { tablespace, entry } of files) {
      if (state !== undefined) entry.offline = state === 'OFFLINE';
      else if (drop) this.detachFile(tablespace, entry.path, drop[1] !== undefined || entry.managed === true);
      else this.applyFileSizing(entry.path, clause);
    }
  }

  private requireTempfile(designator: string): { tablespace: TablespaceMeta; entry: DatafileEntry } {
    const path = designator.startsWith("'") ? databaseFilePath(designator.slice(1, -1)) : this.storage.listTempfiles().find(({ fileNo }) => fileNo === Number(designator))?.path;
    for (const tablespace of this.storage.getAllTablespaces()) {
      const entry = tablespace.type === 'TEMPORARY' ? tablespace.datafiles.find(file => file.path === path) : undefined;
      if (entry !== undefined) return { tablespace, entry };
    }
    throw oracleFailure(ORACLE_ERRORS.ORA_01516, path ?? designator);
  }

  private detachFile(tablespace: TablespaceMeta, path: string, erased: boolean): void {
    this.storage.removeDatafile(tablespace, path);
    if (!erased) return;
    this.bus.publish({
      topic: 'oracle.storage.datafile-dropped',
      payload: { deviceId: this.deviceId, sid: this.sid, tablespace: tablespace.name, path },
    });
  }

  private applyFileSizing(path: string, clause: string): void {
    const resize = /^RESIZE\s+(\d+\s*[KMGT]?)$/i.exec(clause);
    if (resize) return this.applyDatafileResize(path, resize[1].replace(/\s+/g, ''));
    const extension = /^AUTOEXTEND\s+(ON|OFF)\b(.*)$/i.exec(clause);
    if (extension === null) return;
    const next = /\bNEXT\s+(\d+\s*[KMGT]?)/i.exec(extension[2])?.[1].replace(/\s+/g, '');
    const maxSize = /\bMAXSIZE\s+(UNLIMITED|\d+\s*[KMGT]?)/i.exec(extension[2])?.[1].replace(/\s+/g, '');
    this.applyDatafileAutoextend(path, extension[1].toUpperCase() === 'ON', next, maxSize);
  }

  private requireDatafileUsable(fileNo: number, path: string): void {
    if (this.instance.datafileIsMissing(path)) {
      throw datafileFailure(ORACLE_ERRORS.ORA_01157, { fileNo, path });
    }
    const state = this.storage.datafileState(fileNo);
    if (state?.entry.needsRecovery === true) {
      throw datafileFailure(ORACLE_ERRORS.ORA_01113, { fileNo, path });
    }
  }

  private requireDatafile(designator: string): NumberedDatafile {
    const state = designator.startsWith("'") ? this.storage.datafileStateByPath(databaseFilePath(designator.slice(1, -1))) : this.storage.datafileState(Number(designator));
    const file = this.storage.numberedDatafiles().find(({ fileNo }) => fileNo === state?.fileNo);
    if (file === undefined) throw oracleFailure(ORACLE_ERRORS.ORA_01516, designator.replace(/'/g, ''));
    return file;
  }

  private applyDatafileState(designator: string, online: boolean, forDrop: boolean): void {
    const state = designator.startsWith("'")
      ? this.storage.datafileStateByPath(designator.slice(1, -1))
      : this.storage.datafileState(Number(designator));
    const fileNo = Number(designator);
    const highest = Number(this.instance.getParameter('db_files') ?? DEFAULT_DB_FILES);
    if (state === null && Number.isInteger(fileNo) && (fileNo < 1 || fileNo > highest)) throw oracleFailure(ORACLE_ERRORS.ORA_00295, String(fileNo), '1', String(highest));
    if (state === null) throw new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_01516), oracleError(ORACLE_ERRORS.ORA_01516, designator.replace(/'/g, '')).replace(/^ORA-\d+: /, ''));
    if (online) {
      if (this.instance.state === 'OPEN') this.requireDatafileUsable(state.fileNo, state.path);
      else if ((state.entry.restoredCheckpoint?.scn ?? 0) >= this.instance.getCheckpointScn()) this.forgetStop(state.entry);
      state.entry.offline = false;
      delete state.entry.stopScn;
      return;
    }
    if (state.tablespace.name === 'SYSTEM' && this.instance.state === 'OPEN') throw oracleFailure(ORACLE_ERRORS.ORA_01541);
    if (!this.instance.archiveLogMode && !forDrop) {
      throw new OracleError(1145, 'offline immediate disallowed unless media recovery enabled');
    }
    if (!this.storage.datafileIsOffline(state.fileNo)) this.leaveWithoutCheckpoint(state.entry);
    state.entry.offline = true;
    this.storage.leaveOnlineBackup(state.entry);
  }

  private forgetStop(entry: DatafileEntry): void {
    delete entry.needsRecovery;
    delete entry.restoredCheckpoint;
  }

  private leaveWithoutCheckpoint(entry: DatafileEntry): void {
    if (this.instance.state === 'OPEN') entry.stopScn = this.instance.getCurrentScn();
    if (entry.needsRecovery === true) return;
    entry.needsRecovery = true;
    entry.restoredCheckpoint = { scn: this.instance.getCheckpointScn(), timeMs: this.instance.getCheckpointTime().getTime() };
  }

  private applyDatafileResize(path: string, size: string): void {
    const owner = this.storage.getAllTablespaces().find((candidate) => candidate.datafiles.some((file) => file.path === path));
    if (owner?.status === 'READ ONLY') throw oracleFailure(ORACLE_ERRORS.ORA_02495, path, owner.name);
    const offline = this.storage.listDatafiles().find(file => file.path === path && file.offline);
    if (offline !== undefined) throw datafileFailure(ORACLE_ERRORS.ORA_00376, offline);
    const ts = this.storage.resizeDatafile(path, size);
    if (!ts) throw new OracleError(1516, oracleError(ORACLE_ERRORS.ORA_01516, path).replace(/^ORA-\d+: /, ''));
    this.bus.publish({
      topic: 'oracle.storage.datafile-resized',
      payload: { deviceId: this.deviceId, sid: this.sid, tablespace: ts, path, size },
    });
  }

  private applyDatafileAutoextend(path: string, on: boolean, next?: string, maxSize?: string): void {
    const ts = this.storage.setDatafileAutoextend(path, on, next, maxSize);
    if (!ts) throw new OracleError(1516, oracleError(ORACLE_ERRORS.ORA_01516, path).replace(/^ORA-\d+: /, ''));
    this.bus.publish({
      topic: 'oracle.storage.datafile-autoextend-changed',
      payload: { deviceId: this.deviceId, sid: this.sid, tablespace: ts, path, autoextend: on },
    });
  }

  private renameDatabaseFiles(renames: ReadonlyArray<readonly [string, string]>): ResultSet {
    for (const [oldPath, newPath] of renames) this.renameInControlFile(oldPath, newPath, ORACLE_ERRORS.ORA_01511);
    return emptyResult('Database altered.');
  }

  private moveDatafile(move: DatafileMove): ResultSet {
    const file = typeof move.file === 'number' ? this.storage.datafileState(move.file) : this.storage.datafileStateByPath(databaseFilePath(move.file));
    if (file === null) throw oracleFailure(ORACLE_ERRORS.ORA_01516, typeof move.file === 'number' ? String(move.file) : move.file || '0');
    if (this.storage.datafileIsOffline(file.fileNo)) throw datafileFailure(ORACLE_ERRORS.ORA_01135, file);
    if (this.instance.datafileIsMissing(file.path)) throw datafileFailure(ORACLE_ERRORS.ORA_01157, file);
    if (move.target === '') throw oracleFailure(ORACLE_ERRORS.ORA_07202);
    const managed = move.target === undefined;
    const target = move.target === undefined ? this.instance.managedDatafilePath(file.tablespace.name) : databaseFilePath(move.target);
    const announced = managed ? this.instance.managedDatafilePath(file.tablespace.name, '%u') : target;
    if (this.storage.datafileStateByPath(target) !== null) throw oracleFailure(ORACLE_ERRORS.ORA_01524, target);
    this.instance.logAlertEvent(`Moving datafile ${file.path} (${file.fileNo}) to ${announced}`);
    let refusal: { errno: Errno; reachable: boolean } | null = null as { errno: Errno; reachable: boolean } | null;
    this.bus.publish({
      topic: 'oracle.storage.datafile-copy-requested',
      payload: { deviceId: this.deviceId, sid: this.sid, fromPath: file.path, toPath: target, sizeBytes: parseSize(file.entry.size), reuse: move.reuse, managed, refuse: (errno: Errno, reachable: boolean) => { refusal = { errno, reachable }; } },
    });
    if (refusal !== null) {
      this.instance.logAlertEvent(`Cleaning up online move operation for data file #${file.fileNo} ("${target}").`);
      this.instance.logAlertEvent(`Clean up of move operation for fno ${file.fileNo} completed`);
      throw oracleFailure([oracleError(ORACLE_ERRORS.ORA_01119, target), ...fileCreationCause(refusal.errno, refusal.reachable)].join('\n'));
    }
    this.publishRename(file.path, target, move.keep ? 'COPY' : 'MOVE');
    this.instance.logAlertEvent(`Move operation committed for file ${target}`);
    return emptyResult('Database altered.');
  }

  private renameInControlFile(oldPath: string, newPath: string, headline: string): void {
    const file = this.storage.datafileStateByPath(oldPath);
    const refuse = (...lines: string[]): never => { throw oracleFailure([headline, ...lines].join('\n')); };
    if (file !== null) {
      const owner = oracleError(ORACLE_ERRORS.ORA_01110, file.fileNo, file.path);
      if (this.instance.state === 'OPEN' && !this.storage.datafileIsOffline(file.fileNo)) refuse(oracleError(ORACLE_ERRORS.ORA_01121, file.fileNo), owner);
      if (this.instance.hostFileIsMissing(newPath)) refuse(oracleError(ORACLE_ERRORS.ORA_01141, file.fileNo, newPath), owner, ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7));
      this.publishRename(oldPath, newPath, 'CONTROL_FILE_ONLY');
      return;
    }
    const temporary = this.storage.listTempfiles().find(candidate => candidate.path === oldPath);
    if (temporary !== undefined) {
      const fileNo = Number(this.instance.getParameter('db_files') ?? DEFAULT_DB_FILES) + temporary.fileNo;
      if (this.instance.state === 'OPEN') refuse(oracleError(ORACLE_ERRORS.ORA_01121, fileNo), oracleError(ORACLE_ERRORS.ORA_01110, fileNo, oldPath));
      this.publishRename(oldPath, newPath, 'CONTROL_FILE_ONLY');
      return;
    }
    if (!this.instance.getRedoLogGroups().some(group => group.members.includes(oldPath))) refuse(oracleError(headline === ORACLE_ERRORS.ORA_01525 ? ORACLE_ERRORS.ORA_01522 : ORACLE_ERRORS.ORA_01516, oldPath));
    if (this.instance.hostFileIsMissing(newPath)) refuse(oracleError(ORACLE_ERRORS.ORA_01512, oldPath, newPath), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7));
    this.instance.renameRedoMember(oldPath, newPath);
  }

  private publishRename(oldPath: string, newPath: string, onDisk: 'CONTROL_FILE_ONLY' | 'MOVE' | 'COPY'): void {
    if (this.instance.state === 'MOUNT') this.storage.switchUnlistedDatafile(oldPath, oldPath);
    const tablespace = this.storage.renameDatafile(oldPath, newPath);
    if (tablespace === null) return;
    this.bus.publish({
      topic: 'oracle.storage.datafile-renamed',
      payload: { deviceId: this.deviceId, sid: this.sid, tablespace, oldPath, newPath, onDisk },
    });
  }

  // ── Tablespaces ───────────────────────────────────────────────────

  executeCreateTablespace(stmt: CreateTablespaceStatement): ResultSet {
    this.deps.privileges.requireSystemPrivilege('CREATE TABLESPACE');
    if (stmt.extentManagement === 'DICTIONARY') throw oracleFailure(ORACLE_ERRORS.ORA_12913);
    const encryptsByDefault = this.instance.getParameter('encrypt_new_tablespaces')?.toUpperCase() === 'ALWAYS';
    const encryption = stmt.encrypted || encryptsByDefault ? this.newTablespaceEncryption(stmt.encryptionAlgorithm) : undefined;
    if (this.storage.getTablespace(stmt.name) !== undefined && this.storage.getTablespace(stmt.name) !== null) throw oracleFailure(ORACLE_ERRORS.ORA_01543, stmt.name.toUpperCase());
    if (stmt.datafiles.length === 0 && !this.instance.getParameter('db_create_file_dest')) throw oracleFailureAt(stmt.endsAt, ORACLE_ERRORS.ORA_02199);
    const written: readonly DatafileSpec[] = stmt.datafiles.length === 0 ? [{ path: '', size: '', nameAt: stmt.endsAt }] : stmt.datafiles;
    const requested = written.map(file => this.requestedDatafile(file, stmt.name, stmt.temporary === true));
    const type: 'PERMANENT' | 'TEMPORARY' | 'UNDO' = stmt.temporary ? 'TEMPORARY' : stmt.undo ? 'UNDO' : 'PERMANENT';
    const blockSize = this.tablespaceBlockSize(stmt.blockSize);
    const bigfile = stmt.bigfile ?? false;
    if (type === 'PERMANENT' && parseSize(requested[0].size) < (bigfile ? BIGFILE_MINIMUM_BLOCKS : SMALLFILE_MINIMUM_BLOCKS) * TABLESPACE_BLOCK_SIZE) throw oracleFailure(ORACLE_ERRORS.ORA_03214);
    const uniformBytes = stmt.allocationType !== 'UNIFORM' ? undefined : Math.ceil((stmt.uniformSize === undefined ? DEFAULT_UNIFORM_BYTES : parseSize(stmt.uniformSize)) / blockSize) * blockSize;
    this.storage.createTablespace({
      name: stmt.name.toUpperCase(),
      type,
      status: 'ONLINE',
      datafiles: requested,
      blockSize,
      bigfile,
      logging: stmt.logging,
      extentManagement: stmt.extentManagement,
      segmentSpaceManagement: stmt.segmentSpaceManagement,
      allocationType: stmt.allocationType,
      encrypted: encryption !== undefined,
      encryption,
      ...(stmt.forceLogging ? { forceLogging: true } : {}),
      ...(stmt.flashbackOn === undefined ? {} : { flashbackOn: stmt.flashbackOn }),
      ...(uniformBytes === undefined ? {} : { initialExtent: uniformBytes, nextExtent: uniformBytes, minExtentLength: uniformBytes }),
    });
    this.bus.publish({
      topic: 'oracle.storage.tablespace-created',
      payload: {
        deviceId: this.deviceId,
        sid: this.sid,
        name: stmt.name.toUpperCase(),
        type,
        datafiles: requested,
      },
    });
    if (stmt.offline) this.storage.setTablespaceStatus(stmt.name, 'OFFLINE', this.instance.checkpointToFreeze());
    return emptyResult('Tablespace created.');
  }

  private requireFreeFileName({ path, reuse }: DatafileSpec): void {
    const attached = this.storage.datafileStateByPath(path) !== null || this.storage.listTempfiles().some(file => file.path === path);
    if (attached) throw oracleFailure(ORACLE_ERRORS.ORA_01537, path);
    if (reuse || this.instance.hostFileBytes(path) === null) return;
    throw oracleFailure([oracleError(ORACLE_ERRORS.ORA_01119, path), ORACLE_ERRORS.ORA_27038, osAdditionalInformation(1)].join('\n'));
  }

  private requestedDatafile(file: DatafileSpec, tablespace: string, temporary: boolean): DatafileEntry {
    const managed = file.path === '';
    if (managed && !this.instance.getParameter('db_create_file_dest')) throw oracleFailureAt(file.nameAt, ORACLE_ERRORS.ORA_02236);
    if (!managed) this.requireFreeFileName(file);
    const existing = !managed && file.size === '' && file.reuse ? this.instance.hostFileBytes(file.path) : null;
    if (!managed && file.size === '' && existing === null) {
      throw oracleFailure([oracleError(ORACLE_ERRORS.ORA_01119, file.path), oracleError(ORACLE_ERRORS.ORA_17610, file.path), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7)].join('\n'));
    }
    const growsByDefault = managed && file.size === '' && file.autoextend === undefined;
    return {
      path: managed ? this.instance.managedDatafilePath(tablespace, undefined, temporary) : file.path,
      size: file.size !== '' ? file.size : existing === null ? MANAGED_FILE_SIZE : String(existing - TABLESPACE_BLOCK_SIZE),
      autoextend: growsByDefault || (file.autoextend?.on ?? false),
      maxSize: growsByDefault ? 'UNLIMITED' : file.autoextend?.maxSize,
      nextSize: growsByDefault ? MANAGED_FILE_SIZE : file.autoextend?.next,
      creation: this.instance.creationPoint(),
      ...(managed ? { managed: true as const } : {}),
    };
  }

  private tablespaceBlockSize(text: string | undefined): number {
    const configured = Number(this.instance.getParameter('db_block_size') ?? TABLESPACE_BLOCK_SIZE);
    if (text === undefined) return configured;
    const match = /^(\d+)([kK]?)$/.exec(text);
    if (match === null) throw oracleFailure(ORACLE_ERRORS.ORA_27035);
    const size = Number(match[1]) * (match[2] === '' ? 1 : 1024);
    if (size < 2048 || size > 32768) throw oracleFailure(ORACLE_ERRORS.ORA_00382, String(size));
    if ((size & (size - 1)) !== 0) throw oracleFailure(ORACLE_ERRORS.ORA_25157, String(size));
    const cacheSet = Number(this.instance.getParameter(`db_${size / 1024}k_cache_size`) ?? 0) > 0;
    if (size !== configured && !cacheSet) throw oracleFailure(ORACLE_ERRORS.ORA_29339, String(size));
    return size;
  }

  private isActiveUndoTablespace(name: string): boolean {
    return name === (this.instance.getParameter('undo_tablespace') ?? '').toUpperCase();
  }

  executeDropTablespace(stmt: DropTablespaceStatement): ResultSet {
    this.deps.privileges.requireSystemPrivilege('DROP TABLESPACE');
    const ts = this.storage.getTablespace(stmt.name);
    if (!ts) throw new OracleError(959, `tablespace '${stmt.name.toUpperCase()}' does not exist`);
    if (ts.name === 'SYSTEM') throw oracleFailure(ORACLE_ERRORS.ORA_01550);
    if (ts.name === 'SYSAUX') throw oracleFailure(ORACLE_ERRORS.ORA_13501);
    if (this.isActiveUndoTablespace(ts.name)) throw oracleFailure(ORACLE_ERRORS.ORA_30013, ts.name);
    if (ts.name === this.instance.getDefaultTablespace('PERMANENT')) throw oracleFailure(ORACLE_ERRORS.ORA_12919);
    if (ts.name === this.instance.getDefaultTablespace('TEMPORARY')) throw oracleFailure(ORACLE_ERRORS.ORA_12906);
    this.onlineBackup.requireWritesPreventable(this.onlineBackup.filesOf(ts));
    const datafiles = ts.datafiles.map(d => d.path);
    const managedFiles = ts.datafiles.filter(d => d.managed === true).map(d => d.path);
    const type: 'PERMANENT' | 'TEMPORARY' | 'UNDO' = ts.type ?? 'PERMANENT';
    const contents = this.storage.getAllTables().filter(t => this.storage.tablespaceOf(t) === ts.name);
    if (contents.length > 0) {
      if (!stmt.includeContents) throw new OracleError(1549, 'tablespace not empty, use INCLUDING CONTENTS option');
      for (const table of contents) if (this.storage.tableExists(table.schema, table.name)) this.storage.dropTable(table.schema, table.name);
    }
    this.storage.dropTablespace(stmt.name);
    this.bus.publish({
      topic: 'oracle.storage.tablespace-dropped',
      payload: {
        deviceId: this.deviceId,
        sid: this.sid,
        name: stmt.name.toUpperCase(),
        type,
        datafiles,
        removeDatafiles: stmt.includeDatafiles ?? false,
        managedFiles,
      },
    });
    return emptyResult('Tablespace dropped.');
  }

  executeAlterTablespace(stmt: AlterTablespaceStatement): ResultSet {
    const { action } = stmt;
    if (this.instance.state !== 'OPEN' && action.kind !== 'END_BACKUP') throw oracleFailure(ORACLE_ERRORS.ORA_01109);
    const manageable = MANAGE_TABLESPACE_ACTIONS.has(action.kind) && !(action.kind === 'OFFLINE' && action.mode === 'IMMEDIATE');
    this.deps.privileges.requireSystemPrivilege('ALTER TABLESPACE', ...(manageable ? ['MANAGE TABLESPACE'] : []));
    if (action.kind === 'RENAME_TO' && this.storage.getTablespace(action.newName)) throw oracleFailure(ORACLE_ERRORS.ORA_02154, action.newName.toUpperCase());
    const ts = this.storage.getTablespace(stmt.name);
    if (!ts) throw oracleFailure(ORACLE_ERRORS.ORA_00959, stmt.name.toUpperCase());
    this.requireSuitableStatus(ts, action);
    this.applyAlterTablespaceAction(ts.name, stmt.action);
    return emptyResult('Tablespace altered.');
  }

  private requireSuitableStatus(ts: TablespaceMeta, action: AlterTablespaceAction): void {
    if (ts.type === 'TEMPORARY') return;
    const refuse = (template: string): never => { throw oracleFailure(template, ts.name); };
    switch (action.kind) {
      case 'READ_WRITE': if (ts.status !== 'READ ONLY') refuse(ORACLE_ERRORS.ORA_01646); return;
      case 'READ_ONLY':
        if (ts.status === 'READ ONLY') refuse(ORACLE_ERRORS.ORA_01644);
        if (ts.status === 'OFFLINE') refuse(ORACLE_ERRORS.ORA_01539);
        return;
      case 'OFFLINE':
        if (ts.status === 'OFFLINE') refuse(ORACLE_ERRORS.ORA_01539);
        if (action.mode === undefined || action.mode === 'NORMAL') this.requireNoFileOffline(ts, ORACLE_ERRORS.ORA_01191);
        return;
      case 'ADD_DATAFILE': if (ts.status !== 'ONLINE') refuse(ORACLE_ERRORS.ORA_01641); return;
      case 'RENAME_TO':
        if (ts.name === 'SYSTEM' || ts.name === 'SYSAUX') throw oracleFailure(ORACLE_ERRORS.ORA_00712);
        this.requireNoFileOffline(ts, ORACLE_ERRORS.ORA_01135);
        return;
      default: return;
    }
  }

  private requireNoFileOffline(ts: TablespaceMeta, template: string): void {
    const offline = this.onlineBackup.filesOf(ts).find(({ entry }) => ts.status === 'OFFLINE' || entry.offline === true);
    if (offline !== undefined) throw datafileFailure(template, { fileNo: offline.fileNo, path: offline.entry.path });
  }

  private applyAlterTablespaceAction(name: string, action: AlterTablespaceAction): void {
    const storage = this.storage;
    const ts = storage.getTablespace(name)!;
    const publishStatus = (oldStatus: typeof ts.status, newStatus: typeof ts.status) =>
      this.bus.publish({
        topic: 'oracle.storage.tablespace-status-changed',
        payload: { deviceId: this.deviceId, sid: this.sid, name: ts.name, oldStatus, newStatus },
      });
    if (ts.type === 'TEMPORARY' && !allowedOnTemporary(action)) throw oracleFailure(ORACLE_ERRORS.ORA_03217);
    switch (action.kind) {
      case 'TEMPFILE_STATE':
        if (ts.type !== 'TEMPORARY') throw oracleFailure(ORACLE_ERRORS.ORA_02142);
        for (const file of ts.datafiles) file.offline = !action.online;
        return;
      case 'BEGIN_BACKUP': this.onlineBackup.beginTablespace(ts); return;
      case 'END_BACKUP': this.onlineBackup.endTablespace(ts); return;
      case 'DROP_DATAFILE': {
        const entry = requireDroppableFile(storage, this.instance, ts, action.file, action.temporary);
        this.onlineBackup.requireWritesPreventable(this.onlineBackup.filesOf(ts).filter(file => file.entry === entry));
        this.detachFile(ts, entry.path, true);
        return;
      }
      case 'ADD_DATAFILE': {
        if (ts.bigfile) throw oracleFailure(ORACLE_ERRORS.ORA_32771);
        const df = this.requestedDatafile(action.file, ts.name, ts.type === 'TEMPORARY');
        const updated = storage.addDatafileToTablespace(name, df);
        if (!updated) return;
        this.bus.publish({
          topic: 'oracle.storage.datafile-added',
          payload: {
            deviceId: this.deviceId, sid: this.sid,
            tablespace: ts.name, type: ts.type,
            path: df.path, size: df.size, autoextend: df.autoextend,
          },
        });
        return;
      }
      case 'ONLINE': case 'READ_WRITE': {
        const old = ts.status;
        if (action.kind === 'ONLINE' && ts.type !== 'TEMPORARY') {
          for (const file of storage.listDatafiles().filter((candidate) => candidate.tablespace === ts.name)) this.requireDatafileUsable(file.fileNo, file.path);
          for (const entry of ts.datafiles) { entry.offline = false; delete entry.stopScn; }
        }
        if (!(action.kind === 'ONLINE' && old === 'READ ONLY') && storage.setTablespaceStatus(name, 'ONLINE')) publishStatus(old, 'ONLINE');
        return;
      }
      case 'OFFLINE': {
        const old = ts.status;
        if (ts.name === 'SYSTEM') throw oracleFailure(ORACLE_ERRORS.ORA_01541);
        if (this.isActiveUndoTablespace(ts.name)) throw oracleFailure(ORACLE_ERRORS.ORA_30042);
        if (action.mode === 'IMMEDIATE' && !this.instance.archiveLogMode) {
          throw new OracleError(1145, 'offline immediate disallowed unless media recovery enabled');
        }
        if (action.mode !== 'IMMEDIATE') this.onlineBackup.requireWritesPreventable(this.onlineBackup.filesOf(ts));
        for (const entry of ts.datafiles) storage.leaveOnlineBackup(entry);
        if (action.mode === 'IMMEDIATE' && old === 'ONLINE') for (const entry of ts.datafiles) this.leaveWithoutCheckpoint(entry);
        if (old !== 'READ ONLY' && storage.setTablespaceStatus(name, 'OFFLINE', action.mode === 'IMMEDIATE' ? undefined : this.instance.checkpointToFreeze())) publishStatus(old, 'OFFLINE');
        return;
      }
      case 'READ_ONLY': {
        const old = ts.status;
        this.onlineBackup.requireWritesPreventable(this.onlineBackup.filesOf(ts));
        this.requireNoFileOffline(ts, ORACLE_ERRORS.ORA_01230);
        if (storage.setTablespaceStatus(name, 'READ ONLY', old === 'READ ONLY' ? undefined : this.instance.checkpointToFreeze())) publishStatus(old, 'READ ONLY');
        return;
      }
      case 'RENAME_TO': {
        const oldName = ts.name;
        storage.renameTablespace(name, action.newName);
        this.bus.publish({
          topic: 'oracle.storage.tablespace-renamed',
          payload: { deviceId: this.deviceId, sid: this.sid, oldName, newName: action.newName.toUpperCase() },
        });
        return;
      }
      case 'RENAME_DATAFILE': {
        this.renameInControlFile(action.oldPath, action.newPath, ORACLE_ERRORS.ORA_01525);
        return;
      }
      case 'LOGGING':         ts.logging = true; return;
      case 'NOLOGGING':       ts.logging = false; return;
      case 'RETENTION':
        if (ts.type !== 'UNDO') throw oracleFailure(ORACLE_ERRORS.ORA_30044);
        ts.retentionGuarantee = action.guarantee;
        return;
      case 'FORCE_LOGGING':   ts.forceLogging = true; return;
      case 'NO_FORCE_LOGGING':ts.forceLogging = false; return;
      case 'FLASHBACK_ON':    ts.flashbackOn = true; return;
      case 'FLASHBACK_OFF':   ts.flashbackOn = false; return;
      // Operational verbs with no persisted metadata.
      case 'RESIZE': case 'AUTOEXTEND': {
        if (!ts.bigfile) throw oracleFailure(ORACLE_ERRORS.ORA_32773, ts.name);
        const file = ts.datafiles[0];
        if (action.kind === 'RESIZE') this.applyDatafileResize(file.path, action.size);
        else this.applyDatafileAutoextend(file.path, action.on, action.nextSize, action.maxSize);
        return;
      }
      case 'SHRINK_SPACE': case 'COALESCE': case 'DEFAULT_ATTRIBUTES':
        return;
      case 'ENCRYPTION': {
        const algorithm = this.encryptionAlgorithm(action.algorithm);
        const masterKeyId = this.instance.keystore.requireMasterKey();
        if ((action.verb === 'ENCRYPT') === ts.encrypted) throw oracleFailure(ORACLE_ERRORS.ORA_28370);
        const keyVersion = (ts.encryption?.keyVersion ?? 0) + 1;
        storage.setTablespaceEncryption(name, action.verb === 'DECRYPT' ? null : { key: storage.newDataKey(algorithm, masterKeyId), keyVersion, blocksEncrypted: ts.datafiles.reduce((total, file) => total + bytesToBlocks(parseSize(file.size)) - 1, 0) });
        this.logTablespaceConversion(ts, action.verb, keyVersion);
        this.bus.publish({
          topic: 'oracle.storage.tablespace-encrypted',
          payload: { deviceId: this.deviceId, sid: this.sid, name },
        });
        return;
      }
    }
  }

  private encryptionAlgorithm(written: EncryptionAlgorithmName | undefined): string {
    const known = knownTdeAlgorithm(written?.name.replace(/^'|'$/g, '') ?? DEFAULT_TABLESPACE_ALGORITHM);
    if (known === null) throw oracleFailureAt(written?.offset, ORACLE_ERRORS.ORA_28339);
    return known;
  }

  private newTablespaceEncryption(written: EncryptionAlgorithmName | undefined): TablespaceEncryption {
    const algorithm = this.encryptionAlgorithm(written);
    const { keystore } = this.instance;
    if (!keystore.keyEverSet() && keystore.activeKeyId() === null) throw oracleFailure(ORACLE_ERRORS.ORA_28361);
    return { key: this.storage.newDataKey(algorithm, keystore.requireMasterKey()), keyVersion: 0, blocksEncrypted: 0 };
  }

  private logTablespaceConversion(ts: TablespaceMeta, verb: 'ENCRYPT' | 'DECRYPT' | 'REKEY', keyVersion: number): void {
    const place = `${ts.name} (tsn 0/${ts.number})`;
    const perFile = ts.datafiles.flatMap(({ path, fileNo }) => [
      `Auto-renaming original file ${path} to aux file ${path}_new..`,
      `Rekeying datafile ${path} (${fileNo ?? 0}) to ${path}_new`,
      `Rekey operation committed for file ${path}_new`,
      `About to zero out original file "${path}"`,
      `Successfully zero'ed out original file "${path}"`,
      `Successfully deleted original file "${path}"`,
      `Auto online renaming aux file ${path}_new to original filename ${path} (this could take some time)..`,
      `Moving datafile ${path}_new (${fileNo ?? 0}) to ${path}`,
      `Move operation committed for file ${path}`,
      `Completed renaming aux file to original filename ${path}`,
    ]);
    for (const line of [`About to ${verb.toLowerCase()} tablespace ${place}`, ...perFile, `Completed rekey for tablespace ${place} from key version ${keyVersion - 1} to ${keyVersion}.`]) this.instance.logAlertEvent(line);
  }

  // ── Parameter files ───────────────────────────────────────────────

  executeCreateControlFile(stmt: CreateControlFileStatement): ResultSet {
    const { instance, storage } = this;
    const refuse = (...lines: string[]): never => { throw oracleFailure([ORACLE_ERRORS.ORA_01503, ...lines].join('\n')); };
    if (instance.state === 'SHUTDOWN') throw oracleFailure(ORACLE_ERRORS.ORA_01034);
    if (instance.state !== 'NOMOUNT') refuse(ORACLE_ERRORS.ORA_01100);
    if (stmt.redoGroups.length < 2) throw oracleFailure(ORACLE_ERRORS.ORA_01518);
    const parameter = (instance.getParameter('db_name') ?? '').toUpperCase();
    if (parameter !== stmt.database) refuse(oracleError(ORACLE_ERRORS.ORA_01504, stmt.database, parameter));
    if (stmt.setsName && !stmt.resetlogs) refuse(ORACLE_ERRORS.ORA_01223);
    const [headline] = stmt.datafiles;
    if (!stmt.setsName && headline !== undefined && instance.databaseName.toUpperCase() !== stmt.database) {
      refuse(oracleError(ORACLE_ERRORS.ORA_01161, instance.databaseName.toUpperCase(), stmt.database), oracleError(ORACLE_ERRORS.ORA_01110, storage.datafileStateByPath(headline)?.fileNo ?? 1, headline));
    }
    const required = [...stmt.datafiles, ...(stmt.resetlogs ? [] : stmt.redoGroups.flatMap((group) => group.members))];
    const missing = required.find((path) => instance.hostFileIsMissing(path));
    if (missing !== undefined) refuse(oracleError(ORACLE_ERRORS.ORA_01565, missing), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7));
    storage.describeInControlFile(stmt.datafiles, missingDatafilePath);
    this.writeCreatedControlFiles(stmt);
    instance.recreateControlFile({ databaseName: stmt.database, resetlogs: stmt.resetlogs, archiveLogMode: stmt.archiveLogMode, redoGroups: stmt.redoGroups });
    return emptyResult('Control file created.');
  }

  private writeCreatedControlFiles(stmt: CreateControlFileStatement): void {
    const image = mergeControlFileImage(null, controlFileStructureOf(stmt.database, this.instance.getDbId(), this.storage.listDatafiles()));
    this.instance.getControlFilePaths().forEach((path, index) => this.instance.createShippedFile(path, controlFileBody(index, image)));
    if (!stmt.resetlogs) return;
    for (const { group, members, sizeBytes } of stmt.redoGroups) {
      this.bus.publish({ topic: 'oracle.redo.online-log-changed', payload: { deviceId: this.deviceId, sid: this.sid, group, members, sizeBytes, dropped: false } });
    }
  }

  executeCreatePfileSpfile(stmt: CreatePfileSpfileStatement): ResultSet {
    this.deps.privileges.requireInstanceOperator();
    const spfilePath = this.instance.serverParameterFilePath();
    const outputPath = stmt.outputPath ?? parameterFilePath(stmt.target === 'SPFILE' ? 'spfile' : 'init', this.sid);
    const ownSpfile = stmt.target === 'SPFILE' && outputPath === spfilePath;
    if (ownSpfile && this.instance.state !== 'SHUTDOWN' && this.instance.spfileInUse !== null) throw oracleFailure(ORACLE_ERRORS.ORA_32002);
    const text = stmt.source === 'MEMORY'
      ? this.instance.memoryParameterFile(stmt.target)
      : this.parameterFileAt(stmt.source, stmt.sourcePath).render();
    if (this.instance.hasDeviceFilesystem() && !this.instance.writeDeviceFile(outputPath, text)) {
      throw oracleFailure(stmt.target === 'PFILE' ? ORACLE_ERRORS.ORA_07391 : [ORACLE_ERRORS.ORA_27040, ...missingFileOsLines(1)].join('\n'));
    }
    if (ownSpfile && this.instance.state === 'SHUTDOWN') this.instance.adoptServerParameterFile(ServerParameterFile.parse(text));
    return emptyResult('File created.');
  }

  private parameterFileAt(source: 'PFILE' | 'SPFILE', path: string | undefined): ServerParameterFile {
    if (!this.instance.hasDeviceFilesystem()) return this.instance.serverParameterFile();
    const resolved = path ?? (source === 'PFILE' ? parameterFilePath('init', this.sid) : this.instance.serverParameterFilePath());
    const content = this.instance.readDeviceFile(resolved);
    if (content === null) throw oracleFailure([oracleError(ORACLE_ERRORS.ORA_01565, resolved), ORACLE_ERRORS.ORA_27037, ...missingFileOsLines(7)].join('\n'));
    return ServerParameterFile.parse(content);
  }

  // ── ASM diskgroups ────────────────────────────────────────────────

  executeCreateDiskgroup(stmt: CreateDiskgroupStatement): ResultSet {
    const asm = this.instance.asm;
    const dg = asm.createDiskgroup(stmt.name, { redundancy: stmt.redundancy });
    this.bus.publish({
      topic: 'oracle.asm.diskgroup-created',
      payload: { deviceId: this.deviceId, sid: this.sid, groupNumber: dg.groupNumber, name: dg.name, redundancy: dg.redundancy },
    });
    for (const d of stmt.disks) {
      const { disk } = asm.addDisk(dg.name, d.path, { name: d.name, sizeMb: d.sizeMb });
      this.bus.publish({
        topic: 'oracle.asm.disk-added',
        payload: { deviceId: this.deviceId, sid: this.sid, diskgroup: dg.name, diskNumber: disk.diskNumber, diskName: disk.name, path: disk.path, sizeMb: disk.sizeMb },
      });
    }
    return emptyResult('Diskgroup created.');
  }

  executeDropDiskgroup(stmt: DropDiskgroupStatement): ResultSet {
    const { diskPaths } = this.instance.asm.dropDiskgroup(stmt.name, stmt.includingContents);
    this.bus.publish({
      topic: 'oracle.asm.diskgroup-dropped',
      payload: { deviceId: this.deviceId, sid: this.sid, name: stmt.name.toUpperCase(), diskPaths },
    });
    return emptyResult('Diskgroup dropped.');
  }

  executeAlterDiskgroup(stmt: AlterDiskgroupStatement): ResultSet {
    const asm = this.instance.asm;
    switch (stmt.action.kind) {
      case 'ADD_DISK':
        for (const d of stmt.action.disks) {
          const { diskgroup, disk } = asm.addDisk(stmt.name, d.path, { name: d.name, sizeMb: d.sizeMb, failgroup: d.failgroup });
          this.bus.publish({
            topic: 'oracle.asm.disk-added',
            payload: { deviceId: this.deviceId, sid: this.sid, diskgroup: diskgroup.name, diskNumber: disk.diskNumber, diskName: disk.name, path: disk.path, sizeMb: disk.sizeMb },
          });
        }
        return emptyResult('Diskgroup altered.');
      case 'DROP_DISK':
        for (const id of stmt.action.identifiers) {
          const { diskgroup, disk } = asm.dropDisk(stmt.name, id);
          this.bus.publish({
            topic: 'oracle.asm.disk-dropped',
            payload: { deviceId: this.deviceId, sid: this.sid, diskgroup: diskgroup.name, diskName: disk.name, path: disk.path },
          });
        }
        return emptyResult('Diskgroup altered.');
      case 'REBALANCE': case 'MOUNT': case 'DISMOUNT':
        return emptyResult('Diskgroup altered.');
    }
  }
}
