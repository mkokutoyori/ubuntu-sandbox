/**
 * Database command handlers — manages Oracle instances per device.
 *
 * Each device that runs `sqlplus` gets a singleton OracleDatabase
 * automatically started (OPEN state) with demo schemas installed.
 */


import type { CsvMarkup } from '@/database/oracle/commands/SqlPlusMarkup';
import { PASSWORD_MANAGEMENT_SCRIPT } from '@/database/oracle/security/passwordManagementScript';
import { INVENTORY_POINTER, INVENTORY_POINTER_TEXT, OPATCH_VERSION } from '@/database/oracle/patching/HomeInventory';
import { localInstanceNamedBy, OPATCH_DIRECTORY, ORACLE_HOME_PROGRAMS, ORACLE_PATCHING_PROGRAMS, ORACLE_PROFILE_SCRIPT, type LocalInstance } from '@/database/oracle/client/LocalInstance';
import { spelledName } from '@/database/oracle/naming/QuotedNames';
import type { Errno } from '@/network/core/Errno';
import { damagedBlocksIn } from '@/database/oracle/storage/DamagedBlocks';
import { declaredBytesOfImage } from '@/database/oracle/storage/OracleFileSize';
import type { ByteRange } from '@/network/devices/linux/VirtualFileSystem';
import { superuserAdmittedAsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { binaryStubContent, SHIPPED_STUB_CONTENT } from '@/network/devices/linux/service/CriticalFiles';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import type { SqlPlusRestrictLevel } from '@/database/oracle/commands/SqlPlusRestriction';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { installAllDemoSchemas } from '@/database/oracle/demo/DemoSchemas';
import type { SavedInstanceRecords } from '@/database/oracle/persistence/SavedInstanceRecords';
import { forgetRmanRepository, restoreRmanRepository, savedRmanRepository, type SavedRmanRepository } from '@/terminal/subshells/rman/persistence/savedRepository';
import { captureOracleDelta, restoreOracleDelta, type OracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import { PasswordFile, passwordEntry, passwordVerifier } from '@/database/oracle/passwordfile/PasswordFile';
import { ORACLE_CONFIG, ORACLE_ERRORS, ORACLE_OS_GID, ORACLE_OS_UID, ORACLE_OS_USER, ORACLE_STACK_UNIT, parameterFilePath, passwordFilePath } from '@/database/oracle/OracleConfig';
import { databaseCreationParameterFile } from '@/database/oracle/ServerParameterFile';
import { defaultOracleConfig } from '@/database/engine/types/DatabaseConfig';
import { controlFileBody, mergeControlFileImage, parseControlFileImage, controlFileStructureOf } from '@/database/oracle/storage/ControlFileImage';
import { databaseFilesOf, OracleFilesystemSync, type SavedDatabaseDamage } from '@/adapters/OracleFilesystemSync';
import { ORACLE_CREATED_FILE_MODE } from '@/database/oracle/storage/OracleFileModes';
import { OracleRedoTransport } from '@/adapters/OracleRedoTransport';
import { OracleManagedRecovery } from '@/adapters/OracleManagedRecovery';
import type { UtlFileStatus } from '@/database/oracle/UtlFileEngine';
import { oracleServerNetwork, type NetworkedDevice } from '@/network/oracle-net/OracleServerNetwork';
import { answerBrokerCommand } from '@/adapters/OracleBrokerDmon';
import { OracleControlFileAutobackup } from '@/adapters/OracleControlFileAutobackup';
import { OracleRoleTransition } from '@/adapters/OracleRoleTransition';
import { OracleSystemdSync } from '@/adapters/OracleSystemdSync';
import { OracleAuditSyslogSync } from '@/adapters/OracleAuditSyslogSync';
import { OracleListenerTcpSync } from '@/adapters/OracleListenerTcpSync';
import { adoptMountedDatabase, describeMountedDatabase, revivedDatabaseIdentity, savedDatabaseIdentity, type SavedDatabaseIdentity } from '@/adapters/OracleDatabaseDuplication';
import { detachedBus } from '@/events/BusHolder';
import { EventBus, type IEventBus } from '@/events/EventBus';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { DeviceCatalogRegistry } from '@/terminal/subshells/rman/catalog/DeviceCatalogRegistry';
import { reclaimableBytesInRecoveryArea } from '@/terminal/subshells/rman/policy/ReclaimableBackups';
import { resolveOracleConnectTarget, storedLogonFor, primaryIpv4 } from './oracleNet';
import { DeviceConfigRegistry } from '@/terminal/subshells/rman/session/DeviceConfigRegistry';
import { databaseFindings } from '@/terminal/subshells/rman/core/dataRecoveryAdvisor';
import { LinuxRmanContext } from '@/terminal/subshells/rman/integration/LinuxRmanContext';
import { configurationRecordsOf } from '@/terminal/subshells/rman/core/configurationLines';
import { resolveRacMembership, joinOrCreateCluster, resetRacClusterRegistry } from '@/database/oracle/rac/RacClusterRegistry';
import { attachRacCssAgent, _resetRacCssAgentAttachments } from '@/database/oracle/rac/RacCssAgent';
import { attachRacCacheFusionAgent, _resetRacCacheFusionAgentAttachments } from '@/database/oracle/rac/RacCacheFusionAgent';
import { DEFAULT_HOST_CLOCK, type OracleHostClock } from '@/database/oracle/time/OracleHostClock';
import type { AlertLogEntry } from '@/database/oracle/alert/AlertLog';
import type { DatabaseIdentity, OracleHostIdentity } from '@/database/oracle/OracleInstance';
import { IPAddress } from '@/network/core/types';
import type { ClientProgram } from '@/network/equipment/HostCapabilities';

const detachedOracleBuses: Map<string, IEventBus> = new Map();

function oracleBusFor(deviceId: string): IEventBus {
  const owner = EquipmentRegistry.getInstance().getById(deviceId) as unknown as
    { getBus?: () => IEventBus } | null;
  if (owner && typeof owner.getBus === 'function') return owner.getBus();
  let bus = detachedOracleBuses.get(deviceId);
  if (!bus) { bus = detachedBus(); detachedOracleBuses.set(deviceId, bus); }
  return bus;
}

/** Per-device Oracle database instances. */
const oracleInstances: Map<string, OracleDatabase> = new Map();
const identitiesAwaitingTheirDatabase = new Map<string, DatabaseIdentity>();
/** Per-device FS sync adapter — Phase 7c replaces the manual *ToDevice helpers. */
const oracleFsSyncs: Map<string, OracleFilesystemSync> = new Map();
const oracleRedoTransports: Map<string, OracleRedoTransport> = new Map();
const oracleManagedRecoveries: Map<string, OracleManagedRecovery> = new Map();
const oracleRoleTransitions: Map<string, OracleRoleTransition> = new Map();
const oracleAutobackups: Map<string, OracleControlFileAutobackup> = new Map();
/** Per-device systemd sync adapter — wires oracle bus events to LinuxServiceManager. */
const oracleSystemdSyncs: Map<string, OracleSystemdSync> = new Map();
/** Per-device audit→syslog adapter — routes audit records to /var/log when AUDIT_SYSLOG_LEVEL is set. */
const oracleAuditSyslogSyncs: Map<string, OracleAuditSyslogSync> = new Map();
/** Per-device listener↔TcpStack binder — keeps TCP 1521 a genuinely connectable socket. */
const oracleListenerTcpSyncs: Map<string, OracleListenerTcpSync> = new Map();

function logWriterOf(database: OracleDatabase): ClientProgram {
  const process = database.instance.getBackgroundProcesses().find(({ name }) => name === 'LGWR');
  return { pid: process?.pid ?? 0, name: 'oracle', user: 'oracle' };
}

function readParameterFilesOn(db: OracleDatabase, deviceId: string): void {
  const hostFiles = () => EquipmentRegistry.getInstance().getById(deviceId) as unknown as {
    readFileAsOracle?: (path: string) => string | null;
    readFileForEditor?: (path: string) => string | null;
  } | null;
  db.instance.setDeviceFileReader((path) => {
    const host = hostFiles();
    if (typeof host?.readFileAsOracle === 'function') return host.readFileAsOracle(path) ?? null;
    return typeof host?.readFileForEditor === 'function' ? host.readFileForEditor(path) ?? null : null;
  });
  db.instance.setHostFileProbe((path) => {
    const host = hostFiles();
    return typeof host?.readFileForEditor === 'function' ? host.readFileForEditor(path) !== null : null;
  });
}

const idleInstances: Map<string, OracleDatabase> = new Map();

export function oracleInstanceKey(deviceId: string, instance: LocalInstance): string {
  return instance.kind === 'idle' ? `${deviceId}/${instance.sid}` : deviceId;
}

export function localOracleDatabase(deviceId: string, instance: LocalInstance): OracleDatabase {
  if (instance.kind !== 'idle') return getOracleDatabase(deviceId);
  const key = oracleInstanceKey(deviceId, instance);
  const known = idleInstances.get(key);
  if (known !== undefined) return known;
  const idle = new OracleDatabase({ sid: instance.sid });
  readParameterFilesOn(idle, deviceId);
  const clock = hostClockOf(EquipmentRegistry.getInstance().getById(deviceId));
  if (clock !== null) idle.instance.setHostClock(clock);
  idle.instance.setHostIdentity(() => hostIdentityOf(deviceId));
  idleInstances.set(key, idle);
  return idle;
}

/**
 * Get or create an Oracle database for a device.
 * Automatically starts the instance and installs demo schemas on first access.
 */
export function getOracleDatabase(deviceId: string): OracleDatabase {
  let db = oracleInstances.get(deviceId);
  if (!db) {
    // Provision the Oracle home / datafiles / OS identity on the host
    // BEFORE the instance boots: the OPEN-time datafile check reads the
    // device VFS, so the disk must exist first. Idempotent — callers
    // that already ran initOracleFilesystem are unaffected.
    const dev = EquipmentRegistry.getInstance().getById(deviceId);
    if (dev) initOracleFilesystem(dev as import('@/network').HostCapableDevice);

    // RAC detection (see RacClusterRegistry's doc comment for the
    // two-part rule): a peer means this device is JOINING that peer's
    // already-booted database — genuine shared storage, not a fresh one.
    const racInfo = resolveRacMembership(deviceId, (id) => oracleInstances.has(id));
    const racPrimaryDb = racInfo?.peerDeviceId ? oracleInstances.get(racInfo.peerDeviceId) : undefined;

    db = racPrimaryDb
      ? new OracleDatabase(undefined, { storage: racPrimaryDb.storage, catalog: racPrimaryDb.catalog })
      : new OracleDatabase();
    // Phase 7c: wire bus + deviceId BEFORE startup so the boot sequence
    // (state-changed, background-process-started, alert log) is materialised
    // by the FS sync adapter without manual *ToDevice helper calls.
    db.instance.setEventBus(oracleBusFor(deviceId));
    db.instance.setDeviceId(deviceId);
    const identity = identitiesAwaitingTheirDatabase.get(deviceId);
    if (identity) {
      db.instance.adoptIdentity(identity);
      identitiesAwaitingTheirDatabase.delete(deviceId);
    }
    const clock = hostClockOf(dev);
    if (clock !== null) db.instance.setHostClock(clock);
    if (dev) db.instance.setHostIdentity(() => hostIdentityOf(deviceId));
    db.instance.setHostResolver((name) => (dev as unknown as { resolveHostnameSync?: (host: string) => IPAddress | null } | undefined)?.resolveHostnameSync?.(name) ?? null);
    const processHost = dev as unknown as { spawnSystemProcess?(user: string, command: string): number; nameSystemProcess?(pid: number, comm: string): void; reapSystemProcess?(pid: number): void } | undefined;
    if (typeof processHost?.spawnSystemProcess === 'function' && typeof processHost.reapSystemProcess === 'function') {
      db.instance.setOsProcessPort({
        spawn: command => processHost.spawnSystemProcess!(ORACLE_OS_USER, command),
        name: (pid, shortName) => processHost.nameSystemProcess?.(pid, shortName),
        reap: pid => processHost.reapSystemProcess!(pid),
      });
    }
    db.instance.setRecoveryAreaReclaimProbe(() => {
      const snapshot = DeviceCatalogRegistry.get(deviceId).listAll();
      if (snapshot.ok === false) return 0;
      return reclaimableBytesInRecoveryArea(
        snapshot.value.sets,
        DeviceConfigRegistry.get(deviceId).snapshot().retentionPolicy,
        db.instance.getParameter('db_recovery_file_dest') ?? ORACLE_CONFIG.FRA,
        db.instance.hostClock().nowMs());
    });
    db.instance.setRmanConfigurationSource(() => {
      const config = DeviceConfigRegistry.get(deviceId);
      return {
        records: configurationRecordsOf(config, db.instance.getParameter('db_name') ?? ''),
        slotsUsed: config.recordSlots().length,
        lastRecid: config.recordWrites(),
      };
    });
    readParameterFilesOn(db, deviceId);
    // Writer / remover for UTL_FILE, external tables, BFILE, Data Pump:
    // server-side file I/O runs as the `oracle` OS user and is subject to
    // host DAC (`*AsOracle`), so a file written by UTL_FILE.PUT_LINE lands
    // on the same VFS the OS shell reads — owned oracle:oinstall — and a
    // read the oracle user is not permitted to perform is denied exactly
    // as on a real server. Falls back to the editor path on devices that
    // do not model the oracle OS identity.
    db.instance.setDeviceFileWriter((path, content, mode) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId) as unknown as {
        createFileAsOracle?: (p: string, c: string, options: { mode?: number; declaredSizeBytes?: number }) => 'written' | 'refused' | Errno;
        writeFileFromEditor?: (p: string, c: string) => boolean;
      } | null;
      if (typeof dev?.createFileAsOracle === 'function') {
        const outcome = dev.createFileAsOracle(path, content, { mode, declaredSizeBytes: declaredBytesOfImage(content) });
        return outcome === 'written' || (outcome === 'refused' ? false : outcome);
      }
      return typeof dev?.writeFileFromEditor === 'function' ? !!dev.writeFileFromEditor(path, content) : false;
    });
    db.instance.setDeviceDirectoryMaker((path) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId) as unknown as { makeDirectoryAsOracle?: (p: string) => boolean } | null;
      return typeof dev?.makeDirectoryAsOracle === 'function' ? dev.makeDirectoryAsOracle(path) : true;
    });
    db.instance.setDeviceFileRemover((path) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId) as unknown as {
        removeFileAsOracle?: (p: string) => boolean;
        deleteFileFromEditor?: (p: string) => boolean;
      } | null;
      if (typeof dev?.removeFileAsOracle === 'function') return !!dev.removeFileAsOracle(path);
      return typeof dev?.deleteFileFromEditor === 'function' ? !!dev.deleteFileFromEditor(path) : false;
    });
    db.instance.setDeviceFileStatus((path) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId) as unknown as { fileStatusAsOracle?: (p: string) => UtlFileStatus } | null;
      return typeof dev?.fileStatusAsOracle === 'function' ? dev.fileStatusAsOracle(path) : null;
    });
    db.instance.setOsCommandRunner((cmd) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId);
      const run = (dev as unknown as { runSshCommandSync?: (u: string, c: string) => { output: string; exitCode: number } | null } | null)?.runSshCommandSync;
      return typeof run === 'function' ? run.call(dev, 'oracle', cmd) : null;
    });
    const duplicated = db;
    db.setDuplicationPort({
      describe: () => withFactoryOracleDatabase((factory) => describeMountedDatabase(duplicated, factory, savedRmanRepository(deviceId))),
      adopt: (source) => {
        withFactoryOracleDatabase((factory) => adoptMountedDatabase(duplicated, source, factory));
        forgetRmanRepository(deviceId);
        if (source.repository !== null) restoreRmanRepository(deviceId, source.repository);
        oracleFsSyncs.get(deviceId)?.primeDatafiles(deviceId);
      },
    });
    oracleBusFor(deviceId).subscribe('oracle.controlfile.created', (event) => {
      if (event.payload.deviceId === deviceId && oracleInstances.get(deviceId) === duplicated) forgetRmanRepository(deviceId);
    });

    db.instance.setFailureFinder(() => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId);
      return dev === undefined ? [] : databaseFindings(LinuxRmanContext.forDevice(dev));
    });

    db.instance.setDamagedBlockProbe((path) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId) as unknown as { overwrittenFileRanges?: (p: string) => readonly ByteRange[] } | null;
      return damagedBlocksIn(dev?.overwrittenFileRanges?.(path) ?? []);
    });

    // Database links resolve their USING clause through the same Oracle
    // Net client as sqlplus@/tnsping — alias in this device's
    // tnsnames.ora or EZConnect, possibly to a remote topology host.
    const machine = EquipmentRegistry.getInstance().getById(deviceId);
    if (machine !== undefined) db.setServerNetwork(oracleServerNetwork(machine as unknown as NetworkedDevice));

    db.setDbLinkResolver((connectString, client) => {
      const local = EquipmentRegistry.getInstance().getById(deviceId);
      if (!local) {
        return { ok: false, error: 'ORA-12154: TNS:could not resolve the connect identifier specified' };
      }
      return resolveOracleConnectTarget(
        local as import('@/network').HostCapableDevice, connectString, getOracleDatabase, client);
    });

    const startingDatabase = db;
    const sync = new OracleFilesystemSync(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? (id === deviceId ? startingDatabase : null),
    });
    sync.start();
    oracleFsSyncs.set(deviceId, sync);

    const redoTransport = new OracleRedoTransport(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
      dial: (local, identifier) => {
        const r = resolveOracleConnectTarget(local, identifier, getOracleDatabase, logWriterOf(startingDatabase));
        if (r.ok === false) return { ok: false, error: r.error };
        return { ok: true, session: r.session as never };
      },
    });
    redoTransport.start();
    oracleRedoTransports.set(deviceId, redoTransport);
    db.instance.setSynchronousRedoPort({ writeCommit: (changes, scn) => redoTransport.shipCommit(deviceId, changes, scn) });

    const managedRecovery = new OracleManagedRecovery(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
    });
    managedRecovery.start();
    oracleManagedRecoveries.set(deviceId, managedRecovery);

    const roleTransition = new OracleRoleTransition(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
      dial: (local, identifier) => {
        const r = resolveOracleConnectTarget(local, identifier, getOracleDatabase, logWriterOf(startingDatabase));
        if (r.ok === false) return { ok: false, error: r.error };
        return { ok: true, session: r.session as never };
      },
    });
    roleTransition.start();
    oracleRoleTransitions.set(deviceId, roleTransition);

    db.instance.setBrokerCommandPort((command) => answerBrokerCommand(EquipmentRegistry.getInstance().getById(deviceId) as unknown as import('@/network').HostCapableDevice ?? null, startingDatabase, command));

    const autobackup = new OracleControlFileAutobackup(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
    }, deviceId);
    autobackup.start();
    oracleAutobackups.set(deviceId, autobackup);

    const systemd = new OracleSystemdSync(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
    });
    systemd.start();
    oracleSystemdSyncs.set(deviceId, systemd);

    const auditSyslog = new OracleAuditSyslogSync(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
    });
    auditSyslog.start();
    oracleAuditSyslogSyncs.set(deviceId, auditSyslog);

    const listenerTcp = new OracleListenerTcpSync(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
    });
    listenerTcp.start();
    oracleListenerTcpSyncs.set(deviceId, listenerTcp);

    db.instance.startup();
    // A freshly provisioned server boots with the listener running
    // (dbstart/systemd would have started it); `lsnrctl stop` still
    // takes it down realistically (ORA-12541 on @connects).
    const bootedHost = dev as unknown as { systemdUnitIsStopped?: (unit: string) => boolean } | undefined;
    if (bootedHost?.systemdUnitIsStopped?.(ORACLE_STACK_UNIT) !== true) db.instance.startListener();
    // A RAC joiner shares the founding node's storage/catalog — installing
    // the demo schemas again would try to re-CREATE the same USERS/tables
    // against data that already has them.
    if (!racPrimaryDb) installAllDemoSchemas(db);
    oracleInstances.set(deviceId, db);
    const opened = db;
    dev?.onRetire(() => { if (oracleInstances.get(deviceId) === opened) removeOracleDatabase(deviceId); });
    announceOracleInstances();
    // The boot provisioning (initOracleFilesystem) wrote the seed
    // datafiles before the database existed — tell the FS sync they are
    // materialised so it never recreates a file the user later deletes.
    sync.primeDatafiles(deviceId);
    sync.primeSgaMemory(deviceId);
    listenerTcp.primeListener(deviceId);
    db.instance.listener.announceStart();

    if (racInfo) {
      // instance_name defaults to the SID (initParameters()); a RAC
      // member's real identity is its own hostname, exactly like real
      // V$INSTANCE on a lab built with Oracle's own racnode1/racnode2
      // convention.
      db.instance.setParameter('instance_name', racInfo.hostname);
      db.instance.setParameter('cluster_database', 'TRUE');
      const dbName = db.instance.getParameter('db_name') ?? ORACLE_CONFIG.SID;
      // `primaryDeviceId` only takes effect the first time a cluster is
      // created for this dbName (i.e. for the founding node) — a later
      // joiner's call just adds a member to the existing entry.
      joinOrCreateCluster(dbName, deviceId, {
        deviceId, hostname: racInfo.hostname,
        interconnectIp: racInfo.interconnectIp, interconnectIface: racInfo.interconnectIface,
        db,
      });
      attachRacCssAgent(dbName);
      attachRacCacheFusionAgent(dbName);
    }
  }
  return db;
}

