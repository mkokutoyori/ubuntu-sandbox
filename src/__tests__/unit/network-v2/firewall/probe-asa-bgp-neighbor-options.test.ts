/*
 * The options of a BGP neighbor that the ASA still refused: `local-as`, `advertise-map`, `advertisement-interval`, `disable-connected-check`,
 * `ttl-security hops`, `transport connection-mode|path-mtu-discovery`, `version`, `ha-mode graceful-restart`, and `bgp graceful-restart`.
 *
 * Authority: Cisco Secure Firewall ASA Series Command Reference (neighbor local-as, neighbor advertise-map, neighbor advertisement-interval,
 * neighbor disable-connected-check, neighbor ttl-security, neighbor transport, neighbor version, neighbor ha-mode graceful-restart,
 * bgp graceful-restart, show bgp neighbors), RFC 4271 (OPEN, AS_PATH), RFC 4724 (graceful restart), RFC 5082 (TTL security).
 * `neighbor update-source` stays refused: the reference dates it from 9.18(2).
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, expect, it } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import type { Cable } from '@/network/hardware/Cable';
import type { IPv4Packet } from '@/network/core/types';
import { AsaRoutingLab, asaBesideAsa, asaBesideRouter, ipv6BgpPair, ipv6BgpProcess, learntRoutes, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const SETTLED = 130;
const REFUSED = /ERROR: %|Incomplete/;
const process = (asn: number, ...lines: string[]): string[] => [`router bgp ${asn}`, 'address-family ipv4 unicast', ...lines, 'exit-address-family', 'exit'];
const STATIC = ['route inside 172.20.0.0 255.255.0.0 192.168.1.10', 'route inside 172.21.0.0 255.255.0.0 192.168.1.10'];
const PEER_TWO = 'neighbor 10.0.0.2';
const PEER_ONE = 'neighbor 10.0.0.1';
const pair = (left: readonly string[], right: readonly string[]) => asaBesideAsa({ routing: left }, { routing: right }, SETTLED);
const pathOf = async (fw: AsaFirewall, prefix: string): Promise<string | undefined> => /\n {2}(\S[^\n]*)\n {4}\S+ from /.exec(await play(fw, `show bgp ${prefix}`))?.[1]?.replace(/,.*/, '');
const learntBy = (fw: AsaFirewall): Promise<string> => learntRoutes(fw, 'bgp');

const typed = async (lab: AsaRoutingLab, fw: AsaFirewall, asn: number, ...lines: string[]): Promise<void> => {
  await play(fw, 'end', 'configure terminal', `router bgp ${asn}`, 'address-family ipv4', ...lines, 'end');
  await lab.pass(SETTLED);
};

describe('local-as', () => {
  it('witness: the neighbor sees the system of the process', async () => {
    const { right } = await pair([...STATIC, ...process(100, `${PEER_TWO} remote-as 200`, 'redistribute static')], process(200, `${PEER_ONE} remote-as 100`));
    expect(await pathOf(right, '172.20.0.0')).toBe('100');
  });

  it('presents another system, prepends it both ways, and stops with no-prepend and replace-as', async () => {
    const { lab, left, right } = await pair([...STATIC, ...process(100, `${PEER_TWO} remote-as 200`, `${PEER_TWO} local-as 300`, 'redistribute static')],
      process(200, `${PEER_ONE} remote-as 300`, 'network 192.168.2.0'));
    expect(await pathOf(right, '172.20.0.0')).toBe('300 100');
    expect(await pathOf(left, '192.168.2.0')).toBe('300 200');
    expect(await play(left, 'show bgp neighbors 10.0.0.2')).toMatch(/^BGP neighbor is 10\.0\.0\.2, remote AS 200, local AS 300, external link\n/);
    await typed(lab, left, 100, `${PEER_TWO} local-as 300 no-prepend`);
    expect(await pathOf(right, '172.20.0.0')).toBe('300 100');
    expect(await pathOf(left, '192.168.2.0')).toBe('200');
    await typed(lab, left, 100, `${PEER_TWO} local-as 300 no-prepend replace-as`);
    expect(await pathOf(right, '172.20.0.0')).toBe('300');
  });

  it('dual-as answers a neighbor that expects either system', async () => {
    for (const expected of [300, 100]) {
      const { right } = await pair([...STATIC, ...process(100, `${PEER_TWO} remote-as 200`, `${PEER_TWO} local-as 300 no-prepend replace-as dual-as`, 'redistribute static')], process(200, `${PEER_ONE} remote-as ${expected}`));
      expect(await pathOf(right, '172.20.0.0'), String(expected)).toBe(String(expected));
    }
  });
});

