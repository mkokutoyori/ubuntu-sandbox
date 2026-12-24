/*
 * Probe: an elevated PowerShell opened under another account has the profile of that account ($HOME, $PROFILE,
 * $env:USERNAME, $env:USERPROFILE), and the session that asked for it keeps its own.
 *
 * Authority: about_Automatic_Variables ($HOME is the user's home directory) and about_Profiles (official_docs, PowerShell
 * 7.6: the current user, current host profile is $HOME\Documents\PowerShell\Microsoft.PowerShell_profile.ps1); a process
 * started with the credentials of another account receives the environment block of that account.
 *
 * Measured before the change: the elevated window of Administrator answered User to $env:USERNAME, and $HOME was
 * C:\Users\User for every account. Discrimination (this probe alone on the parent tree): 2 of 4 cases fall. Two pass
 * either way, NON-REGRESSIONS: the start directory System32 and the untouched session of User.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let pc: WindowsPC;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  pc = new WindowsPC('windows-pc', 'WIN-ELV', 0, 0);
  pc.setCurrentUser('User');
});

function elevated(account: string): (line: string) => Promise<string> {
  const { subShell } = PowerShellSubShell.create(pc, { session: pc.openElevatedSession(account) });
  return async (line) => (await subShell.processLine(line)).output.join('\n').trim();
}

describe('an elevated window of another account', () => {
  it('carries the environment of the account', async () => {
    const ps = elevated('Administrator');
    expect(await ps('$env:USERNAME')).toBe('Administrator');
    expect(await ps('$env:USERPROFILE')).toBe('C:\\Users\\Administrator');
  });

  it('has the home and the profile script of the account', async () => {
    const ps = elevated('Administrator');
    expect(await ps('$HOME')).toBe('C:\\Users\\Administrator');
    expect(await ps('$PROFILE')).toBe('C:\\Users\\Administrator\\Documents\\PowerShell\\Microsoft.PowerShell_profile.ps1');
  });

  it('opens in System32', async () => {
    expect(await elevated('Administrator')('(Get-Location).Path')).toBe('C:\\Windows\\System32');
  });

  it('leaves the session that asked for it as it was', async () => {
    elevated('Administrator');
    const own = PowerShellSubShell.create(pc, { session: pc.openShellSession() }).subShell;
    expect((await own.processLine('$env:USERNAME')).output.join('').trim()).toBe('User');
    expect((await own.processLine('$HOME')).output.join('').trim()).toBe('C:\\Users\\User');
  });
});
