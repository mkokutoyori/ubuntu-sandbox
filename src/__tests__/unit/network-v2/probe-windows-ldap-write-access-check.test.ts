/**
 * The directory decides who may write, over LDAP as on the console.
 *
 * Measured before the change: any account that could bind added, modified,
 * renamed and deleted any object, put itself in Domain Admins, wrote an
 * arbitrary pwdLastSet, objectSid or badPwdCount and created any number of
 * computers.
 *
 * Authorities: MS-ADTS 3.1.1.5 (add, modify, modify DN, delete, constraints),
 * 5.1.3.3 (access check), 3.1.1.3.1.9 (eight hexadecimal digits at the head of
 * the diagnostic), 3.1.1.6.1 and 6.1.1.5.1 (AdminSDHolder); MS-ADSC (default
 * security descriptors), MS-ADA1 to 3 (attribute and property set GUIDs);
 * MS-SAMR 3.1.1.8 (attributes owned by the accounts manager); « Add
 * workstations to domain » for the quota. The rule on pwdLastSet values is
 * written by MS-ADTS 3.1.1.5.3.2 for AD LDS; it is applied here to the domain.
 *
 * 13 of the 15 cases fall before the change. Pass either way: the witness, and
 * the renamed object that keeps its descriptor, because everything was allowed.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { dialLdap, type LdapClient, type LdapOpResult } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

const SECRET = 'P@ssw0rd';
const DSRM = `-SafeModeAdministratorPassword (ConvertTo-SecureString "${SECRET}" -AsPlainText -Force)`;
const PWD = `-AccountPassword (ConvertTo-SecureString "${SECRET}" -AsPlainText -Force)`;
const ROOT = 'DC=lab,DC=local';
const USERS = `CN=Users,${ROOT}`;
const SALES = `OU=Ventes,${ROOT}`;
const DENIED = '00002098: Insufficient access rights to perform the operation.';

type Shell = ReturnType<typeof PowerShellSubShell.create>['subShell'];
type Op = 'add' | 'delete' | 'replace';
const run = async (sh: Shell, line: string): Promise<string> => (await sh.processLine(line)).output.join('\n').trim();

interface Lab { dc: WindowsServer; member: WindowsServer; sh: Shell; shMember: Shell }

async function lab(): Promise<Lab> {
  const dc = new WindowsServer('DC1');
  dc.powerOn();
  dc.setCurrentUser('Administrator');
  const sh = PowerShellSubShell.create(dc).subShell;
  await run(sh, 'Install-WindowsFeature -Name AD-Domain-Services');
  await run(sh, `Install-ADDSForest -DomainName "lab.local" -Force ${DSRM}`);
  const member = new WindowsServer('SRV1');
  member.powerOn();
  member.setCurrentUser('Administrator');
  const sw = new GenericSwitch('switch-generic', 'SW1');
  [dc, member].forEach((machine, index) => {
    new Cable(`c-${index}`).connect(machine.getPorts()[0], sw.getPorts()[index]);
    machine.getPorts()[0].configureIP(new IPAddress(`192.168.60.${10 + index}`), new SubnetMask('255.255.255.0'));
  });
  await run(sh, 'New-ADOrganizationalUnit -Name "Ventes" -ProtectedFromAccidentalDeletion $false');
  for (const name of ['alice', 'bob', 'gerant']) await run(sh, `New-ADUser -Name "${name}" -SamAccountName "${name}" -Enabled $true ${PWD}`);
  await run(sh, `New-ADUser -Name "carol" -SamAccountName "carol" -Path "${SALES}" -Enabled $true ${PWD}`);
  await run(sh, 'New-ADGroup -Name "Equipe" -GroupScope Global');
  await run(sh, 'Add-ADGroupMember -Identity "Account Operators" -Members "gerant"');
  return { dc, member, sh, shMember: PowerShellSubShell.create(member).subShell };
}

function as(l: Lab, account: string): LdapClient {
  const client = dialLdap(l.member.getTcpStack(), '192.168.60.10').client!;
  expect(client.bind(`${account}@lab.local`, SECRET).ok).toBe(true);
  return client;
}

const write = (client: LdapClient, dn: string, op: Op, type: string, ...vals: string[]): LdapOpResult =>
  client.modify(dn, [{ operation: op, modification: { type, values: vals } }]);
const answer = (r: LdapOpResult): [number, string] => [r.result.resultCode, r.result.diagnosticMessage];
const user = (sam: string) => [
  { type: 'objectClass', values: ['top', 'person', 'organizationalPerson', 'user'] },
  { type: 'cn', values: [sam] }, { type: 'sAMAccountName', values: [sam] },
];
const computer = (name: string) => [
  { type: 'objectClass', values: ['top', 'person', 'organizationalPerson', 'user', 'computer'] },
  { type: 'cn', values: [name] }, { type: 'sAMAccountName', values: [`${name}$`] },
];
const delegate = (l: Lab, sam: string, right: string, kind: string, objectType: string, inheritance: string, target = SALES): Promise<string> => run(l.sh, [
  `$sid = [System.Security.Principal.SecurityIdentifier](Get-ADUser "${sam}").SID`,
  `$acl = Get-ACL -Path "AD:\\${target}"`,
  `$acl.AddAccessRule((New-Object System.DirectoryServices.ActiveDirectoryAccessRule($sid, "${right}", "${kind}", [GUID]"${objectType}", "${inheritance}", [GUID]"00000000-0000-0000-0000-000000000000")))`,
  `Set-ACL -Path "AD:\\${target}" -AclObject $acl`,
].join('; '));

const ANY = '00000000-0000-0000-0000-000000000000';
const USER_CLASS = 'bf967aba-0de6-11d0-a285-00aa003049e2';
const DESCRIPTION = 'bf967950-0de6-11d0-a285-00aa003049e2';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
});

describe('LDAP writes are checked against the directory descriptors', () => {
  it('witness: a domain administrator adds, modifies, renames and deletes', async () => {
    const client = as(await lab(), 'Administrator');
    expect(client.add(`CN=dave,${USERS}`, user('dave')).ok).toBe(true);
    expect(write(client, `CN=dave,${USERS}`, 'replace', 'description', 'x').ok).toBe(true);
    expect(client.modifyDN(`CN=dave,${USERS}`, 'CN=david', true, SALES).ok).toBe(true);
    expect(client.delete(`CN=david,${SALES}`).ok).toBe(true);
  });

  it('an ordinary user is refused on every operation, with the Win32 code in the diagnostic', async () => {
    const l = await lab();
    const client = as(l, 'alice');
    expect(answer(client.add(`CN=dave,${USERS}`, user('dave')))).toEqual([50, DENIED]);
    expect(answer(write(client, `CN=bob,${USERS}`, 'replace', 'description', 'x'))).toEqual([50, DENIED]);
    expect(answer(write(client, `CN=Domain Admins,${USERS}`, 'add', 'member', `CN=alice,${USERS}`))).toEqual([50, DENIED]);
    expect(answer(client.modifyDN(`CN=bob,${USERS}`, 'CN=robert', true))).toEqual([50, DENIED]);
    expect(answer(client.delete(`CN=bob,${USERS}`))).toEqual([50, DENIED]);
    expect(await run(l.sh, '(Get-ADUser bob -Properties Description).Description')).toBe('');
  });

  it('a user writes its own personal information, not its public information', async () => {
    const client = as(await lab(), 'alice');
    expect(write(client, `CN=alice,${USERS}`, 'replace', 'telephoneNumber', '1234').ok).toBe(true);
    expect(answer(write(client, `CN=alice,${USERS}`, 'replace', 'title', 'Directrice'))).toEqual([50, DENIED]);
  });

  it('an account operator manages accounts but not the protected ones', async () => {
    const client = as(await lab(), 'gerant');
    expect(client.add(`CN=dave,${USERS}`, user('dave')).ok).toBe(true);
    expect(write(client, `CN=bob,${USERS}`, 'replace', 'description', 'x').ok).toBe(true);
    expect(answer(write(client, `CN=Administrator,${USERS}`, 'replace', 'description', 'x'))).toEqual([50, DENIED]);
    expect(answer(write(client, `CN=Domain Admins,${USERS}`, 'add', 'member', `CN=gerant,${USERS}`))).toEqual([50, DENIED]);
  });

  it('trusting an account for delegation also needs SeEnableDelegationPrivilege', async () => {
    const l = await lab();
    expect(answer(write(as(l, 'gerant'), `CN=bob,${USERS}`, 'replace', 'userAccountControl', '524800'))).toEqual([50, DENIED]);
    expect(write(as(l, 'Administrator'), `CN=bob,${USERS}`, 'replace', 'userAccountControl', '524800').ok).toBe(true);
  });
});

describe('delegated rights', () => {
  it('CreateChild for users creates a user there, not a group nor a user elsewhere', async () => {
    const l = await lab();
    await delegate(l, 'alice', 'CreateChild', 'Allow', USER_CLASS, 'None');
    const client = as(l, 'alice');
    expect(client.add(`CN=dave,${SALES}`, user('dave')).ok).toBe(true);
    expect(answer(client.add(`CN=dave2,${USERS}`, user('dave2')))).toEqual([50, DENIED]);
    expect(answer(client.add(`CN=g,${SALES}`, [{ type: 'objectClass', values: ['top', 'group'] }, { type: 'cn', values: ['g'] }, { type: 'sAMAccountName', values: ['g'] }])))
      .toEqual([50, DENIED]);
  });

  it('WriteProperty on one attribute opens that attribute only', async () => {
    const l = await lab();
    await delegate(l, 'alice', 'WriteProperty', 'Allow', DESCRIPTION, 'All');
    const client = as(l, 'alice');
    expect(write(client, `CN=carol,${SALES}`, 'replace', 'description', 'x').ok).toBe(true);
    expect(answer(write(client, `CN=carol,${SALES}`, 'replace', 'displayName', 'x'))).toEqual([50, DENIED]);
  });

  it('an explicit denial wins over an administrator', async () => {
    const l = await lab();
    await delegate(l, 'Administrator', 'WriteProperty', 'Deny', ANY, 'None', `CN=carol,${SALES}`);
    expect(answer(write(as(l, 'Administrator'), `CN=carol,${SALES}`, 'replace', 'description', 'x'))).toEqual([50, DENIED]);
  });

  it('the descriptor of an object follows it when it is renamed', async () => {
    const l = await lab();
    await delegate(l, 'alice', 'WriteProperty', 'Allow', ANY, 'None', `CN=carol,${SALES}`);
    expect(as(l, 'Administrator').modifyDN(`CN=carol,${SALES}`, 'CN=caroline', true).ok).toBe(true);
    expect(write(as(l, 'alice'), `CN=caroline,${SALES}`, 'replace', 'description', 'x').ok).toBe(true);
  });
});

describe('attributes the server keeps for itself', () => {
  it('pwdLastSet accepts 0 and -1 only, and -1 stores the current time', async () => {
    const l = await lab();
    const client = as(l, 'Administrator');
    const target = `CN=bob,${USERS}`;
    expect(answer(write(client, target, 'replace', 'pwdLastSet', '133500000000000000'))).toEqual([19, '00000057: The parameter is incorrect.']);
    expect(write(client, target, 'replace', 'pwdLastSet', '0').ok).toBe(true);
    expect(await run(l.sh, '(Get-ADUser bob -Properties pwdLastSet).pwdLastSet')).toBe('0');
    expect(write(client, target, 'replace', 'pwdLastSet', '-1').ok).toBe(true);
    expect(Number(await run(l.sh, '(Get-ADUser bob -Properties pwdLastSet).pwdLastSet'))).toBeGreaterThan(130_000_000_000_000_000);
  });

  it('objectSid and badPwdCount belong to the accounts manager, even for an administrator', async () => {
    const client = as(await lab(), 'Administrator');
    const owned = '0000209A: Access to the attribute is not permitted because the attribute is owned by the Security Accounts Manager (SAM).';
    expect(answer(write(client, `CN=bob,${USERS}`, 'replace', 'badPwdCount', '0'))).toEqual([53, owned]);
    expect(answer(write(client, `CN=bob,${USERS}`, 'replace', 'objectSid', 'S-1-5-21-1-2-3-500'))).toEqual([53, owned]);
  });

  it('a password change needs the old password, a reset needs the reset right', async () => {
    const l = await lab();
    const client = as(l, 'alice');
    const own = `CN=alice,${USERS}`;
    const change = (old: string): LdapOpResult => client.modify(own, [
      { operation: 'delete', modification: { type: 'userPassword', values: [old] } },
      { operation: 'add', modification: { type: 'userPassword', values: ['N0uveau!Secret'] } },
    ]);
    expect(answer(write(client, own, 'replace', 'userPassword', 'N0uveau!Secret'))).toEqual([50, DENIED]);
    expect(answer(change('Faux!Secret1'))).toEqual([19, '00000056: The specified network password is not correct.']);
    expect(change(SECRET).ok).toBe(true);
    expect(write(as(l, 'gerant'), `CN=bob,${USERS}`, 'replace', 'userPassword', 'N0uveau!Secret').ok).toBe(true);
  });
});

describe('joining computers', () => {
  it('an ordinary user creates computers up to ms-DS-MachineAccountQuota', async () => {
    const l = await lab();
    expect(write(as(l, 'Administrator'), ROOT, 'replace', 'ms-DS-MachineAccountQuota', '1').ok).toBe(true);
    const client = as(l, 'alice');
    expect(client.add(`CN=PC1,CN=Computers,${ROOT}`, computer('PC1')).ok).toBe(true);
    const [code, text] = answer(client.add(`CN=PC2,CN=Computers,${ROOT}`, computer('PC2')));
    expect([code, text.slice(0, 54)]).toEqual([53, '0000216D: Your computer could not be joined to the dom']);
    const creator = await run(l.sh, "(Get-ADComputer PC1 -Properties 'mS-DS-CreatorSID').'mS-DS-CreatorSID'.Value");
    expect(creator).toMatch(/^S-1-5-21-/);
    expect(creator).toBe(await run(l.sh, '(Get-ADUser alice).SID.Value'));
  });

  it('Add-Computer works for an ordinary user, and fails once the right is withdrawn', async () => {
    const l = await lab();
    const join = 'Add-Computer -DomainName lab.local -Credential "alice:P@ssw0rd" -Server 192.168.60.10';
    l.dc.userRights.assign('SeMachineAccountPrivilege', []);
    expect(await run(l.shMember, join)).toContain('Insufficient access rights to perform the operation.');
    l.dc.userRights.assign('SeMachineAccountPrivilege', ['S-1-5-11']);
    expect(await run(l.shMember, join)).not.toMatch(/failed|denied|Insufficient/);
    expect(await run(l.sh, '(Get-ADComputer SRV1).Name')).toBe('SRV1');
  });
});

it('a remote cmdlet shows the Win32 text of the refusal', async () => {
  const l = await lab();
  await run(l.shMember, 'Install-WindowsFeature -Name AD-Domain-Services');
  await run(l.shMember, `Install-ADDSForest -DomainName "autre.local" -Force ${DSRM}`);
  const out = await run(l.shMember, 'Set-ADAccountControl -Identity bob -PasswordNeverExpires $true -Server "192.168.60.10" -AuthType Basic -Credential "alice:P@ssw0rd"');
  expect(out).toContain('Insufficient access rights to perform the operation.');
  expect(out).not.toContain('00002098');
});
