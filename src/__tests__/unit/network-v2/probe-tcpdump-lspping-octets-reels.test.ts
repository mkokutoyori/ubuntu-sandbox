/**
 * Probe: an MPLS LSP ping down an LDP LSP is read by tcpdump through print-lspping.c (tcpdump 4.99.4).
 *
 * Measured with a lab (R1 - hub - R2 - R3 with LDP, a Linux sniffer on the hub between R1 and R2, `getMplsOam().ping` from R1 to R3's loopback): the echo
 * request and its reply already crossed the network as real RFC 8029 bytes (UDP port 3503) but `tcpdump -n` printed `UDP, length N` for both and nothing of the
 * message. The request's label stack was not decoded either (the frame is labelled, ethertype 0x8847) until the MPLS printer of the previous change. The printer
 * of print-lspping.c now reads them: message type, sequence number and length, and the FEC stack with -v.
 *
 * Discriminated with `git stash push -- src/network` (the new module stays, the hook of TcpdumpFormat.ts is reverted): the two printing cases fall before the
 * change; the witness (the capture holds a UDP datagram to port 3503) passes either way and proves the lab sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress } from '@/network/core/types';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;
beforeEach(() => { clock = new VirtualTimeScheduler(); __setDefaultScheduler(clock); });

async function run(router: CiscoRouter, lines: string[]): Promise<void> {
  for (const line of ['enable', 'configure terminal', ...lines, 'end']) await router.executeCommand(line);
}

async function capture(flags: string): Promise<string> {
  const hub = new Hub('HUB', 4);
  const r1 = new CiscoRouter('R1');
  const r2 = new CiscoRouter('R2');
  const r3 = new CiscoRouter('R3');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(r1.getPort('GigabitEthernet0/0')!, hub.getPort('eth0')!);
  new Cable('b').connect(r2.getPort('GigabitEthernet0/0')!, hub.getPort('eth1')!);
  new Cable('s').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  new Cable('c').connect(r2.getPort('GigabitEthernet0/1')!, r3.getPort('GigabitEthernet0/0')!);
  await run(r1, ['interface Loopback0', 'ip address 1.1.1.1 255.255.255.255', 'exit',
    'interface GigabitEthernet0/0', 'ip address 10.12.0.1 255.255.255.0', 'no shutdown', 'exit',
    'ip route 2.2.2.2 255.255.255.255 10.12.0.2', 'ip route 3.3.3.3 255.255.255.255 10.12.0.2', 'ip route 10.23.0.0 255.255.255.0 10.12.0.2']);
  await run(r2, ['interface Loopback0', 'ip address 2.2.2.2 255.255.255.255', 'exit',
    'interface GigabitEthernet0/0', 'ip address 10.12.0.2 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.23.0.2 255.255.255.0', 'no shutdown', 'exit',
    'ip route 1.1.1.1 255.255.255.255 10.12.0.1', 'ip route 3.3.3.3 255.255.255.255 10.23.0.3']);
  await run(r3, ['interface Loopback0', 'ip address 3.3.3.3 255.255.255.255', 'exit',
    'interface GigabitEthernet0/0', 'ip address 10.23.0.3 255.255.255.0', 'no shutdown', 'exit',
    'ip route 1.1.1.1 255.255.255.255 10.23.0.2', 'ip route 2.2.2.2 255.255.255.255 10.23.0.2', 'ip route 10.12.0.0 255.255.255.0 10.23.0.2']);
  for (const [router, iface] of [[r1, 'GigabitEthernet0/0'], [r2, 'GigabitEthernet0/0'], [r2, 'GigabitEthernet0/1'], [r3, 'GigabitEthernet0/0']] as const) {
    router.getLdpEngine().enableInterface(iface);
  }
  clock.advance(6000);
  const pending = sniffer.executeCommand(`sudo tcpdump -c 2 -n ${flags} "ether proto 0x8847 or udp port 3503"`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  r1.getMplsOam().ping([{ kind: 'ldp-ipv4', prefix: new IPAddress('3.3.3.3'), length: 32 }]);
  return pending;
}

describe('tcpdump reads LSP ping in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(''); });

  it('witness: the capture holds a UDP datagram to port 3503', () => {
    expect(output).toContain('.3503: ');
  });

  it('names the label that carries the request', () => {
    expect(output).toMatch(/MPLS \(label \d+, tc \d+, \[S\], ttl 255\) IP 1\.1\.1\.1\.\d+ > 127\.\d+\.\d+\.1\.3503: LSP-PINGv1/);
  });

  it('prints the message type, the sequence number and the length', () => {
    expect(output).toMatch(/LSP-PINGv1, MPLS Echo Request, seq \d+, length: \d+/);
  });

  it('prints the reply the egress sends back', () => {
    expect(output).toMatch(/LSP-PINGv1, MPLS Echo Reply, seq \d+, length: \d+/);
  });
});
