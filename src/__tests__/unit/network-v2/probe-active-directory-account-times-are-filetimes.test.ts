/**
 * Probe — the account times of the directory are FILETIME values: 100-nanosecond intervals since 1 January 1601 UTC.
 *
 * Measured before the change: over LDAP, `pwdLastSet` answered an ISO text and `badPasswordTime` and `lockoutTime` a count
 * of milliseconds since 1970, while `accountExpires` was already a FILETIME; Get-ADUser had no `pwdLastSet`, [DateTime] no FromFileTime,
 * `AccountLockoutTime` nor `LastBadPasswordAttempt`.
 *
 * Authority: learn.microsoft.com, AD Schema, pages Pwd-Last-Set, Bad-Password-Time, Lockout-Time and Account-Expires
 * (Interval syntax, 100-nanosecond intervals since January 1, 1601 UTC, 0 when the password must be changed); MS-ADTS.
 *
 * Discrimination (deduced from these measurements, not rerun on the base): 5 of the 6 cases fail before the change; the witness (accountExpires) passes either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { dialLdap } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import { DirectoryStore } from '@/network/devices/windows/server/ad/DirectoryStore';
import { fromFileTime } from '@/network/devices/windows/fileTime';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const PASSWORD = 'Azerty-2026!';
const ROOT = 'DC=corp,DC=lab';

interface Lab { dc: WindowsServer; ps: (line: string) => Promise<string>; read: (attribute: string) => string; wrongPassword: () => Promise<unknown> }

async function lab(): Promise<Lab> {
  const dc = new WindowsServer('DC01');
  const pc = new WindowsPC('windows-pc', 'PC01');
  for (const device of [dc, pc]) device.powerOn();
  new Cable('c1').connect(dc.getPorts()[0], pc.getPorts()[0]);
  dc.getPorts()[0].configureIP(new IPAddress('10.0.0.10'), new SubnetMask('255.255.255.0'));
  pc.getPorts()[0].configureIP(new IPAddress('10.0.0.20'), new SubnetMask('255.255.255.0'));
  dc.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(dc).subShell;
  const ps = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n').trim();
  await ps('Install-WindowsFeature AD-Domain-Services -IncludeManagementTools');
  await ps('Install-ADDSForest -DomainName corp.lab -DomainNetbiosName CORP -SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd!" -AsPlainText -Force) -Force');
  await ps(`New-ADUser -Name marie -AccountPassword (ConvertTo-SecureString "${PASSWORD}" -AsPlainText -Force) -Enabled $true`);
  await ps('New-ADUser -Name paul -AccountPassword (ConvertTo-SecureString "Lecture-2026!" -AsPlainText -Force) -Enabled $true');
  await ps('Set-ADDefaultDomainPasswordPolicy -Identity corp.lab -LockoutThreshold 2');
  const read = (attribute: string): string => {
    const client = dialLdap(pc.getTcpStack(), new IPAddress('10.0.0.10').toString()).client!;
    expect(client.bind('paul', 'Lecture-2026!').ok).toBe(true);
    const [entry] = client.search(ROOT, 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: 'marie' }, [attribute]).entries;
    client.unbind();
    return entry.attributes.find(({ type }) => type.toLowerCase() === attribute.toLowerCase())?.values[0] ?? '';
  };
  const wrongPassword = (): Promise<unknown> => pc.executeCmdCommand('net use \\\\10.0.0.10\\C$ /user:CORP\\marie FauxMot');
  return { dc, ps, read, wrongPassword };
}

function minutesFromNow(dc: WindowsServer, fileTime: string): number {
  expect(fileTime).toMatch(/^1\d{17}$/);
  return Math.abs(fromFileTime(BigInt(fileTime)).getTime() - dc.simulatedDate().getTime()) / 60_000;
}

describe('Active Directory: the times of an account', () => {
  let l: Lab;

  beforeEach(async () => {
    restoreProductionDefaults();
    l = await lab();
  });

  it('sends pwdLastSet as a FILETIME, and 0 when the password must be changed', async () => {
    expect(minutesFromNow(l.dc, l.read('pwdLastSet'))).toBeLessThan(5);
    await l.ps('Set-ADUser marie -ChangePasswordAtLogon $true');
    expect(l.read('pwdLastSet')).toBe('0');
    expect(await l.ps('(Get-ADUser marie -Properties *).PasswordExpired')).toBe('True');
  });

  it('sends badPasswordTime and lockoutTime as FILETIME values', async () => {
    await l.wrongPassword();
    expect(minutesFromNow(l.dc, l.read('badPasswordTime'))).toBeLessThan(5);
    await l.wrongPassword();
    expect(minutesFromNow(l.dc, l.read('lockoutTime'))).toBeLessThan(5);
  });

  it('gives Get-ADUser the raw value and the date computed from it', async () => {
    expect(await l.ps('(Get-ADUser marie -Properties pwdLastSet).pwdLastSet')).toBe(l.read('pwdLastSet'));
    const ticks = await l.ps('$u = Get-ADUser marie -Properties *; [DateTime]::FromFileTimeUtc($u.pwdLastSet).Year -eq $u.PasswordLastSet.Year');
    expect(ticks).toBe('True');
    expect(await l.ps('[DateTime]::FromFileTimeUtc(133900000000000000).ToFileTimeUtc()')).toBe('133900000000000000');
    expect(await l.ps('[DateTime]::FromFileTime([long]::MaxValue)')).toContain('Not a valid Win32 FileTime.');
  });

  it('dates the last wrong password and the lockout', async () => {
    await l.wrongPassword();
    await l.wrongPassword();
    const year = String(l.dc.simulatedDate().getUTCFullYear());
    expect(await l.ps('$u = Get-ADUser marie -Properties *; $u.LastBadPasswordAttempt.Year; $u.AccountLockoutTime.Year; $u.LockedOut')).toBe(`${year}\n${year}\nTrue`);
  });

  it('converts the times of a directory saved before', () => {
    const source = l.dc.getDirectoryStore()!;
    const saved = source.exportSnapshot();
    const marie = saved.entries.find(({ dn }) => dn.startsWith('CN=marie'))!;
    marie.attributes.pwdlastset = ['2026-03-01T08:00:00.000Z'];
    marie.attributes.badpasswordtime = [String(Date.UTC(2026, 2, 2, 9))];
    const reopened = new DirectoryStore('corp.lab', 'CORP', 'unused', { skipSeed: true });
    reopened.importSnapshot({ ...saved, removedDns: [], removedAcls: [] } as never);
    const user = reopened.getUser('marie')!;
    expect(user.passwordLastSet).toEqual(new Date('2026-03-01T08:00:00.000Z'));
    expect(reopened.lockoutState('marie').lastBadPasswordAt).toEqual(new Date('2026-03-02T09:00:00.000Z'));
  });

  it('sends accountExpires as a FILETIME (witness)', async () => {
    expect(l.read('accountExpires')).toBe('9223372036854775807');
    await l.ps('Set-ADAccountExpiration marie -DateTime 2027-01-01');
    expect(l.read('accountExpires')).toMatch(/^1\d{17}$/);
  });
});
