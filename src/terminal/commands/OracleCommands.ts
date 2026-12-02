/**
 * OracleCommands — Single-shot Oracle CLI tool handlers.
 *
 * Extracts lsnrctl and tnsping logic from LinuxTerminalSession
 * so the session class doesn't need to know about Oracle internals.
 */

import { SqlLoader } from '@/database/oracle/sqlloader/SqlLoader';
import { hostBannerDate, hostWallIso, hostWallTime } from '@/database/oracle/time/OracleHostClock';

import type { HostCapableDevice } from '@/network';
import { getOracleDatabase, initOracleFilesystem } from './database';
import { parseConnectIdentifier, resolveOracleConnectTarget } from './oracleNet';
import { ORACLE_CONFIG, ORACLE_BANNER, TNS_ERRORS } from '@/database/oracle/OracleConfig';
import { parseNameFilter, parseTableQuery } from '@/database/oracle/datapump/DataPumpFilters';
import { DataPumpEngine, type TableExistsAction, type DataPumpDump } from '@/database/oracle/datapump/DataPumpEngine';

type DumpPart = DataPumpDump;
import { getDefaultScheduler } from '@/events/Scheduler';

/** Callback to append a line to the terminal. */
type OutputFn = (text: string, type?: string) => void;

/**
 * Handle `lsnrctl <subcommand>` — Oracle Listener Control.
 */
export function handleLsnrctl(
  device: HostCapableDevice,
  args: string[],
  addLine: OutputFn,
): void {
  initOracleFilesystem(device);
  const deviceId = device.getId();
  const db = getOracleDatabase(deviceId);
  const subcommand = (args[0] || '').toUpperCase();
  const hostname = device.getHostname();

  addLine('');
  addLine(`${ORACLE_BANNER.LSNRCTL_HEADER} on ${hostBannerDate(db.instance.hostClock())}`);
  addLine('');
  addLine(ORACLE_BANNER.COPYRIGHT);
  addLine('');

  const listener = db.instance.listener;
  switch (subcommand) {
    case 'START': {
      if (!listener.running) {
        db.instance.startListener();
        addLine(`Starting ${ORACLE_CONFIG.HOME}/bin/tnslsnr: please wait...`);
        addLine('');
        addLine(`TNSLSNR for Linux: Version ${ORACLE_CONFIG.VERSION}.0.0.0 - Production`);
        addLine(`Log messages written to ${ORACLE_CONFIG.BASE}/diag/tnslsnr/${hostname}/listener/alert/log.xml`);
        addLine(`Listening on: (DESCRIPTION=(ADDRESS=(PROTOCOL=tcp)(HOST=0.0.0.0)(PORT=${ORACLE_CONFIG.PORT})))`);
        addLine('');
        addLine(`Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=${ORACLE_CONFIG.PORT})))`);
        for (const line of listener.statusBody()) addLine(line);
      } else {
        addLine(TNS_ERRORS.TNS_01106);
      }
      break;
    }
    case 'STOP': {
      addLine(`Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=${ORACLE_CONFIG.PORT})))`);
      if (listener.running) {
        listener.recordCommand('stop', 0, hostname);
        db.instance.stopListener();
        addLine('The command completed successfully');
      } else {
        addLine(TNS_ERRORS.TNS_12541);
      }
      break;
    }
    case 'STATUS': {
      addLine(`Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=${ORACLE_CONFIG.PORT})))`);
      if (listener.running) listener.recordCommand('status', 0, hostname);
      const body = listener.running ? listener.statusBody() : listener.notRunningBody();
      for (const line of body) addLine(line);
      break;
    }
    case 'SERVICES': {
      addLine(`Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=${ORACLE_CONFIG.PORT})))`);
      if (listener.running) listener.recordCommand('services', 0, hostname);
      const body = listener.running ? listener.servicesBody() : [TNS_ERRORS.TNS_12541];
      for (const line of body) addLine(line);
      break;
    }
    case 'RELOAD': {
      addLine(`Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=${ORACLE_CONFIG.PORT})))`);
      if (listener.running) listener.recordCommand('reload', 0, hostname);
      addLine('The command completed successfully');
      break;
    }
    case 'SET':
    case 'SHOW': {
      const parameter = (args[1] ?? '').toLowerCase();
      const known = ['log_status', 'trc_level', 'log_file', 'log_directory'] as const;
      const name = known.find((candidate) => candidate === parameter);
      if (!name) {
        addLine(`NL-00853: undefined ${subcommand.toLowerCase()} command "${args[1] ?? ''}".  Try "help ${subcommand.toLowerCase()}"`);
        break;
      }
      addLine(`Connecting to (DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=0.0.0.0)(PORT=${ORACLE_CONFIG.PORT})))`);
      const adrDirectory = `${ORACLE_CONFIG.BASE}/diag/tnslsnr/${hostname}/listener/alert`;
      if (subcommand === 'SET' && (name === 'log_file' || name === 'log_directory')) {
        listener.recordCommand(name, 1251, hostname, TNS_ERRORS.TNS_01251);
        addLine(TNS_ERRORS.TNS_01251);
        break;
      }
      if (subcommand === 'SET') {
        const value = args[2] ?? '';
        if (name === 'log_status') listener.setLogStatus(value.toLowerCase() === 'on', hostname);
        else listener.setTraceLevel(value, hostname);
      } else {
        listener.recordCommand(name, 0, hostname);
      }
      const shown = name === 'log_status' ? (listener.logStatus ? 'ON' : 'OFF')
        : name === 'trc_level' ? listener.traceLevel
          : name === 'log_file' ? `${adrDirectory}/log.xml` : adrDirectory;
      addLine(`LISTENER parameter "${name}" set to ${shown}`);
      addLine('The command completed successfully');
      break;
    }
    default: {
      if (!subcommand) {
        addLine('The following operations are available');
        addLine('An asterisk (*) denotes a modifier or extended command:');
        addLine('');
        addLine('start             stop              status');
        addLine('services          reload            version');
        addLine('');
      } else {
        addLine(`LSNRCTL-00112: Unknown command "${subcommand}"`);
      }
      break;
    }
  }

  // Phase 7c: OracleFilesystemSync (auto-attached by getOracleDatabase)
  // materialises the alert log via the bus — no manual sync here.
}

