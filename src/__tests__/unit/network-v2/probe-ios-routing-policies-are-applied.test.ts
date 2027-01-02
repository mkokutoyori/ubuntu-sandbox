/*
 * The routing policies of an IOS router that were stored, rendered and did nothing: the filters and settings of a BGP neighbor (route-map, prefix-list,
 * distribute-list, filter-list, maximum-prefix, default-originate, remove-private-as, local-as, allowas-in, ttl-security, the settings of a peer group),
 * `redistribute`, `default-metric`, `default-information originate` and `aggregate-address` of BGP, `clear ip bgp ... soft`, and the `distribute-list`
 * of EIGRP. `offset-list` of EIGRP did not exist in the engine. A configuration typed on a VTY line went to a store of its own.
 *
 * Authority: Cisco IOS IP Routing: BGP Command Reference (neighbor ..., redistribute (IP), default-metric (BGP), default-information originate (BGP),
 * aggregate-address), Cisco IOS IP Routing: EIGRP Command Reference (offset-list (EIGRP)).
 *
 * On the previous sources every case falls but the two witnesses.
 */
import { describe, expect, it } from 'vitest';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { AsaRoutingLab, play } from '@/__tests__/support/asaRoutingLab';

const SETTLED = 130;
const PEER_ONE = 'neighbor 10.0.0.1';
const PEER_TWO = 'neighbor 10.0.0.2';
const LOOPBACKS = { Loopback1: '172.20.1.1', Loopback2: '172.20.2.1', Loopback3: '172.21.3.1' };
const NETWORKS = ['network 172.20.1.0 mask 255.255.255.0', 'network 172.20.2.0 mask 255.255.255.0', 'network 172.21.3.0 mask 255.255.255.0'];

async function routers(one: readonly string[], two: readonly string[], settling = SETTLED) {
  const lab = new AsaRoutingLab();
  const left = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.1', ...LOOPBACKS }, ...one);
  const right = await lab.router('R2', { 'GigabitEthernet0/0': '10.0.0.2', Loopback1: '192.168.2.1' }, ...two);
  lab.cable(left, 'GigabitEthernet0/0', right, 'GigabitEthernet0/0');
  await lab.pass(settling);
  const change = async (router: CiscoRouter, ...lines: string[]): Promise<void> => { await play(router, 'configure terminal', ...lines, 'end'); await lab.pass(SETTLED); };
  return { lab, left, right, change };
}

const bgp = (one: readonly string[], two: readonly string[], asns: readonly [number, number] = [65001, 65002]) =>
  routers([`router bgp ${asns[0]}`, `${PEER_TWO} remote-as ${asns[1]}`, ...one], [`router bgp ${asns[1]}`, `${PEER_ONE} remote-as ${asns[0]}`, ...two]);
const learnt = async (router: CiscoRouter, letter = 'B'): Promise<string[]> => [...(await play(router, 'show ip route')).matchAll(new RegExp(`^${letter}\\S* +(?:EX )?(\\d\\S+)`, 'gm'))].map(([, prefix]) => prefix.split('/')[0]).sort();
const pathOf = async (router: CiscoRouter, prefix: string): Promise<string> => (await play(router, 'show ip bgp')).split('\n').find((line) => line.includes(prefix)) ?? '';
const EVERY = ['172.20.1.0', '172.20.2.0', '172.21.3.0'];
const PREFIXES = ['ip prefix-list P20 permit 172.20.0.0/16 ge 17', 'route-map IN permit 10', 'match ip address prefix-list P20', 'set weight 500', 'exit'];