describe('what is advertised, and when', () => {
  it('advertise-map follows a prefix of the table', async () => {
    const lists = ['prefix-list P20 permit 172.20.0.0/16', 'prefix-list P21 permit 172.21.0.0/16', 'route-map GIVEN permit 10', 'match ip address prefix-list P20', 'route-map WATCHED permit 10', 'match ip address prefix-list P21', 'exit'];
    const { lab, left, right } = await pair([...STATIC, ...lists, ...process(65001, `${PEER_TWO} remote-as 65002`, 'redistribute static', `${PEER_TWO} advertise-map GIVEN exist-map WATCHED`)], process(65002, `${PEER_ONE} remote-as 65001`));
    expect(await learntBy(right)).toMatch(/172\.20\.0\.0[^]*172\.21\.0\.0/);
    await play(left, 'end', 'configure terminal', 'no route inside 172.21.0.0 255.255.0.0 192.168.1.10');
    await lab.pass(SETTLED);
    expect(await learntBy(right)).toBe('');
    await typed(lab, left, 65001, `${PEER_TWO} advertise-map GIVEN non-exist-map WATCHED`);
    expect(await learntBy(right)).toContain('172.20.0.0');
  });

  it('does the same for IPv6', async () => {
    const lists = ['ipv6 prefix-list P20 permit 2001:db8:20::/48', 'ipv6 prefix-list P21 permit 2001:db8:21::/48', 'route-map GIVEN permit 10', 'match ipv6 address prefix-list P20', 'route-map WATCHED permit 10', 'match ipv6 address prefix-list P21', 'exit'];
    const peer = 'neighbor 2001:db8:f::2';
    const { two } = await ipv6BgpPair([...lists, ...ipv6BgpProcess(65001, '1.1.1.1', `${peer} remote-as 65002`, 'redistribute static', `${peer} advertise-map GIVEN non-exist-map WATCHED`, `${peer} local-as 300`)],
      ipv6BgpProcess(65002, '2.2.2.2', 'neighbor 2001:db8:f::1 remote-as 300'));
    const table = await play(two, 'show bgp ipv6 unicast');
    expect(table).toContain('2001:db8:21::/48');
    expect(table).toContain('300 65001 ?');
    expect(table).not.toContain('2001:db8:20::/48');
  });

  it('advertisement-interval spaces the updates', async () => {
    const { lab, left, right } = await pair([...STATIC, ...process(65001, `${PEER_TWO} remote-as 65002`, 'redistribute static', `${PEER_TWO} advertisement-interval 100`)], process(65002, `${PEER_ONE} remote-as 65001`));
    const add = async (net: number): Promise<void> => { await play(left, 'end', 'configure terminal', `route inside 172.${net}.0.0 255.255.0.0 192.168.1.10`); await lab.pass(10); };
    await lab.pass(100);
    await add(22);
    expect(await learntBy(right)).toContain('172.22.0.0');
    await add(23);
    expect(await learntBy(right)).not.toContain('172.23.0.0');
    await lab.pass(100);
    expect(await learntBy(right)).toContain('172.23.0.0');
    expect(await play(left, 'show bgp neighbors 10.0.0.2')).toContain('  Default minimum time between advertisement runs is 100 seconds');
    expect(await play(right, 'show bgp neighbors 10.0.0.1')).toContain('  Default minimum time between advertisement runs is 30 seconds');
  });
});

describe('the TCP session', () => {
  it('ttl-security drops the segments of a neighbor that does not send 255', async () => {
    const secured = (asn: number, peer: string, remote: number, ...more: string[]) => process(asn, `${peer} remote-as ${remote}`, ...more, 'redistribute static');
    const alone = await pair([...STATIC, ...secured(65001, PEER_TWO, 65002, `${PEER_TWO} ttl-security hops 1`)], secured(65002, PEER_ONE, 65001));
    expect(await learntBy(alone.right)).toBe('');
    await typed(alone.lab, alone.right, 65002, `${PEER_ONE} ttl-security hops 2`);
    await alone.lab.pass(SETTLED);
    expect(await learntBy(alone.right)).toContain('172.20.0.0');
    expect(await play(alone.right, 'show bgp neighbors 10.0.0.1')).toContain('\nExternal BGP neighbor may be up to 2 hops away.');
  });

  it('two passive neighbors never meet, one active side is enough', async () => {
    const { lab, left, right } = await pair([...STATIC, ...process(65001, `${PEER_TWO} remote-as 65002`, `${PEER_TWO} transport connection-mode passive`, 'redistribute static')],
      process(65002, `${PEER_ONE} remote-as 65001`, `${PEER_ONE} transport connection-mode passive`));
    expect(await learntBy(right)).toBe('');
    await typed(lab, right, 65002, `${PEER_ONE} transport connection-mode active`);
    expect(await learntBy(right)).toContain('172.20.0.0');
    await typed(lab, left, 65001, `${PEER_TWO} transport connection-mode active`);
    expect(await learntBy(right)).toBe('');
  });

  it('path-mtu-discovery decides the DF bit of the segments', async () => {
    const { lab, fw, wan } = await asaBesideRouter(process(65001, `${PEER_TWO} remote-as 65002`), ['router bgp 65002', `${PEER_ONE} remote-as 65001`], [], SETTLED);
    const flagged = async (cable: Cable): Promise<boolean[]> => {
      const seen: boolean[] = [];
      const transmit = cable.transmit.bind(cable);
      cable.transmit = ((frame, from) => {
        const packet = frame.payload as IPv4Packet;
        if (packet?.type === 'ipv4' && packet.protocol === 6 && packet.sourceIP.toString() === '10.0.0.1') seen.push((packet.flags & 0b010) !== 0);
        return transmit(frame, from);
      }) as typeof cable.transmit;
      await lab.pass(SETTLED);
      cable.transmit = transmit;
      return [...new Set(seen)];
    };
    expect(await flagged(wan)).toEqual([true]);
    await typed(lab, fw, 65001, `${PEER_TWO} transport path-mtu-discovery disable`);
    expect(await flagged(wan)).toEqual([false]);
    expect(await play(fw, 'show bgp neighbors 10.0.0.2')).toContain('  Transport(tcp) path-mtu-discovery is disabled');
  });

  it('disable-connected-check reaches the loopback of a neighbor one hop away', async () => {
    const peer = 'neighbor 172.31.0.1';
    const { lab, fw } = await asaBesideRouter(['route outside 172.31.0.0 255.255.0.0 10.0.0.2', ...process(65001, `${peer} remote-as 65002`, `${peer} ebgp-multihop 1`)],
      ['interface Loopback1', 'ip address 172.31.0.1 255.255.255.0', 'exit', 'router bgp 65002', `${PEER_ONE} remote-as 65001`, `${PEER_ONE} update-source Loopback1`, 'network 172.16.0.0 mask 255.255.255.0'], [], SETTLED);
    expect(await learntBy(fw)).toBe('');
    await typed(lab, fw, 65001, `${peer} disable-connected-check`);
    expect(await learntBy(fw)).toContain('172.16.0.0');
  });
});

