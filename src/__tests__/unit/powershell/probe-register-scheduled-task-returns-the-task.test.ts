/*
 * Probe: Register-ScheduledTask returns the task it registered, the object Get-ScheduledTask returns for it.
 *
 * Authority: the ScheduledTasks module reference (learn.microsoft.com, windowsserver2025-ps, updated 2025-05-14): the
 * Outputs section of Register-ScheduledTask lists CimInstance, linked to the MSFT_ScheduledTask class, the very type the
 * Outputs section of Get-ScheduledTask lists. One object means one rendering: the registered task prints as
 * Get-ScheduledTask prints it, and pipes to Get-ScheduledTaskInfo like it.
 *
 * Measured before the change: Register-ScheduledTask returned the string `\Alpha`, so `$t.TaskName` was empty and
 * `Register-ScheduledTask ... | Get-ScheduledTaskInfo` failed for want of a task. Discrimination (git stash of everything
 * but this probe): 4 of 5 cases fall. One passes either way: Get-ScheduledTask lists the task (WITNESS that the
 * registration itself took place).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let ps: (line: string) => Promise<string>;
const REGISTER = 'Register-ScheduledTask -TaskName Alpha -Action $a -Trigger $t';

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
});

describe('Register-ScheduledTask returns the registered task', () => {
  it('lists the registered task (witness)', async () => {
    await ps(`${REGISTER} | Out-Null`);
    expect(await ps('(Get-ScheduledTask -TaskName Alpha).TaskName')).toBe('Alpha');
  });

  it('returns an object whose TaskName is the task', async () => {
    await ps(`$task = ${REGISTER}`);
    expect(await ps('$task.TaskName')).toBe('Alpha');
    expect(await ps('$task.State')).toBe('Ready');
  });

  it('prints the task as Get-ScheduledTask prints it', async () => {
    const registered = await ps(REGISTER);
    expect(registered.trim()).toBe((await ps('Get-ScheduledTask -TaskName Alpha')).trim());
  });

  it('prints a table naming the path, the name and the state', async () => {
    expect(await ps(REGISTER)).toMatch(/^TaskPath +TaskName +State\s*\n-+ +-+ +-+\s*\n\\ +Alpha +Ready\s*$/m);
  });

  it('pipes the task to Get-ScheduledTaskInfo', async () => {
    expect(await ps(`${REGISTER} | Get-ScheduledTaskInfo`)).toMatch(/^TaskName\s+: Alpha$/m);
  });
});