describe('policies of a BGP neighbor', () => {
  it('witness: without a policy the three networks are learnt', async () => {
    const { right } = await bgp(NETWORKS, []);
    expect(await learnt(right)).toEqual(EVERY);
  });

  it('a route map filters and sets, once the routes are asked for again', async () => {
    const { lab, right, change } = await bgp(NETWORKS, []);
    await change(right, ...PREFIXES, 'router bgp 65002', `${PEER_ONE} route-map IN in`);
    expect(await learnt(right)).toEqual(EVERY);
    await play(right, 'clear ip bgp * soft in');
    await lab.pass(5);
    expect(await learnt(right)).toEqual(EVERY.slice(0, 2));
    expect(await pathOf(right, '172.20.1.0/24')).toMatch(/500 65001 i$/);
    await change(right, 'router bgp 65002', `no ${PEER_ONE} route-map IN in`);
    await play(right, 'clear ip bgp 10.0.0.1 in');
    await lab.pass(5);
    expect(await learnt(right)).toEqual(EVERY);
    expect(await play(right, 'show running-config')).not.toContain('route-map IN in');
  });

  it('an outbound route map prepends, sets the metric and the communities, which `send-community` lets through', async () => {
    const out = ['route-map OUT permit 10', 'set as-path prepend 65001 65001', 'set metric 70', 'set community 65001:7', 'exit'];
    const read = ['ip community-list standard SEVEN permit 65001:7', 'route-map IN permit 10', 'match community SEVEN', 'exit', 'router bgp 65002', `${PEER_ONE} route-map IN in`];
    const { lab, left, right, change } = await bgp([...NETWORKS, `${PEER_TWO} route-map OUT out`, 'exit', ...out], ['exit', ...read]);
    expect(await learnt(right)).toEqual([]);
    await change(left, 'router bgp 65001', `${PEER_TWO} send-community`);
    await lab.pass(5);
    expect(await learnt(right)).toEqual(EVERY);
    expect(await pathOf(right, '172.20.1.0/24')).toMatch(/ 70 .* 65001 65001 65001 i$/);
  });

  it('access lists, prefix lists and AS path lists filter in both directions', async () => {
    const received = await bgp(NETWORKS, [`${PEER_ONE} distribute-list 10 in`, 'exit', 'access-list 10 permit 172.20.0.0 0.0.255.255']);
    expect(await learnt(received.right)).toEqual(EVERY.slice(0, 2));
    const sent = await bgp([...NETWORKS, `${PEER_TWO} prefix-list ONE out`, 'exit', 'ip prefix-list ONE permit 172.21.3.0/24'], []);
    expect(await learnt(sent.right)).toEqual(EVERY.slice(2));
    const paths = await bgp(NETWORKS, [`${PEER_ONE} filter-list 5 in`, 'exit', 'ip as-path access-list 5 deny ^65001$', 'ip as-path access-list 5 permit .*']);
    expect(await learnt(paths.right)).toEqual([]);
  });

  it('maximum-prefix, default-originate, remove-private-as and local-as act', async () => {
    const limited = await bgp(NETWORKS, [`${PEER_ONE} maximum-prefix 2`]);
    expect(await learnt(limited.right)).toEqual([]);
    const warned = await bgp([...NETWORKS, `${PEER_TWO} default-originate`], [`${PEER_ONE} maximum-prefix 2 warning-only`]);
    expect(await learnt(warned.right)).toEqual(['0.0.0.0', ...EVERY]);
    const { right } = await routers(['router bgp 65001', `${PEER_TWO} remote-as 65002`, `${PEER_TWO} local-as 300 no-prepend replace-as`, ...NETWORKS], ['router bgp 65002', `${PEER_ONE} remote-as 300`]);
    expect(await pathOf(right, '172.20.1.0/24')).toMatch(/ 300 i$/);
  });

  it('allowas-in takes back a path that crossed the system, and a peer group hands its settings to its members', async () => {
    const own = ['route-map OWN permit 10', 'set as-path prepend 65002', 'exit'];
    const looping = [...NETWORKS, `${PEER_TWO} route-map OWN out`, 'exit', ...own];
    expect(await learnt((await bgp(looping, [])).right)).toEqual([]);
    const { right } = await routers(['router bgp 65001', `${PEER_TWO} remote-as 65002`, ...looping], ['router bgp 65002', 'neighbor UP peer-group', 'neighbor UP remote-as 65001', 'neighbor UP allowas-in 1', 'neighbor UP weight 77', `${PEER_ONE} peer-group UP`]);
    expect(await learnt(right)).toEqual(EVERY);
    expect(await pathOf(right, '172.20.1.0/24')).toMatch(/ 77 65001 65002 i$/);
    expect(await play(right, 'show running-config')).toContain('\n neighbor UP allowas-in 1\n');
  });

  it('dampening suppresses a route that flaps', async () => {
    const { lab, left, right } = await bgp(NETWORKS, ['bgp dampening']);
    for (let flap = 0; flap < 3; flap++) {
      await play(left, 'configure terminal', 'router bgp 65001', 'no network 172.20.1.0 mask 255.255.255.0', 'end');
      await lab.pass(3);
      await play(left, 'configure terminal', 'router bgp 65001', 'network 172.20.1.0 mask 255.255.255.0', 'end');
      await lab.pass(3);
    }
    expect(await learnt(right)).toEqual(EVERY.slice(1));
    expect(await play(right, 'show running-config')).toContain('\n bgp dampening\n');
  });

  it('ttl-security needs both sides', async () => {
    expect(await learnt((await bgp(NETWORKS, [`${PEER_ONE} ttl-security hops 1`])).right)).toEqual([]);
    expect(await learnt((await bgp([...NETWORKS, `${PEER_TWO} ttl-security hops 1`], [`${PEER_ONE} ttl-security hops 1`])).right)).toEqual(EVERY);
  });
});

