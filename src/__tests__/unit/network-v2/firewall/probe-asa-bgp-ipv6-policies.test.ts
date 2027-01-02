/*
 * The policies of the IPv6 address family of BGP on the Cisco ASA: `aggregate-address`, `route-map` and `prefix-list` on a neighbor, `route-map` in `network`,
 * `redistribute` and `default-originate`, `fall-over bfd`, `ipv6 prefix-list`, `match ipv6 address`, `set ipv6 next-hop`, `set ip next-hop peer-address`.
 *
 * Authority: Cisco Secure Firewall ASA Series Command Reference (aggregate-address, neighbor prefix-list, neighbor route-map, neighbor default-originate,
 * neighbor fall-over bfd, network (address-family), ipv6 prefix-list, show ipv6 prefix-list, match ipv6 address, set ip next-hop).
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, expect, it } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { AsaRoutingLab, asaBesideAsa, ipv6BgpPair, ipv6BgpProcess, ipv6BgpRoutes, learntRoutes, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const PEER_TWO = 'neighbor 2001:db8:f::2';
const PEER_ONE = 'neighbor 2001:db8:f::1';
const LEFT = ipv6BgpProcess(65001, '1.1.1.1', `${PEER_TWO} remote-as 65002`, 'network 2001:db8:1::/64', 'redistribute static');
const RIGHT = ipv6BgpProcess(65002, '2.2.2.2', `${PEER_ONE} remote-as 65001`, 'network 2001:db8:2::/64');
const learnt = async (fw: AsaFirewall): Promise<string[]> => [...(await ipv6BgpRoutes(fw)).matchAll(/^B +(\S+)/gm)].map(([, prefix]) => prefix).sort();
const entry = (fw: AsaFirewall, prefix: string): Promise<string> => play(fw, `show bgp ipv6 unicast ${prefix}`);
const EVERY = ['2001:db8:1::/64', '2001:db8:20::/48', '2001:db8:21::/48'];

const withBfd = (process: readonly string[], peer: string): string[] => process.flatMap((line) => (line.startsWith(`${peer} remote-as`) ? [line, `${peer} fall-over bfd`] : [line]));

describe('policies of a neighbor', () => {
  it('witness: without a policy every prefix is learnt', async () => {
    const { two } = await ipv6BgpPair(LEFT, RIGHT);
    expect(await learnt(two)).toEqual(EVERY);
  });

  it('a prefix list filters what is received and what is sent', async () => {
    const { one, two, change } = await ipv6BgpPair(LEFT, RIGHT);
    await play(two, 'configure terminal', 'ipv6 prefix-list SHORT permit 2001:db8::/32 le 48');
    await change(two, `${PEER_ONE} prefix-list SHORT in`);
    expect(await learnt(two)).toEqual(['2001:db8:20::/48', '2001:db8:21::/48']);
    await play(one, 'configure terminal', 'ipv6 prefix-list ONE deny 2001:db8:20::/48', 'ipv6 prefix-list ONE permit ::/0 ge 1');
    await change(one, `${PEER_TWO} prefix-list ONE out`);
    expect(await learnt(two)).toEqual(['2001:db8:21::/48']);
    await change(two, `no ${PEER_ONE} prefix-list SHORT in`);
    expect(await learnt(two)).toEqual(['2001:db8:1::/64', '2001:db8:21::/48']);
  });

  it('a route map selects by prefix list or access list and sets the attributes', async () => {
    const { one, two, change } = await ipv6BgpPair(LEFT, RIGHT);
    await play(two, 'configure terminal', 'ipv6 prefix-list P20 permit 2001:db8:20::/48', 'access-list V6 extended permit ip any6 2001:db8:21::/48',
      'route-map IN permit 10', 'match ipv6 address prefix-list P20', 'set local-preference 250', 'route-map IN permit 20', 'match ipv6 address V6', 'set weight 9');
    await change(two, `${PEER_ONE} route-map IN in`);
    expect(await learnt(two)).toEqual(['2001:db8:20::/48', '2001:db8:21::/48']);
    expect(await entry(two, '2001:db8:20::/48')).toContain('localpref 250');
    expect(await entry(two, '2001:db8:21::/48')).toMatch(/localpref 100, weight 9/);
    await play(one, 'configure terminal', 'route-map OUT permit 10', 'set metric 77', 'set as-path prepend 65001 65001', 'set ipv6 next-hop 2001:db8:f::9');
    await change(one, `${PEER_TWO} route-map OUT out`);
    const seen = await entry(two, '2001:db8:20::/48');
    expect(seen).toMatch(/\n {2}65001 65001 65001\n {4}2001:db8:f::9 from 2001:db8:f::1/);
    expect(seen).toContain('metric 77');
  });

  it('`match ip address` never selects an IPv6 route', async () => {
    const { two, change } = await ipv6BgpPair(LEFT, RIGHT);
    await play(two, 'configure terminal', 'prefix-list ALL permit 0.0.0.0/0 le 32', 'route-map IN permit 10', 'match ip address prefix-list ALL', 'exit');
    await change(two, `${PEER_ONE} route-map IN in`);
    expect(await learnt(two)).toEqual([]);
  });

  it('BFD drops the session as soon as the neighbor is silent', async () => {
    const watched = ['interface GigabitEthernet0/1', 'bfd interval 100 min_rx 100 multiplier 3', 'exit'];
    const hub = new GenericSwitch('switch-generic', 'SW', 8);
    const { lab, one, two } = await ipv6BgpPair([...watched, ...withBfd(LEFT, PEER_TWO)], [...watched, ...withBfd(RIGHT, PEER_ONE)], [65001, 65002], (built, left, right) => {
      const [first, second] = hub.getPorts();
      built.cable(left, 'GigabitEthernet0/1', hub, first.getName());
      built.cable(right, 'GigabitEthernet0/1', hub, second.getName());
    });
    expect(await play(one, 'show bfd neighbors')).toMatch(/\n2001:db8:f::1 +2001:db8:f::2 +\d+\/\d+ +1 +300 \(3 \) +Up +outside$/);
    expect(await play(one, 'show bfd summary session')).toMatch(/\nIPV6 +1 +1 +0\n/);
    expect(await learnt(one)).toEqual(['2001:db8:2::/64']);
    two.getPort('GigabitEthernet0/1')!.setUp(false);
    await lab.pass(2);
    expect(await learnt(one)).toEqual([]);
  });

  it('BFD follows an IPv6 neighbor several hops away with `bfd map ipv6`', async () => {
    const lab = new AsaRoutingLab();
    const box = (name: string, asn: number, here: number, there: number) => lab.asa(name, { 1: ['outside', `10.0.${here}.1`, `ipv6 address 2001:db8:${here}::1/64`] },
      `ipv6 route outside ::/0 2001:db8:${here}::fe`, `ipv6 route outside 2001:db8:${there}::/64 2001:db8:${here}::fe`, 'bfd-template multi-hop FAR', 'interval both 100 multiplier 3', 'exit',
      `bfd map ipv6 2001:db8:${there}::/64 2001:db8:${here}::/64 FAR`,
      ...ipv6BgpProcess(asn, `${here}.${here}.${here}.${here}`, `neighbor 2001:db8:${there}::1 remote-as ${asn === 65001 ? 65002 : 65001}`, `neighbor 2001:db8:${there}::1 ebgp-multihop 3`, `neighbor 2001:db8:${there}::1 fall-over bfd`));
    const [one, two] = [await box('ONE', 65001, 1, 2), await box('TWO', 65002, 2, 1)];
    const router = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.1.254', 'GigabitEthernet0/1': '10.0.2.254' }, 'ipv6 unicast-routing',
      'interface GigabitEthernet0/0', 'ipv6 address 2001:db8:1::fe/64', 'interface GigabitEthernet0/1', 'ipv6 address 2001:db8:2::fe/64');
    lab.cable(one, 'GigabitEthernet0/1', router, 'GigabitEthernet0/0');
    lab.cable(two, 'GigabitEthernet0/1', router, 'GigabitEthernet0/1');
    await lab.pass(140);
    expect(await play(one, 'show bgp ipv6 unicast summary')).toMatch(/\n2001:db8:2::1 +4 +65002 .* 0 *$/);
    expect(await play(one, 'show bfd neighbors multihop-ipv6 2001:db8:2::1')).toMatch(/\n2001:db8:1::1 +2001:db8:2::1 +\d+\/\d+ +1 +300 \(3 \) +Up$/);
    router.getPort('GigabitEthernet0/1')!.setUp(false);
    await lab.pass(2);
    expect(await play(one, 'show bgp ipv6 unicast summary')).toMatch(/\n2001:db8:2::1 +4 +65002 .* (Idle|Active) *$/);
  });
});

describe('aggregates', () => {
  it('announces the aggregate with its components, or alone, and withdraws it with the last of them', async () => {
    const { one, two, change } = await ipv6BgpPair(LEFT, RIGHT);
    await change(one, 'aggregate-address 2001:db8:20::/47');
    expect(await learnt(two)).toEqual([EVERY[0], '2001:db8:20::/47', EVERY[1], EVERY[2]]);
    expect(await entry(two, '2001:db8:20::/47')).toMatch(/65001, \(aggregated by 65001 1\.1\.1\.1\)[^]*atomic-aggregate/);
    await change(one, 'aggregate-address 2001:db8:20::/47 summary-only');
    expect(await learnt(two)).toEqual([EVERY[0], '2001:db8:20::/47']);
    expect(await play(one, 'show bgp ipv6 unicast')).toMatch(/\ns> +2001:db8:20::\/48/);
    await play(one, 'configure terminal', 'no ipv6 route inside 2001:db8:20::/48 2001:db8:1::10', 'no ipv6 route inside 2001:db8:21::/48 2001:db8:1::10');
    await change(one, `${PEER_TWO} activate`);
    expect(await learnt(two)).toEqual([EVERY[0]]);
  });

  it('obeys suppress-map, attribute-map and as-set', async () => {
    const { one, two, change } = await ipv6BgpPair(LEFT, RIGHT);
    await play(one, 'configure terminal', 'ipv6 prefix-list P20 permit 2001:db8:20::/48', 'route-map HIDE permit 10', 'match ipv6 address prefix-list P20', 'route-map COLOUR permit 10', 'set metric 33');
    await change(one, 'aggregate-address 2001:db8:20::/47 as-set suppress-map HIDE attribute-map COLOUR');
    expect(await learnt(two)).toEqual([EVERY[0], '2001:db8:20::/47', EVERY[2]]);
    const seen = await entry(two, '2001:db8:20::/47');
    expect(seen).toContain('metric 33');
    expect(seen).not.toContain('atomic-aggregate');
    await change(two, 'aggregate-address 2001:db8::/32 as-set');
    expect(await entry(two, '2001:db8::/32')).toMatch(/\n {2}\{65001\}, \(aggregated by 65002/);
  });
});

describe('route maps where prefixes enter the table', () => {
  it('filters `network` and `redistribute`, and conditions the default route', async () => {
    const { one, two, change } = await ipv6BgpPair(LEFT, RIGHT);
    await play(one, 'configure terminal', 'ipv6 prefix-list P21 permit 2001:db8:21::/48', 'ipv6 prefix-list NONE permit 2001:db8:99::/48',
      'route-map ONLY21 permit 10', 'match ipv6 address prefix-list P21', 'set metric 5', 'route-map NEVER permit 10', 'match ipv6 address prefix-list NONE');
    await change(one, 'redistribute static route-map ONLY21', 'network 2001:db8:1::/64 route-map NEVER');
    expect(await learnt(two)).toEqual(['2001:db8:21::/48']);
    expect(await entry(two, '2001:db8:21::/48')).toContain('metric 5');
    await change(one, `${PEER_TWO} default-originate route-map NEVER`);
    expect(await learnt(two)).toEqual(['2001:db8:21::/48']);
    await change(one, `${PEER_TWO} default-originate route-map ONLY21`);
    expect(await learnt(two)).toEqual(['2001:db8:21::/48', '::/0']);
    await change(one, 'redistribute static route-map ABSENT');
    expect(await learnt(two)).toEqual(['::/0']);
  });
});

describe('IPv4, on the way', () => {
  it('`set ip next-hop peer-address` keeps the session address, and an absent route map redistributes nothing', async () => {
    const process = (asn: number, ...lines: string[]): string[] => [`router bgp ${asn}`, 'address-family ipv4 unicast', ...lines, 'exit-address-family', 'exit'];
    const { lab, left, right } = await asaBesideAsa(
      { routing: ['route inside 172.20.0.0 255.255.0.0 192.168.1.10', 'route-map SELF permit 10', 'set ip next-hop peer-address', 'exit', ...process(65001, 'neighbor 10.0.0.2 remote-as 65002', 'neighbor 10.0.0.2 route-map SELF out', 'redistribute static')] },
      { routing: process(65002, 'neighbor 10.0.0.1 remote-as 65001') }, 130);
    expect(await learntRoutes(right, 'bgp')).toContain('172.20.0.0 255.255.0.0 [20/0] via 10.0.0.1');
    expect(await play(left, 'show running-config route-map')).toContain('\n set ip next-hop peer-address');
    await play(left, 'end', 'configure terminal', 'router bgp 65001', 'address-family ipv4', 'redistribute static route-map ABSENT', 'end');
    await lab.pass(130);
    expect(await learntRoutes(right, 'bgp')).toBe('');
  });
});

describe('IPv6 prefix lists and configuration', () => {
  it('shows the lists as the reference does', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('A', {}, 'ipv6 prefix-list test-ipv6-prefix permit 2001:db8:0:cd30::/64');
    expect(await play(fw, 'show ipv6 prefix-list')).toBe('ipv6 prefix-list test-ipv6-prefix: 1 entries\n   seq 5 permit 2001:db8:0:cd30::/64');
    expect(await play(fw, 'show ipv6 prefix-list summary')).toMatch(/^Prefix-list with the last deletion\/insertion: test-ipv6-prefix\nipv6 prefix-list test-ipv6-prefix:\n {3}count: 1, range entries: 0, sequences: 5 - 5, refcount: /);
    expect(await play(fw, 'show ipv6 prefix-list detail')).toContain('\n   seq 5 permit 2001:db8:0:cd30::/64 (hit count: 0, refcount: 1)');
    expect(await play(fw, 'show prefix-list')).toBe('');
    for (const line of ['ipv6 prefix-list detail permit ::/0', 'ipv6 prefix-list X permit 10.0.0.0/8', 'ipv6 prefix-list X permit 2001:db8::/32 le 32', 'ipv6 prefix-list X permit 2001:db8::/32 ge 129']) expect(await play(fw, line), line).toMatch(/Invalid input/);
    await play(fw, 'end', 'clear ipv6 prefix-list test-ipv6-prefix');
    expect(await play(fw, 'show running-config ipv6 prefix-list')).toBe('');
  });

  it('is written back, read again by a reopened topology, and undone', async () => {
    const lab = new AsaRoutingLab();
    const lines = [`  ${PEER_TWO} fall-over bfd`, `  ${PEER_TWO} prefix-list P in`, `  ${PEER_TWO} route-map M out`, `  ${PEER_TWO} default-originate route-map M`, '  network 2001:db8:1::/64 route-map M',
      '  aggregate-address 2001:db8::/32 as-set summary-only suppress-map M', '  redistribute static metric 5 route-map M'];
    const maps = ['ipv6 prefix-list P description both', 'ipv6 prefix-list P seq 5 permit 2001:db8::/32 ge 48 le 64', ' match ipv6 address prefix-list P', ' set ipv6 next-hop 2001:db8:f::9'];
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1', 'ipv6 address 2001:db8:f::1/64'] }, 'ipv6 prefix-list P description both', 'ipv6 prefix-list P permit 2001:DB8::/32 ge 48 le 64',
      'route-map M permit 10', 'match ipv6 address prefix-list P', 'set ipv6 next-hop 2001:db8:f::9', 'exit', ...ipv6BgpProcess(65001, '1.1.1.1', `${PEER_TWO} remote-as 65002`, ...lines.map((line) => line.trim())), 'end', 'write memory');
    for (const device of [fw, await reopenedFrom(fw)]) {
      const text = await play(device, 'show running-config');
      for (const line of [...maps, ...lines]) expect(text).toContain(`\n${line}\n`);
    }
    await play(fw, 'configure terminal', 'router bgp 65001', 'address-family ipv6', 'no aggregate-address 2001:db8::/32', `no ${PEER_TWO} route-map M out`, `no ${PEER_TWO} fall-over bfd`);
    const text = await play(fw, 'show running-config router');
    for (const gone of ['aggregate-address', 'route-map M out', 'fall-over']) expect(text).not.toContain(gone);
    for (const line of ['aggregate-address 10.0.0.0/8', 'aggregate-address 2001:db8::', 'no aggregate-address 2001:db8:5::/48', `${PEER_TWO} distribute-list P in`]) expect(await play(fw, line), line).toMatch(/Invalid input|Incomplete/);
  });
});
