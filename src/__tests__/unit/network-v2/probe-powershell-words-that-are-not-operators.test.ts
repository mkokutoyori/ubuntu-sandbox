/**
 * What PowerShell 7.6 makes of the characters that look like operators inside a word, and of a lone `@`.
 *
 * Source: PowerShell v7.6.0, engine/parser/tokenizer.cs (`case '@'`: hash table, array, here-string, splatted variable,
 * otherwise the error UnrecognizedToken) and resources/ParserStrings.resx ("Unrecognized token in source text."), and
 * Microsoft Learn about_Parsing (argument mode: a word keeps `[`, `+` and `,` that do not open an expression).
 *
 * Discrimination (git stash of the sources): 6 of the 7 cases fall before the change. Passes either way: the WITNESS.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => { EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); });

function console_() {
  const shell = PowerShellSubShell.create(new WindowsServer('SRV')).subShell;
  return async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
}

describe('a lone at sign', () => {
  it('is refused with the parser error, the line and the mark', async () => {
    expect(await console_()('Write-Output @ b')).toBe([
      'ParserError:', 'Line |', '   1 | Write-Output @ b', `     | ${' '.repeat(13)}~`, '     | Unrecognized token in source text.',
    ].join('\n'));
  });

  it('is refused at the end of the line too', async () => {
    expect(await console_()('Write-Output @')).toContain('Unrecognized token in source text.');
  });

  it('WITNESS: a quoted one, one inside a word, a table and an array are accepted', async () => {
    const ps = console_();
    expect(await ps('Write-Output "@"')).toBe('@');
    expect(await ps('Write-Output a@b')).toBe('a@b');
    expect(await ps('@{ a = 1 }.a')).toBe('1');
    expect(await ps('@(1, 2).Count')).toBe('2');
  });
});

describe('a word in argument position', () => {
  it('keeps its brackets and its plus signs', async () => {
    const ps = console_();
    expect(await ps('Write-Output foo[1].txt')).toBe('foo[1].txt');
    expect(await ps('Write-Output C++')).toBe('C++');
  });

  it('takes the constructor arguments glued to the type of New-Object', async () => {
    const ps = console_();
    await ps('$c = New-Object System.Management.Automation.PSCredential("marie", (ConvertTo-SecureString "x" -AsPlainText -Force))');
    expect(await ps('$c.UserName')).toBe('marie');
  });

  it('is the target of a redirection', async () => {
    const ps = console_();
    await ps('Write-Output hello > C:\\out.txt');
    expect(await ps('Get-Content C:\\out.txt')).toBe('hello');
  });

  it('is a label of a switch', async () => {
    expect(await console_()("switch ('Green') { Red { 'r' } Green { 'g' } }")).toBe('g');
  });
});
