/*
 * OSPF on the Cisco ASA, on the OSPF engine every other platform runs.
 *
 * Authorities: Cisco Secure Firewall ASA Series Command Reference (router ospf,
 * network area, redistribute, area, interface ospf commands, show ospf and its
 * sub-views) and the ntc-templates captures cisco_asa/show_ospf_neighbor,
 * show_ospf_interface_brief and show_route for the columns.
 *
 * Before the change `router ospf` was an unknown command and nothing was learnt.
 * On the previous sources 19 of the 21 cases fall. The two that pass either way:
 * "witness: without router ospf nothing is learnt..." (the lab itself is sound)
 * and "an interface without a name takes no part" (an absence, non-regression).
 */
import { describe, it, expect } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import type { Equipment } from '@/network/equipment/Equipment';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { AsaRoutingLab, play } from '@/__tests__/support/asaRoutingLab';

const ASA_OSPF = ['router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', 'network 192.168.1.0 255.255.255.0 area 0', 'exit'];
const ROUTER_OSPF = ['router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0', 'network 172.16.0.0 0.0.255.255 area 1'];

async function site(asaLines: readonly string[] = ASA_OSPF, routerLines: readonly string[] = ROUTER_OSPF) {
  const lab = new AsaRoutingLab();
  const fw = await lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] }, ...asaLines);
  const router = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.2', 'GigabitEthernet0/1': '172.16.0.1' }, ...routerLines);
  const pc = await lab.host('PC1', '192.168.1.10', '192.168.1.1');
  const server = await lab.host('PC2', '172.16.0.10', '172.16.0.1');
  lab.cable(pc, 'eth0', fw, 'GigabitEthernet0/0');
  const wan = lab.cable(fw, 'GigabitEthernet0/1', router, 'GigabitEthernet0/0');
  lab.cable(server, 'eth0', router, 'GigabitEthernet0/1');
  await lab.pass(60);
  return { lab, fw, router, pc, server, wan };
}

async function twoFirewalls(first: readonly string[], second: readonly string[]) {
  const lab = new AsaRoutingLab();
  const left = await lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1', ...first] }, ...ASA_OSPF);
  const right = await lab.asa('ASA2', { 0: ['inside', '192.168.2.1'], 1: ['outside', '10.0.0.2', ...second] },
    'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', 'network 192.168.2.0 255.255.255.0 area 0', 'exit');
  const [pc1, pc2] = [await lab.host('PC1', '192.168.1.10', '192.168.1.1'), await lab.host('PC2', '192.168.2.10', '192.168.2.1')];
  lab.cable(pc1, 'eth0', left, 'GigabitEthernet0/0');
  lab.cable(pc2, 'eth0', right, 'GigabitEthernet0/0');
  lab.cable(left, 'GigabitEthernet0/1', right, 'GigabitEthernet0/1');
  await lab.pass(60);
  return { lab, left, right, pc1, pc2 };
}

const PERMIT_ICMP = ['access-list OUT extended permit icmp any any', 'access-group OUT in interface outside'];
const routes = (fw: AsaFirewall): Promise<string> => play(fw, 'show route');
const learnt = async (fw: AsaFirewall): Promise<string> => (await play(fw, 'show route ospf')).replaceAll(/ \n +/g, ' ').split('\n').filter((line) => /^O/.test(line)).join('\n');

