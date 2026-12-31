/*
 * What `router bgp` of the Cisco ASA refused until now: password, next-hop-self,
 * ebgp-multihop, filter-list, distribute-list, default-originate,
 * maximum-prefix, send-community, remove-private-as, aggregate-address, a route
 * map on `network`, the best path options, as-path and community lists,
 * `clear bgp ... soft|in|out`, `show bgp` of a prefix and `show bgp neighbors`.
 *
 * Authorities: Cisco Secure Firewall ASA Series Command Reference (the pages of
 * these commands), RFC 2385 (TCP MD5, also put behind `neighbor ... password` of
 * an IOS router, which was stored without effect), RFC 2918 (route refresh), RFC 4271.
 * `neighbor update-source` stays refused: the reference dates it from 9.18(2)
 * and this ASA is a 9.16.
 *
 * On the previous sources 18 of the 20 cases fall. The witness passes either way, and
 * so does "refuses what the reference refuses", which is made of refusals.
 */
import { describe, it, expect } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { asaBesideAsa, asaBesideRouter, AsaRoutingLab, learntRoutes, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const SETTLED = 130;
const learnt = (fw: AsaFirewall): Promise<string> => learntRoutes(fw, 'bgp');
const family = (asn: number, ...lines: string[]): string[] => [`router bgp ${asn}`, 'address-family ipv4 unicast', ...lines, 'exit-address-family', 'exit'];
const EXTRA = ['route inside 172.20.1.0 255.255.255.0 192.168.1.10', 'route inside 172.20.2.0 255.255.255.0 192.168.1.10'];
const LEFT = ['neighbor 10.0.0.2 remote-as 65002', 'network 192.168.1.0', 'redistribute static'];
const RIGHT = ['neighbor 10.0.0.1 remote-as 65001', 'network 192.168.2.0'];

async function pair(left: readonly string[], right: readonly string[] = [], before: { readonly left?: readonly string[]; readonly right?: readonly string[] } = {}) {
  const site = await asaBesideAsa(
    { routing: [...EXTRA, ...before.left ?? [], ...family(65001, ...LEFT, ...left)] }, { routing: [...before.right ?? [], ...family(65002, ...RIGHT, ...right)] }, SETTLED);
  const change = async (fw: AsaFirewall, ...lines: string[]): Promise<void> => {
    await play(fw, 'end', 'configure terminal', `router bgp ${fw === site.left ? 65001 : 65002}`, 'address-family ipv4 unicast', ...lines, 'end');
    await site.lab.pass(SETTLED);
  };
  return { ...site, change };
}

describe('sessions', () => {
  it('witness: two firewalls exchange their routes without any policy', async () => {
    const { left, right } = await pair([]);
    expect(await learnt(right)).toMatch(/192\.168\.1\.0[^]*172\.20\.1\.0[^]*172\.20\.2\.0/);
    expect(await learnt(left)).toContain('192.168.2.0');
  });

  it('a password signs every segment: the same one on both sides, or no session', async () => {
    const signed: string[] = [];
    const { lab, left, right, change } = await pair(['neighbor 10.0.0.2 password s3cret'], ['neighbor 10.0.0.1 password s3cret']);
    expect(await learnt(right)).toContain('192.168.1.0');
    left.getBus().subscribe('tcp.segment.dropped', ({ payload }) => { signed.push(payload.reason); });
    await change(right, 'neighbor 10.0.0.1 password other');
    expect(await learnt(right)).toBe('');
    expect(signed).toContain('invalid-md5-digest');
    await change(right, 'no neighbor 10.0.0.1 password');
    expect(await learnt(right)).toBe('');
    expect(signed).toContain('missing-md5-digest');
    await change(left, 'no neighbor 10.0.0.2 password');
    await lab.pass(SETTLED);
    expect(await learnt(right)).toContain('192.168.1.0');
  });

  it('an IOS router signs with its neighbor password as well', async () => {
    const remote = ['router bgp 65002', 'neighbor 10.0.0.1 remote-as 65001', 'neighbor 10.0.0.1 password s3cret', 'network 172.16.0.0 mask 255.255.255.0'];
    const site = async (...extra: string[]) => learnt((await asaBesideRouter(family(65001, 'neighbor 10.0.0.2 remote-as 65002', ...extra), remote, [], SETTLED)).fw);
    expect(await site()).toBe('');
    expect(await site('neighbor 10.0.0.2 password other')).toBe('');
    expect(await site('neighbor 10.0.0.2 password s3cret')).toContain('172.16.0.0');
  });

  it('an external peer that is not connected needs ebgp-multihop, and enough hops', async () => {
    const remote = ['interface Loopback0', 'ip address 9.9.9.9 255.255.255.255', 'exit', 'ip route 192.168.1.0 255.255.255.0 10.0.0.1', 'router bgp 65002', 'neighbor 10.0.0.1 remote-as 65001', 'neighbor 10.0.0.1 ebgp-multihop 5',
      'neighbor 10.0.0.1 update-source Loopback0', 'network 172.16.0.0 mask 255.255.255.0'];
    const site = (...extra: string[]) => asaBesideRouter(['route outside 9.9.9.9 255.255.255.255 10.0.0.2', ...family(65001, 'neighbor 9.9.9.9 remote-as 65002', ...extra)], remote, [], SETTLED);
    expect(await learnt((await site()).fw)).toBe('');
    expect(await learnt((await site('neighbor 9.9.9.9 ebgp-multihop 3')).fw)).toContain('172.16.0.0');
  });

  it('maximum-prefix closes the session until it is cleared, restarts it, or only warns', async () => {
    const { lab, right, change } = await pair([], ['neighbor 10.0.0.1 maximum-prefix 2']);
    expect(await learnt(right)).toBe('');
    expect(await play(right, 'show bgp summary')).toContain('Idle (PfxCt)');
    await lab.pass(300);
    expect(await learnt(right)).toBe('');
    await play(right, 'configure terminal', 'router bgp 65002', 'address-family ipv4 unicast', 'neighbor 10.0.0.1 maximum-prefix 5', 'end', 'clear bgp 10.0.0.1');
    await lab.pass(SETTLED);
    expect(await learnt(right)).toContain('172.20.1.0');
    await change(right, 'neighbor 10.0.0.1 maximum-prefix 2 warning-only');
    expect(await learnt(right)).toContain('172.20.1.0');
  });
});

describe('what is announced and accepted', () => {
  const ACLS = ['access-list ONE standard permit 172.20.1.0 255.255.255.0', 'access-list REST standard deny 172.20.1.0 255.255.255.0', 'access-list REST standard permit any4'];

  it('distribute-list, of a neighbor and of the process, in and out, by access list and by prefix list', async () => {
    const { left, right, change } = await pair(['neighbor 10.0.0.2 distribute-list REST out'], [], { left: [...ACLS, 'prefix-list PONE seq 5 permit 172.20.1.0/24'], right: ACLS });
    expect(await learnt(right)).not.toContain('172.20.1.0');
    expect(await learnt(right)).toContain('172.20.2.0');
    expect(await play(left, 'configure terminal', 'router bgp 65001', 'address-family ipv4 unicast', 'neighbor 10.0.0.2 prefix-list PONE out')).toContain('Invalid input');
    await change(left, 'no neighbor 10.0.0.2 distribute-list REST out', 'distribute-list prefix PONE out');
    expect(await learnt(right)).toMatch(/^B +172\.20\.1\.0/);
    expect(await learnt(right)).not.toMatch(/172\.20\.2\.0|192\.168\.1\.0/);
    await change(left, 'no distribute-list prefix PONE out', 'distribute-list REST out static');
    expect(await learnt(right)).not.toContain('172.20.1.0');
    expect(await learnt(right)).toContain('192.168.1.0');
    await change(left, 'no distribute-list REST out static');
    await change(right, 'distribute-list ONE in');
    expect(await learnt(right)).toContain('172.20.1.0');
    expect(await learnt(right)).not.toMatch(/172\.20\.2\.0|192\.168\.1\.0/);
  });

  it('filter-list reads the path, in both directions', async () => {
    const lists = ['as-path access-list NOONE permit ^999$', 'as-path access-list OURS permit ^65001$', 'as-path access-list LOCAL permit ^$'];
    const { left, right, change } = await pair(['neighbor 10.0.0.2 filter-list NOONE out'], ['neighbor 10.0.0.1 filter-list OURS in'], { left: lists, right: lists });
    expect(await learnt(right)).toBe('');
    await change(left, 'neighbor 10.0.0.2 filter-list LOCAL out');
    expect(await learnt(right)).toContain('172.20.1.0');
    await change(right, 'neighbor 10.0.0.1 filter-list NOONE in');
    expect(await learnt(right)).toBe('');
    expect(await play(right, 'show as-path-access-list OURS')).toBe('AS path access list OURS\n    permit ^65001$');
  });

  it('default-originate injects a default route, on the condition of its route map', async () => {
    const { lab, left, right, change } = await pair(['neighbor 10.0.0.2 default-originate route-map IF'], [],
      { left: ['access-list SITE standard permit 172.30.0.0 255.255.0.0', 'route-map IF permit 10', 'match ip address SITE', 'exit'] });
    expect(await learnt(right)).not.toContain('0.0.0.0 0.0.0.0');
    await play(left, 'route inside 172.30.0.0 255.255.0.0 192.168.1.10');
    await lab.pass(10);
    expect(await learnt(right)).toMatch(/^B\* +0\.0\.0\.0 0\.0\.0\.0 \[20\/0\] via 10\.0\.0\.1/m);
    await change(left, 'no neighbor 10.0.0.2 default-originate');
    expect(await learnt(right)).not.toContain('0.0.0.0 0.0.0.0');
  });

  it('communities travel with send-community only, and a list of the other side reads them', async () => {
    const tag = ['route-map TAG permit 10', 'match ip address prefix-list PONE', 'set community 65001:7', 'exit', 'route-map TAG permit 20', 'exit', 'prefix-list PONE seq 5 permit 172.20.1.0/24'];
    const reads = ['community-list standard SEVEN permit 65001:7', 'route-map WEIGH permit 10', 'match community SEVEN', 'set local-preference 250', 'exit', 'route-map WEIGH permit 20', 'exit'];
    const { left, right, change } = await pair(['neighbor 10.0.0.2 route-map TAG out'], ['neighbor 10.0.0.1 route-map WEIGH in'], { left: tag, right: reads });
    expect(await play(right, 'show bgp 172.20.1.0 255.255.255.0')).toContain('localpref 100');
    await change(left, 'neighbor 10.0.0.2 send-community');
    await play(right, 'clear bgp *');
    await change(right);
    const entry = await play(right, 'show bgp 172.20.1.0 255.255.255.0');
    expect(entry).toContain('localpref 250');
    expect(entry).toContain(`Community: ${65001 * 65536 + 7}`);
    await play(right, 'configure terminal', 'bgp-community new-format');
    expect(await play(right, 'show bgp 172.20.1.0 255.255.255.0')).toContain('Community: 65001:7');
    expect(await play(right, 'show bgp 172.20.2.0 255.255.255.0')).toContain('localpref 100');
  });

  it('a route map on network sets what the prefix is announced with, and refuses it', async () => {
    const maps = ['route-map M permit 10', 'set metric 77', 'set origin incomplete', 'exit', 'route-map NO deny 10', 'exit'];
    const { right, left, change } = await pair(['network 192.168.1.0 route-map M'], [], { left: maps });
    expect(await play(right, 'show bgp 192.168.1.0')).toContain('Origin incomplete, metric 77');
    await change(left, 'network 192.168.1.0 route-map NO');
    expect(await play(right, 'show bgp 192.168.1.0')).toBe('% Network not in table');
  });

  it('remove-private-as hides the private systems of the path, or puts its own number instead', async () => {
    const through = async (option: string) => {
      const lab = new AsaRoutingLab();
      const fw = await lab.asa('MID', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] }, ...family(100, 'neighbor 10.0.0.2 remote-as 200', 'neighbor 192.168.1.2 remote-as 65010', option));
      const far = await lab.router('FAR', { 'GigabitEthernet0/0': '10.0.0.2' }, 'router bgp 200', 'neighbor 10.0.0.1 remote-as 100');
      const near = await lab.router('NEAR', { 'GigabitEthernet0/0': '192.168.1.2', Loopback1: '172.16.1.1' }, 'router bgp 65010', 'neighbor 192.168.1.1 remote-as 100', 'network 172.16.1.0 mask 255.255.255.0');
      lab.cable(fw, 'GigabitEthernet0/1', far, 'GigabitEthernet0/0');
      lab.cable(fw, 'GigabitEthernet0/0', near, 'GigabitEthernet0/0');
      await lab.pass(SETTLED);
      return play(far, 'show ip bgp 172.16.1.0');
    };
    expect(await through('neighbor 10.0.0.2 weight 0')).toContain(' 100 65010 i');
    expect(await through('neighbor 10.0.0.2 remove-private-as')).toMatch(/ 100 i$/m);
    expect(await through('neighbor 10.0.0.2 remove-private-as all replace-as')).toContain(' 100 100 i');
  });
});

