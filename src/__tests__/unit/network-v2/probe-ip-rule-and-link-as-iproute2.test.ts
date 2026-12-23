/*
 * ip rule, ip link delete and ip route, as iproute2 and the kernel answer them.
 *
 * Authority: iproute2 5.15 ip/iprule.c (`iprule_modify()`, `print_rule()`), net/core/fib_rules.c `fib_default_rule_pref()` (a rule without
 * a priority takes the one just before the second rule of the list), net/ipv4/fib_frontend.c (the routes of a device leave with it).
 *
 * Measured before the change: `ip rule add not ...`, `fwmark` and `suppress_prefixlength` were refused; `ip link delete dev NAME` looked
 * for a device called "dev"; a host route was printed with /32 and every route added by hand with "metric 100".
 *
 * 5 cases, 4 fall before the change. Passes either way: the WITNESS (the three rules every kernel starts with).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let host: LinuxServer;
const run = (command: string): Promise<string> => host.executeCommand(command);

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  host = new LinuxServer('linux-server', 'SRV', 0, 0);
});

describe('ip rule, ip link and ip route as iproute2 and the kernel', () => {
  it('a rule without a priority goes before the previous one', async () => {
    await run('ip rule add not fwmark 51820 table 51820; ip rule add table main suppress_prefixlength 0');
    const lines = (await run('ip rule')).trim().split('\n');
    expect(lines).toEqual([
      '0:\tfrom all lookup local', '32764:\tfrom all lookup main suppress_prefixlength 0',
      '32765:\tnot from all fwmark 0xca6c lookup 51820', '32766:\tfrom all lookup main', '32767:\tfrom all lookup default',
    ]);
  });

  it('ip rule del finds the rule by its selector', async () => {
    await run('ip rule add from 192.0.2.0/24 table 100');
    expect(await run('ip rule')).toContain('from 192.0.2.0/24 lookup 100');
    expect((await run('ip rule del from 192.0.2.0/24 table 100')).trim()).toBe('');
    expect(await run('ip rule')).not.toContain('lookup 100');
  });

  it('ip link delete dev NAME removes the link and its routes', async () => {
    await run('ip link add dummy7 type dummy; ip addr add 198.51.100.1/24 dev dummy7; ip link set dummy7 up; ip route add 10.77.0.0/16 dev dummy7');
    expect(await run('ip route')).toContain('10.77.0.0/16 dev dummy7');
    expect((await run('ip link delete dev dummy7')).trim()).toBe('');
    expect(await run('ip route')).not.toContain('dummy7');
    expect(await run('ip link show dummy7')).toContain('Device "dummy7" does not exist.');
  });

  it('a host route is written without its mask, and a route added by hand has no metric', async () => {
    await run('ip addr add 192.0.2.1/24 dev eth0; ip route add 203.0.113.9/32 via 192.0.2.254; ip route add 203.0.113.64/26 via 192.0.2.254');
    const routes = await run('ip route');
    expect(routes).toMatch(/^203\.0\.113\.9 via 192\.0\.2\.254 dev eth0( linkdown)? *$/m);
    expect(routes).toMatch(/^203\.0\.113\.64\/26 via 192\.0\.2\.254 dev eth0( linkdown)? *$/m);
  });

  it('WITNESS: the three rules every kernel starts with', async () => {
    expect((await run('ip rule')).trim().split('\n').map((line) => line.split(':')[0])).toEqual(['0', '32766', '32767']);
  });
});
