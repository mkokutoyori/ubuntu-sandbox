/**
 * A secondary zone runs on the timers of its SOA record (RFC 1035 §4.3.5 as BIND implements them in lib/dns/zone.c): after a successful refresh the next one is due `refresh` seconds later,
 * a failed one is retried `retry` seconds later, and a zone that could not be refreshed for `expire` seconds is unloaded and answered with SERVFAIL (`zone example.com/IN: expired`) until a
 * refresh succeeds again. `rndc zonestatus` of a secondary prints `next refresh` and `expires` (bin/named/server.c named_server_zonestatus, 9.18.12). The simulator never refreshed a
 * secondary on its own and never expired it. Time is evaluated when the server is next asked (a query or rndc), the simulator having no event loop of its own.
 * Discriminated with git stash on src/network: 3 of the 4 cases fall; the witness (the secondary answers right after the first transfer) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { IPAddress, SubnetMask, resetCounters, MACAddress } from '@/network/core/types';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';

const SECOND = 1000;
let clock: VirtualTimeScheduler;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const vfsOf = (server: LinuxServer): VirtualFileSystem => (server as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;

async function lab(): Promise<{ pc: LinuxPC; primary: LinuxServer; secondary: LinuxServer }> {
  const sw = new GenericSwitch('switch-generic', 'sw1', 8, 0, 0);
  const primary = new LinuxServer('linux-server', 'NS1');
  const secondary = new LinuxServer('linux-server', 'NS2');
  const pc = new LinuxPC('linux-pc', 'PC1');
  const mask = new SubnetMask('255.255.255.0');
  [primary, secondary, pc].forEach((device, index) => { new Cable(`c${index}`).connect(device.getPorts()[0], sw.getPorts()[index]); });
  primary.getPorts()[0].configureIP(new IPAddress('10.0.1.10'), mask);
  secondary.getPorts()[0].configureIP(new IPAddress('10.0.1.20'), mask);
  pc.getPorts()[0].configureIP(new IPAddress('10.0.1.2'), mask);
  vfsOf(primary).writeFile('/etc/bind/named.conf', 'options { recursion no; };\nzone "example.com" { type primary; file "/etc/bind/db.example.com"; allow-transfer { 10.0.1.20; }; };\n', 0, 0, 0o022);
  vfsOf(primary).writeFile('/etc/bind/db.example.com', '$ORIGIN example.com.\n$TTL 300\n@ IN SOA ns1.example.com. admin.example.com. ( 1 60 30 120 300 )\n  IN NS ns1.example.com.\nns1 IN A 10.0.1.10\nwww IN A 10.0.1.80\n', 0, 0, 0o022);
  vfsOf(secondary).writeFile('/etc/bind/named.conf', 'options { recursion no; };\nzone "example.com" { type secondary; primaries { 10.0.1.10; }; file "db.example.com"; };\n', 0, 0, 0o022);
  await primary.executeCommand('systemctl start named');
  await secondary.executeCommand('systemctl start named');
  await new Promise((resolve) => setTimeout(resolve, 50));
  return { pc, primary, secondary };
}

const status = async (secondary: LinuxServer): Promise<string> => secondary.executeCommand('sudo rndc zonestatus example.com');

describe('secondary zone timers', () => {
  it('WITNESS: the secondary answers once its first transfer is done', async () => {
    const { pc } = await lab();
    expect((await pc.executeCommand('dig @10.0.1.20 www.example.com +short')).trim()).toBe('10.0.1.80');
  });

  it('rndc zonestatus prints next refresh and expires, the SOA timers after the last refresh', async () => {
    const { secondary } = await lab();
    const text = await status(secondary);
    expect(text).toMatch(/^name: example\.com\ntype: secondary\n/);
    const when = (label: string): number => Date.parse(new RegExp(`${label}: (.*)`).exec(text)![1]);
    const loaded = when('last loaded');
    expect(when('next refresh') - loaded).toBe(60 * SECOND);
    expect(when('expires') - loaded).toBe(120 * SECOND);
  });

  it('with the primary gone the zone is retried, then expires and answers SERVFAIL', async () => {
    const { pc, primary, secondary } = await lab();
    await primary.executeCommand('systemctl stop named');
    clock.advance(70 * SECOND);
    expect((await pc.executeCommand('dig @10.0.1.20 www.example.com +short')).trim()).toBe('10.0.1.80');
    clock.advance(60 * SECOND);
    const expired = await pc.executeCommand('dig @10.0.1.20 www.example.com');
    expect(expired).toContain('status: SERVFAIL');
    expect(await secondary.executeCommand('sudo grep named /var/log/syslog')).toContain('zone example.com/IN: expired');
  });

  it('once the primary is back the expired zone is refreshed and served again', async () => {
    const { pc, primary } = await lab();
    await primary.executeCommand('systemctl stop named');
    clock.advance(130 * SECOND);
    expect(await pc.executeCommand('dig @10.0.1.20 www.example.com')).toContain('status: SERVFAIL');
    await primary.executeCommand('systemctl start named');
    clock.advance(40 * SECOND);
    await pc.executeCommand('dig @10.0.1.20 www.example.com');
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect((await pc.executeCommand('dig @10.0.1.20 www.example.com +short')).trim()).toBe('10.0.1.80');
  });
});
