/**
 * Probe: an LACP exchange between two Cisco switches is read by tcpdump in real bytes.
 *
 * Measured with a lab (two Cisco switches whose Fa0/1 ports sit on a hub with a Linux sniffer, `channel-group 1 mode active` on both): the
 * LACPDUs travelled as structured objects with no bytes to show, so `tcpdump -e -v ether proto 0x8809` could not print the actor and partner
 * TLVs. They are now written as 802.3ad §43.4.2 bytes (110 bytes, the length print-slow.c reports) and printed as print-slow.c does.
 * The Marker PDU of the engine declared a TLV length of 0x16 where 802.3ad §43.5.3.2 fixes 16; that value was pinned by a test, which is corrected.
 *
 * Discriminated with `git stash push -- src/network` (the new modules stay, the hooks of CaptureFrame.ts and TcpdumpFormat.ts are reverted): the
 * two printing cases fall before the change; the witness (the capture holds frames to the slow-protocols group address) passes either way and
 * proves the lab sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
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
  const first = new CiscoSwitch('switch-cisco', 'SW1', 8);
  const second = new CiscoSwitch('switch-cisco', 'SW2', 8);
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(first.getPort('FastEthernet0/1')!, hub.getPort('eth0')!);
  new Cable('b').connect(second.getPort('FastEthernet0/1')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  const pending = sniffer.executeCommand('sudo tcpdump -c 6 -e -v ether proto 0x8809');
  await new Promise((resolve) => setTimeout(resolve, 50));
  for (const switchDevice of [first, second]) {
    await type(switchDevice, ['enable', 'configure terminal', 'interface FastEthernet0/1', 'channel-group 1 mode active', 'end']);
  }
  await clock.advance(40_000);
  return pending;
}

describe('tcpdump reads LACP in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds frames to the slow-protocols group address', () => {
    expect(output).toContain('01:80:c2:00:00:02');
  });

  it('names the ethertype and prints the LACPDU line', () => {
    expect(output).toContain('ethertype Slow Protocols (0x8809), length 124: LACPv1, length 110');
  });

  it('prints the actor, partner and collector TLVs', () => {
    expect(output).toContain('Actor Information TLV (0x01), length 20');
    expect(output).toContain('Partner Information TLV (0x02), length 20');
    expect(output).toContain('Collector Information TLV (0x03), length 16');
    expect(output).toMatch(/System [0-9a-f:]{17}( \(oui \w+\))?, System Priority 32768, Key \d+, Port \d+, Port Priority 32768/);
    expect(output).toContain('State Flags [Activity, Aggregation');
  });
});
