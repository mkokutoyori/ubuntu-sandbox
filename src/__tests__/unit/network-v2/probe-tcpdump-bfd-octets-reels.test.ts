/**
 * Probe: a BFD session between two routers is read by tcpdump in real bytes.
 *
 * Measured with a lab (two Cisco routers and a Linux sniffer on a hub, OSPF with `bfd all-interfaces`): the control packets travelled as
 * structured objects counted as a fixed 24 bytes, with no bytes to show, so `tcpdump -v udp port 3784` printed `UDP, length 24` instead of
 * the BFDv1 control packet (state, diagnostic, discriminators, intervals). The packet is now written as RFC 5880 §4.1 bytes and printed as
 * print-bfd.c does.
 *
 * Discriminated with `git stash push -- src/network`: the two BFD cases fall before the change; the witness (the capture holds UDP datagrams to
 * port 3784) passes either way and proves the lab sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { installVirtualClock } from '../../support/ntpTime';

async function type(device: { executeCommand(line: string): Promise<string> }, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

async function capture(): Promise<string> {
  const clock = installVirtualClock();
  const hub = new Hub('HUB', 4);
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(r1.getPort('GigabitEthernet0/0')!, hub.getPort('eth0')!);
  new Cable('b').connect(r2.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  await sniffer.executeCommand('sudo ifconfig eth0 10.0.0.9 netmask 255.255.255.0');
  const pending = sniffer.executeCommand('sudo tcpdump -c 40 -nn -v "udp port 3784"');
  for (const [router, address, id] of [[r1, '10.0.0.1', '1.1.1.1'], [r2, '10.0.0.2', '2.2.2.2']] as const) {
    await type(router, [
      'enable', 'configure terminal', 'interface GigabitEthernet0/0', `ip address ${address} 255.255.255.0`, 'bfd interval 300 min_rx 300 multiplier 3', 'no bfd echo', 'no shutdown', 'exit',
      'router ospf 1', `router-id ${id}`, 'bfd all-interfaces', 'network 10.0.0.0 0.0.0.255 area 0', 'end',
    ]);
  }
  await clock.advance(30_000);
  return pending;
}

describe('tcpdump reads BFD in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds UDP datagrams to port 3784', () => {
    expect(output).toMatch(/\.3784: /);
  });

  it('prints the control packet with its state and discriminators', () => {
    expect(output).toContain('BFDv1, length: 24');
    expect(output).toContain('Control, State');
    expect(output).toMatch(/My Discriminator: 0x[0-9a-f]{8}, Your Discriminator: 0x[0-9a-f]{8}/);
  });

  it('prints the negotiated intervals of the configuration', () => {
    expect(output).toContain('Desired min Tx Interval:     300 ms');
    expect(output).toContain('Detection Timer Multiplier: 3 (900 ms Detection time)');
  });
});
