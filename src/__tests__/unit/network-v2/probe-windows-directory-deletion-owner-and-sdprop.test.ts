/**
 * What a controller does with a deleted object, with the creator of an object
 * and with the protected accounts.
 *
 * Measured before the change: an LDAP delete removed the entry even with the
 * Recycle Bin on, so that Restore-ADObject found nothing; a deleted object kept
 * its plain name; with the bin off nothing was left; Get-Acl answered
 * « MANDENG\Domain Admins » as the owner of every object of every domain; an
 * account was protected the instant it entered Domain Admins and unprotected
 * the instant it left; a delegation or a deletion made on one controller was
 * never known of the other.
 *
 * Discrimination: 16 of the 17 cases fall before the change. The one that
 * passes either way is the witness of the protected accounts (a delegation
 * reaches an ordinary account).
 *
 * Authorities: MS-ADTS 3.1.1.5.5 (delete), 3.1.1.5.3.7 (undelete), 6.1.3.7 and
 * 6.1.3.8 (owner), 6.1.3.4 (implicit rights of the owner), 3.1.1.6.1
 * (AdminSDHolder), 3.1.1.3.3.26 (runProtectAdminGroupsTask), 3.1.1.1.5.1
 * (lifetimes), and Microsoft's Appendix C (AdminSDProtectFrequency).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { dialLdap, type LdapClient } from '@/network/devices/windows/server/ad/ldap/LdapClient';

const SECRET = 'P@ssw0rd';
const SECURE = `(ConvertTo-SecureString "${SECRET}" -AsPlainText -Force)`;
const ROOT = 'DC=lab,DC=local';
const DELETED = `CN=Deleted Objects,${ROOT}`;
const SHOW_DELETED = [{ controlType: '1.2.840.113556.1.4.417', criticality: true }];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (sh: Shell, line: string): Promise<string> => (await sh.processLine(line)).output.join('\n').trim();

let dc: WindowsServer;
let srv: WindowsServer;
let onDc: Shell;
let onSrv: Shell;

const user = (name: string, path = ''): Promise<string> =>
  run(onDc, `New-ADUser -Name "${name}" -SamAccountName "${name}" -Department "Finance" -Enabled $true -AccountPassword ${SECURE} ${path}`);
const enableBin = (): Promise<string> =>
  run(onDc, 'Enable-ADOptionalFeature "Recycle Bin Feature" -Scope ForestOrConfigurationSet -Target "lab.local" -Confirm:$false');
const inBin = (filter: string, properties = 'DistinguishedName'): Promise<string> =>
  run(onDc, `Get-ADObject -Filter {${filter}} -IncludeDeletedObjects -Properties * | ForEach-Object { $_.${properties} }`);

async function asUser<T>(name: string, work: (client: LdapClient) => T): Promise<T> {
  const opened = dialLdap(srv.getTcpStack(), '192.168.60.10', 389);
  if ('error' in opened) throw new Error(opened.error);
  expect(opened.client.bind(`LAB\\${name}`, SECRET).ok).toBe(true);
  try { return work(opened.client); } finally { opened.client.unbind(); }
}

const refusalOf = (outcome: { result: { resultCode: number; diagnosticMessage: string } }): string =>
  `${outcome.result.resultCode} ${outcome.result.diagnosticMessage.split(':')[0]}`;

const resetPassword = (name: string, target: string): Promise<boolean> => asUser(name, (client) =>
  client.modify(target, [{ operation: 'replace', modification: { type: 'unicodePwd', values: ['N0uveau!Secret'] } }]).ok);

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  const sw = new GenericSwitch('switch-generic', 'SW1');
  const machine = (name: string, address: string, port: number): WindowsServer => {
    const built = new WindowsServer(name);
    built.powerOn();
    built.setCurrentUser('Administrator');
    built.getPorts()[0].configureIP(new IPAddress(address), new SubnetMask('255.255.255.0'));
    new Cable(`c${port}`).connect(built.getPorts()[0], sw.getPorts()[port]);
    return built;
  };
  dc = machine('DC1', '192.168.60.10', 0);
  srv = machine('SRV1', '192.168.60.11', 1);
  onDc = PowerShellSubShell.create(dc).subShell;
  onSrv = PowerShellSubShell.create(srv).subShell;
  await run(onDc, 'Install-WindowsFeature -Name AD-Domain-Services');
  await run(onDc, `Install-ADDSForest -DomainName "lab.local" -Force -SafeModeAdministratorPassword ${SECURE}`);
  await run(onDc, 'New-ADOrganizationalUnit -Name "Siege" -ProtectedFromAccidentalDeletion $false');
});

describe('a deleted object', () => {
  it('goes to Deleted Objects under a mangled name when the delete comes over LDAP and the bin is on', async () => {
    await enableBin();
    await user('alice', `-Path "OU=Siege,${ROOT}"`);
    expect(await asUser('Administrator', (client) => client.delete(`CN=alice,OU=Siege,${ROOT}`).ok)).toBe(true);
    expect(await inBin('SamAccountName -eq "alice"')).toMatch(/^CN=alice\\0ADEL:[0-9a-f-]{36},CN=Deleted Objects,DC=lab,DC=local$/);
    expect(await inBin('SamAccountName -eq "alice"', 'Department')).toBe('Finance');
    expect(await inBin('SamAccountName -eq "alice"', 'LastKnownParent')).toBe(`OU=Siege,${ROOT}`);
  });

  it('is invisible to a search that does not carry the control', async () => {
    await enableBin();
    await user('alice');
    await run(onDc, 'Remove-ADUser alice -Confirm:$false');
    const wanted = { kind: 'equalityMatch' as const, attr: 'sAMAccountName', value: 'alice' };
    await asUser('Administrator', (client) => {
      expect(client.search(ROOT, 'sub', wanted, ['cn']).entries).toEqual([]);
      expect(client.search(DELETED, 'base', { kind: 'present', attr: 'objectClass' }).result.resultCode).toBe(32);
      expect(client.search(ROOT, 'sub', wanted, ['cn'], undefined, SHOW_DELETED).entries).toHaveLength(1);
    });
  });

  it('comes back over LDAP with its attributes, its password and its groups', async () => {
    await enableBin();
    await user('alice', `-Path "OU=Siege,${ROOT}"`);
    await run(onDc, 'New-ADGroup -Name "Ventes" -GroupScope Global');
    await run(onDc, 'Add-ADGroupMember Ventes alice');
    await run(onDc, 'Remove-ADUser alice -Confirm:$false');
    expect(await run(onDc, 'Get-ADGroupMember Ventes')).toBe('');
    await run(onSrv, 'Install-WindowsFeature -Name RSAT-AD-PowerShell');
    const credential = `-Server 192.168.60.10 -Credential (New-Object PSCredential("LAB\\Administrator", ${SECURE}))`;
    expect(await run(onSrv, `Get-ADObject -Filter {SamAccountName -eq "alice"} -IncludeDeletedObjects ${credential} | Restore-ADObject ${credential}`)).toBe('');
    expect(await run(onDc, 'Get-ADUser alice -Properties Department | ForEach-Object { $_.DistinguishedName + "/" + $_.Department }')).toBe(`CN=alice,OU=Siege,${ROOT}/Finance`);
    expect(await run(onDc, 'Get-ADGroupMember Ventes | ForEach-Object { $_.SamAccountName }')).toBe('alice');
    expect(await asUser('alice', () => true)).toBe(true);
  });

  it('is not restored under a parent that is still deleted, and follows it once the parent is back', async () => {
    await enableBin();
    await user('alice', `-Path "OU=Siege,${ROOT}"`);
    await run(onDc, `Remove-ADOrganizationalUnit "OU=Siege,${ROOT}" -Recursive -Confirm:$false`);
    const restoreAlice = 'Get-ADObject -Filter {SamAccountName -eq "alice"} -IncludeDeletedObjects | Restore-ADObject';
    expect(await inBin('SamAccountName -eq "alice"', 'LastKnownParent')).toMatch(/^OU=Siege\\0ADEL:/);
    expect(await run(onDc, restoreAlice)).toContain("the object's parent is either uninstantiated or deleted");
    await run(onDc, 'Get-ADObject -Filter {Name -like "Siege*"} -IncludeDeletedObjects | Restore-ADObject');
    expect(await run(onDc, restoreAlice)).toBe('');
    expect(await run(onDc, '(Get-ADUser alice).DistinguishedName')).toBe(`CN=alice,OU=Siege,${ROOT}`);
  });

  it('is a tombstone without the bin: restored, it has lost what a tombstone does not keep', async () => {
    await user('alice');
    const sid = await run(onDc, '(Get-ADUser alice).SID.Value');
    await run(onDc, 'Remove-ADUser alice -Confirm:$false');
    expect(await inBin('SamAccountName -eq "alice"', 'Department')).toBe('');
    await run(onDc, 'Get-ADObject -Filter {SamAccountName -eq "alice"} -IncludeDeletedObjects | Restore-ADObject');
    expect(await run(onDc, '(Get-ADUser alice).SID.Value')).toBe(sid);
    expect(await run(onDc, '(Get-ADUser alice -Properties Department).Department')).toBe('');
  });

  it('becomes a recycled object when deleted again, and cannot come back', async () => {
    await enableBin();
    await user('alice');
    await run(onDc, 'Remove-ADUser alice -Confirm:$false');
    const dn = await inBin('SamAccountName -eq "alice"');
    await run(onDc, 'Get-ADObject -Filter {SamAccountName -eq "alice"} -IncludeDeletedObjects | Remove-ADObject -IncludeDeletedObjects -Confirm:$false');
    expect(await inBin('SamAccountName -eq "alice"')).toBe('');
    expect(await run(onDc, `Restore-ADObject '${dn}'`)).not.toBe('');
    expect(await run(onDc, 'Get-ADUser -Filter {SamAccountName -eq "alice"}')).toBe('');
  });

  it('is restored only by who holds Reanimate-Tombstones on the domain', async () => {
    await enableBin();
    await user('alice');
    await user('bruno');
    await run(onDc, 'Remove-ADUser alice -Confirm:$false');
    const dn = await inBin('SamAccountName -eq "alice"');
    const undelete = (client: LdapClient): { result: { resultCode: number; diagnosticMessage: string } } => client.modify(dn, [
      { operation: 'delete', modification: { type: 'isDeleted', values: [] } },
      { operation: 'replace', modification: { type: 'distinguishedName', values: [`CN=alice,CN=Users,${ROOT}`] } },
    ], SHOW_DELETED);
    expect(refusalOf(await asUser('bruno', undelete))).toBe('50 00002098');
    expect(refusalOf(await asUser('Administrator', undelete))).toBe('0 ');
    expect(await run(onDc, '(Get-ADUser alice).DistinguishedName')).toBe(`CN=alice,CN=Users,${ROOT}`);
  });

  it('disappears at the end of its lifetime, counted by the clock of the controller', async () => {
    await enableBin();
    await user('alice');
    await run(onDc, `Set-ADObject "CN=Directory Service,CN=Windows NT,CN=Services,CN=Configuration,${ROOT}" -Replace @{'msDS-DeletedObjectLifetime' = 5}`);
    await run(onDc, 'Remove-ADUser alice -Confirm:$false');
    dc.advanceTime(4 * DAY);
    expect(await inBin('SamAccountName -eq "alice"')).toContain('DEL:');
    dc.advanceTime(2 * DAY);
    expect(await inBin('SamAccountName -eq "alice"')).toBe('');
  });
});

describe('the owner of an object', () => {
  const ownerOf = (dn: string): Promise<string> => run(onDc, `(Get-Acl "AD:${dn}").Owner`);

  it('is its creator, or the administrators group the creator belongs to', async () => {
    await user('bruno');
    await run(onDc, `$acl = Get-Acl "AD:OU=Siege,${ROOT}"; $acl.AddAccessRule((New-Object System.DirectoryServices.ActiveDirectoryAccessRule((Get-ADUser bruno).SID, "CreateChild", "Allow"))); Set-Acl "AD:OU=Siege,${ROOT}" -AclObject $acl`);
    const create = (cn: string) => (client: LdapClient): boolean =>
      client.add(`CN=${cn},OU=Siege,${ROOT}`, [{ type: 'objectClass', values: ['top', 'group'] }, { type: 'sAMAccountName', values: [cn] }]).ok;
    expect(await asUser('bruno', create('g1'))).toBe(true);
    expect(await asUser('Administrator', create('g2'))).toBe(true);
    expect(await ownerOf(`CN=g1,OU=Siege,${ROOT}`)).toBe('LAB\\bruno');
    expect(await ownerOf(`CN=g2,OU=Siege,${ROOT}`)).toBe('LAB\\Domain Admins');
  });

  it('may change the permissions of the object, and only the owner', async () => {
    await user('bruno');
    await user('carla');
    await user('alice', `-Path "OU=Siege,${ROOT}"`);
    const target = `CN=alice,OU=Siege,${ROOT}`;
    const grantSelf = (client: LdapClient): boolean =>
      client.modify(target, [{ operation: 'replace', modification: { type: 'nTSecurityDescriptor', values: ['D:(A;;WP;;;AU)'] } }]).ok;
    await run(onDc, `$acl = Get-Acl "AD:${target}"; $acl.SetOwner("LAB\\bruno"); Set-Acl "AD:${target}" -AclObject $acl`);
    expect(await ownerOf(target)).toBe('LAB\\bruno');
    expect(await asUser('carla', grantSelf)).toBe(false);
    expect(await asUser('bruno', grantSelf)).toBe(true);
  });
});

describe('the protected accounts', () => {
  const helpdeskOver = (container: string): Promise<string> => run(onDc, `$acl = Get-Acl "AD:${container}"; $acl.AddAccessRule((New-Object System.DirectoryServices.ActiveDirectoryAccessRule((Get-ADUser helene).SID, "ExtendedRight", "Allow", "00299570-246d-11d0-a768-00aa006e0529", "All"))); Set-Acl "AD:${container}" -AclObject $acl`);

  beforeEach(async () => {
    await user('helene');
    await user('alice', `-Path "OU=Siege,${ROOT}"`);
    await helpdeskOver(`OU=Siege,${ROOT}`);
  });
  const alice = `CN=alice,OU=Siege,${ROOT}`;

  it('witness: the delegation reaches an ordinary account', async () => {
    expect(await resetPassword('helene', alice)).toBe(true);
  });

  it('are stamped by the hourly task of the PDC emulator, not when they enter the group', async () => {
    await run(onDc, 'Add-ADGroupMember "Domain Admins" alice');
    dc.advanceTime(50 * 60_000 - 1);
    const before = await resetPassword('helene', alice);
    dc.advanceTime(HOUR);
    expect([before, await resetPassword('helene', alice)]).toEqual([true, false]);
    expect(await run(onDc, '(Get-ADUser alice -Properties adminCount).adminCount')).toBe('1');
    expect(await run(onDc, `(Get-Acl "AD:${alice}").AreAccessRulesProtected`)).toBe('True');
  });

  it('keep the descriptor when they leave the group', async () => {
    await run(onDc, 'Add-ADGroupMember "Domain Admins" alice');
    dc.advanceTime(2 * HOUR);
    await run(onDc, 'Remove-ADGroupMember "Domain Admins" alice -Confirm:$false');
    dc.advanceTime(2 * HOUR);
    expect(await resetPassword('helene', alice)).toBe(false);
  });

  it('follow AdminSDHolder, and lose at the next pass what was written on them', async () => {
    await run(onDc, 'Add-ADGroupMember "Domain Admins" alice');
    dc.advanceTime(2 * HOUR);
    await helpdeskOver(alice);
    expect(await resetPassword('helene', alice)).toBe(true);
    dc.advanceTime(2 * HOUR);
    expect(await resetPassword('helene', alice)).toBe(false);
    await helpdeskOver(`CN=AdminSDHolder,CN=System,${ROOT}`);
    dc.advanceTime(2 * HOUR);
    expect(await resetPassword('helene', alice)).toBe(true);
  });

  it('are stamped at once by runProtectAdminGroupsTask, which asks for its control right', async () => {
    await run(onDc, 'Add-ADGroupMember "Domain Admins" alice');
    const operate = (client: LdapClient): { result: { resultCode: number; diagnosticMessage: string } } =>
      client.modify('', [{ operation: 'add', modification: { type: 'runProtectAdminGroupsTask', values: ['1'] } }]);
    expect(refusalOf(await asUser('helene', operate))).toBe('50 00002098');
    expect(refusalOf(await asUser('Administrator', operate))).toBe('0 ');
    expect(await resetPassword('helene', alice)).toBe(false);
  });

  it('are examined at the frequency the registry gives', async () => {
    await run(onDc, 'New-ItemProperty -Path "HKLM:\\SYSTEM\\CurrentControlSet\\Services\\NTDS\\Parameters" -Name AdminSDProtectFrequency -PropertyType DWord -Value 60 -Force');
    dc.advanceTime(61 * 60_000);
    await run(onDc, 'Add-ADGroupMember "Domain Admins" alice');
    expect(await resetPassword('helene', alice)).toBe(true);
    dc.advanceTime(3 * 60_000);
    expect(await resetPassword('helene', alice)).toBe(false);
  });
});

describe('the other controller of the domain', () => {
  it('learns the deletion, the restoration, the delegation and the owner', async () => {
    await enableBin();
    await user('alice', `-Path "OU=Siege,${ROOT}"`);
    await user('bruno');
    await run(onDc, 'New-ADGroup -Name "Ventes" -GroupScope Global');
    await run(onDc, 'Add-ADGroupMember Ventes alice');
    await run(onSrv, 'Install-WindowsFeature -Name AD-Domain-Services');
    await run(onSrv, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.60.10');
    await run(onSrv, `Install-ADDSDomainController -DomainName lab.local -Credential (New-Object PSCredential("LAB\\Administrator", ${SECURE})) -SafeModeAdministratorPassword ${SECURE} -Force`);
    const there = PowerShellSubShell.create(srv).subShell;
    const converge = (): Promise<string> => run(there, 'repadmin /syncall');
    const members = (): Promise<string> => run(there, 'Get-ADGroupMember Ventes | ForEach-Object { $_.SamAccountName }');
    expect(await members()).toBe('alice');
    await run(onDc, 'Remove-ADUser alice -Confirm:$false');
    await run(onDc, `$acl = Get-Acl "AD:OU=Siege,${ROOT}"; $acl.SetOwner("LAB\\bruno"); $acl.AddAccessRule((New-Object System.DirectoryServices.ActiveDirectoryAccessRule((Get-ADUser bruno).SID, "CreateChild", "Allow"))); Set-Acl "AD:OU=Siege,${ROOT}" -AclObject $acl`);
    await converge();
    expect(await run(there, 'Get-ADUser -Filter {SamAccountName -eq "alice"}')).toBe('');
    expect(await members()).toBe('');
    expect(await run(there, `(Get-Acl "AD:OU=Siege,${ROOT}").Owner`)).toBe('LAB\\bruno');
    expect(await run(there, `(Get-Acl "AD:OU=Siege,${ROOT}").Access | ForEach-Object { "$($_.IdentityReference) $($_.ActiveDirectoryRights)" }`)).toContain('bruno CreateChild');
    await run(onDc, 'Get-ADObject -Filter {SamAccountName -eq "alice"} -IncludeDeletedObjects | Restore-ADObject');
    await converge();
    expect(await run(there, '(Get-ADUser alice).DistinguishedName')).toBe(`CN=alice,OU=Siege,${ROOT}`);
    expect(await members()).toBe('alice');
  });
});