/**
 * Handle `dbca` — Database Configuration Assistant (simplified stub).
 */
export function handleDbca(
  _device: HostCapableDevice,
  args: string[],
  addLine: OutputFn,
): void {
  addLine('');
  addLine('Oracle Database Configuration Assistant (DBCA)');
  addLine(`Release ${ORACLE_CONFIG.VERSION}.0.0.0 - Production`);
  addLine('');
  addLine(ORACLE_BANNER.COPYRIGHT);
  addLine('');

  if (args.length === 0) {
    addLine('Usage: dbca [-silent] [-createDatabase] [-deleteDatabase] [-configureDatabase]');
    addLine('');
    addLine('Options:');
    addLine('  -silent                    Run in silent (non-interactive) mode');
    addLine('  -createDatabase            Create a new database');
    addLine('  -deleteDatabase            Delete an existing database');
    addLine('  -configureDatabase         Configure an existing database');
    addLine('  -responseFile <file>       Use response file');
    addLine('');
    addLine('Note: This is a simulated environment. DBCA operations are not supported.');
    return;
  }

  const subcmd = args[0]?.toLowerCase();
  if (subcmd === '-silent' || subcmd === '-createdatabase' || subcmd === '-deletedatabase') {
    addLine(`[WARNING] DBCA operations are simulated. No actual database changes will be made.`);
    addLine('');
    addLine('100% complete');
    addLine('Database operation completed successfully.');
  } else {
    addLine(`DBCA-00100: Unknown option: ${args[0]}`);
  }
}

/**
 * Handle `orapwd` — Oracle Password File Utility (stub).
 */
