/*
 * What `router ospf` and `interface` of the Cisco ASA refused until now:
 * areas (nssa, range, filter-list, virtual-link), static neighbors, external
 * summaries, a route map on the default route, fast hellos, the MTU check, the
 * database filter, key chains, `clear ospf counters` and the views that go
 * with them.
 *
 * Authorities: Cisco Secure Firewall ASA Series Command Reference (area nssa,
 * area range, area filter-list prefix, area virtual-link, neighbor (router
 * ospf), summary-address (router ospf), ospf dead-interval, ospf mtu-ignore,
 * ospf database-filter, ospf network point-to-point non-broadcast, key chain,
 * show ospf virtual-links, summary-address, traffic) and, for what a filter
 * list does to an area range, the Cisco IOS OSPF command reference.
 *
 * On the previous sources 16 of the 18 cases fall. The witness passes either way, and
 * so does "the backbone is neither an NSSA...", which is made of refusals.
 */
import { describe, it, expect } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaRoutingLab, asaBesideAsa, asaBesideRouter, learntRoutes, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const learnt = (fw: AsaFirewall): Promise<string> => learntRoutes(fw, 'ospf');
const LOOPBACKS = { Loopback1: '172.16.1.1', Loopback2: '172.16.2.1' };
const WHOLE_LOOPBACKS = ['interface Loopback1', 'ip ospf network point-to-point', 'exit', 'interface Loopback2', 'ip ospf network point-to-point', 'exit'];

async function borderAsa(asaOspf: readonly string[], insideOspf: readonly string[] = [], before: readonly string[] = []) {
  const lab = new AsaRoutingLab();
  const fw = await lab.asa('ABR', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] }, ...before,
    'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', 'network 192.168.1.0 255.255.255.0 area 1', ...asaOspf, 'exit');
  const core = await lab.router('CORE', { 'GigabitEthernet0/0': '10.0.0.2' }, 'router ospf 1', 'router-id 9.9.9.9', 'network 10.0.0.0 0.0.0.255 area 0');
  const branch = await lab.router('BRANCH', { 'GigabitEthernet0/0': '192.168.1.2', ...LOOPBACKS }, ...WHOLE_LOOPBACKS, 'ip route 203.0.113.0 255.255.255.0 Null0',
    'router ospf 1', 'network 192.168.1.0 0.0.0.255 area 1', 'network 172.16.0.0 0.0.255.255 area 1', ...insideOspf);
  lab.cable(fw, 'GigabitEthernet0/1', core, 'GigabitEthernet0/0');
  lab.cable(fw, 'GigabitEthernet0/0', branch, 'GigabitEthernet0/0');
  await lab.pass(70);
  const on = (router: typeof core): Promise<string> => play(router, 'show ip route ospf');
  const change = async (...lines: string[]): Promise<void> => { await play(fw, 'end', 'configure terminal', 'router ospf 1', ...lines); await lab.pass(70); };
  return { lab, fw, core, branch, on, change };
}