describe('ASA OSPF exchanges routes over the wire', () => {
  it('witness: without router ospf nothing is learnt and the far network is unreachable', async () => {
    const { lab, fw, pc } = await site([...PERMIT_ICMP]);
    expect(await learnt(fw)).toBe('');
    expect(await lab.run(pc, 'ping -c 1 192.168.1.1')).toContain('1 received');
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('0 received');
  });

  it('learns from a router, is learnt by it, and a ping crosses the learnt route', async () => {
    const { lab, fw, router, pc } = await site([...ASA_OSPF, ...PERMIT_ICMP]);
    expect(await routes(fw)).toMatch(/^O IA {5}172\.16\.0\.0 255\.255\.255\.0 \[110\/11\] via 10\.0\.0\.2, 0:00:\d\d, outside$/m);
    expect(await play(router, 'show ip route ospf')).toMatch(/192\.168\.1\.0.*\[110\/11\] via 10\.0\.0\.1/);
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('1 received');
  });

  it('security levels and access lists still decide on what the learnt route carries', async () => {
    const { lab, fw, pc, server } = await site();
    expect(await lab.run(server, 'ping -c 1 192.168.1.10')).toContain('0 received');
    await play(fw, ...PERMIT_ICMP);
    expect(await lab.run(server, 'ping -c 1 192.168.1.10')).toContain('1 received');
    await play(fw, 'access-list IN extended deny icmp any any', 'access-group IN in interface inside');
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('0 received');
  });

  it('losing the link withdraws the route, and the cable back brings it again', async () => {
    const { lab, fw, router, wan } = await site();
    wan.disconnect();
    await lab.pass(15);
    expect(await learnt(fw)).toBe('');
    expect(await play(fw, 'show ospf neighbor')).toBe('');
    lab.cable(fw, 'GigabitEthernet0/1', router, 'GigabitEthernet0/0');
    await lab.pass(60);
    expect(await learnt(fw)).toContain('172.16.0.0 255.255.255.0');
  });

  it('two firewalls agree with the same digest key and ping each other\'s network', async () => {
    const digest = ['ospf authentication message-digest', 'ospf message-digest-key 1 md5 s3cret'];
    const { lab, left, pc1, right } = await twoFirewalls(digest, digest);
    await play(right, ...PERMIT_ICMP);
    await play(left, ...PERMIT_ICMP);
    expect(await learnt(left)).toMatch(/^O +192\.168\.2\.0 255\.255\.255\.0 \[110\/20\] via 10\.0\.0\.2/);
    expect(await lab.run(pc1, 'ping -c 1 192.168.2.10')).toContain('1 received');
  });

  it('two different keys, passwords or hello intervals make no neighbour', async () => {
    const digest = (key: string) => ['ospf authentication message-digest', `ospf message-digest-key 1 md5 ${key}`];
    expect(await learnt((await twoFirewalls(digest('one'), digest('two'))).left)).toBe('');
    const plain = (key: string) => ['ospf authentication', `ospf authentication-key ${key}`];
    expect(await learnt((await twoFirewalls(plain('one'), plain('one'))).left)).toContain('192.168.2.0');
    expect(await learnt((await twoFirewalls(plain('one'), plain('two'))).left)).toBe('');
    expect(await learnt((await twoFirewalls(['ospf hello-interval 5'], [])).left)).toBe('');
    const { left } = await twoFirewalls(['ospf hello-interval 5'], ['ospf hello-interval 5']);
    expect(await learnt(left)).toContain('192.168.2.0');
    expect(await play(left, 'show ospf interface outside')).toContain('Hello 5, Dead 20, Wait 20, Retransmit 5');
  });

  it('an area password asks every interface of the area for it', async () => {
    const { lab, left, right } = await twoFirewalls(['ospf authentication-key abc'], ['ospf authentication-key abc']);
    await play(left, 'router ospf 1', 'area 0 authentication', 'exit');
    await lab.pass(60);
    expect(await learnt(left)).toBe('');
    await play(right, 'router ospf 1', 'area 0.0.0.0 authentication', 'exit');
    await lab.pass(60);
    expect(await learnt(left)).toContain('192.168.2.0');
  });
});

