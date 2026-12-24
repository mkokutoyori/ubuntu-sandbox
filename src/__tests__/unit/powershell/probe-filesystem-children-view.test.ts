/*
 * Probe: Get-ChildItem prints the "children" view of PowerShell 7.6's FileSystem format, and Mode has five characters.
 *
 * Authority: PowerShell v7.6.0. FileSystem_format_ps1xml.cs, view "children": grouped by PSParentPath under the label
 * DirectoryDisplayGrouping, columns Mode (left, width 7, ModeWithoutHardLink), LastWriteTime (right, width 26,
 * LastWriteTimeString), Length (right, width 14, LengthString), Name (left). FileSystemProvider.cs: Mode is the
 * container/reparse flag then the a, r, h, s flags (five characters), LastWriteTimeString is `{0,10:d} {0,8:t}`,
 * LengthString is empty for a directory. The view is the default one, so Format-Table without properties prints it too.
 *
 * Measured before the change: a compact table `Mode LastWriteTime Length Name` with one-space gaps, six-character modes
 * (`d-----`, `-a----`, the Windows PowerShell 5.1 width) and `-ar---` for a read-only file. Discrimination (git stash of
 * everything but this probe): 7 of 9 cases fall. Two pass either way: Format-Table with named properties keeps its own
 * columns (NON-REGRESSION: the view only replaces the default table) and `Get-ChildItem -Name` lists names (WITNESS that
 * the folder holds what the other cases list).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let ps: (line: string) => Promise<string>;
let pc: WindowsPC;

const HEADER = 'Mode                 LastWriteTime         Length Name';
const RULE = '----                 -------------         ------ ----';
const DATE = String.raw`[ \d/]{10} [ \d]\d:\d{2} [AP]M`;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
  pc = new WindowsPC('windows-pc', 'WIN-VIEW', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  ps = async line => (await shell.processLine(line)).output.join('\n');
  await ps('New-Item -Path C:\\T -ItemType Directory');
  await ps('New-Item -Path C:\\T\\sub -ItemType Directory');
  await ps("Set-Content -Path C:\\T\\a.txt -Value 'hello'");
});

describe('Get-ChildItem prints the children view', () => {
  it('lists the folder under its Directory label (witness through -Name)', async () => {
    expect((await ps('Get-ChildItem C:\\T -Name')).split('\n')).toEqual(['sub', 'a.txt']);
  });

  it('heads the table with the widths of the view', async () => {
    const lines = (await ps('Get-ChildItem C:\\T')).split('\n');
    expect(lines).toContain('    Directory: C:\\T');
    expect(lines).toContain(HEADER);
    expect(lines).toContain(RULE);
  });

  it('writes a directory row with an empty Length', async () => {
    expect(await ps('Get-ChildItem C:\\T')).toMatch(new RegExp(`^d---- {10}${DATE} {16}sub$`, 'm'));
  });

  it('writes a file row with its Length right-aligned on 14 columns', async () => {
    const length = await ps('(Get-Item C:\\T\\a.txt).Length');
    const row = new RegExp(`^-a--- {10}${DATE}( +)(\\d+) a\\.txt$`, 'm').exec(await ps('Get-ChildItem C:\\T'));
    expect(row?.[2]).toBe(length);
    expect(`${row?.[1]}${row?.[2]}`).toHaveLength(15);
  });

  it('gives Format-Table without properties the same view', async () => {
    expect(await ps('Get-ChildItem C:\\T | Format-Table')).toBe(await ps('Get-ChildItem C:\\T'));
  });

  it('keeps the columns Format-Table is given (non-regression)', async () => {
    const lines = (await ps('Get-ChildItem C:\\T | Format-Table Name')).split('\n').map(line => line.trimEnd()).filter(line => line !== '');
    expect(lines).toEqual(['Name', '----', 'sub', 'a.txt']);
  });

  it('groups two folders under two Directory labels', async () => {
    await ps('New-Item -Path C:\\U -ItemType Directory');
    await ps("Set-Content -Path C:\\U\\b.txt -Value 'b'");
    const out = await ps('Get-ChildItem C:\\T, C:\\U');
    expect(out.match(/^ {4}Directory: /gm)).toHaveLength(2);
    expect(out.match(new RegExp(`^${HEADER}$`, 'gm'))).toHaveLength(2);
  });
});

describe('Mode has five characters', () => {
  it('reads -a--- for a new file and d---- for a folder', async () => {
    expect(await ps('(Get-Item C:\\T\\a.txt).Mode')).toBe('-a---');
    expect(await ps('(Get-Item C:\\T\\sub).Mode')).toBe('d----');
  });

  it('adds r, h and s in that order', async () => {
    await pc.executeCmdCommand('attrib +r +h +s C:\\T\\a.txt');
    expect(await ps('(Get-Item -Force C:\\T\\a.txt).Mode')).toBe('-arhs');
  });
});