describe('areas of a border ASA', () => {
  it('witness: without a range nor a filter both networks of the area reach the backbone', async () => {
    const { core, on } = await borderAsa([]);
    expect(await on(core)).toMatch(/O IA.*172\.16\.1\.0/);
    expect(await on(core)).toMatch(/O IA.*172\.16\.2\.0/);
  });

  it('area range announces one summary, hides it with not-advertise and gives the details back', async () => {
    const { fw, core, on, change } = await borderAsa(['area 1 range 172.16.0.0 255.255.0.0']);
    expect(await on(core)).toMatch(/O IA.*172\.16\.0\.0/);
    expect(await on(core)).not.toMatch(/172\.16\.1\.0/);
    await change('area 1 range 172.16.0.0 255.255.0.0 not-advertise');
    expect(await on(core)).not.toMatch(/172\.16\./);
    expect(await play(fw, 'show running-config router')).toContain(' area 1 range 172.16.0.0 255.255.0.0 not-advertise');
    await change('no area 1 range 172.16.0.0 255.255.0.0 not-advertise');
    expect(await on(core)).toMatch(/O IA.*172\.16\.0\.0/);
    await change('no area 1 range 172.16.0.0 255.255.0.0');
    expect(await on(core)).toMatch(/O IA.*172\.16\.1\.0/);
  });

  it('a filter list decides on what enters and what leaves an area, and follows its prefix list', async () => {
    const list = ['prefix-list KEPT seq 5 deny 172.16.1.0/24', 'prefix-list KEPT seq 10 permit 0.0.0.0/0 le 32'];
    const { lab, fw, core, on, change } = await borderAsa(['area 0 filter-list prefix KEPT in'], [], list);
    expect(await on(core)).not.toMatch(/172\.16\.1\.0/);
    expect(await on(core)).toMatch(/O IA.*172\.16\.2\.0/);
    await play(fw, 'no prefix-list KEPT seq 5 deny 172.16.1.0/24');
    await lab.pass(20);
    expect(await on(core)).toMatch(/O IA.*172\.16\.1\.0/);
    await play(fw, 'prefix-list KEPT seq 5 deny 172.16.1.0/24');
    await change('no area 0 filter-list prefix KEPT in', 'area 1 filter-list prefix KEPT out');
    expect(await on(core)).not.toMatch(/172\.16\.1\.0/);
    expect(await on(core)).toMatch(/O IA.*172\.16\.2\.0/);
    await change('area 1 range 172.16.1.0 255.255.255.0');
    expect(await on(core)).not.toMatch(/172\.16\.1\.0/);
    await change('no area 1 filter-list prefix KEPT out');
    expect(await on(core)).toMatch(/O IA.*172\.16\.1\.0/);
  });

  it('an NSSA carries its external routes as type 7 and the ASA translates them', async () => {
    const { fw, core, branch, on, change } = await borderAsa(['area 1 nssa'], ['area 1 nssa', 'redistribute static subnets']);
    expect(await learnt(fw)).toMatch(/^O N2 +203\.0\.113\.0/m);
    expect(await on(core)).toMatch(/O E2.*203\.0\.113\.0/);
    expect(await on(branch)).not.toContain('O*');
    await change('area 1 nssa default-information-originate metric 7 metric-type 1');
    expect(await on(branch)).toMatch(/O\*N1.*0\.0\.0\.0\/0 \[110\/8\]/);
    await change('area 1 nssa no-summary', 'no area 1 nssa default-information-originate metric-type 1 metric 7');
    expect(await on(branch)).toMatch(/O\*IA.*0\.0\.0\.0/);
    expect(await on(branch)).not.toMatch(/O\*N1/);
    expect(await play(fw, 'show running-config router')).toContain(' area 1 nssa no-summary');
    await change('no area 1 nssa');
    expect(await learnt(fw)).toBe('');
  });

  it('no-redistribution keeps what the ASA redistributes out of the NSSA', async () => {
    const { core, branch, on, change } = await borderAsa(['area 1 nssa', 'redistribute static subnets'], ['area 1 nssa'], ['route outside 198.51.100.0 255.255.255.0 10.0.0.2']);
    expect(await on(core)).toMatch(/O E2.*198\.51\.100\.0/);
    expect(await on(branch)).toMatch(/O N2.*198\.51\.100\.0/);
    await change('area 1 nssa no-redistribution');
    expect(await on(core)).toMatch(/O E2.*198\.51\.100\.0/);
    expect(await on(branch)).not.toMatch(/198\.51\.100\.0/);
  });

  it('the backbone is neither an NSSA nor a transit area, and a metric needs the default it belongs to', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('A', { 0: ['inside', '192.168.1.1'] }, 'router ospf 1');
    for (const line of ['area 0 nssa', 'area 0 virtual-link 1.1.1.1', 'area 1 nssa metric 5', 'no area 1 nssa', 'no area 1 range 10.0.0.0 255.0.0.0',
      'neighbor 10.0.0.9 interface nowhere', 'no neighbor 10.0.0.9', 'no summary-address 10.0.0.0 255.0.0.0', 'area 1 virtual-link 1.1.1.1 zorglub']) {
      expect(await play(fw, line), line).toContain('Invalid input');
    }
    expect(await play(fw, 'show running-config router')).not.toMatch(/area|neighbor|summary/);
  });
});

