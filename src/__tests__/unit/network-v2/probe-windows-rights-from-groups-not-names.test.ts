/*
 * A right comes from the groups and the privileges of the token, never from the name of the account.
 *
 * Measured before the change: an account named Administrator, created after the built-in one was renamed, received Domain
 * Admins over LDAP, the relative identifier 500 and the local Administrators group of the controller; a local account whose
 * name ends in « admin » received event 4672; a backup operator received none; 4624 always said « Elevated Token: No ».
 *
 * Authorities: Microsoft « 4672(S): Special privileges assigned to new logon » (the thirteen sensitive privileges, written
 * only when the new logon holds one) and « 4624(S) » (Elevated Token); MS-ADTS 5.1.3.3 (the token of the requester).
 *
 * 9 of the 12 cases fall before the change. Pass either way: the two witnesses, and the second controller, whose built-in
 * administrator already received its groups through replication.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { dialLdap } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const SECRET = 'P@ssw0rd';
const DSRM = `-SafeModeAdministratorPassword (ConvertTo-SecureString "${SECRET}" -AsPlainText -Force)`;
const PWD = `-AccountPassword (ConvertTo-SecureString "${SECRET}" -AsPlainText -Force)`;
const USERS = 'CN=Users,DC=lab,DC=local';
const REFUSED = 50;

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
const run = async (sh: Shell, line: string): Promise<string> => (await sh.processLine(line)).output.join('\n').trim();
const shellOf = (machine: WindowsServer): Shell => PowerShellSubShell.create(machine).subShell;

function booted(name: string): WindowsServer {
  const machine = new WindowsServer(name);
  machine.powerOn();
  machine.setCurrentUser('Administrator');
  return machine;
}

interface Lab { dc: WindowsServer; member: WindowsServer; sh: Shell; shMember: Shell }

async function lab(): Promise<Lab> {
  const dc = booted('DC1');
  const sh = shellOf(dc);
  await run(sh, 'Install-WindowsFeature -Name AD-Domain-Services');
  await run(sh, `Install-ADDSForest -DomainName "lab.local" -InstallDns -Force ${DSRM}`);
  const member = booted('SRV1');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  [dc, member].forEach((machine, index) => {
    new Cable(`c-${index}`).connect(machine.getPorts()[0], sw.getPorts()[index]);
    machine.getPorts()[0].configureIP(new IPAddress(`192.168.60.${10 + index}`), new SubnetMask('255.255.255.0'));
  });
  return { dc, member, sh, shMember: shellOf(member) };
}

async function decoyed(l: Lab): Promise<Lab> {
  await run(l.sh, 'Set-ADUser Administrator -SamAccountName chef -UserPrincipalName chef@lab.local');
  await run(l.sh, `New-ADUser -Name Leurre -SamAccountName Administrator -UserPrincipalName Administrator@lab.local -Enabled $true ${PWD}`);
  return l;
}

function describeGuest(from: WindowsServer, address: string, account: string): number {
  const client = dialLdap(from.getTcpStack(), address).client!;
  expect(client.bind(`${account}@lab.local`, SECRET).ok).toBe(true);
  return client.modify(`CN=Guest,${USERS}`, [{ operation: 'replace', modification: { type: 'description', values: ['x'] } }]).result.resultCode;
}

async function specialLogon(machine: WindowsServer, account: string): Promise<string[] | null> {
  const newest = (await run(shellOf(machine), [
    `Get-WinEvent -FilterHashtable @{LogName='Security';Id=4672}`,
    `Where-Object { $_.Properties[1].Value -eq '${account}' }`, 'Select-Object -First 1', 'ForEach-Object { $_.Message }',
  ].join(' | '))).match(/Privileges:([\s\S]*)$/);
  return newest === null ? null : newest[1].trim().split(/\s+/);
}

const elevation = async (machine: WindowsServer, account: string): Promise<string> => (await run(shellOf(machine), [
  `Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624}`,
  `Where-Object { $_.Properties[5].Value -eq '${account}' }`, 'Select-Object -First 1', 'ForEach-Object { $_.Message }',
].join(' | '))).match(/Elevated Token:\s*(\S+)/)?.[1] ?? '';

const share = (from: WindowsServer, address: string, account: string): Promise<string> =>
  from.executeCommand(`net use \\\\${address}\\IPC$ ${SECRET} /user:${account}`);

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  EquipmentRegistry.getInstance().clear();
});

describe('a domain administrator is a member of the group, whatever its name', () => {
  it('witness: the built-in administrator writes a protected domain over LDAP', async () => {
    const l = await lab();
    expect(describeGuest(l.member, '192.168.60.10', 'Administrator')).toBe(0);
  });

  it('over LDAP the decoy named Administrator is refused and the renamed account is not', async () => {
    const l = await decoyed(await lab());
    expect(describeGuest(l.member, '192.168.60.10', 'Administrator')).toBe(REFUSED);
    expect(describeGuest(l.member, '192.168.60.10', 'chef')).toBe(0);
  });

  it('on the controller the decoy creates nothing with its credential and the renamed account does', async () => {
    const l = await decoyed(await lab());
    expect(await run(l.sh, `New-ADUser -Name parLeurre -Credential "Administrator:${SECRET}"`)).toMatch(/access/i);
    expect(await run(l.sh, `New-ADUser -Name parChef -Credential "chef:${SECRET}"`)).toBe('');
    expect(await run(l.sh, `(Get-ADUser -Filter *).Name -like 'par*'`)).toBe('parChef');
  });

  it('the relative identifier 500 stays with the renamed account', async () => {
    const l = await decoyed(await lab());
    expect(await run(l.sh, '(Get-ADUser chef).SID.Value')).toMatch(/-500$/);
    expect(await run(l.sh, '(Get-ADUser Administrator).SID.Value')).not.toMatch(/-500$/);
  });

  it('a reopened forest keeps both answers', async () => {
    const { dc } = await decoyed(await lab());
    const json = exportTopology('lab', new Map([[dc.getId(), dc]]), []);
    const back = await importTopology(JSON.parse(JSON.stringify(json)));
    const reopened = [...back.deviceInstances.values()][0] as WindowsServer;
    reopened.setCurrentUser('chef');
    const sh = shellOf(reopened);
    expect(await run(sh, `New-ADUser -Name parLeurre -Credential "Administrator:${SECRET}"`)).toMatch(/access/i);
    expect(await run(sh, `New-ADUser -Name parChef -Credential "chef:${SECRET}"`)).toBe('');
  });

  it('a second controller gives the built-in administrator its rights through the replicated group', async () => {
    const l = await lab();
    await run(l.shMember, 'Install-WindowsFeature -Name AD-Domain-Services');
    await run(l.shMember, `Install-ADDSDomainController -DomainName "lab.local" -Credential "Administrator:${SECRET}" -Server 192.168.60.10 -Force ${DSRM}`);
    expect(await run(l.shMember, '(Get-ADGroupMember "Domain Admins").SamAccountName')).toContain('Administrator');
    expect(describeGuest(l.dc, '192.168.60.11', 'Administrator')).toBe(0);
  });
});

describe('event 4672 lists the sensitive privileges of the new logon', () => {
  const localAccounts = async (l: Lab): Promise<void> => {
    for (const name of ['adm-tech', 'helpadmin', 'sauveur', 'sophie']) await l.member.executeCommand(`net user ${name} ${SECRET} /add`);
    await l.member.executeCommand('net localgroup Administrators adm-tech /add');
    await l.member.executeCommand('net localgroup "Backup Operators" sauveur /add');
  };
  const logOn = (l: Lab, name: string): void => { expect(l.member.getUserManager().checkPassword(name, SECRET)).toBe(true); };

  it('witness: a member of Administrators receives one', async () => {
    const l = await lab();
    await localAccounts(l);
    logOn(l, 'adm-tech');
    expect(await specialLogon(l.member, 'adm-tech')).toEqual(expect.arrayContaining(['SeDebugPrivilege', 'SeTakeOwnershipPrivilege']));
  });

  it('a name ending in admin receives none without a right', async () => {
    const l = await lab();
    await localAccounts(l);
    logOn(l, 'helpadmin');
    logOn(l, 'sophie');
    expect(await specialLogon(l.member, 'helpadmin')).toBeNull();
    expect(await specialLogon(l.member, 'sophie')).toBeNull();
  });

  it('a backup operator receives exactly the two privileges of its group', async () => {
    const l = await lab();
    await localAccounts(l);
    logOn(l, 'sauveur');
    expect(await specialLogon(l.member, 'sauveur')).toEqual(['SeBackupPrivilege', 'SeRestorePrivilege']);
  });

  it('on a controller a domain administrator receives the delegation privilege, the decoy receives nothing', async () => {
    const l = await decoyed(await lab());
    await run(l.sh, 'Clear-EventLog -LogName Security');
    await share(l.member, '192.168.60.10', 'LAB\\chef');
    await share(l.member, '192.168.60.10', 'LAB\\Administrator');
    expect(await specialLogon(l.dc, 'chef')).toContain('SeEnableDelegationPrivilege');
    expect(await elevation(l.dc, 'Administrator')).toBe('No');
    expect(await specialLogon(l.dc, 'Administrator')).toBeNull();
  });

  it('on a member the token comes from the domain', async () => {
    const l = await lab();
    await run(l.sh, `New-ADUser -Name sadmin -SamAccountName sadmin -Enabled $true ${PWD}`);
    await run(l.sh, `New-ADUser -Name martin -SamAccountName martin -Enabled $true ${PWD}; Add-ADGroupMember "Domain Admins" martin`);
    await run(l.shMember, `Add-Computer -DomainName lab.local -Server 192.168.60.10 -Credential "Administrator:${SECRET}" -Force`);
    await share(l.dc, '192.168.60.11', 'LAB\\martin');
    await share(l.dc, '192.168.60.11', 'LAB\\sadmin');
    expect(await specialLogon(l.member, 'martin')).toContain('SeDebugPrivilege');
    expect(await elevation(l.member, 'sadmin')).toBe('No');
    expect(await specialLogon(l.member, 'sadmin')).toBeNull();
  });

  it('the elevated field of 4624 says the same thing as the token', async () => {
    const l = await lab();
    await localAccounts(l);
    logOn(l, 'adm-tech');
    logOn(l, 'sophie');
    expect(await elevation(l.member, 'adm-tech')).toBe('Yes');
    expect(await elevation(l.member, 'sophie')).toBe('No');
  });
});