export function handleOrapwd(
  _device: HostCapableDevice,
  args: string[],
  addLine: OutputFn,
): void {
  addLine('');
  if (args.length === 0) {
    addLine('Usage: orapwd file=<fname> password=<password> [entries=<users>] [force=<y/n>]');
    addLine('');
    addLine('  file     - name of password file (required)');
    addLine('  password - password for SYS (required)');
    addLine('  entries  - maximum number of distinct DBA users');
    addLine('  force    - whether to overwrite existing file (y/n)');
    return;
  }

  // Parse file= and password= from args
  const joined = args.join(' ');
  const fileMatch = joined.match(/file=(\S+)/i);
  const passMatch = joined.match(/password=(\S+)/i);

  if (!fileMatch || !passMatch) {
    addLine('OPW-00001: Unable to open password file');
    addLine('Usage: orapwd file=<fname> password=<password>');
    return;
  }

  addLine(`Password file "${fileMatch[1]}" created successfully.`);
}

/**
 * Handle `adrci` — Automatic Diagnostic Repository Command Interpreter.
 * SHOW ALERT reads the live instance alert log (the same one the
 * filesystem sync materialises under the diag home).
 */
export function handleAdrci(
  device: HostCapableDevice,
  args: string[],
  addLine: OutputFn,
): void {
  initOracleFilesystem(device);
  const db = getOracleDatabase(device.getId());

  addLine('');
  addLine('ADRCI: Release 19.0.0.0.0 - Production');
  addLine('');
  addLine(ORACLE_BANNER.COPYRIGHT);
  addLine('');

  if (args.length === 0) {
    addLine('adrci> This is a simulated ADRCI environment.');
    addLine('adrci> Available commands: SHOW HOMES, SHOW ALERT [-TAIL n], SHOW INCIDENT, EXIT');
    addLine('');
    return;
  }

  const subcmd = args.join(' ').toUpperCase();
  const adrHomeRel = ORACLE_CONFIG.DIAG_HOME.startsWith(ORACLE_CONFIG.BASE + '/')
    ? ORACLE_CONFIG.DIAG_HOME.slice(ORACLE_CONFIG.BASE.length + 1)
    : ORACLE_CONFIG.DIAG_HOME;
  if (subcmd.includes('SHOW HOMES') || subcmd.includes('SHOW HOME')) {
    addLine('ADR Homes:');
    addLine(`  ${adrHomeRel}`);
  } else if (subcmd.includes('SHOW ALERT')) {
    addLine(`ADR Home = ${ORACLE_CONFIG.DIAG_HOME}:`);
    addLine('*************************************************************************');
    const alertLog = db.instance.getAlertLog();
    const tailMatch = subcmd.match(/-TAIL\s+(\d+)/);
    const entries = tailMatch ? alertLog.slice(-parseInt(tailMatch[1], 10)) : alertLog;
    if (entries.length === 0) {
      addLine('No alert log entries.');
    } else {
      for (const line of entries) addLine(line);
    }
  } else if (subcmd.includes('SHOW INCIDENT')) {
    addLine(`ADR Home = ${ORACLE_CONFIG.DIAG_HOME}:`);
    addLine('');
    addLine('0 incidents found.');
  } else {
    addLine(`DIA-48415: Syntax error found in string [${args.join(' ')}]`);
  }
}

/**
 * Handle `tnsping <service>` — Oracle TNS connectivity test.
 */
