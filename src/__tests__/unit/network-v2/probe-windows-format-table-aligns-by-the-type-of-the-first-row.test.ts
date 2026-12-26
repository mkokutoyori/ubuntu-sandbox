/*
 * Format-Table decides the side of a column on the value of the first object: a number, a boolean, a character or an enumeration
 * goes right, a string, a date, a time span or nothing goes left.
 * Source: PowerShell v7.6.0, FormatViewGenerator_Table.cs (ComputeDefaultAlignment) and FormatViewManager.cs (DefaultScalarTypes,
 * where System.DateTime and System.TimeSpan do not appear).
 * Measured before the change: booleans went left, dates went right, and every row was read instead of the first one.
 * A service has its own table, whatever its values: columns of 8, 18 and 38 characters, cut with an ellipsis
 * (DotNetTypes_format_ps1xml.cs, ViewsOf_System_ServiceProcess_ServiceController).
 * The columns of a predefined view carry their own side, left unless the view says otherwise (GenerateTableHeaderInfoFromDataBaseInfo):
 * the booleans of Get-LocalUser stay left (non-regression, passes either way).
 * Discrimination: 5 of the 8 cases fail on the previous code. The numbers and the strings pass either way (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

let shell: PowerShellSubShell;
const table = async (...values: string[]): Promise<string[]> => {
  const objects = values.map(value => `[pscustomobject]@{Value=${value};End='|'}`).join(',');
  const { output } = await shell.processLine(`${objects} | Format-Table Value,End`);
  return output.join('\n').split('\n').filter(line => line.includes('|')).map(line => line.trimEnd());
};

beforeEach(() => {
  const pc = new WindowsPC('windows-pc', 'PC', 0, 0);
  pc.setCurrentUser('Administrator');
  shell = PowerShellSubShell.create(pc).subShell;
});

describe('Format-Table aligns a column by the type of its first value', () => {
  it('puts a number on the right', async () => {
    expect(await table('1', '2000')).toEqual(['    1 |', ' 2000 |']);
  });

  it('puts a string on the left', async () => {
    expect(await table("'a'", "'abcdef'")).toEqual(['a      |', 'abcdef |']);
  });

  it('puts a boolean on the right', async () => {
    expect(await table('$true', '$false')).toEqual([' True |', 'False |']);
  });

  it('puts a date on the left', async () => {
    const [first, second] = await table("[datetime]'2026-01-02 03:04:05'", "[datetime]'2026-11-12 13:14:15'");
    expect(first).toMatch(/^1\/2\/2026 3:04:05 AM +\|$/);
    expect(second).toMatch(/^11\/12\/2026 1:14:15 PM \|$/);
  });

  it('lets a first number send the strings below it to the right', async () => {
    expect(await table('1', "'abcdef'")).toEqual(['     1 |', 'abcdef |']);
  });

  it('lets a first empty value send the numbers below it to the left', async () => {
    expect(await table('$null', '7')).toEqual(['      |', '7     |']);
  });

  it('prints a service in its own three columns', async () => {
    await shell.processLine("New-Service -Name Paie -DisplayName 'Calcul de la paie du cabinet Arpege et associes' -BinaryPathName C:\\paie.exe | Out-Null");
    const { output } = await shell.processLine('Get-Service EventLog,Paie');
    expect(output.join('\n').split('\n').map(line => line.trimEnd()).filter(line => line !== '')).toEqual([
      'Status   Name               DisplayName',
      '------   ----               -----------',
      'Running  EventLog           Windows Event Log',
      'Stopped  Paie               Calcul de la paie du cabinet Arpege e…',
    ]);
  });

  it('keeps the booleans of a predefined view on the left', async () => {
    const { output } = await shell.processLine('Get-LocalUser Administrator,Guest');
    expect(output.join('\n')).toMatch(/^Guest +False +Built-in/m);
    expect(output.join('\n')).toMatch(/^Administrator True +Built-in/m);
  });
});
