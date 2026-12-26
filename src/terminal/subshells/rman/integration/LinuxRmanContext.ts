/**
 * LinuxRmanContext — adapts an Equipment (LinuxServer / LinuxPC) to
 * IRmanOracleContext for the RMAN session.
 *
 * VFS writes go through the device's `writeFileFromEditor` which is the
 * stable cross-device file-write surface.
 *
 * When the device has a registered OracleDatabase (booted via sqlplus or
 * the database commands), every accessor delegates to the live instance
 * so dbName, datafile paths, and instance state stay in sync with the
 * rest of the simulator. Without one, the context falls back to the
 * canonical ORCL/OPEN defaults so RMAN remains usable on a plain device.
 */

import { MS_PER_DAY } from '../core/completedTime';
import type { StandbyCriterion } from '@/database/oracle/dataguard/StandbyContact';
import type { FlashbackTarget } from '@/database/oracle/OracleInstance';
import { declaredBytesOfImage } from '@/database/oracle/storage/OracleFileSize';
import { segmentAt } from '@/database/oracle/storage/SegmentCatalog';
import type { ByteRange } from '@/network/devices/linux/VirtualFileSystem';
import type { FailureRegistry } from '@/database/oracle/diagnostics/FailureRegistry';
import { ORACLE_CREATED_FILE_MODE } from '@/database/oracle/storage/OracleFileModes';
import type { RmanAuditRecord } from '../audit/RmanAuditClassifier';
import { DbId } from '../values/DbId';
import { ok, err, type Result } from '../core/Result';
import type {
  IRmanOracleContext, DatafileInfo, TempfileInfo, VfsAdapter, ConnectTargetOutcome, MountedControlFilePort, RecordedBackupPiece,
  SqlStatementOutcome, SqlQueryOutcome, SqlReportOutcome, DescribeOutcome, RmanCredentials, ArchivedLogRecord, BlockCorruptionType, KnownBlockCorruption, SegmentOwnership,
} from './IRmanOracleContext';
import type { DatabaseFileRequest, ShippedDatabaseFile } from '@/database/oracle/ShippedDatabaseFile';
import type { MountedDatabaseDescription } from '@/adapters/OracleDatabaseDuplication';
import type { OracleNetResult } from '@/network/oracle-net/wire/OracleNetCall';
import type { HostCapableDevice } from '@/network';
import { resolveOracleConnectTarget } from '@/terminal/commands/oracleNet';
import type { ChannelSessionDescription, HostCommandOutcome, ConnectPeerOutcome } from './IRmanOracleContext';
import type { Equipment } from '@/network';
import type { RmanError } from '../core/RmanError';
import { rmanCreatedFileExists, rmanFileCreateFailed } from '../core/RmanMessages';
import type { Errno } from '@/network/core/Errno';
import type { FrozenCheckpoint } from '@/database/oracle/OracleStorage';
import type { OnlineRedoLog } from '@/database/oracle/OracleInstance';
import type { OracleDatabase } from '@/database/oracle/OracleDatabase';
import type { RmanOutputLine, RmanStatusKey, RmanStatusRow } from '@/database/oracle/events';
import { DEFAULT_OS_CONTEXT, type OsSecurityContext } from '@/database/oracle/security/types';
import { getOracleDatabase, localOracleDatabase } from '@/terminal/commands/database';
import { localInstanceNamedBy, type LocalInstance } from '@/database/oracle/client/LocalInstance';
import { ORACLE_CONFIG, ORACLE_ERRORS, oracleError, parameterFilePath } from '@/database/oracle/OracleConfig';
import { dataColumnsOf, type SessionDisplay } from '@/database/oracle/commands/QueryResultRenderer';
import { describeObject } from '@/database/oracle/commands/DescribeObject';
import { anonymousBlockFailed, type ResultSet } from '@/database/engine/executor/ResultSet';
import { isPlsqlBlock } from '../core/sqlStatement';
import { ParserError } from '@/database/engine/parser/ParserError';
import { syntaxErrorMessage } from '@/database/oracle/commands/ErrorPosition';
import { simulationNowMs } from '@/network/core/SystemClock';
import { PathClock } from '@/network/core/time/PathClock';
import { archivedLogFromPath } from '../core/archivedLogNaming';
import { recoveryAreaUsage } from '@/database/oracle/storage/RecoveryArea';
import { datafileChangedBytes, datafileSpace } from '@/database/oracle/storage/DatafileSpace';
import { datafileSegmentBlocks, type SegmentBlocksByKind } from '@/database/oracle/storage/SegmentCatalog';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import type { OracleNetSession } from '@/network/oracle-net/OracleNetClient';
import {
  callOverOracleNet, logonOverOracleNet, databaseFileOverOracleNet, executeOverOracleNet, shipDatafileOverOracleNet,
} from '@/network/oracle-net/OracleNetSqlClient';
import { OracleNetCallId, OracleNetCallStatus, oracleNetClientIdentity } from '@/network/oracle-net/wire/OracleNetCall';

interface FsCapableEquipment {
  executeShellCommandSync?(command: string): string;
  writeFileFromEditor(path: string, content: string, declaredSizeBytes?: number): boolean;
  createFileAsOracle?(
    path: string, content: string, options: { declaredSizeBytes?: number; mode?: number; exclusive?: boolean },
  ): 'written' | 'refused' | Errno;
  freeDiskBytes?(): number;
  readFileForEditor?(path: string): string | null;
  readFile?(path: string): string | null;
  editorPathKind?(path: string): string;
  deleteFileFromEditor?(path: string): boolean;
  deleteFile?(path: string): boolean;
  makeDirectoryAsOracle?(path: string): boolean;
  overwrittenFileRanges?(path: string): readonly ByteRange[];
  setOverwrittenFileRanges?(path: string, ranges: readonly ByteRange[]): void;
}

const LOB_CHARACTERS_SHOWN = 80;

interface SqlAnswer {
  readonly isQuery?: boolean;
  readonly columns?: ReadonlyArray<{ readonly name: string }>;
  readonly rows?: ReadonlyArray<ReadonlyArray<unknown>>;
  readonly message?: string;
  readonly report?: readonly string[];
}

const ORADATA_BASE = `${ORACLE_CONFIG.BASE}/oradata`;

const sqlLiteral = (text: string): string => `'${text.replace(/'/g, "''")}'`;

function rmanCallerOn(device: Equipment, user?: string): OsSecurityContext {
  const host = device as HostCapableDevice;
  const caller = host.oracleCaller?.('rman', user) ?? DEFAULT_OS_CONTEXT;
  const clientPid = host.clientProgram?.()?.pid;
  return clientPid === undefined ? caller : { ...caller, clientPid };
}

const epochOf = (value: unknown): number => new Date(value as string | Date).getTime();