describe('aggregate-address', () => {
  it('announces the aggregate while a part of it exists, and hides the parts with summary-only', async () => {
    const { lab, left, right, change } = await pair(['aggregate-address 172.20.0.0 255.255.0.0']);
    expect(await learnt(right)).toMatch(/172\.20\.0\.0 255\.255\.0\.0/);
    expect(await learnt(right)).toContain('172.20.1.0');
    expect(await play(right, 'show bgp 172.20.0.0')).toMatch(/65001, \(aggregated by 65001 192\.168\.1\.1\)[^]*atomic-aggregate/);
    await change(left, 'aggregate-address 172.20.0.0 255.255.0.0 summary-only');
    expect(await learnt(right)).not.toMatch(/172\.20\.[12]\.0/);
    expect(await play(left, 'show bgp')).toMatch(/^s> 172\.20\.1\.0\/24/m);
    await play(left, 'configure terminal', 'no route inside 172.20.1.0 255.255.255.0 192.168.1.10', 'no route inside 172.20.2.0 255.255.255.0 192.168.1.10');
    await lab.pass(10);
    expect(await learnt(right)).not.toContain('172.20.0.0');
  });

  it('suppress-map hides the parts it chooses, attribute-map dresses the aggregate, as-set lists the systems', async () => {
    const maps = ['prefix-list PONE seq 5 permit 172.20.1.0/24', 'route-map HIDE permit 10', 'match ip address prefix-list PONE', 'exit', 'route-map DRESS permit 10', 'set metric 55', 'exit'];
    const { left, right, change } = await pair(['aggregate-address 172.20.0.0 255.255.0.0 suppress-map HIDE attribute-map DRESS'], [], { left: maps });
    expect(await learnt(right)).not.toContain('172.20.1.0');
    expect(await learnt(right)).toContain('172.20.2.0');
    expect(await play(right, 'show bgp 172.20.0.0')).toContain('metric 55');
    await change(left, 'aggregate-address 192.168.0.0 255.255.0.0 as-set');
    expect(await play(left, 'show bgp 192.168.0.0 255.255.0.0')).toContain('  {65002}, (aggregated by 65001');
  });
});