describe('a virtual link', () => {
  const lab = async (asaLink: readonly string[], routerExtra: readonly string[] = []) => asaBesideRouter(
    ['router ospf 1', 'router-id 1.1.1.1', 'network 10.0.0.0 255.255.255.0 area 1', 'network 192.168.1.0 255.255.255.0 area 2', ...asaLink, 'exit'],
    ['router ospf 1', 'router-id 2.2.2.2', 'network 10.0.0.0 0.0.0.255 area 1', 'network 172.16.0.0 0.0.255.255 area 0', ...routerExtra], [], 90);

  it('attaches a remote area to the backbone, over packets that cross the transit area', async () => {
    const alone = await lab([]);
    expect(await play(alone.router, 'show ip route ospf')).not.toContain('192.168.1.0');
    const { fw, router } = await lab(['area 1 virtual-link 2.2.2.2'], ['area 1 virtual-link 1.1.1.1']);
    expect(await play(router, 'show ip route ospf')).toMatch(/O IA.*192\.168\.1\.0/);
    expect(await learnt(fw)).toMatch(/^O +172\.16\.0\.0/m);
    const view = await play(fw, 'show ospf virtual-links');
    expect(view.split('\n').slice(0, 4)).toEqual([
      'Virtual Link to router 2.2.2.2 is up', 'Transit area 1, via interface outside, Cost of using 10',
      'Transmit Delay is 1 sec, State POINT_TO_POINT', 'Timer intervals configured, Hello 10, Dead 40, Wait 40, Retransmit 5',
    ]);
    expect(view).toContain('Adjacency State FULL');
    await play(fw, 'router ospf 1', 'no area 1 virtual-link 2.2.2.2');
    expect(await play(fw, 'show ospf virtual-links')).toBe('');
  });

  it('is authenticated by its own key, not by the one of the interface it leaves by', async () => {
    const routerKey = ['area 0 authentication message-digest'];
    const wrong = await lab(['area 1 virtual-link 2.2.2.2 authentication message-digest', 'area 1 virtual-link 2.2.2.2 message-digest-key 1 md5 other'], ['area 1 virtual-link 1.1.1.1', ...routerKey]);
    expect(await play(wrong.fw, 'show ospf virtual-links')).toContain('is down');
    const sites = async (key: string) => {
      const area = ['router ospf 1', 'network 10.0.0.0 255.255.255.0 area 1'];
      return asaBesideAsa(
        { routing: [...area, 'router-id 1.1.1.1', 'network 192.168.1.0 255.255.255.0 area 2', 'area 1 virtual-link 2.2.2.2 authentication message-digest', 'area 1 virtual-link 2.2.2.2 message-digest-key 1 md5 one', 'exit'] },
        { routing: [...area, 'router-id 2.2.2.2', 'network 192.168.2.0 255.255.255.0 area 0', `area 1 virtual-link 1.1.1.1 authentication message-digest message-digest-key 1 md5 ${key}`, 'exit'] }, 90);
    };
    expect(await learnt((await sites('one')).right)).toMatch(/^O IA +192\.168\.1\.0/m);
    expect(await learnt((await sites('two')).right)).not.toContain('192.168.1.0');
  });
});

describe('adjacencies', () => {
  const OUTSIDE_ONLY = (inside: string) => ['router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', `network ${inside} 255.255.255.0 area 0`, 'exit'];
  const pair = (first: readonly string[], second: readonly string[], routing: readonly string[] = [], settling?: number) => asaBesideAsa(
    { routing: [...OUTSIDE_ONLY('192.168.1.0'), ...routing], outside: first }, { routing: [...OUTSIDE_ONLY('192.168.2.0'), ...routing], outside: second }, settling);

  it('a point-to-point non-broadcast interface only speaks to the neighbor it was given', async () => {
    const mode = ['ospf network point-to-point non-broadcast'];
    const { lab, left, right } = await pair(mode, mode);
    expect(await learnt(left)).toBe('');
    await play(left, 'router ospf 1', 'neighbor 10.0.0.2');
    await lab.pass(30);
    expect(await learnt(left)).toBe('');
    await play(right, 'router ospf 1', 'neighbor 10.0.0.1 interface outside');
    await lab.pass(30);
    expect(await learnt(left)).toMatch(/192\.168\.2\.0 .*via 10\.0\.0\.2/);
    expect(await play(left, 'show ospf interface outside')).toContain('Network Type POINT-TO-POINT');
    await play(right, 'exit', 'interface GigabitEthernet0/1', 'nameif wan', 'exit');
    expect(await play(right, 'show running-config router')).toContain(' neighbor 10.0.0.1 interface wan');
    await play(right, 'router ospf 1', 'no neighbor 10.0.0.1');
    await lab.pass(60);
    expect(await learnt(left)).toBe('');
  });

  it('fast hellos leave several times a second and a silent neighbor is lost after one', async () => {
    const fast = (multiplier: number) => [`ospf dead-interval minimal hello-multiplier ${multiplier}`];
    const { lab, left, right } = await pair(fast(5), fast(4));
    expect(await learnt(left)).toContain('192.168.2.0');
    expect(await play(left, 'show ospf interface outside')).toContain('Hello 200 msec, Dead 1, Wait 1, Retransmit 5');
    await play(left, 'clear ospf counters');
    await lab.pass(10);
    const sent = Number(/Sent: \d+ total\n +(\d+) hello/.exec(await play(left, 'show ospf traffic'))?.[1]);
    expect(sent).toBeGreaterThanOrEqual(50);
    await play(right, 'router ospf 1', 'passive-interface outside');
    await lab.pass(3);
    expect(await play(left, 'show ospf neighbor')).toBe('');
    await play(left, 'interface GigabitEthernet0/1', 'no ospf dead-interval');
    expect(await play(left, 'show ospf interface outside')).toContain('Hello 10, Dead 40');
  });

  it('a larger MTU in the description of the neighbor stops the exchange, unless it is ignored', async () => {
    const { lab, left } = await pair([], [], []);
    expect(await learnt(left)).toContain('192.168.2.0');
    const small = await pair([], [], ['mtu outside 1500'], 0);
    await play(small.left, 'mtu outside 1400');
    await small.lab.pass(80);
    expect(await learnt(small.left)).toBe('');
    await play(small.left, 'interface GigabitEthernet0/1', 'ospf mtu-ignore', 'exit');
    await small.lab.pass(80);
    expect(await learnt(small.left)).toContain('192.168.2.0');
    await lab.pass(1);
  });

  it('a database filter keeps the adjacency and withholds every announcement', async () => {
    const { lab, left, right } = await pair(['ospf database-filter all out'], []);
    expect(await play(left, 'show ospf neighbor')).toContain('FULL');
    expect(await learnt(left)).toContain('192.168.2.0');
    expect(await learnt(right)).toBe('');
    await play(left, 'interface GigabitEthernet0/1', 'no ospf database-filter all out', 'exit');
    await lab.pass(80);
    expect(await learnt(right)).toContain('192.168.1.0');
  });
});

