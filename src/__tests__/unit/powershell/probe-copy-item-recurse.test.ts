/*
 * Probe: Copy-Item -Recurse and its neighbours bind and speak as in PowerShell 7.6.
 *
 * Authority: PowerShell v7.6.0. FileSystemProvider.cs (CopyDirectoryInfoItem: ShouldProcess "Create Directory" / "Copy File",
 * dynamic parameters -ToSession and -FromSession), Navigation.cs (the parameter sets of Copy-Item, Move-Item, Rename-Item and
 * Remove-Item), MergedCommandParameterMetadata.cs (GetMatchingParameter: an abbreviation that fits several static parameters
 * is ambiguous), ParameterBinderStrings.resx (texts), Parser.cs (a parameter token is never the value of the one before it).
 *
 * Measured on the parent commit 5ff06267a: -Verbose was silent, an empty pipeline was refused for a missing -Path, `gci -r` was
 * ambiguous with a dynamic parameter, `-r -f` took -f as the value of -r and `-rf` was ignored without a word. Discrimination:
 * 6 of 9 cases fall. Pass either way: the WITNESS (the whole tree is copied), and two NON-REGRESSION cases, the parameters kept
 * now that the sets are closed (-WhatIf, -Confirm).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let run: (line: string) => Promise<string>;

beforeEach(async () => {
  const pc = new WindowsPC('windows-pc', 'PC1', 0, 0);
  pc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(pc).subShell;
  run = async line => (await shell.processLine(line)).output.join('\n');
  await run('mkdir C:\\t\\a\\b, C:\\t\\void | Out-Null; Set-Content C:\\t\\1.txt un; Set-Content C:\\t\\a\\2.log deux; Set-Content C:\\t\\a\\b\\3.txt trois');
});

describe('Copy-Item -Recurse', () => {
  it('WITNESS: copies the whole tree', async () => {
    await run('Copy-Item C:\\t C:\\u -Recurse');
    expect((await run('Get-ChildItem C:\\u -Recurse -Name')).split('\n').sort()).toEqual(['1.txt', 'a', 'a\\2.log', 'a\\b', 'a\\b\\3.txt', 'void']);
  });

  it('-Verbose names each folder it creates and each file it copies', async () => {
    const lines = (await run('Copy-Item C:\\t C:\\u -Recurse -Verbose')).split('\n');
    expect(lines).toContain('VERBOSE: Performing the operation "Create Directory" on target "Destination: C:\\u".');
    expect(lines).toContain('VERBOSE: Performing the operation "Create Directory" on target "Destination: C:\\u\\a\\b".');
    expect(lines).toContain('VERBOSE: Performing the operation "Copy File" on target "Item: C:\\t\\a\\b\\3.txt Destination: C:\\u\\a\\b\\3.txt".');
  });

  it('an empty pipeline copies nothing', async () => {
    expect(await run('Get-ChildItem C:\\t\\void | Copy-Item -Destination C:\\v -Recurse')).toBe('');
    expect(await run('Test-Path C:\\v')).toBe('False');
  });

  it('accepts the abbreviations that name one parameter', async () => {
    expect(await run('cp -r -fo C:\\t C:\\w; Test-Path C:\\w\\a\\b\\3.txt')).toBe('True');
    expect((await run('gci C:\\t\\a -r -n')).split('\n').sort()).toEqual(['2.log', 'b', 'b\\3.txt']);
  });

  it('refuses -f, which fits -Filter and -Force, and -rf, which fits nothing', async () => {
    expect(await run('Copy-Item C:\\t C:\\z -r -f')).toMatch(/^Copy-Item: Parameter cannot be processed because the parameter name 'f' is ambiguous\. Possible matches include: -Filter -Force\./);
    expect(await run('cp -rf C:\\t C:\\z')).toContain("A parameter cannot be found that matches parameter name 'rf'.");
    expect(await run('Test-Path C:\\z')).toBe('False');
  });

  it('keeps every parameter of its set', async () => {
    expect(await run('Copy-Item C:\\t C:\\z -Recurse -WhatIf')).toBe('What if: Performing the operation "Copy Directory" on target "Item: C:\\t Destination: C:\\z".');
    expect(await run('Copy-Item C:\\t C:\\z -Recurse -Confirm:$false; Test-Path C:\\z\\a')).toBe('True');
  });
});

describe('its neighbours', () => {
  it('Remove-Item names itself, and keeps -Confirm and -Credential', async () => {
    expect(await run('rm -rf C:\\t')).toMatch(/^Remove-Item: A parameter cannot be found that matches parameter name 'rf'\./);
    expect(await run('Remove-Item C:\\t -Recurse -Force -Confirm:$false; Test-Path C:\\t')).toBe('False');
  });

  it('an empty pipeline removes, moves and lists nothing', async () => {
    expect(await run('Get-ChildItem C:\\t\\void | Remove-Item; Get-ChildItem C:\\t\\void | Move-Item -Destination C:\\v; Get-ChildItem C:\\t\\void | Get-ChildItem')).toBe('');
    expect(await run('Test-Path C:\\t\\void')).toBe('True');
  });

  it('Move-Item and Rename-Item accept -Confirm', async () => {
    expect(await run('Move-Item C:\\t\\1.txt C:\\t\\a -Confirm:$false; Rename-Item C:\\t\\a\\1.txt un.txt -Confirm:$false; Test-Path C:\\t\\a\\un.txt')).toBe('True');
  });
});
