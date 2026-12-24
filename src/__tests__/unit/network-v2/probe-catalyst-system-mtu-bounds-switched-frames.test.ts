/**
 * Probe — Catalyst `system mtu <1500-9216>` / `show system mtu`
 * (official_docs/cisco IOS XE 17.15 Catalyst 9600: range 1500-9216, default
 * 1500, "Global Ethernet MTU is 1500 bytes."). The global MTU bounds the
 * frames the switch forwards: a larger IPv4 packet is dropped as a giant.
 * Discriminated with `git stash push -q -- src/network`: 3 of 5 cases fall on
 * the base (command unknown). Pass either way: the 1000-byte ping witness
 * (the lab forwards before MTU is blamed) and the 8000-byte ping at the
 * default MTU, which the base also loses (the host cannot emit it) - the
 * raise-then-forward case is the one that proves the switch was the limit.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, IPAddress, SubnetMask } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function lab() {
  const a = new LinuxPC('linux-pc', 'A');
  const b = new LinuxPC('linux-pc', 'B');
  const sw = new CiscoSwitch('switch-cisco', 'SW', 8);
  new Cable('c1').connect(a.getPorts()[0], sw.getPort('FastEthernet0/1')!);
  new Cable('c2').connect(b.getPorts()[0], sw.getPort('FastEthernet0/2')!);
  const mask = new SubnetMask('255.255.255.0');
  a.getPorts()[0].configureIP(new IPAddress('10.9.9.1'), mask);
  b.getPorts()[0].configureIP(new IPAddress('10.9.9.2'), mask);
  for (const host of [a, b]) await host.executeCommand('sudo ip link set eth0 mtu 9000');
  const cli = async (...lines: string[]) => { for (const l of lines) await sw.executeCommand(l); };
  return { a, sw, cli };
}

describe('system mtu', () => {
  it('witness: a normal-sized ping crosses the default 1500 switch', async () => {
    const { a } = await lab();
    expect(await a.executeCommand('ping -c 1 -s 1000 10.9.9.2')).toMatch(/1 received/);
  });

  it('show system mtu reports the default', async () => {
    const { sw, cli } = await lab();
    await cli('enable');
    expect(await sw.executeCommand('show system mtu')).toBe('Global Ethernet MTU is 1500 bytes.');
  });

  it('drops a jumbo packet while the global MTU is 1500', async () => {
    const { a } = await lab();
    expect(await a.executeCommand('ping -c 1 -s 8000 10.9.9.2')).toMatch(/0 received|100% packet loss/);
  });

  it('forwards it once the global MTU is raised', async () => {
    const { a, sw, cli } = await lab();
    await cli('enable', 'configure terminal', 'system mtu 9000', 'end');
    expect(await sw.executeCommand('show system mtu')).toBe('Global Ethernet MTU is 9000 bytes.');
    expect(await a.executeCommand('ping -c 1 -s 8000 10.9.9.2')).toMatch(/1 received/);
  });

  it('refuses a value outside 1500-9216', async () => {
    const { sw, cli } = await lab();
    await cli('enable', 'configure terminal');
    expect(await sw.executeCommand('system mtu 9999')).toMatch(/Invalid input|range/i);
  });
});