const SQL_ARGUMENT = /\b(select|insert|update|delete|merge|begin|exec|create|drop|alter|commit|rollback|truncate|grant|revoke)\b/i;

export interface SqlPlusInvocation {
  readonly connArgs: string[] | null;
  readonly startScript: string | null;
}

const QUOTED_LOGON = /\sas\s+\w+$/i;

export function withSplitLogon(args: readonly string[]): string[] {
  return args.flatMap((arg) => (QUOTED_LOGON.test(arg.trim()) && !SQL_ARGUMENT.test(arg) ? arg.trim().split(/\s+/) : [arg]));
}

export function readsStandardInput(line: string): boolean {
  return /<</.test(line) || /(^|\s)<\s*\S/.test(line);
}

export function isSilentSqlPlus(args: readonly string[]): boolean {
  return args.some(arg => /^-s(ilent)?$/i.test(arg));
}

function invocationWords(args: readonly string[]): { readonly options: readonly string[]; readonly startScript: string | null; readonly connectArg: string | undefined } {
  const scriptIndex = args.findIndex(a => a.startsWith('@') && a.length > 1);
  const startScript = scriptIndex === -1 ? null : [args[scriptIndex].slice(1), ...args.slice(scriptIndex + 1)].join(' ');
  const options = scriptIndex === -1 ? args : args.slice(0, scriptIndex);
  return { options, startScript, connectArg: options.find(a => !a.startsWith('-') && (a.includes('/') || a.includes('@'))) };
}

