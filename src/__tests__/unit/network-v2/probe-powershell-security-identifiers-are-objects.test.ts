/*
 * The SID of an account is a System.Security.Principal.SecurityIdentifier
 * (Get-LocalUser, Get-LocalGroup, Get-ADUser...), not a string. Properties,
 * their order and the ArgumentException text come from SID.cs and
 * Strings.resx of System.Security.Principal.Windows, dotnet/runtime v10.0.0.
 *
 * DISCRIMINATION: run on the code of f7d7118d9, 5 of 7 cases fall:
 * `.SID.Value` gave nothing (two older probes compared that nothing with
 * itself) and the cast [SecurityIdentifier] returned its string. Two pass on
 * both sides, because the SID was a string: "is its text in a table, a list,
 * a CSV line and a joined array" (non-regression) and "still reads as text in
 * a string and in a comparison" (witness).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

async function run(line: string): Promise<string> {
  const server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(server);
  return (await subShell.processLine(line)).output.join('\n').trim();
}

const ADMIN = '(Get-LocalUser Administrator).SID';

describe('a security identifier in PowerShell', () => {
  it('Value holds the text', async () => {
    expect(await run(`${ADMIN}.Value`)).toMatch(/^S-1-5-21-\d+-\d+-\d+-500$/);
    expect(await run('(Get-LocalGroup Administrators).SID.Value')).toBe('S-1-5-32-544');
  });

  it('the domain part is an identifier too, and a group of the system has none', async () => {
    expect(await run(`${ADMIN}.AccountDomainSid.Value`)).toMatch(/^S-1-5-21-\d+-\d+-\d+$/);
    expect(await run('$null -eq (Get-LocalGroup Administrators).SID.AccountDomainSid')).toBe('True');
  });

  it('is typed', async () => {
    expect(await run(`${ADMIN}.GetType().FullName`)).toBe('System.Security.Principal.SecurityIdentifier');
    expect(await run(`${ADMIN} -is [System.Security.Principal.SecurityIdentifier]`)).toBe('True');
  });

  it('the cast and New-Object make one, and refuse what is not a SID', async () => {
    expect(await run('([System.Security.Principal.SecurityIdentifier]"S-1-5-32-544").BinaryLength')).toBe('16');
    expect(await run('(New-Object System.Security.Principal.SecurityIdentifier "S-1-5-11").Value')).toBe('S-1-5-11');
    expect(await run('[System.Security.Principal.SecurityIdentifier]"zorglub"'))
      .toContain('Cannot convert value "zorglub" to type "System.Security.Principal.SecurityIdentifier". Error: "Value was invalid. (Parameter \'sddlForm\')"');
  });

  it('bare, prints its three properties', async () => {
    const [header, , row] = (await run('(Get-LocalGroup Administrators).SID')).split('\n');
    expect(header.trim().split(/\s+/)).toEqual(['BinaryLength', 'AccountDomainSid', 'Value']);
    expect(row.trim().split(/\s+/)).toEqual(['16', 'S-1-5-32-544']);
  });

  it('still reads as text in a string and in a comparison', async () => {
    expect(await run('"$((Get-LocalGroup Administrators).SID)"')).toBe('S-1-5-32-544');
    expect(await run('(Get-LocalGroup Administrators).SID -eq "S-1-5-32-544"')).toBe('True');
    expect(await run('"S-1-5-32-544" -eq (Get-LocalGroup Administrators).SID')).toBe('True');
    expect(await run('(Get-LocalUser -SID (Get-LocalUser Administrator).SID).Name')).toBe('Administrator');
    expect(await run('Get-LocalGroup | Where-Object SID -eq "S-1-5-32-555" | Select-Object -ExpandProperty Name')).toBe('Remote Desktop Users');
  });

  it('is its text in a table, a list, a CSV line and a joined array', async () => {
    const text = 'S-1-5-32-544';
    const group = 'Get-LocalGroup Administrators';
    expect((await run(`${group} | Select-Object Name, SID | Format-Table`)).split('\n').pop()?.trim()).toBe(`Administrators ${text}`);
    expect(await run(`${group} | Format-List Name, SID`)).toMatch(new RegExp(`^SID\\s+: ${text}$`, 'm'));
    expect(await run(`${group} | Select-Object SID | ConvertTo-Csv`)).toContain(`"${text}"`);
    expect(await run(`@((${group}).SID) -join ','`)).toBe(text);
    expect(await run('Get-LocalGroupMember Administrators')).toMatch(/Local\s+S-1-5-21-\d+-\d+-\d+-500$/m);
  });
});
