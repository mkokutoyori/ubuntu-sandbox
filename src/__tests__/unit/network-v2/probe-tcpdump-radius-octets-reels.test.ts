/**
 * Probe: a RADIUS exchange between a NAS and a server is read by tcpdump in real bytes.
 *
 * Measured with a lab (a Cisco NAS, a Cisco router holding the RADIUS server and a Linux sniffer on a hub; `authenticate('alice', ...)` on the NAS client): the exchange was already written as RFC 2865 bytes by radius/codec.ts, but `tcpdump -v udp port 1812` printed `UDP, length 62` for the
 * Access-Request and the answer instead of the RADIUS command, identifier, authenticator and attributes. The printer (TcpdumpRadius.ts, a port of
 * print-radius.c with its attribute tables generated from the source) reads them now.
 *
 * The printer also exposed a defect of the senders: every RADIUS datagram declared a fixed payload size (12, or 20 + 16 - 8) to the UDP layer, so the
 * IP and UDP lengths never matched the RADIUS length field and a real analyser read the attributes `past the end of packet`. The senders now declare
 * the length of the encoded packet (radiusDatagramBytes), and the capture no longer needs its special case that rewrote the UDP length.
 *
 * Discriminated with `git stash push -- src/network`: the three cases that read RADIUS fall before the change; the witness (the capture holds UDP datagrams
 * to port 1812) passes either way and proves the lab sound.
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
  const nas = new CiscoRouter('NAS');
  const server = new CiscoRouter('SRV');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(nas.getPort('GigabitEthernet0/0')!, hub.getPort('eth0')!);
  new Cable('b').connect(server.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  await sniffer.executeCommand('sudo ifconfig eth0 10.0.0.9 netmask 255.255.255.0');
  for (const [router, address] of [[nas, '10.0.0.6'], [server, '10.0.0.3']] as const) {
    await type(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0', `ip address ${address} 255.255.255.0`, 'no shutdown', 'end']);
  }
  nas.getRadiusClient().addServer('10.0.0.3', 'secret', { timeoutMs: 200, retransmit: 0 });
  const radius = server.getRadiusServer();
  radius.setSharedSecret('secret');
  radius.addUser('alice', 'wonder');
  const pending = sniffer.executeCommand('sudo tcpdump -c 4 -nn -v "udp port 1812"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  const accepted = nas.getRadiusClient().authenticate('alice', 'wonder', '10.0.0.3');
  await clock.advance(5_000);
  await accepted;
  return pending;
}

describe('tcpdump reads RADIUS in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds UDP datagrams to port 1812', () => {
    expect(output).toMatch(/\.1812: /);
  });

  it('prints the Access-Request with its authenticator and the NAS attributes', () => {
    expect(output).toMatch(/RADIUS, length: \d+\n\tAccess-Request \(1\), id: 0x[0-9a-f]{2}, Authenticator: [0-9a-f]{32}/);
    expect(output).toContain('User-Name Attribute (1), length: 7, Value: alice');
    expect(output).toContain('NAS-IP-Address Attribute (4), length: 6, Value: 10.0.0.6');
  });

  it('declares IP and UDP lengths that agree with the RADIUS length field', () => {
    const pairs = [...output.matchAll(/proto UDP \(17\), length (\d+)\)\n\s+\S+ > \S+: RADIUS, length: (\d+)/g)];
    expect(pairs.length).toBeGreaterThan(0);
    for (const [, ipLength, radiusLength] of pairs) expect(Number(ipLength) - 28).toBe(Number(radiusLength));
    expect(output).not.toContain('bogus');
  });

  it('prints the answer of the server', () => {
    expect(output).toMatch(/Access-(Accept|Reject) \(\d\), id: 0x[0-9a-f]{2}, Authenticator: [0-9a-f]{32}/);
  });
});
