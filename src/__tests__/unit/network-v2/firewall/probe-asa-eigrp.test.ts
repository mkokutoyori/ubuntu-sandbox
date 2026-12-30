/*
 * EIGRP on the Cisco ASA, on the EIGRP engine the routers run.
 *
 * Authorities: Cisco Secure Firewall ASA Series Command Reference (router eigrp,
 * network, auto-summary, passive-interface, redistribute, default-metric,
 * distance eigrp, default-information, the interface commands, show eigrp
 * neighbors, interfaces and topology) and the ntc-templates captures
 * cisco_asa/show_route for the columns of a route.
 *
 * Before the change `router eigrp` was an unknown command and nothing was learnt.
 * On the previous sources 16 of the 17 cases fall. The one that passes either way
 * is "witness: without router eigrp nothing is learnt...": the lab itself is sound.
 */
import { describe, it, expect } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { asaBesideAsa, asaBesideRouter, AsaRoutingLab, learntRoutes, PERMIT_ICMP, play, powerCycled, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const ASA_EIGRP = ['router eigrp 100', 'no auto-summary', 'network 10.0.0.0 255.255.255.0', 'network 192.168.1.0 255.255.255.0', 'exit'];
const RIGHT_EIGRP = ['router eigrp 100', 'no auto-summary', 'network 10.0.0.0 255.255.255.0', 'network 192.168.2.0 255.255.255.0', 'exit'];
const ROUTER_EIGRP = ['router eigrp 100', 'no auto-summary', 'network 10.0.0.0', 'network 172.16.0.0'];
const learnt = (fw: AsaFirewall): Promise<string> => learntRoutes(fw, 'eigrp');

describe('ASA EIGRP exchanges routes over the wire', () => {
  it('witness: without router eigrp nothing is learnt and the far network is unreachable', async () => {
    const { lab, fw, pc } = await asaBesideRouter(PERMIT_ICMP, ROUTER_EIGRP);
    expect(await play(fw, 'show route')).not.toContain('172.16.0.0');
    expect(await lab.run(pc, 'ping -c 1 192.168.1.1')).toContain('1 received');
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('0 received');
  });

  it('learns from a router, is learnt by it, and a ping crosses the learnt route', async () => {
    const { lab, fw, router, pc, server } = await asaBesideRouter(ASA_EIGRP, ROUTER_EIGRP);
    expect(await learnt(fw)).toMatch(/^D {8}172\.16\.0\.0 255\.255\.255\.0 \[90\/3072\] via 10\.0\.0\.2, 0:0[01]:\d\d, outside$/);
    expect(await play(router, 'show ip route eigrp')).toMatch(/192\.168\.1\.0.*\[90\/3072\] via 10\.0\.0\.1/);
    expect(await lab.run(server, 'ping -c 1 192.168.1.10')).toContain('0 received');
    await play(fw, ...PERMIT_ICMP);
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('1 received');
    expect(await lab.run(server, 'ping -c 1 192.168.1.10')).toContain('1 received');
  });

  it('losing the link withdraws the route, and the cable back brings it again', async () => {
    const { lab, fw, router, wan } = await asaBesideRouter(ASA_EIGRP, ROUTER_EIGRP);
    wan.disconnect();
    await lab.pass(2);
    expect(await learnt(fw)).toBe('');
    expect((await play(fw, 'show eigrp neighbors')).split('\n')).toHaveLength(3);
    lab.cable(fw, 'GigabitEthernet0/1', router, 'GigabitEthernet0/0');
    await lab.pass(15);
    expect(await learnt(fw)).toContain('172.16.0.0');
  });

  it('a network lost behind the firewall leaves the router\'s table', async () => {
    const { lab, fw, router } = await asaBesideRouter(ASA_EIGRP, ROUTER_EIGRP);
    expect(await play(router, 'show ip route eigrp')).toContain('192.168.1.0');
    await play(fw, 'interface GigabitEthernet0/0', 'shutdown', 'exit');
    await lab.pass(10);
    expect(await play(router, 'show ip route eigrp')).not.toContain('192.168.1.0');
  });

  it('two firewalls agree with the same digest key and ping each other\'s network', async () => {
    const digest = (key: string, id = 5) => ['authentication mode eigrp 100 md5', `authentication key eigrp 100 ${key} key-id ${id}`];
    const { lab, left, right, pc1 } = await asaBesideAsa({ routing: ASA_EIGRP, outside: digest('s3cret') }, { routing: RIGHT_EIGRP, outside: digest('s3cret') });
    await play(left, ...PERMIT_ICMP);
    await play(right, ...PERMIT_ICMP);
    expect(await learnt(left)).toContain('192.168.2.0 255.255.255.0 [90/3072] via 10.0.0.2');
    expect(await lab.run(pc1, 'ping -c 1 192.168.2.10')).toContain('1 received');
    expect(await learnt((await asaBesideAsa({ routing: ASA_EIGRP, outside: digest('one') }, { routing: RIGHT_EIGRP, outside: digest('two') })).left)).toBe('');
    expect(await learnt((await asaBesideAsa({ routing: ASA_EIGRP, outside: digest('one') }, { routing: RIGHT_EIGRP, outside: digest('one', 6) })).left)).toBe('');
    expect(await learnt((await asaBesideAsa({ routing: ASA_EIGRP, outside: digest('one') }, { routing: RIGHT_EIGRP })).left)).toBe('');
  });

  it('two autonomous systems make no neighbour', async () => {
    const { fw } = await asaBesideRouter(ASA_EIGRP, ROUTER_EIGRP.map((line) => line.replace('eigrp 100', 'eigrp 200')));
    expect(await learnt(fw)).toBe('');
    expect((await play(fw, 'show eigrp neighbors')).split('\n')).toHaveLength(3);
  });
});

describe('ASA EIGRP settings decide', () => {
  it('passive-interface keeps the network announced and the neighbour away', async () => {
    const { lab, fw, router } = await asaBesideRouter([...ASA_EIGRP, 'router eigrp 100', 'passive-interface inside', 'exit'], ROUTER_EIGRP);
    expect(await play(router, 'show ip route eigrp')).toContain('192.168.1.0');
    expect(await play(fw, 'show eigrp interfaces')).not.toContain('inside');
    await play(fw, 'router eigrp 100', 'passive-interface default', 'exit');
    await lab.pass(5);
    expect(await learnt(fw)).toBe('');
    await play(fw, 'router eigrp 100', 'no passive-interface outside', 'exit');
    await lab.pass(10);
    expect(await learnt(fw)).toContain('172.16.0.0');
  });

  it('delay weighs on the metric, distance on the choice', async () => {
    const { lab, fw } = await asaBesideRouter(ASA_EIGRP, ROUTER_EIGRP, ['delay 200']);
    expect(await learnt(fw)).toContain('[90/54016]');
    expect(await play(fw, 'show interface outside')).toContain('DLY 2000 usec');
    await play(fw, 'router eigrp 100', 'distance eigrp 80 115', 'exit', 'interface GigabitEthernet0/1', 'no delay', 'exit');
    await lab.pass(10);
    expect(await learnt(fw)).toContain('[80/3072]');
  });

  it('auto-summary, on by default, hides the subnets across a classful boundary', async () => {
    const { lab, fw, router } = await asaBesideRouter(['interface GigabitEthernet0/2', 'nameif dmz', 'ip address 172.30.5.1 255.255.255.0', 'no shutdown', 'exit',
      'router eigrp 100', 'network 10.0.0.0', 'network 172.30.0.0', 'exit'], ROUTER_EIGRP);
    lab.cable(await lab.host('PC3', '172.30.5.10', '172.30.5.1'), 'eth0', fw, 'GigabitEthernet0/2');
    await lab.pass(10);
    expect(await play(router, 'show ip route eigrp')).toMatch(/172\.30\.0\.0(\/16)?.* via 10\.0\.0\.1/);
    await play(fw, 'router eigrp 100', 'no auto-summary', 'exit');
    await lab.pass(10);
    expect(await play(router, 'show ip route eigrp')).toMatch(/172\.30\.5\.0.* via 10\.0\.0\.1/);
  });

  it('redistribute announces an external route, with the metric of the interface, of the process or of the command', async () => {
    const { lab, fw, router } = await asaBesideRouter(['route inside 172.20.0.0 255.255.0.0 192.168.1.10', 'router eigrp 100', 'no auto-summary',
      'network 10.0.0.0 255.255.255.0', 'redistribute static', 'redistribute connected metric 1000 100 255 1 1500', 'exit'], ROUTER_EIGRP);
    const table = () => play(router, 'show ip route eigrp');
    expect(await table()).toMatch(/D EX .*172\.20\.0\.0.*\[170\/3072\]/);
    expect(await table()).toMatch(/D EX .*192\.168\.1\.0.*\[170\/2585856\]/);
    await play(fw, 'router eigrp 100', 'default-metric 1000 200 255 1 1500', 'exit');
    await lab.pass(10);
    expect(await table()).toMatch(/172\.20\.0\.0.*\[170\/2611456\]/);
    await play(fw, 'router eigrp 100', 'no redistribute static', 'exit');
    await lab.pass(10);
    expect(await table()).not.toContain('172.20.0.0');
  });

  it('an OSPF route enters EIGRP only with a metric, and an EIGRP one is redistributed into OSPF', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] },
      'router eigrp 100', 'no auto-summary', 'network 10.0.0.0 255.255.255.0', 'redistribute ospf 1', 'exit',
      'router ospf 1', 'network 192.168.1.0 255.255.255.0 area 0', 'redistribute eigrp 100 subnets', 'exit');
    const one = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.2', 'GigabitEthernet0/1': '172.16.0.1' }, ...ROUTER_EIGRP);
    const two = await lab.router('R2', { 'GigabitEthernet0/0': '192.168.1.2', Loopback0: '172.31.0.1' }, 'router ospf 1', 'network 0.0.0.0 255.255.255.255 area 0');
    lab.cable(await lab.host('PC1', '172.16.0.10', '172.16.0.1'), 'eth0', one, 'GigabitEthernet0/1');
    lab.cable(fw, 'GigabitEthernet0/1', one, 'GigabitEthernet0/0');
    lab.cable(fw, 'GigabitEthernet0/0', two, 'GigabitEthernet0/0');
    await lab.pass(60);
    expect(await play(two, 'show ip route ospf')).toMatch(/E2.*172\.16\.0\.0/);
    expect(await play(one, 'show ip route eigrp')).not.toContain('172.31.0.1');
    await play(fw, 'router eigrp 100', 'redistribute ospf 1 match internal metric 100000 10 255 1 1500', 'exit');
    await lab.pass(10);
    expect(await play(one, 'show ip route eigrp')).toContain('172.31.0.1');
    await play(fw, 'router eigrp 100', 'redistribute ospf 1 match external 2', 'exit');
    await lab.pass(10);
    expect(await play(one, 'show ip route eigrp')).not.toContain('172.31.0.1');
  });

  it('default-information in refuses the default route a neighbour announces', async () => {
    const { lab, fw } = await asaBesideRouter(ASA_EIGRP, ['ip route 0.0.0.0 0.0.0.0 172.16.0.10', ...ROUTER_EIGRP, 'redistribute static']);
    expect(await learnt(fw)).toMatch(/^D\*EX {5}0\.0\.0\.0 0\.0\.0\.0 \[170\//m);
    await play(fw, 'router eigrp 100', 'no default-information in', 'exit');
    await lab.pass(5);
    expect(await learnt(fw)).not.toContain('0.0.0.0 0.0.0.0');
    expect(await learnt(fw)).toContain('172.16.0.0');
  });

  it('hold-time is what the neighbour waits before it forgets the firewall', async () => {
    const { lab, fw, router } = await asaBesideRouter(ASA_EIGRP, ROUTER_EIGRP, ['hello-interval eigrp 100 20', 'hold-time eigrp 100 40']);
    await lab.pass(5);
    const held = /10\.0\.0\.1 +Gi\S+ +(\d+)/.exec(await play(router, 'show ip eigrp neighbors'));
    expect(Number(held?.[1])).toBeGreaterThan(15);
    expect(await learnt(fw)).toContain('172.16.0.0');
  });
});