describe('key chains', () => {
  const chain = (secret: string, ...lifetimes: string[]) => ['key chain ROLL', 'key 1', `key-string 0 ${secret}`, 'cryptographic-algorithm md5', ...lifetimes, 'exit', 'exit'];
  const pair = (first: readonly string[], second: readonly string[]) => {
    const side = (inside: string, keys: readonly string[]) => ({
      routing: [...keys, 'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', `network ${inside} 255.255.255.0 area 0`, 'exit'],
      outside: ['ospf authentication key-chain ROLL'],
    });
    return asaBesideAsa(side('192.168.1.0', first), side('192.168.2.0', second));
  };

  it('two ends agree on the key of their chains, whatever its name, and disagree on another key', async () => {
    expect(await learnt((await pair(chain('one'), chain('one'))).left)).toContain('192.168.2.0');
    expect(await learnt((await pair(chain('one'), chain('two'))).left)).toBe('');
  });

  it('a key out of its lifetime is neither sent nor accepted, and a chain without a usable key stays silent', async () => {
    const past = ['accept-lifetime 00:00:00 1 jan 2001 00:00:00 2 jan 2001'];
    expect(await learnt((await pair(chain('one', ...past), chain('one'))).left)).toBe('');
    const open = ['accept-lifetime 00:00:00 1 jan 1960 infinite', 'send-lifetime 00:00:00 jan 1 1960 infinite'];
    const { left } = await pair(chain('one', ...open), chain('one'));
    expect(await learnt(left)).toContain('192.168.2.0');
    expect(await play(left, 'show running-config key chain')).toBe([
      'key chain ROLL', ' key 1', '  key-string one', '  accept-lifetime 00:00:00 Jan 1 1960 duration -1', '  send-lifetime 00:00:00 Jan 1 1960 duration -1', '  cryptographic-algorithm md5',
    ].join('\n'));
    expect(await learnt((await pair(['key chain ROLL', 'key 1', 'key-string one', 'exit', 'exit'], chain('one'))).left)).toBe('');
  });

  it('the prompts, the refusals and the removal', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('A', {}, 'key chain C');
    expect(fw.getPrompt()).toBe('A(config-keychain)#');
    await play(fw, 'key 2');
    expect(fw.getPrompt()).toBe('A(config-keychain-key)#');
    for (const line of ['key-string 8 abcd', 'key 256', 'cryptographic-algorithm sha', 'accept-lifetime 25 jan', 'accept-lifetime 00:00:00 1 zor 2020 infinite']) {
      expect(await play(fw, line), line).toMatch(/Invalid input|Incomplete/);
    }
    await play(fw, 'clear configure key chain');
    expect(await play(fw, 'show running-config key chain')).toBe('');
  });
});