describe('the next hop inside a system', () => {
  async function threeInARow(option: string) {
    const lab = new AsaRoutingLab();
    const edge = await lab.asa('EDGE', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] }, ...family(65001, 'neighbor 10.0.0.2 remote-as 200', 'neighbor 192.168.1.2 remote-as 65001', option));
    const inner = await lab.asa('INNER', { 0: ['inside', '192.168.9.1'], 1: ['outside', '192.168.1.2'] }, ...family(65001, 'neighbor 192.168.1.1 remote-as 65001'));
    const peer = await lab.router('PEER', { 'GigabitEthernet0/0': '10.0.0.2', 'GigabitEthernet0/1': '172.16.0.1' }, 'router bgp 200', 'neighbor 10.0.0.1 remote-as 65001', 'network 172.16.0.0 mask 255.255.255.0');
    const server = await lab.host('SRV', '172.16.0.10', '172.16.0.1');
    lab.cable(edge, 'GigabitEthernet0/1', peer, 'GigabitEthernet0/0');
    lab.cable(edge, 'GigabitEthernet0/0', inner, 'GigabitEthernet0/1');
    lab.cable(server, 'eth0', peer, 'GigabitEthernet0/1');
    await lab.pass(SETTLED);
    return { lab, edge, inner };
  }

  it('is the external peer, unusable until a route leads to it, unless next-hop-self is typed', async () => {
    const { lab, inner } = await threeInARow('neighbor 192.168.1.2 weight 0');
    expect(await play(inner, 'show bgp 172.16.0.0 255.255.255.0')).toMatch(/10\.0\.0\.2 \(inaccessible\) from 192\.168\.1\.1/);
    expect(await learnt(inner)).toBe('');
    await play(inner, 'configure terminal', 'route outside 10.0.0.0 255.255.255.0 192.168.1.1');
    await lab.pass(10);
    expect(await learnt(inner)).toMatch(/172\.16\.0\.0 255\.255\.255\.0 \[200\/0\]/);
    const self = await threeInARow('neighbor 192.168.1.2 next-hop-self');
    expect(await play(self.inner, 'show bgp 172.16.0.0 255.255.255.0')).toMatch(/ 192\.168\.1\.1 from 192\.168\.1\.1/);
    expect(await learnt(self.inner)).toContain('172.16.0.0');
  });
});