export function handleTnsping(
  device: HostCapableDevice,
  args: string[],
  addLine: OutputFn,
): void {
  initOracleFilesystem(device);
  const deviceId = device.getId();
  const db = getOracleDatabase(deviceId);
  const serviceName = args[0] || '';

  addLine('');
  addLine(`${ORACLE_BANNER.TNSPING_HEADER} on ${hostBannerDate(db.instance.hostClock())}`);
  addLine('');
  addLine(ORACLE_BANNER.COPYRIGHT);
  addLine('');
  addLine('Used parameter files:');
  addLine(`${ORACLE_CONFIG.HOME}/network/admin/sqlnet.ora`);
  addLine('');

  if (!serviceName) {
    addLine(TNS_ERRORS.TNS_03505);
    return;
  }

  // Real client-side resolution: tnsnames.ora alias or EZConnect,
  // local or across the simulated network. A bare SID name is also
  // accepted for the local instance (historical convenience).
  const upper = serviceName.toUpperCase();
  const localShortcut =
    upper === db.getSid().toUpperCase() || upper === db.getServiceName().toUpperCase();
  const desc = parseConnectIdentifier(device, serviceName)
    ?? (localShortcut || upper === 'LOCALHOST'
      ? { host: 'localhost', port: ORACLE_CONFIG.PORT, service: db.getServiceName() }
      : null);
  if (!desc) {
    addLine(TNS_ERRORS.TNS_03505);
    return;
  }

  const adapter = desc.alias || localShortcut || upper === 'LOCALHOST'
    ? 'Used TNSNAMES adapter to resolve the alias'
    : 'Used EZCONNECT adapter to resolve the alias';
  const connectDesc = `(DESCRIPTION = (ADDRESS = (PROTOCOL = ${desc.protocol === 'tcps' ? 'TCPS' : 'TCP'})(HOST = ${desc.host})(PORT = ${desc.port})) (CONNECT_DATA = (SERVER = DEDICATED) (SERVICE_NAME = ${desc.service})))`;
  addLine(adapter);
  addLine(`Attempting to contact ${connectDesc}`);

  // tnsping only checks that a listener answers at the endpoint — it
  // does NOT validate the service (real tnsping says OK even for an
  // unknown service, because it never sends a CONNECT_DATA probe).
  const clock = getDefaultScheduler();
  const sentAt = clock.now();
  const probe = resolveOracleConnectTarget(
    device, `${desc.protocol === 'tcps' ? 'tcps:' : ''}//${desc.host}:${desc.port}/${desc.service}`, getOracleDatabase);
  if (probe.ok === false && /ORA-28759|ORA-29024/.test(probe.error)) {
    addLine(probe.error);
  } else if (probe.ok === false && !/ORA-12514|ORA-12528/.test(probe.error)) {
    addLine(TNS_ERRORS.TNS_12541);
    addLine(` ${TNS_ERRORS.TNS_12560}`);
  } else {
    // Listener answered; service-level refusals (ORA-12514/12528) are
    // invisible to tnsping — it never sends a CONNECT_DATA probe.
    addLine(`OK (${Math.round(clock.now() - sentAt)} msec)`);
  }
}

/**
 * Handle `expdp` — Oracle Data Pump Export.
 *
 * Produces realistic output for common export modes:
 *   expdp user/pass SCHEMAS=HR DIRECTORY=DATA_PUMP_DIR DUMPFILE=hr.dmp LOGFILE=hr_exp.log
 *   expdp user/pass FULL=Y ...
 *   expdp user/pass TABLES=HR.EMPLOYEES ...
 */
function expandDumpSpec(spec: string, copies: number): string[] {
  return spec.split(',').map(name => name.trim()).filter(name => name.length > 0).flatMap(name => (
    name.includes('%U') ? Array.from({ length: copies }, (_, i) => name.replace('%U', String(i + 1).padStart(2, '0'))) : [name]
  ));
}

