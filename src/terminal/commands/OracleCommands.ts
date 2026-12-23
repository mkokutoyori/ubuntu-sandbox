/**
 * OracleCommands — Single-shot Oracle CLI tool handlers.
 *
 * Extracts lsnrctl and tnsping logic from LinuxTerminalSession
 * so the session class doesn't need to know about Oracle internals.
 */

import { SqlLoader } from '@/database/oracle/sqlloader/SqlLoader';
import { hostBannerDate } from '@/database/oracle/time/OracleHostClock';

import type { HostCapableDevice } from '@/network';
import { getOracleDatabase, initOracleFilesystem } from './database';
import { parseConnectIdentifier, resolveOracleConnectTarget } from './oracleNet';
import { runAdrci } from './adrci';
import { listenerDiagnosticHome, ORACLE_CONFIG, ORACLE_BANNER, TNS_ERRORS } from '@/database/oracle/OracleConfig';
import type { DataPumpTool } from '@/database/oracle/datapump/DataPumpParameters';
import { runDataPump } from './dataPump';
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
        addLine(`Log messages written to ${listenerDiagnosticHome(hostname)}/alert/log.xml`);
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
      const adrDirectory = `${listenerDiagnosticHome(hostname)}/alert`;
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

export function handleAdrci(device: HostCapableDevice, args: string[], addLine: OutputFn): void {
  for (const line of runAdrci(device, args, '').lines) addLine(line);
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

export function handleExpdp(device: HostCapableDevice, args: string[], addLine: OutputFn): number {
  return printDataPump('expdp', device, args, addLine);
}

export function handleImpdp(device: HostCapableDevice, args: string[], addLine: OutputFn): number {
  return printDataPump('impdp', device, args, addLine);
}

function printDataPump(tool: DataPumpTool, device: HostCapableDevice, args: string[], addLine: OutputFn): number {
  const run = runDataPump(tool, device, args);
  for (const line of run.lines) addLine(line);
  return run.exitCode;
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

