/*
 * Five PowerShell facts the simulator read twice or invented.
 *
 * 1. A Boolean parameter takes a Boolean or a number and refuses a string
 *    (ArgumentTypeConverterAttribute.CheckBoolValue, PowerShell 7.6). The
 *    DnsClient, VPN, ActiveDirectory, Exchange and DhcpServer cmdlets each
 *    had their own reader: it took 'true', and ignored in silence what it
 *    did not know. `ICmdlet.booleanParameters` now binds them all.
 * 2. `switch -Regex` goes through the engine of -match and writes the one
 *    $Matches; a comparison that fails leaves $Matches as it was
 *    (parserutils.cs, v7.6.0: SetVariable only on m.Success); -Regex
 *    ignores a clause that is a number, and the last of -Regex, -Wildcard
 *    and -Exact decides (about_Switch, 7.6).
 * 3. Guest and DefaultAccount never had a password set: PasswordLastSet is
 *    empty, where the simulator printed the date of the machine.
 * 4. Write-Output -NoEnumerate refused with a text no PowerShell has; it
 *    writes the collection as one object (WriteOutputCommand.cs).
 * 5. Select-Object returns Selected.<type>, which has no format data: more
 *    than four properties print as a list, where the default view of
 *    Get-SmbShare or Get-LocalUser came back (Microsoft Learn,
 *    Get-SmbSession, example 5).
 *
 * DISCRIMINATION: run on the code of a882d874f, 8 of 10 cases fall. Two pass
 * on both sides and are the witnesses: "$true, $false and a number are
 * accepted" and "net user prints a date all the same, and a password that is
 * set has one".
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

async function run(...lines: string[]): Promise<string> {
  const pc = new WindowsPC('windows-pc', 'W');
  pc.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(pc);
  let last = '';
  for (const line of lines) last = (await subShell.processLine(line)).output.join('\n').trim();
  return last;
}

describe('a Boolean parameter refuses a string', () => {
  it('Set-DnsClientGlobalSetting -UseDevolution', async () => {
    expect(await run("Set-DnsClientGlobalSetting -UseDevolution 'false'")).toContain(
      'Set-DnsClientGlobalSetting: Cannot process argument transformation on parameter \'UseDevolution\'. '
      + 'Cannot convert value "System.String" to type "System.Boolean".');
    expect(await run("Set-DnsClientGlobalSetting -UseDevolution 'false'", '(Get-DnsClientGlobalSetting).UseDevolution')).toBe('True');
  });

  it('$true, $false and a number are accepted', async () => {
    expect(await run('Set-DnsClientGlobalSetting -UseDevolution $false', '(Get-DnsClientGlobalSetting).UseDevolution')).toBe('False');
    expect(await run('Set-DnsClientGlobalSetting -UseDevolution 0', '(Get-DnsClientGlobalSetting).UseDevolution')).toBe('False');
  });
});

describe('switch -Regex is -match', () => {
  it('reads .NET syntax', async () => {
    expect(await run("switch -regex ('Serveur 42') { '(?i)\\Aserveur (?<numero>\\d+)\\Z' { $Matches.numero } default { 'none' } }")).toBe('42');
  });

  it('a comparison that fails leaves $Matches alone', async () => {
    expect(await run("[void]('abc' -match 'b'); [void]('abc' -match 'z'); $Matches[0]")).toBe('b');
  });

  it('a clause that is a number is compared, and the last flag decides', async () => {
    expect(await run("switch -regex (14) { 4 { 'regex' } default { 'equal' } }")).toBe('equal');
    expect(await run("switch -regex -wildcard ('a.c') { 'a?c' { 'wildcard' } default { 'none' } }")).toBe('wildcard');
  });
});

describe('Write-Output -NoEnumerate writes the collection as one object', () => {
  it('the next stage receives one array (Write-Output, example 4)', async () => {
    expect(await run('(Write-Output 1,2,3 | Measure-Object).Count')).toBe('3');
    expect(await run('(Write-Output -NoEnumerate 1,2,3 | Measure-Object).Count')).toBe('1');
  });

  it('an array of one element stays an array', async () => {
    expect(await run('$x = Write-Output -NoEnumerate @(5)', '$x -is [array]')).toBe('True');
    expect(await run('$x = Write-Output @(5)', '$x -is [array]')).toBe('False');
    expect(await run('Write-Output -NoEnumerate 1,2')).toBe('1\n2');
  });
});

describe('Select-Object * leaves the default view', () => {
  it('a local account prints every property as a list, and the plain cmdlet keeps its table', async () => {
    const all = await run('Get-LocalUser Guest | Select-Object *');
    expect(all).toMatch(/^AccountExpires\s+:/m);
    expect(all).toMatch(/^Name\s+: Guest$/m);
    expect(await run('Get-LocalUser Guest')).toMatch(/^Name\s+Enabled\s+Description/m);
  });
});

describe('a password never set has no date', () => {
  it('Guest and DefaultAccount', async () => {
    for (const name of ['Guest', 'DefaultAccount']) {
      expect(await run(`$null -eq (Get-LocalUser ${name}).PasswordLastSet`)).toBe('True');
      expect(await run(`$null -eq (Get-LocalUser ${name}).PasswordChangeableDate`)).toBe('True');
    }
  });

  it('net user prints a date all the same, and a password that is set has one', async () => {
    expect(await run('net user Guest')).toMatch(/Password last set\s+\d+\/\d+\/\d{4}/);
    expect(await run('$null -eq (Get-LocalUser User).PasswordLastSet')).toBe('False');
  });
});
