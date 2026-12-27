import type { HostCapableDevice } from '@/network';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { ORACLE_BANNER, ORACLE_ERRORS, TNS_ERRORS } from '@/database/oracle/OracleConfig';
import { withoutNetMessageFile } from '@/database/oracle/client/MissingMessageFile';
import { netParameter, onOneLine } from '@/network/oracle-net/NetParameterFile';
import { getDefaultScheduler } from '@/events/Scheduler';
import { PathClock } from '@/network/core/time/PathClock';
import { initOracleFilesystem } from './database';
import { netUtilityDate, type NetUtilityRun } from './ListenerControlUtility';
import {
  directHostTarget, namingMethods, netAdministrationFile, parseConnectIdentifier, pingOracleListener, readsNetMessageFile, type ResolvedTarget,
} from './oracleNet';

function isWindows(device: HostCapableDevice): boolean {
  return device.getType().startsWith('windows');
}

function resolveTarget(device: HostCapableDevice, identifier: string, session?: LinuxShellSession): ResolvedTarget | null {
  if (identifier.startsWith('(')) {
    const descriptor = parseConnectIdentifier(device, identifier);
    return descriptor === null ? null : { descriptor, heading: [], text: identifier };
  }
  const methods = namingMethods(netAdministrationFile(device, 'sqlnet.ora', session)?.content ?? null);
  const names = netAdministrationFile(device, 'tnsnames.ora', session)?.content ?? '';
  const entry = methods.includes('TNSNAMES') ? netParameter(names, identifier) : undefined;
  const aliased = entry === undefined ? null : parseConnectIdentifier(device, entry.value);
  if (aliased !== null && entry !== undefined) {
    return { descriptor: aliased, heading: ['', 'Used TNSNAMES adapter to resolve the alias'], text: onOneLine(entry.value) };
  }
  return directHostTarget(device, identifier, methods);
}

const elapsedClock = (): number => getDefaultScheduler().now() + PathClock.horizon();

export function runTnsping(device: HostCapableDevice, args: readonly string[], session?: LinuxShellSession): NetUtilityRun {
  initOracleFilesystem(device);
  const header = isWindows(device) ? ORACLE_BANNER.TNSPING_WINDOWS_HEADER : ORACLE_BANNER.TNSPING_HEADER;
  const banner = ['', `${header} on ${netUtilityDate(device)}`, '', ORACLE_BANNER.TNSPING_COPYRIGHT, '', ''].join('\n');
  const lines: string[] = [];
  const finish = (exitCode: number): NetUtilityRun => {
    const body = `${lines.join('\n')}\n`;
    return { output: `${banner}${readsNetMessageFile(device, session) ? body : withoutNetMessageFile(body)}`, exitCode };
  };
  const [identifier, count] = args;
  if (identifier === undefined) {
    lines.push(TNS_ERRORS.TNS_03502);
    return finish(1);
  }
  if (!identifier.startsWith('(')) {
    const sqlnet = netAdministrationFile(device, 'sqlnet.ora', session);
    lines.push('Used parameter files:', ...(sqlnet === null ? [] : [sqlnet.path]), '');
  }
  const target = resolveTarget(device, identifier, session);
  if (target === null) {
    lines.push(TNS_ERRORS.TNS_03505);
    return finish(1);
  }
  lines.push(...target.heading, `Attempting to contact ${target.text}`);
  const { host, port, protocol } = target.descriptor;
  for (let attempt = 0; attempt < Math.max(1, Number.parseInt(count ?? '1', 10) || 1); attempt++) {
    const sentAt = elapsedClock();
    const failure = pingOracleListener(device, host, port, protocol);
    if (failure !== null) {
      lines.push(tnspingFailure(failure));
      return finish(1);
    }
    lines.push(`OK (${Math.round((elapsedClock() - sentAt) / 10) * 10} msec)`);
  }
  return finish(0);
}

function tnspingFailure(failure: string): string {
  if (failure === ORACLE_ERRORS.ORA_12547) return TNS_ERRORS.TNS_12547;
  if (failure === ORACLE_ERRORS.ORA_12170) return TNS_ERRORS.TNS_12535;
  return /ORA-28759|ORA-29024/.test(failure) ? failure : TNS_ERRORS.TNS_12541;
}