describe('ASA EIGRP views and configuration', () => {
  it('the neighbour, interface and topology tables follow the reference', async () => {
    const { fw } = await asaBesideRouter(ASA_EIGRP, ROUTER_EIGRP);
    const neighbors = (await play(fw, 'show eigrp neighbors')).split('\n');
    expect(neighbors.slice(0, 3)).toEqual([
      'EIGRP-IPv4 Neighbors for process 100',
      'Address                 Interface              Holdtime Uptime         Q        Seq     SRTT   RTO',
      '                                               (secs)   (h:m:s)        Count    Num     (ms)   (ms)',
    ]);
    expect(neighbors[3]).toMatch(/^10\.0\.0\.2 {16}outside {16}1[0-5] {7}0:0[01]:\d\d {8}0 {8}\d+ +\d+ +\d+$/);
    expect(await play(fw, 'show eigrp 100 neighbors outside')).toBe(neighbors.join('\n'));
    expect((await play(fw, 'show eigrp neighbors inside')).split('\n')).toHaveLength(3);
    expect(await play(fw, 'show eigrp 7 neighbors')).toBe('');
    expect(await play(fw, 'show eigrp interfaces')).toContain('outside            1        0/0');
    expect(await play(fw, 'show eigrp topology')).toBe([
      'EIGRP-IPv4 Topology Table for AS(100)/ID(192.168.1.1)',
      'Codes: P - Passive, A - Active, U - Update, Q - Query, R - Reply,',
      '       r - Reply status',
      'P 192.168.1.0 255.255.255.0, 1 successors, FD is 2816',
      '          via Connected, inside',
      'P 10.0.0.0 255.255.255.0, 1 successors, FD is 2816',
      '          via Connected, outside',
      'P 172.16.0.0 255.255.255.0, 1 successors, FD is 3072',
      '          via 10.0.0.2 (3072/2816), outside',
    ].join('\n'));
    expect(await play(fw, 'show eigrp topology active')).not.toContain('P 10');
  });

  it('show running-config router writes what was typed, and no undoes it', async () => {
    const lab = new AsaRoutingLab();
    const typed = [' no auto-summary', ' eigrp router-id 9.9.9.9', ' no eigrp log-neighbor-changes', ' network 10.0.0.0', ' network 192.168.1.0 255.255.255.0',
      ' passive-interface default', ' no passive-interface outside', ' default-metric 1000 100 250 100 1500', ' distance eigrp 80 115', ' no default-information in',
      ' redistribute static', ' redistribute ospf 1 match internal external 1 metric 1000 100 250 100 1500'];
    const onInterface = [' delay 200', ' hello-interval eigrp 100 10', ' hold-time eigrp 100 30', ' no split-horizon eigrp 100',
      ' authentication key eigrp 100 thisismykey key-id 5', ' authentication mode eigrp 100 md5'];
    const fw = await lab.asa('ASA1', { 1: ['outside', '10.0.0.1', ...onInterface] }, 'router eigrp 100', ...typed, 'exit');
    expect(await play(fw, 'show running-config router')).toBe(['router eigrp 100', ...typed].join('\n'));
    const shown = await play(fw, 'show running-config interface GigabitEthernet0/1');
    for (const line of onInterface) expect(shown).toContain(line);
    await play(fw, 'router eigrp 100', 'auto-summary', 'no eigrp router-id', 'eigrp log-neighbor-changes', 'no network 10.0.0.0', 'no passive-interface default', 'no default-metric',
      'no distance eigrp', 'default-information in', 'no redistribute static', 'no redistribute ospf 1', 'exit');
    expect(await play(fw, 'show running-config router')).toBe(['router eigrp 100', ' network 192.168.1.0 255.255.255.0'].join('\n'));
    await play(fw, 'interface GigabitEthernet0/1', 'no delay', 'no hello-interval eigrp 100', 'no hold-time eigrp 100', 'split-horizon eigrp 100', 'no authentication key eigrp 100', 'no authentication mode eigrp 100 md5', 'exit');
    expect(await play(fw, 'show running-config interface GigabitEthernet0/1')).not.toMatch(/eigrp|delay/);
    expect(await play(fw, 'clear configure router eigrp 7')).toContain('Invalid input');
    expect(await play(fw, 'clear configure router eigrp 100')).toBe('');
    expect(await play(fw, 'show running-config router')).toBe('');
  });

  it('refuses a second process, a long key, a bad router-id and an unknown name', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('ASA1', { 1: ['outside', '10.0.0.1'] }, 'router eigrp 100', 'exit');
    expect(await play(fw, 'router eigrp 200')).toContain('Invalid input');
    expect(await play(fw, 'router eigrp 100', 'eigrp router-id 255.255.255.255')).toContain('Invalid input');
    expect(await play(fw, 'passive-interface nowhere')).toContain('Invalid input');
    expect(await play(fw, 'redistribute static metric 1000 100')).toContain('Incomplete');
    expect(await play(fw, 'network 10.0.0.0 0.0.0.255')).toContain('Invalid input');
    expect(await play(fw, 'exit', 'interface GigabitEthernet0/1', 'authentication key eigrp 100 12345678901234567 key-id 1')).toContain('Invalid input');
    expect(await play(fw, 'show running-config router')).toBe('router eigrp 100');
  });

  it('survives a reload when written, and a saved topology', async () => {
    const { lab, fw } = await asaBesideRouter(ASA_EIGRP, ROUTER_EIGRP);
    const running = await play(fw, 'show running-config router');
    await powerCycled(lab, fw);
    expect(await play(fw, 'show running-config router')).toBe(running);
    expect(await learnt(fw)).toContain('172.16.0.0');
    expect(await play(await reopenedFrom(fw), 'show running-config router')).toBe(running);
  });
});
