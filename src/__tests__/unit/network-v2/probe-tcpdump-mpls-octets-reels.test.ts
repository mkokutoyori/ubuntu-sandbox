/**
 * Probe: a labelled packet crossing an LSP is read by tcpdump in real bytes through print-mpls.c (tcpdump 4.99.4).
 *
 * Measured with a lab (PC1 - R1 - hub - R2 - R3 - PC2 with static LSPs, a Linux sniffer on the hub between R1 and R2; R2 has no IP route toward
 * PC2's network, so only the label binding can carry the ping): the labelled frames (ethertype 0x8847) travelled as structured objects, counted
 * as the 46-byte default frame, with no bytes to show, so `tcpdump -n` printed nothing for them. They are now written as RFC 3032 label stack
 * entries followed by the IPv4 datagram, sized as such, and printed `MPLS (label 100, tc 0, [S], ttl 64) IP ...`; an IP filter no longer
 * matches a labelled frame, as a BPF program without the `mpls` keyword does not.
 *
 * The fifth case adds RFC 4950: a transit router whose label TTL expires sends a time-exceeded carrying the label stack as an ICMP extension; the object travelled
 * as a structured field with no bytes, so the datagram was declared 36 bytes and printed without its extension. It is now the RFC 4884 layout (original datagram padded to 128
 * octets, the length field, the extension header with its checksum, one MPLS Stack Entry object), 148 bytes as in the reference capture, printed by print-icmp.c.
 *
 * Discriminated with `git stash push -- src/network`: the three MPLS printing cases fell before the first change; the witness and the filter case pass either way. With the ICMP
 * change on top, the extension case falls on its own (measured against the MPLS commit: 2 of 8 fall, this case and the real-capture -v case).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress } from '@/network/core/types';
import { MplsLabel } from '@/network/mpls/MplsLabel';

async function configure(router: CiscoRouter, lines: string[]): Promise<void> {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await router.executeCommand(line);
}

async function capture(filter: string, verbose: string, count = 3, command = 'ping -c 2 -W 1 10.3.0.10'): Promise<string> {
  const pc1 = new LinuxPC('linux-pc', 'PC1');
  const pc2 = new LinuxPC('linux-pc', 'PC2');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  const hub = new Hub('HUB', 4);
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  const r3 = new CiscoRouter('R3');
  new Cable('c1').connect(pc1.getPort('eth0')!, r1.getPort('GigabitEthernet0/0')!);
  new Cable('c2').connect(r1.getPort('GigabitEthernet0/1')!, hub.getPort('eth0')!);
  new Cable('c2b').connect(r2.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  new Cable('c2c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  new Cable('c3').connect(r2.getPort('GigabitEthernet0/1')!, r3.getPort('GigabitEthernet0/0')!);
  new Cable('c4').connect(r3.getPort('GigabitEthernet0/1')!, pc2.getPort('eth0')!);
  await configure(r1, [
    'interface GigabitEthernet0/0', 'ip address 10.1.0.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.12.0.1 255.255.255.0', 'no shutdown', 'exit',
    'ip route 10.3.0.0 255.255.255.0 10.12.0.2',
  ]);
  await configure(r2, [
    'interface GigabitEthernet0/0', 'ip address 10.12.0.2 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.23.0.2 255.255.255.0', 'no shutdown', 'exit',
    'ip route 10.1.0.0 255.255.255.0 10.12.0.1',
  ]);
  await configure(r3, [
    'interface GigabitEthernet0/0', 'ip address 10.23.0.3 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.3.0.1 255.255.255.0', 'no shutdown', 'exit',
    'ip route 10.1.0.0 255.255.255.0 10.23.0.2', 'ip route 10.12.0.0 255.255.255.0 10.23.0.2',
  ]);
  await sniffer.executeCommand('sudo ip addr add 10.12.0.9/24 dev eth0');
  await pc1.executeCommand('sudo ip addr add 10.1.0.10/24 dev eth0');
  await pc1.executeCommand('sudo ip route add default via 10.1.0.1');
  await pc2.executeCommand('sudo ip addr add 10.3.0.10/24 dev eth0');
  await pc2.executeCommand('sudo ip route add default via 10.3.0.1');
  const e1 = r1.getMplsEngine();
  const e2 = r2.getMplsEngine();
  const e3 = r3.getMplsEngine();
  e1.enableInterface('GigabitEthernet0/1'); e2.enableInterface('GigabitEthernet0/0');
  e2.enableInterface('GigabitEthernet0/1'); e3.enableInterface('GigabitEthernet0/0');
  e1.lfib.setFtn({ prefix: new IPAddress('10.3.0.0'), prefixLength: 24, outLabels: [MplsLabel.of(100)], iface: 'GigabitEthernet0/1', nextHop: new IPAddress('10.12.0.2') });
  e2.lfib.setIlm(MplsLabel.of(100), { kind: 'swap', outLabels: [MplsLabel.of(200)], iface: 'GigabitEthernet0/1', nextHop: new IPAddress('10.23.0.3') });
  e3.lfib.setIlm(MplsLabel.of(200), { kind: 'pop', iface: null, nextHop: null });
  e3.lfib.setFtn({ prefix: new IPAddress('10.1.0.0'), prefixLength: 24, outLabels: [MplsLabel.of(300)], iface: 'GigabitEthernet0/0', nextHop: new IPAddress('10.23.0.2') });
  e2.lfib.setIlm(MplsLabel.of(300), { kind: 'pop', iface: 'GigabitEthernet0/0', nextHop: new IPAddress('10.12.0.1') });
  const pending = sniffer.executeCommand(`sudo tcpdump -c ${count} -n ${verbose} ${filter}`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  await pc1.executeCommand(command);
  return pending;
}

describe('tcpdump reads MPLS in real bytes', () => {
  it('witness: the capture holds the frames of the ping', async () => {
    expect(await capture('', '-e')).toContain('ICMP echo request');
  });

  it('prints the label stack entry and the datagram it carries', async () => {
    const output = await capture('', '-e');
    expect(output).toContain('ethertype MPLS unicast (0x8847), length 102: MPLS (label 100, tc 0, [S], ttl 63) 10.1.0.10 > 10.3.0.10: ICMP echo request');
  });

  it('puts the datagram on its own line with -v and names no reserved label', async () => {
    const output = await capture('', '-v');
    expect(output).toMatch(/MPLS \(label 100, tc 0, \[S\], ttl \d+\)\n\tIP \(tos 0x0, ttl \d+,/);
  });

  it('does not match an IP filter, as a BPF program without the mpls keyword does not', async () => {
    const output = await capture('icmp', '', 1);
    expect(output).toContain('ICMP echo reply');
    expect(output).not.toContain('MPLS');
  });

  it('prints the ICMP Multi-Part extension (RFC 4950) of the time-exceeded a transit router sends when the label TTL expires', async () => {
    const output = await capture('icmp', '-v', 1, 'ping -c 1 -W 1 -t 2 10.3.0.10');
    expect(output).toContain('ICMP time exceeded in-transit, length 148');
    expect(output).toMatch(/\n\tICMP Multi-Part extension v2, checksum 0x[0-9a-f]{4} \(correct\), length 12\n\t  MPLS Stack Entry Object \(1\), Class-Type: 1, length 8\n\t    label 100, tc 0, \[S\], ttl 1/);
  });
});
