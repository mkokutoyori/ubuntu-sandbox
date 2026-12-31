/*
 * The IPv6 address family of BGP on the Cisco ASA, refused until now:
 * `address-family ipv6`, its neighbors, `network`, `redistribute`, the views
 * `show bgp ipv6 unicast ...` and `clear bgp * ipv6 unicast`.
 *
 * Authorities: Cisco Secure Firewall ASA Series Command Reference (address-family
 * ipv6, neighbor ..., show bgp ipv6, clear bgp), RFC 4760 (MP_REACH_NLRI and
 * MP_UNREACH_NLRI) and RFC 2545 (global then link-local next hop).
 * The prefix and next hop of the wire case are those of RFC 3849.
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, it, expect } from 'vitest';
import { BgpStreamDecoder, encodeBgpMessage } from '@/network/bgp/BgpWire';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaRoutingLab, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const SETTLED = 130;
const HOLD_TIME = 180;
const family = (asn: number, id: string, ...lines: string[]): string[] => [`router bgp ${asn}`, `bgp router-id ${id}`, 'address-family ipv6 unicast', ...lines, 'exit-address-family', 'exit'];
const STATIC = ['ipv6 route inside 2001:db8:20::/48 2001:db8:1::10', 'ipv6 route inside 2001:db8:21::/48 2001:db8:1::10'];
const routes = (fw: AsaFirewall): Promise<string> => play(fw, 'end', 'show ipv6 route bgp');

async function pair(left: readonly string[], right: readonly string[], asns: readonly [number, number] = [65001, 65002]) {
  const lab = new AsaRoutingLab();
  const box = (name: string, inside: number, host: number, ...lines: string[]) => lab.asa(name, {
    0: ['inside', `192.168.${inside}.1`, `ipv6 address 2001:db8:${inside}::1/64`], 1: ['outside', `10.0.0.${host}`, `ipv6 address 2001:db8:f::${host}/64`],
  }, ...lines);
  const one = await box('ONE', 1, 1, ...STATIC, ...left);
  const two = await box('TWO', 2, 2, ...right);
  lab.cable(one, 'GigabitEthernet0/1', two, 'GigabitEthernet0/1');
  lab.cable(await lab.host('PC1', '192.168.1.10', '192.168.1.1'), 'eth0', one, 'GigabitEthernet0/0');
  lab.cable(await lab.host('PC2', '192.168.2.10', '192.168.2.1'), 'eth0', two, 'GigabitEthernet0/0');
  await lab.pass(SETTLED);
  const change = async (fw: AsaFirewall, ...lines: string[]): Promise<void> => {
    await play(fw, 'end', 'configure terminal', `router bgp ${fw === one ? asns[0] : asns[1]}`, 'address-family ipv6', ...lines, 'end');
    await lab.pass(SETTLED);
  };
  return { lab, one, two, change };
}

const LEFT = family(65001, '1.1.1.1', 'neighbor 2001:db8:f::2 remote-as 65002', 'network 2001:db8:1::/64', 'redistribute static metric 7');
const RIGHT = family(65002, '2.2.2.2', 'neighbor 2001:DB8:F::1 remote-as 65001', 'network 2001:db8:2::/64');

describe('IPv6 routes over a BGP session', () => {
  it('witness: without BGP no route is learnt', async () => {
    const { two } = await pair([], []);
    expect(await play(two, 'show ipv6 route')).not.toMatch(/2001:db8:(1|20)::/);
  });

  it('writes the attribute of RFC 4760 and reads it back', () => {
    const attributes = { origin: 'igp' as const, asPath: [65001], nextHop: '2001:db8:f::1' };
    const bytes = encodeBgpMessage({ type: 'bgp', message: 'update', withdrawn: [], announced: [], ipv6Reach: { linkLocalNextHop: 'fe80::1', nlri: [{ network: '2001:db8:20::', prefixLength: 48 }], attributes } });
    const hex = Buffer.from(bytes).toString('hex');
    expect(hex).toContain(`800e2c${'000201'}20${'20010db8000f00000000000000000001'}${'fe800000000000000000000000000001'}00${'30'}20010db80020`);
    const [message] = new BgpStreamDecoder().push(bytes);
    expect(message).toMatchObject({ announced: [], ipv6Reach: { linkLocalNextHop: 'fe80::1', nlri: [{ network: '2001:db8:20::', prefixLength: 48 }], attributes } });
  });

  it('two firewalls exchange their networks and their static routes', async () => {
    const { one, two, change } = await pair(LEFT, RIGHT);
    expect(await routes(two)).toMatch(/\nB {3}2001:db8:1::\/64 \[20\/0\]\n {5}via fe80::[0-9a-f:]+, outside\n/);
    expect(await routes(two)).toMatch(/\nB {3}2001:db8:20::\/48 \[20\/7\]/);
    expect(await routes(one)).toContain('2001:db8:2::/64');
    await play(one, 'configure terminal', 'no ipv6 route inside 2001:db8:20::/48 2001:db8:1::10');
    await change(one, 'neighbor 2001:db8:f::2 activate');
    expect(await routes(two)).not.toContain('2001:db8:20::');
    expect(await routes(two)).toContain('2001:db8:21::');
    await change(two, 'neighbor 2001:db8:f::1 shutdown');
    expect(await routes(one)).not.toContain('2001:db8:2::/64');
    await change(two, 'no neighbor 2001:db8:f::1 shutdown', 'neighbor 2001:db8:f::1 maximum-prefix 1');
    expect(await routes(two)).not.toMatch(/\nB /);
  });

  it('obeys the settings of the neighbor: password, filter-list, default-originate', async () => {
    const { lab, one, two, change } = await pair(LEFT, RIGHT);
    await change(one, 'neighbor 2001:db8:f::2 password s3cret');
    await lab.pass(HOLD_TIME);
    expect(await routes(two)).not.toMatch(/\nB /);
    await change(two, 'neighbor 2001:db8:f::1 password s3cret');
    expect(await routes(two)).toContain('2001:db8:1::/64');
    await play(two, 'configure terminal', 'as-path access-list NOONE permit ^999$');
    await change(two, 'neighbor 2001:db8:f::1 filter-list NOONE in');
    expect(await routes(two)).not.toMatch(/\nB /);
    await change(two, 'no neighbor 2001:db8:f::1 filter-list NOONE in');
    await change(one, 'neighbor 2001:db8:f::2 default-originate');
    expect(await routes(two)).toMatch(/\nB {3}::\/0 \[20\/0\]/);
  });

  it('keeps the external next hop inside a system unless next-hop-self is typed', async () => {
    const same = [65001, 65001] as const;
    const { two } = await pair(family(65001, '1.1.1.1', 'neighbor 2001:db8:f::2 remote-as 65001', 'network 2001:db8:1::/64'), family(65001, '2.2.2.2', 'neighbor 2001:db8:f::1 remote-as 65001'), same);
    expect(await routes(two)).toMatch(/2001:db8:1::\/64 \[200\/0\]/);
  });
});

describe('views, clearing and configuration', () => {
  it('shows the table, one prefix, the summary and the neighbors, and clears', async () => {
    const { lab, one, two } = await pair(LEFT, RIGHT);
    const table = await play(two, 'show bgp ipv6 unicast');
    expect(table).toMatch(/^BGP table version is \d+, local router ID is 2\.2\.2\.2\n/);
    expect(table).toContain('\n*> 2001:db8:1::/64  2001:db8:f::1');
    expect(table).toMatch(/ 0 65001 i$/m);
    expect(await play(two, 'show bgp ipv6 unicast 2001:db8:20::/48')).toMatch(/^BGP routing table entry for 2001:db8:20::\/48, version \d+\n[^]*2001:db8:f::1 from 2001:db8:f::1 \(1\.1\.1\.1\)\n {6}Origin incomplete, metric 7/);
    expect(await play(one, 'show bgp ipv6 unicast summary')).toMatch(/\n2001:db8:f::2 {3}4 +65002 .* 1 *$/);
    expect(await play(one, 'show bgp summary')).not.toContain('2001:db8');
    expect(await play(one, 'show bgp ipv6 unicast neighbors 2001:db8:f::2')).toContain('Address family IPv6 Unicast: advertised and received');
    expect(await play(one, 'show bgp ipv6 unicast neighbors 2001:db8:f::2 advertised-routes')).toContain('2001:db8:20::/48');
    expect(await play(one, 'show bgp ipv6 unicast neighbors 2001:db8:f::2 routes')).not.toContain('2001:db8:20::/48');
    await play(one, 'clear bgp * ipv4 unicast');
    expect(await play(one, 'clear bgp * ipv6 unicast 2001:db8:f::2 soft')).toBe('');
    expect(await play(one, 'clear bgp * ipv6')).toContain('Incomplete');
    expect(await routes(one)).toContain('2001:db8:2::/64');
    await play(one, 'clear bgp * ipv6 unicast');
    expect(await routes(one)).not.toContain('2001:db8:2::/64');
    await lab.pass(SETTLED);
    expect(await routes(one)).toContain('2001:db8:2::/64');
  });

  it('is written back, read again by a reopened topology, and undone', async () => {
    const lab = new AsaRoutingLab();
    const lines = ['  neighbor 2001:db8:f::2 remote-as 65002', '  neighbor 2001:db8:f::2 ebgp-multihop 4', '  neighbor 2001:db8:f::2 default-originate', '  network 2001:db8:1::/64', '  redistribute ospf 1 match internal metric 5'];
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1', 'ipv6 address 2001:db8:f::1/64'] }, ...family(65001, '1.1.1.1', ...lines.map((line) => line.trim())), 'end', 'write memory');
    for (const device of [fw, await reopenedFrom(fw)]) {
      const text = await play(device, 'show running-config router');
      for (const line of [' address-family ipv6 unicast', ...lines]) expect(text).toContain(`\n${line}\n`);
    }
    await play(fw, 'configure terminal', 'router bgp 65001', 'address-family ipv6');
    expect(fw.getPrompt()).toBe('A(config-router-af)#');
    for (const line of ['neighbor 10.0.0.2 remote-as 65002', 'neighbor fe80::1 remote-as 65002', 'network 10.0.0.0', 'no network 2001:db8:9::/64', 'neighbor 2001:db8:f::9 activate']) expect(await play(fw, line), line).toMatch(/Invalid input|Incomplete/);
    await play(fw, 'exit', 'no address-family ipv6');
    expect(await play(fw, 'show running-config router')).not.toContain('2001:db8');
  });
});
