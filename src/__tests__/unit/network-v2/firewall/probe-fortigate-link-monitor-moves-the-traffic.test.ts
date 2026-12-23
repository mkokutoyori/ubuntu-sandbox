/*
 * Probe: `config system link-monitor` stored a monitor that sent one echo when it was displayed and never decided anything.
 * Authority: administration guide 7.6.2, "Link monitor with route updates" (81096: the static route and the policy route are withdrawn when the
 * monitor is dead, `update-policy-route disable` keeps the latter), 505349 (layout of `diagnose sys link-monitor status`, event 0100022932),
 * capture 7.6.2 `fortios-7.6.2-misc-capture.json` (attributes, defaults, the FQDN refusal).
 * The SD-WAN probe shares the same echo engine: its latency was a constant 0.000, it is now measured on the path.
 * Discriminated on the previous commit: 4 of 8 fall. The 4 others: the witness and the three settings that keep the route, vacuous when nothing ever withdrew it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let clock: VirtualTimeScheduler;
beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: { executeCommand(command: string): Promise<string> }, commands: readonly string[]): Promise<string> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out.join('\n');
}

const monitor = (...extra: string[]) => ['config system link-monitor', 'edit "MAIN"', 'set srcintf "port1"', 'set server "203.0.113.1"',
  'set interval 1000', 'set failtime 3', 'set recoverytime 2', ...extra, 'next', 'end'];

async function lab(extra: readonly string[]) {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const main = new LinuxServer('linux-server', 'MAIN', 200, 0);
  const backup = new LinuxServer('linux-server', 'BACKUP', 200, 200);
  new Cable('w1').connect(fgt.getPort('port1')!, main.getPort('eth0')!);
  new Cable('w2').connect(fgt.getPort('port2')!, backup.getPort('eth0')!);
  await type(main, ['ip addr add 203.0.113.1/24 dev eth0', 'ip link set eth0 up']);
  await type(backup, ['ip addr add 198.51.100.1/24 dev eth0', 'ip link set eth0 up']);
  await type(fgt, ['config system interface', 'edit port1', 'set mode static', 'set ip 203.0.113.2 255.255.255.0', 'next',
    'edit port2', 'set mode static', 'set ip 198.51.100.2 255.255.255.0', 'next', 'end',
    'config router static', 'edit 1', 'set gateway 203.0.113.1', 'set device "port1"', 'set distance 5', 'next',
    'edit 2', 'set gateway 198.51.100.1', 'set device "port2"', 'set distance 20', 'next', 'end', ...extra]);
  const route = () => fgt.executeCommand('get router info routing-table static');
  return { fgt, main, route };
}

describe('a dead link monitor moves the traffic', () => {
  it('withdraws the static route after failtime, and gives it back after recoverytime', async () => {
    const { main, route } = await lab(monitor());
    clock.advance(5_000);
    expect(await route()).toContain('via 203.0.113.1, port1');
    await main.executeCommand('iptables -A INPUT -p icmp -j DROP');
    clock.advance(2_500);
    expect(await route()).toContain('via 203.0.113.1, port1');
    clock.advance(2_000);
    expect(await route()).toContain('via 198.51.100.1, port2');
    await main.executeCommand('iptables -F');
    clock.advance(3_000);
    expect(await route()).toContain('via 203.0.113.1, port1');
  });

  it('witness: without a monitor the route stays', async () => {
    const { main, route } = await lab([]);
    await main.executeCommand('iptables -A INPUT -p icmp -j DROP');
    clock.advance(10_000);
    expect(await route()).toContain('via 203.0.113.1, port1');
  });

  it.each([['update-static-route disable'], ['service-detection enable'], ['status disable']])('%s keeps the route', async (setting) => {
    const { main, route } = await lab(monitor(`set ${setting}`));
    await main.executeCommand('iptables -A INPUT -p icmp -j DROP');
    clock.advance(10_000);
    expect(await route()).toContain('via 203.0.113.1, port1');
  });

  it('removing the monitor gives the route back', async () => {
    const { fgt, main, route } = await lab(monitor());
    await main.executeCommand('iptables -A INPUT -p icmp -j DROP');
    clock.advance(6_000);
    expect(await route()).toContain('port2');
    await type(fgt, ['config system link-monitor', 'delete "MAIN"', 'end']);
    expect(await route()).toContain('via 203.0.113.1, port1');
  });

  it('logs the change as 0100022932 and prints both ends of the probe', async () => {
    const { fgt, main } = await lab(monitor());
    await main.executeCommand('iptables -A INPUT -p icmp -j DROP');
    clock.advance(6_000);
    const log = await type(fgt, ['execute log filter category event', 'execute log display']);
    expect(log).toContain('logid="0100022932"');
    expect(log).toContain('msg="Link Monitor changed state from alive to dead, protocol: ping."');
    const status = await fgt.executeCommand('diagnose sys link-monitor status');
    expect(status).toContain('Link Monitor: MAIN, Status: dead, Server num(1), HA state: local(dead), shared(dead)');
    expect(status).toContain('Peer: 203.0.113.1(203.0.113.1)');
    expect(status).toContain('Source IP(203.0.113.2)');
  });
});

describe('the SD-WAN health check', () => {
  it('measures the latency of the path', async () => {
    const { fgt, main } = await lab(['config router static', 'purge', 'end', 'config system sdwan', 'set status enable', 'config members', 'edit 1',
      'set interface "port1"', 'set gateway 203.0.113.1', 'next', 'end', 'config health-check', 'edit "HC"', 'set server "203.0.113.1"', 'set members 1',
      'next', 'end', 'end']);
    await main.executeCommand('tc qdisc add dev eth0 root netem delay 80ms');
    clock.advance(5_000);
    const shown = await fgt.executeCommand('diagnose sys sdwan health-check');
    expect(Number(/latency\(([\d.]+)\)/.exec(shown)?.[1])).toBeGreaterThanOrEqual(80);
  });
});
