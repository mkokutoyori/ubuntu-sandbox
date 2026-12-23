/*
 * Probe: `config user ldap` always did a simple bind of `<cnid>=<user>,<dn>` on TCP 389, whatever the object said. `set type regular` (service
 * account, then a search under `dn`), `set port`, `set secure ldaps|starttls`, `set secondary-server` and a `user group` whose `config match`
 * names a directory group were stored, rendered and ignored (rule 6); `set ca-cert`, `set server-identity-check`, `set search-type` and
 * `set group-object-filter` were refused; a user of the directory not declared in `user local` could not log in at all; `set type ldap` in
 * `user local` was stored as a password account; `diagnose test authserver ldap|radius` answered "not built".
 * Authority: docs.fortinet.com FortiOS 7.6.2 administration guide, pages 102264 (bind types, certificate and identity checks), 29900 (remote
 * groups), 6.2.0 cookbook 107067 (`authenticate 'nuser' against 'ldap-ad' succeeded!`, `Group membership(s) - ...`, `search-type recursive`),
 * CLI reference 7.6.7 `config user ldap`; the failure line is the 7.6.2 capture; Fortinet-Group-Name (12356/1) is FreeRADIUS 3.2.1
 * share/dictionary.fortinet.
 * The directory itself refused a simple bind whose DN has a CN different from the sAMAccountName (it took the CN for the account name) and accepted
 * a DN that names no entry; both are read from the tree now.
 * The directory is a real AD DS forest of the simulator, asked over the cable.
 * Discriminated with git stash on src/network: 12 of 14 fall; the two that pass either way are the witness (the directory knows the account)
 * and the simple bind with a DN built from the user name.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { FortiShell } from '@/network/devices/firewall/vendors/fortios/FortiShell';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { certToPem } from '@/network/pki/pem';
import { flat } from './_fortiCertificateLab';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { selfSignedLdapCert } from '@/network/devices/windows/server/ad/ldap/ldapStartTls';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); EquipmentRegistry.resetInstance();
});

const CLIENT = '192.168.1.10';
const DC = '10.9.0.5';
const BASE = 'DC=clairval,DC=lan';
const AGENCE = `OU=Agence,${BASE}`;
const PASSWORD = 'Guichet#2026';
const secure = (text: string) => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;

async function lab(options: readonly string[] = []) {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const sh = new FortiShell(fw);
  const dc = new WindowsServer('SRV-AD', 0, 0);
  for (const device of [fw, dc]) device.powerOn();
  new Cable('a').connect(fw.getPort('port2')!, dc.getPort('eth0')!);
  const { subShell: ps } = PowerShellSubShell.create(dc);
  for (const command of [
    `New-NetIPAddress -InterfaceAlias "Ethernet 0" -IPAddress ${DC} -PrefixLength 24 -DefaultGateway 10.9.0.1`,
    'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools',
    `Install-ADDSForest -DomainName "clairval.lan" -SafeModeAdministratorPassword ${secure('P@ssw0rd!2026')} -InstallDns -Force`,
    `New-ADOrganizationalUnit -Name "Agence" -Path "${BASE}"`,
    `New-ADGroup -Name "GG-Guichet" -GroupScope Global -Path "${AGENCE}"`,
    `New-ADGroup -Name "GG-Clairval" -GroupScope Global -Path "${AGENCE}"`,
    `New-ADUser -Name "Rosalie Menard" -SamAccountName rmenard -Path "${AGENCE}" -AccountPassword ${secure(PASSWORD)} -Enabled $true`,
    `New-ADUser -Name "Hugo Delmas" -SamAccountName hdelmas -Path "${AGENCE}" -AccountPassword ${secure(PASSWORD)} -Enabled $true`,
    `New-ADUser -Name "svc-fortigate" -SamAccountName svc-fortigate -Path "CN=Users,${BASE}" -AccountPassword ${secure('Lecture#2026')} -Enabled $true`,
    'Add-ADGroupMember -Identity "GG-Guichet" -Members rmenard',
    'Add-ADGroupMember -Identity "GG-Clairval" -Members "GG-Guichet"',
  ]) await ps.processLine(command);
  const type = (...lines: string[]) => lines.map(line => sh.execute(line)).join('\n');
  type('config system interface', 'edit "port1"', 'set mode static', 'set ip 192.168.1.1 255.255.255.0', 'next',
    'edit "port2"', 'set mode static', 'set ip 10.9.0.1 255.255.255.0', 'next', 'end');
  const refused = type('config user ldap', 'edit "AD"', `set server "${DC}"`, 'set cnid "sAMAccountName"', `set dn "${BASE}"`,
    'set type regular', `set username "CN=svc-fortigate,CN=Users,${BASE}"`, 'set password "Lecture#2026"', ...options, 'next', 'end');
  type('config user group', 'edit "AD-GUICHET"', 'set member "AD"', 'config match', 'edit 1', 'set server-name "AD"',
    `set group-name "CN=GG-Guichet,${AGENCE}"`, 'next', 'end', 'next', 'edit "AD-CLAIRVAL"', 'set member "AD"', 'config match', 'edit 1',
    'set server-name "AD"', `set group-name "CN=GG-Clairval,${AGENCE}"`, 'next', 'end', 'next', 'end');
  const ask = async (line: string) => { const now = sh.execute(line); return (await sh.takePendingAsync()) ?? now; };
  return { fw, sh, dc, type, ask, refused, ps };
}

const login = (fw: FortiGate, username: string, password: string) => fw.getAuthPortal().authenticate(CLIENT, { username, password });

describe('config user ldap asks the directory what it says it asks', () => {
  it('witness: the directory knows the account and its password', async () => {
    const { dc } = await lab();
    expect(dc.getDirectoryStore()!.getBindCheck().checkBind('rmenard', PASSWORD)).toBe(true);
  });

  it('a simple bind still builds the DN from the user name', async () => {
    const { ask } = await lab(['set type simple', 'set cnid "cn"', `set dn "${AGENCE}"`]);
    expect(await ask(`diagnose test authserver ldap AD "Rosalie Menard" ${PASSWORD}`)).not.toContain('failed');
  });

  it('a regular bind finds the user anywhere under the base DN and prints its groups', async () => {
    const { ask } = await lab();
    expect(await ask(`diagnose test authserver ldap AD rmenard ${PASSWORD}`))
      .toBe(`authenticate 'rmenard' against 'AD' succeeded!\nGroup membership(s) - CN=Domain Users,CN=Users,${BASE}\n${' '.repeat(22)}CN=GG-Guichet,${AGENCE}`);
  });

  it('a wrong password, an unknown user and a wrong service account all fail', async () => {
    const { ask, type } = await lab();
    expect(await ask('diagnose test authserver ldap AD rmenard nope')).toBe("authenticate 'rmenard' against 'AD' failed!");
    expect(await ask(`diagnose test authserver ldap AD nobody ${PASSWORD}`)).toBe("authenticate 'nobody' against 'AD' failed!");
    type('config user ldap', 'edit "AD"', 'set password "wrong"', 'next', 'end');
    expect(await ask(`diagnose test authserver ldap AD rmenard ${PASSWORD}`)).toBe("authenticate 'rmenard' against 'AD' failed!");
  });

  it('search-type recursive adds the groups of the groups', async () => {
    const { ask, refused } = await lab(['set search-type recursive']);
    expect(refused).not.toContain('fail');
    expect(await ask(`diagnose test authserver ldap AD rmenard ${PASSWORD}`)).toContain(`CN=GG-Clairval,${AGENCE}`);
  });

  it('group-member-check group-object searches the groups that list the user', async () => {
    const { ask } = await lab(['set group-member-check group-object', 'set group-object-filter "(objectClass=group)"', `set group-search-base "${AGENCE}"`]);
    expect(await ask(`diagnose test authserver ldap AD rmenard ${PASSWORD}`)).toContain(`Group membership(s) - CN=GG-Guichet,${AGENCE}`);
  });

  it('the portal admits an undeclared directory user into the matching group only', async () => {
    const { fw } = await lab();
    expect(await login(fw, 'rmenard', PASSWORD)).toEqual({ ok: true, user: 'rmenard', groups: ['AD-GUICHET'] });
    expect(fw.getIdentityTable().lookup(CLIENT)).toMatchObject({ user: 'rmenard', source: 'ldap', server: 'AD', groups: ['AD-GUICHET'] });
    expect(await login(fw, 'hdelmas', PASSWORD)).toEqual({ ok: true, user: 'hdelmas', groups: [] });
    expect((await login(fw, 'rmenard', 'nope')).ok).toBe(false);
  });

  it('a user local of type ldap asks its server', async () => {
    const { fw, type } = await lab();
    type('config user local', 'edit "hdelmas"', 'set type ldap', 'set ldap-server "AD"', 'next', 'end',
      'config user group', 'edit "NOMMES"', 'set member "hdelmas"', 'next', 'end');
    expect(await login(fw, 'hdelmas', PASSWORD)).toEqual({ ok: true, user: 'hdelmas', groups: ['NOMMES'] });
    expect((await login(fw, 'hdelmas', '')).ok).toBe(false);
  });

  it('the port is the declared one', async () => {
    const { ask } = await lab(['set port 390']);
    expect(await ask(`diagnose test authserver ldap AD rmenard ${PASSWORD}`)).toContain('failed!');
  });

  it('a silent primary hands over to secondary-server', async () => {
    const { ask } = await lab(['set server "10.9.0.77"', `set secondary-server "${DC}"`]);
    expect(await ask(`diagnose test authserver ldap AD rmenard ${PASSWORD}`)).toContain('succeeded!');
  });

  it.each([['ldaps', 636], ['starttls', 389]])('%s protects the bind on port %i', async (mode, port) => {
    const { ask, dc, fw } = await lab([`set secure ${mode}`]);
    const seen: number[] = [];
    const carried: string[] = [];
    const stack = dc as unknown as { handleFrame(iface: string, frame: { payload?: { payload?: { destinationPort?: number; payload?: unknown } } }): void };
    const original = stack.handleFrame.bind(dc);
    stack.handleFrame = (iface, frame) => {
      const segment = frame.payload?.payload;
      if (segment?.destinationPort !== undefined) seen.push(segment.destinationPort);
      carried.push(segment?.payload instanceof Uint8Array ? String.fromCharCode(...segment.payload) : JSON.stringify(segment?.payload ?? ''));
      original(iface, frame);
    };
    expect(await ask(`diagnose test authserver ldap AD rmenard ${PASSWORD}`)).toContain('succeeded!');
    expect(new Set(seen)).toEqual(new Set([port]));
    expect(carried.join('')).not.toContain(PASSWORD);
  });

  it('ca-cert accepts only its own signer, and server-identity-check compares the name', async () => {
    const { ask, type, dc } = await lab(['set secure ldaps']);
    const tryLogin = () => ask(`diagnose test authserver ldap AD rmenard ${PASSWORD}`);
    const authority = (name: string, certificate: X509Certificate) => type('config vpn certificate ca', `edit "${name}"`,
      `set ca "${flat(certToPem(certificate))}"`, 'next', 'end');
    const directory = (...lines: string[]) => type('config user ldap', 'edit "AD"', ...lines, 'next', 'end');
    expect(await tryLogin()).toContain('succeeded!');
    authority('AUTRE', selfSignedLdapCert('autre.clairval.lan').cert);
    authority('CLAIRVAL', (dc as unknown as { ldapStartTlsIdentity: { cert: X509Certificate } }).ldapStartTlsIdentity.cert);
    directory('set ca-cert "AUTRE"', 'set server-identity-check disable');
    expect(await tryLogin()).toContain('failed!');
    directory('set ca-cert "CLAIRVAL"');
    expect(await tryLogin()).toContain('succeeded!');
    directory('set server-identity-check enable');
    expect(await tryLogin()).toContain('failed!');
  });
});

describe('a RADIUS group match reads Fortinet-Group-Name', () => {
  it('the user enters the group whose name the server returned, and the test command prints it', async () => {
    const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
    const sh = new FortiShell(fw);
    const aaa = new LinuxServer('linux-server', 'AAA', 0, 0);
    for (const device of [fw, aaa]) device.powerOn();
    new Cable('a').connect(fw.getPort('port2')!, aaa.getPort('eth0')!);
    const ask = async (line: string) => { const now = sh.execute(line); return (await sh.takePendingAsync()) ?? now; };
    for (const line of ['config system interface', 'edit "port2"', 'set mode static', 'set ip 10.9.0.1 255.255.255.0', 'next', 'end']) sh.execute(line);
    for (const command of ['ip link set eth0 up', `ip addr add ${DC}/24 dev eth0`]) await aaa.executeCommand(command);
    aaa.getRadiusServer().setSharedSecret('testing123');
    aaa.getRadiusServer().addUser('rmenard', PASSWORD, [{ type: 'vendor-specific', value: 'guichet', vendor: { id: 12356, type: 1 } }]);
    for (const line of ['config user radius', 'edit "RAD"', `set server "${DC}"`, 'set secret "testing123"', 'next', 'end',
      'config user group', 'edit "OK"', 'set member "RAD"', 'config match', 'edit 1', 'set server-name "RAD"', 'set group-name "guichet"', 'next', 'end', 'next',
      'edit "AUTRE"', 'set member "RAD"', 'config match', 'edit 1', 'set server-name "RAD"', 'set group-name "direction"', 'next', 'end', 'next', 'end']) sh.execute(line);
    const answer = await ask(`diagnose test authserver radius RAD pap rmenard ${PASSWORD}`);
    expect(answer).toMatch(/^authenticate 'rmenard' against 'pap' succeeded, server=primary assigned_rad_session_id=\d+ session_timeout=0 secs idle_timeout=0 secs!\nGroup membership\(s\) - guichet$/);
    expect(await login(fw, 'rmenard', PASSWORD)).toEqual({ ok: true, user: 'rmenard', groups: ['OK'] });
  });
});