describe('choosing among paths', () => {
  async function twoPeers(options: readonly string[], first: readonly string[], second: readonly string[], secondAs = 300) {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('MID', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] }, 'router bgp 100', ...options, 'address-family ipv4 unicast',
      'neighbor 10.0.0.2 remote-as 200', `neighbor 192.168.1.2 remote-as ${secondAs}`, 'exit', 'exit');
    const announcing = (asn: number, gateway: string, id: string, lines: readonly string[]) => ['prefix-list ANY seq 5 permit 0.0.0.0/0 le 32', ...lines, `route-map OUT permit 100`, 'exit',
      `router bgp ${asn}`, `bgp router-id ${id}`, 'address-family ipv4 unicast', `neighbor ${gateway} remote-as 100`, `neighbor ${gateway} route-map OUT out`, 'network 172.16.0.0 mask 255.255.255.0', 'exit', 'exit'];
    const one = await lab.asa('ONE', { 0: ['inside', '172.16.0.1'], 1: ['outside', '10.0.0.2'] }, ...announcing(200, '10.0.0.1', '9.9.9.9', first));
    const two = await lab.asa('TWO', { 0: ['inside', '172.16.0.1'], 1: ['outside', '192.168.1.2'] }, ...announcing(secondAs, '192.168.1.1', '1.1.1.1', second));
    const [hostOne, hostTwo] = [await lab.host('H1', '172.16.0.10', '172.16.0.1'), await lab.host('H2', '172.16.0.10', '172.16.0.1')];
    lab.cable(hostOne, 'eth0', one, 'GigabitEthernet0/0');
    lab.cable(hostTwo, 'eth0', two, 'GigabitEthernet0/0');
    lab.cable(fw, 'GigabitEthernet0/1', one, 'GigabitEthernet0/1');
    await lab.pass(SETTLED);
    lab.cable(fw, 'GigabitEthernet0/0', two, 'GigabitEthernet0/1');
    await lab.pass(SETTLED);
    return { fw, best: async () => /via ([\d.]+)/.exec(await learnt(fw))?.[1] };
  }
  const med = (value: number) => ['route-map OUT permit 10', `set metric ${value}`, 'exit'];

  it('keeps the first external path received, or takes the lowest router ID with compare-routerid', async () => {
    expect(await (await twoPeers([], [], [])).best()).toBe('10.0.0.2');
    expect(await (await twoPeers(['bgp bestpath compare-routerid'], [], [])).best()).toBe('192.168.1.2');
  });

  it('compares the MED of two systems with always-compare-med only', async () => {
    expect(await (await twoPeers([], med(50), med(10))).best()).toBe('10.0.0.2');
    expect(await (await twoPeers(['bgp always-compare-med'], med(50), med(10))).best()).toBe('192.168.1.2');
  });

  it('discards what a long path or a foreign first system brings', async () => {
    const long = ['route-map OUT permit 10', 'set as-path prepend 200 200 200', 'exit'];
    expect(await (await twoPeers([], long, [])).best()).toBe('192.168.1.2');
    const { fw } = await twoPeers(['bgp maxas-limit 2'], long, []);
    expect((await play(fw, 'show bgp 172.16.0.0 255.255.255.0'))).toContain('Paths: (1 available, best #1');
  });
});

