/*
 * IPv6 on the ASA: addresses, neighbour discovery settings, static routes, neighbours, ICMPv6 rules and views, on the IPv6
 * data plane shared by the routers and the FortiGate.
 * Authority: ASA command reference (ipv6 address, enable, route, neighbor, icmp, nd suppress-ra, ra-interval, ra-lifetime,
 * prefix, dad attempts, show ipv6 interface, route, neighbor, traffic).
 * On the previous sources every case falls.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(500);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const [inner, outer] = ['IN', 'OUT'].map((name) => new LinuxPC('linux-pc', name, 0, 0));
  new Cable('a').connect(fw.getPort('GigabitEthernet0/0')!, inner.getPort('eth0')!);
  new Cable('b').connect(fw.getPort('GigabitEthernet0/1')!, outer.getPort('eth0')!);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ipv6 address 2001:db8:1::1/64', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', 'ipv6 address 2001:db8:2::1/64', 'no shutdown', 'exit', ...settings);
  for (const [host, net] of [[inner, 1], [outer, 2]] as const) {
    await type(host, 'sudo ip link set eth0 up', `sudo ip -6 addr add 2001:db8:${net}::10/64 dev eth0`, `sudo ip -6 route add default via 2001:db8:${net}::1`);
  }
  return { fw, inner, outer };
}

const reaches = async (host: LinuxPC, target: string): Promise<boolean> => (await meanwhile(host.executeCommand(`ping -6 -c 1 -W 1 ${target}`))).includes(' 0% packet loss');

describe('the traffic', () => {
  it('goes from the trusted side to the other and not back, until a list says so', async () => {
    const { fw, inner, outer } = await lab();
    expect(await reaches(inner, '2001:db8:2::10')).toBe(true);
    expect(await reaches(outer, '2001:db8:1::10')).toBe(false);
    await type(fw, 'access-list OUT extended permit icmp6 any6 host 2001:db8:1::10', 'access-group OUT in interface outside');
    expect(await reaches(outer, '2001:db8:1::10')).toBe(true);
  });

  it('answers a ping to its own address and pings the hosts', async () => {
    const { fw, inner } = await lab();
    expect(await reaches(inner, '2001:db8:1::1')).toBe(true);
    expect(await type(fw, 'ping 2001:db8:2::10')).toMatch(/Sending 5, 100-byte ICMP Echos to 2001:db8:2::10, timeout is 2 seconds:\n[?!]!!!!\nSuccess rate is (?:100|80) percent/);
  });

  it('ICMPv6 rules decide what the box answers', async () => {
    const { fw, inner } = await lab('ipv6 icmp permit any neighbor-solicitation inside', 'ipv6 icmp permit any neighbor-advertisement inside');
    expect(await reaches(inner, '2001:db8:1::1')).toBe(false);
    await type(fw, 'ipv6 icmp permit 2001:db8:1::/64 echo-request inside');
    expect(await reaches(inner, '2001:db8:1::1')).toBe(true);
    expect(await type(fw, 'show ipv6 icmp')).toBe('ipv6 icmp permit any neighbor-solicitation inside\nipv6 icmp permit any neighbor-advertisement inside\nipv6 icmp permit 2001:db8:1::/64 echo-request inside');
  });

  it('a static route leads beyond the neighbour and disappears with its command', async () => {
    const { fw, inner, outer } = await lab('ipv6 route outside 2001:db8:9::/48 2001:db8:2::10');
    await type(outer, 'sudo ip -6 addr add 2001:db8:9::9/128 dev lo');
    expect(await reaches(inner, '2001:db8:9::9')).toBe(true);
    expect(await type(fw, 'show ipv6 route')).toMatch(/\nS {3}2001:db8:9::\/48 \[1\/0\]\n {5}via 2001:db8:2::10, outside\n/);
    await type(fw, 'no ipv6 route outside 2001:db8:9::/48 2001:db8:2::10');
    expect(await reaches(inner, '2001:db8:9::9')).toBe(false);
  });
});

describe('the interface', () => {
  it('gives its prefix to the hosts that listen, unless suppressed', async () => {
    const { fw } = await lab();
    const guest = new LinuxPC('linux-pc', 'GUEST', 0, 0);
    new Cable('g').connect(fw.getPort('GigabitEthernet0/2')!, guest.getPort('eth0')!);
    await type(guest, 'sudo ip link set eth0 up');
    await type(fw, 'interface GigabitEthernet0/2', 'nameif guests', 'no shutdown', 'ipv6 nd suppress-ra', 'ipv6 address 2001:db8:3::1/64', 'exit');
    clock.advance(400_000);
    expect(await type(guest, 'ip -6 addr show dev eth0')).not.toContain('2001:db8:3:');
    await type(fw, 'interface GigabitEthernet0/2', 'no ipv6 nd suppress-ra', 'exit');
    clock.advance(400_000);
    expect(await type(guest, 'ip -6 addr show dev eth0')).toContain('2001:db8:3:');
  });

  it('describes itself, in full and briefly', async () => {
    const { fw } = await lab('interface GigabitEthernet0/1', 'ipv6 nd ra-interval 60', 'ipv6 nd ra-lifetime 900', 'exit');
    const view = await type(fw, 'show ipv6 interface outside');
    expect(view).toMatch(/^outside is up, line protocol is up\n {2}IPv6 is enabled, link-local address is fe80::[0-9a-f:]+\n {2}Global unicast address\(es\):\n {4}2001:db8:2::1, subnet is 2001:db8:2::\/64\n {2}Joined group address\(es\):\n {4}ff02::1\n/);
    expect(view).toContain('\n    ff02::1:ff00:1\n');
    expect(view).toContain('ND router advertisements are sent every 60 seconds\n  ND router advertisements live for 900 seconds');
    expect(await type(fw, 'show ipv6 interface brief')).toMatch(/^inside \[up\/up\]\n {4}fe80::[0-9a-f:]+\n {4}2001:db8:1::1\noutside \[up\/up\]\n/);
  });

  it('builds its address from its MAC and keeps a chosen link-local one', async () => {
    const { fw } = await lab('interface GigabitEthernet0/2', 'nameif dmz', 'no shutdown', 'ipv6 address 2001:db8:5::/64 eui-64', 'ipv6 address fe80::5 link-local', 'exit');
    expect(await type(fw, 'show ipv6 interface dmz')).toMatch(/link-local address is fe80::5\n[\s\S]*2001:db8:5:0?:?[0-9a-f:]*ff:fe[0-9a-f:]+, subnet is 2001:db8:5::\/64/);
    await type(fw, 'interface GigabitEthernet0/2');
    for (const line of ['ipv6 address 2001:db8:1::1/64', 'ipv6 address 2001:db8:5::1 link-local', 'ipv6 address ff02::9/64', 'ipv6 nd ra-interval 2', 'ipv6 nd dad attempts 601']) expect(await type(fw, line), line).toMatch(REFUSED);
  });
});

describe('the views and the configuration', () => {
  it('lists the routes and the neighbours', async () => {
    const { fw, inner } = await lab('ipv6 neighbor 2001:db8:2::99 outside 0002.7d1a.9472');
    await reaches(inner, '2001:db8:1::1');
    await type(fw, 'ping 2001:db8:1::10');
    const routes = await type(fw, 'show ipv6 route');
    expect(routes).toMatch(/^IPv6 Routing Table - \d+ entries\nCodes: C - Connected, L - Local, S - Static, B - BGP\n/);
    expect(routes).toMatch(/\nL {3}2001:db8:1::1\/128 \[0\/0\]\n {5}via ::, inside\n/);
    expect(routes).toMatch(/\nC {3}2001:db8:1::\/64 \[0\/0\]\n {5}via ::, inside\n/);
    const neighbours = await type(fw, 'show ipv6 neighbor');
    expect(neighbours).toMatch(/^IPv6 Address +Age Link-layer Addr State Interface\n/);
    expect(neighbours).toMatch(/\n2001:db8:1::10 +0 [0-9a-f.]{14} (?:REACH|STALE|DELAY) +inside/);
    expect(neighbours).toMatch(/\n2001:db8:2::99 +- 0002\.7d1a\.9472 REACH +outside/);
    await type(fw, 'clear ipv6 neighbors');
    expect((await type(fw, 'show ipv6 neighbor')).split('\n')).toHaveLength(2);
    expect(await type(fw, 'show ipv6 traffic')).toMatch(/^IPv6 statistics:\n {2}Rcvd: +[1-9]/);
  });

  it('comes back from the topology and follows the interface names', async () => {
    const { fw, inner } = await lab('ipv6 route outside ::/0 2001:db8:2::10 20', 'ipv6 icmp deny any echo-reply outside', 'interface GigabitEthernet0/0', 'ipv6 nd prefix 2001:db8:77::/64 3600 1800 off-link', 'ipv6 nd managed-config-flag', 'nameif lan', 'exit');
    expect(await reaches(inner, '2001:db8:1::1')).toBe(true);
    const twin = [...(await importTopology(JSON.parse(JSON.stringify(exportTopology('t', new Map([[fw.getId(), fw]]), []))))).deviceInstances.values()][0] as AsaFirewall;
    await type(twin, 'enable', 'configure terminal');
    for (const view of ['show running-config ipv6', 'show running-config interface GigabitEthernet0/0']) expect(await type(twin, view)).toBe(await type(fw, view));
    expect(await type(twin, 'show running-config interface GigabitEthernet0/0')).toContain(' ipv6 address 2001:db8:1::1/64\n ipv6 nd managed-config-flag\n ipv6 nd prefix 2001:db8:77::/64 3600 1800 off-link');
    expect(await type(twin, 'show running-config ipv6')).toBe('ipv6 icmp deny any echo-reply outside\nipv6 route outside ::/0 2001:db8:2::10 20');
    await type(fw, 'interface GigabitEthernet0/0', 'no ipv6 address 2001:db8:1::1/64');
    expect(await type(fw, 'show ipv6 interface brief')).toContain('lan [up/up]\n    unassigned');
  });
});