export class LinuxRmanContext implements IRmanOracleContext {
  readonly vfs: VfsAdapter;
  private _sysdbaExecutor: import('@/database/oracle/OracleExecutor').OracleExecutor | null = null;
  private _rmanSid: number | null = null;
  private _pollingSid: number | null = null;
  private readonly _peerSessions = new Map<number, OracleNetSession>();
  private _rmanStatusRow: RmanStatusKey | null = null;

  private constructor(
    private readonly _device: Equipment,
    private readonly _oracle: OracleDatabase | null,
    private readonly _netSession: OracleNetSession | null = null,
    private readonly _launchingUser?: string,
    private readonly _connectIdentifier?: string,
    private readonly _dialPeerSession?: () => OracleNetSession | null,
  ) {
    this.vfs    = this._buildVfsAdapter();
  }

  get dbName(): string { return this._oracle?.instance.databaseName ?? ORACLE_CONFIG.SID; }

  get dbId(): DbId { return this._oracle ? DbId.of(this._oracle.instance.getDbId(), this.dbName) : DbId.DEFAULT; }

  hostZoneName(): string {
    const device = this._device as unknown as { hostWallClock?: () => { zoneName(): string } };
    return this._oracle?.instance.hostClock().zoneName() ?? device.hostWallClock?.().zoneName() ?? 'UTC';
  }

  hostNowMs(): number {
    const device = this._device as unknown as { hostWallClock?: () => { nowMs(): number } };
    return this._oracle?.instance.hostClock().nowMs() ?? device.hostWallClock?.().nowMs() ?? simulationNowMs();
  }

  runHostCommand(command: string): HostCommandOutcome {
    const device = this._device as unknown as { runHostCommandSync?: (line: string) => string; hostCommandExitCode?: () => number };
    const output = device.runHostCommandSync?.(command) ?? '';
    return { output, exitCode: device.hostCommandExitCode?.() ?? 0 };
  }

  spendHostTime(ms: number): void {
    PathClock.wait(ms);
  }

  connectTarget(identifier: string, credentials?: RmanCredentials): ConnectTargetOutcome {
    const local = this._device as unknown as HostCapableDevice;
    const resolved = resolveOracleConnectTarget(
      local, identifier, getOracleDatabase);
    if (resolved.ok === false) return { ok: false, error: resolved.error };
    resolved.session?.close();
    return {
      ok: true,
      dbName: resolved.db.instance.config.sid,
      dbId: resolved.db.instance.getDbId(),
      remote: resolved.remote,
    };
  }