describe('clear and show', () => {
  it('clear bgp soft asks for the routes again without closing the session', async () => {
    const { lab, left, right } = await pair([], ['neighbor 10.0.0.1 route-map IN in'], { right: ['route-map IN permit 10', 'set local-preference 100', 'exit'] });
    const uptime = async (): Promise<string> => /Connections established \d+; dropped \d+/.exec(await play(right, 'show bgp neighbors 10.0.0.1'))![0];
    const before = await uptime();
    const refreshes: number[] = [];
    right.getBus().subscribe('bgp.update.received', () => { refreshes.push(1); });
    await play(right, 'clear bgp 10.0.0.1 soft in');
    await lab.pass(2);
    expect(refreshes.length).toBeGreaterThan(0);
    refreshes.length = 0;
    await play(left, 'end', 'clear bgp 10.0.0.2 out');
    await lab.pass(2);
    expect(refreshes.length).toBeGreaterThan(0);
    expect(await uptime()).toBe(before);
    await play(right, 'clear bgp 10.0.0.1');
    await lab.pass(SETTLED);
    expect(await uptime()).not.toBe(before);
    expect(await play(right, 'clear bgp 10.0.0.1 sideways')).toContain('Invalid input');
  });

  it('show bgp of a prefix, and the views of a neighbor', async () => {
    const { left, right } = await pair(['neighbor 10.0.0.2 weight 5'], []);
    expect(await play(right, 'show bgp 192.168.1.77')).toMatch(new RegExp([
      '^BGP routing table entry for 192\\.168\\.1\\.0/24, version \\d+', 'Paths: \\(1 available, best #1, table default\\)', '  Not advertised to any peer',
      '  65001', '    10\\.0\\.0\\.1 from 10\\.0\\.0\\.1 \\(192\\.168\\.1\\.1\\)', '      Origin IGP, metric 0, localpref 100, valid, external, best$',
    ].join('\\n')));
    expect(await play(right, 'show bgp 8.8.8.8')).toBe('% Network not in table');
    expect(await play(left, 'show bgp 192.168.1.0')).toContain('  Advertised to non peer-group peers:\n    10.0.0.2\n  Local\n    0.0.0.0 from 0.0.0.0 (192.168.1.1)');
    const view = await play(left, 'show bgp neighbors 10.0.0.2');
    expect(view).toContain('BGP neighbor is 10.0.0.2, remote AS 65002, external link\n  BGP version 4, remote router ID 192.168.2.1\n  BGP state = Established, up for 00:0');
    expect(view).toContain('hold time is 180, keepalive interval is 60 seconds');
    expect(await play(left, 'show bgp neighbors 10.0.0.2 routes')).toContain('192.168.2.0');
    expect(await play(left, 'show bgp neighbors 10.0.0.2 routes')).not.toContain('172.20.1.0');
    expect(await play(left, 'show bgp neighbors 10.0.0.2 advertised-routes')).toContain('172.20.1.0');
    expect(await play(left, 'show bgp neighbors 10.0.0.2 policy')).toBe('Neighbor: 10.0.0.2, Address-Family: IPv4 Unicast\nLocally configured policies:\n weight 5');
    expect(await play(left, 'show bgp neighbors 9.9.9.9')).toContain('Invalid input');
  });
});