export function parseSqlPlusInvocation(args: readonly string[]): SqlPlusInvocation {
  const { options, startScript, connectArg } = invocationWords(args);
  const isSysdba = /^\s*\/\s+as\s+sysdba\s*$/i.test(options.filter(a => !a.startsWith('-')).join(' '));
  const bareUser = connectArg === undefined && !isSysdba
    ? options.find(a => !a.startsWith('-') && !SQL_ARGUMENT.test(a) && !/^(as|sysdba|sysoper)$/i.test(a))
    : undefined;
  const connArgs = isSysdba ? ['/', 'as', 'sysdba'] : connectArg ? [connectArg] : bareUser ? [bareUser] : null;
  return { connArgs, startScript };
}

export function sqlPlusBatchInput(args: readonly string[], stdin?: string): string[] {
  const { options, connectArg } = invocationWords(args);
  const statements = options
    .filter(a => a !== connectArg && !a.startsWith('-') && SQL_ARGUMENT.test(a))
    .flatMap(a => a.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => `${statement};`));
  const lines = stdin === undefined || stdin === '' ? [] : stdin.replace(/\r?\n$/, '').split(/\r?\n/);
  return [...statements, ...lines];
}

export interface SqlPlusRun {
  readonly output: string;
  readonly exitCode: number;
}