  connectPeer(identifier: string, credentials?: RmanCredentials): ConnectPeerOutcome {
    const resolved = LinuxRmanContext.forTarget(this._device, identifier, credentials, this._launchingUser);
    if (resolved.ok === false) return { ok: false, error: resolved.error };
    const peer = resolved.ctx;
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

  static forTarget(
    localDevice: Equipment,
    identifier: string,
    credentials?: RmanCredentials,
    launchingUser?: string,
  ): { ok: true; ctx: LinuxRmanContext; deviceId: string; remote: boolean }
     | { ok: false; error: string } {
    const resolved = resolveOracleConnectTarget(
      localDevice as unknown as HostCapableDevice, identifier,
      getOracleDatabase);
    if (resolved.ok === false) return { ok: false, error: resolved.error };
    const deviceId = resolved.db.instance.getDeviceId();
    const targetDevice = EquipmentRegistry.getInstance().getById(deviceId) ?? localDevice;
    const session = resolved.session ?? null;
    if (session) {
      const refus = LinuxRmanContext.logonOn(session, localDevice, credentials, launchingUser);
      if (refus !== null) {
        session.close();
        return { ok: false, error: refus };
      }
    }
    return {
      ok: true,
      ctx: new LinuxRmanContext(targetDevice, resolved.db, session, launchingUser, identifier, () => {
        const again = resolveOracleConnectTarget(localDevice as unknown as HostCapableDevice, identifier, getOracleDatabase);
        if (again.ok === false || again.session === undefined) return null;
        if (LinuxRmanContext.logonOn(again.session, localDevice, credentials, launchingUser) === null) return again.session;
        again.session.close();
        return null;
      }),
      deviceId,
      remote: resolved.remote,
    };
  }

  /**
   * Le processus serveur de la cible ouvre la session pour RMAN comme il
   * l'ouvre pour sqlplus : par un appel Logon sur le MEME fil que les
   * requetes qui suivront. Sans lui, la premiere requete arriverait sur
   * une session que le serveur n'a jamais authentifiee.
   */
  private static logonOn(
    session: OracleNetSession, localDevice: Equipment, credentials?: RmanCredentials, launchingUser?: string,
  ): string | null {
    const answer = logonOverOracleNet(session, {
      username: credentials?.username || 'SYS',
      password: credentials?.password ?? '',
      privilege: credentials?.asSysdba ?? true ? 'SYSDBA' : undefined,
      identity: oracleNetClientIdentity(rmanCallerOn(localDevice, launchingUser)),
    });
    return answer.status === OracleNetCallStatus.Error ? answer.error : null;
  }

  disconnect(): void {
    for (const sid of [...this._peerSessions.keys()]) this.closeChannelSession(sid);
    if (this._netSession !== null) LinuxRmanContext.logoffFrom(this._netSession);
  }

  private static logoffFrom(session: OracleNetSession): void {
    if (!session.isOpen()) return;
    callOverOracleNet(session, { call: OracleNetCallId.Logoff, body: {} });
    session.close();
  }

  static forDevice(device: Equipment, launchingUser?: string, instance: LocalInstance = localInstanceNamedBy(undefined)): LinuxRmanContext {
    const oracle = (() => {
      try { return localOracleDatabase((device as { id?: string }).id ?? '', instance); }
      catch { return null; }
    })();
    return new LinuxRmanContext(device, oracle, null, launchingUser);
  }

  /** Test-only: build a context with an explicit Oracle (skips the registry lookup). */
  static withOracle(device: Equipment, oracle: OracleDatabase | null): LinuxRmanContext {
    return new LinuxRmanContext(device, oracle);
  }

  getDatafiles(): ReadonlyArray<DatafileInfo> {
    // Cible DISTANTE : la liste se DEMANDE, elle ne se lit pas sur
    // l'objet du pair. C'est la meme vue, interrogee par le fil.
    const parLeFil = this._netSession ? this.datafilesOverOracleNet() : null;
    if (parLeFil) return parLeFil;
    // Live database: the canonical V$DATAFILE enumeration — a
    // tablespace created after boot is backed up / restored like any
    // other, and file numbers agree with the dictionary views.
    if (this._oracle) {
      return this._oracle.storage.listDatafiles();
    }
    // Oracle-less device: the canonical seeded layout.
    const base = `${ORADATA_BASE}/${this.dbName}`;
    return [
      { fileNo: 1, path: `${base}/system01.dbf`,  sizeBytes: 838_860_800, tablespace: 'SYSTEM'   },
      { fileNo: 2, path: `${base}/sysaux01.dbf`,  sizeBytes: 576_716_800, tablespace: 'SYSAUX'   },
      { fileNo: 3, path: `${base}/undotbs01.dbf`, sizeBytes: 209_715_200, tablespace: 'UNDOTBS1' },
      { fileNo: 4, path: `${base}/users01.dbf`,   sizeBytes: 104_857_600, tablespace: 'USERS'    },
    ];
  }

  getTempfiles(): ReadonlyArray<TempfileInfo> {
    if (this._oracle) return this._oracle.storage.listTempfiles();
    return [{ fileNo: 1, path: `${ORADATA_BASE}/${this.dbName}/temp01.dbf`, sizeBytes: 104_857_600, tablespace: 'TEMP', autoextend: true, maxSizeBytes: 34_359_721_984 }];
  }

  hasStandbyFor(criterion: StandbyCriterion): boolean {
    const instance = this._oracle?.instance;
    return instance === undefined || instance.databaseRole !== 'PRIMARY' || instance.standbysConcerned(criterion).length > 0;
  }

  standbyState(): 'MOUNTED' | 'OPEN' | null {
    const instance = this._oracle?.instance;
    if (instance === undefined || instance.databaseRole === 'PRIMARY') return null;
    return instance.isOpen ? 'OPEN' : 'MOUNTED';
  }

  isOpenReadOnly(): boolean {
    return this._oracle?.instance.state === 'OPEN' && this._oracle.instance.openReadOnly;
  }

  isDatafileInBackupMode(fileNo: number): boolean {
    return this._oracle?.storage.datafileState(fileNo)?.entry.onlineBackup?.active === true;
  }

  isDatafileOffline(fileNo: number): boolean {
    return this._oracle?.storage.datafileIsOffline(fileNo) ?? false;
  }

  setDatafileCopyTag(fileNo: number, tag: string): void {
    const state = this._oracle?.storage.datafileState(fileNo);
    if (state) state.entry.copyTag = tag;
  }

  setDatafileNeedsRecovery(fileNo: number, needsRecovery: boolean, restoredCheckpoint?: FrozenCheckpoint): void {
    const state = this._oracle?.storage.datafileState(fileNo);
    if (!state) return;
    state.entry.needsRecovery = needsRecovery;
    state.entry.restoredCheckpoint = needsRecovery ? restoredCheckpoint : undefined;
    this._oracle?.storage.leaveOnlineBackup(state.entry);
  }

  recoveredToTheEnd(): void { this._oracle?.instance.recoveredToTheEnd(); }

  getOnlineRedo(): ReadonlyArray<OnlineRedoLog> {
    return this._oracle?.instance.getOnlineRedo() ?? [];
  }

  markIncompleteRecovery(throughScn?: number): void {
    this._oracle?.instance.markIncompleteRecovery(throughScn);
  }

  resetToIncarnation(key: number): string | null {
    return this._oracle?.instance.resetToIncarnation(key) ?? null;
  }

  readSpfile(): string | null {
    const read = this.vfs.readFile(this.spfileInUse() ?? this.defaultSpfilePath());
    return read.ok ? new TextDecoder().decode(read.value) : null;
  }

  spfileInUse(): string | null { return this._oracle?.instance.spfileInUse ?? null; }

  defaultSpfilePath(): string { return parameterFilePath('spfile', this._oracle?.instance.config.sid ?? this.dbName); }

  startupWithoutParameterFile(mode?: 'NOMOUNT' | 'MOUNT'): readonly string[] {
    return this._oracle?.instance.startup(mode, { withoutParameterFile: true }) ?? [];
  }

  mountedControlFile(): MountedControlFilePort | undefined {
    const instance = this._netSession ? undefined : this._oracle?.instance;
    if (instance === undefined) return undefined;
    return {
      origin: instance.controlFile.origin,
      behindDatafiles: instance.controlFile.behindDatafiles,
      records: () => instance.controlFileRecords(),
      adopt: (image, keepsBackup) => instance.adoptBackupControlFile(image, keepsBackup),
      takeImplicitCrosscheck: () => instance.controlFile.takeImplicitCrosscheck(),
      databaseRecovered: () => instance.controlFile.databaseRecovered(),
      recordLogsLeftOnDisk: (fromScn) => instance.recordLogsLeftOnDisk(fromScn),
      recallBackup: (handle, setId, pieceId) => instance.recallBackup(handle, setId, pieceId),
    };
  }

  getFlashbackState() {
    const instance = this._oracle?.instance;
    const first = instance?.getFlashbackLogs()[0];
    return { on: instance?.flashbackOn === true, oldestScn: first?.scn, oldestTimeMs: first?.timeMs };
  }

  flashbackDatabase(target: FlashbackTarget): string {
    const instance = this._oracle?.instance;
    if (instance === undefined) return ORACLE_ERRORS.ORA_01034;
    const statement = this.flashbackStatementOf(target);
    if (statement === null) return instance.flashbackDatabase(target);
    instance.logAlertEvent(statement);
    const answer = instance.flashbackDatabase(target);
    if (answer.startsWith('ORA-')) instance.logStatementFailure(statement, answer);
    else instance.logStatementCompletion(statement);
    return answer;
  }

  private flashbackStatementOf(target: FlashbackTarget): string | null {
    if (target.kind === 'SCN' && !target.before) return `RMAN flashback database to scn ${target.value}`;
    if (target.kind !== 'RESTORE_POINT' || target.before) return null;
    const point = this._oracle?.instance.getRestorePoints().find((candidate) => candidate.name === target.name);
    return point === undefined ? null : `RMAN flashback database to before scn ${point.scn + 1} in incarnation ${point.incarnation}`;
  }

  getRestorePoints() {
    return this._oracle?.instance.getRestorePoints() ?? [];
  }

  getIncarnations() {
    return this._oracle?.instance.getIncarnations() ?? [];
  }

  getCurrentScn(): number {
    const distant = this.askRemoteScalar('SELECT current_scn FROM V$DATABASE', 'CURRENT_SCN');
    if (distant !== null) return Number(distant);
    return this._oracle?.instance.getCurrentScn() ?? 0;
  }

  getCheckpointScn(): number | undefined {
    return this._oracle?.instance.getCheckpointScn();
  }

  getNormalCloseCheckpointScn(): number | undefined {
    return this._oracle?.instance.normalCloseCheckpointScn();
  }

  getDatafileFreeBytes(): ReadonlyMap<number, number> | undefined {
    if (this._netSession) {
      const result = this.askRemote('SELECT FILE_ID, SUM(BYTES) AS FREE_BYTES FROM DBA_FREE_SPACE GROUP BY FILE_ID');
      if (!result) return undefined;
      const fileColumn = result.columns.findIndex((c) => c.name.toUpperCase() === 'FILE_ID');
      const freeColumn = result.columns.findIndex((c) => c.name.toUpperCase() === 'FREE_BYTES');
      if (fileColumn < 0 || freeColumn < 0) return undefined;
      return new Map(result.rows.map((row) => [Number(row[fileColumn]), Number(row[freeColumn])]));
    }
    if (!this._oracle) return undefined;
    return new Map(datafileSpace(this._oracle.storage).map((space) => [space.fileNo, space.freeBytes]));
  }

  getDatafileSegmentBlocks(): ReadonlyMap<number, SegmentBlocksByKind> | undefined {
    if (this._netSession) {
      const result = this.askRemote("SELECT FILE_ID, SUM(DECODE(SUBSTR(SEGMENT_TYPE, 1, 5), 'INDEX', 0, BLOCKS)) AS DATA_BLOCKS, SUM(DECODE(SUBSTR(SEGMENT_TYPE, 1, 5), 'INDEX', BLOCKS, 0)) AS INDEX_BLOCKS FROM DBA_EXTENTS WHERE FILE_ID IS NOT NULL GROUP BY FILE_ID");
      if (!result) return undefined;
      const column = (name: string): number => result.columns.findIndex((c) => c.name.toUpperCase() === name);
      const [fileColumn, dataColumn, indexColumn] = [column('FILE_ID'), column('DATA_BLOCKS'), column('INDEX_BLOCKS')];
      if (fileColumn < 0 || dataColumn < 0 || indexColumn < 0) return undefined;
      return new Map(result.rows.map((row) => [Number(row[fileColumn]), { data: Number(row[dataColumn]), index: Number(row[indexColumn]) }]));
    }
    if (!this._oracle) return undefined;
    return datafileSegmentBlocks(this._oracle.storage);
  }

  getDatafileChangedBytes(incrementalStartScns: ReadonlyMap<number, number>): ReadonlyMap<number, number> | undefined {
    if (this._netSession || !this._oracle) return undefined;
    return datafileChangedBytes(this._oracle.storage, incrementalStartScns);
  }

  switchChangeTrackingBitmap(): void {
    if (!this._netSession) this._oracle?.instance.switchChangeTrackingBitmap();
  }

  changeTrackingCovers(parentCheckpointScn: number): boolean {
    return !this._netSession && (this._oracle?.instance.changeTrackingCovers(parentCheckpointScn) ?? false);
  }

  restartChangeTracking(): void {
    if (!this._netSession) this._oracle?.instance.restartChangeTracking();
  }

  getCheckpointTime(): Date | undefined {
    return this._oracle?.instance.getCheckpointTime();
  }

  receiveDatafile(file: ShippedDatabaseFile): Result<string, RmanError> {
    if (this._netSession) {
      const answer = shipDatafileOverOracleNet(this._netSession, file);
      return answer.status === OracleNetCallStatus.Error ? err({ code: 'ERROR_STACK', message: answer.error }) : ok(String(answer.result?.rows[0]?.[0] ?? file.path));
    }
    if (this._oracle === null) {
      const written = this.vfs.writeFile(file.path, new TextEncoder().encode(file.body), file.sizeBytes);
      return written.ok === false ? written : ok(file.path);
    }
    const oracle = this._oracle;
    return this._served(() => oracle.receiveShippedDatafile(file));
  }

  describeMountedDatabase(): MountedDatabaseDescription | null {
    const answer = this._databaseFile({ operation: 'DESCRIBE', path: '' });
    return answer.ok ? answer.value.mountedDatabase ?? null : null;
  }

  readServerFile(path: string): Result<string, RmanError> {
    const answer = this._databaseFile({ operation: 'READ', path });
    return answer.ok === false ? answer : ok(answer.value.fileText ?? '');
  }

  removeServerFile(path: string): void { this._databaseFile({ operation: 'REMOVE', path }); }

  netServiceName(): string | undefined { return this._connectIdentifier; }

  private _databaseFile(request: DatabaseFileRequest): Result<Pick<OracleNetResult, 'fileText' | 'mountedDatabase'>, RmanError> {
    if (this._netSession) {
      const answer = databaseFileOverOracleNet(this._netSession, request);
      return answer.status === OracleNetCallStatus.Error ? err({ code: 'ERROR_STACK', message: answer.error }) : ok(answer.result ?? {});
    }
    const oracle = this._oracle;
    return oracle === null ? err({ code: 'ERROR_STACK', message: ORACLE_ERRORS.ORA_01034 }) : this._served(() => oracle.serveDatabaseFile(request));
  }

  private _served<T>(serve: () => T): Result<T, RmanError> {
    try {
      return ok(serve());
    } catch (error) {
      return err({ code: 'ERROR_STACK', message: error instanceof Error ? error.message : String(error) });
    }
  }

  checkpointDatafiles(): void {
    this._oracle?.instance.performCheckpoint();
  }

  runSqlStatement(statement: string): SqlStatementOutcome {
    const executed = this._executeSql(statement);
    if (executed.ok === false) return executed;
    const { result } = executed;
    const lines: string[] = [...(result.report ?? [])];
    if (result.message) lines.push(...result.message.split('\n'));
    for (const row of result.rows ?? []) lines.push(row.map(String).join(' '));
    return { ok: true, lines: lines.map(l => l.trim()).filter(Boolean) };
  }

  querySqlStatement(statement: string): SqlQueryOutcome {
    const executed = this._executeSql(statement);
    if (executed.ok === false) return executed;
    return { ok: true, columns: (executed.result.columns ?? []).map(column => column.name), rows: executed.result.rows ?? [] };
  }

  reportSqlStatement(statement: string): SqlReportOutcome {
    const executed = this._executeSql(statement);
    if (executed.ok === false) return executed;
    const { result } = executed;
    if (isPlsqlBlock(statement) && result.message !== undefined && anonymousBlockFailed(result.message)) return { ok: false, error: result.message };
    if (result.isQuery !== true) return { ok: true, columns: null };
    const session = this._sysdbaExecutor?.getContext().session as SessionDisplay | undefined;
    return { ok: true, columns: dataColumnsOf(result as unknown as ResultSet, session, this._sysdbaExecutor?.serverZone(), LOB_CHARACTERS_SHOWN) };
  }

  describeObject(objectName: string): DescribeOutcome {
    if (this._netSession) {
      const answer = callOverOracleNet(this._netSession, { call: OracleNetCallId.Describe, body: { objectName } });
      if (answer.status === OracleNetCallStatus.Error) return { ok: false, error: answer.error };
      return answer.result?.described ? { ok: true, described: answer.result.described } : { ok: false, error: ORACLE_ERRORS.ORA_03113 };
    }
    const oracle = this._oracle;
    if (!oracle) return { ok: false, error: ORACLE_ERRORS.ORA_01034 };
    const executor = this._rmanExecutor(oracle);
    return { ok: true, described: describeObject(oracle, executor, executor.getContext().currentSchema, objectName) };
  }

  private _executeSql(statement: string): { readonly ok: true; readonly result: SqlAnswer } | { readonly ok: false; readonly error: string } {
    if (this._netSession) return this._executeOverOracleNet(statement);
    const oracle = this._oracle;
    if (!oracle) return { ok: false, error: ORACLE_ERRORS.ORA_01034 };
    try {
      return { ok: true, result: oracle.executeSql(this._rmanExecutor(oracle), statement.replace(/;$/, '')) };
    } catch (e) {
      if (e instanceof ParserError) {
        const lines = statement.replace(/;$/, '').split('\n');
        const offset = lines.slice(0, Math.max(e.position.line - 1, 0)).reduce((sum, line) => sum + line.length + 1, 0) + Math.max(e.position.column - 1, 0);
        return { ok: false, error: syntaxErrorMessage(e.message, lines.join('\n'), offset) ?? ORACLE_ERRORS.ORA_00900 };
      }
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  /**
   * Une cible DISTANTE repond par le fil, jamais par son objet.
   * `resolveOracleConnectTarget` a deja ouvert la session Oracle Net que
   * `sqlplus` utilise ; RMAN la jetait et interrogeait la base du pair
   * en memoire, si bien qu'aucune trame ne portait ses commandes.
   */
  private _executeOverOracleNet(statement: string): { readonly ok: true; readonly result: SqlAnswer } | { readonly ok: false; readonly error: string } {
    const answer = executeOverOracleNet(this._netSession, statement.replace(/;$/, ''));
    if (answer.status === OracleNetCallStatus.Error) return { ok: false, error: answer.error };
    return answer.result ? { ok: true, result: answer.result } : { ok: false, error: ORACLE_ERRORS.ORA_03113 };
  }

  /**
   * Une cible DISTANTE repond par le fil, jamais par son objet. Ce port
   * est le SEUL endroit ou une question part vers elle ; les accesseurs
   * qui suivent le posent tous, avec leur vue.
   */
  private askRemote(sql: string): {
    columns: ReadonlyArray<{ name: string }>;
    rows: ReadonlyArray<ReadonlyArray<unknown>>;
  } | null {
    if (!this._netSession) return null;
    const answer = executeOverOracleNet(this._netSession, sql);
    if (answer.status === OracleNetCallStatus.Error || !answer.result) return null;
    return { columns: answer.result.columns, rows: answer.result.rows };
  }

  /** La premiere valeur d'une colonne nommee, ou null si la vue ne repond pas. */
  private askRemoteScalar(sql: string, colonne: string): unknown {
    const result = this.askRemote(sql);
    if (!result || result.rows.length === 0) return null;
    const index = result.columns.findIndex((c) => c.name.toUpperCase() === colonne);
    return index < 0 ? null : result.rows[0][index];
  }

  /** Toutes les valeurs d'une colonne nommee, ou null si la vue ne repond pas. */
  private askRemoteColumn(sql: string, colonne: string): string[] | null {
    const result = this.askRemote(sql);
    if (!result) return null;
    const index = result.columns.findIndex((c) => c.name.toUpperCase() === colonne);
    if (index < 0) return null;
    return result.rows.map((row) => String(row[index]));
  }

  private remoteRecords(sql: string): ReadonlyArray<Readonly<Record<string, unknown>>> | null {
    const result = this.askRemote(sql);
    if (result === null) return null;
    const names = result.columns.map((column) => column.name.toUpperCase());
    return result.rows.map((row) => Object.fromEntries(names.map((name, index) => [name, row[index]])));
  }

  private archivedLogsOverOracleNet(): ArchivedLogRecord[] | null {
    const logs = this.remoteRecords("SELECT * FROM V$ARCHIVED_LOG WHERE deleted = 'NO'");
    if (logs === null) return null;
    const incarnations = new Map((this.remoteRecords('SELECT * FROM V$DATABASE_INCARNATION') ?? []).map((row) => [Number(row.RESETLOGS_ID), Number(row['INCARNATION#'])]));
    return logs.map((row) => ({
      thread: Number(row['THREAD#']), sequence: Number(row['SEQUENCE#']), path: String(row.NAME),
      firstScn: Number(row['FIRST_CHANGE#']), nextScn: Number(row['NEXT_CHANGE#']), firstTime: epochOf(row.FIRST_TIME), nextTime: epochOf(row.NEXT_TIME),
      recid: Number(row.RECID), expired: row.STATUS === 'X', unavailable: row.STATUS === 'U', incarnation: incarnations.get(Number(row.RESETLOGS_ID)),
    }));
  }

  private datafilesOverOracleNet(): DatafileInfo[] | null {
    const files = this.remoteRecords('SELECT * FROM V$DATAFILE');
    if (files === null) return null;
    const tablespaces = new Map((this.remoteRecords('SELECT * FROM V$TABLESPACE') ?? []).map((row) => [Number(row['TS#']), String(row.NAME)]));
    return files.map((row) => {
      const readOnly = row.ENABLED === 'READ ONLY';
      return {
        fileNo: Number(row['FILE#']), path: String(row.NAME), sizeBytes: Number(row.BYTES), tablespace: tablespaces.get(Number(row['TS#'])) ?? '',
        readOnly, offline: row.STATUS === 'OFFLINE' || row.STATUS === 'SYSOFF' || row.STATUS === 'RECOVER',
        ...(readOnly ? { frozenCheckpointScn: Number(row['CHECKPOINT_CHANGE#']) } : {}),
      };
    });
  }

  getSegmentAt(fileNo: number, block: number): SegmentOwnership | undefined {
    if (this._netSession) {
      const result = this.askRemote(`SELECT OWNER, SEGMENT_NAME, SEGMENT_TYPE FROM DBA_EXTENTS WHERE FILE_ID = ${fileNo} AND ${block} BETWEEN BLOCK_ID AND BLOCK_ID + BLOCKS - 1`);
      const row = result?.rows[0];
      return row === undefined ? undefined : { owner: String(row[0]), name: String(row[1]), type: String(row[2]) };
    }
    return this._oracle === null || this._oracle === undefined ? undefined : segmentAt(this._oracle.storage as import('@/database/oracle/OracleStorage').OracleStorage, fileNo, block);
  }

  getSessionTracePath(): string | undefined {
    const sid = this.attachRmanSession();
    return sid === null || !this._oracle ? undefined : this._oracle.instance.sessionTracePath(this._oracle.instance.getServerProcess(sid)?.pid ?? 0);
  }

  recordControlFileAutobackupFailure(reason: readonly string[], byServer: boolean): void {
    this._oracle?.instance.controlFileAutobackupFailed(reason, byServer);
  }

  recordControlFileAutobackup(handle: string): void {
    this._oracle?.instance.controlFileAutobackupWritten(handle);
  }

  recordBlockMediaRecovery(): void {
    for (const entry of ['Started Block Media Recovery', 'Completed Block Media Recovery']) this._oracle?.instance.logAlertEvent(entry);
  }

  recordBlockCorruption(fileNo: number, blocks: number, type: BlockCorruptionType, found: { block?: number; seenByBackup?: boolean } = {}): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.block-corruption.found',
      payload: {
        deviceId: (this._device as { id?: string }).id ?? '',
        sid: oracle.instance.config.sid,
        fileNo, blocks, type, ...found,
      },
    });
  }

