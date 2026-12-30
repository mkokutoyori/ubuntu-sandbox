/**
 * The objects a freshly promoted domain holds, measured against a real Samba 4.23.10 AD DC (docker instantlinux/samba-dc, ldbsearch on sam.ldb).
 * Samba lists 38 groups, 3 users and 13 default containers/OUs under the domain root; the simulator listed 4 groups, 2 users and 5 containers, `Get-ADGroupMember Administrators`
 * failed, and `Get-ADObject -SearchScope OneLevel` was not a parameter (the whole subtree, base included, came back).
 * 6 of 7 cases fall before the change (git stash); the witness (Administrator is a Domain Admin) passes either way (non-regression).
 * Not comparable and left alone: Samba's functional level and the DC machine account's primary group.
 */
import { describe, it, expect } from 'vitest';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

async function domainController() {
  const dc = new WindowsServer('DC01');
  dc.powerOn();
  const ps = PowerShellSubShell.create(dc as never).subShell;
  const run = async (line: string) => (await ps.processLine(line)).output.join('\n').trim();
  await run('Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools');
  await run('Install-ADDSForest -DomainName corp.local -SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd123!" -AsPlainText -Force) -Force');
  return run;
}

const SAMBA_GROUPS = [
  'Account Operators', 'Administrators', 'Allowed RODC Password Replication Group', 'Backup Operators', 'Cert Publishers', 'Certificate Service DCOM Access',
  'Cryptographic Operators', 'Denied RODC Password Replication Group', 'Distributed COM Users', 'DnsAdmins', 'DnsUpdateProxy', 'Domain Admins', 'Domain Computers',
  'Domain Controllers', 'Domain Guests', 'Domain Users', 'Enterprise Admins', 'Enterprise Read-only Domain Controllers', 'Event Log Readers', 'Group Policy Creator Owners',
  'Guests', 'IIS_IUSRS', 'Incoming Forest Trust Builders', 'Network Configuration Operators', 'Performance Log Users', 'Performance Monitor Users',
  'Pre-Windows 2000 Compatible Access', 'Print Operators', 'Protected Users', 'RAS and IAS Servers', 'Read-only Domain Controllers', 'Remote Desktop Users', 'Remote Management Users', 'Replicator',
  'Schema Admins', 'Server Operators', 'Terminal Server License Servers', 'Users', 'Windows Authorization Access Group',
];

describe('default objects of a new domain against Samba', () => {
  it('WITNESS: Administrator is a Domain Admin', async () => {
    const run = await domainController();
    expect(await run('Get-ADGroupMember "Domain Admins" | Select-Object -ExpandProperty Name')).toContain('Administrator');
  });

  it('the 38 groups of a Samba domain exist, with the Remote Management Users Windows Server adds since 2012', async () => {
    const run = await domainController();
    const names = (await run('(Get-ADGroup -Filter *).Name | Sort-Object')).split('\n').map(l => l.trim());
    expect(names).toEqual(SAMBA_GROUPS);
  });

  it('the well-known SIDs and containers of the groups are those of Samba', async () => {
    const run = await domainController();
    expect(await run('(Get-ADGroup Administrators).SID.Value')).toBe('S-1-5-32-544');
    expect(await run('(Get-ADGroup "Enterprise Admins").DistinguishedName')).toBe('CN=Enterprise Admins,CN=Users,DC=corp,DC=local');
    expect(await run('(Get-ADGroup Administrators).DistinguishedName')).toBe('CN=Administrators,CN=Builtin,DC=corp,DC=local');
    expect(await run('(Get-ADGroup "Event Log Readers").DistinguishedName')).toBe('CN=Event Log Readers,CN=Builtin,DC=corp,DC=local');
  });

  it('Administrators holds Administrator, Domain Admins and Enterprise Admins', async () => {
    const run = await domainController();
    const names = (await run('Get-ADGroupMember Administrators | Select-Object -ExpandProperty Name')).split('\n').map(l => l.trim()).sort();
    expect(names).toEqual(['Administrator', 'Domain Admins', 'Enterprise Admins']);
  });

  it('the users are Administrator, Guest and krbtgt, Guest disabled', async () => {
    const run = await domainController();
    expect((await run('(Get-ADUser -Filter *).SamAccountName')).split('\n').map(l => l.trim()).sort()).toEqual(['Administrator', 'Guest', 'krbtgt']);
    expect(await run('(Get-ADUser Guest).Enabled')).toBe('False');
  });

  it('the default containers of the domain root are those of Samba', async () => {
    const run = await domainController();
    const dns = (await run('Get-ADObject -SearchBase "DC=corp,DC=local" -SearchScope OneLevel -Filter * | Select-Object -ExpandProperty DistinguishedName'))
      .split('\n').map(l => l.trim()).filter(l => l.length > 0);
    for (const cn of ['LostAndFound', 'Program Data', 'NTDS Quotas', 'Builtin', 'Users', 'Computers', 'System']) {
      expect(dns).toContain(`CN=${cn},DC=corp,DC=local`);
    }
    expect(dns).toContain('OU=Domain Controllers,DC=corp,DC=local');
    expect(dns).not.toContain('DC=corp,DC=local');
    expect(dns).not.toContain('CN=Domain Admins,CN=Users,DC=corp,DC=local');
  });

  it('an unknown SearchScope is refused with the enumerator list', async () => {
    const run = await domainController();
    expect(await run('Get-ADObject -SearchBase "DC=corp,DC=local" -SearchScope Deep -Filter *')).toContain('Base, OneLevel, Subtree');
  });
});
