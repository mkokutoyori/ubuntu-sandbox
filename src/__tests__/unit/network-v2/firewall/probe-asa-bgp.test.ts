/*
 * BGP on the Cisco ASA, on the BGP engine the routers and the FortiGate run.
 *
 * Authorities: Cisco Secure Firewall ASA Series Command Reference (router bgp,
 * address-family ipv4, the neighbor commands, network, timers bgp, distance bgp,
 * default-information originate, bgp redistribute-internal, clear bgp, show bgp)
 * and the ntc-templates captures cisco_asa/show_bgp_summary for the summary.
 *
 * Before the change `router bgp` was an unknown command and nothing was learnt.
 * On the previous sources 16 of the 17 cases fall. The one that passes either way
 * is "witness: without router bgp nothing is learnt...": the lab itself is sound.
 */
import { describe, it, expect } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { asaBesideAsa, asaBesideRouter, AsaRoutingLab, type AsaSide, learntRoutes, PERMIT_ICMP, play, powerCycled, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const bgp = (asn: number, ...family: string[]): string[] => [`router bgp ${asn}`, 'address-family ipv4 unicast', ...family, 'exit-address-family', 'exit'];
const ASA_BGP = bgp(65001, 'neighbor 10.0.0.2 remote-as 65002', 'neighbor 10.0.0.2 activate', 'network 192.168.1.0');
const ROUTER_BGP = ['router bgp 65002', 'neighbor 10.0.0.1 remote-as 65001', 'network 172.16.0.0 mask 255.255.255.0'];
const CONNECT_RETRY_SECONDS = 130;
const besideRouter = (asa: readonly string[], router: readonly string[]) => asaBesideRouter(asa, router, [], CONNECT_RETRY_SECONDS);
const besideAsa = (left: AsaSide, right: AsaSide) => asaBesideAsa(left, right, CONNECT_RETRY_SECONDS);
const learnt = (fw: AsaFirewall): Promise<string> => learntRoutes(fw, 'bgp');
const family = (...lines: string[]): string[] => bgp(65001, ...lines);

describe('ASA BGP exchanges routes over the wire', () => {
  it('witness: without router bgp nothing is learnt and the far network is unreachable', async () => {
    const { lab, fw, pc } = await besideRouter(PERMIT_ICMP, ROUTER_BGP);
    expect(await play(fw, 'show route')).not.toContain('172.16.0.0');
    expect(await lab.run(pc, 'ping -c 1 192.168.1.1')).toContain('1 received');
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('0 received');
  });

  it('learns from a router, is learnt by it, and a ping crosses the learnt route', async () => {
    const { lab, fw, router, pc, server } = await besideRouter(ASA_BGP, ROUTER_BGP);
    expect(await learnt(fw)).toMatch(/^B {8}172\.16\.0\.0 255\.255\.255\.0 \[20\/0\] via 10\.0\.0\.2, 0:0[01]:\d\d, outside$/);
    expect(await play(router, 'show ip route bgp')).toMatch(/192\.168\.1\.0.*\[20\/0\] via 10\.0\.0\.1/);
    expect(await lab.run(server, 'ping -c 1 192.168.1.10')).toContain('0 received');
    await play(fw, ...PERMIT_ICMP);
    expect(await lab.run(pc, 'ping -c 1 172.16.0.10')).toContain('1 received');
    expect(await lab.run(server, 'ping -c 1 192.168.1.10')).toContain('1 received');
  });

  it('losing the link withdraws the route at once, and the cable back brings it again', async () => {
    const { lab, fw, router, wan } = await besideRouter(ASA_BGP, ROUTER_BGP);
    expect(await learnt(fw)).toContain('172.16.0.0');
    wan.disconnect();
    await lab.pass(3);
    expect(await learnt(fw)).toBe('');
    lab.cable(fw, 'GigabitEthernet0/1', router, 'GigabitEthernet0/0');
    await lab.pass(150);
    expect(await learnt(fw)).toContain('172.16.0.0');
  });

  it('two firewalls of one system exchange internal routes at distance 200, and ping each other\'s network', async () => {
    const { lab, left, right, pc1 } = await besideAsa({ routing: bgp(65001, 'neighbor 10.0.0.2 remote-as 65001', 'network 192.168.1.0') },
      { routing: bgp(65001, 'neighbor 10.0.0.1 remote-as 65001', 'network 192.168.2.0') });
    await play(left, ...PERMIT_ICMP);
    await play(right, ...PERMIT_ICMP);
    expect(await learnt(left)).toContain('192.168.2.0 255.255.255.0 [200/0] via 10.0.0.2');
    expect(await lab.run(pc1, 'ping -c 1 192.168.2.10')).toContain('1 received');
    expect(await play(left, 'show bgp')).toContain('*>i192.168.2.0      10.0.0.2                 0    100      0 i');
  });

  it('another system than the one declared makes no session', async () => {
    const { fw } = await besideRouter(ASA_BGP.map((line) => line.replace('remote-as 65002', 'remote-as 65009')), ROUTER_BGP);
    expect(await learnt(fw)).toBe('');
    expect(await play(fw, 'show bgp summary')).toMatch(/^10\.0\.0\.2 .* never {2}/m);
  });
});

describe('ASA BGP settings decide', () => {
  it('shutdown, no activate and a removed neighbor each end the session', async () => {
    const { lab, fw } = await besideRouter(ASA_BGP, ROUTER_BGP);
    for (const [off, on] of [['neighbor 10.0.0.2 shutdown', 'no neighbor 10.0.0.2 shutdown'], ['no neighbor 10.0.0.2 activate', 'neighbor 10.0.0.2 activate'],
      ['no neighbor 10.0.0.2', 'neighbor 10.0.0.2 remote-as 65002']]) {
      await play(fw, ...family(off === 'no neighbor 10.0.0.2' ? 'no neighbor 10.0.0.2 remote-as 65002' : off));
      expect(await learnt(fw)).toBe('');
      if (off.endsWith('shutdown')) expect(await play(fw, 'show bgp summary')).toMatch(/ 00:00:\d\d {2}Idle \(Admin\)$/m);
      await play(fw, ...family(on));
      await lab.pass(150);
      expect(await learnt(fw)).toContain('172.16.0.0');
    }
  });

  it('a network is announced only when the table holds it exactly', async () => {
    const { router } = await besideRouter(bgp(65001, 'neighbor 10.0.0.2 remote-as 65002', 'network 192.168.1.0', 'network 192.168.0.0 mask 255.255.0.0', 'network 192.168.77.0'), ROUTER_BGP);
    expect((await play(router, 'show ip route bgp')).match(/192\.168\.\S+/g)).toEqual(['192.168.1.0/24']);
  });

  it('redistribute announces the static routes with their metric, and the default route only when asked', async () => {
    const { lab, fw, router } = await besideRouter(['route inside 172.20.0.0 255.255.0.0 192.168.1.10', 'route inside 0.0.0.0 0.0.0.0 192.168.1.10',
      ...bgp(65001, 'neighbor 10.0.0.2 remote-as 65002', 'redistribute static metric 50')], ROUTER_BGP);
    const table = () => play(router, 'show ip route bgp');
    expect(await table()).toMatch(/172\.20\.0\.0/);
    expect(await table()).not.toMatch(/^B\*/m);
    expect(await play(router, 'show ip bgp')).toMatch(/172\.20\.0\.0\/16 +10\.0\.0\.1 +50 .*65001 \?/);
    await play(fw, ...family('default-information originate'));
    await lab.pass(35);
    expect(await table()).toMatch(/^B\*/m);
    await play(fw, ...family('no redistribute static'));
    await lab.pass(35);
    expect(await table()).not.toMatch(/172\.20|^B\*/m);
  });

  it('OSPF routes enter BGP by their type, BGP routes enter OSPF and EIGRP unless they are internal and refused', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('ASA1', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] },
      'router ospf 1', 'network 192.168.1.0 255.255.255.0 area 0', 'redistribute bgp 65001 subnets', 'exit',
      ...bgp(65001, 'neighbor 10.0.0.2 remote-as 65001', 'redistribute ospf 1 match internal'));
    const one = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.2', Loopback0: '172.16.0.1' }, 'router bgp 65001', 'neighbor 10.0.0.1 remote-as 65001', 'network 172.16.0.0 mask 255.255.255.0');
    const two = await lab.router('R2', { 'GigabitEthernet0/0': '192.168.1.2', Loopback0: '172.31.0.1' }, 'router ospf 1', 'network 0.0.0.0 255.255.255.255 area 0');
    lab.cable(fw, 'GigabitEthernet0/1', one, 'GigabitEthernet0/0');
    lab.cable(fw, 'GigabitEthernet0/0', two, 'GigabitEthernet0/0');
    await lab.pass(CONNECT_RETRY_SECONDS + 20);
    expect(await play(one, 'show ip route bgp')).toContain('172.31.0.1');
    expect(await play(two, 'show ip route ospf')).toMatch(/E2.*172\.16\.0\.0/);
    await play(fw, ...family('no bgp redistribute-internal', 'redistribute ospf 1 match external'));
    await lab.pass(10);
    expect(await play(two, 'show ip route ospf')).not.toContain('172.16.0.0');
    expect(await play(one, 'show ip route bgp')).not.toContain('172.31.0.1');
  });

  it('distance bgp and weight weigh on the choice, a distance of 255 installs nothing', async () => {
    const { lab, fw } = await besideRouter([...ASA_BGP, ...family('neighbor 10.0.0.2 weight 77')], ROUTER_BGP);
    expect(await play(fw, 'show bgp')).toMatch(/\*> 172\.16\.0\.0\/24 +10\.0\.0\.2 +0 {12}77 65002 i/);
    await play(fw, ...family('distance bgp 90 201 202'));
    expect(await learnt(fw)).toContain('[90/0]');
    await play(fw, ...family('distance bgp 255 201 202'));
    await lab.pass(1);
    expect(await learnt(fw)).toBe('');
  });

  it('a neighbour whose hold time is below the minimum is refused', async () => {
    const other = (timers: string) => ({ routing: ['router bgp 65002', `timers bgp ${timers}`, 'exit', ...bgp(65002, 'neighbor 10.0.0.1 remote-as 65001', 'network 192.168.2.0')] });
    const mine = { routing: family('neighbor 10.0.0.2 remote-as 65002', 'neighbor 10.0.0.2 timers 20 90 60') };
    expect(await learnt((await besideAsa(mine, other('10 30'))).left)).toBe('');
    expect(await learnt((await besideAsa(mine, other('20 60'))).left)).toContain('192.168.2.0');
  });

  it('clear bgp resets the session, which comes back', async () => {
    const { lab, fw } = await besideRouter(ASA_BGP, ROUTER_BGP);
    await lab.pass(300);
    const uptime = async () => /10\.0\.0\.2 .* (\d\d:\d\d:\d\d) /.exec(await play(fw, 'show bgp summary'))?.[1] ?? '';
    expect((await uptime()) > '00:05:00').toBe(true);
    expect(await play(fw, 'clear bgp *')).toBe('');
    await lab.pass(150);
    expect((await uptime()) < '00:03:00').toBe(true);
    expect(await play(fw, 'clear bgp nowhere')).toContain('Invalid input');
  });
});

