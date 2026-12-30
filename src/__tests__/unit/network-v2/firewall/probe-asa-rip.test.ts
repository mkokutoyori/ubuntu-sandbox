/*
 * RIP on the Cisco ASA, on the RIP engine the routers and the FortiGate run.
 *
 * Authorities: Cisco Secure Firewall ASA Series Command Reference (router rip,
 * network, version, auto-summary, passive-interface, default-information
 * originate, redistribute, the rip interface commands, show rip database), and
 * RFC 1058 for version 1, which carries no mask.
 *
 * Before the change `router rip` was an unknown command and nothing was learnt.
 * On the previous sources 13 of the 14 cases fall. The one that passes either way
 * is "witness: without router rip nothing is learnt...": the lab itself is sound.
 */
import { describe, it, expect } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { asaBesideAsa, asaBesideRouter, AsaRoutingLab, learntRoutes, PERMIT_ICMP, play, powerCycled, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const VERSION_TWO = ['router rip', 'network 10.0.0.0', 'network 192.168.1.0', 'version 2', 'no auto-summary', 'exit'];
const RIGHT = ['router rip', 'network 10.0.0.0', 'network 192.168.2.0', 'version 2', 'no auto-summary', 'exit'];
const ROUTER_RIP = ['router rip', 'version 2', 'no auto-summary', 'network 10.0.0.0', 'network 172.16.0.0'];
const learnt = (fw: AsaFirewall): Promise<string> => learntRoutes(fw, 'rip');
const DMZ = ['interface GigabitEthernet0/2', 'nameif dmz', 'ip address 172.30.5.1 255.255.255.0', 'no shutdown', 'exit'];

async function withDmz(first: readonly string[], second: readonly string[]) {
  const pair = await asaBesideAsa({ routing: [...DMZ, ...first] }, { routing: second });
  pair.lab.cable(await pair.lab.host('PC3', '172.30.5.10', '172.30.5.1'), 'eth0', pair.left, 'GigabitEthernet0/2');
  await pair.lab.pass(40);
  return pair;
}

describe('ASA RIP exchanges routes over the wire', () => {
  it('witness: without router rip nothing is learnt and the far network is unreachable', async () => {
    const { lab, fw, pc } = await asaBesideRouter(PERMIT_ICMP, ROUTER_RIP);
    expect(await play(fw, 'show route')).not.toContain('172.16.0.0');
    expect(await lab.run(pc, 'ping -c 1 192.168.1.1')).toContain('1 received');
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('0 received');
  });

  it('learns from a router, is learnt by it, and a ping crosses the learnt route', async () => {
    const { lab, fw, router, pc, server } = await asaBesideRouter(VERSION_TWO, ROUTER_RIP);
    expect(await learnt(fw)).toMatch(/^R {8}172\.16\.0\.0 255\.255\.255\.0 \[120\/1\] via 10\.0\.0\.2, 0:0[01]:\d\d, outside$/);
    expect(await play(router, 'show ip route rip')).toMatch(/192\.168\.1\.0.*\[120\/1\] via 10\.0\.0\.1/);
    expect(await lab.run(server, 'ping -c 1 192.168.1.10')).toContain('0 received');
    await play(fw, ...PERMIT_ICMP);
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('1 received');
    expect(await lab.run(server, 'ping -c 1 192.168.1.10')).toContain('1 received');
  });

  it('losing the link withdraws the route, and the cable back brings it again', async () => {
    const { lab, fw, router, wan } = await asaBesideRouter(VERSION_TWO, ROUTER_RIP);
    expect(await learnt(fw)).toContain('172.16.0.0');
    wan.disconnect();
    await lab.pass(5);
    expect(await learnt(fw)).toBe('');
    lab.cable(fw, 'GigabitEthernet0/1', router, 'GigabitEthernet0/0');
    await lab.pass(40);
    expect(await learnt(fw)).toContain('172.16.0.0');
  });

  it('two firewalls agree on a key, clear or digested, and ping each other\'s network', async () => {
    const digest = (key: string, id = 5) => ['rip authentication mode md5', `rip authentication key ${key} key_id ${id}`];
    const between = async (one: string[], two: string[]) => asaBesideAsa({ routing: VERSION_TWO, outside: one }, { routing: RIGHT, outside: two });
    const { lab, left, right, pc1 } = await between(digest('s3cret'), digest('s3cret'));
    await play(left, ...PERMIT_ICMP);
    await play(right, ...PERMIT_ICMP);
    expect(await learnt(left)).toContain('192.168.2.0 255.255.255.0 [120/1] via 10.0.0.2');
    expect(await lab.run(pc1, 'ping -c 1 192.168.2.10')).toContain('1 received');
    expect(await learnt((await between(digest('one'), digest('two'))).left)).toBe('');
    expect(await learnt((await between(digest('one'), digest('one', 6))).left)).toBe('');
    expect(await learnt((await between(digest('one'), [])).left)).toBe('');
    expect(await learnt((await between(['rip authentication key one key_id 1'], ['rip authentication key one key_id 1'])).left)).toContain('192.168.2.0');
    expect(await learnt((await between(['rip authentication key one key_id 1'], ['rip authentication key two key_id 1'])).left)).toBe('');
  });
});

describe('ASA RIP settings decide', () => {
  it('sends version 1 and accepts both until a version is typed, for the process or for an interface', async () => {
    const { lab, fw, router } = await asaBesideRouter(['router rip', 'network 10.0.0.0', 'network 192.168.1.0', 'exit'], ROUTER_RIP);
    expect(await learnt(fw)).toContain('172.16.0.0 255.255.255.0');
    expect(await play(router, 'show ip route rip')).not.toContain('192.168.1.0');
    await play(fw, 'interface GigabitEthernet0/1', 'rip send version 1 2', 'rip receive version 1', 'exit');
    await lab.pass(260);
    expect(await play(router, 'show ip route rip')).toContain('192.168.1.0');
    expect(await learnt(fw)).toBe('');
    await play(fw, 'interface GigabitEthernet0/1', 'no rip send version', 'no rip receive version', 'exit', 'router rip', 'version 2', 'exit');
    await lab.pass(40);
    expect(await play(router, 'show ip route rip')).toContain('192.168.1.0');
    expect(await learnt(fw)).toContain('172.16.0.0');
  });

  it('version 1 carries no mask: a subnet leaves its major network as the major network, automatic summary or not', async () => {
    const { left, right } = await withDmz(['router rip', 'network 10.0.0.0', 'network 172.30.0.0', 'no auto-summary', 'exit'], ['router rip', 'network 10.0.0.0', 'exit']);
    expect(await learnt(right)).toMatch(/172\.30\.0\.0 255\.255\.0\.0 \[120\/1\] via 10\.0\.0\.1/);
    expect(await learnt(left)).toBe('');
  });

  it('auto-summary, on by default, hides the subnets of version 2 across a classful boundary', async () => {
    const { lab, left, right } = await withDmz(['router rip', 'version 2', 'network 10.0.0.0', 'network 172.30.0.0', 'exit'], ['router rip', 'version 2', 'network 10.0.0.0', 'exit']);
    expect(await learnt(right)).toMatch(/172\.30\.0\.0 255\.255\.0\.0/);
    await play(left, 'router rip', 'no auto-summary', 'exit');
    await lab.pass(40);
    expect(await learnt(right)).toMatch(/172\.30\.5\.0 255\.255\.255\.0/);
  });

  it('a passive interface still listens and no longer speaks', async () => {
    const { fw, router } = await asaBesideRouter([...VERSION_TWO, 'router rip', 'passive-interface outside', 'exit'], ROUTER_RIP);
    expect(await learnt(fw)).toContain('172.16.0.0');
    expect(await play(router, 'show ip route rip')).not.toContain('192.168.1.0');
  });

  it('default-information originate and redistribute static reach the router with their metric', async () => {
    const { lab, fw, router } = await asaBesideRouter(['route inside 172.20.0.0 255.255.0.0 192.168.1.10', ...VERSION_TWO,
      'router rip', 'default-information originate', 'redistribute static metric 4', 'exit'], ROUTER_RIP);
    const table = () => play(router, 'show ip route rip');
    expect(await table()).toMatch(/0\.0\.0\.0\/0.*\[120\/1\] via 10\.0\.0\.1/);
    expect(await table()).toMatch(/172\.20\.0\.0.*\[120\/4\] via 10\.0\.0\.1/);
    await play(fw, 'router rip', 'no default-information originate', 'no redistribute static', 'exit');
    await lab.pass(260);
    expect(await table()).not.toMatch(/0\.0\.0\.0\/0 |172\.20/);
  });

  it('RIP, OSPF and EIGRP routes pass from one process to the other', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'], 2: ['dmz', '192.168.3.1'] },
      'router rip', 'version 2', 'no auto-summary', 'network 10.0.0.0', 'redistribute ospf 1 match internal metric transparent', 'redistribute eigrp 100 metric 3', 'exit',
      'router ospf 1', 'network 192.168.1.0 255.255.255.0 area 0', 'redistribute rip subnets', 'exit',
      'router eigrp 100', 'no auto-summary', 'network 192.168.3.0 255.255.255.0', 'redistribute rip metric 100000 10 255 1 1500', 'exit');
    const rip = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.2', Loopback0: '172.16.0.1' }, ...ROUTER_RIP);
    const ospf = await lab.router('R2', { 'GigabitEthernet0/0': '192.168.1.2', Loopback0: '172.31.0.1' }, 'router ospf 1', 'network 0.0.0.0 255.255.255.255 area 0');
    const eigrp = await lab.router('R3', { 'GigabitEthernet0/0': '192.168.3.2', Loopback0: '172.29.0.1' }, 'router eigrp 100', 'no auto-summary', 'network 192.168.3.0', 'network 172.29.0.0');
    lab.cable(fw, 'GigabitEthernet0/1', rip, 'GigabitEthernet0/0');
    lab.cable(fw, 'GigabitEthernet0/0', ospf, 'GigabitEthernet0/0');
    lab.cable(fw, 'GigabitEthernet0/2', eigrp, 'GigabitEthernet0/0');
    await lab.pass(90);
    expect(await play(ospf, 'show ip route ospf')).toMatch(/E2.*172\.16\.0\.0/);
    expect(await play(eigrp, 'show ip route eigrp')).toMatch(/D EX .*172\.16\.0\.0/);
    expect(await play(rip, 'show ip route rip')).toMatch(/172\.31\.0\.1.*\[120\/11\]/);
    expect(await play(rip, 'show ip route rip')).toMatch(/172\.29\.0\.0.*\[120\/3\]/);
    await play(fw, 'router rip', 'redistribute ospf 1 match external', 'exit', 'no router eigrp 100');
    await lab.pass(260);
    expect(await play(rip, 'show ip route rip')).not.toMatch(/172\.31\.0\.1|172\.29/);
  });
});

