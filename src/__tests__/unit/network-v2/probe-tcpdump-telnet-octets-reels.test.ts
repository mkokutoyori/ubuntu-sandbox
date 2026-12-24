/**
 * Probe: a Telnet option negotiation is captured as the bytes it is, and tcpdump reads it.
 *
 * Measured with a lab (a Linux host telnetting to a Cisco router, a Linux sniffer on a hub): the router's first segment carries
 * IAC DO TTYPE, IAC DO TSPEED, IAC DO XDISPLOC, IAC DO NEW-ENVIRON, IAC WILL ECHO, IAC WILL SGA, 18 bytes. The capture wrote every byte above 0x7f as
 * the two bytes of its UTF-8 form (ff as c3 bf) while the TCP stack, its checksum and its sequence numbers count one byte per character, so the
 * dump showed `c3bf c3bd 18` where the wire holds `ff fd 18`, and the segment was reported `cksum ... (incorrect -> ...)`. CaptureFrame now turns a
 * string payload into bytes with the one rule the checksum already uses (L4Checksum.payloadBytes), and TcpdumpTelnet (a port of print-telnet.c)
 * prints the negotiation.
 *
 * Discriminated with `git stash push -- src/network`: the three cases that read the segment fall before the change; the witness (the capture holds
 * segments to port 23) passes either way and proves the lab sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { installVirtualClock } from '../../support/ntpTime';

async function capture(): Promise<string> {
  const clock = installVirtualClock();
  const hub = new Hub('HUB', 4);
  const client = new LinuxPC('linux-pc', 'PC');
  const router = new CiscoRouter('R1');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(client.getPort('eth0')!, hub.getPort('eth0')!);
  new Cable('b').connect(router.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  client.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
  await sniffer.executeCommand('sudo ifconfig eth0 10.0.0.9 netmask 255.255.255.0');
  for (const line of ['enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.2 255.255.255.0', 'no shutdown', 'exit', 'line vty 0 4', 'password cisco', 'login', 'end']) {
    await router.executeCommand(line);
  }
  const pending = sniffer.executeCommand('sudo tcpdump -c 16 -nn -v -X "tcp port 23"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  const session = client.executeCommand('telnet 10.0.0.2');
  await clock.advance(5_000);
  await Promise.race([session, Promise.resolve('pending')]);
  return pending;
}

describe('tcpdump reads a Telnet negotiation', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds segments to port 23', () => {
    expect(output).toMatch(/\.23: Flags \[S\]/);
  });

  it('prints the options the router offers', () => {
    expect(output).toContain('[telnet DO TERMINAL TYPE, DO TSPEED, DO XDISPLOC, DO NEW-ENVIRON, WILL ECHO, WILL SUPPRESS GO AHEAD]');
  });

  it('dumps the IAC bytes as they are on the wire', () => {
    expect(output).toContain('fffd 18ff fd20 fffd 23ff fd27');
    expect(output).toContain('fffb 01ff fb03');
    expect(output).not.toContain('c3bf');
  });

  it('computes a correct checksum for the segment', () => {
    expect(output).not.toContain('incorrect');
  });
});