describe('ASA BGP views and configuration', () => {
  it('show bgp and show bgp summary follow the reference and the captures', async () => {
    const { fw } = await besideRouter([...ASA_BGP, 'router bgp 65001', 'bgp router-id 1.1.1.1', 'exit'], ROUTER_BGP);
    expect(await play(fw, 'show bgp')).toMatch(new RegExp([
      'BGP table version is \\d+, local router ID is 1\\.1\\.1\\.1',
      'Status codes: s suppressed, d damped, h history, \\* valid, > best, i - internal,',
      ' {14}r RIB-failure, S Stale, m multipath, b backup-path, x best-external',
      'Origin codes: i - IGP, e - EGP, \\? - incomplete',
      '',
      ' {3}Network {10}Next Hop {12}Metric LocPrf Weight Path',
      '\\*> 172\\.16\\.0\\.0/24 {4}10\\.0\\.0\\.2 {17}0 {13}0 65002 i',
      '\\*> 192\\.168\\.1\\.0 {6}0\\.0\\.0\\.0 {18}0 {9}32768 i',
    ].join('\\n')));
    const summary = (await play(fw, 'show bgp summary')).split('\n');
    expect(summary[0]).toBe('BGP router identifier 1.1.1.1, local AS number 65001');
    expect(summary[1]).toMatch(/^BGP table version is (\d+), main routing table version \1$/);
    expect(summary.slice(2, 9)).toEqual([
      '2 network entries using 400 bytes of memory',
      '2 path entries using 160 bytes of memory',
      '2/2 BGP path/bestpath attribute entries using 416 bytes of memory',
      '1 BGP AS-PATH entries using 40 bytes of memory',
      '0 BGP route-map cache entries using 0 bytes of memory',
      '0 BGP filter-list cache entries using 0 bytes of memory',
      'BGP using 1016 total bytes of memory',
    ]);
    expect(summary[9]).toMatch(/^BGP activity \d+\/\d+ prefixes, \d+\/\d+ paths, scan interval 60 secs$/);
    expect(summary[11]).toBe('Neighbor        V           AS MsgRcvd MsgSent   TblVer  InQ OutQ Up/Down  State/PfxRcd');
    expect(summary[12]).toMatch(/^10\.0\.0\.2 {8}4 {8}65002 \d+ +\d+ +\d+ {4}0 {4}0 00:0[01]:\d\d {2}1 *$/);
  });

  it('show running-config router writes what was typed, and no undoes it', async () => {
    const lab = new AsaRoutingLab();
    const typed = ['router bgp 65001', ' bgp log-neighbor-changes', ' bgp router-id 9.9.9.9', ' bgp default local-preference 200', ' no bgp fast-external-fallover', ' timers bgp 30 90 60',
      ' address-family ipv4 unicast', '  neighbor 10.0.0.2 remote-as 65002', '  neighbor 10.0.0.2 description The router of the provider', '  neighbor 10.0.0.2 shutdown',
      '  neighbor 10.0.0.2 timers 20 60', '  neighbor 10.0.0.2 activate', '  neighbor 10.0.0.2 weight 50', '  network 192.168.1.0 mask 255.255.255.0', '  redistribute connected',
      '  redistribute ospf 1 match internal metric 5', '  default-information originate', '  no bgp redistribute-internal', '  distance bgp 30 210 220', '  no auto-summary', '  no synchronization', ' exit-address-family'];
    const fw = await lab.asa('ASA1', { 1: ['outside', '10.0.0.1'] }, ...typed, 'exit');
    expect(await play(fw, 'show running-config router')).toBe(typed.join('\n'));
    await play(fw, 'router bgp 65001', 'no bgp router-id', 'no bgp default local-preference', 'bgp fast-external-fallover', 'no timers bgp', 'exit',
      ...family('no neighbor 10.0.0.2 description', 'no neighbor 10.0.0.2 shutdown', 'no neighbor 10.0.0.2 timers', 'no neighbor 10.0.0.2 weight', 'no network 192.168.1.0 mask 255.255.255.0',
        'no redistribute connected', 'no redistribute ospf 1', 'no default-information originate', 'bgp redistribute-internal', 'no distance bgp'));
    expect(await play(fw, 'show running-config router')).toBe(['router bgp 65001', ' bgp log-neighbor-changes', ' address-family ipv4 unicast', '  neighbor 10.0.0.2 remote-as 65002',
      '  neighbor 10.0.0.2 activate', '  no auto-summary', '  no synchronization', ' exit-address-family'].join('\n'));
    expect(await play(fw, 'clear configure router bgp 65001')).toBe('');
    expect(await play(fw, 'show running-config router')).toBe('');
  });

  it('refuses what it does not evaluate, and warns about a short hold time', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('ASA1', { 1: ['outside', '10.0.0.1'] }, 'router bgp 65001', 'exit');
    expect(await play(fw, 'router bgp 65002')).toContain('Invalid input');
    expect(await play(fw, 'router bgp 65001', 'timers bgp 5 15')).toContain('A hold time of less than 20 seconds increases the chances of peer flapping');
    expect(await play(fw, 'timers bgp 5 30 60')).toContain('Minimum acceptable hold time should be less than or equal to the configured hold time');
    expect(await play(fw, 'address-family ipv4 unicast', 'neighbor 10.0.0.9 activate')).toContain('Invalid input');
    expect(await play(fw, 'synchronization')).toContain('ERROR');
    expect(fw.getPrompt()).toContain('(config-router-af)#');
    await play(fw, 'exit');
    expect(fw.getPrompt()).toContain('(config-router)#');
  });

  it('every process is shown together and clear configure router forgets them all', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('ASA1', { 1: ['outside', '10.0.0.1'] }, 'router ospf 1', 'exit', 'router eigrp 100', 'exit', 'router rip', 'exit', 'router bgp 65001', 'exit');
    const routers = async () => (await play(fw, 'show running-config router')).split('\n').filter((line) => line.startsWith('router'));
    expect((await routers()).sort()).toEqual(['router bgp 65001', 'router eigrp 100', 'router ospf 1', 'router rip']);
    expect(await play(fw, 'clear configure router')).toBe('');
    expect(await routers()).toEqual([]);
  });

  it('survives a reload when written, and a saved topology', async () => {
    const { lab, fw } = await besideRouter(ASA_BGP, ROUTER_BGP);
    const running = await play(fw, 'show running-config router');
    await powerCycled(lab, fw);
    await lab.pass(120);
    expect(await play(fw, 'show running-config router')).toBe(running);
    expect(await learnt(fw)).toContain('172.16.0.0');
    expect(await play(await reopenedFrom(fw), 'show running-config router')).toBe(running);
  });
});
