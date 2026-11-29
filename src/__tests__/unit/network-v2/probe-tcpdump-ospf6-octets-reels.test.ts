/**
 * Probe: the OSPFv3 Hello between two Cisco routers is read by tcpdump in real bytes through print-ospf6.c (tcpdump 4.99.4).
 *
 * Measured with a lab (two Cisco routers on a hub with a Linux sniffer, `ipv6 ospf 1 area 0` on both): the Hello travelled as a structured
 * object counted as a fixed size, with no bytes to show, so `tcpdump -v ip6 proto 89` printed an IP6 header and nothing of the OSPFv3
 * packet. It is now written as RFC 5340 A.3.1 and A.3.2 bytes with the IPv6 pseudo-header checksum, and printed as print-ospf6.c does.
 *
 * Discriminated with `git stash push -- src/network` (the new modules stay, the hooks and the encoder call are reverted): the three cases fall before the change, the witness
 * included, because the filter `ip6 proto 89` did not parse (`ip6` took no qualifier); the declared IPv6 payload length was also a fixed 64 whatever the Hello.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';

async function type(device: { executeCommand(line: string): Promise<string> }, lines: readonly string[]): Promise<void> {
  for (const line of lines) await device.executeCommand(line);
}

async function capture(): Promise<string> {
  const hub = new Hub('HUB', 4);
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  for (const [router, id, address] of [[r1, '1.1.1.1', '2001:db8:12::1'], [r2, '1.1.1.2', '2001:db8:12::2']] as const) {
    await type(router, [
      'enable', 'configure terminal', 'ipv6 unicast-routing', 'interface GigabitEthernet0/0', `ipv6 address ${address}/64`, 'no shutdown', 'exit',
      'ipv6 router ospf 1', `router-id ${id}`, 'exit', 'interface GigabitEthernet0/0', 'ipv6 ospf 1 area 0', 'end',
    ]);
  }
  const pending = sniffer.executeCommand('sudo tcpdump -c 4 -n -vv "ip6 proto 89"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  new Cable('a').connect(r1.getPort('GigabitEthernet0/0')!, hub.getPort('eth0')!);
  new Cable('b').connect(r2.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  await r1.executeCommand('show ipv6 ospf neighbor');
  return pending;
}

describe('tcpdump reads OSPFv3 in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds IPv6 datagrams of next header 89', () => {
    expect(output).toContain('next-header OSPF (89)');
  });

  it('prints the packet line and the router and area', () => {
    expect(output).toMatch(/payload length: (36|40)\) \S+ > ff02::5: OSPFv3, Hello, length (36|40)\n/);
    expect(output).not.toContain('[|ospf3]');
    expect(output).toMatch(/Router-ID 1\.1\.1\.[12], Backbone Area/);
  });

  it('prints the options, timers, interface identifier and priority', () => {
    expect(output).toContain('Options [V6, External, Router]');
    expect(output).toMatch(/Hello Timer 10s, Dead Timer 40s, Interface-ID \d+\.\d+\.\d+\.\d+, Priority 1/);
  });
});
