/**
 * Probe: a BGP session between two routers is read by tcpdump in real bytes.
 *
 * Measured with a lab (two Cisco routers and a Linux sniffer on a hub, AS 65001 announcing 172.16.0.0/16 to AS 65002): the OPEN, UPDATE and
 * KEEPALIVE messages travelled as opaque objects counted by the TCP stack as a fixed number of sequence units, so `tcpdump -v port 179` printed
 * the TCP segments but never a `BGP` tag, and the sequence numbers did not move by the length of the message. The messages are now bytes
 * (bgp/BgpWire.ts) and the printer (TcpdumpBgp.ts) reads them as print-bgp.c does.
 *
 * Discriminated with `git stash push -- src/network`: the three message cases and the sequence case fall before the change; the witness (the
 * session reaches Established and the capture holds TCP segments to port 179) holds either way and proves the lab sound.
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
  const pending = sniffer.executeCommand('sudo tcpdump -c 30 -nn -v "tcp port 179"');
  await type(r1, [
    'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 172.16.0.1 255.255.0.0', 'no shutdown', 'exit',
    'router bgp 65001', 'bgp router-id 1.1.1.1', 'neighbor 10.0.0.2 remote-as 65002', 'network 172.16.0.0 mask 255.255.0.0', 'end',
  ]);
  await type(r2, [
    'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.2 255.255.255.0', 'no shutdown', 'exit',
    'router bgp 65002', 'bgp router-id 2.2.2.2', 'neighbor 10.0.0.1 remote-as 65001', 'end',
  ]);
  await clock.advance(60_000);
  return pending;
}

describe('tcpdump reads BGP in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds TCP segments to port 179', () => {
    expect(output).toMatch(/\.179: Flags \[S\]/);
  });

  it('prints the OPEN of each speaker with its capabilities', () => {
    expect(output).toContain('Open Message (1), length:');
    expect(output).toContain('my AS 65001');
    expect(output).toContain('32-Bit AS Number (65), length: 4');
    expect(output).toContain('4 Byte AS 65002');
  });

  it('prints the KEEPALIVE that confirms the OPEN', () => {
    expect(output).toContain('Keepalive Message (4), length: 19');
  });

  it('prints the UPDATE that carries the announced network with its attributes', () => {
    expect(output).toContain('Update Message (2), length:');
    expect(output).toContain('AS Path (2)');
    expect(output).toContain('172.16.0.0/16');
  });

  it('numbers the TCP sequence by the real length of the messages', () => {
    const data = [...output.matchAll(/seq (\d+):(\d+).*length (\d+): BGP/g)];
    expect(data.length).toBeGreaterThan(0);
    for (const [, from, to, length] of data) expect(Number(to) - Number(from)).toBe(Number(length));
  });
});
