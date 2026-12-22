/**
 * Probe — what the RDP-Tcp listener demands before it shows a logon screen: `UserAuthentication` (Network Level
 * Authentication), `SecurityLayer`, and what each choice writes in the Security log.
 *
 * Measured before the change: the server answered PROTOCOL_HYBRID to every client, whatever it asked for and whatever the
 * registry said; neither value existed in `RDP-Tcp`; no session was ever listed before a logon; a failed NLA wrote a 4625
 * of type 10; a successful NLA wrote one 4624 (type 10) instead of two; a reconnection wrote none.
 *
 * Authorities. Protocol flags, failure codes (SSL_REQUIRED 1, SSL_NOT_ALLOWED 2, HYBRID_REQUIRED 5) and the key schedule of
 * standard RDP security: FreeRDP 2.6.1, libfreerdp/core/nego.h, nego.c and security.c. "On Windows Server 2012 and Windows 8,
 * Network Level Authentication is enforced by default" and the policy that overrides the registry: Microsoft Learn, policy
 * CSP RemoteDesktopServices / ADMX_TerminalServer (TS_USER_AUTHENTICATION_POLICY). SecurityLayer 0/1/2 and its default 1:
 * Microsoft Learn, Microsoft-Windows-TerminalServices-RDP-WinStationExtensions. The Security log of an NLA connection
 * (4624 type 3, then 4624 type 10, both again on a reconnection, 4634 type 3 at the disconnection): captured events of
 * "RDP Direct Connection with NLA RDS Session Host Event Logs", TechNet wiki 37854.
 *
 * Discrimination: the file imports modules that do not exist before the change, so it cannot run on the previous tree.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { CertificateVerifier } from '@/network/pki/CertificateVerifier';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { getDefaultScheduler } from '@/events/Scheduler';
import { RdpClientConnection } from '@/network/devices/windows/server/rdp/RdpClient';
import {
  HYBRID_REQUIRED_BY_SERVER, PROTOCOL_HYBRID, PROTOCOL_RDP, PROTOCOL_SSL, SSL_NOT_ALLOWED_BY_SERVER, SSL_REQUIRED_BY_SERVER,
} from '@/network/devices/windows/server/rdp/RdpNegotiation';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const SERVER = '192.168.95.10';
const RDP_TCP = 'HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server\\WinStations\\RDP-Tcp';
const POLICY = 'HKLM:\\Software\\Policies\\Microsoft\\Windows NT\\Terminal Services';
const PASSWORD = 'Bureau-Distant-2024!';

async function buildLab() {
  const server = new WindowsServer('SRV1');
  const client = new WindowsPC('windows-pc', 'PC1');
  const sw = new CiscoSwitch('switch-cisco', 'SW1');
  new Cable('c1').connect(server.getPorts()[0], sw.getPort('FastEthernet0/1')!);
  new Cable('c2').connect(client.getPorts()[0], sw.getPort('FastEthernet0/2')!);
  const mask = new SubnetMask('255.255.255.0');
  server.getPorts()[0].configureIP(new IPAddress(SERVER), mask);
  client.getPorts()[0].configureIP(new IPAddress('192.168.95.20'), mask);
  server.setCurrentUser('Administrator');
  const shell = PowerShellSubShell.create(server as never).subShell;
  const srv = async (line: string): Promise<string> => (await shell.processLine(line)).output.join('\n');
  await srv('Set-ItemProperty -Path "HKLM:\\System\\CurrentControlSet\\Control\\Terminal Server" -Name fDenyTSConnections -Value 0');
  await srv(`net user alice ${PASSWORD}`);
  await srv('net localgroup "Remote Desktop Users" alice /add');
  const dial = (): RdpClientConnection => RdpClientConnection.dial(client.getTcpStack(), SERVER, 3389)!;
  return { server, client, srv, dial };
}

const trustAnyPeer = { verifier: new CertificateVerifier({ trustAnchors: [] }), allowUntrustedPeer: true };
const settle = <T,>(work: Promise<T>): Promise<T> => {
  const scheduler = getDefaultScheduler() as { advanceUntilSettled?: <R>(pending: Promise<R>) => Promise<R> };
  return scheduler.advanceUntilSettled === undefined ? work : scheduler.advanceUntilSettled(work);
};

const logons = (server: WindowsServer): string[] => (server.eventLog.getEntriesStructured('Security', { newest: 200 }) ?? [])
  .filter((entry) => [4624, 4625, 4634].includes(entry.eventId) && entry.data?.TargetUserName === 'alice')
  .map((entry) => `${entry.eventId} ${entry.data?.LogonType}`)
  .reverse();

describe('RDP-Tcp: security negotiation, Network Level Authentication and the logon screen', () => {
  beforeEach(() => restoreProductionDefaults());

  it('requires NLA out of the box and shows both values in the registry', async () => {
    const { srv, dial } = await buildLab();
    expect(await srv(`Get-ItemProperty "${RDP_TCP}" | Format-List UserAuthentication,SecurityLayer`)).toMatch(/UserAuthentication : 1\nSecurityLayer {6}: 1/);
    expect(dial().negotiate(PROTOCOL_HYBRID | PROTOCOL_SSL)).toEqual({ kind: 'selected', protocol: PROTOCOL_HYBRID });
    expect(dial().negotiate(PROTOCOL_SSL)).toEqual({ kind: 'failure', code: HYBRID_REQUIRED_BY_SERVER });
    expect(dial().negotiate(PROTOCOL_RDP)).toEqual({ kind: 'failure', code: HYBRID_REQUIRED_BY_SERVER });
  });

  it('without NLA, SecurityLayer decides what a client may negotiate', async () => {
    const { srv, dial } = await buildLab();
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name UserAuthentication -Value 0`);
    expect(dial().negotiate(PROTOCOL_HYBRID | PROTOCOL_SSL)).toEqual({ kind: 'selected', protocol: PROTOCOL_HYBRID });
    expect(dial().negotiate(PROTOCOL_SSL)).toEqual({ kind: 'selected', protocol: PROTOCOL_SSL });
    expect(dial().negotiate(PROTOCOL_RDP)).toEqual({ kind: 'selected', protocol: PROTOCOL_RDP });
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name SecurityLayer -Value 2`);
    expect(dial().negotiate(PROTOCOL_RDP)).toEqual({ kind: 'failure', code: SSL_REQUIRED_BY_SERVER });
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name SecurityLayer -Value 0`);
    expect(dial().negotiate(PROTOCOL_SSL)).toEqual({ kind: 'failure', code: SSL_NOT_ALLOWED_BY_SERVER });
  });

  it('the group policy value wins over the one of RDP-Tcp', async () => {
    const { srv, dial } = await buildLab();
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name UserAuthentication -Value 0`);
    await srv(`New-Item "${POLICY}" -Force`);
    await srv(`Set-ItemProperty "${POLICY}" -Name UserAuthentication -Value 1 -Type DWord`);
    expect(dial().negotiate(PROTOCOL_SSL)).toEqual({ kind: 'failure', code: HYBRID_REQUIRED_BY_SERVER });
  });

  it('a wrong password at NLA is a 4625 of type 3 and leaves no session', async () => {
    const { server, srv, dial } = await buildLab();
    const connection = dial();
    connection.negotiate(PROTOCOL_HYBRID);
    connection.startTls(trustAnyPeer);
    expect(connection.authenticate({ username: 'alice', password: 'azerty' })).toMatchObject({ ok: false, failure: 'bad-password' });
    expect(logons(server)).toEqual(['4625 3']);
    expect(await srv('qwinsta')).not.toMatch(/rdp-tcp#/);
  });

  it('a successful NLA connection writes 4624 type 3 then type 10, and again when the session is resumed', async () => {
    const { server, client } = await buildLab();
    const enter = () => client.openRdpDesktop(SERVER, 3389, 'alice', PASSWORD);
    const first = enter();
    expect(logons(server)).toEqual(['4624 3', '4624 10']);
    if (first === null || 'stage' in first) throw new Error('no session');
    first.desktop.close();
    expect(logons(server)).toEqual(['4624 3', '4624 10', '4634 3']);
    const second = enter();
    expect(second).toMatchObject({ ok: true, sessionId: first.sessionId });
    expect(logons(server)).toEqual(['4624 3', '4624 10', '4634 3', '4624 3', '4624 10']);
  });

  it.each([['TLS', PROTOCOL_SSL], ['standard RDP security', PROTOCOL_RDP]])('without NLA, %s gives a session and a logon screen to a stranger', async (_name, protocol) => {
    const { server, srv, dial } = await buildLab();
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name UserAuthentication -Value 0`);
    const connection = dial();
    expect(connection.negotiate(protocol)).toEqual({ kind: 'selected', protocol });
    if (protocol === PROTOCOL_RDP) expect(connection.startStandardSecurity()).toBe(true);
    else expect(connection.startTls(trustAnyPeer)?.subject).toBe('CN=SRV1');
    expect(connection.logon({})).toEqual({ kind: 'session', sessionId: 2 });
    expect(await srv('qwinsta')).toMatch(/^ rdp-tcp#0\s+2 {2}Conn {4}rdpwd$/m);
    expect(await srv('quser')).not.toMatch(/rdp-tcp#/);
    const desktop = connection.remoteDesktop();
    expect((await settle(desktop.open())).pending).toEqual({ kind: 'text', promptText: 'User name: ' });
    expect((await settle(desktop.answer('alice'))).pending).toEqual({ kind: 'password', promptText: 'Password: ' });
    const refused = await settle(desktop.answer('azerty'));
    expect(refused).toMatchObject({ output: 'The user name or password is incorrect.', closed: false });
    await settle(desktop.answer('alice'));
    const opened = await settle(desktop.answer(PASSWORD));
    expect(opened).toMatchObject({ pending: null, closed: false });
    expect(opened.output).toContain('PowerShell 7.6');
    expect((await settle(desktop.type('whoami'))).output).toBe('SRV1\\alice');
    expect(logons(server)).toEqual(['4625 10', '4624 10']);
    expect(await srv('quser')).toMatch(/^ alice\s+rdp-tcp#0\s+2 {2}Active/m);
  });

  it('a stranger who leaves the logon screen leaves no session behind', async () => {
    const { srv, dial } = await buildLab();
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name UserAuthentication -Value 0`);
    const connection = dial();
    connection.negotiate(PROTOCOL_SSL);
    connection.startTls(trustAnyPeer);
    connection.logon({});
    connection.close();
    expect(await srv('qwinsta')).not.toMatch(/rdp-tcp#/);
  });

  it('standard RDP security updates its keys after 4096 packets', async () => {
    const { srv, dial } = await buildLab();
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name UserAuthentication -Value 0`);
    const connection = dial();
    connection.negotiate(PROTOCOL_RDP);
    connection.startStandardSecurity();
    connection.logon({});
    const desktop = connection.remoteDesktop();
    for (let packet = 0; packet < 4100; packet++) await desktop.answer('');
    expect((await desktop.answer('alice')).pending).toEqual({ kind: 'password', promptText: 'Password: ' });
  });

  it('mstsc reaches a server that only speaks standard RDP security', async () => {
    const { client, srv } = await buildLab();
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name UserAuthentication -Value 0`);
    await srv(`Set-ItemProperty "${RDP_TCP}" -Name SecurityLayer -Value 0`);
    const connection = client.openRdpDesktop(SERVER, 3389, 'alice', PASSWORD);
    if (connection === null || 'stage' in connection) throw new Error('no session');
    expect((await settle(connection.desktop.open())).output).toContain('PowerShell 7.6');
  });
});