/**
 * Create a SQL*Plus session for a device.
 * Parses the sqlplus command arguments to extract credentials.
 */
export interface SqlPlusSessionOptions {
  readonly clientOnly?: boolean;
  readonly silent?: boolean;
  readonly markup?: CsvMarkup;
  readonly restrictLevel?: SqlPlusRestrictLevel;
  readonly environment?: (name: string) => string | undefined;
}

function hostIdentityOf(deviceId: string): OracleHostIdentity {
  const device = EquipmentRegistry.getInstance().getById(deviceId) as unknown as {
    getHostname?: () => string;
    kernelIdentity?: () => { sysname: string; release: string; version: string; machine: string };
  } | null;
  const address = primaryIpv4(device);
  return {
    hostName: device?.getHostname?.() ?? 'localhost',
    address: address === undefined ? null : new IPAddress(address),
    kernel: device?.kernelIdentity?.() ?? null,
  };
}

export function hostClockOf(device: unknown): OracleHostClock | null {
  const host = device as { hostWallClock?: () => OracleHostClock } | null;
  return typeof host?.hostWallClock === 'function' ? host.hostWallClock() : null;
}

export function createSQLPlusSession(
  deviceId: string,
  args: string[],
  osCtx?: OsSecurityContext,
  options: SqlPlusSessionOptions = {},
): { session: SQLPlusSession; banner: string[]; loginOutput: string[] } {
  const clientOnly = options.clientOnly === true;
  const localInstance = localInstanceNamedBy(clientOnly ? undefined : options.environment);
  const localDb = clientOnly ? new OracleDatabase() : localOracleDatabase(deviceId, localInstance);
  let db = localDb;
  const localDevice = EquipmentRegistry.getInstance().getById(deviceId) as
    import('@/network').HostCapableDevice | null;

  // `user/pass@identifier` — resolve through Oracle Net like a real
  // client (tnsnames.ora alias or EZConnect, possibly to a REMOTE host
  // across the simulated network) instead of silently using local.
  let username = '';
  let password = '';
  let asSysdba = false;
  let netError: string | null = null;

  const filtered = withSplitLogon(args).filter(a => !a.startsWith('-'));
  const asSysdbaIdx = filtered.findIndex(a => a.toUpperCase() === 'AS');
  const requestedPrivilege = asSysdbaIdx === -1 ? undefined : filtered[asSysdbaIdx + 1]?.toUpperCase();
  if (requestedPrivilege === 'SYSDBA') {
    asSysdba = true;
  }
  const administrativeRole = requestedPrivilege === 'SYSOPER' || requestedPrivilege === 'SYSBACKUP' || requestedPrivilege === 'SYSDG' || requestedPrivilege === 'SYSKM' || requestedPrivilege === 'SYSRAC' ? requestedPrivilege : undefined;

  const connArg = filtered[0];
  let connectIdentifier: string | null = null;
  if (connArg && connArg !== '/' && connArg.includes('/')) {
    const at = connArg.indexOf('@');
    if (at >= 0) connectIdentifier = connArg.slice(at + 1);
  }
  let viaOracleNet = false;
  let netSession: import('@/network/oracle-net/OracleNetClient').OracleNetSession | null = null;
  let failoverEnabled = false;
  let connectService: string | null = null;
  if (connectIdentifier === null && connArg && localInstance.kind === 'refused') netError = localInstance.error;
  const asksStoredLogon = connectIdentifier !== null && connArg.startsWith('/@');
  const storedLogon = asksStoredLogon && localDevice ? storedLogonFor(localDevice, connectIdentifier!) : null;
  if (storedLogon !== null && 'error' in storedLogon) netError = storedLogon.error;
  else if (connectIdentifier && localDevice) {
    const res = resolveOracleConnectTarget(localDevice, connectIdentifier, getOracleDatabase);
    if (res.ok === false) { netError = res.error; }
    else {
      db = res.db; viaOracleNet = true; netSession = res.session ?? null;
      failoverEnabled = res.descriptor.failoverEnabled === true;
      connectService = res.descriptor.service;
    }
  }

  const session = new SQLPlusSession(db, localDb);
  session.setClientOnly(clientOnly);
  if (localInstance.kind === 'refused') session.refuseBequeath(localInstance.error);
  // A connect identifier means the session came in through the listener:
  // its dedicated server process is forked LOCAL=NO, not bequeath.
  if (viaOracleNet) {
    session.setTransport('tcp');
    session.setConnectIdentifier(connectIdentifier, connectService);
    session.setNetSession(netSession);
    session.setFailoverEnabled(failoverEnabled);
  }
  // Bind the launching shell's OS identity so bequeath connections
  // (`/ as sysdba`) are gated by real dba-group membership and the audit
  // trail records the real OSUSER/MACHINE instead of a hardcoded default.
  // TCP sessions also carry the client's real IPv4 — needed by the
  // server-side Dead Connection Detection (DCD) sweep to probe whether
  // the peer is still reachable.
  if (osCtx) {
    const clientIp = viaOracleNet && localDevice ? primaryIpv4(localDevice) : undefined;
    session.setOsContext(clientIp ? { ...osCtx, clientIp } : osCtx);
  }
  // In-session CONNECT user/pass@X resolves through the same client.
  if (localDevice) {
    session.setTnsResolver((id) =>
      resolveOracleConnectTarget(localDevice, id, getOracleDatabase));
    session.setStoredLogons((id) => storedLogonFor(localDevice, id));
  }

  session.setSilent(options.silent === true);
  if (options.markup !== undefined) session.setMarkup(options.markup);
  session.setRestrictLevel(options.restrictLevel ?? 0);
  if (options.environment !== undefined) session.setEnvironment(options.environment);
  const banner = session.getBanner(hostClockOf(localDevice) ?? DEFAULT_HOST_CLOCK);
  let loginOutput: string[] = [];

  // Parse sqlplus arguments:
  //   sqlplus user/pass
  //   sqlplus user/pass@tns        (alias or EZConnect, local or remote)
  //   sqlplus / as sysdba
  //   sqlplus -s user/pass  (silent mode)
  //   sqlplus (no args — interactive login prompt, not supported yet)

  if (connArg) {
    if (connArg === '/' && (asSysdba || administrativeRole !== undefined || requestedPrivilege === 'SYSASM')) {
      // sqlplus / as sysdba
    } else if (asksStoredLogon) {
      if (storedLogon !== null && 'username' in storedLogon) ({ username, password } = storedLogon);
    } else if (connArg.includes('/')) {
      // First slash only — EZConnect identifiers carry slashes
      // (user/pass@//host:port/service); the @-part was already
      // extracted above as the connect identifier.
      const slash = connArg.indexOf('/');
      username = spelledName(connArg.slice(0, slash));
      password = connArg.slice(slash + 1).replace(/@.*$/, '').replace(/^"(.*)"$/, '$1');
    } else if (connArg !== 'AS') {
      username = connArg;
      // Would need password prompt — default to empty for now
    }
  }

  if (netError) {
    // The Oracle Net layer refused before any credential was checked —
    // exactly what a real client prints (ERROR: ORA-12541: …).
    loginOutput = session.errorReport([netError]);
  } else if (requestedPrivilege === 'SYSASM') {
    loginOutput = session.errorReport([ORACLE_ERRORS.ORA_01031]);
  } else if (administrativeRole !== undefined) {
    loginOutput = session.logOn(username, password, false, administrativeRole);
  } else if (asSysdba || (connArg === '/' && asSysdba)) {
    // For `sqlplus sys/pw@host as sysdba` the credentials drive
    // password-file authentication; `sqlplus / as sysdba` is a local
    // bequeath connection (username/password empty → OS authentication).
    loginOutput = session.logOn(username || 'SYS', password, true);
  } else if (connArg === '/') {
    loginOutput = session.logOnAsOsUser();
  } else if (username || asksStoredLogon) {
    loginOutput = session.logOn(username, password);
  }

  if (loginOutput[0] === 'ERROR:' && loginOutput[loginOutput.length - 1] !== '' && !session.passwordChangeOffered) loginOutput = session.errorReport(loginOutput.slice(1));

  return { session, banner, loginOutput };
}

