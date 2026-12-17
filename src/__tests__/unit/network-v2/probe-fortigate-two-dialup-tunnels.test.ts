/*
 * Probe: a FortiGate carrying TWO dial-up phase 1 on the same interface (an IKEv1 aggressive XAuth one declared first, then an IKEv2
 * EAP one) serves a Windows client on the second, and lets the client go when it hangs up. Measured while writing chapter 16 of the
 * FortiGate book, where Marie's strongSwan tunnel and Paul's Windows tunnel coexist on FGT-01:
 *   - the mode-config answer looked for "the" dial-up tunnel with a pool and took the first one declared, so the EAP user was checked
 *     against the IKEv1 tunnel (which has no EAP) and refused: rasdial answered 691; the config method now receives the crypto-map
 *     entry the engine negotiated with, and answers from that tunnel (its pool, its EAP);
 *   - the decrypted ESP was filed under the first dynamic tunnel, so the client's packets arrived on the wrong interface and no policy
 *     let them through; the engine now remembers which entry negotiated each peer, and the data plane files them under that tunnel;
 *   - when a dial-up client hung up (IKE delete), its pool address, its /32 route, its firewall authentication entry and the tunnel
 *     state stayed, so `diagnose vpn ike gateway list` still showed the user; they are now released when the peer's SAs are deleted.
 * Before the change 5 of 6 cases fell (git stash on src/network). The witness, a single EAP dial-up tunnel serving the same client,
 * passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';
import { fortigateEapDialupGateway, EAP_USER, EAP_PASSWORD } from '@/__tests__/support/fortigateEapDialupLab';
import type { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';

beforeEach(() => restoreProductionDefaults());

async function powershell(pc: WindowsPC, ...lines: string[]): Promise<string> {
  const shell = PowerShellSubShell.create(pc).subShell;
  const out: string[] = [];
  for (const line of lines) out.push((await shell.processLine(line)).output.join('\n'));
  return out.join('\n');
}

async function laboratory(precedingDialup: boolean): Promise<{ fgt: FortiGate; windows: WindowsPC }> {
  const { fgt, ca } = await fortigateEapDialupGateway({ precedingDialup });
  const windows = new WindowsPC('windows-pc', 'POSTE-W', 200, 0);
  new Cable('wan').connect(fgt.getPort('port1')!, windows.getPort('eth0')!);
  await windows.executeCommand('netsh interface ip set address "Ethernet0" static 203.0.113.60 255.255.255.0 203.0.113.1');
  windows.addTrustedCertificateAuthority(ca.rootCertificate);
  await powershell(windows,
    'Add-VpnConnection -Name "Siege" -ServerAddress "203.0.113.1" -TunnelType Ikev2 -AuthenticationMethod Eap -Force',
    'Set-VpnConnectionIPsecConfiguration -ConnectionName "Siege" -AuthenticationTransformConstants SHA256128 '
      + '-CipherTransformConstants AES128 -DHGroup Group14 -EncryptionMethod AES128 -IntegrityCheckMethod SHA256 -PfsGroup PFS2048 -Force');
  return { fgt, windows };
}

const dial = (windows: WindowsPC) => windows.executeCommand(`rasdial Siege ${EAP_USER} ${EAP_PASSWORD}`);

describe('two dial-up phase 1 on one interface', () => {
  it('witness: a single EAP dial-up tunnel serves the Windows client', async () => {
    const { windows } = await laboratory(false);
    expect(await dial(windows)).toContain('Successfully connected to Siege.');
  });

  it('the EAP client is served by the IKEv2 tunnel, not refused by the first one declared', async () => {
    const { windows } = await laboratory(true);
    expect(await dial(windows)).toContain('Successfully connected to Siege.');
  });

  it('the address comes from the pool of the tunnel that negotiated', async () => {
    const { windows } = await laboratory(true);
    await dial(windows);
    expect(await windows.executeCommand('ipconfig')).toMatch(/PPP adapter Siege:[\s\S]*IPv4 Address[ .]*: 192\.168\.200\.10/);
  });

  it('the LAN answers through the tunnel', async () => {
    const { windows } = await laboratory(true);
    await dial(windows);
    expect(await windows.executeCommand('ping -n 2 192.168.10.10')).toContain('Reply from 192.168.10.10');
  });

  it('the gateway list names the user under the tunnel that serves it', async () => {
    const { fgt, windows } = await laboratory(true);
    await dial(windows);
    const listed = await fgt.executeCommand('diagnose vpn ike gateway list name VPN-W');
    expect(listed).toContain(`xauth-user: ${EAP_USER}`);
    expect(listed).toContain('IKE SA: created 1/1');
  });

  it('hanging up releases the address, the route and the authentication entry', async () => {
    const { fgt, windows } = await laboratory(true);
    await dial(windows);
    expect(await windows.executeCommand('rasdial Siege /disconnect')).toContain('Command completed successfully.');
    expect(await fgt.executeCommand('diagnose vpn ike gateway list name VPN-W')).not.toContain(EAP_USER);
    expect(await fgt.executeCommand('diagnose firewall auth list')).not.toContain(EAP_USER);
    expect(await fgt.executeCommand('get router info routing-table static')).not.toContain('192.168.200.10');
  });
});