describe('the configuration', () => {
  it('is written back, read again by a reopened topology, and undone', async () => {
    const lab = new AsaRoutingLab();
    const process = [' bgp always-compare-med', ' bgp deterministic-med', ' bgp bestpath compare-routerid', ' bgp bestpath med missing-as-worst', ' no bgp enforce-first-as', ' bgp maxas-limit 30'];
    const af = [
      '  neighbor 10.0.0.2 password s3cret', '  neighbor 10.0.0.2 ebgp-multihop 4', '  neighbor 10.0.0.2 next-hop-self', '  neighbor 10.0.0.2 send-community', '  neighbor 10.0.0.2 default-originate route-map RM',
      '  neighbor 10.0.0.2 remove-private-as all', '  neighbor 10.0.0.2 maximum-prefix 100 80 restart 5', '  neighbor 10.0.0.2 filter-list AP in', '  neighbor 10.0.0.2 distribute-list STD out',
      '  network 192.168.1.0 route-map RM', '  aggregate-address 172.20.0.0 255.255.0.0 as-set summary-only attribute-map RM', '  distribute-list prefix PL in', '  distribute-list STD out ospf 1',
    ];
    const globals = ['as-path access-list AP permit ^65002_', 'community-list 1 permit 65001:7 no-export', 'community-list expanded EX deny 650..:1', 'bgp-community new-format'];
    const map = [' match as-path AP', ' match community 1 exact', ' set origin egp 5', ' set community 65001:9 additive'];
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1'] }, 'access-list STD standard permit any4', ...globals, 'route-map RM permit 10', ...map.map((line) => line.trim()), 'exit',
      'router bgp 65001', ...process.map((line) => line.trim()), 'address-family ipv4 unicast', 'neighbor 10.0.0.2 remote-as 65002', ...af.map((line) => line.trim()));
    const text = async (device: AsaFirewall): Promise<string> => play(device, 'show running-config');
    await play(fw, 'end', 'write memory');
    for (const device of [fw, await reopenedFrom(fw)]) for (const line of [...process, ...af, ...globals, ...map]) expect(await text(device)).toContain(`\n${line}\n`);
    await play(fw, 'configure terminal', 'router bgp 65001', 'no bgp always-compare-med', 'no bgp deterministic-med', 'no bgp bestpath compare-routerid', 'no bgp bestpath med missing-as-worst', 'bgp enforce-first-as', 'no bgp maxas-limit',
      'address-family ipv4 unicast', ...af.map((line) => `no ${line.trim()}`), 'exit', 'exit', ...globals.map((line) => `no ${line}`), 'no route-map RM');
    expect((await text(fw)).split('\ntimeout')[0]).not.toMatch(/always-compare|bestpath|enforce|maxas|password|multihop|next-hop-self|send-community|default-originate|private|maximum|filter-list|distribute|aggregate|as-path|community/);
  });

  it('refuses what the reference refuses', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1'] }, 'router bgp 65001', 'address-family ipv4 unicast', 'neighbor 10.0.0.2 remote-as 65002');
    for (const line of ['neighbor 10.0.0.2 password 1abc', `neighbor 10.0.0.2 password ${'x'.repeat(26)}`, 'neighbor 10.0.0.2 update-source outside', 'neighbor 10.0.0.2 ebgp-multihop 256',
      'distribute-list X in static', 'no aggregate-address 10.0.0.0 255.0.0.0', 'bgp scan-time 20']) {
      expect(await play(fw, line), line).toMatch(/Invalid input|Incomplete/);
    }
    await play(fw, 'exit', 'exit');
    for (const line of ['as-path access-list A permit (', 'community-list 501 permit 1', 'community-list 1 permit 70000:1', 'no as-path access-list A']) expect(await play(fw, line), line).toContain('Invalid input');
  });
});