/**
 * Remove the Oracle database for a device (cleanup).
 */
/**
 * Look up an existing Oracle database for a device WITHOUT creating one.
 * Returns undefined if no instance has been started yet — used by the
 * Oracle React hooks so they can safely return their empty fallback
 * before the user opens SQL*Plus.
 */
export function serveOracleNetConnection(
  deviceId: string, socket: Parameters<OracleListenerTcpSync['serve']>[1],
): boolean {
  getOracleDatabase(deviceId);
  return oracleListenerTcpSyncs.get(deviceId)?.serve(deviceId, socket) ?? false;
}

export function getRegisteredOracleDatabase(deviceId: string): OracleDatabase | undefined {
  return oracleInstances.get(deviceId);
}

/**
 * A device's Oracle database, as a topology file can carry it.
 *
 * Two mechanisms, both the real ones. The DATA travels as a Data Pump
 * dump — `expdp`/`impdp` is how a DBA actually moves a database, and
 * `DataPumpEngine` is a faithful transport rather than a cosmetic
 * artifact. The ACCOUNTS travel beside it because Data Pump deliberately
 * does not carry them: real `impdp` outside FULL mode raises ORA-01918
 * when the target user is missing, and this engine reproduces that. A
 * dump restored into a database with no accounts would import nothing
 * and say so table by table.
 */
export type OracleTopologyState = OracleDelta;

function withFactoryOracleDatabase<T>(use: (factory: OracleDatabase) => T): T {
  const factory = new OracleDatabase();
  factory.instance.setEventBus(new EventBus());
  factory.instance.startup();
  installAllDemoSchemas(factory);
  try {
    return use(factory);
  } finally {
    factory.instance.terminate();
  }
}

/**
 * Capture only what differs from a freshly provisioned database, WITHOUT
 * booting an instance on a device that never had one. `getOracleDatabase`
 * provisions and starts a database on first access, so using it here would
 * give every Linux host in a topology an Oracle installation it never had.
 * Returns null when the database is exactly the one the factory builds.
 */
export function captureOracleState(deviceId: string): OracleTopologyState | null {
  const db = getRegisteredOracleDatabase(deviceId);
  return db ? withFactoryOracleDatabase((factory) => captureOracleDelta(db, factory)) : null;
}

export type OracleIdentityState = SavedDatabaseIdentity;

export function captureOracleIdentity(deviceId: string): OracleIdentityState | null {
  const identity = getRegisteredOracleDatabase(deviceId)?.instance.identity();
  return identity ? savedDatabaseIdentity(identity) : null;
}

export function expectOracleIdentity(deviceId: string, state: OracleIdentityState): void {
  identitiesAwaitingTheirDatabase.set(deviceId, revivedDatabaseIdentity(state));
}

export interface OracleControlFileState {
  readonly instance?: SavedInstanceRecords;
  readonly rman?: SavedRmanRepository;
  readonly damage?: SavedDatabaseDamage;
  readonly alertLog?: readonly AlertLogEntry[];
}

function savedAlertLog(db: OracleDatabase): readonly AlertLogEntry[] {
  const entries = db.instance.alertLog().entries();
  const factory = withFactoryOracleDatabase((factory) => [...factory.instance.alertLog().entries()]);
  const untouched = entries.length === factory.length && entries.every((entry, index) => entry.text === factory[index].text);
  return untouched ? [] : entries.map((entry) => ({ ...entry }));
}

