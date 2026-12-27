/*
 * 1. A record a cmdlet returns is no hashtable: `-is [hashtable]` was true
 *    for each, and GetType and Get-Member each had their own table of names.
 *    One function names the type (ObjectType.ts); processes, files, local
 *    accounts and events carry the name of their .NET class.
 * 2. Set-TimeZone asks for SeTimeZonePrivilege and refuses with the texts of
 *    TimeZoneCommands.cs / TimeZoneResources.resx (PowerShell v7.6.0) and
 *    Strings.resx (.NET 10): the position is -Name, a pattern.
 * 3. A logon that NTLM or Kerberos authenticates from the network has no
 *    calling process: its subject is the null SID; the account of a 4625 is
 *    the null SID too (Microsoft Learn, events 4624 and 4625).
 * 4. C:\Windows\security, where secedit keeps its database, exists.
 *
 * DISCRIMINATION: run on the code of 615356303, 6 of 8 cases fall. Two pass
 * on both sides and are the witnesses: "a hashtable is a hashtable" and "a
 * local logon keeps SYSTEM".
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { WindowsSecurityAudit } from '@/network/devices/windows/WindowsSecurityAudit';
import { NTLM_NETWORK_LOGON } from '@/network/devices/windows/events';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

async function run(account: string, ...lines: string[]): Promise<string> {
  const server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  await server.executeCommand('net user paul Trois-cafes-sans-sucre! /add');
  server.setCurrentUser(account);
  const { subShell } = PowerShellSubShell.create(server);
  let last = '';
  for (const line of lines) last = (await subShell.processLine(line)).output.join('\n').trim();
  return last;
}
const admin = (...lines: string[]): Promise<string> => run('Administrator', ...lines);

describe('the type of what a cmdlet returns', () => {
  it('a hashtable is a hashtable', async () => {
    expect(await admin('@{A=1} -is [hashtable]')).toBe('True');
    expect(await admin('(@{A=1}).GetType().FullName')).toBe('System.Collections.Hashtable');
  });

  it('a record is not', async () => {
    expect(await admin('(Get-LocalUser Guest) -is [hashtable]')).toBe('False');
    expect(await admin('([pscustomobject]@{A=1}) -is [hashtable]')).toBe('False');
    expect(await admin('([ordered]@{A=1}) -is [hashtable]')).toBe('False');
  });

  it('GetType and Get-Member name the same class', async () => {
    for (const [expression, type] of [
      ['Get-LocalUser Guest', 'Microsoft.PowerShell.Commands.LocalUser'],
      ['Get-LocalGroup Users', 'Microsoft.PowerShell.Commands.LocalGroup'],
      ['Get-Process -Id 4', 'System.Diagnostics.Process'],
      ['Get-Item C:\\Windows', 'System.IO.DirectoryInfo'],
      ['Get-Item C:\\Windows\\System32\\cmd.exe', 'System.IO.FileInfo'],
      ['[timespan]::FromSeconds(3)', 'System.TimeSpan'],
    ]) {
      expect(await admin(`(${expression}).GetType().FullName`)).toBe(type);
      expect(await admin(`${expression} | Get-Member`)).toContain(`TypeName: ${type}`);
    }
  });
});

describe('Set-TimeZone', () => {
  it('takes a pattern at its position and refuses what it does not find', async () => {
    expect(await admin('Set-TimeZone Tokyo*', '(Get-TimeZone).Id')).toBe('Tokyo Standard Time');
    expect(await admin('Set-TimeZone Mars')).toBe("Set-TimeZone: The time zone name 'Mars' was not found on the local computer.");
    expect(await admin('Set-TimeZone -Id Mars')).toBe("Set-TimeZone: The time zone ID 'Mars' was not found on the local computer.");
    expect(await admin('Set-TimeZone "*Standard Time"')).toBe("Set-TimeZone: Cannot set the local time zone because the name '*Standard Time' resolves to multiple entries.");
  });

  it('is refused to an account without SeTimeZonePrivilege', async () => {
    expect(await run('paul', 'Set-TimeZone -Id "Tokyo Standard Time"')).toBe('Set-TimeZone: A required privilege is not held by the client.');
    expect(await run('paul', 'Set-TimeZone -Id "Tokyo Standard Time"', '(Get-TimeZone).Id')).not.toBe('Tokyo Standard Time');
  });
});

describe('the subject of a network logon', () => {
  function recorded(write: (audit: WindowsSecurityAudit) => void): Record<string, string> {
    const seen: Record<string, string>[] = [];
    write(new WindowsSecurityAudit({ writeEventLog: (...event: unknown[]) => { seen.push(event.find((part) => typeof part === 'object' && part !== null && 'SubjectUserSid' in part) as Record<string, string>); } } as never));
    return seen[0];
  }

  it('NTLM over the network: null caller, and null account when it failed', () => {
    const failed = recorded((audit) => audit.logonFailure('sophie', 3, 'bad-password', NTLM_NETWORK_LOGON));
    expect(failed).toMatchObject({ SubjectUserSid: 'S-1-0-0', SubjectUserName: '-', SubjectLogonId: '0x0', TargetUserSid: 'S-1-0-0', TargetUserName: 'sophie' });
    expect(recorded((audit) => audit.logonSuccess('sophie', 3, undefined, NTLM_NETWORK_LOGON))).toMatchObject({ SubjectUserSid: 'S-1-0-0' });
  });

  it('a local logon keeps SYSTEM', () => {
    expect(recorded((audit) => audit.logonFailure('sophie', 2, 'bad-password'))).toMatchObject({ SubjectUserSid: 'S-1-5-18' });
  });
});

it('the folder of the security databases exists', async () => {
  expect(await admin('Test-Path C:\\Windows\\security\\database')).toBe('True');
});
