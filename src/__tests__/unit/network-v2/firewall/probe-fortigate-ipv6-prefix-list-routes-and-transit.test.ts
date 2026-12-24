/*
 * Probe: IPv6 on FortiGate interfaces. Measured before the change: `config ip6-prefix-list` was refused and the prefix of the
 * interface was advertised without one; an interface with an IPv4 address only received `::/0` as an IPv6 address and owned a
 * connected route to everything; the routing table had neither ages nor priorities; the neighbour cache showed the station's zone.
 * Authority: FortiOS 7.6.2 administration guide (IPv6 address assignment, IPv6 routing pages, whose captures give the layouts of
 * `get router info6 routing-table` and `diagnose ipv6 address list`) and 7.6.7 CLI reference (system interface, config ipv6).
 *
 * A forwarded IPv6 flow had neither policy, byte count nor TCP state in its session, no traffic log was written for it, and the
 * services PING6 and ALL_ICMP6 did not exist; and a policy with `srcaddr6`/`dstaddr6` alone accepted every IPv4 flow between its
 * interfaces, its absent IPv4 addresses being read as `any`.
 *
 * Discriminated on e75895920 with this file copied: 11 of 15 fall. The 4 that pass either way: the witness (echo to the neighbour),
 * the refusal of a malformed prefix (the whole table was refused), the transit of a station to a directly connected network, and the
 * neighbour cache, whose zone only shows for a link-local neighbour.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Device { executeCommand(command: string): Promise<string> }

let clock: VirtualTimeScheduler;

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function type(device: Device, lines: readonly string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

const PREFIX_LIST = ['config ip6-prefix-list', 'edit 2001:db8:70:10::/64', 'next', 'end'];

async function lab(advertised: readonly string[] = PREFIX_LIST) {
  const fw = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const inside = new LinuxPC('linux-pc', 'INSIDE', 0, 0);
  const outside = new LinuxPC('linux-pc', 'OUTSIDE', 200, 0);
  inside.powerOn();
  outside.powerOn();
  new Cable('in').connect(fw.getPort('port1')!, inside.getPorts()[0]);
  new Cable('out').connect(fw.getPort('wan1')!, outside.getPorts()[0]);
  await type(outside, ['sudo ip link set eth0 up', 'sudo ip addr add 2001:db8:f1::1/64 dev eth0', 'sudo ip -6 route add default via 2001:db8:f1::2']);
  await type(inside, ['sudo ip link set eth0 up']);
  await type(fw, ['config system interface',
    'edit wan1', 'config ipv6', 'set ip6-address 2001:db8:f1::2/64', 'set ip6-allowaccess ping', 'end', 'next',
    'edit port2', 'set mode static', 'set ip 10.0.2.1 255.255.255.0', 'next',
    'edit port1', 'config ipv6', 'set ip6-address 2001:db8:70:10::1/64', 'set ip6-allowaccess ping', 'set ip6-send-adv enable', ...advertised, 'end', 'next', 'end',
    'config firewall policy', 'edit 1', 'set srcintf port1', 'set dstintf wan1', 'set srcaddr6 all', 'set dstaddr6 all',
    'set action accept', 'set schedule always', 'set service ALL', 'next', 'end']);
  clock.advance(5_000);
  return { fw, inside, outside };
}

async function whileClockRuns(answer: Promise<string>): Promise<string> {
  let settled = false;
  void answer.finally(() => { settled = true; });
  while (!settled) {
    clock.advance(500);
    await new Promise(resolve => setImmediate(resolve));
  }
  return answer;
}

const routeLines = (view: string): string[] => view.split('\n').filter(line => /::/.test(line));

describe('IPv6 on a FortiGate interface', () => {
  it('witness: the firewall reaches its neighbour over IPv6', async () => {
    const { fw } = await lab();
    expect(await type(fw, ['execute ping6 2001:db8:f1::1'])).toMatch(/64 bytes from 2001:db8:f1::1/);
  });

  it('a station builds its address from the advertised prefix list', async () => {
    const { fw, inside } = await lab();
    expect(await type(fw, ['show system interface port1'])).toContain('config ip6-prefix-list');
    expect(await type(inside, ['ip -6 addr show dev eth0'])).toContain('inet6 2001:db8:70:10:');
  });

  it('without a list the station learns the router and no address', async () => {
    const { inside } = await lab([]);
    expect(await type(inside, ['ip -6 addr show dev eth0'])).not.toContain('2001:db8:70:10:');
    expect(await type(inside, ['ip -6 route'])).toMatch(/default via fe80::/);
  });

  it('`autonomous-flag disable` advertises the prefix without letting the station use it', async () => {
    const { inside } = await lab(['config ip6-prefix-list', 'edit 2001:db8:70:10::/64', 'set autonomous-flag disable', 'next', 'end']);
    expect(await type(inside, ['ip -6 addr show dev eth0'])).not.toContain('2001:db8:70:10:');
    expect(await type(inside, ['ip -6 route'])).toContain('2001:db8:70:10::/64');
  });

  it('refuses a list entry that is not a prefix', async () => {
    const { fw } = await lab();
    expect(await type(fw, ['config system interface', 'edit port1', 'config ipv6', 'config ip6-prefix-list', 'edit not-a-prefix'])).not.toBe('');
  });

  it('an interface without an IPv6 address owns no IPv6 route', async () => {
    const { fw } = await lab();
    const routes = routeLines(await type(fw, ['get router info6 routing-table']));
    expect(routes.map(line => line.split(/\s+/)[1])).toEqual(['::1/128', '2001:db8:70:10::/64', '2001:db8:f1::/64']);
  });

  it('the routing table follows the documented layout, with age and priority', async () => {
    const { fw } = await lab();
    await type(fw, ['config router static6', 'edit 1', 'set gateway 2001:db8:f1::1', 'set device wan1', 'next', 'end']);
    clock.advance(60_000);
    const view = await type(fw, ['get router info6 routing-table']);
    expect(view.split('\n')[0]).toBe('IPv6 Routing Table');
    expect(view).toContain('S*      ::/0 [10/0] via 2001:db8:f1::1, wan1, 00:01:00, [1024/0]');
    expect(view).toMatch(/^C {7}2001:db8:f1::\/64 via ::, wan1, 00:01:05$/m);
  });

  it('between two routes of equal distance the lower priority forwards', async () => {
    const { fw } = await lab();
    await type(fw, ['config router static6',
      'edit 1', 'set dst 2001:db8:cafe::/48', 'set gateway 2001:db8:70:10::9', 'set device port1', 'set priority 20', 'next',
      'edit 2', 'set dst 2001:db8:cafe::/48', 'set gateway 2001:db8:f1::1', 'set device wan1', 'set priority 5', 'next', 'end']);
    const [first, second] = routeLines(await type(fw, ['get router info6 routing-table'])).filter(line => line.includes('[10/0]'));
    expect(first).toMatch(/via 2001:db8:f1::1, wan1, .*\[5\/0\]$/);
    expect(second).toMatch(/^ +\[10\/0\] via 2001:db8:70:10::9, port1, .*\[20\/0\]$/);
  });

  it('a station crosses the firewall to the outside', async () => {
    const { inside } = await lab();
    expect(await whileClockRuns(type(inside, ['ping -c 3 2001:db8:f1::1']))).toMatch(/3 packets transmitted, [23] received/);
  });

  it('the address list gives scope, flags and lifetimes', async () => {
    const { fw } = await lab();
    const view = await type(fw, ['diagnose ipv6 address list']);
    expect(view).toMatch(/^dev=\d+ devname=wan1 flag=P scope=0 prefix=64 addr=2001:db8:f1::2 preferred=4294967295 valid=4294967295 cstamp=\d+ tstamp=\d+$/m);
    expect(view).toMatch(/devname=root flag=P scope=254 prefix=128 addr=::1 /);
  });

  it('the neighbour cache names addresses without the station zone', async () => {
    const { fw, inside } = await lab();
    await type(inside, ['ping -c 1 2001:db8:70:10::1']);
    const view = await type(fw, ['diagnose ipv6 neighbor-cache list']);
    expect(view).toContain('2001:db8:70:10:');
    expect(view).not.toContain('%');
  });

  it('`PING6` and `ALL_ICMP6` are factory services, and PING6 allows the echo only', async () => {
    const { fw, inside } = await lab();
    await type(fw, ['config firewall policy', 'edit 1', 'set service HTTP', 'next', 'end']);
    expect(await whileClockRuns(type(inside, ['ping -c 2 2001:db8:f1::1']))).toContain('0 received');
    expect(await type(fw, ['config firewall policy', 'edit 1', 'set service PING6'])).toBe('');
    await type(fw, ['next', 'end']);
    expect(await whileClockRuns(type(inside, ['ping -c 2 2001:db8:f1::1']))).toMatch(/2 packets transmitted, [12] received/);
  });

  it('a session names its policy, counts its bytes and is logged with them when it ends', async () => {
    const { fw, inside } = await lab();
    await type(fw, ['config firewall policy', 'edit 1', 'set name OUT-V6', 'set logtraffic all', 'next', 'end']);
    await whileClockRuns(type(inside, ['ping -c 2 2001:db8:f1::1']));
    const session = await type(fw, ['diagnose sys session6 list']);
    expect(session).toMatch(/policy_id=1 /);
    expect(session).toMatch(/org=\d{3}\/[12]\/1 reply=\d{3}\/[12]\/1/);
    clock.advance(400_000);
    const log = await type(fw, ['execute log filter category traffic', 'execute log display']);
    expect(log).toMatch(/srcip=2001:db8:70:10:\S+ .*dstip=2001:db8:f1::1 .*policyid=1 policyname="OUT-V6" service="PING6".*sentbyte=[1-9]/);
  });

  it('a refusal by the implicit rule is logged once `fwpolicy6-implicit-log` is set, and not before', async () => {
    const { fw, inside, outside } = await lab();
    await type(inside, ['sudo ip addr add 2001:db8:70:10::99/64 dev eth0']);
    const denied = async (): Promise<string> => {
      await whileClockRuns(type(outside, ['ping -c 1 2001:db8:70:10::99']));
      return type(fw, ['execute log filter category traffic', 'execute log display']);
    };
    expect(await denied()).not.toContain('action="deny"');
    await type(fw, ['config log setting', 'set fwpolicy6-implicit-log enable', 'end']);
    expect(await denied()).toMatch(/srcip=2001:db8:f1::1 .*dstip=2001:db8:70:10::99 .*action="deny" policyid=0 service="PING6"/);
  });

  it('a policy that names IPv6 addresses only says nothing about IPv4', async () => {
    const { fw, inside, outside } = await lab();
    await type(fw, ['config system interface', 'edit wan1', 'set mode static', 'set ip 198.18.0.2 255.255.255.0', 'next', 'edit port1', 'set mode static', 'set ip 10.9.0.1 255.255.255.0', 'next', 'end']);
    await type(inside, ['sudo ip addr add 10.9.0.9/24 dev eth0', 'sudo ip route add default via 10.9.0.1']);
    await type(outside, ['sudo ip addr add 198.18.0.9/24 dev eth0', 'sudo ip route add 10.9.0.0/24 via 198.18.0.2']);
    expect(await whileClockRuns(type(inside, ['ping -c 2 198.18.0.9']))).toContain('0 received');
    await type(fw, ['config firewall policy', 'edit 1', 'set srcaddr all', 'set dstaddr all', 'next', 'end']);
    expect(await whileClockRuns(type(inside, ['ping -c 2 198.18.0.9']))).toMatch(/2 packets transmitted, [12] received/);
  });
});
