/*
 * Probe: a switch typed before a path leaves the path to its positional parameter, in the order it was typed.
 *
 * Authority: PowerShell v7.6.0, the SwitchParameter declarations of the item and content cmdlets: Navigation.cs
 * (Get-Item Force; New-Item Force; Remove-Item Recurse, Force; Copy-Item Recurse, Force, PassThru, Container; Move-Item
 * and Rename-Item Force, PassThru), ContentCommandBase.cs (Force), FileSystemProvider.cs (Raw, Wait, AsByteStream,
 * NoNewline), PassThroughContentCommandBase.cs (PassThru) and Out-File.cs (Append, Force, NoClobber, NoNewline). A switch
 * takes no argument, so the word after it binds by position.
 *
 * Measured before the change: those switches were not declared, so the binder gave them the next word as their value
 * and the path was lost without an error: `Get-Content -Raw C:\f.txt` printed nothing, `Remove-Item -Recurse -Force C:\d`
 * removed nothing, `Set-Content -NoNewline C:\h.txt 'zz'` wrote nothing, `Out-File -Append C:\f.txt` did not append,
 * and `Get-Item -Force C:\f.txt` answered `Get-Item requires -Path`. A word given back by a switch was also put in front
 * of the other positional words, so `Set-Content C:\k.txt -NoNewline 'kk'` swapped path and value. Discrimination
 * (git stash of everything but this probe): 6 of 8 cases fall. Two pass either way: the switch typed after the path
 * (WITNESS that the file exists and reads back) and `Get-ChildItem -Recurse C:\d`, whose switches were already declared
 * (NON-REGRESSION of the declared path).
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
  const pc = new WindowsPC('windows-pc', 'WIN-SWITCH', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n');
  await ps("Set-Content -Path C:\\f.txt -Value 'a'");
  await ps('New-Item -Path C:\\d -ItemType Directory');
  await ps("Set-Content -Path C:\\d\\g.txt -Value 'g'");
});

describe('a switch typed before the path', () => {
  it('reads the file when the switch comes after the path (witness)', async () => {
    expect(await ps('Get-Content C:\\f.txt -Raw')).toBe('a\n');
  });

  it('lists recursively with Get-ChildItem -Recurse (non-regression)', async () => {
    expect(await ps('Get-ChildItem -Recurse C:\\d -Name')).toBe('g.txt');
  });

  it('Get-Content -Raw reads the file', async () => {
    expect(await ps('Get-Content -Raw C:\\f.txt')).toBe('a\n');
  });

  it('Get-Item -Force finds the item', async () => {
    expect(await ps('(Get-Item -Force C:\\f.txt).Name')).toBe('f.txt');
  });

  it('Remove-Item -Recurse -Force removes the folder', async () => {
    await ps('Remove-Item -Recurse -Force C:\\d');
    expect(await ps('Test-Path C:\\d')).toBe('False');
  });

  it('Set-Content -NoNewline writes the value without a line break', async () => {
    await ps("Set-Content -NoNewline C:\\h.txt 'zz'");
    expect(await ps('Get-Content C:\\h.txt -Raw')).toBe('zz');
  });

  it('Out-File -Append appends to the file', async () => {
    await ps("'x' | Out-File -Append C:\\f.txt");
    expect(await ps('(Get-Content C:\\f.txt) -join ","')).toBe('a,x');
  });

  it('keeps the typed order when the switch sits between two positional words', async () => {
    await ps("Set-Content C:\\k.txt -NoNewline 'kk'");
    await ps('Copy-Item C:\\f.txt -Force C:\\copy.txt');
    expect(await ps('Get-Content C:\\k.txt -Raw')).toBe('kk');
    expect(await ps('Get-Content C:\\copy.txt')).toBe('a');
  });
});