describe('what enters the BGP table', () => {
  const STATICS = ['ip route 172.30.0.0 255.255.0.0 Null0', 'ip route 172.31.0.0 255.255.0.0 Null0', 'ip route 0.0.0.0 0.0.0.0 Null0'];

  it('redistribute carries the routes, their metric and the choice of a route map', async () => {
    const { left, right, change } = await bgp(['redistribute static', 'exit', ...STATICS, 'access-list 30 permit 172.30.0.0', 'route-map ONLY30 permit 10', 'match ip address 30', 'set metric 9', 'exit'], []);
    expect(await learnt(right)).toEqual(['172.30.0.0', '172.31.0.0']);
    expect(await pathOf(right, '172.30.0.0')).toMatch(/ 0 +0 65001 \?$/);
    await change(left, 'router bgp 65001', 'redistribute static route-map ONLY30');
    expect(await learnt(right)).toEqual(['172.30.0.0']);
    expect(await pathOf(right, '172.30.0.0')).toMatch(/ 9 +0 65001 \?$/);
    await change(left, 'router bgp 65001', 'no redistribute static route-map ONLY30', 'default-metric 44', 'default-information originate');
    expect(await learnt(right)).toEqual(['0.0.0.0', '172.30.0.0', '172.31.0.0']);
    expect(await pathOf(right, '172.31.0.0')).toMatch(/ 44 +0 65001 \?$/);
    expect(await play(left, 'show running-config')).toMatch(/\n redistribute static\n neighbor [^]*\n default-metric 44\n default-information originate\n/);
    await change(left, 'router bgp 65001', 'no redistribute static');
    expect(await learnt(right)).toEqual([]);
  });

  it('aggregate-address summarizes, hides its components, and is refused when wrong', async () => {
    const { left, right, change } = await bgp([...NETWORKS, 'aggregate-address 172.20.0.0 255.255.0.0 summary-only'], []);
    expect(await learnt(right)).toEqual(['172.20.0.0', '172.21.3.0']);
    await change(left, 'router bgp 65001', 'no aggregate-address 172.20.0.0 255.255.0.0');
    expect(await learnt(right)).toEqual(EVERY);
    await play(left, 'configure terminal', 'router bgp 65001');
    for (const line of ['aggregate-address 172.20.0.0', 'aggregate-address 172.20.0.0 255.0.255.0', 'aggregate-address 172.20.0.0 255.255.0.0 zorglub']) expect(await play(left, line), line).toContain('%');
  });

  it('a route map decides on `network`, and what is typed on a VTY line is the configuration of the router', async () => {
    const { left, right, lab } = await bgp(['network 172.20.1.0 mask 255.255.255.0 route-map NEVER', 'exit', 'route-map NEVER deny 10', 'exit'], []);
    expect(await learnt(right)).toEqual([]);
    await play(left, 'configure terminal', 'username admin privilege 15 secret cisco', 'end');
    const line = left.createVtyShell('admin');
    for (const command of ['configure terminal', 'router bgp 65001', 'network 172.20.2.0 mask 255.255.255.0', 'end']) await line.execute(command);
    await lab.pass(SETTLED);
    expect(await learnt(right)).toEqual(['172.20.2.0']);
    expect(await play(left, 'show running-config')).toContain('\n network 172.20.2.0 mask 255.255.255.0\n');
  });
});

