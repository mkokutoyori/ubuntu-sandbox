/**
 * Probe: a VXLAN tunnel between two Cisco routers is read by tcpdump in real bytes through print-vxlan.c (tcpdump 4.99.4).
 *
 * Measured with a lab (two routers whose ports sit on a hub with a Linux sniffer, VNI 5000 bound on both, an inner Ethernet frame carrying an
 * ICMP echo sent through the VXLAN agent): the datagram travelled as a structured object counted as a fixed 88 bytes (8 + 8 + 64) whatever the
 * inner frame, with no bytes to show, so `tcpdump -n udp port 4789` printed `UDP, length 80`. It is now 8 + 8 + the real size of the inner
 * frame, written as RFC 7348 bytes followed by the inner Ethernet frame, and printed as print-vxlan.c does, the inner frame on its own line.
 *
 * Discriminated with `git stash push -- src/network` (the new modules stay, the hooks and the length are reverted): the two printing cases fall before
 * the change; the witness (the capture holds UDP datagrams to port 4789) passes either way and proves the lab sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, IP_PROTO_ICMP, MACAddress, SubnetMask, createIPv4Packet, type EthernetFrame } from '@/network/core/types';

async function capture(flags: string): Promise<string> {
  const hub = new Hub('HUB', 4);
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(r1.getPort('GigabitEthernet0/0')!, hub.getPort('eth0')!);
  new Cable('b').connect(r2.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  r1.getPort('GigabitEthernet0/0')!.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  r2.getPort('GigabitEthernet0/0')!.configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
  r1.getVxlanAgent().bindVni('GigabitEthernet0/0', 5000, '10.0.0.1');
  r1.getVxlanAgent().addRemoteVtep(5000, '10.0.0.2');
  r2.getVxlanAgent().bindVni('GigabitEthernet0/0', 5000, '10.0.0.2');
  r2.getVxlanAgent().addRemoteVtep(5000, '10.0.0.1');
  const inner: EthernetFrame = {
    srcMAC: new MACAddress('aa:bb:cc:00:00:01'), dstMAC: new MACAddress('aa:bb:cc:00:00:02'), etherType: 0x0800,
    payload: createIPv4Packet(new IPAddress('192.168.50.1'), new IPAddress('192.168.50.2'), IP_PROTO_ICMP, 64,
      { type: 'icmp', icmpType: 'echo-request', code: 0, id: 7, sequence: 1, dataSize: 56 }, 64),
  };
  const pending = sniffer.executeCommand(`sudo tcpdump -c 1 -n ${flags} "udp port 4789"`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  r1.getVxlanAgent().encapsulateAndSend(5000, inner);
  return pending;
}

describe('tcpdump reads VXLAN in real bytes', () => {
  it('witness: the capture holds a UDP datagram to port 4789', async () => {
    expect(await capture('')).toContain('10.0.0.1');
    expect(await capture('')).toContain('.4789: ');
  });

  it('prints the flags and the VNI, then the inner frame on its own line', async () => {
    const output = await capture('');
    expect(output).toContain('10.0.0.2.4789: VXLAN, flags [I] (0x08), vni 5000\nIP 192.168.50.1 > 192.168.50.2: ICMP echo request, id 7, seq 1, length 64');
  });

  it('prints the inner Ethernet header with -e and sizes the datagram as it is', async () => {
    const output = await capture('-e');
    expect(output).toContain('ethertype IPv4 (0x0800), length 148: 10.0.0.1.');
    expect(output).toContain('aa:bb:cc:00:00:01 > aa:bb:cc:00:00:02, ethertype IPv4 (0x0800), length 98: 192.168.50.1 > 192.168.50.2: ICMP echo request');
  });
});
