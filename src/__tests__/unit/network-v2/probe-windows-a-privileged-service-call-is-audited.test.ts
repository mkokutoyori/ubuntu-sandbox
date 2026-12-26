/*
 * Probe: event 4673 is written by the use of a privilege, in the subcategory the privilege belongs to.
 *
 * Authority: learn.microsoft.com, event-4673 (fields ObjectServer, Service, PrivilegeList, ProcessId, ProcessName; success and
 * failure; SeSystemtimePrivilege given as an example; the two tables that share the privileges out between Audit Sensitive and
 * Audit Non Sensitive Privilege Use; « Win32 SystemShutdown module » among the subsystems) and audit-non-sensitive-privilege-use
 * (nothing is audited by default; failure auditing of SeShutdownPrivilege recommended). The page calls the service name
 * optional and gives none for these two calls, so it is rendered « - ». Task 13057 follows the order of the subcategories
 * (Sensitive Privilege Use is 13056 in the example of the page).
 *
 * Measured before the change: no code path wrote 4673 any more, whatever the audit policy. Discrimination (deduced
 * from these measurements, not rerun on the base): 5 of 6 cases fall; the WITNESS passes either way (nothing is written while the subcategory is off). `Set-Date -Adjust` took only a TimeSpan object, where
 * the Set-Date page writes `Set-Date -Adjust -0:10:0`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let pc: WindowsPC;
let ps: (line: string) => Promise<string>;

const audit = (subcategory: string, outcome: 'success' | 'failure') =>
  pc.executeCmdCommand(`auditpol /set /subcategory:"${subcategory}" /${outcome}:enable`);

const calls = () => (pc.eventLog.getEntriesStructured('Security', { newest: 100 }) ?? []).filter((entry) => entry.eventId === 4673);

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  pc = new WindowsPC('windows-pc', 'WIN-PRIV', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async (line) => (await shell.processLine(line)).output.join('\n');
});

describe('a privileged service call', () => {
  it('WITNESS: leaves no trace while the subcategory is not audited', async () => {
    await audit('Sensitive Privilege Use', 'success');
    await ps('Set-Date -Adjust 0:1:0');
    expect(calls()).toEqual([]);
  });

  it('names the privilege, the account and the program that changed the time', async () => {
    await audit('Non Sensitive Privilege Use', 'success');
    await ps('Set-Date -Adjust 0:1:0');
    expect(calls()).toHaveLength(1);
    expect(calls()[0]).toMatchObject({
      entryType: 'SuccessAudit',
      data: { SubjectUserName: 'Administrator', ObjectServer: 'Security', Service: '-', PrivilegeList: 'SeSystemtimePrivilege', ProcessName: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe' },
    });
  });

  it('Set-Date -Adjust converts the text of its documentation to a time span', async () => {
    const before = pc.simulatedDate().getTime();
    await ps('Set-Date -Adjust -0:10:0');
    expect(Math.round((pc.simulatedDate().getTime() - before) / 60_000)).toBe(-10);
    expect(await ps('Set-Date -Adjust demain')).toContain('Cannot convert value "demain" to type "System.TimeSpan".');
  });

  it('is filed under the subcategory of its privilege', async () => {
    await audit('Non Sensitive Privilege Use', 'success');
    await pc.executeCmdCommand('time 10:00');
    expect((await ps('(Get-WinEvent -FilterHashtable @{LogName="Security"; Id=4673}).TaskDisplayName')).trim()).toBe('Non Sensitive Privilege Use');
  });

  it('is a failure when the account does not hold the privilege', async () => {
    await audit('Non Sensitive Privilege Use', 'failure');
    await pc.executeCmdCommand('net user marie Une-lampe-1 /add');
    pc.setCurrentUser('marie');
    expect(await pc.executeCmdCommand('time 10:00')).toContain('A required privilege is not held by the client.');
    expect(calls().map((entry) => [entry.entryType, entry.data?.SubjectUserName, entry.data?.PrivilegeList])).toEqual([['FailureAudit', 'marie', 'SeSystemtimePrivilege']]);
  });

  it('comes from the shutdown module when the computer is shut down', async () => {
    await audit('Non Sensitive Privilege Use', 'success');
    await pc.executeCmdCommand('shutdown /r /t 60');
    expect(calls()[0]?.data).toMatchObject({ ObjectServer: 'Win32 SystemShutdown module', PrivilegeList: 'SeShutdownPrivilege', ProcessName: 'C:\\Windows\\system32\\shutdown.exe' });
  });
});
