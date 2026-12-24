/**
 * Two defects read on one lab where a router answers "net unreachable":
 *
 * - `tracert` sends its three probes one after the other and waits the whole
 *   timeout (`-w`, 4000 ms by default) for each answer. The simulator compressed
 *   that wait to 80 ms without moving the clock, so a router whose limiter
 *   (one unreachable per 500 ms) had just answered something else swallowed the
 *   three probes of every hop: `Request timed out.` where the real command shows
 *   the router's report.
 * - a router quotes 28 bytes of the offending packet, and tcpdump printed
 *   `wrong icmp cksum` on it: the capture computed the checksum over the whole
 *   offending packet, then cut the message.
 *
 * DISCRIMINATION against the parent tree: 2 of the 4 cases fall (the report
 * after a consumed limiter, the checksum). The report with an idle limiter and
 * the capture's own line are the witnesses and pass either way.
 */
import { describe, it, expect } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

const MASK = new SubnetMask('255.255.255.0');

async function lab(): Promise<{ windows: WindowsPC; linux: LinuxPC }> {
  const router = new CiscoRouter('R1', 0, 0);
  const windows = new WindowsPC('windows-pc', 'WIN');
  const linux = new LinuxPC('linux-pc', 'LIN', 0, 0);
  for (const device of [router, windows, linux]) device.powerOn();
  new Cable('a').connect(windows.getPorts()[0], router.getPort('GigabitEthernet0/0')!);
  new Cable('b').connect(linux.getPort('eth0')!, router.getPort('GigabitEthernet0/1')!);
  for (const line of ['enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'end']) await router.executeCommand(line);
  windows.getPorts()[0].configureIP(new IPAddress('10.0.0.2'), MASK);
  await windows.executeCommand('route add 0.0.0.0 mask 0.0.0.0 10.0.0.1');
  linux.getPort('eth0')!.configureIP(new IPAddress('10.0.1.2'), MASK);
  await linux.executeCommand('sudo ip route add default via 10.0.1.1');
  return { windows, linux };
}

const REPORT = '10.0.0.1  reports: Destination net unreachable.';

describe('tracert waits for each lost probe', () => {
  it('reports the router when its limiter is idle', async () => {
    const { windows } = await lab();
    expect(await windows.executeCommand('tracert -d -h 3 10.99.99.99')).toContain(REPORT);
  });

  it('still reports it when the limiter has just answered another packet', async () => {
    const { windows } = await lab();
    await windows.executeCommand('ping -n 1 10.88.88.88');
    const trace = await windows.executeCommand('tracert -d -h 3 10.99.99.99');
    expect(trace).toContain(REPORT);
    expect(trace).not.toContain('Request timed out.');
  });
});

describe('a truncated ICMP error carries the checksum of what is on the wire', () => {
  async function captured(): Promise<string> {
    const { linux } = await lab();
    const capture = linux.executeCommand('sudo tcpdump -c 1 -nn -v -i eth0 "icmp[icmptype] == icmp-unreach"');
    await new Promise((resolve) => setTimeout(resolve, 50));
    await linux.executeCommand('nc -u -w 1 10.99.99.99 5000 <<< "a datagram longer than eight bytes"');
    return String(await capture);
  }

  it('prints the router\'s message', async () => {
    expect(await captured()).toMatch(/10\.0\.1\.1 > 10\.0\.1\.2: ICMP net 10\.99\.99\.99 unreachable, length 36/);
  });

  it('finds its checksum right', async () => {
    expect(await captured()).not.toContain('wrong icmp cksum');
  });
});
