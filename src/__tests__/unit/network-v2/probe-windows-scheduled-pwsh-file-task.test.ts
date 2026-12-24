/*
 * Probe: a scheduled task whose action is `pwsh.exe -ExecutionPolicy Bypass -File <script>` runs the script at its
 * trigger time, in its own process, under the principal given to Register-ScheduledTask -User.
 *
 * Authority: the Task Scheduler event manifest (nasbench/EVTX-ETW-Resources, ETWProvidersCSVs/Internal,
 * Microsoft-Windows-TaskScheduler.csv, Windows 11 24H2): 100/102 "... task for user '{UserContext}'.", 129 "Created Task
 * Process": "Task Scheduler launch task '{TaskName}' ; instance '{Path}'  with process ID {ProcessID}." — {Path} is the
 * image of the process, not the command line. PowerShell v7.6.0: CommandLineParameterParser.cs (-ExecutionPolicy sets the
 * Process scope of the new process, -File runs the script), the new process has its own $PID, and $PSCommandPath /
 * $PSScriptRoot are the script's path and folder (about_Automatic_Variables, official_docs PowerShell 7.6). A one-time
 * trigger fires at its StartBoundary, not at the next look the service takes.
 *
 * Measured before the change: a `pwsh.exe -File` action never ran its script (no out.txt), 100/102 named the interactive
 * user instead of the principal, 129 wrote the whole command line as {Path}, and event properties were bare values without
 * .Value. Discrimination (git stash push -u of everything but this probe): 6 of 8 cases fall. Two pass either way: the
 * manual run that writes 110 is the WITNESS that the scheduler and its log work in the lab; the Restricted machine that
 * does not run a script without -ExecutionPolicy is a NON-REGRESSION, since on the base no -File script ran at all.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let pc: WindowsPC;
let ps: (line: string) => Promise<string>;

const SCRIPT = '"pid=$PID path=$PSCommandPath root=$PSScriptRoot at=$((Get-Date).ToString(\'HH:mm:ss\'))" | Out-File C:\\Scripts\\out.txt';
const LOG = 'Microsoft-Windows-TaskScheduler/Operational';

async function register(argument: string): Promise<string> {
  await ps('New-Item -ItemType Directory C:\\Scripts -Force | Out-Null');
  await ps(`Set-Content C:\\Scripts\\t.ps1 -Value '${SCRIPT.replace(/'/g, "''")}'`);
  await ps(`$a = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument '${argument}'`);
  const at = (await ps("$at = (Get-Date).AddMinutes(25); $at.ToString('HH:mm:ss')")).trim();
  await ps('$t = New-ScheduledTaskTrigger -Once -At $at');
  await ps('Register-ScheduledTask -TaskName Fwd -Action $a -Trigger $t -User SYSTEM -RunLevel Highest | Out-Null');
  return at;
}

const messageOf = async (id: number): Promise<string> =>
  (await ps(`Get-WinEvent -FilterHashtable @{LogName='${LOG}'; Id=${id}} -MaxEvents 1 | ForEach-Object { $_.Message }`)).trim();

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  pc = new WindowsPC('windows-pc', 'WIN-TASK', 0, 0);
  pc.powerOn();
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n');
});

describe('a scheduled pwsh -File action', () => {
  it('runs the script at the trigger time, not at the end of the clock move', async () => {
    const at = await register('-ExecutionPolicy Bypass -File C:\\Scripts\\t.ps1');
    pc.advanceTime(2 * 3_600_000);
    expect(await ps('Get-Content C:\\Scripts\\out.txt')).toMatch(new RegExp(` at=${at}$`));
  });

  it('gives the script the path variables of a script file', async () => {
    await register('-ExecutionPolicy Bypass -File C:\\Scripts\\t.ps1');
    pc.advanceTime(2 * 3_600_000);
    expect(await ps('Get-Content C:\\Scripts\\out.txt')).toContain(' path=C:\\Scripts\\t.ps1 root=C:\\Scripts ');
  });

  it("runs in its own process: the script's $PID is the process ID of event 129", async () => {
    await register('-ExecutionPolicy Bypass -File C:\\Scripts\\t.ps1');
    pc.advanceTime(2 * 3_600_000);
    const pid = /^pid=(\d+) /.exec(await ps('Get-Content C:\\Scripts\\out.txt'))?.[1];
    expect(pid).toBeDefined();
    expect(pid).not.toBe('1234');
    expect(await messageOf(129)).toBe(`Task Scheduler launch task "\\Fwd" ; instance "pwsh.exe"  with process ID ${pid}.`);
  });

  it('reads the fields of event 129 through Properties[n].Value', async () => {
    await register('-ExecutionPolicy Bypass -File C:\\Scripts\\t.ps1');
    pc.advanceTime(2 * 3_600_000);
    const values = (await ps(`(Get-WinEvent -FilterHashtable @{LogName='${LOG}'; Id=129} -MaxEvents 1).Properties | ForEach-Object { $_.Value }`)).split('\n');
    expect(values.slice(0, 2)).toEqual(['\\Fwd', 'pwsh.exe']);
    expect(values[2]).toMatch(/^\d+$/);
  });

  it('names the principal of -User in events 100 and 102', async () => {
    await register('-ExecutionPolicy Bypass -File C:\\Scripts\\t.ps1');
    pc.advanceTime(2 * 3_600_000);
    expect(await messageOf(100)).toMatch(/ task for user "NT AUTHORITY\\SYSTEM"\.$/);
    expect(await messageOf(102)).toMatch(/ task for user "NT AUTHORITY\\SYSTEM"\.$/);
  });

  it('honours the machine policy when the action does not pass -ExecutionPolicy', async () => {
    await ps('Set-ExecutionPolicy Restricted');
    await register('-File C:\\Scripts\\t.ps1');
    pc.advanceTime(2 * 3_600_000);
    expect((await ps('Test-Path C:\\Scripts\\out.txt')).trim()).toBe('False');
  });

  it('a run started by hand logs 110 (witness)', async () => {
    await register('-ExecutionPolicy Bypass -File C:\\Scripts\\t.ps1');
    await ps('Start-ScheduledTask -TaskName Fwd');
    expect(await messageOf(110)).toContain('instance of task "\\Fwd"');
  });

  it('a run started by hand also gives the script its own process', async () => {
    await register('-ExecutionPolicy Bypass -File C:\\Scripts\\t.ps1');
    await ps('Start-ScheduledTask -TaskName Fwd');
    const pid = /^pid=(\d+) /.exec(await ps('Get-Content C:\\Scripts\\out.txt'))?.[1];
    expect(pid).toBeDefined();
    expect(pid).not.toBe('1234');
  });
});
