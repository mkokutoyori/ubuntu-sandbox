/*
 * Probe: an interactive PowerShell session is a pwsh.exe process of the machine, and $PID is its identifier.
 *
 * Authority: PowerShell v7.6.0, the automatic variable $PID ("the process identifier of the process that is hosting
 * the current PowerShell session", about_Automatic_Variables), and the transcript header's `Process ID:` line filled
 * from the hosting process. A session started from the console's cmd.exe is that cmd.exe's child, runs in the
 * console session under the logged-on account, and ends with the `exit` that closes it. Get-Process -IncludeUserName
 * prints the owner as DOMAIN\user, the form `tasklist /v` already printed (one resolver serves both now). With process
 * creation audited, the session's 4688 names that account in SubjectDomainName and SubjectUserName.
 *
 * Measured before the change: $PID was the constant 1234 in every session, no process carried it
 * (`Get-Process -Id $PID` answered "Cannot find a process with the process identifier 1234."), the transcript header
 * printed 1234, -IncludeUserName printed the placeholder `{USER}` for explorer.exe and cmd.exe, and opening a session
 * logged no 4688 at all. A first version of the change spawned the session under that placeholder and its 4688 read
 * `SubjectUserName={USER}` with an empty domain; the 4688 case pins the account.
 * Discrimination (git stash of everything but this probe): 7 of 10 cases fall. Three pass either way: $PID is a number
 * (WITNESS that the variable is read), `tasklist /v` names explorer.exe's owner (NON-REGRESSION of the resolver
 * shared with Get-Process), and the transcript header agrees with $PID (STRUCTURAL: both were the same constant
 * before, both read the session's process now).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let pc: WindowsPC;
let shell: PowerShellSubShell;
const run = async (session: PowerShellSubShell, line: string): Promise<string> =>
  (await session.processLine(line)).output.join('\n');
const ps = (line: string): Promise<string> => run(shell, line);

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  pc = new WindowsPC('windows-pc', 'WIN-PROBE', 0, 0);
  pc.setCurrentUser('Administrator');
  shell = PowerShellSubShell.create(pc).subShell;
});

describe('the interactive session is a pwsh.exe process', () => {
  it('reads $PID as a number (witness)', async () => {
    expect(await ps('$PID')).toMatch(/^\d+$/);
  });

  it('names its owner in tasklist /v (non-regression)', async () => {
    expect(await pc.executeCmdCommand('tasklist /v /fi "imagename eq explorer.exe"')).toContain('WIN-PROBE\\Administrator');
  });

  it('finds pwsh under $PID', async () => {
    expect(await ps('(Get-Process -Id $PID).ProcessName')).toBe('pwsh');
  });

  it('is the child of the console cmd.exe', async () => {
    const parent = await ps('(Get-CimInstance Win32_Process -Filter "ProcessId=$PID").ParentProcessId');
    expect(await ps(`(Get-Process -Id ${parent}).ProcessName`)).toBe('cmd');
  });

  it('runs under the logged-on account', async () => {
    expect(await ps('(Get-Process -Id $PID -IncludeUserName).UserName')).toBe('WIN-PROBE\\Administrator');
  });

  it('gives explorer.exe its account rather than a placeholder', async () => {
    expect(await ps('(Get-Process explorer -IncludeUserName).UserName')).toBe('WIN-PROBE\\Administrator');
  });

  it('gives a second session its own process', async () => {
    const second = PowerShellSubShell.create(pc).subShell;
    const first = await ps('$PID');
    const other = await run(second, '$PID');
    expect(other).not.toBe(first);
    expect(await ps(`(Get-Process -Id ${other}).ProcessName`)).toBe('pwsh');
  });

  it('ends the process with exit', async () => {
    const second = PowerShellSubShell.create(pc).subShell;
    const other = await run(second, '$PID');
    expect(await ps(`(Get-Process -Id ${other}).ProcessName`)).toBe('pwsh');
    await second.processLine('exit');
    expect(await ps(`Get-Process -Id ${other}`)).toContain(`Cannot find a process with the process identifier ${other}.`);
  });

  it('logs its 4688 under the account that opened it', async () => {
    await pc.executeCmdCommand('auditpol /set /subcategory:"Process Creation" /success:enable');
    const second = PowerShellSubShell.create(pc).subShell;
    const pid = Number(await run(second, '$PID'));
    const created = (pc.eventLog.getEntriesStructured('Security', { newest: 50 }) ?? [])
      .find((entry) => entry.eventId === 4688 && entry.data?.NewProcessId === `0x${pid.toString(16)}`);
    expect(created?.data).toMatchObject({ NewProcessName: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', SubjectDomainName: 'WIN-PROBE', SubjectUserName: 'Administrator' });
  });

  it('writes $PID in the transcript header', async () => {
    await ps('Start-Transcript -Path C:\\Users\\Public\\t.txt');
    await ps('Stop-Transcript');
    expect(await ps('Get-Content C:\\Users\\Public\\t.txt -Raw')).toContain(`Process ID: ${await ps('$PID')}\n`);
  });
});
