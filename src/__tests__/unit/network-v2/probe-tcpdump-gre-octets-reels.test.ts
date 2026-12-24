/**
 * Probe: a GRE tunnel between two Linux machines is read by tcpdump in real bytes through print-gre.c (tcpdump 4.99.4).
 *
 * Measured with a lab (two Linux machines and a Linux sniffer on a hub, a keyed GRE tunnel with checksum and sequence numbers, an inner IPv4 datagram
 * carrying an ICMP echo sent through the GRE agent): the datagram travelled as a structured object with no bytes to show, so `tcpdump -n proto 47`
 * printed `ip-proto-47 N` instead of the GRE header and the datagram it carries. It is now written as RFC 2784/2890 bytes (flags, protocol type,
 * a real internet checksum, key, sequence number) followed by the inner datagram, and printed as print-gre.c does, the inner datagram after the colon.
 *
 * Discriminated with `git stash push -- src/network` (the new modules stay, the hooks are reverted): the two printing cases fall before the change;
 * the witness (the capture holds datagrams of protocol 47) passes either way and proves the lab sound.
 */
import { describe, expect, it } from 'vitest';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, IP_PROTO_ICMP, createIPv4Packet } from '@/network/core/types';

async function capture(flags: string): Promise<string> {
  const hub = new Hub('HUB', 4);
  const first = new LinuxPC('linux-pc', 'GRE1');
  const second = new LinuxPC('linux-pc', 'GRE2');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(first.getPort('eth0')!, hub.getPort('eth0')!);
  new Cable('b').connect(second.getPort('eth0')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  await first.executeCommand('sudo ip addr add 10.0.0.1/24 dev eth0');
  await second.executeCommand('sudo ip addr add 10.0.0.2/24 dev eth0');
  await sniffer.executeCommand('sudo ip addr add 10.0.0.9/24 dev eth0');
  const tunnel = first.getGreAgent().addTunnel('gre1', '10.0.0.1', '10.0.0.2', { key: 42 });
  tunnel.checksumEnabled = true;
  tunnel.sequenceEnabled = true;
  const inner = createIPv4Packet(new IPAddress('192.168.1.1'), new IPAddress('192.168.2.1'), IP_PROTO_ICMP, 64,
    { type: 'icmp', icmpType: 'echo-request', code: 0, id: 7, sequence: 1, dataSize: 8 }, 8);
  const pending = sniffer.executeCommand(`sudo tcpdump -c 1 -n ${flags} "proto 47"`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  first.getGreAgent().encapsulateAndSend('gre1', inner);
  return pending;
}

describe('tcpdump reads GRE in real bytes', () => {
  it('witness: the capture holds a datagram of protocol 47', async () => {
    expect(await capture('')).toContain('10.0.0.1 > 10.0.0.2: ');
  });

  it('prints the key, the sequence number and the datagram it carries', async () => {
    const output = await capture('');
    expect(output).toContain('10.0.0.1 > 10.0.0.2: GREv0, off 0x0, key=0x2a, seq 0, length 44: IP 192.168.1.1 > 192.168.2.1: ICMP echo request, id 7, seq 1, length 8');
  });

  it('prints the flags, the checksum and the protocol type with -v and -e', async () => {
    const output = await capture('-v -e');
    expect(output).toMatch(/GREv0, Flags \[checksum present, key present, sequence# present\], sum 0x[0-9a-f]+, off 0x0, key=0x2a, seq 0, proto IPv4 \(0x0800\), length 44\n\t\(tos 0x0, ttl 64, id \d+, offset 0, flags \[DF\], proto ICMP \(1\), length 28\)\n    192\.168\.1\.1 > 192\.168\.2\.1: ICMP echo request/);
  });
});