export function captureOracleControlFile(deviceId: string): OracleControlFileState | null {
  const db = getRegisteredOracleDatabase(deviceId);
  if (!db) return null;
  const instance = db.instance.savedRecords();
  const rman = savedRmanRepository(deviceId);
  const damage = oracleFsSyncs.get(deviceId)?.savedDamage(deviceId) ?? null;
  const alertLog = savedAlertLog(db);
  if (instance === null && rman === null && damage === null && alertLog.length === 0) return null;
  return { ...(alertLog.length === 0 ? {} : { alertLog }), ...(instance === null ? {} : { instance }), ...(rman === null ? {} : { rman }), ...(damage === null ? {} : { damage }) };
}

export function restoreOracleControlFile(deviceId: string, state: OracleControlFileState): void {
  const db = getOracleDatabase(deviceId);
  if (state.instance) db.instance.adoptSavedRecords(state.instance);
  if (state.rman) restoreRmanRepository(deviceId, state.rman);
  const sync = oracleFsSyncs.get(deviceId);
  sync?.materializeRestoredStorage(deviceId);
  sync?.recordInControlFiles(deviceId, { ...db.instance.controlFileRecords(), backupSets: state.rman?.backupSets ?? [] });
  if (state.damage) sync?.inflictSavedDamage(deviceId, state.damage);
  if (state.alertLog) {
    db.instance.alertLog().adopt(state.alertLog);
    sync?.rewriteAlertLog(deviceId);
  }
}

/** Rebuild the database a topology file describes, accounts first. */
export function restoreOracleState(deviceId: string, state: OracleTopologyState): void {
  const db = getOracleDatabase(deviceId);
  const sync = oracleFsSyncs.get(deviceId);
  restoreOracleDelta(db, state, () => sync?.materializeRestoredStorage(deviceId));
  sync?.materializeRestoredStorage(deviceId);
  sync?.removeFilesTheDatabaseLeft(deviceId, factoryDatabaseFiles());
}

let filesOfAFactoryDatabase: readonly string[] | null = null;

function factoryDatabaseFiles(): readonly string[] {
  filesOfAFactoryDatabase ??= Object.freeze(withFactoryOracleDatabase(databaseFilesOf));
  return filesOfAFactoryDatabase;
}

export function removeOracleDatabase(deviceId: string): void {
  oracleFsSyncs.get(deviceId)?.stop();
  oracleFsSyncs.delete(deviceId);
  oracleRedoTransports.get(deviceId)?.stop();
  oracleRedoTransports.delete(deviceId);
  oracleManagedRecoveries.get(deviceId)?.stop();
  oracleManagedRecoveries.delete(deviceId);
  oracleRoleTransitions.get(deviceId)?.stop();
  oracleRoleTransitions.delete(deviceId);
  oracleAutobackups.get(deviceId)?.stop();
  oracleAutobackups.delete(deviceId);
  oracleSystemdSyncs.get(deviceId)?.stop();
  oracleSystemdSyncs.delete(deviceId);
  oracleAuditSyslogSyncs.get(deviceId)?.stop();
  oracleAuditSyslogSyncs.delete(deviceId);
  oracleListenerTcpSyncs.get(deviceId)?.stop();
  oracleListenerTcpSyncs.delete(deviceId);
  const db = oracleInstances.get(deviceId);
  if (db) {
    try { db.instance.terminate(); } catch { /* ignore */ }
  }
  oracleInstances.delete(deviceId);
  for (const key of [...idleInstances.keys()]) if (key.startsWith(`${deviceId}/`)) idleInstances.delete(key);
  announceOracleInstances();
  // Tear down the RMAN device-scoped catalog + config so a subsequent
  // getOracleDatabase(deviceId) starts fresh.
  forgetRmanRepository(deviceId);
}

/**
 * Reset all Oracle instances and filesystem state.
 * Intended for test isolation — clears both the instance map
 * and the filesystem-initialized tracking set.
 */
export function listOracleDatabases(): OracleDatabase[] {
  return [...oracleInstances.values()];
}

const oracleInstanceListeners = new Set<() => void>();

export function subscribeOracleInstances(listener: () => void): () => void {
  oracleInstanceListeners.add(listener);
  return () => { oracleInstanceListeners.delete(listener); };
}

function announceOracleInstances(): void {
  for (const listener of [...oracleInstanceListeners]) listener();
}

export function resetAllOracleInstances(): void {
  for (const sync of oracleFsSyncs.values()) sync.stop();
  for (const t of oracleRedoTransports.values()) t.stop();
  oracleRedoTransports.clear();
  for (const m of oracleManagedRecoveries.values()) m.stop();
  oracleManagedRecoveries.clear();
  for (const r of oracleRoleTransitions.values()) r.stop();
  oracleRoleTransitions.clear();
  for (const autobackup of oracleAutobackups.values()) autobackup.stop();
  oracleAutobackups.clear();
  oracleFsSyncs.clear();
  for (const sync of oracleSystemdSyncs.values()) sync.stop();
  oracleSystemdSyncs.clear();
  for (const sync of oracleAuditSyslogSyncs.values()) sync.stop();
  oracleAuditSyslogSyncs.clear();
  for (const sync of oracleListenerTcpSyncs.values()) sync.stop();
  oracleListenerTcpSyncs.clear();
  for (const db of oracleInstances.values()) {
    try { db.instance.terminate(); } catch { /* ignore */ }
  }
  oracleInstances.clear();
  idleInstances.clear();
  identitiesAwaitingTheirDatabase.clear();
  oracleFilesystemInitialized.clear();
  DeviceCatalogRegistry._reset();
  DeviceConfigRegistry._reset();
  resetRacClusterRegistry();
  _resetRacCssAgentAttachments();
  _resetRacCacheFusionAgentAttachments();
}

/**
 * Initialize Oracle filesystem tree and environment on a Linux device.
 * Creates /u01/app/oracle/... directory structure and config files.
 * Safe to call multiple times — skips if already initialized.
 */
const oracleFilesystemInitialized = new Set<string>();

const ORACLE_HOME_SCRIPTS: Readonly<Record<string, number>> = {
  dbstart: 0o750,
  dbshut: 0o750,
};

