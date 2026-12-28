/**
 * The ActiveDirectory cmdlets of a member ask a controller, over LDAP.
 *
 * Measured before the change, on SRV1 joined to lab.local with the
 * AD-Domain-Services role: every cmdlet without -Server answered « Unable to
 * find a default server with Active Directory Web Services running. », and
 * -Server was ignored by Get-ADUser, New-ADUser, Set-ADUser, Remove-ADUser,
 * Enable/Disable-ADAccount, Set-ADAccountPassword, Get-ADComputer,
 * Remove-ADGroup, Get-ADObject and Search-ADAccount. With only the
 * RSAT-AD-PowerShell feature the cmdlets did not exist. On a controller,
 * -Server naming another domain read and wrote the local directory.
 *
 * Authorities: MS-ADTS 3.1.1.3.3 (rootDSE operations: becomePdc,
 * enableOptionalFeature), 3.1.1.3.2 (rootDSE attributes), 3.1.1.4.4 (values
 * never returned), 5.1.3.3 (access check). The wire is counted on the port of
 * the controller.
 *
 * 27 of the 28 cases fall before the change. Passes either way: the witness, a
 * controller that reads its own directory without a frame.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const SECRET = 'P@ssw0rd';
const DSRM = `-SafeModeAdministratorPassword (ConvertTo-SecureString "${SECRET}" -AsPlainText -Force)`;
const PWD = `-AccountPassword (ConvertTo-SecureString "${SECRET}" -AsPlainText -Force)`;
const ROOT = 'DC=lab,DC=local';

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (sh: Shell, line: string): Promise<string> => (await sh.processLine(line)).output.join('\n').trim();
import { WindowsPC } from '@/network/devices/WindowsPC';
import { dialLdap } from '@/network/devices/windows/server/ad/ldap/LdapClient';

interface Lab { dc: WindowsServer; member: WindowsServer; client: WindowsPC; onDc: Shell; onMember: Shell }

function wire(sw: GenericSwitch, machine: WindowsPC, port: number, address: string): void {
  new Cable(`c-${port}`).connect(machine.getPorts()[0], sw.getPorts()[port]);
  machine.getPorts()[0].configureIP(new IPAddress(address), new SubnetMask('255.255.255.0'));
}

async function controller(name: string, domain: string, address: string): Promise<{ machine: WindowsServer; sh: Shell }> {
  const machine = new WindowsServer(name);
  machine.powerOn();
  machine.setCurrentUser('Administrator');
  machine.getPorts()[0].configureIP(new IPAddress(address), new SubnetMask('255.255.255.0'));
  const sh = PowerShellSubShell.create(machine).subShell;
  await run(sh, 'Install-WindowsFeature -Name AD-Domain-Services');
  await run(sh, `Install-ADDSForest -DomainName "${domain}" -Force ${DSRM}`);
  return { machine, sh };
}

async function join(machine: WindowsPC): Promise<Shell> {
  machine.setCurrentUser(machine instanceof WindowsServer ? 'Administrator' : 'User');
  const local = PowerShellSubShell.create(machine).subShell;
  await run(local, 'Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses 192.168.60.10');
  await run(local, `Add-Computer -DomainName lab.local -Server 192.168.60.10 -Credential "Administrator:${SECRET}" -Force`);
  return local;
}

async function lab(): Promise<Lab> {
  const { machine: dc, sh: onDc } = await controller('DC1', 'lab.local', '192.168.60.10');
  const member = new WindowsServer('SRV1');
  member.powerOn();
  const client = new WindowsPC('windows-pc', 'PC1');
  client.powerOn();
  const sw = new GenericSwitch('switch-generic', 'SW1');
  wire(sw, dc, 0, '192.168.60.10');
  wire(sw, member, 1, '192.168.60.11');
  wire(sw, client, 2, '192.168.60.12');
  await run(onDc, `New-ADUser -Name "alice" -SamAccountName "alice" -Enabled $true ${PWD}`);
  await run(onDc, 'New-ADOrganizationalUnit -Name "Siege"');
  await run(await join(member), 'Install-WindowsFeature -Name RSAT-AD-PowerShell');
  expect(member.logonDomain('LAB\\Administrator', SECRET).ok).toBe(true);
  return { dc, member, client, onDc, onMember: PowerShellSubShell.create(member).subShell };
}

const received = (machine: WindowsPC): number => machine.getPorts()[0].getCounters().framesIn;

let l: Lab;
beforeEach(async () => { resetCounters(); resetDeviceCounters(); l = await lab(); });

describe('without -Server a member asks a controller of its domain', () => {
  it('answers what the controller answers, with frames on the wire', async () => {
    const quiet = received(l.dc);
    await run(l.onMember, 'Get-Date');
    expect(received(l.dc)).toBe(quiet);
    const seen = await run(l.onMember, 'Get-ADUser alice');
    expect(received(l.dc)).toBeGreaterThan(quiet + 10);
    expect(seen).toContain('CN=alice,CN=Users,DC=lab,DC=local');
    expect(seen).toBe(await run(l.onDc, 'Get-ADUser alice'));
  });

  it.each([
    'Get-ADUser alice -Properties *', 'Get-ADUser -Filter *', 'Get-ADGroup -Filter *', 'Get-ADGroupMember "Domain Users"',
    'Get-ADPrincipalGroupMembership alice', 'Get-ADComputer -Filter *', 'Get-ADObject -Filter *', 'Get-ADOrganizationalUnit -Filter *',
    'Get-ADDomain', 'Get-ADForest', 'Get-ADRootDSE', 'Get-ADDomainController', 'Get-ADDefaultDomainPasswordPolicy',
    'Get-ADOptionalFeature "Recycle Bin Feature"', 'Get-ADReplicationSite', 'Get-ADReplicationSiteLink', '(Get-Acl "AD:OU=Siege,DC=lab,DC=local").Access',
  ])('reads the same thing: %s', async (line) => {
    const there = await run(l.onDc, line);
    expect(there).not.toMatch(/default server|not recognized|^$/);
    expect(await run(l.onMember, line)).toBe(there);
  });

  it('writes in the directory of the controller', async () => {
    await run(l.onMember, `New-ADOrganizationalUnit -Name "Ventes"`);
    const made = await run(l.onMember, `New-ADUser -Name "Bob B" -SamAccountName "bob" -Path "OU=Ventes,${ROOT}" -Enabled $true ${PWD} -PassThru`);
    expect(made).toContain(`CN=Bob B,OU=Ventes,${ROOT}`);
    await run(l.onMember, 'New-ADGroup -Name "Equipe" -GroupScope Global');
    await run(l.onMember, 'Add-ADGroupMember Equipe -Members bob');
    expect(await run(l.onDc, '(Get-ADGroupMember Equipe).SamAccountName')).toBe('bob');
    expect(await run(l.onDc, '(Get-ADPrincipalGroupMembership bob).Name')).toBe('Domain Users\nEquipe');
    await run(l.onMember, 'Remove-ADUser bob -Confirm:$false');
    expect(await run(l.onDc, 'Get-ADUser bob')).toContain('Cannot find an object');
    expect(await run(l.onDc, 'Get-ADGroupMember Equipe')).toBe('');
  });

  it('refuses what the directory refuses to the account of the session', async () => {
    expect(l.member.logonDomain('LAB\\alice', SECRET).ok).toBe(true);
    const sh = PowerShellSubShell.create(l.member).subShell;
    expect(await run(sh, 'Get-ADUser alice')).toContain('CN=alice');
    expect(await run(sh, `New-ADUser -Name "carl" ${PWD}`)).toBe('New-ADUser: Insufficient access rights to perform the operation.');
    expect(await run(sh, 'Set-ADUser Administrator -Title "x"')).toBe('Set-ADUser: Insufficient access rights to perform the operation.');
    expect(await run(l.onDc, 'Get-ADUser carl')).toContain('Cannot find an object');
  });
});

describe('-PassThru and CannotChangePassword', () => {
  it('Set-ADUser, Enable and Disable-ADAccount return the account they wrote', async () => {
    expect(await run(l.onMember, '(Set-ADUser alice -Title "Chef" -Server DC1.lab.local -PassThru).Title')).toBe('Chef');
    expect(await run(l.onMember, '(Disable-ADAccount alice -Server DC1.lab.local -PassThru).Enabled')).toBe('False');
    expect(await run(l.onMember, '(Enable-ADAccount alice -Server DC1.lab.local -PassThru).Enabled')).toBe('True');
    expect(await run(l.onMember, 'Set-ADUser alice -Title "Chef" -Server DC1.lab.local')).toBe('');
    expect(await run(l.onDc, '(Get-ADUser alice -Properties Title).Title')).toBe('Chef');
  });

  it('CannotChangePassword writes the two entries of the descriptor', async () => {
    const cannot = '(Get-ADUser alice -Properties CannotChangePassword).CannotChangePassword';
    const before = await run(l.onDc, `(Get-Acl "AD:CN=alice,CN=Users,${ROOT}").Access.Count`);
    expect(await run(l.onMember, 'Set-ADAccountControl alice -CannotChangePassword $true -Server DC1.lab.local')).toBe('');
    expect(await run(l.onDc, cannot)).toBe('True');
    expect(Number(await run(l.onDc, `(Get-Acl "AD:CN=alice,CN=Users,${ROOT}").Access.Count`))).toBe(Number(before) + 2);
    await run(l.onMember, 'Set-ADUser alice -CannotChangePassword $false -Server DC1.lab.local');
    expect(await run(l.onDc, cannot)).toBe('False');
  });
});

describe('-Server names the directory', () => {
  it('a controller of another domain is read and written there', async () => {
    const other = await controller('DCB', 'autre.test', '192.168.61.10');
    const sw = new GenericSwitch('switch-generic', 'SW2');
    new Cable('x-0').connect(other.machine.getPorts()[0], sw.getPorts()[0]);
    new Cable('x-1').connect(l.dc.getPorts()[1], sw.getPorts()[1]);
    l.dc.getPorts()[1].configureIP(new IPAddress('192.168.61.1'), new SubnetMask('255.255.255.0'));
    await run(other.sh, `New-ADUser -Name "zoe" -Enabled $true ${PWD}`);
    const there = `-Server 192.168.61.10 -Credential "Administrator:${SECRET}"`;
    expect(await run(l.onDc, `(Get-ADUser zoe ${there}).DistinguishedName`)).toBe('CN=zoe,CN=Users,DC=autre,DC=test');
    expect(await run(l.onDc, `Set-ADUser zoe -Title "Chef" ${there}`)).toBe('');
    expect(await run(other.sh, '(Get-ADUser zoe -Properties Title).Title')).toBe('Chef');
    expect(await run(l.onDc, `Get-ADUser alice ${there}`)).toContain('Cannot find an object');
  });

  it('a wrong password and an absent server are refused', async () => {
    expect(await run(l.onMember, 'Get-ADUser alice -Credential "LAB\\Administrator:faux"')).toBe('Get-ADUser: The supplied credential is invalid.');
    expect(await run(l.onMember, 'Get-ADUser alice -Server 192.168.60.99')).toContain('Get-ADUser: Unable to contact the server.');
  });

  it('the forest is changed by a rootDSE operation on the controller', async () => {
    expect(await run(l.onMember, 'Enable-ADOptionalFeature "Recycle Bin Feature" -Scope ForestOrConfigurationSet -Target lab.local -Confirm:$false')).toBe('');
    expect(await run(l.onDc, '(Get-ADOptionalFeature "Recycle Bin Feature").EnabledScopes')).toBe('CN=Partitions,CN=Configuration,DC=lab,DC=local');
    expect(await run(l.onMember, 'Move-ADDirectoryServerOperationMasterRole DC1 -OperationMasterRole Inconnu')).toContain('is not a valid operation master role');
    expect(await run(l.onMember, 'Move-ADDirectoryServerOperationMasterRole DC1 -OperationMasterRole PDCEmulator,SchemaMaster')).toBe('');
  });
});

describe('where the module exists', () => {
  it('a workstation gets it from the RSAT capability', async () => {
    const local = await join(l.client);
    expect(await run(local, 'Get-ADUser alice')).toContain('is not recognized');
    l.client.setCurrentUser('Administrator');
    await run(local, 'Add-WindowsCapability -Online -Name "Rsat.ActiveDirectory.DS-LDS.Tools~~~~0.0.1.0"');
    expect(l.client.logonDomain('LAB\\Administrator', SECRET).ok).toBe(true);
    const sh = PowerShellSubShell.create(l.client).subShell;
    expect(await run(sh, '(Get-ADUser alice).DistinguishedName')).toBe('CN=alice,CN=Users,DC=lab,DC=local');
  });

  it('witness: the controller reads its own directory without any frame', async () => {
    const quiet = received(l.dc);
    expect(await run(l.onDc, '(Get-ADUser alice).SamAccountName')).toBe('alice');
    expect(await run(l.onDc, '(Get-ADUser alice -Server localhost).SamAccountName')).toBe('alice');
    expect(received(l.dc)).toBe(quiet);
  });
});

describe('the server does not leak what it hides', () => {
  it('a secret attribute neither comes back nor answers a filter', () => {
    const client = dialLdap(l.member.getTcpStack(), '192.168.60.10').client!;
    expect(client.bind('Administrator@lab.local', SECRET).ok).toBe(true);
    const found = client.search(ROOT, 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: 'alice' });
    expect(found.entries).toHaveLength(1);
    expect(found.entries[0].attributes.map((attribute) => attribute.type.toLowerCase())).not.toContain('userpassword');
    expect(client.search(ROOT, 'sub', { kind: 'equalityMatch', attr: 'userPassword', value: SECRET }).entries).toHaveLength(0);
    expect(client.search(ROOT, 'sub', { kind: 'present', attr: 'userPassword' }).entries).toHaveLength(0);
  });
});