describe('ASA OSPF settings decide', () => {
  it('cost and priority of an interface', async () => {
    const { lab, fw, router } = await site([...ASA_OSPF, 'interface GigabitEthernet0/1', 'ospf cost 50', 'ospf priority 0', 'exit', 'interface GigabitEthernet0/0', 'ospf cost 7', 'exit']);
    expect(await learnt(fw)).toContain('[110/51]');
    expect(await play(router, 'show ip route ospf')).toMatch(/192\.168\.1\.0.*\[110\/8\]/);
    expect(await play(fw, 'show ospf interface outside')).toContain('State DROTHER, Priority 0');
    await play(fw, 'interface GigabitEthernet0/1', 'no ospf cost', 'exit');
    await lab.pass(15);
    expect(await learnt(fw)).toContain('[110/11]');
  });

  it('passive-interface keeps the network announced and the neighbour away', async () => {
    const { lab, fw, router } = await site();
    await play(fw, 'router ospf 1', 'passive-interface inside');
    await lab.pass(15);
    expect(await play(router, 'show ip route ospf')).toContain('192.168.1.0');
    await play(fw, 'passive-interface default');
    await lab.pass(60);
    expect(await play(fw, 'show ospf neighbor')).toBe('');
    await play(fw, 'no passive-interface outside');
    await lab.pass(60);
    expect(await play(fw, 'show ospf neighbor')).toContain('10.0.0.2');
    expect(await play(fw, 'show running-config router')).toContain(' passive-interface default\n no passive-interface outside');
  });

  it('redistribute carries the classful networks only, unless subnets is typed', async () => {
    const { lab, fw, router } = await site(['router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', 'exit',
      'route inside 172.20.0.0 255.255.0.0 192.168.1.10', 'route inside 172.21.5.0 255.255.255.0 192.168.1.10']);
    const external = async (): Promise<string> => { await lab.pass(15); return play(router, 'show ip route ospf'); };
    expect(await external()).not.toMatch(/172\.2[01]|192\.168\.1\.0/);
    await play(fw, 'router ospf 1', 'redistribute static metric 30 metric-type 1');
    expect(await external()).toMatch(/O E1.*172\.20\.0\.0.*\[110\/31\]/);
    expect(await external()).not.toContain('172.21.5.0');
    await play(fw, 'redistribute static subnets');
    expect(await external()).toContain('172.21.5.0');
    await play(fw, 'redistribute connected subnets tag 77');
    expect(await external()).toContain('192.168.1.0');
    expect(await play(fw, 'show ospf database external 192.168.1.0')).toContain('External Route Tag: 77');
    await play(fw, 'no redistribute static subnets');
    expect(await external()).not.toContain('172.21.5.0');
    await play(fw, 'no redistribute static', 'no redistribute connected');
    expect(await external()).not.toMatch(/172\.2[01]|192\.168\.1\.0/);
  });

  it('default-information originate needs a default route, or always', async () => {
    const { lab, fw, router } = await site();
    const external = async (): Promise<string> => { await lab.pass(15); return play(router, 'show ip route ospf'); };
    await play(fw, 'router ospf 1', 'default-information originate metric 5');
    expect(await external()).not.toContain('0.0.0.0/0');
    await play(fw, 'exit', 'route inside 0.0.0.0 0.0.0.0 192.168.1.10');
    expect(await external()).toMatch(/O\*E2 .*0\.0\.0\.0\/0 \[110\/5\]/);
    await play(fw, 'no route inside 0.0.0.0 0.0.0.0 192.168.1.10');
    expect(await external()).not.toContain('0.0.0.0/0');
    await play(fw, 'router ospf 1', 'default-information originate always');
    expect(await external()).toMatch(/O\*E2 .*0\.0\.0\.0\/0 \[110\/10\]/);
    await play(fw, 'no default-information originate');
    expect(await external()).not.toContain('0.0.0.0/0');
  });

  it('distance, stub area and its default cost', async () => {
    const { lab, fw } = await site();
    await play(fw, 'router ospf 1', 'distance ospf inter-area 105 external 120');
    expect(await learnt(fw)).toContain('[105/11]');
    expect(await play(fw, 'show running-config router')).toContain(' distance ospf inter-area 105 external 120');
    await play(fw, 'no distance ospf');
    expect(await learnt(fw)).toContain('[110/11]');
    const { left, right, lab: second } = await twoFirewalls([], []);
    for (const each of [left, right]) await play(each, 'no router ospf 1', 'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 5', 'network 192.168.1.0 255.255.255.0 area 0', 'area 5 stub');
    await play(left, 'area 5 default-cost 9');
    await second.pass(60);
    expect(await learnt(right)).toMatch(/^O\*IA +0\.0\.0\.0 0\.0\.0\.0 \[110\/19\] via 10\.0\.0\.1/m);
    expect(lab).toBeDefined();
  });

  it('two processes run side by side and one redistributes the other by type of route', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] },
      'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', 'router ospf 2', 'network 192.168.1.0 255.255.255.0 area 0', 'redistribute ospf 1 subnets');
    const outer = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.2', Loopback0: '172.16.0.1' }, 'router ospf 1', 'network 0.0.0.0 255.255.255.255 area 0');
    const inner = await lab.router('R2', { 'GigabitEthernet0/0': '192.168.1.2' }, 'router ospf 1', 'network 192.168.1.0 0.0.0.255 area 0');
    lab.cable(fw, 'GigabitEthernet0/1', outer, 'GigabitEthernet0/0');
    lab.cable(fw, 'GigabitEthernet0/0', inner, 'GigabitEthernet0/0');
    await lab.pass(80);
    expect(await play(fw, 'show ospf 1 neighbor')).toContain('10.0.0.2');
    expect(await play(fw, 'show ospf 1 neighbor')).not.toContain('192.168.1.2');
    expect(await play(inner, 'show ip route ospf')).toMatch(/O E2.*172\.16\.0\.1/);
    await play(fw, 'redistribute ospf 1 match external');
    await lab.pass(15);
    expect(await play(inner, 'show ip route ospf')).not.toContain('172.16.0.1');
    expect(await play(fw, 'show running-config router ospf 2')).toContain(' redistribute ospf 1 match external 1 external 2 subnets');
    expect(await play(fw, 'router-id 10.0.0.1')).toBe('ERROR: router-id 10.0.0.1 in use by ospf process 1');
    expect(await play(fw, 'router ospf 3')).toContain('ERROR');
  });

  it('an interface without a name takes no part', async () => {
    const { lab, fw, router } = await site();
    await play(fw, 'interface GigabitEthernet0/2', 'ip address 10.0.0.129 255.255.255.128', 'no shutdown', 'exit', 'router ospf 1', 'redistribute connected subnets', 'exit');
    await lab.pass(15);
    expect(await play(fw, 'show ospf interface brief')).not.toContain('10.0.0.129');
    expect(await play(router, 'show ip route ospf')).not.toContain('10.0.0.128');
  });
});