export function initOracleFilesystem(device: import('@/network').HostCapableDevice): void {
  const deviceId = device.id || 'default';
  if (oracleFilesystemInitialized.has(deviceId)) return;
  oracleFilesystemInitialized.add(deviceId);

  const oracleHome = ORACLE_CONFIG.HOME;
  const oracleBase = ORACLE_CONFIG.BASE;
  const sid = ORACLE_CONFIG.SID;
  const oradata = `${oracleBase}/oradata/${sid}`;
  const machineStamp = new Date(device.getSystemClockMs()).toISOString();

  // ── Configuration files ───────────────────────────────────────

  const files: Record<string, string> = {
    // tnsnames.ora — with both CDB and PDB entries
    [`${oracleHome}/network/admin/tnsnames.ora`]:
`ORCL =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = localhost)(PORT = 1521))
    (CONNECT_DATA =
      (SERVER = DEDICATED)
      (SERVICE_NAME = ORCL)
    )
  )

ORCLPDB =
  (DESCRIPTION =
    (ADDRESS = (PROTOCOL = TCP)(HOST = localhost)(PORT = 1521))
    (CONNECT_DATA =
      (SERVER = DEDICATED)
      (SERVICE_NAME = ORCLPDB)
    )
  )
`,
    // listener.ora
    [`${oracleHome}/network/admin/listener.ora`]:
`LISTENER =
  (DESCRIPTION_LIST =
    (DESCRIPTION =
      (ADDRESS = (PROTOCOL = TCP)(HOST = 0.0.0.0)(PORT = 1521))
    )
  )

SID_LIST_LISTENER =
  (SID_LIST =
    (SID_DESC =
      (GLOBAL_DBNAME = ORCL)
      (ORACLE_HOME = ${oracleHome})
      (SID_NAME = ORCL)
    )
  )

ADR_BASE_LISTENER = ${oracleBase}
`,
    // sqlnet.ora
    [`${oracleHome}/network/admin/sqlnet.ora`]:
`NAMES.DIRECTORY_PATH= (TNSNAMES, EZCONNECT)
SQLNET.AUTHENTICATION_SERVICES = (NTS)
SQLNET.EXPIRE_TIME = 10
`,
    [parameterFilePath('spfile', sid)]: databaseCreationParameterFile(defaultOracleConfig(sid)).render(),
    [passwordFilePath(sid)]: PasswordFile.create('12.2', [passwordEntry('SYS', ['SYSDBA', 'SYSOPER'], passwordVerifier('SYS', ORACLE_CONFIG.SYS_PASSWORD))]).render(),

    // ── /etc config ─────────────────────────────────────────────
    [`/etc/oratab`]: `${sid}:${oracleHome}:Y\n`,
    [ORACLE_PROFILE_SCRIPT]:
`export ORACLE_HOME=${oracleHome}
export ORACLE_SID=${sid}
export ORACLE_BASE=${oracleBase}
export PATH=$ORACLE_HOME/bin:$PATH
export LD_LIBRARY_PATH=$ORACLE_HOME/lib
export TNS_ADMIN=$ORACLE_HOME/network/admin
`,

    // ── Libraries ($ORACLE_HOME/lib/) ─────────────────────────
    [`${oracleHome}/lib/libclntsh.so`]: '# Oracle Client Shared Library (stub)\n',
    [`${oracleHome}/lib/libsqlplus.so`]: '# SQL*Plus Library (stub)\n',
    [`${oracleHome}/lib/libnnz19.so`]: '# Oracle Security Library (stub)\n',
    [`${oracleHome}/lib/libocci.so`]: '# Oracle C++ Call Interface Library (stub)\n',

    [`${oracleHome}/sqlplus/admin/glogin.sql`]: `--
-- Copyright (c) 1988, 2005, Oracle.  All Rights Reserved.
--
-- NAME
--   glogin.sql
--
-- DESCRIPTION
--   SQL*Plus global login "site profile" file
--
--   Add any SQL*Plus commands here that are to be executed when a
--   user starts SQL*Plus, or uses the SQL*Plus CONNECT command.
--
-- USAGE
--   This script is automatically run
--
`,

    // ── Admin scripts ($ORACLE_HOME/rdbms/admin/) ─────────────
    [`${oracleHome}/rdbms/admin/catalog.sql`]:
`REM catalog.sql
REM Copyright (c) 1982, 2024, Oracle. All rights reserved.
REM
REM NAME
REM   catalog.sql - CATalog views
REM
REM DESCRIPTION
REM   Creates the data dictionary views.
REM   Must be run while connected AS SYSDBA.
REM
REM NOTES
REM   This is a simulated catalog script.

-- Data dictionary views would be created here
-- In this simulator, they are built-in to OracleCatalog.ts

SELECT 'Catalog creation complete.' FROM DUAL;
`,
    [`${oracleHome}/rdbms/admin/catproc.sql`]:
`REM catproc.sql
REM Copyright (c) 1992, 2024, Oracle. All rights reserved.
REM
REM NAME
REM   catproc.sql - CATalog PROCedural objects
REM
REM DESCRIPTION
REM   Creates the PL/SQL packages (DBMS_OUTPUT, DBMS_LOCK, UTL_FILE, etc.).
REM   Must be run while connected AS SYSDBA.
REM
REM NOTES
REM   This is a simulated catproc script.

-- PL/SQL packages would be created here
-- In this simulator, they are built-in to OracleDatabase.ts

SELECT 'Procedural option installation complete.' FROM DUAL;
`,
    [`${oracleHome}/rdbms/admin/utlrp.sql`]:
`REM utlrp.sql
REM Copyright (c) 2002, 2024, Oracle. All rights reserved.
REM
REM NAME
REM   utlrp.sql - UTiLity Recompile invalid objects
REM
REM DESCRIPTION
REM   Recompiles all invalid PL/SQL objects.

-- Recompilation logic simulated
SELECT 'All objects recompiled successfully.' FROM DUAL;
`,

    [`${oracleHome}/rdbms/admin/utlpwdmg.sql`]: PASSWORD_MANAGEMENT_SCRIPT,

    // ── Datafiles ($ORACLE_BASE/oradata/ORCL/) ────────────────
    [`${oradata}/system01.dbf`]: '[ORACLE DATAFILE - SYSTEM tablespace - 800M]',
    [`${oradata}/sysaux01.dbf`]: '[ORACLE DATAFILE - SYSAUX tablespace - 550M]',
    [`${oradata}/undotbs01.dbf`]: '[ORACLE DATAFILE - UNDO tablespace - 200M]',
    [`${oradata}/users01.dbf`]: '[ORACLE DATAFILE - USERS tablespace - 100M]',
    [`${oradata}/temp01.dbf`]: '[ORACLE TEMPFILE - TEMP tablespace - 100M]',
    [`${oradata}/redo01.log`]: '[ORACLE REDO LOG - Group 1 - 50M]',
    [`${oradata}/redo02.log`]: '[ORACLE REDO LOG - Group 2 - 50M]',
    [`${oradata}/redo03.log`]: '[ORACLE REDO LOG - Group 3 - 50M]',
    [`${oradata}/control01.ctl`]: '[ORACLE CONTROL FILE 1]',
    [`${oradata}/control02.ctl`]: '[ORACLE CONTROL FILE 2]',

    // ── Admin dump dirs ($ORACLE_BASE/admin/ORCL/) ────────────
    [`${oracleBase}/admin/${sid}/adump/.keep`]: '',
    [`${oracleBase}/admin/${sid}/bdump/.keep`]: '',
    [`${oracleBase}/admin/${sid}/cdump/.keep`]: '',
    [`${oracleBase}/admin/${sid}/udump/.keep`]: '',
    [`${oracleBase}/admin/${sid}/dpdump/.keep`]: '',

    // ── Diagnostic trace dir ──────────────────────────────────
    [`${ORACLE_CONFIG.DIAG_TRACE}/alert_${sid}.log`]:
`${machineStamp.replace('T', ' ').slice(0, 19)}
Starting ORACLE instance (normal)
LICENSE_MAX_SESSION = 0
LICENSE_SESSIONS_WARNING = 0
Shared memory segment for instance monitoring created
Picked latch-free SCN scheme 3
Using LOG_ARCHIVE_DEST_1 parameter default value as ${oracleBase}/archivelog
Thread 1 opened at log sequence 1
  Current log# 1 seq# 1 mem# 0: ${oradata}/redo01.log
Successful open of redo thread 1
MTTR advisory is disabled because FAST_START_MTTR_TARGET is not set
SMON: enabling cache recovery
Successfully onlined Undo Tablespace 2.
Verifying file header compatibility for 11g tablespace encryption..
Verifying 11g file header compatibility for tablespace encryption completed
SMON: enabling tx recovery
Database Characterset is AL32UTF8
No Resource Manager plan active
replication_dependency_tracking turned off (no async multimaster replication found)
Starting background process MMON
Starting background process MMNL
${machineStamp.replace('T', ' ').slice(0, 19)}
Database ${sid} opened.
Completed: ALTER DATABASE OPEN
`,
    // ── Diagnostic incident dir ───────────────────────────────
    [`${ORACLE_CONFIG.DIAG_HOME}/incident/.keep`]: '',
    [`${ORACLE_CONFIG.DIAG_HOME}/cdump/.keep`]: '',
    [`${ORACLE_CONFIG.DIAG_HOME}/hm/.keep`]: '',

    // ── Archived redo logs dir ────────────────────────────────
    [`${oracleBase}/archivelog/.keep`]: '',

    // ── Fast Recovery Area ────────────────────────────────────
    [`${ORACLE_CONFIG.FRA}/.keep`]: '',
    '/etc/oraInst.loc': INVENTORY_POINTER_TEXT,
  };

  const install = (device as unknown as {
    installSystemFile?(path: string, content: string, uid?: number, gid?: number, mode?: number, options?: { declaredSizeBytes?: number }): boolean;
  }).installSystemFile?.bind(device);
  const keepsOperatorFile = (path: string): boolean =>
    path.startsWith(`${ORACLE_CONFIG.NETWORK_ADMIN}/`) && (device.readFileForEditor?.(path) ?? null) !== null;
  for (const [path, content] of Object.entries(files)) {
    if (keepsOperatorFile(path)) continue;
    if (install) {
      if (path === passwordFilePath(sid) || path.startsWith(`${oradata}/`)) install(path, content, ORACLE_OS_UID, ORACLE_OS_GID, ORACLE_CREATED_FILE_MODE, { declaredSizeBytes: declaredBytesOfImage(content) });
      else if (path.startsWith('/u01')) install(path, content, ORACLE_OS_UID, ORACLE_OS_GID, undefined, { declaredSizeBytes: declaredBytesOfImage(content) });
      else install(path, content);
    } else {
      device.writeFileFromEditor?.(path, content);
    }
  }
  const homeFiles: Array<[string, string, number]> = [
    ...Object.entries(ORACLE_HOME_PROGRAMS).map(([program, mode]): [string, string, number] => [program, binaryStubContent(program), mode]),
    ...Object.entries(ORACLE_HOME_SCRIPTS).map(([script, mode]): [string, string, number] => [script, SHIPPED_STUB_CONTENT, mode]),
  ];
  const placed: Array<[string, string, number]> = [
    ...homeFiles.map(([name, content, mode]): [string, string, number] => [`${ORACLE_CONFIG.BIN_DIR}/${name}`, content, mode]),
    ...Object.entries(ORACLE_PATCHING_PROGRAMS).map(([program, mode]): [string, string, number] => [`${OPATCH_DIRECTORY}/${program}`, binaryStubContent(program), mode]),
    [`${OPATCH_DIRECTORY}/version.txt`, `OPATCH_VERSION:${OPATCH_VERSION}\n`, 0o640],
    [INVENTORY_POINTER, INVENTORY_POINTER_TEXT, 0o640],
  ];
  for (const [path, content, mode] of placed) {
    if (install) install(path, content, ORACLE_OS_UID, ORACLE_OS_GID, mode);
    else device.writeFileFromEditor?.(path, content);
  }

  provisionOracleOsIdentity(device);

}

