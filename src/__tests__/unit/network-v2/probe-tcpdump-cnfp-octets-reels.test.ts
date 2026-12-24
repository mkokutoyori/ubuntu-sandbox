/**
 * Probe: a NetFlow export is read by `tcpdump -T cnfp` (print-cnfp.c, tcpdump 4.99.4) on the collector.
 *
 * Measured with a lab (a Cisco router with `ip flow ingress` and `ip flow-export destination 10.0.2.50 9996`, a ping across it, the collector a Linux host running
 * tcpdump): the NetFlow v5 datagram travelled as a structured object counted as 24 + 48 bytes per record, with no bytes to show, and `-T cnfp` was refused (`no cnfp
 * printer`). The datagram is now written as the 24-byte header and the 48-byte records of Cisco's v5 format (v9: header, template flow set, data flow set padded to 4 bytes,
 * and its real size is what the datagram declares), and `-T <type>` forces the UDP printer for the types the simulator has (vxlan, snmp, tftp, radius, domain, cnfp).
 * print-cnfp.c at tag tcpdump-4.99.4 is ported with its own reading of the record count (a 32-bit read at the 16-bit count field), which prints `[|cnfp]` after the
 * records when the uptime is below 65536 ms, as the C does.
 *
 * Discriminated with `git stash push -- src/network` (the new modules stay, the hooks and the -T option are reverted): all three cases fall before the change, the witness included,
 * because `-T cnfp` was refused and the capture never started.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

async function run(router: CiscoRouter, lines: string[]): Promise<void> {
  for (const line of lines) await router.executeCommand(line);
}

async function capture(flags: string): Promise<string> {
  resetCounters(); resetDeviceCounters(); Logger.reset(); EquipmentRegistry.resetInstance();
  const clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  const router = new CiscoRouter('R1');
  const source = new LinuxPC('A');
  const destination = new LinuxPC('B');
  const collector = new LinuxPC('COL');
  source.powerOn(); destination.powerOn(); collector.powerOn();
  new Cable('x').connect(router.getPort('GigabitEthernet0/0')!, source.getPort('eth0')!);
  new Cable('y').connect(router.getPort('GigabitEthernet0/1')!, destination.getPort('eth0')!);
  new Cable('z').connect(router.getPort('GigabitEthernet0/2')!, collector.getPort('eth0')!);
  source.configureInterface('eth0', new IPAddress('10.0.0.10'), new SubnetMask('255.255.255.0'));
  destination.configureInterface('eth0', new IPAddress('10.0.1.10'), new SubnetMask('255.255.255.0'));
  collector.configureInterface('eth0', new IPAddress('10.0.2.50'), new SubnetMask('255.255.255.0'));
  await source.executeCommand('sudo ip route add default via 10.0.0.1');
  await destination.executeCommand('sudo ip route add default via 10.0.1.1');
  await run(router, [
    'enable', 'configure terminal', 'ip routing',
    'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'ip flow ingress', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/2', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown', 'exit',
    'ip flow-export destination 10.0.2.50 9996', 'ip flow-export version 5', 'end',
  ]);
  const pending = collector.executeCommand(`sudo tcpdump -c 1 -n ${flags} "udp port 9996"`);
  await new Promise((resolve) => setTimeout(resolve, 50));
  await clock.advanceUntilSettled(source.executeCommand('ping -c 2 10.0.1.10'));
  clock.advance(60_000);
  await new Promise((resolve) => setTimeout(resolve, 0));
  return pending;
}

describe('tcpdump -T cnfp reads a NetFlow export in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture('-T cnfp'); });

  it('witness: the capture holds a datagram to port 9996', () => {
    expect(output).toContain('.9996: ');
  });

  it('prints the header with its uptime, time, sequence number and record count', () => {
    expect(output).toMatch(/10\.0\.2\.1\.\d+ > 10\.0\.2\.50\.9996: NetFlow v5, \d+\.\d{3} uptime, \d+\.\d{9}, #\d+, \d+ recs/);
    expect(output).toContain(' [|cnfp]');
  });

  it('prints the endpoints of the flows the ping made', () => {
    expect(output).toMatch(/10\.0\.0\.10\/\d+:\d+:\d+ > 10\.0\.1\.10\/\d+:\d+:\d+ /);
    expect(output).toMatch(/icmp|1 tos 0, \d+ \(\d+ octets\)/);
  });
});
