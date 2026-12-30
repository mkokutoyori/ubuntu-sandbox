/*
 * LDAP server groups of the ASA against a Windows directory, over real frames: scope, naming attribute, login DN, SSL, attribute map.
 * Authority: ASA command reference (aaa-server protocol ldap, ldap-base-dn, ldap-scope, ldap-naming-attribute, ldap-login-dn,
 * ldap-login-password, ldap-over-ssl, server-port, server-type, ldap attribute-map, map-name, map-value; privilege: mapping of
 * CVPN3000-Privilege-Level). Before the change `protocol ldap` was refused: every case falls but the witness (the directory answers).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { Cable } from '@/network/hardware/Cable';
import type { IPv4Packet } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { framesSentOn } from '../../../support/wireWatch';
import { resetLab } from '../../../support/asaTunnelLab';

beforeEach(() => { resetLab(); EquipmentRegistry.resetInstance(); });

const DC = '10.9.0.5';
const BASE = 'DC=clairval,DC=lan';
const PASSWORD = 'Guichet#2026';
const REFUSED = /ERROR: %/;
const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;

async function type(fw: AsaFirewall, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await fw.executeCommand(line);
  return last;
}

const SERVER = [`ldap-base-dn ${BASE}`, 'ldap-scope subtree', 'ldap-naming-attribute sAMAccountName', `ldap-login-dn CN=svc-asa,CN=Users,${BASE}`, 'ldap-login-password Lecture#2026', 'server-type microsoft'];

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const dc = new WindowsServer('SRV-AD', 0, 0);
  dc.powerOn();
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, dc.getPort('eth0')!);
  const { subShell: ps } = PowerShellSubShell.create(dc);
  for (const command of [
    `New-NetIPAddress -InterfaceAlias "Ethernet 0" -IPAddress ${DC} -PrefixLength 24 -DefaultGateway 10.9.0.1`, 'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools',
    `Install-ADDSForest -DomainName "clairval.lan" -SafeModeAdministratorPassword ${secure('P@ssw0rd!2026')} -InstallDns -Force`, `New-ADOrganizationalUnit -Name "Agence" -Path "${BASE}"`,
    `New-ADUser -Name "Rosalie Menard" -SamAccountName rmenard -Title "Reseau" -Path "OU=Agence,${BASE}" -AccountPassword ${secure(PASSWORD)} -Enabled $true`,
    `New-ADUser -Name "svc-asa" -SamAccountName svc-asa -Path "CN=Users,${BASE}" -AccountPassword ${secure('Lecture#2026')} -Enabled $true`,
  ]) await ps.processLine(command);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.9.0.1 255.255.255.0', 'no shutdown', 'exit',
    'aaa-server DIR protocol ldap', 'exit', `aaa-server DIR (inside) host ${DC}`, ...SERVER, ...settings, 'exit');
  const test = (user: string, password: string): Promise<string> => type(fw, `test aaa-server authentication DIR host ${DC} username ${user} password ${password}`);
  return { fw, dc, test };
}

describe('LDAP server group of the ASA', () => {
  it('witness: the directory knows the account', async () => {
    const { dc } = await lab();
    expect(dc.getDirectoryStore()!.getBindCheck().checkBind('rmenard', PASSWORD)).toBe(true);
  });

  it('finds the user under the base, and refuses the wrong ones', async () => {
    const { fw, test } = await lab();
    const frames = framesSentOn(fw as unknown as Equipment, 'GigabitEthernet0/0');
    expect(await test('rmenard', PASSWORD)).toContain('INFO: Authentication Successful');
    expect(frames.some(({ payload }) => ((payload as IPv4Packet).payload as { destinationPort?: number })?.destinationPort === 389)).toBe(true);
    expect(await test('rmenard', 'nope')).toContain('ERROR: Authentication Rejected');
    expect(await test('nobody', PASSWORD)).toContain('ERROR: Authentication Rejected');
    const view = await type(fw, 'show aaa-server DIR');
    expect(view).toContain('Server Protocol: LDAP');
    expect(view).toContain('Server port: 389');
    expect(view).toMatch(/Number of accepts +1\nNumber of rejects +2/);
  });

  it('searches one level only unless told otherwise', async () => {
    const { fw, test } = await lab('no ldap-scope');
    expect(await test('rmenard', PASSWORD)).toContain('ERROR: Authentication Rejected');
    await type(fw, `aaa-server DIR (inside) host ${DC}`, `ldap-base-dn OU=Agence,${BASE}`, 'exit');
    expect(await test('rmenard', PASSWORD)).toContain('INFO: Authentication Successful');
  });

  it('uses SSL on its own port, and hides the password', async () => {
    const { fw, test } = await lab('ldap-over-ssl enable');
    const frames = framesSentOn(fw as unknown as Equipment, 'GigabitEthernet0/0');
    expect(await test('rmenard', PASSWORD)).toContain('INFO: Authentication Successful');
    const segments = frames.map(({ payload }) => (payload as IPv4Packet).payload as { destinationPort?: number; payload?: unknown }).filter((segment) => segment?.destinationPort !== undefined);
    expect(new Set(segments.map(({ destinationPort }) => destinationPort))).toEqual(new Set([636]));
    expect(segments.map(({ payload }) => (payload instanceof Uint8Array ? String.fromCharCode(...payload) : '')).join('')).not.toContain(PASSWORD);
    expect(await type(fw, 'show aaa-server DIR')).toContain('Server port: 636');
  });

  it('turns a directory attribute into a privilege level', async () => {
    const { fw } = await lab('exit', 'ldap attribute-map RIGHTS', 'map-name title CVPN3000-Privilege-Level', 'map-value title Reseau 7', 'exit', `aaa-server DIR (inside) host ${DC}`, 'ldap-attribute-map RIGHTS');
    const { groups } = fw.aaaServers();
    const verdict = await fw.aaaServers().authenticate(groups.get('DIR')!, 'rmenard', PASSWORD, 'login');
    expect(verdict).toMatchObject({ accepted: true, attributes: { privilege: 7 } });
  });

  it('renders, refuses and clears its lines', async () => {
    const { fw } = await lab('exit', 'ldap attribute-map RIGHTS', 'map-name title CVPN3000-Privilege-Level', 'map-value title "Reseau local" 7', 'exit', `aaa-server DIR (inside) host ${DC}`, 'ldap-attribute-map RIGHTS');
    const shown = (await type(fw, 'show running-config')).split('\n');
    const at = shown.indexOf('ldap attribute-map RIGHTS');
    expect(shown.slice(at, at + 3)).toEqual(['ldap attribute-map RIGHTS', '  map-name  title CVPN3000-Privilege-Level', '  map-value title "Reseau local" 7']);
    expect(shown.filter((line) => line.startsWith(' ldap') || line.startsWith(' server-type'))).toEqual([` ldap-base-dn ${BASE}`, ' ldap-scope subtree', ' ldap-naming-attribute sAMAccountName', ' ldap-login-password Lecture#2026',
      ` ldap-login-dn CN=svc-asa,CN=Users,${BASE}`, ' server-type microsoft', ' ldap-attribute-map RIGHTS']);
    for (const line of ['no ldap attribute-map RIGHTS', 'aaa accounting ssh console DIR']) expect(await type(fw, line), line).toMatch(REFUSED);
    expect(await type(fw, `aaa-server DIR (inside) host ${DC}`, 'ldap-attribute-map NONE')).toMatch(REFUSED);
    await type(fw, 'exit', 'clear configure aaa-server');
    expect(await type(fw, 'show running-config aaa-server')).toBe('');
  });
});