/**
 * Provision the OS identity a real Oracle installation requires
 * (oracle-database-preinstall): the oinstall/dba groups and the oracle
 * software owner. Runs through the device's own shell surface so
 * /etc/passwd, /etc/group and IAM events stay coherent.
 *
 * Only `oracle` joins dba, as the preinstall package does: root and every
 * other account get the real ORA-01031 on `sqlplus / as sysdba`. The test
 * suites written before this fidelity ask for the former admission of the
 * pre-seeded cast through `__setSuperuserIsOsdba(true)`.
 */

function provisionOracleOsIdentity(device: import('@/network').HostCapableDevice): void {
  const run = (device as unknown as {
    executeShellCommandSync?(command: string): string;
  }).executeShellCommandSync?.bind(device);
  if (!run) return;

  // Idempotent: groupadd/useradd answer "already exists" on re-init.
  run(`groupadd -g ${ORACLE_OS_GID} oinstall`);
  run('groupadd -g 54322 dba');
  run(`useradd -u ${ORACLE_OS_UID} -g oinstall -G dba -m -d /home/oracle -s /bin/bash ${ORACLE_OS_USER}`);
  if (!superuserAdmittedAsOsdba()) return;
  for (const u of ['root', 'alice', 'bob', 'carl', 'dave']) {
    run(`usermod -aG dba ${u}`);
  }
}

/**
 * Sync tablespace datafiles from the Oracle storage layer to the VFS.
 * Creates stub files for new datafiles, removes files for dropped tablespaces.
 */
export function syncDatafilesToDevice(device: import('@/network').HostCapableDevice, db: OracleDatabase): void {
  const storage = db.storage as import('@/database/oracle/OracleStorage').OracleStorage;
  const tablespaces = storage.getAllTablespaces();

  // Create stub files for all datafiles in all tablespaces
  for (const ts of tablespaces) {
    for (const df of ts.datafiles) {
      const typeLabel = ts.type === 'TEMPORARY' ? 'TEMPFILE' : 'DATAFILE';
      const content = `[ORACLE ${typeLabel} - ${ts.name} tablespace - ${df.size}]`;
      device.writeFileFromEditor?.(df.path, content);
    }
  }

  // Sync redo log files from instance
  const redoGroups = db.instance.getRedoLogGroups();
  for (const group of redoGroups) {
    for (const member of group.members) {
      const sizeMB = Math.round(group.sizeBytes / 1048576);
      device.writeFileFromEditor?.(member, `[ORACLE REDO LOG - Group ${group.group} - ${sizeMB}M]`);
    }
  }

  // Sync control files from instance parameters
  const ctlFiles = (db.instance.getParameter('control_files') ?? '').split(',').map(f => f.trim()).filter(f => f);
  const structure = controlFileStructureOf(
    db.instance.getParameter('db_name') ?? '', db.instance.getDbId(), db.storage.listDatafiles());
  ctlFiles.forEach((f, i) => {
    const current = device.readFileForEditor?.(f) ?? null;
    device.writeFileFromEditor?.(f,
      controlFileBody(i, mergeControlFileImage(parseControlFileImage(current), structure)));
  });
}