describe('external routes', () => {
  const EXTERNAL = ['route inside 172.20.1.0 255.255.255.0 192.168.1.10', 'route inside 172.20.2.0 255.255.255.0 192.168.1.10', 'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0'];
  const OSPF_ROUTER = ['router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0'];

  it('summary-address announces one external route for all it covers', async () => {
    const { lab, fw, router } = await asaBesideRouter([...EXTERNAL, 'redistribute static subnets metric 20', 'summary-address 172.20.0.0 255.255.0.0 tag 3'], OSPF_ROUTER);
    expect(await play(router, 'show ip route ospf')).toMatch(/O E2.*172\.20\.0\.0/);
    expect(await play(router, 'show ip route ospf')).not.toMatch(/172\.20\.1\.0/);
    expect(await play(router, 'show ip ospf database external 172.20.0.0')).toContain('External Route Tag: 3');
    expect(await play(fw, 'show ospf 1 summary-address')).toBe('OSPF Process 1, Summary-address\n172.20.0.0/255.255.0.0 Metric 20, Type 2, Tag 3');
    await play(fw, 'no summary-address 172.20.0.0 255.255.0.0 tag 3', 'summary-address 172.21.0.0 255.255.0.0');
    expect(await play(fw, 'show ospf summary-address')).toBe('OSPF Process 1, Summary-address\n172.20.0.0/255.255.0.0 Metric 20, Type 2, Tag 0\n172.21.0.0/255.255.0.0 Metric -1, Type 0, Tag 0');
    await play(fw, 'summary-address 172.20.0.0 255.255.0.0 not-advertise');
    await lab.pass(15);
    expect(await play(router, 'show ip route ospf')).not.toMatch(/172\.20\./);
    await play(fw, 'no summary-address 172.20.0.0 255.255.0.0');
    await lab.pass(15);
    expect(await play(router, 'show ip route ospf')).toMatch(/172\.20\.1\.0/);
  });

  it('a route map on default-information originate waits for the route it names', async () => {
    const { lab, fw, router } = await asaBesideRouter(['access-list SITE standard permit 172.20.1.0 255.255.255.0', 'route-map IFSITE permit 10', 'match ip address SITE', 'set metric 44', 'exit',
      'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', 'default-information originate always route-map IFSITE', 'exit'], OSPF_ROUTER);
    expect(await play(router, 'show ip route ospf')).not.toContain('0.0.0.0/0');
    await play(fw, 'route inside 172.20.1.0 255.255.255.0 192.168.1.10');
    await lab.pass(15);
    expect(await play(router, 'show ip route ospf')).toMatch(/O\*E2.*0\.0\.0\.0\/0 \[110\/44\]/);
    await play(fw, 'router ospf 1', 'no default-information originate always route-map IFSITE');
    expect(await play(fw, 'show running-config router')).toMatch(/^ default-information originate$/m);
  });
});

describe('the configuration', () => {
  it('is written back, and read again by a reopened topology', async () => {
    const lab = new AsaRoutingLab();
    const lines = [
      ' area 0 filter-list prefix PL in', ' area 1 range 10.1.0.0 255.255.0.0 not-advertise',
      ' area 1 virtual-link 9.9.9.9 authentication key-chain ROLL hello-interval 5 retransmit-interval 6 transmit-delay 2 dead-interval 20',
      ' area 2 nssa no-redistribution default-information-originate metric-type 1 metric 7 no-summary',
      ' neighbor 10.0.0.2', ' summary-address 172.20.0.0 255.255.0.0 not-advertise', ' default-information originate metric 3 route-map RM',
    ];
    const outside = [' ospf dead-interval minimal hello-multiplier 4', ' ospf authentication key-chain ROLL', ' ospf network point-to-point non-broadcast', ' ospf mtu-ignore', ' ospf database-filter all out'];
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1', ...outside.map((line) => line.trim())] }, 'router ospf 1', ...lines.map((line) => line.trim()));
    for (const written of [fw, await (async () => { await play(fw, 'end', 'write memory'); return reopenedFrom(fw); })()]) {
      const router = await play(written, 'show running-config router');
      for (const line of lines) expect(router).toContain(line);
      const iface = await play(written, 'show running-config interface GigabitEthernet0/1');
      for (const line of outside) expect(iface).toContain(line);
    }
    await play(fw, 'configure terminal', 'router ospf 1', 'no area 0 filter-list prefix PL in', 'no area 1 range 10.1.0.0 255.255.0.0', 'no area 1 virtual-link 9.9.9.9', 'no area 2 nssa',
      'no neighbor 10.0.0.2', 'no summary-address 172.20.0.0 255.255.0.0', 'no default-information originate', 'exit', 'interface GigabitEthernet0/1', ...outside.map((line) => `no ${line.trim()}`));
    expect(await play(fw, 'show running-config router')).not.toMatch(/area|neighbor|summary|default-information/);
    expect(await play(fw, 'show running-config interface GigabitEthernet0/1')).not.toContain('ospf');
  });
});
