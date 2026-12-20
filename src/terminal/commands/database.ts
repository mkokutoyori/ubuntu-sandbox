/**
 * Database command handlers — manages Oracle instances per device.
 *
 * Each device that runs `sqlplus` gets a singleton OracleDatabase
 * automatically started (OPEN state) with demo schemas installed.
 */


import { superuserAdmittedAsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { binaryStubContent, SHIPPED_STUB_CONTENT } from '@/network/devices/linux/service/CriticalFiles';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import type { SqlPlusRestrictLevel } from '@/database/oracle/commands/SqlPlusRestriction';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { installAllDemoSchemas } from '@/database/oracle/demo/DemoSchemas';
import { captureOracleDelta, restoreOracleDelta, type OracleDelta } from '@/database/oracle/persistence/OracleStateDelta';
import { ORACLE_CONFIG, ORACLE_ERRORS, backgroundProcessCommand, parameterFilePath } from '@/database/oracle/OracleConfig';
import { controlFileBody, mergeControlFileImage, parseControlFileImage, controlFileStructureOf } from '@/database/oracle/storage/ControlFileImage';
import { OracleFilesystemSync } from '@/adapters/OracleFilesystemSync';
import { OracleRedoTransport } from '@/adapters/OracleRedoTransport';
import { OracleManagedRecovery } from '@/adapters/OracleManagedRecovery';
import { OracleBrokerDmon } from '@/adapters/OracleBrokerDmon';
import { OracleRoleTransition } from '@/adapters/OracleRoleTransition';
import { OracleSystemdSync } from '@/adapters/OracleSystemdSync';
import { OracleAuditSyslogSync } from '@/adapters/OracleAuditSyslogSync';
import { OracleListenerTcpSync } from '@/adapters/OracleListenerTcpSync';
import { detachedBus } from '@/events/BusHolder';
import { EventBus, type IEventBus } from '@/events/EventBus';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { DeviceCatalogRegistry } from '@/terminal/subshells/rman/catalog/DeviceCatalogRegistry';
import { reclaimableBytesInRecoveryArea } from '@/terminal/subshells/rman/policy/ReclaimableBackups';
import { resolveOracleConnectTarget, primaryIpv4 } from './oracleNet';
import { DeviceConfigRegistry } from '@/terminal/subshells/rman/session/DeviceConfigRegistry';
import { configurationRecordsOf } from '@/terminal/subshells/rman/core/configurationLines';
import { resolveRacMembership, joinOrCreateCluster, resetRacClusterRegistry } from '@/database/oracle/rac/RacClusterRegistry';
import { attachRacCssAgent, _resetRacCssAgentAttachments } from '@/database/oracle/rac/RacCssAgent';
import { attachRacCacheFusionAgent, _resetRacCacheFusionAgentAttachments } from '@/database/oracle/rac/RacCacheFusionAgent';
import { DEFAULT_HOST_CLOCK, type OracleHostClock } from '@/database/oracle/time/OracleHostClock';
import type { DatabaseIdentity, DatabaseIncarnation, OracleHostIdentity } from '@/database/oracle/OracleInstance';
import { IPAddress } from '@/network/core/types';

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
const oracleBrokerDmons: Map<string, OracleBrokerDmon> = new Map();
/** Per-device systemd sync adapter — wires oracle bus events to LinuxServiceManager. */
const oracleSystemdSyncs: Map<string, OracleSystemdSync> = new Map();
/** Per-device audit→syslog adapter — routes audit records to /var/log when AUDIT_SYSLOG_LEVEL is set. */
const oracleAuditSyslogSyncs: Map<string, OracleAuditSyslogSync> = new Map();
/** Per-device listener↔TcpStack binder — keeps TCP 1521 a genuinely connectable socket. */
const oracleListenerTcpSyncs: Map<string, OracleListenerTcpSync> = new Map();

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
    // Device VFS reader for server-side reads (UTL_FILE, external tables,
    // BFILE, CREATE PFILE/SPFILE FROM …) — runs as the `oracle` OS user
    // under host DAC, falling back to the editor path on devices that do
    // not model the oracle identity. Injected here so the database layer
    // never imports network/Equipment directly.
    db.instance.setDeviceFileReader((path) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId) as unknown as {
        readFileAsOracle?: (p: string) => string | null;
        readFileForEditor?: (p: string) => string | null;
      } | null;
      if (typeof dev?.readFileAsOracle === 'function') return dev.readFileAsOracle(path) ?? null;
      return typeof dev?.readFileForEditor === 'function' ? dev.readFileForEditor(path) ?? null : null;
    });
    // Writer / remover for UTL_FILE, external tables, BFILE, Data Pump:
    // server-side file I/O runs as the `oracle` OS user and is subject to
    // host DAC (`*AsOracle`), so a file written by UTL_FILE.PUT_LINE lands
    // on the same VFS the OS shell reads — owned oracle:oinstall — and a
    // read the oracle user is not permitted to perform is denied exactly
    // as on a real server. Falls back to the editor path on devices that
    // do not model the oracle OS identity.
    db.instance.setDeviceFileWriter((path, content) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId) as unknown as {
        writeFileAsOracle?: (p: string, c: string) => boolean;
        writeFileFromEditor?: (p: string, c: string) => boolean;
      } | null;
      if (typeof dev?.writeFileAsOracle === 'function') return !!dev.writeFileAsOracle(path, content);
      return typeof dev?.writeFileFromEditor === 'function' ? !!dev.writeFileFromEditor(path, content) : false;
    });
    db.instance.setDeviceFileRemover((path) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId) as unknown as {
        removeFileAsOracle?: (p: string) => boolean;
        deleteFileFromEditor?: (p: string) => boolean;
      } | null;
      if (typeof dev?.removeFileAsOracle === 'function') return !!dev.removeFileAsOracle(path);
      return typeof dev?.deleteFileFromEditor === 'function' ? !!dev.deleteFileFromEditor(path) : false;
    });
    db.instance.setOsCommandRunner((cmd) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId);
      const run = (dev as unknown as { runSshCommandSync?: (u: string, c: string) => { output: string; exitCode: number } | null } | null)?.runSshCommandSync;
      return typeof run === 'function' ? run.call(dev, 'oracle', cmd) : null;
    });
    // Existence probe for the MOUNT-time control file check and the
    // OPEN-time datafile check. Returns null (= skip the checks) when no
    // device with a filesystem backs this database — files can only go
    // missing from a disk that exists.
    db.instance.setHostFileProbe((path) => {
      const dev = EquipmentRegistry.getInstance().getById(deviceId);
      const read = (dev as unknown as { readFileForEditor?: (p: string) => string | null } | null)?.readFileForEditor;
      if (typeof read !== 'function') return null;
      return read.call(dev, path) !== null;
    });

    // Database links resolve their USING clause through the same Oracle
    // Net client as sqlplus@/tnsping — alias in this device's
    // tnsnames.ora or EZConnect, possibly to a remote topology host.
    db.setDbLinkResolver((connectString) => {
      const local = EquipmentRegistry.getInstance().getById(deviceId);
      if (!local) {
        return { ok: false, error: 'ORA-12154: TNS:could not resolve the connect identifier specified' };
      }
      return resolveOracleConnectTarget(
        local as import('@/network').HostCapableDevice, connectString, getOracleDatabase);
    });

    const sync = new OracleFilesystemSync(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
    });
    sync.start();
    oracleFsSyncs.set(deviceId, sync);

    const redoTransport = new OracleRedoTransport(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
      dial: (local, identifier) => {
        const r = resolveOracleConnectTarget(local, identifier, getOracleDatabase);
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
        const r = resolveOracleConnectTarget(local, identifier, getOracleDatabase);
        if (r.ok === false) return { ok: false, error: r.error };
        return { ok: true, session: r.session as never };
      },
    });
    roleTransition.start();
    oracleRoleTransitions.set(deviceId, roleTransition);

    const brokerDmon = new OracleBrokerDmon(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
    });
    brokerDmon.start();
    oracleBrokerDmons.set(deviceId, brokerDmon);

    const systemd = new OracleSystemdSync(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
    });
    systemd.start();
    oracleSystemdSyncs.set(deviceId, systemd);

    const auditSyslog = new OracleAuditSyslogSync(oracleBusFor(deviceId), {
      resolveDevice: (id) => EquipmentRegistry.getInstance().getById(id) ?? null,
      resolveDatabase: (id) => oracleInstances.get(id) ?? null,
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
    db.instance.startListener();
    // A RAC joiner shares the founding node's storage/catalog — installing
    // the demo schemas again would try to re-CREATE the same USERS/tables
    // against data that already has them.
    if (!racPrimaryDb) installAllDemoSchemas(db);
    oracleInstances.set(deviceId, db);
    announceOracleInstances();
    // The boot provisioning (initOracleFilesystem) wrote the seed
    // datafiles before the database existed — tell the FS sync they are
    // materialised so it never recreates a file the user later deletes.
    sync.primeDatafiles(deviceId);
    sync.primeSgaMemory(deviceId);
    listenerTcp.primeListener(deviceId);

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
  readonly restrictLevel?: SqlPlusRestrictLevel;
  readonly environment?: (name: string) => string | undefined;
}

function hostIdentityOf(deviceId: string): OracleHostIdentity {
  const device = EquipmentRegistry.getInstance().getById(deviceId) as unknown as { getHostname?: () => string } | null;
  const address = primaryIpv4(device);
  return {
    hostName: device?.getHostname?.() ?? 'localhost',
    address: address === undefined ? null : new IPAddress(address),
  };
}

function hostClockOf(device: unknown): OracleHostClock | null {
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
  const localDb = clientOnly ? new OracleDatabase() : getOracleDatabase(deviceId);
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

  const filtered = args.filter(a => !a.startsWith('-'));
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
  if (connectIdentifier && localDevice) {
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
  }

  session.setSilent(options.silent === true);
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
    } else if (connArg.includes('/')) {
      // First slash only — EZConnect identifiers carry slashes
      // (user/pass@//host:port/service); the @-part was already
      // extracted above as the connect identifier.
      const slash = connArg.indexOf('/');
      username = connArg.slice(0, slash);
      password = connArg.slice(slash + 1).replace(/@.*$/, '');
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
  } else if (username) {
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

function factoryOracleDatabase(): OracleDatabase {
  const factory = new OracleDatabase();
  factory.instance.setEventBus(new EventBus());
  factory.instance.startup();
  installAllDemoSchemas(factory);
  return factory;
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
  return db ? captureOracleDelta(db, factoryOracleDatabase()) : null;
}

export interface OracleIdentityState {
  readonly dbid: number;
  readonly scn: number;
  readonly incarnations: ReadonlyArray<Omit<DatabaseIncarnation, 'resetTime'> & { readonly resetTime: string }>;
  readonly archiveLogMode?: boolean;
  readonly forceLogging?: boolean;
}

export function captureOracleIdentity(deviceId: string): OracleIdentityState | null {
  const identity = getRegisteredOracleDatabase(deviceId)?.instance.identity();
  if (!identity) return null;
  return {
    dbid: identity.dbid,
    scn: identity.scn,
    incarnations: identity.incarnations.map((incarnation) => ({ ...incarnation, resetTime: incarnation.resetTime.toISOString() })),
    archiveLogMode: identity.archiveLogMode,
    forceLogging: identity.forceLogging,
  };
}

export function expectOracleIdentity(deviceId: string, state: OracleIdentityState): void {
  identitiesAwaitingTheirDatabase.set(deviceId, {
    dbid: state.dbid,
    scn: state.scn,
    incarnations: state.incarnations.map((incarnation) => ({ ...incarnation, resetTime: new Date(incarnation.resetTime) })),
    archiveLogMode: state.archiveLogMode,
    forceLogging: state.forceLogging,
  });
}

/** Rebuild the database a topology file describes, accounts first. */
export function restoreOracleState(deviceId: string, state: OracleTopologyState): void {
  restoreOracleDelta(getOracleDatabase(deviceId), state);
  oracleFsSyncs.get(deviceId)?.materializeRestoredStorage(deviceId);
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
  oracleBrokerDmons.get(deviceId)?.stop();
  oracleBrokerDmons.delete(deviceId);
  oracleSystemdSyncs.get(deviceId)?.stop();
  oracleSystemdSyncs.delete(deviceId);
  oracleAuditSyslogSyncs.get(deviceId)?.stop();
  oracleAuditSyslogSyncs.delete(deviceId);
  const db = oracleInstances.get(deviceId);
  if (db) {
    try { db.instance.shutdown('IMMEDIATE'); } catch { /* ignore */ }
  }
  oracleInstances.delete(deviceId);
  announceOracleInstances();
  // Tear down the RMAN device-scoped catalog + config so a subsequent
  // getOracleDatabase(deviceId) starts fresh.
  DeviceCatalogRegistry.dispose(deviceId);
  DeviceConfigRegistry.dispose(deviceId);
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
  for (const d of oracleBrokerDmons.values()) d.stop();
  oracleBrokerDmons.clear();
  oracleFsSyncs.clear();
  for (const sync of oracleSystemdSyncs.values()) sync.stop();
  oracleSystemdSyncs.clear();
  for (const sync of oracleAuditSyslogSyncs.values()) sync.stop();
  oracleAuditSyslogSyncs.clear();
  for (const sync of oracleListenerTcpSyncs.values()) sync.stop();
  oracleListenerTcpSyncs.clear();
  for (const db of oracleInstances.values()) {
    try { db.instance.shutdown('IMMEDIATE'); } catch { /* ignore */ }
  }
  oracleInstances.clear();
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

const ORACLE_HOME_PROGRAMS: Readonly<Record<string, number>> = {
  sqlplus: 0o755,
  rman: 0o751,
  lsnrctl: 0o751,
  tnsping: 0o751,
  expdp: 0o751,
  impdp: 0o751,
  sqlldr: 0o751,
  orapwd: 0o751,
  adrci: 0o751,
  dbca: 0o750,
};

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
`NAMES.DIRECTORY_PATH = (TNSNAMES, LDAP)
SQLNET.AUTHENTICATION_SERVICES = (NTS)
SQLNET.EXPIRE_TIME = 10
`,
    // init.ora — full parameter set matching BRD 4.1
    [parameterFilePath('init', sid)]:
`db_name                  = ${sid}
db_domain                = localdomain
db_block_size            = 8192
db_cache_size            = 128M
shared_pool_size         = 256M
pga_aggregate_target     = 128M
sga_target               = 512M
sga_max_size             = 1G
processes                = 300
sessions                 = 472
open_cursors             = 300
undo_management          = AUTO
undo_tablespace          = UNDOTBS1
undo_retention           = 900
log_archive_dest_1       = 'LOCATION=${oracleBase}/archivelog'
db_recovery_file_dest    = '${ORACLE_CONFIG.FRA}'
db_recovery_file_dest_size = 4G
audit_file_dest          = '${oracleBase}/admin/${sid}/adump'
audit_trail              = DB
diagnostic_dest          = ${oracleBase}
control_files            = ('${oradata}/control01.ctl',
                            '${oradata}/control02.ctl')
compatible               = 19.0.0
remote_login_passwordfile = EXCLUSIVE
`,
    // spfile — binary-format server parameter file (simulated text representation)
    [parameterFilePath('spfile', sid)]:
`*.db_name='${sid}'
*.db_domain='localdomain'
*.db_block_size=8192
*.db_cache_size=128M
*.shared_pool_size=256M
*.pga_aggregate_target=128M
*.sga_target=512M
*.sga_max_size=1G
*.processes=300
*.sessions=472
*.open_cursors=300
*.undo_management='AUTO'
*.undo_tablespace='UNDOTBS1'
*.undo_retention=900
*.log_archive_dest_1='LOCATION=${oracleBase}/archivelog'
*.db_recovery_file_dest='${ORACLE_CONFIG.FRA}'
*.db_recovery_file_dest_size=4G
*.audit_file_dest='${oracleBase}/admin/${sid}/adump'
*.audit_trail='DB'
*.diagnostic_dest='${oracleBase}'
*.control_files='${oradata}/control01.ctl','${oradata}/control02.ctl'
*.compatible='19.0.0'
*.remote_login_passwordfile='EXCLUSIVE'
`,
    // orapwd — password file (stub binary)
    [`${oracleHome}/dbs/orapw${sid}`]:
`# Oracle password file (binary format simulated)
# Format: Oracle proprietary
# Users:   SYS (SYSDBA, SYSOPER)
# Created: ${machineStamp.slice(0, 19)}
`,

    // ── /etc config ─────────────────────────────────────────────
    [`/etc/oratab`]: `${sid}:${oracleHome}:Y\n`,
    [`/etc/profile.d/oracle.sh`]:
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

    // ── Archived redo logs dir ────────────────────────────────
    [`${oracleBase}/archivelog/.keep`]: '',

    // ── Fast Recovery Area ────────────────────────────────────
    [`${ORACLE_CONFIG.FRA}/.keep`]: '',
  };

  const install = (device as unknown as {
    installSystemFile?(path: string, content: string, uid?: number, gid?: number, mode?: number): boolean;
  }).installSystemFile?.bind(device);
  const keepsOperatorFile = (path: string): boolean =>
    path.startsWith(`${ORACLE_CONFIG.NETWORK_ADMIN}/`) && (device.readFileForEditor?.(path) ?? null) !== null;
  for (const [path, content] of Object.entries(files)) {
    if (keepsOperatorFile(path)) continue;
    if (install) {
      if (path.startsWith('/u01')) install(path, content, ORACLE_OS_UID, ORACLE_OS_GID);
      else install(path, content);
    } else {
      device.writeFileFromEditor?.(path, content);
    }
  }
  const homeFiles: Array<[string, string, number]> = [
    ...Object.entries(ORACLE_HOME_PROGRAMS).map(([program, mode]): [string, string, number] => [program, binaryStubContent(program), mode]),
    ...Object.entries(ORACLE_HOME_SCRIPTS).map(([script, mode]): [string, string, number] => [script, SHIPPED_STUB_CONTENT, mode]),
  ];
  for (const [name, content, mode] of homeFiles) {
    const path = `${ORACLE_CONFIG.BIN_DIR}/${name}`;
    if (install) install(path, content, ORACLE_OS_UID, ORACLE_OS_GID, mode);
    else device.writeFileFromEditor?.(path, content);
  }

  provisionOracleOsIdentity(device);

  // Register Oracle background processes so they appear in `ps aux`
  if (oracleInstances.has(deviceId)) {
    syncOracleProcessesToDevice(device, oracleInstances.get(deviceId)!);
  }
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
export const ORACLE_OS_UID = 54321;
export const ORACLE_OS_GID = 54321;

function provisionOracleOsIdentity(device: import('@/network').HostCapableDevice): void {
  const run = (device as unknown as {
    executeShellCommandSync?(command: string): string;
  }).executeShellCommandSync?.bind(device);
  if (!run) return;

  // Idempotent: groupadd/useradd answer "already exists" on re-init.
  run('groupadd -g 54321 oinstall');
  run('groupadd -g 54322 dba');
  run('useradd -u 54321 -g oinstall -G dba -m -d /home/oracle -s /bin/bash oracle');
  if (!superuserAdmittedAsOsdba()) return;
  for (const u of ['root', 'alice', 'bob', 'carl', 'dave']) {
    run(`usermod -aG dba ${u}`);
  }
}

/**
 * Write updated alert log to the VFS.
 */
export function syncAlertLogToDevice(device: import('@/network').HostCapableDevice, alertLogEntries: string[]): void {
  const sid = ORACLE_CONFIG.SID;
  const path = `${ORACLE_CONFIG.DIAG_TRACE}/alert_${sid}.log`;
  device.writeFileFromEditor?.(path, alertLogEntries.join('\n') + '\n');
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

/**
 * Register Oracle background processes (PMON, SMON, etc.) in the device's process table
 * so they appear in `ps aux` output, like on a real Oracle server.
 */
export function syncOracleProcessesToDevice(device: import('@/network').HostCapableDevice, db: OracleDatabase): void {
  // Only register if the device supports it (LinuxServer)
  const dev = device as { registerProcess?: (pid: number, user: string, cmd: string) => void; clearSystemProcesses?: () => void };
  if (typeof dev.registerProcess !== 'function') return;

  dev.clearSystemProcesses!();

  if (db.instance.state === 'OPEN' || db.instance.state === 'MOUNT') {
    const sid = ORACLE_CONFIG.SID;
    const procs = db.instance.getBackgroundProcesses();
    for (const proc of procs) {
      dev.registerProcess(proc.pid, 'oracle', backgroundProcessCommand(proc.name, sid));
    }
    // Also register the listener if running
    if (db.instance.listenerStatus === 'running') {
      dev.registerProcess(db.instance.listener.pid, 'oracle', 'tnslsnr LISTENER -inherit');
    }
  }
}