export function handleExpdp(
  device: HostCapableDevice,
  args: string[],
  addLine: OutputFn,
): void {
  initOracleFilesystem(device);
  const db = getOracleDatabase(device.getId());

  addLine('');
  addLine(`Export: Release ${ORACLE_CONFIG.VERSION}.0 - Production on ${hostBannerDate(db.instance.hostClock())}`);
  addLine(ORACLE_BANNER.COPYRIGHT);
  addLine('');

  if (args.length === 0) {
    addLine('Usage: expdp user/password[@connect_string] [keyword=value ...]');
    addLine('');
    addLine('Common keywords:');
    addLine('  SCHEMAS      - list of schemas to export');
    addLine('  TABLES       - list of tables to export');
    addLine('  FULL         - export entire database (Y/N)');
    addLine('  DIRECTORY    - directory object for dump/log files');
    addLine('  DUMPFILE     - name of dump file');
    addLine('  LOGFILE      - name of log file');
    addLine('  CONTENT      - ALL, DATA_ONLY, or METADATA_ONLY');
    addLine('  PARALLEL     - degree of parallelism');
    return;
  }

  // Parse keyword=value pairs
  const params = parseDataPumpParams(args);
  const jobUser = connectUserOf(args).toUpperCase();
  const dumpfile = params.get('DUMPFILE') || 'expdat.dmp';
  const logfile = params.get('LOGFILE') || 'export.log';
  const tables = params.get('TABLES')?.toUpperCase().split(',');
  const schemas = params.get('SCHEMAS')
    ? params.get('SCHEMAS')!.toUpperCase().split(',')
    : tables ? [...new Set(tables.map(t => t.includes('.') ? t.split('.')[0] : jobUser))] : [jobUser];
  const full = params.get('FULL')?.toUpperCase() === 'Y';

  const directory = (params.get('DIRECTORY') || 'DATA_PUMP_DIR').toUpperCase();
  const dir = db.catalog.getDirectory(directory);
  if (!dir) {
    addLine('ORA-39002: invalid operation');
    addLine('ORA-39070: Unable to open the log file.');
    addLine(`ORA-39087: directory name ${directory} is invalid`);
    return;
  }
  if (!db.canAccessDirectory(connectUserOf(args), directory, 'WRITE')) {
    addLine('ORA-39002: invalid operation');
    addLine('ORA-29289: directory access denied');
    return;
  }
  const parallel = Math.max(1, Number.parseInt(params.get('PARALLEL') ?? '1', 10) || 1);
  const dumpPaths = expandDumpSpec(dumpfile, parallel).map(name => joinDirectoryPath(dir.path, name));
  const dumpPath = dumpPaths[0];
  const logPath = joinDirectoryPath(dir.path, logfile);
  const existing = dumpPaths.find(path => device.readFileForEditor?.(path) != null);
  if (existing !== undefined && params.get('REUSE_DUMPFILES')?.toUpperCase() !== 'Y') {
    addLine('ORA-39001: invalid argument value');
    addLine('ORA-39000: bad dump file specification');
    addLine(`ORA-31641: unable to create dump file "${existing}"`);
    addLine('ORA-27038: created file already exists');
    return;
  }

  const jobName = `SYS_EXPORT_${full ? 'FULL' : tables ? 'TABLE' : 'SCHEMA'}_01`;
  addLine(`Connected to: Oracle Database ${ORACLE_CONFIG.VERSION} Enterprise Edition`);
  addLine(`Starting "${jobUser}"."${jobName}":`);
  addLine('');

  db.catalog.recordComponentAction(connectUserOf(args), 'Datapump', 'EXPORT', {
    dpTextParameters: `JOB_TYPE=${full ? 'FULL' : tables ? 'TABLE' : 'SCHEMA'};DUMPER DIRECTORY=${directory}`,
    dpBooleanParameters: `METADATA_ONLY=${params.get('CONTENT')?.toUpperCase() === 'METADATA_ONLY' ? 'Y' : 'N'}`,
  });
  const engine = new DataPumpEngine(db);
  const { dump, report } = engine.export({ schemas, tables, full, ...transferFilters(params) });
  for (const line of report.lines) addLine(line);

  addLine('');
  addLine(`Master table "${jobUser}"."${jobName}" successfully loaded/unloaded`);
  addLine('******************************************************************************');
  addLine(`Dump file set for ${jobUser}.${jobName} is:`);
  for (const path of dumpPaths) addLine(`  ${path}`);
  addLine(`Job "${jobUser}"."${jobName}" successfully completed at ${hostWallTime(db.instance.hostClock())}`);

  DataPumpEngine.split(dump, dumpPaths.length).forEach((part, index) => writeAsOracle(device, dumpPaths[index], JSON.stringify(part)));
  writeAsOracle(device, logPath, [
    `Export: Release ${ORACLE_CONFIG.VERSION}.0`,
    `Schemas: ${schemas.join(',')}`,
    ...report.lines,
    `Tables: ${report.tables}`,
    `Rows: ${report.rows}`,
    `Completed at ${hostWallIso(db.instance.hostClock())}`,
  ].join('\n'));
}

/**
 * Handle `impdp` — Oracle Data Pump Import.
 *
 * Produces realistic output for common import modes:
 *   impdp user/pass SCHEMAS=HR DIRECTORY=DATA_PUMP_DIR DUMPFILE=hr.dmp LOGFILE=hr_imp.log
 *   impdp user/pass TABLES=HR.EMPLOYEES ...
 *   impdp user/pass FULL=Y ...
 */
