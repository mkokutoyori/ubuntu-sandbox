/**
 * Probe: an ESP tunnel between two Cisco routers is read by tcpdump through print-esp.c (tcpdump 4.99.4).
 *
 * Measured with a lab (two routers whose WAN ports sit on a hub with a Linux sniffer, an AES-256 / SHA-256 tunnel between 192.168.1.0/24 and
 * 192.168.2.0/24, a ping through it): the ESP packets travelled as structured objects with no bytes to show, so `tcpdump -n esp` printed an
 * IP header and nothing of the ESP header. They are now written as RFC 4303 bytes (SPI, sequence number, the initialisation vector and
 * ciphertext of the sealed packet, then its ICV) and printed `ESP(spi=0x...,seq=0x...), length N` as print-esp.c does without a key.
 *
 * Discriminated with `git stash push -- src/network` (the new modules stay, the hooks of CaptureFrame.ts and TcpdumpFormat.ts are reverted):
 * the printing case falls before the change; the witness (the capture holds datagrams of protocol 50) and the case that the sealed inner packet stays hidden pass
 * either way: the first proves the lab sound, the second is a non-regression (the cleartext never reached the capture).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { pingOnSimulatedClock } from '../../support/fastPing';

async function type(device: { executeCommand(line: string): Promise<string> }, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

async function capture(): Promise<string> {
  const hub = new Hub('HUB', 4);
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  const pc1 = new LinuxPC('linux-pc', 'PC1');
  const pc2 = new LinuxPC('linux-pc', 'PC2');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('wan1').connect(r1.getPort('GigabitEthernet0/1')!, hub.getPort('eth0')!);
  new Cable('wan2').connect(r2.getPort('GigabitEthernet0/1')!, hub.getPort('eth1')!);
  new Cable('snif').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  new Cable('lan1').connect(pc1.getPort('eth0')!, r1.getPort('GigabitEthernet0/0')!);
  new Cable('lan2').connect(pc2.getPort('eth0')!, r2.getPort('GigabitEthernet0/0')!);

    await type(r1, [
      'enable', 'configure terminal',
      'interface GigabitEthernet0/1', 'ip address 10.0.12.1 255.255.255.252', 'no shutdown', 'exit',
      'interface GigabitEthernet0/0', 'ip address 192.168.1.1 255.255.255.0', 'no shutdown', 'exit',
      'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256', 'authentication pre-share', 'group 14', 'exit',
      'crypto isakmp key EspProbe1 address 10.0.12.2',
      'crypto ipsec transform-set TSET esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit',
      'ip access-list extended VPN_ACL', 'permit ip 192.168.1.0 0.0.0.255 192.168.2.0 0.0.0.255', 'exit',
      'crypto map CMAP 10 ipsec-isakmp', 'set peer 10.0.12.2', 'set transform-set TSET', 'match address VPN_ACL', 'exit',
      'interface GigabitEthernet0/1', 'crypto map CMAP', 'exit',
      'ip route 192.168.2.0 255.255.255.0 10.0.12.2', 'end',
    ]);

    await type(r2, [
      'enable', 'configure terminal',
      'interface GigabitEthernet0/1', 'ip address 10.0.12.2 255.255.255.252', 'no shutdown', 'exit',
      'interface GigabitEthernet0/0', 'ip address 192.168.2.1 255.255.255.0', 'no shutdown', 'exit',
      'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256', 'authentication pre-share', 'group 14', 'exit',
      'crypto isakmp key EspProbe1 address 10.0.12.1',
      'crypto ipsec transform-set TSET esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit',
      'ip access-list extended VPN_ACL', 'permit ip 192.168.2.0 0.0.0.255 192.168.1.0 0.0.0.255', 'exit',
      'crypto map CMAP 10 ipsec-isakmp', 'set peer 10.0.12.1', 'set transform-set TSET', 'match address VPN_ACL', 'exit',
      'interface GigabitEthernet0/1', 'crypto map CMAP', 'exit',
      'ip route 192.168.1.0 255.255.255.0 10.0.12.1', 'end',
    ]);
  await pc1.executeCommand('sudo ip addr add 192.168.1.10/24 dev eth0');
  await pc1.executeCommand('sudo ip route add default via 192.168.1.1');
  await pc2.executeCommand('sudo ip addr add 192.168.2.10/24 dev eth0');
  await pc2.executeCommand('sudo ip route add default via 192.168.2.1');
  const pending = sniffer.executeCommand('sudo tcpdump -c 2 -n esp');
  await new Promise((resolve) => setTimeout(resolve, 50));
  await pingOnSimulatedClock(pc2, 'ping -c 2 192.168.1.10');
  return pending;
}

describe('tcpdump reads ESP in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds datagrams of protocol 50', () => {
    expect(output).toMatch(/10\.0\.12\.[12] > 10\.0\.12\.[12]: /);
  });

  it('prints the SPI, the sequence number and the length without a key', () => {
    expect(output).toMatch(/10\.0\.12\.[12] > 10\.0\.12\.[12]: ESP\(spi=0x[0-9a-f]{8},seq=0x[0-9a-f]+\), length \d+/);
  });

  it('does not print the sealed inner packet', () => {
    expect(output).not.toContain('192.168.1.10');
    expect(output).not.toContain('ICMP echo');
  });
});
