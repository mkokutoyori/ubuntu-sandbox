/*
 * Probe: Out-File ends every line it writes, so an appended object starts its own line.
 *
 * Authority: PowerShell v7.6.0, Out-File.cs (InstantiateLineOutputInterface hands a TextWriterLineOutput the -NoNewline
 * switch) and ILineOutput.cs TextWriterLineOutput.WriteLine (`_writer.Write(s)` when the newline is suppressed,
 * `_writer.WriteLine(s)` otherwise). -Append opens the same writer at the end of the file.
 *
 * Measured before the change: `'a' | Out-File f; 'b' | Out-File f -Append` read back as one line `ab`, and -NoNewline
 * still put a line break between two objects. Discrimination (git stash push -u of everything but this probe): 2 of 3
 * cases fall. The single write read back by Get-Content passes either way: it is the WITNESS that the file is written.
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
  const pc = new WindowsPC('windows-pc', 'WIN-OUT', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n');
});

describe('Out-File', () => {
  it('writes a line that Get-Content reads back (witness)', async () => {
    await ps("'a' | Out-File C:\\Users\\Public\\o.txt");
    expect(await ps('Get-Content C:\\Users\\Public\\o.txt')).toBe('a');
  });

  it('-Append starts the appended object on its own line', async () => {
    await ps("'a' | Out-File C:\\Users\\Public\\o.txt");
    await ps("'b' | Out-File C:\\Users\\Public\\o.txt -Append");
    expect(await ps('(Get-Content C:\\Users\\Public\\o.txt) -join ","')).toBe('a,b');
  });

  it('-NoNewline writes the objects one after the other', async () => {
    await ps("'a','b' | Out-File C:\\Users\\Public\\o.txt -NoNewline");
    expect(await ps('Get-Content C:\\Users\\Public\\o.txt -Raw')).toBe('ab');
  });
});
