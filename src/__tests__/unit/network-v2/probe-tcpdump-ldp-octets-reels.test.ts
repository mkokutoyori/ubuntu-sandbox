/**
 * Probe: an LDP session between two routers is read by tcpdump in real bytes.
 *
 * Measured with a lab (two Cisco routers with `mpls ip` and a Linux sniffer on a hub): the Hello, Initialization, Keepalive, Address and Label
 * Mapping messages were already RFC 5036 bytes on the wire (ldp/LdpCodec.ts, a real TCP session on port 646), but `tcpdump -v port 646` printed the
 * segments of the session with no LDP text and the discovery Hello as `UDP, length N`. The printer (TcpdumpLdp.ts, a port of print-ldp.c; the IPv4
 * and IPv6 prefix decoders are shared with the BGP printer) reads them now, over UDP and over TCP.
 *
 * Discriminated with `git stash push -- src/network`: the two LDP cases fall before the change; the witness (the capture holds datagrams and
 * segments to port 646) passes either way and proves the lab sound.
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
  new Cable('a').connect(r1.getPort('GigabitEthernet0/1')!, hub.getPort('eth0')!);
  new Cable('b').connect(r2.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  await sniffer.executeCommand('sudo ifconfig eth0 10.12.0.9 netmask 255.255.255.0');
  const pending = sniffer.executeCommand('sudo tcpdump -c 40 -nn -v "port 646"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  await type(r1, [
    'enable', 'configure terminal', 'interface Loopback0', 'ip address 1.1.1.1 255.255.255.255', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.12.0.1 255.255.255.0', 'no shutdown', 'mpls ip', 'exit',
    'ip route 2.2.2.2 255.255.255.255 10.12.0.2', 'end',
  ]);
  await type(r2, [
    'enable', 'configure terminal', 'interface Loopback0', 'ip address 2.2.2.2 255.255.255.255', 'exit',
    'interface GigabitEthernet0/0', 'ip address 10.12.0.2 255.255.255.0', 'no shutdown', 'mpls ip', 'exit',
    'ip route 1.1.1.1 255.255.255.255 10.12.0.1', 'end',
  ]);
  await clock.advance(30_000);
  return pending;
}

describe('tcpdump reads LDP in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds traffic on port 646', () => {
    expect(output).toMatch(/\.646: /);
  });

  it('prints the discovery Hello with its parameters', () => {
    expect(output).toMatch(/LDP, Label-Space-ID: 1\.1\.1\.1:0, pdu-length: \d+/);
    expect(output).toContain('Hello Message (0x0100)');
    expect(output).toContain('Common Hello Parameters TLV (0x0400)');
    expect(output).toContain('IPv4 Transport Address: 1.1.1.1');
  });

  it('prints the session messages that cross the TCP connection', () => {
    expect(output).toContain('Initialization Message (0x0200)');
    expect(output).toContain('Common Session Parameters TLV (0x0500)');
  });
});