describe('ASA OSPF views and configuration', () => {
  it('the neighbour table follows the capture', async () => {
    const { fw } = await site();
    const [header, row] = (await play(fw, 'show ospf neighbor')).split('\n');
    expect(header).toBe('Neighbor ID     Pri   State           Dead Time   Address         Interface');
    expect(row).toMatch(/^172\.16\.0\.1 {8}1 {3}FULL\/(DR |BDR) {8}0:00:\d\d {4}10\.0\.0\.2 {8}outside$/);
    expect(await play(fw, 'show ospf neighbor outside')).toContain('    In the area 0 via interface outside');
    expect(await play(fw, 'show ospf neighbor inside')).toBe('');
  });

  it('show ospf, its interfaces and its database', async () => {
    const { fw } = await site();
    const process = await play(fw, 'show ospf');
    expect(process).toContain(' Routing Process "ospf 1" with ID 10.0.0.1 and Domain ID 0.0.0.1');
    expect(process).toContain(' SPF schedule delay 5 secs, Hold time between two SPFs 10 secs');
    expect(process).toContain(' Number of areas in this router is 1. 1 normal 0 stub 0 nssa');
    expect(await play(fw, 'show ospf interface inside')).toContain('inside is up, line protocol is up\n  Internet Address 192.168.1.1 mask 255.255.255.0, Area 0');
    expect(await play(fw, 'show ospf interface brief')).toMatch(/^outside {6}1 {5}0 {15}10\.0\.0\.1\/255\.255\.255\.0 {4}10 {4,5}B?DR 1\/1$/m);
    expect(await play(fw, 'show ospf database')).toMatch(/OSPF Router with ID\(10\.0\.0\.1\) \(Process ID 1\)[\s\S]+Router Link States\(Area 0\)[\s\S]+Net Link States\(Area 0\)/);
    expect(await play(fw, 'show ospf border-routers')).toMatch(/^ i 172\.16\.0\.1 \[10\] via 10\.0\.0\.2, outside, ABR, Area 0, SPF \d+$/m);
  });

  const FULL = ['router ospf 7', 'router-id 9.9.9.9', 'network 10.0.0.77 255.255.255.0 area 0', 'area 3 stub no-summary', 'area 3 default-cost 4', 'passive-interface inside',
    'timers spf 3 6', 'distance ospf external 130', 'log-adj-changes detail', 'redistribute static metric 9 subnets', 'default-information originate always metric-type 1', 'exit',
    'interface GigabitEthernet0/1', 'ospf cost 33', 'ospf dead-interval 90', 'ospf message-digest-key 4 md5 0 abc', 'ospf authentication message-digest', 'exit'];
  const FULL_ROUTER = ['router ospf 7', ' router-id 9.9.9.9', ' network 10.0.0.0 255.255.255.0 area 0', ' area 3 stub no-summary', ' area 3 default-cost 4', ' passive-interface inside',
    ' timers spf 3 6', ' distance ospf external 130', ' log-adj-changes detail', ' redistribute static metric 9 subnets', ' default-information originate always metric-type 1'].join('\n');
  const FULL_INTERFACE = ' ospf cost 33\n ospf dead-interval 90\n ospf message-digest-key 4 md5 abc\n ospf authentication message-digest';

  async function configured() {
    const lab = new AsaRoutingLab();
    return lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] }, ...FULL);
  }

  it('show running-config router writes what was typed, and no undoes it', async () => {
    const fw = await configured();
    expect(await play(fw, 'show running-config router')).toBe(FULL_ROUTER);
    expect(await play(fw, 'show running-config router ospf 8')).toBe('');
    expect(await play(fw, 'show running-config interface GigabitEthernet0/1')).toContain(FULL_INTERFACE);
    await play(fw, 'router ospf 7', 'no router-id', 'no area 3 stub', 'no area 3 default-cost', 'no passive-interface inside', 'no timers spf', 'no distance ospf', 'no redistribute static', 'no default-information originate', 'no log-adj-changes');
    expect(await play(fw, 'show running-config router')).toBe('router ospf 7\n network 10.0.0.0 255.255.255.0 area 0');
    await play(fw, 'no router ospf 7');
    expect(await play(fw, 'show running-config router')).toBe('');
  });

  it('clear configure router leaves the interface commands', async () => {
    const fw = await configured();
    expect(await play(fw, 'clear configure router ospf 8')).toContain('ERROR');
    expect(await play(fw, 'show running-config router')).toBe(FULL_ROUTER);
    await play(fw, 'clear configure router ospf 7');
    expect(await play(fw, 'show running-config router')).toBe('');
    expect(await play(fw, 'show running-config interface GigabitEthernet0/1')).toContain(FULL_INTERFACE);
  });

  it('survives a reload when written, and a saved topology', async () => {
    const { lab, fw } = await site();
    await play(fw, 'write memory');
    fw.powerOff();
    await lab.pass(60);
    fw.powerOn();
    await lab.pass(60);
    await play(fw, 'enable');
    expect(await learnt(fw)).toContain('172.16.0.0 255.255.255.0');
    const saved = await configured();
    const reopened = await importTopology(JSON.parse(JSON.stringify(exportTopology('lab', new Map<string, Equipment>([[saved.getId(), saved]]), []))));
    const copy = [...reopened.deviceInstances.values()][0] as AsaFirewall;
    await play(copy, 'enable');
    expect(await play(copy, 'show running-config router')).toBe(FULL_ROUTER);
    expect(await play(copy, 'show running-config interface GigabitEthernet0/1')).toContain(FULL_INTERFACE);
  });

  it('a renamed interface is renamed in the process, a withdrawn one leaves it', async () => {
    const fw = await configured();
    await play(fw, 'interface GigabitEthernet0/0', 'nameif lan', 'exit');
    expect(await play(fw, 'show running-config router')).toContain(' passive-interface lan');
    await play(fw, 'interface GigabitEthernet0/0', 'no nameif', 'exit');
    expect(await play(fw, 'show running-config router')).not.toContain('passive-interface');
  });

  it('refuses a wildcard mask, an unknown name, a long key and the process of another platform', async () => {
    const fw = await configured();
    expect(await play(fw, 'router ospf 7')).toBe('');
    expect(fw.getPrompt()).toBe('ASA1(config-router)#');
    for (const line of ['network 10.0.0.0 0.0.0.255 area 0', 'passive-interface dmz', 'router-id 0.0.0.0', 'area 0 stub', 'redistribute ospf 7', 'redistribute static route-map M']) {
      expect(await play(fw, line), line).toContain('ERROR');
    }
    await play(fw, 'interface GigabitEthernet0/1');
    for (const line of ['ospf authentication-key ninechars', 'ospf message-digest-key 1 md5 seventeencharacte', 'ospf priority 256']) expect(await play(fw, line), line).toContain('ERROR');
    expect(await play(fw, 'show running-config router')).toBe(FULL_ROUTER);
    await play(fw, 'exit');
    expect(fw.cliHelp('router ')).toContain('ospf');
  });
});
