/*
 * Probe: on a FortiGate, a phase 1 presents ITS certificate, and bringing one tunnel up leaves the others armed. Two gaps:
 *   - the certificate of the FIRST phase 1 in `authmethod signature` was presented on every signing tunnel, so a hub holding one
 *     certificate per partner was refused by the partner that trusts only the second authority, while `show` displayed the right one;
 *   - bringing a tunnel up (`diagnose vpn ike gateway clear name X`, `diagnose vpn tunnel up X`) reprogrammed the whole IKE engine
 *     without the certificates nor the users, so the EAP server of every other tunnel was gone and a Windows client was refused.
 * The certificate configuration is now carried by the crypto-map entry of the tunnel, and every caller programs the engine the same way.
 * Before the change 4 of 6 cases fell (git stash on src/network). Witnesses, passing either way: the partner of the first signing
 * tunnel, and the Windows client when no other tunnel was touched.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Cable } from '@/network/hardware/Cable';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { LinuxPC } from '@/network/devices/LinuxPC';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { CertificateAuthority } from '@/network/pki/CertificateAuthority';
import { certToPem } from '@/network/pki/pem';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { type } from '@/__tests__/support/strongswanDialupLab';
import { fortigateEapDialupGateway, EAP_USER, EAP_PASSWORD } from '@/__tests__/support/fortigateEapDialupLab';
import { flat, installerCertificats, issue, NOW, run, site, tunnel, type Site } from './firewall/_fortiCertificateLab';

beforeEach(() => restoreProductionDefaults());

interface Partners { readonly hub: Site; readonly first: Site; readonly second: Site }

async function address(pc: LinuxPC, lan: string): Promise<void> {
  await type(pc, [`sudo ip addr add ${lan}.10/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip route add default via ${lan}.1`]);
}

async function hubWithTwoPartners(): Promise<Partners> {
  const authorities = ['First', 'Second'].map(name => CertificateAuthority.generate(`CN = ${name} CA`, { now: NOW - 86_400_000 }));
  const roots = authorities.map(ca => flat(certToPem(ca.rootCertificate)));
  const hub = site('HUB', '192.168.10', '203.0.113.1', 0);
  const first = site('FIRST', '192.168.20', '203.0.113.2', 200);
  const second = site('SECOND', '192.168.30', '203.0.113.3', 400);
  const wan = new GenericSwitch('switch-generic', 'WAN', 8, 0, 0);
  [hub, first, second].forEach((member, index) => {
    new Cable(`wan-${index}`).connect(wan.getPort(`eth${index}`)!, member.fw.getPort('port2')!);
    new Cable(`lan-${index}`).connect(member.pc.getPort('eth0')!, member.fw.getPort('port1')!);
  });
  await address(hub.pc, '192.168.10');
  await address(first.pc, '192.168.20');
  await address(second.pc, '192.168.30');

  const secondIdentity = issue(authorities[1], 'CN = hub.second');
  installerCertificats(hub, issue(authorities[0], 'CN = hub.first'), roots[0], 'HUB-FIRST');
  run(hub.sh, 'config vpn certificate ca', 'edit "CA_Cert_2"', `set ca "${roots[1]}"`, 'next', 'end',
    'config vpn certificate local', 'edit "HUB-SECOND"', `set certificate "${secondIdentity.certificate}"`,
    `set private-key "${secondIdentity.privateKey}"`, 'next', 'end');
  tunnel(hub, 'TO-FIRST', '203.0.113.2', '192.168.10', '192.168.20', { method: 'signature', certificate: 'HUB-FIRST' });
  run(hub.sh, 'config vpn ipsec phase1-interface', 'edit "TO-SECOND"', 'set interface "port2"', 'set ike-version 2', 'set remote-gw 203.0.113.3',
    'set proposal aes256-sha256', 'set dhgrp 14', 'set authmethod signature', 'set certificate "HUB-SECOND"', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "TO-SECOND-p2"', 'set phase1name "TO-SECOND"',
    'set src-subnet 192.168.10.0 255.255.255.0', 'set dst-subnet 192.168.30.0 255.255.255.0', 'next', 'end',
    'config router static', 'edit 2', 'set dst 192.168.30.0 255.255.255.0', 'set device "TO-SECOND"', 'next', 'end',
    'config firewall policy',
    'edit 3', 'set srcintf "port1"', 'set dstintf "TO-SECOND"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'next',
    'edit 4', 'set srcintf "TO-SECOND"', 'set dstintf "port1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end');

  installerCertificats(first, issue(authorities[0], 'CN = first'), roots[0], 'FIRST');
  tunnel(first, 'TO-HUB', '203.0.113.1', '192.168.20', '192.168.10', { method: 'signature', certificate: 'FIRST' });
  installerCertificats(second, issue(authorities[1], 'CN = second'), roots[1], 'SECOND');
  tunnel(second, 'TO-HUB', '203.0.113.1', '192.168.30', '192.168.10', { method: 'signature', certificate: 'SECOND' });
  return { hub, first, second };
}

async function windowsClient(): Promise<{ windows: WindowsPC; gateway: Awaited<ReturnType<typeof fortigateEapDialupGateway>> }> {
  const gateway = await fortigateEapDialupGateway();
  const windows = new WindowsPC('windows-pc', 'POSTE-W', 200, 0);
  new Cable('wan').connect(gateway.fgt.getPort('port1')!, windows.getPort('eth0')!);
  await windows.executeCommand('netsh interface ip set address "Ethernet0" static 203.0.113.60 255.255.255.0 203.0.113.1');
  windows.addTrustedCertificateAuthority(gateway.ca.rootCertificate);
  const shell = PowerShellSubShell.create(windows).subShell;
  await shell.processLine('Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.1" -TunnelType Ikev2 -AuthenticationMethod Eap -Force');
  await shell.processLine('Set-VpnConnectionIPsecConfiguration -ConnectionName "Siege" -AuthenticationTransformConstants SHA256128 '
    + '-CipherTransformConstants AES128 -DHGroup Group14 -EncryptionMethod AES128 -IntegrityCheckMethod SHA256 -PfsGroup PFS2048 -Force');
  await type(gateway.fgt, [
    'config vpn ipsec phase1-interface', 'edit "PARTNER"', 'set interface "port1"', 'set ike-version 2', 'set peertype any', 'set net-device disable',
    'set proposal aes256-sha256', 'set dhgrp 14', 'set remote-gw 203.0.113.99', 'set psksecret "ClePartenaire2026!"', 'next', 'end',
    'config vpn ipsec phase2-interface', 'edit "PARTNER-P2"', 'set phase1name "PARTNER"', 'set proposal aes256-sha256', 'next', 'end',
  ]);
  return { windows, gateway };
}

const dial = (windows: WindowsPC) => windows.executeCommand(`rasdial Siege ${EAP_USER} ${EAP_PASSWORD}`);
const REACHED = /[23] received/;

describe('each tunnel keeps its certificate and its users', () => {
  it('witness: the partner of the first signing tunnel is reached', async () => {
    const { hub } = await hubWithTwoPartners();
    expect(await hub.pc.executeCommand('ping -c 3 -W 1 192.168.20.10')).toMatch(REACHED);
  });

  it('the hub initiates the second tunnel with the second certificate', async () => {
    const { hub } = await hubWithTwoPartners();
    expect(await hub.pc.executeCommand('ping -c 3 -W 1 192.168.30.10')).toMatch(REACHED);
  });

  it('the hub answers the second partner with the second certificate', async () => {
    const { second } = await hubWithTwoPartners();
    expect(await second.pc.executeCommand('ping -c 3 -W 1 192.168.10.10')).toMatch(REACHED);
  });

  it('witness: the Windows client is served when no other tunnel was touched', async () => {
    const { windows } = await windowsClient();
    expect(await dial(windows)).toContain('Successfully connected to Siege.');
  });

  it('clearing another gateway leaves the EAP tunnel armed', async () => {
    const { windows, gateway } = await windowsClient();
    await gateway.fgt.executeCommand('diagnose vpn ike gateway clear name PARTNER');
    expect(await dial(windows)).toContain('Successfully connected to Siege.');
  });

  it('bringing another tunnel up leaves the EAP tunnel armed', async () => {
    const { windows, gateway } = await windowsClient();
    await gateway.fgt.executeCommand('diagnose vpn tunnel up PARTNER');
    expect(await dial(windows)).toContain('Successfully connected to Siege.');
  });
});