export function handleImpdp(
  device: HostCapableDevice,
  args: string[],
  addLine: OutputFn,
): void {
  initOracleFilesystem(device);
  const db = getOracleDatabase(device.getId());

  addLine('');
  addLine(`Import: Release ${ORACLE_CONFIG.VERSION}.0 - Production on ${hostBannerDate(db.instance.hostClock())}`);
  addLine(ORACLE_BANNER.COPYRIGHT);
  addLine('');

  if (args.length === 0) {
    addLine('Usage: impdp user/password[@connect_string] [keyword=value ...]');
    addLine('');
    addLine('Common keywords:');
    addLine('  SCHEMAS      - list of schemas to import');
    addLine('  TABLES       - list of tables to import');
    addLine('  FULL         - import entire dump file (Y/N)');
    addLine('  DIRECTORY    - directory object for dump/log files');
    addLine('  DUMPFILE     - name of dump file to read');
    addLine('  LOGFILE      - name of log file');
    addLine('  REMAP_SCHEMA - remap source schema to target (old:new)');
    addLine('  TABLE_EXISTS_ACTION - SKIP, APPEND, TRUNCATE, REPLACE');
    addLine('  CONTENT      - ALL, DATA_ONLY, or METADATA_ONLY');
    return;
  }

  const params = parseDataPumpParams(args);
  const jobUser = connectUserOf(args).toUpperCase();
  const schemas = params.get('SCHEMAS')?.toUpperCase().split(',');
  const dumpfile = params.get('DUMPFILE') || 'expdat.dmp';
  const logfile = params.get('LOGFILE') || 'import.log';
  const tables = params.get('TABLES')?.toUpperCase().split(',');
  const full = params.get('FULL')?.toUpperCase() === 'Y';
  const remap = params.get('REMAP_SCHEMA');
  const existsAction = (params.get('TABLE_EXISTS_ACTION')?.toUpperCase() ?? 'SKIP') as TableExistsAction;

  const directory = (params.get('DIRECTORY') || 'DATA_PUMP_DIR').toUpperCase();
  const dir = db.catalog.getDirectory(directory);
  if (!dir) {
    addLine('ORA-39002: invalid operation');
    addLine('ORA-39070: Unable to open the log file.');
    addLine(`ORA-39087: directory name ${directory} is invalid`);
    return;
  }
  if (!db.canAccessDirectory(connectUserOf(args), directory, 'READ')) {
    addLine('ORA-39002: invalid operation');
    addLine('ORA-29289: directory access denied');
    return;
  }
  const dumpPaths: string[] = [];
  for (const name of dumpfile.split(',').map(entry => entry.trim()).filter(entry => entry.length > 0)) {
    if (!name.includes('%U')) { dumpPaths.push(joinDirectoryPath(dir.path, name)); continue; }
    for (let i = 1; ; i++) {
      const path = joinDirectoryPath(dir.path, name.replace('%U', String(i).padStart(2, '0')));
      if (device.readFileForEditor?.(path) == null) {
        if (i === 1) dumpPaths.push(path);
        break;
      }
      dumpPaths.push(path);
    }
  }
  const dumpPath = dumpPaths[0];
  const parts: DumpPart[] = [];
  for (const path of dumpPaths) {
    const content = device.readFileForEditor?.(path);
    if (!content) {
      addLine(`ORA-39001: invalid argument value`);
      addLine(`ORA-39000: bad dump file specification`);
      addLine(`ORA-39143: dump file "${path}" not found`);
      return;
    }
    const parsed = DataPumpEngine.parse(content);
    if (!parsed) {
      addLine(`ORA-39000: bad dump file specification`);
      addLine(`ORA-39143: dump file "${path}" may be an original export dump file`);
      return;
    }
    parts.push(parsed);
  }
  const dump = DataPumpEngine.merge(parts);

  const importMode = tables ? 'TABLE' : schemas ? 'SCHEMA' : 'FULL';
  const jobName = `SYS_IMPORT_${importMode}_01`;
  addLine(`Connected to: Oracle Database ${ORACLE_CONFIG.VERSION} Enterprise Edition`);
  addLine(`Master table "${jobUser}"."${jobName}" successfully loaded/unloaded`);
  addLine(`Starting "${jobUser}"."${jobName}":`);
  addLine('');

  let remapOption: { from: string; to: string } | undefined;
  if (remap) {
    const [src, dst] = remap.split(':');
    if (src && dst) {
      remapOption = { from: src, to: dst };
      addLine(`Remapping schema "${src.toUpperCase()}" to "${dst.toUpperCase()}"`);
    }
  }

  db.catalog.recordComponentAction(connectUserOf(args), 'Datapump', 'IMPORT', {
    dpTextParameters: `JOB_TYPE=${importMode};TABLE EXISTS=${existsAction}`,
    dpBooleanParameters: 'METADATA_ONLY=N',
  });
  const engine = new DataPumpEngine(db);
  const report = engine.import(dump, {
    remapSchema: remapOption, tableExistsAction: existsAction, schemas, tables, ...transferFilters(params),
    createUsers: db.catalog.hasSystemPrivilege(jobUser, 'CREATE USER'),
  });
  for (const line of report.lines) addLine(line);

  addLine('');
  addLine(report.errors
    ? `Job "${jobUser}"."${jobName}" completed with ${report.errors} error(s) at ${hostWallTime(db.instance.hostClock())}`
    : `Job "${jobUser}"."${jobName}" successfully completed at ${hostWallTime(db.instance.hostClock())}`);

  const logPath = joinDirectoryPath(dir.path, logfile);
  writeAsOracle(device, logPath, [
    `Import: Release ${ORACLE_CONFIG.VERSION}.0`,
    ...report.lines,
    `Tables: ${report.tables}`,
    `Rows: ${report.rows}`,
    `Completed at ${hostWallIso(db.instance.hostClock())}`,
  ].join('\n'));
}