describe('ASA RIP views and configuration', () => {
  it('show rip database lists the summaries, the connected networks and the learnt ones', async () => {
    const { fw, router } = await asaBesideRouter(VERSION_TWO, ROUTER_RIP);
    const learntEntry = /172\.16\.0\.0\/24\n {4}\[1\] via 10\.0\.0\.2, 00:00:\d\d, GigabitEthernet0\/1$/;
    const plain = await play(fw, 'show rip database');
    expect(plain).toMatch(/^192\.168\.1\.0\/24 {4}directly connected, GigabitEthernet0\/0\n10\.0\.0\.0\/24 {4}directly connected, GigabitEthernet0\/1\n/);
    expect(plain).toMatch(learntEntry);
    expect(await play(fw, 'show rip database 172.16.0.0 255.255.0.0')).toMatch(new RegExp(`^${learntEntry.source}`));
    await play(fw, 'router rip', 'auto-summary', 'exit');
    expect(await play(fw, 'show rip database')).toContain('10.0.0.0/8    auto-summary\n10.0.0.0/24    directly connected, GigabitEthernet0/1');
    expect(await play(router, 'show ip rip database')).toMatch(/\[1\] via 10\.0\.0\.1, 00:00:\d\d, GigabitEthernet0\/0/);
  });

  it('show running-config router writes what was typed, and no undoes it', async () => {
    const lab = new AsaRoutingLab();
    const typed = [' network 10.0.0.0', ' network 192.168.1.0', ' passive-interface default', ' no passive-interface outside', ' redistribute static metric 3',
      ' redistribute ospf 1 match internal external 1 metric transparent', ' default-information originate', ' version 2', ' no auto-summary'];
    const onInterface = [' rip send version 1 2', ' rip receive version 2', ' rip authentication mode md5', ' rip authentication key thisismykey key_id 5'];
    const fw = await lab.asa('ASA1', { 1: ['outside', '10.0.0.1', ...onInterface] }, 'router rip', ...typed, 'exit');
    expect(await play(fw, 'show running-config router')).toBe(['router rip', ...typed].join('\n'));
    const shown = await play(fw, 'show running-config interface GigabitEthernet0/1');
    for (const line of onInterface) expect(shown).toContain(line);
    await play(fw, 'router rip', 'no network 192.168.1.0', 'no passive-interface default', 'no redistribute static', 'no redistribute ospf 1', 'no default-information originate', 'no version', 'auto-summary', 'exit');
    expect(await play(fw, 'show running-config router')).toBe('router rip\n network 10.0.0.0');
    await play(fw, 'interface GigabitEthernet0/1', 'no rip send version', 'no rip receive version', 'no rip authentication mode', 'no rip authentication key', 'exit');
    expect(await play(fw, 'show running-config interface GigabitEthernet0/1')).not.toContain('rip');
    expect(await play(fw, 'clear configure router rip')).toBe('');
    expect(await play(fw, 'show running-config router')).toBe('');
  });

  it('refuses a metric beyond 16, a version 3, a long key and an unknown interface', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('ASA1', { 1: ['outside', '10.0.0.1'] }, 'router rip', 'exit');
    expect(await play(fw, 'router rip', 'redistribute static metric 17')).toContain('Invalid input');
    expect(await play(fw, 'version 3')).toContain('Invalid input');
    expect(await play(fw, 'passive-interface nowhere')).toContain('Invalid input');
    expect(await play(fw, 'exit', 'interface GigabitEthernet0/1', 'rip authentication key 12345678901234567 key_id 1')).toContain('Invalid input');
    expect(await play(fw, 'rip send version 2 2')).toContain('Invalid input');
    expect(await play(fw, 'show running-config router')).toBe('router rip');
  });

  it('survives a reload when written, and a saved topology', async () => {
    const { lab, fw } = await asaBesideRouter(VERSION_TWO, ROUTER_RIP);
    const running = await play(fw, 'show running-config router');
    await powerCycled(lab, fw);
    expect(await play(fw, 'show running-config router')).toBe(running);
    expect(await learnt(fw)).toContain('172.16.0.0');
    expect(await play(await reopenedFrom(fw), 'show running-config router')).toBe(running);
  });
});