  recordMediaRecovery(target: string, archivedPaths: readonly string[], onlineSequences: readonly number[], complete: boolean): void {
    this._oracle?.instance.recordMediaRecovery(target, archivedPaths, onlineSequences, complete);
  }

  getDatafilesRefusedAtOpen(): ReadonlySet<number> { return this._oracle?.instance.datafilesRefusedAtOpen ?? new Set(); }

  getFailureRegistry(): FailureRegistry | undefined { return this._oracle?.instance.failures; }

  getBlockCorruptions(): ReadonlyArray<KnownBlockCorruption> {
    const enregistres = this._oracle?.instance.getRuntimeState().blockCorruptions ?? [];
    return enregistres.map(c => ({ fileNo: c.fileNo, blocks: c.blocks, block: c.block, seenByBackup: c.seenByBackup }));
  }

  clearBlockCorruption(fileNo: number, block?: number): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.block-corruption.repaired',
      payload: {
        deviceId: (this._device as { id?: string }).id ?? '',
        sid: oracle.instance.config.sid,
        fileNo, ...(block === undefined ? {} : { block }),
      },
    });
  }

  getUnrecoverableFiles(): ReadonlyArray<{ fileNo: number; path: string }> {
    const plages = this._oracle?.instance.getRuntimeState().nonloggedRanges ?? [];
    if (plages.length === 0) return [];
    const touches = new Set(plages.map(r => r.tablespace.toUpperCase()));
    return this.getDatafiles()
      .filter(df => touches.has(df.tablespace.toUpperCase()))
      .map(df => ({ fileNo: df.fileNo, path: df.path }));
  }

  clearUnrecoverable(tablespace: string): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.nonlogged-block.cleared',
      payload: {
        deviceId: (this._device as { id?: string }).id ?? '',
        sid: oracle.instance.config.sid,
        tablespace,
      },
    });
  }

  recordBackupCorruption(entry: {
    setStamp: number; fileNo: number; blocks: number;
    markedCorrupt: boolean; type: BlockCorruptionType; kind: 'BACKUPSET' | 'COPY';
  }): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.backup-corruption.found',
      payload: {
        deviceId: (this._device as { id?: string }).id ?? '',
        sid: oracle.instance.config.sid,
        ...entry,
      },
    });
  }

  recordBackupPiece(piece: RecordedBackupPiece): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.backup.recorded',
      payload: {
        deviceId:    (this._device as { id?: string }).id ?? '',
        sid:         oracle.instance.config.sid,
        setId:       piece.setId,
        pieceId:     piece.pieceId,
        setCount:    piece.setCount,
        pieceNo:     piece.pieceNo,
        sectionBlocks: piece.sectionBlocks,
        copyNo:      piece.copyNo,
        type:        piece.type,
        handle:      piece.handle,
        bytes:       piece.bytes,
        startedAt:   piece.startedAt,
        completedAt: piece.completedAt,
        status:      'COMPLETED',
        tag:         piece.tag,
        incrementalLevel: piece.incrementalLevel,
        controlfileIncluded: piece.controlfileIncluded,
        controlfileCheckpointScn: piece.controlfileCheckpointScn,
        ...(piece.spfileIncluded === true ? { spfileModifiedAt: oracle.instance.spfileModifiedAt } : {}),
        datafiles:   piece.datafiles,
        archivedLogs: piece.archivedLogs,
        inputBytes:  piece.inputBytes,
        rmanStatus:  this._rmanStatusRow ?? undefined,
      },
    });
  }

  recordAggregateInput(blocks: number, startedAt: number, updatedAt: number): void {
    const oracle = this._oracle;
    const session = oracle?.getConnections().find(connection => connection.sid === this._rmanSid);
    if (!oracle || session === undefined) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.session.longops',
      payload: {
        deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid, session: { sid: session.sid, serial: session.serial, username: session.username },
        opname: 'RMAN: aggregate input', target: '37', targetDesc: 'backup', sofar: blocks, totalwork: blocks, units: 'Blocks', context: 3, startedAt, updatedAt,
      },
    });
  }

  attachRmanSession(): number | null {
    if (this._rmanSid !== null) return this._rmanSid;
    if (this._netSession) {
      this._rmanSid = LinuxRmanContext.sidServing(this._netSession);
      this._pollingSid = this.openChannelSession();
      return this._rmanSid;
    }
    const oracle = this._oracle;
    if (!oracle || oracle.instance.state === 'SHUTDOWN') return null;
    try {
      const connection = oracle.connectAsSysdba(rmanCallerOn(this._device, this._launchingUser));
      this._sysdbaExecutor = connection.executor;
      this._rmanSid = connection.sid;
      this._pollingSid = this.openChannelSession();
    } catch {
      return null;
    }
    return this._rmanSid;
  }

  private static sidServing(session: OracleNetSession): number | null {
    const answer = executeOverOracleNet(session, "SELECT SYS_CONTEXT('USERENV', 'SID') AS SID FROM DUAL");
    const sid = Number(answer.status === OracleNetCallStatus.Error ? NaN : answer.result?.rows[0]?.[0]);
    return Number.isInteger(sid) && sid > 0 ? sid : null;
  }

  openChannelSession(): number | null {
    if (this._netSession !== null) {
      const session = this._dialPeerSession?.() ?? null;
      if (session === null) return null;
      const sid = LinuxRmanContext.sidServing(session);
      if (sid === null) session.close();
      else this._peerSessions.set(sid, session);
      return sid;
    }
    if (!this._oracle || this._oracle.instance.state === 'SHUTDOWN') return null;
    try {
      return this._oracle.connectAsSysdba(rmanCallerOn(this._device, this._launchingUser)).sid;
    } catch {
      return null;
    }
  }

  closeChannelSession(sid: number): void {
    const peer = this._peerSessions.get(sid);
    if (peer !== undefined) {
      LinuxRmanContext.logoffFrom(peer);
      this._peerSessions.delete(sid);
    } else if (this._netSession === null && this.isChannelSessionOpen(sid)) this._oracle?.disconnect(sid);
  }

  isChannelSessionOpen(sid: number): boolean {
    if (this._netSession !== null) return this._peerSessions.get(sid)?.isOpen() === true;
    return this._oracle?.getConnections().some(connection => connection.sid === sid) === true;
  }

  describeChannelSession(sid: number, { module, clientInfo }: ChannelSessionDescription): void {
    const peer = this._peerSessions.get(sid);
    if (peer !== undefined) {
      const calls = [
        ...(module === undefined ? [] : [`SET_MODULE(${sqlLiteral(module)}, NULL);`]),
        ...(clientInfo === undefined ? [] : [`SET_CLIENT_INFO(${clientInfo === null ? 'NULL' : sqlLiteral(clientInfo)});`]),
      ];
      executeOverOracleNet(peer, `BEGIN ${calls.map(call => `DBMS_APPLICATION_INFO.${call}`).join(' ')} END;`);
      return;
    }
    const session = this._oracle?.getSession(sid);
    if (module !== undefined) session?.setModule(module, null);
    if (clientInfo !== undefined) session?.setClientInfo(clientInfo);
  }

  detachRmanSession(): void {
    if (this._pollingSid !== null) this.closeChannelSession(this._pollingSid);
    this._pollingSid = null;
    if (this._rmanSid !== null && !this._netSession) this._oracle?.disconnect(this._rmanSid);
    this._rmanSid = null;
    this._sysdbaExecutor = null;
  }

  createRmanStatusRow(row: Omit<RmanStatusRow, 'recid' | 'stamp'>): RmanStatusKey | null {
    const oracle = this._oracle;
    if (!oracle || oracle.instance.state === 'SHUTDOWN') return null;
    const key = { recid: (oracle.instance.getRuntimeState().rmanStatus.at(-1)?.recid ?? 0) + 1, stamp: oracle.instance.stampAt(row.startTime) };
    this.updateRmanStatusRow({ ...row, ...key });
    return key;
  }

  updateRmanStatusRow(row: RmanStatusRow): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.rman.status',
      payload: { deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid, row },
    });
  }

  setRmanStatusRow(key: RmanStatusKey | null): void {
    this._rmanStatusRow = key;
  }

  recordRmanOutput(line: Omit<RmanOutputLine, 'recid' | 'stamp'>): void {
    const oracle = this._oracle;
    if (!oracle) return;
    const recid = (oracle.instance.getRuntimeState().rmanOutput.at(-1)?.recid ?? 0) + 1;
    oracle.instance.getBus().publish({
      topic: 'oracle.rman.output',
      payload: {
        deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid,
        line: { ...line, recid, stamp: oracle.instance.stampAt(this.hostNowMs()) },
      },
    });
  }

  expireRmanOutput(keptDays: number): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.rman.output.expired',
      payload: {
        deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid,
        beforeStamp: keptDays === 0 ? Number.MAX_SAFE_INTEGER : oracle.instance.stampAt(this.hostNowMs() - keptDays * MS_PER_DAY),
      },
    });
  }

  setRmanClientInfo(info: string | null): void {
    const value = info === null ? 'NULL' : sqlLiteral(info);
    this.runSqlStatement(`BEGIN DBMS_APPLICATION_INFO.SET_CLIENT_INFO(${value}); END;`);
  }

  private _rmanExecutor(oracle: OracleDatabase): import('@/database/oracle/OracleExecutor').OracleExecutor {
    if (this._sysdbaExecutor === null) this.attachRmanSession();
    return this._sysdbaExecutor ?? (this._sysdbaExecutor = oracle.connectAsSysdba(rmanCallerOn(this._device, this._launchingUser)).executor);
  }

  recordAudit(record: RmanAuditRecord): void {
    this._oracle?.catalog.recordRmanAudit(
      record.session, record.user,
      { operation: record.operation, objectType: record.objectType, deviceType: record.deviceType },
      record.returncode,
    );
  }

  recordBackupPieceDeleted(handle: string): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.backup.deleted',
      payload: { deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid, handle },
    });
  }

  recordBackupPieceExpired(handle: string, expired: boolean): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.backup.expired',
      payload: { deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid, handle, expired },
    });
  }

  recordArchivedLogDeleted(path: string): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.archive-log.deleted',
      payload: { deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid, path },
    });
  }

  recordArchivedLogExpired(path: string, expired: boolean): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.archive-log.expired',
      payload: { deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid, path, expired },
    });
  }

  recordArchivedLogUnavailable(path: string, unavailable: boolean): void {
    const oracle = this._oracle;
    if (!oracle) return;
    oracle.instance.getBus().publish({
      topic: 'oracle.archive-log.unavailable',
      payload: { deviceId: (this._device as { id?: string }).id ?? '', sid: oracle.instance.config.sid, path, unavailable },
    });
  }

  getRecoveryAreaUsedBytes(): number {
    const distant = this.askRemoteScalar(
      'SELECT space_used FROM V$RECOVERY_FILE_DEST', 'SPACE_USED');
    if (distant !== null) return Number(distant);
    const oracle = this._oracle;
    if (!oracle) return 0;
    return recoveryAreaUsage(
      oracle.instance.getParameter('db_recovery_file_dest') ?? ORACLE_CONFIG.FRA,
      oracle.instance.getParameter('db_recovery_file_dest_size'),
      oracle.instance.getRuntimeState(),
      oracle.instance.getFlashbackLogFiles().length).usedBytes;
  }

  getSpfileParam(name: string): string | undefined {
    const key = name.toLowerCase();
    const distant = this.askRemoteScalar(
      `SELECT value FROM V$PARAMETER WHERE name = '${key}'`, 'VALUE');
    if (distant !== null && String(distant) !== '') return String(distant);
    const live = this._oracle?.instance.getParameter(key);
    if (live !== undefined && live !== '') return live;
    if (this._oracle?.instance.state === 'NOMOUNT') return undefined;
    const sid = this.dbName;
    const map: Record<string, string> = {
      db_name:               sid,
      db_unique_name:        sid,
      instance_name:         sid,
      service_names:         this._oracle?.instance.config.serviceName ?? sid,
      db_recovery_file_dest: ORACLE_CONFIG.FRA,
      control_files:         `${ORADATA_BASE}/${sid}/control01.ctl`,
    };
    return map[key];
  }

  /** Live instance state — falls back to OPEN when no Oracle is registered. */
  getInstanceState(): 'SHUTDOWN' | 'NOMOUNT' | 'MOUNT' | 'OPEN' {
    const distant = this.askRemoteScalar('SELECT status FROM V$INSTANCE', 'STATUS');
    const lu = distant === null ? null : String(distant).toUpperCase();
    if (lu === 'OPEN' || lu === 'MOUNTED' || lu === 'STARTED' || lu === 'SHUTDOWN') {
      // V$INSTANCE nomme MOUNTED et STARTED ce que RMAN appelle MOUNT et
      // NOMOUNT : c'est la vue qui fait foi, pas le vocabulaire interne.
      return lu === 'MOUNTED' ? 'MOUNT' : lu === 'STARTED' ? 'NOMOUNT' : lu;
    }
    return this._oracle?.instance.state ?? 'OPEN';
  }

  isArchiveLogMode(): boolean {
    const distant = this.askRemoteScalar('SELECT log_mode FROM V$DATABASE', 'LOG_MODE');
    if (distant !== null) return String(distant).toUpperCase() === 'ARCHIVELOG';
    return this._oracle?.instance.archiveLogMode ?? true;
  }

  archiveCurrentLog(): boolean {
    const instance = this._oracle?.instance;
    if (instance === undefined || !instance.archiveLogMode || instance.state !== 'OPEN') return false;
    instance.switchLogfile();
    return true;
  }

  getControlFilePaths(): ReadonlyArray<string> {
    const distant = this.askRemoteColumn('SELECT name FROM V$CONTROLFILE', 'NAME');
    if (distant && distant.length > 0) return distant;
    const declared = this._oracle?.instance.getControlFilePaths() ?? [];
    return declared.length > 0 ? declared : [this.getControlFilePath()];
  }

  getControlFilePath(): string {
    return `${ORADATA_BASE}/${this.dbName}/control01.ctl`;
  }

  getArchivelogPaths(): ReadonlyArray<string> {
    return this.getArchivedLogs().map(l => l.path);
  }

  catalogArchivedLog(path: string): boolean {
    const oracle = this._oracle;
    if (!oracle) return false;
    const connus = oracle.instance.getRuntimeState().archivedLogs;
    if (connus.some(l => !l.deleted && l.name === path)) return false;
    const repere = archivedLogFromPath(path, connus.length);
    const precedent = connus[connus.length - 1];
    oracle.instance.catalogArchivedLog(
      path, repere.sequence,
      precedent ? precedent.nextScn + 1 : oracle.instance.getCurrentScn());
    return true;
  }

  getArchivedLogs(): ReadonlyArray<ArchivedLogRecord> {
    const distant = this.archivedLogsOverOracleNet();
    if (distant !== null) return distant;
    const tousEnregistres = this._oracle?.instance.getRuntimeState().archivedLogs ?? [];
    const enregistres = tousEnregistres.filter(l => !l.deleted);
    const instance = this._oracle?.instance;
    if (instance !== undefined && tousEnregistres.length > 0) {
      return enregistres.map(l => ({
        thread: l.thread, sequence: l.sequence, path: l.name,
        firstScn: l.firstScn, nextScn: l.nextScn, firstTime: l.firstTime, nextTime: l.nextTime, recid: l.recid, expired: l.expired, unavailable: l.unavailable, endOfRedo: l.endOfRedo, unmetByStandbys: instance.logDeliveryUnmet(l),
        incarnation: l.resetlogsId === undefined ? undefined : instance.incarnationOfResetlogsId(l.resetlogsId).key,
      }));
    }
    if (this._oracle) return [];
    const sid = this.dbName;
    return [1, 2, 3].map((seq, i) => archivedLogFromPath(
      `${ORACLE_CONFIG.ARCHIVELOG_DIR}/arch_1_${seq}_${sid}.arc`, i));
  }

  private _buildVfsAdapter(): VfsAdapter {
    const dev = this._device as unknown as FsCapableEquipment;
    const read = (path: string): string | null =>
      dev.readFileForEditor?.(path) ?? dev.readFile?.(path) ?? null;
    return {
      writeFile: (path, data, declaredSizeBytes, disposition): Result<void, RmanError> => {
        const exclusive = disposition === 'create-new';
        try {
          const text = data.length > 0 ? new TextDecoder().decode(data) : null;
          const size = declaredSizeBytes ?? (text === null ? undefined : declaredBytesOfImage(text)) ?? data.length;
          const body = text ?? `[ORACLE RMAN BACKUP PIECE - ${size} bytes]`;
          if (dev.createFileAsOracle) {
            const outcome = dev.createFileAsOracle(path, body, { declaredSizeBytes: size, mode: ORACLE_CREATED_FILE_MODE, exclusive });
            if (outcome === 'written') return ok(undefined);
            if (outcome === 'EEXIST') return err(rmanCreatedFileExists(path));
            return err(rmanFileCreateFailed(path, outcome === 'refused' ? undefined : outcome));
          }
          if (exclusive && read(path) !== null) return err(rmanCreatedFileExists(path));
          return dev.writeFileFromEditor(path, body, size) ? ok(undefined) : err(rmanFileCreateFailed(path));
        } catch (e) {
          return err({ code: 'VFS_WRITE_ERROR', message: String(e), path });
        }
      },
      readFile: (path): Result<Uint8Array, RmanError> => {
        try {
          const text = read(path);
          return text === null
            ? err({ code: 'VFS_READ_ERROR', message: ORACLE_ERRORS.ORA_27037, path })
            : ok(new TextEncoder().encode(text));
        } catch (e) {
          return err({ code: 'VFS_READ_ERROR', message: String(e), path });
        }
      },
      fileExists: (path) => {
        try {
          return dev.editorPathKind ? dev.editorPathKind(path) === 'file' : read(path) !== null;
        } catch { return false; }
      },
      deleteFile: (path): Result<void, RmanError> => {
        try {
          if (dev.deleteFileFromEditor) dev.deleteFileFromEditor(path);
          else dev.deleteFile?.(path);
          return ok(undefined);
        } catch (e) {
          return err({ code: 'VFS_WRITE_ERROR', message: String(e), path });
        }
      },
      overwrittenRanges: (path) => dev.overwrittenFileRanges?.(path) ?? [],
      setOverwrittenRanges: (path, ranges) => dev.setOverwrittenFileRanges?.(path, ranges),
      availableBytes: () => dev.freeDiskBytes?.() ?? 10_737_418_240,
      listFilesRecursively: (dir): ReadonlyArray<string> => {
        const lister = dev as unknown as {
          executeShellCommandSync?: (cmd: string) => string;
        };
        if (typeof lister.executeShellCommandSync !== 'function') return [];
        const out = lister.executeShellCommandSync(`find ${dir} -type f`);
        return out.split('\n').map(l => l.trim()).filter(l => l.startsWith('/'));
      },
      directoryExists: (path): boolean => (dev as unknown as { executeShellCommandSync?: (cmd: string) => string }).executeShellCommandSync?.(`test -d '${path.replace(/'/g, "'\\''")}' && echo yes`)?.trim() === 'yes',
      ensureDirectory: (path): Result<void, RmanError> => {
        if (!dev.makeDirectoryAsOracle) return ok(undefined);
        if (dev.makeDirectoryAsOracle(path)) return ok(undefined);
        return err(rmanFileCreateFailed(path));
      },
    };
  }
}