describe('policies of EIGRP', () => {
  const eigrp = (one: readonly string[], two: readonly string[]) => routers(['router eigrp 100', 'network 10.0.0.0', 'network 172.20.0.0', 'network 172.21.0.0', 'no auto-summary', ...one], ['router eigrp 100', 'network 10.0.0.0', 'network 192.168.2.0', ...two], 30);
  const metricOf = async (router: CiscoRouter, prefix: string): Promise<number> => Number(new RegExp(`^D +${prefix.replaceAll('.', '\\.')}\\S* \\[90/(\\d+)\\]`, 'm').exec(await play(router, 'show ip route'))?.[1]);

  it('witness: the three networks are learnt', async () => {
    const { right } = await eigrp([], []);
    expect(await learnt(right, 'D')).toEqual(EVERY);
  });

  it('distribute-list filters what is received and what is sent, everywhere or on one interface', async () => {
    const { left, right, change } = await eigrp(['exit', 'ip prefix-list P21 permit 172.21.0.0/16 ge 17', 'access-list 10 deny 172.21.3.0 0.0.0.255', 'access-list 10 permit any'], ['distribute-list 10 in', 'exit', 'access-list 10 permit 172.20.0.0 0.0.255.255']);
    expect(await learnt(right, 'D')).toEqual(EVERY.slice(0, 2));
    await change(right, 'router eigrp 100', 'no distribute-list 10 in');
    expect(await learnt(right, 'D')).toEqual(EVERY);
    await change(left, 'router eigrp 100', 'distribute-list prefix P21 out GigabitEthernet0/0');
    expect(await learnt(right, 'D')).toEqual(EVERY.slice(2));
    await change(left, 'router eigrp 100', 'no distribute-list prefix P21 out GigabitEthernet0/0', 'distribute-list prefix P21 out GigabitEthernet0/1');
    expect(await learnt(right, 'D')).toEqual(EVERY);
    await play(left, 'configure terminal', 'router eigrp 100');
    for (const line of ['distribute-list 10', 'distribute-list 10 sideways', 'distribute-list 10 in nowhere', 'distribute-list gateway P21 in']) expect(await play(left, line), line).toContain('%');
  });

  it('offset-list adds to the metric; the list of an interface wins over the general one', async () => {
    const { left, right, change } = await eigrp([], ['exit', 'access-list 20 permit 172.20.1.0 0.0.0.255']);
    const plain = await metricOf(right, '172.20.1.0');
    await change(right, 'router eigrp 100', 'offset-list 20 in 10000');
    expect(await metricOf(right, '172.20.1.0')).toBe(plain + 10000);
    expect(await metricOf(right, '172.20.2.0')).toBe(plain);
    await change(right, 'router eigrp 100', 'offset-list 0 in 10 GigabitEthernet0/0');
    expect(await metricOf(right, '172.20.1.0')).toBe(plain + 10);
    await change(left, 'router eigrp 100', 'offset-list 0 out 700');
    expect(await metricOf(right, '172.20.2.0')).toBe(plain + 710);
    await change(right, 'router eigrp 100', 'no offset-list 0 in 10 GigabitEthernet0/0', 'no offset-list 20 in 10000');
    expect(await metricOf(right, '172.20.1.0')).toBe(plain + 700);
  });
});
