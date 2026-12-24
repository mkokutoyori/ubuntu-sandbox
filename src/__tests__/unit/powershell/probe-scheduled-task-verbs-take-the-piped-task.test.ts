/*
 * Probe: Get-ScheduledTaskInfo, Start-, Stop-, Enable- and Disable-ScheduledTask take the tasks Get-ScheduledTask pipes to
 * them, one result per task, and a call without any task names the missing mandatory parameter.
 *
 * Authority: the ScheduledTasks module reference (learn.microsoft.com, windowsserver2025-ps, updated 2025-05-14): each of
 * the five cmdlets has an "Object" parameter set whose `-InputObject <CimInstance>` is mandatory and takes its value from
 * the pipeline, beside the set of `-TaskName` (mandatory, position 0) and `-TaskPath`. Example 2 of Get-ScheduledTaskInfo
 * is `Get-ScheduledTask -TaskPath "\Sample\" | Get-ScheduledTaskInfo`. The refusal with no task is the binder's
 * MissingMandatoryParameter text (ParameterBindingMessages.ts).
 *
 * Measured before the change: every piped form answered `Get-ScheduledTaskInfo requires -TaskName` (a text of the
 * simulator), the verbs acted on one task at most, and `-InputObject` was not a parameter. Discrimination (git stash of
 * everything but this probe): 7 of 9 cases fall. Two pass either way: `-TaskName Alpha` (WITNESS that the task exists
 * and is read) and the refusal for an unknown name (NON-REGRESSION).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let ps: (line: string) => Promise<string>;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  const pc = new WindowsPC('windows-server', 'WIN-TASKS', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n');
  await ps("$a = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument '/c echo hi'");
  await ps('$t = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(30)');
  await ps('Register-ScheduledTask -TaskName Alpha -Action $a -Trigger $t | Out-Null');
  await ps('Register-ScheduledTask -TaskName Beta -Action $a -Trigger $t | Out-Null');
});

const infoOf = (out: string, name: string): boolean => new RegExp(`^TaskName\\s+: ${name}$`, 'm').test(out);

describe('the scheduled task verbs take the piped task', () => {
  it('reads a task named by -TaskName (witness)', async () => {
    expect(infoOf(await ps('Get-ScheduledTaskInfo -TaskName Alpha'), 'Alpha')).toBe(true);
  });

  it('refuses an unknown name (non-regression)', async () => {
    expect(await ps('Get-ScheduledTaskInfo -TaskName Nope'))
      .toContain("No MSFT_ScheduledTask objects found with property 'TaskName' equal to 'Nope'.");
  });

  it('Get-ScheduledTaskInfo reads the task piped to it', async () => {
    const out = await ps('Get-ScheduledTask -TaskName Alpha | Get-ScheduledTaskInfo');
    expect(infoOf(out, 'Alpha')).toBe(true);
    expect(infoOf(out, 'Beta')).toBe(false);
  });

  it('Get-ScheduledTaskInfo answers once per piped task', async () => {
    const out = await ps('Get-ScheduledTask | Get-ScheduledTaskInfo');
    expect(infoOf(out, 'Alpha') && infoOf(out, 'Beta')).toBe(true);
  });

  it('Get-ScheduledTaskInfo takes -InputObject', async () => {
    expect(infoOf(await ps('Get-ScheduledTaskInfo -InputObject (Get-ScheduledTask -TaskName Beta)'), 'Beta')).toBe(true);
  });

  it('Disable-ScheduledTask disables the piped task and only it', async () => {
    await ps('Get-ScheduledTask -TaskName Beta | Disable-ScheduledTask');
    expect(await ps('(Get-ScheduledTask -TaskName Beta).State')).toBe('Disabled');
    expect(await ps('(Get-ScheduledTask -TaskName Alpha).State')).toBe('Ready');
  });

  it('Enable-ScheduledTask enables every piped task', async () => {
    await ps('Disable-ScheduledTask -TaskName Alpha');
    await ps('Disable-ScheduledTask -TaskName Beta');
    expect(await ps('(Get-ScheduledTask -TaskName Beta).State')).toBe('Disabled');
    await ps('Get-ScheduledTask | Enable-ScheduledTask');
    expect(await ps('(Get-ScheduledTask -TaskName Alpha).State')).toBe('Ready');
    expect(await ps('(Get-ScheduledTask -TaskName Beta).State')).toBe('Ready');
  });

  it('Start-ScheduledTask runs the piped task', async () => {
    await ps('Get-ScheduledTask -TaskName Alpha | Start-ScheduledTask');
    expect(await ps('(Get-ScheduledTaskInfo -TaskName Alpha).LastTaskResult')).toBe('0');
    expect(await ps('(Get-ScheduledTaskInfo -TaskName Beta).LastTaskResult')).toBe('267011');
  });

  it('names the missing mandatory parameter when no task is given', async () => {
    expect(await ps('Get-ScheduledTaskInfo'))
      .toBe('Get-ScheduledTaskInfo: Cannot process command because of one or more missing mandatory parameters: TaskName.');
  });
});