describe('graceful restart', () => {
  const lab = async (one: readonly string[], two: readonly string[]) => {
    const built = await pair(process(65001, `${PEER_TWO} remote-as 65002`, `${PEER_TWO} timers 10 30`, ...one), process(65002, `${PEER_ONE} remote-as 65001`, `${PEER_ONE} timers 10 30`, ...two, 'network 192.168.2.0'));
    expect(await learntBy(built.left)).toContain('192.168.2.0');
    built.right.powerOff();
    await built.lab.pass(60);
    return built;
  };

  it('keeps the routes of a neighbor that went silent, only when both sides announced it', async () => {
    const capable = `ha-mode graceful-restart`;
    const kept = await lab([`${PEER_TWO} ${capable}`], [`${PEER_ONE} ${capable}`]);
    expect(await learntBy(kept.left)).toContain('192.168.2.0');
    await kept.lab.pass(120);
    expect(await learntBy(kept.left)).toBe('');
    expect(await learntBy((await lab([`${PEER_TWO} ${capable}`], [`${PEER_ONE} ${capable} disable`])).left)).toBe('');
    expect(await learntBy((await lab([], [])).left)).toBe('');
  });
});

describe('the configuration', () => {
  it('is written back, read again by a reopened topology, and undone', async () => {
    const built = new AsaRoutingLab();
    const lines = ['local-as 300 no-prepend replace-as dual-as', 'advertise-map A exist-map B check-all-paths', 'advertisement-interval 10', 'disable-connected-check', 'ttl-security hops 2', 'transport connection-mode passive', 'transport path-mtu-discovery disable', 'version 4', 'ha-mode graceful-restart disable'].map((line) => `  ${PEER_TWO} ${line}`);
    const global = [' bgp graceful-restart', ' bgp graceful-restart restart-time 60', ' bgp graceful-restart stalepath-time 90'];
    const fw = await built.asa('A', { 1: ['outside', '10.0.0.1'] }, 'router bgp 65001', ...global.map((line) => line.trim()), ...process(65001, `${PEER_TWO} remote-as 65002`, ...lines.map((line) => line.trim())), 'end', 'write memory');
    for (const device of [fw, await reopenedFrom(fw)]) {
      const text = await play(device, 'show running-config router');
      for (const line of [...global, ...lines]) expect(text).toContain(`\n${line}\n`);
    }
    await play(fw, 'configure terminal', 'router bgp 65001', 'address-family ipv4');
    for (const line of ['local-as 65001', 'local-as 65002', 'local-as 300 replace-as', 'ebgp-multihop 4', 'ttl-security hops 255', 'advertisement-interval 601', 'version 3', 'update-source outside', 'transport connection-mode both'])
      expect(await play(fw, `${PEER_TWO} ${line}`), line).toMatch(REFUSED);
    await play(fw, ...lines.map((line) => `no ${line.trim()}`), 'exit', 'no bgp graceful-restart');
    expect(await play(fw, 'show running-config router')).not.toMatch(/local-as|advertise|disable-connected|ttl-security|transport|version|graceful/);
    await play(fw, 'address-family ipv4', 'neighbor 10.0.0.3 remote-as 65001');
    for (const line of ['ttl-security hops 1', 'local-as 300']) expect(await play(fw, `neighbor 10.0.0.3 ${line}`), line).toMatch(REFUSED);
  });
});
