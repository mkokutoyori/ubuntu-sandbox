/*
 * The local group Users holds NT AUTHORITY\Authenticated Users and NT
 * AUTHORITY\INTERACTIVE (Microsoft Learn, "Active Directory security groups",
 * Users: default members), shown by Get-LocalGroupMember as a Group whose
 * source is Unknown (Sam.cs of Microsoft.PowerShell.LocalAccounts,
 * PowerShell v7.6.0) and by `net localgroup`.
 *
 * DISCRIMINATION: run on the code of f7d7118d9, 2 of 3 cases fall: both views
 * listed the user accounts only. The one that passes on both sides is the
 * witness, "an account of the machine stays Local".
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { resetCounters } from '@/network/core/types';

beforeEach(() => { resetCounters(); });

function session(): (line: string) => Promise<string> {
  const server = new WindowsServer('SRV');
  server.setCurrentUser('Administrator');
  const { subShell } = PowerShellSubShell.create(server);
  return async (line) => (await subShell.processLine(line)).output.join('\n').trim();
}

const describeMember = 'ForEach-Object { "$($_.ObjectClass) $($_.Name) $($_.PrincipalSource) $($_.SID)" }';

describe('the members of Users', () => {
  it('Get-LocalGroupMember lists both principals', async () => {
    const lines = (await session()(`Get-LocalGroupMember Users | ${describeMember}`)).split('\n');
    expect(lines).toContain('Group NT AUTHORITY\\Authenticated Users Unknown S-1-5-11');
    expect(lines).toContain('Group NT AUTHORITY\\INTERACTIVE Unknown S-1-5-4');
  });

  it('net localgroup lists them too', async () => {
    const text = await session()('net localgroup Users');
    expect(text).toMatch(/^NT AUTHORITY\\Authenticated Users$/m);
    expect(text).toMatch(/^NT AUTHORITY\\INTERACTIVE$/m);
  });

  it('an account of the machine stays Local', async () => {
    const lines = (await session()(`Get-LocalGroupMember Administrators | ${describeMember}`)).split('\n');
    expect(lines[0]).toMatch(/^User SRV\\Administrator Local S-1-5-21-[\d-]+-500$/);
  });
});
