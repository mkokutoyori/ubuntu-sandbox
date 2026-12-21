/*
 * Probe: Get-Process prints the PowerShell 7 views of System.Diagnostics.Process, and its objects carry the memory
 * sizes in bytes, as .NET does.
 *
 * Authority: PowerShell v7.6.0, DotNetTypes_format_ps1xml.cs. View "process": NPM(K) right 7 `[long]($_.NPM / 1024)`,
 * PM(M) right 8 `"{0:N2}" -f [float]($_.PM / 1MB)`, WS(M) right 10 (same on WS), CPU(s) right 10 `"{0:N2}" -f
 * [float]($_.CPU)`, Id right 7, SI right 3, ProcessName. View "ProcessWithUserName" (type
 * System.Diagnostics.Process#IncludeUserName): WS(M) right 10, CPU(s) right 8, Id right 7, UserName width 30,
 * ProcessName. NPM, PM, WS and VM are the byte counts of the Process class; NPM(K), PM(M), WS(M) and CPU(s) are column
 * labels of the view, not properties. The explorer.exe of a fresh machine has fixed counters (65 KB non-paged,
 * 64 MB paged, 145000 KB working set, 12.3 s of CPU), so its row is known to the character.
 *
 * Measured before the change: Get-Process printed the Windows PowerShell 5.1 columns (Handles, NPM(K), PM(K), WS(K),
 * CPU(s), Id, ProcessName) at the width of their content and without SI, -IncludeUserName printed Handles and WS(K),
 * PM held the kilobyte count, and the objects carried the labels NPM(K), PM(K), WS(K) and CPU(s) as properties.
 * Discrimination (git stash of everything but this probe): 5 of 7 cases fall. Two pass either way: the Id of explorer
 * (WITNESS that the process is read) and a Format-Table of two named properties (NON-REGRESSION of the generic table).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let ps: (line: string) => Promise<string>;

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  const pc = new WindowsPC('windows-pc', 'WIN-PROBE', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n');
});

const PROCESS_HEADER = ' NPM(K)    PM(M)      WS(M)     CPU(s)      Id  SI ProcessName';
const PROCESS_RULE = ' ------    -----      -----     ------      --  -- -----------';

describe('Get-Process prints the PowerShell 7 views', () => {
  it('reads the Id of explorer (witness)', async () => {
    expect(await ps('(Get-Process explorer).Id')).toBe('2848');
  });

  it('prints the process view header and rule', async () => {
    const lines = (await ps('Get-Process explorer')).split('\n');
    expect(lines).toContain(PROCESS_HEADER);
    expect(lines[lines.indexOf(PROCESS_HEADER) + 1]).toBe(PROCESS_RULE);
  });

  it('prints the explorer row in the columns of the view', async () => {
    expect((await ps('Get-Process explorer')).split('\n')).toContain('     65    64.00     141.60      12.30    2848   1 explorer');
  });

  it('prints the user name view for -IncludeUserName', async () => {
    const lines = (await ps('Get-Process explorer -IncludeUserName')).split('\n');
    expect(lines).toContain('     WS(M)   CPU(s)      Id UserName                       ProcessName');
    expect(lines).toContain('    141.60    12.30    2848 WIN-PROBE\\Administrator        explorer');
  });

  it('counts the paged memory in bytes', async () => {
    expect(await ps('(Get-Process explorer).PM')).toBe(String(65536 * 1024));
  });

  it('carries no column label as a property', async () => {
    expect(await ps('Get-Process explorer | Format-List *')).not.toMatch(/^(NPM\(K\)|PM\(K\)|WS\(K\)|CPU\(s\)) +:/m);
  });

  it('keeps the generic table for named properties (non-regression)', async () => {
    expect(await ps('Get-Process explorer | Format-Table ProcessName,Id')).toMatch(/^ProcessName +Id\s*$/m);
  });
});
