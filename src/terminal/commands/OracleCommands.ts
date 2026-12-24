/**
 * OracleCommands — Single-shot Oracle CLI tool handlers.
 *
 * Extracts lsnrctl and tnsping logic from LinuxTerminalSession
 * so the session class doesn't need to know about Oracle internals.
 */

import type { HostCapableDevice } from '@/network';
import { runListenerControl, type NetUtilityRun } from './ListenerControlUtility';
import { runTnsping } from './tnsping';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { runAdrci } from './adrci';
import { ORACLE_CONFIG, ORACLE_BANNER } from '@/database/oracle/OracleConfig';
import type { DataPumpTool } from '@/database/oracle/datapump/DataPumpParameters';
import { runDataPump } from './dataPump';

/** Callback to append a line to the terminal. */
type OutputFn = (text: string, type?: string) => void;

function printRun({ output }: NetUtilityRun, addLine: OutputFn): void {
  for (const line of output.replace(/\n$/, '').split('\n')) addLine(line);
}

export function handleLsnrctl(device: HostCapableDevice, args: string[], addLine: OutputFn, session?: LinuxShellSession): void {
  printRun(runListenerControl(device, args, undefined, session), addLine);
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

export function handleAdrci(device: HostCapableDevice, args: string[], addLine: OutputFn): void {
  for (const line of runAdrci(device, args, '').lines) addLine(line);
}

export function handleTnsping(device: HostCapableDevice, args: string[], addLine: OutputFn, session?: LinuxShellSession): void {
  printRun(runTnsping(device, args, session), addLine);
}

export function handleExpdp(device: HostCapableDevice, args: string[], addLine: OutputFn): number {
  return printDataPump('expdp', device, args, addLine);
}

export function handleImpdp(device: HostCapableDevice, args: string[], addLine: OutputFn): number {
  return printDataPump('impdp', device, args, addLine);
}

function printDataPump(tool: DataPumpTool, device: HostCapableDevice, args: string[], addLine: OutputFn): number {
  const run = runDataPump(tool, device, args);
  for (const line of run.interleaved.replace(/\n$/, '').split('\n')) addLine(line);
  return run.exitCode;
}