function transferFilters(params: Map<string, string>): {
  content: 'ALL' | 'DATA_ONLY' | 'METADATA_ONLY'; includeTable: ReturnType<typeof parseNameFilter>; excludeTable: ReturnType<typeof parseNameFilter>; query: ReturnType<typeof parseTableQuery>;
} {
  const content = (params.get('CONTENT') ?? 'ALL').toUpperCase();
  return {
    content: content === 'DATA_ONLY' || content === 'METADATA_ONLY' ? content : 'ALL',
    includeTable: parseNameFilter(params.get('INCLUDE'), 'TABLE'),
    excludeTable: parseNameFilter(params.get('EXCLUDE'), 'TABLE'),
    query: parseTableQuery(params.get('QUERY')),
  };
}

function writeAsOracle(device: HostCapableDevice, path: string, content: string): void {
  const owner = device as { writeFileAsOracle?: (path: string, content: string) => boolean };
  if (!owner.writeFileAsOracle?.(path, content)) device.writeFileFromEditor?.(path, content);
}

/** Parse Data Pump keyword=value pairs from args. */
function parseDataPumpParams(args: string[]): Map<string, string> {
  const params = new Map<string, string>();
  for (const arg of args) {
    const eqIdx = arg.indexOf('=');
    if (eqIdx > 0) {
      params.set(arg.substring(0, eqIdx).toUpperCase(), arg.substring(eqIdx + 1));
    }
  }
  return params;
}

export function handleSqlldr(
  device: HostCapableDevice,
  args: string[],
  addLine: OutputFn,
): number {
  initOracleFilesystem(device);
  const db = getOracleDatabase(device.getId());
  const loader = new SqlLoader(db, {
    read: path => device.readFileForEditor?.(path) ?? null,
    write: (path, content) => { device.writeFileFromEditor?.(path, content); },
  });
  const outcome = loader.run(args);
  for (const line of outcome.lines) addLine(line);
  return outcome.exitCode;
}

function joinDirectoryPath(base: string, file: string): string {
  return `${base.replace(/\/+$/, '')}/${file}`;
}

function connectUserOf(args: string[]): string {
  const first = args[0];
  if (first && !first.includes('=') && first.includes('/')) {
    return first.split('/')[0].split('@')[0].toUpperCase();
  }
  return 'SYS';
}

