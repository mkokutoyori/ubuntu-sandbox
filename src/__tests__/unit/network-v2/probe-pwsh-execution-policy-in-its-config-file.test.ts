/*
 * Probe: PowerShell 7 keeps its execution policy in powershell.config.json, and ships RemoteSigned in it.
 *
 * Authority: PowerShell v7.6.0. build.psm1 (Start-PSBuild) writes { "Microsoft.PowerShell:ExecutionPolicy": "RemoteSigned" }
 * into $PSHOME\powershell.config.json of every Windows package, client and server alike; SecuritySupport.cs
 * GetLocalPreferenceValue/SetLocalPreferenceValue read and write that file (LocalMachine: $PSHOME, CurrentUser:
 * Documents\PowerShell) through PSConfiguration.cs, never the ShellIds key of Windows PowerShell 5.1; the group policies are
 * read at Software\Policies\Microsoft\PowerShellCore (EnableScripts, ExecutionPolicy); ExecutionPolicyCommands.cs and
 * ExecutionPolicyCommands.resx carry the refusals, all terminating errors.
 *
 * Measured before the change: a workstation answered Restricted from no file at all, -List showed LocalMachine Undefined,
 * a change went to the 5.1 registry key, the PowerShellCore policy was ignored and a refusal slipped through catch.
 * Discrimination (this probe alone on the parent tree): 4 of 7 cases fall. Three pass either way:
 * the change read back (WITNESS), the empty file and EnableScripts 0 (Restricted was the base's constant for a workstation).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

const CONFIG = 'C:\\Program Files\\PowerShell\\7\\powershell.config.json';
const CORE_KEY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\PowerShellCore';

let pc: WindowsPC;

function shell(user: string): (line: string) => Promise<string> {
  pc.setCurrentUser(user);
  const sub = PowerShellSubShell.create(pc).subShell;
  return async (line) => (await sub.processLine(line)).output.join('\n');
}

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  pc = new WindowsPC('windows-pc', 'WIN-POL', 0, 0);
});

describe('the execution policy of PowerShell 7', () => {
  it('is RemoteSigned at LocalMachine on a workstation out of the box, and the file says so', async () => {
    const ps = shell('User');
    expect(await ps('Get-ExecutionPolicy -List')).toMatch(/^ LocalMachine +RemoteSigned$/m);
    expect((await ps(`(Get-Content '${CONFIG}' -Raw | ConvertFrom-Json).'Microsoft.PowerShell:ExecutionPolicy'`)).trim()).toBe('RemoteSigned');
  });

  it('falls back to Restricted when the file names no policy', async () => {
    const ps = shell('Administrator');
    await ps(`Set-Content '${CONFIG}' -Value '{}'`);
    expect((await ps('Get-ExecutionPolicy')).trim()).toBe('Restricted');
  });

  it('stores CurrentUser under the documents of the user and lets it win over LocalMachine', async () => {
    const ps = shell('User');
    await ps('Set-ExecutionPolicy Bypass -Scope CurrentUser');
    expect((await ps('Get-ExecutionPolicy')).trim()).toBe('Bypass');
    expect(await ps('Get-Content C:\\Users\\User\\Documents\\PowerShell\\powershell.config.json')).toContain('"Microsoft.PowerShell:ExecutionPolicy":"Bypass"');
  });

  it('reads the group policy of PowerShellCore, which wins over every other scope', async () => {
    const ps = shell('Administrator');
    await ps(`New-Item -Path '${CORE_KEY}' -Force | Out-Null`);
    await ps(`Set-ItemProperty -Path '${CORE_KEY}' -Name EnableScripts -Value 1 -Type DWord`);
    await ps(`Set-ItemProperty -Path '${CORE_KEY}' -Name ExecutionPolicy -Value AllSigned`);
    expect(await ps('Get-ExecutionPolicy -List')).toMatch(/^MachinePolicy +AllSigned$/m);
    expect((await ps('Get-ExecutionPolicy')).trim()).toBe('AllSigned');
    expect(await ps('Set-ExecutionPolicy Bypass')).toContain('the setting is overridden by a policy defined at a more specific scope.');
  });

  it('EnableScripts 0 is Restricted whatever the file says', async () => {
    const ps = shell('Administrator');
    await ps(`New-Item -Path '${CORE_KEY}' -Force | Out-Null`);
    await ps(`Set-ItemProperty -Path '${CORE_KEY}' -Name EnableScripts -Value 0 -Type DWord`);
    expect((await ps('Get-ExecutionPolicy')).trim()).toBe('Restricted');
  });

  it('a refused change is a terminating error', async () => {
    const ps = shell('User');
    expect((await ps("try { Set-ExecutionPolicy Bypass } catch { 'caught' }")).trim()).toBe('caught');
  });

  it('a change by the administrator is read back', async () => {
    const ps = shell('Administrator');
    await ps('Set-ExecutionPolicy AllSigned');
    expect((await ps('Get-ExecutionPolicy')).trim()).toBe('AllSigned');
  });
});
