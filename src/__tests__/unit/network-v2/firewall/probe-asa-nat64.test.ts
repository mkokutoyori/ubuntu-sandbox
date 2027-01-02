/*
 * NAT64 and NAT46 on the ASA: IPv6 hosts reach IPv4 servers through a static rule that maps the IPv4 network into a /96 prefix and a dynamic rule
 * that gives them an IPv4 address. Authority: ASA command reference (nat (object), section NAT and IPv6: 192.168.1.4 behind
 * 201b::0/96 is 201b::0.192.168.1.4). Before the change a rule that mixes the two families was refused: every case falls
 * but the last one (a publication without the rule for the clients leads nowhere).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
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
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ipv6 nd suppress-ra', 'ipv6 address 2001:db8:1::1/64', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif outside', 'ip address 203.0.113.1 255.255.255.0', 'no shutdown', 'exit', ...settings);
  await type(inner, 'sudo ip link set eth0 up', 'sudo ip -6 addr add 2001:db8:1::10/64 dev eth0', 'sudo ip -6 route add default via 2001:db8:1::1');
  await type(outer, 'sudo ip link set eth0 up', 'sudo ip addr add 203.0.113.10/24 dev eth0', 'sudo ip route add default via 203.0.113.1');
  return { fw, inner, outer };
}

const reaches = async (host: LinuxPC, target: string): Promise<boolean> => (await meanwhile(host.executeCommand(`ping -6 -c 1 -W 1 ${target}`))).includes(' 0% packet loss');
const opens = async (host: LinuxPC, target: string, port: number): Promise<boolean> => /succeeded|open/i.test(await meanwhile(host.executeCommand(`nc -6 -z -v -w 2 ${target} ${port}`)));
const V4 = ['object network ANY4', 'subnet 0.0.0.0 0.0.0.0', 'nat (outside,inside) static 2001:db8:64::/96'];
const LAN = ['object network LAN', 'subnet 2001:db8:1::/64'];
const SERVER = '2001:db8:64::cb00:710a';

describe('NAT64', () => {
  it('reaches an IPv4 server behind the address of the interface', async () => {
    const { fw, inner, outer } = await lab(...V4, ...LAN, 'nat (inside,outside) dynamic interface', 'exit');
    expect(await reaches(inner, SERVER)).toBe(true);
    expect(await opens(inner, SERVER, 22)).toBe(true);
    expect(await opens(inner, SERVER, 23)).toBe(false);
    expect(await type(outer, 'ip neigh')).toMatch(/^203\.0\.113\.1 /);
    expect((await meanwhile(outer.executeCommand('ping -c 1 -W 1 203.0.113.1'))).includes(' 0% packet loss')).toBe(true);
    expect(await type(fw, 'show nat')).toMatch(/source dynamic LAN interface\n {4}translate_hits = [1-9]/);
  });

  it('reaches it behind a pool, and answers the ARP for the pool', async () => {
    const { inner, outer } = await lab(...V4, 'object network POOL', 'range 203.0.113.50 203.0.113.59', ...LAN, 'nat (inside,outside) dynamic POOL', 'exit');
    expect(await reaches(inner, SERVER)).toBe(true);
    expect(await type(outer, 'ip neigh')).toMatch(/203\.0\.113\.5\d /);
  });

  it('passes the access list on the real addresses of both families', async () => {
    const { fw, inner } = await lab(...V4, ...LAN, 'nat (inside,outside) dynamic interface', 'exit',
      'access-list IN extended permit tcp any6 host 203.0.113.10 eq ssh', 'access-group IN in interface inside');
    expect(await opens(inner, SERVER, 22)).toBe(true);
    expect(await reaches(inner, SERVER)).toBe(false);
    expect(await type(fw, 'show access-list IN')).toMatch(/hitcnt=[1-9]/);
  });

  it('needs both rules, and follows a change of the object', async () => {
    const { fw, inner } = await lab(...V4, 'exit');
    expect(await reaches(inner, SERVER)).toBe(false);
    await type(fw, 'object network LAN', 'subnet 2001:db8:77::/64', 'nat (inside,outside) dynamic interface', 'exit');
    expect(await reaches(inner, SERVER)).toBe(false);
    await type(fw, 'object network LAN', 'subnet 2001:db8:1::/64', 'exit');
    expect(await reaches(inner, SERVER)).toBe(true);
    await type(fw, 'object network ANY4', 'no nat (outside,inside) static 2001:db8:64::/96', 'exit');
    expect(await reaches(inner, SERVER)).toBe(false);
  });

  it('maps one server to one address with net-to-net', async () => {
    const { fw, inner } = await lab('object network SRV4', 'host 203.0.113.10', 'nat (outside,inside) static 2001:db8:1::99 net-to-net', ...LAN, 'nat (inside,outside) dynamic interface', 'exit');
    expect(await reaches(inner, '2001:db8:1::99')).toBe(true);
    expect(await type(fw, 'show running-config')).toContain(' nat (outside,inside) static 2001:db8:1::99 net-to-net');
  });

  it('refuses what nothing translates', async () => {
    const { fw } = await lab('object network SRV4', 'host 203.0.113.10');
    for (const line of ['nat (outside,inside) static 2001:db8:1::99', 'nat (outside,inside) static 2001:db8:64::/96 dns', 'nat (outside,inside) dynamic 2001:db8:1::99']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, ...LAN);
    for (const line of ['nat (inside,outside) static 203.0.113.99', 'nat (inside,outside) static interface']) expect(await type(fw, line), line).toMatch(REFUSED);
  });
});

const PUBLISHED = ['object network WEB6', 'host 2001:db8:1::10', 'nat (inside,outside) static 203.0.113.80'];
const reaches4 = async (host: LinuxPC, target: string): Promise<boolean> => (await meanwhile(host.executeCommand(`ping -c 1 -W 1 ${target}`))).includes(' 0% packet loss');
const opens4 = async (host: LinuxPC, target: string, port: number): Promise<boolean> => /succeeded|open/i.test(await meanwhile(host.executeCommand(`nc -z -v -w 2 ${target} ${port}`)));

describe('NAT46', () => {
  it('publishes an IPv6 server under an IPv4 address, when the list allows its real address', async () => {
    const { fw, inner, outer } = await lab(...V4, ...PUBLISHED, 'exit');
    expect(await reaches4(outer, '203.0.113.80')).toBe(false);
    await type(fw, 'access-list OUT extended permit icmp any4 any4', 'access-list OUT extended permit tcp any4 host 2001:db8:1::10 eq ssh', 'access-group OUT in interface outside');
    expect(await opens4(outer, '203.0.113.80', 22)).toBe(true);
    expect(await opens4(outer, '203.0.113.80', 23)).toBe(false);
    expect(await type(outer, 'ip neigh')).toContain('203.0.113.80 ');
    expect(await type(inner, 'ip -6 neigh')).not.toContain('203.0.113');
    expect(await type(fw, 'show access-list OUT')).toMatch(/2001:db8:1::10.*hitcnt=[1-9]/);
  });

  it('carries large packets opened by either family', async () => {
    const { inner, outer } = await lab(...V4, ...PUBLISHED, 'exit', 'access-list OUT extended permit ip any any', 'access-group OUT in interface outside');
    expect(await meanwhile(outer.executeCommand('ping -c 1 -W 1 -s 3000 203.0.113.80'))).toContain(' 0% packet loss');
    expect(await meanwhile(inner.executeCommand(`ping -6 -c 1 -W 1 -s 3000 ${SERVER}`))).toContain(' 0% packet loss');
  });

  it('still lets that server open connections, under the same address', async () => {
    const { inner, outer } = await lab(...V4, ...PUBLISHED, 'exit');
    expect(await reaches(inner, SERVER)).toBe(true);
    expect(await type(outer, 'ip neigh')).toContain('203.0.113.80 ');
  });

  it('needs the rule that gives the IPv4 clients an IPv6 address', async () => {
    const { outer } = await lab(...PUBLISHED, 'exit', 'access-list OUT extended permit ip any any', 'access-group OUT in interface outside');
    expect(await opens4(outer, '203.0.113.80', 22)).toBe(false);
  });
});
