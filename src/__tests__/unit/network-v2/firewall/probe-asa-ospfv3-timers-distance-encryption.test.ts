/*
 * What OSPFv3 on the ASA still refused: `distance`, `timers lsa arrival`, `timers pacing flood|lsa-group|retransmission`, `timers throttle lsa|spf`,
 * `ipv6 ospf encryption`, `ipv6 ospf database-filter all out`, `area ... virtual-link ... ttl-security hops`, `clear configure ipv6 router`.
 * On an IOS router `timers throttle lsa` and `timers pacing` were stored, rendered and did nothing.
 *
 * Authority: Cisco Secure Firewall ASA Series Command Reference (distance ospf (ipv6 router ospf), timers lsa arrival, timers pacing flood,
 * timers pacing lsa-group, timers pacing retransmission, timers throttle, ipv6 ospf encryption, ipv6 ospf database-filter all out,
 * area virtual-link (ipv6 router ospf)); the correction message is the one printed on the page of `timers throttle`.
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, expect, it } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import type { LSA, OSPFPacket } from '@/network/ospf/types';
import { AsaRoutingLab, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const REFUSED = /ERROR: %/;
const OUTSIDE = 'interface GigabitEthernet0/1';
const SHA_KEY = '123456789a123456789b123456789c123456789d';
const SETTLED = 70;

async function pair(first: readonly string[] = [], second: readonly string[] = [], onLink: readonly [readonly string[], readonly string[]] = [[], []]) {
  const lab = new AsaRoutingLab();
  const box = (name: string, at: number, process: readonly string[], link: readonly string[]) => lab.asa(name, {
    0: ['inside', `192.168.${at}.1`, `ipv6 address 2001:db8:${at}::1/64`], 1: ['outside', `10.0.0.${at}`, `ipv6 address 2001:db8:f::${at}/64`],
  }, 'ipv6 router ospf 1', `router-id ${at}.${at}.${at}.${at}`, ...process, 'exit', 'interface GigabitEthernet0/0', 'ipv6 ospf 1 area 0', OUTSIDE, 'ipv6 ospf 1 area 0', ...link, 'exit');
  const [one, two] = [await box('ONE', 1, first, onLink[0]), await box('TWO', 2, second, onLink[1])];
  lab.cable(one, 'GigabitEthernet0/1', two, 'GigabitEthernet0/1');
  lab.cable(await lab.host('PC1', '192.168.1.10', '192.168.1.1'), 'eth0', one, 'GigabitEthernet0/0');
  lab.cable(await lab.host('PC2', '192.168.2.10', '192.168.2.1'), 'eth0', two, 'GigabitEthernet0/0');
  await lab.pass(SETTLED);
  const onProcess = async (fw: AsaFirewall, ...lines: string[]): Promise<string> => play(fw, 'end', 'configure terminal', 'ipv6 router ospf 1', ...lines);
  return { lab, one, two, onProcess };
}

const routes = (fw: AsaFirewall): Promise<string> => play(fw, 'end', 'show ipv6 route ospf');
const engineOf = (fw: AsaFirewall) => fw.getRouting().getOspf6(1).getEngine()!;
const routerLsa = (fw: AsaFirewall, routerId: string): LSA => [...engineOf(fw).getLSDB().areas.get('0')!.values()].find((lsa) => lsa.lsType === 0x2001 && lsa.advertisingRouter === routerId)! as LSA;
const extraPrefix = (at: number): string[] => ['end', 'configure terminal', 'interface GigabitEthernet0/0', `ipv6 address 2001:db8:a${at}::1/64`];

describe('administrative distance', () => {
  it('witness: an intra-area route is installed at 110', async () => {
    const { one } = await pair();
    expect(await routes(one)).toMatch(/2001:db8:2::\/64 \[110\/20\]/);
  });

  it('applies to all the routes, then by type, and keeps the adjacencies', async () => {
    const { lab, one, two, onProcess } = await pair();
    const engine = engineOf(one);
    await onProcess(one, 'distance 90');
    expect(await routes(one)).toMatch(/2001:db8:2::\/64 \[90\/20\]/);
    await onProcess(one, 'distance ospf intra-area 150', 'distance ospf external 200');
    await play(two, 'end', 'configure terminal', 'ipv6 route inside 2001:db8:77::/48 2001:db8:2::10');
    await onProcess(two, 'redistribute static');
    await lab.pass(SETTLED);
    expect(await routes(one)).toMatch(/2001:db8:2::\/64 \[150\/20\]/);
    expect(await routes(one)).toMatch(/2001:db8:77::\/48 \[200\//);
    expect(engineOf(one)).toBe(engine);
    await play(one, 'end', 'configure terminal', 'ipv6 route inside 2001:db8:2::/64 2001:db8:1::10 140');
    expect(await play(one, 'show ipv6 route')).toMatch(/S +2001:db8:2::\/64 \[140\/0\]/);
    await onProcess(one, 'no distance');
    expect(await routes(one)).toMatch(/2001:db8:2::\/64 \[110\/20\]/);
    for (const line of ['distance 9', 'distance 255', 'distance ospf 100', 'distance ospf stub 100']) expect(await play(one, 'configure terminal', 'ipv6 router ospf 1', line), line).toMatch(/ERROR: %|Incomplete/);
  });
});

describe('timers', () => {
  it('the SPF throttle delays the calculation, and its values are corrected as the reference prints', async () => {
    const { lab, one, two, onProcess } = await pair();
    expect(await play(one, 'show ipv6 ospf')).toMatch(/ Initial SPF schedule delay 5000 msecs\n Minimum hold time between two consecutive SPFs 10000 msecs\n Maximum wait time between two consecutive SPFs 10000 msecs\n Minimum LSA interval 5 secs\n Minimum LSA arrival 1000 msecs/);
    expect(await onProcess(one, 'timers throttle spf 100 50 50')).toBe('% OSPFv3: Throttle timers corrected to: 100 100 100');
    expect(await play(one, 'timers throttle lsa 100 50 50')).toBe('% OSPFv3: Throttle timers corrected to: 100 100 100');
    expect(await play(one, 'show running-config ipv6 router')).toMatch(/\n timers throttle spf 100 100 100\n timers throttle lsa 100 100 100\n/);
    expect(await play(one, 'timers throttle spf 30000 30000 30000')).toBe('');
    await lab.pass(40);
    await play(two, ...extraPrefix(2));
    await lab.pass(20);
    expect(await routes(one)).not.toContain('2001:db8:a2::');
    await lab.pass(15);
    expect(await routes(one)).toContain('2001:db8:a2::');
  });

  it('the LSA throttle delays the origination, then spaces the next ones', async () => {
    const { lab, one, two, onProcess } = await pair();
    await onProcess(two, 'timers throttle lsa 15000 20000 40000');
    await lab.pass(100);
    await play(two, ...extraPrefix(2));
    await lab.pass(10);
    expect(await routes(one)).not.toContain('2001:db8:a2::');
    await lab.pass(15);
    expect(await routes(one)).toContain('2001:db8:a2::');
    await play(two, ...extraPrefix(3));
    await lab.pass(5);
    expect(await routes(one)).not.toContain('2001:db8:a3::');
    await lab.pass(30);
    expect(await routes(one)).toContain('2001:db8:a3::');
  });

  it('`timers lsa arrival` drops an instance that comes too early', async () => {
    const { lab, one, two, onProcess } = await pair();
    await onProcess(one, 'timers lsa arrival 60000');
    await onProcess(two, 'timers throttle lsa 0 1000 1000');
    await lab.pass(100);
    await play(two, ...extraPrefix(2));
    await lab.pass(8);
    await play(two, ...extraPrefix(3));
    await lab.pass(30);
    expect(await routes(one)).not.toContain('2001:db8:a3::');
    await lab.pass(50);
    expect(await routes(one)).toContain('2001:db8:a3::');
  });

  it('flooding is paced on the wire, and the refresh follows the group interval', async () => {
    const { lab, one, onProcess } = await pair();
    await onProcess(one, 'timers pacing flood 100', 'timers pacing lsa-group 300', 'end');
    const sent: number[] = [];
    one.getBus().subscribe('ospf.packet.outgoing', ({ payload }) => {
      if ((payload.packet as OSPFPacket).packetType === 4) sent.push(lab.clock.now());
    });
    engineOf(one).refloodSelfOriginatedLSAs();
    lab.clock.advance(1000);
    expect(sent.length).toBeGreaterThan(2);
    expect(sent.slice(1).map((at, index) => at - sent[index])).toEqual(sent.slice(1).map(() => 100));
    const before = routerLsa(one, '1.1.1.1').lsSequenceNumber;
    await lab.pass(1500);
    const age = routerLsa(one, '1.1.1.1').lsAge;
    await lab.pass(1802 - age);
    const held = routerLsa(one, '1.1.1.1');
    expect(held.lsSequenceNumber === before || held.lsAge < 300).toBe(true);
    await lab.pass(300);
    expect(routerLsa(one, '1.1.1.1').lsSequenceNumber).toBe(before + 1);
  });

  it('OSPFv2 takes the same throttles and its own group interval', async () => {
    const lab = new AsaRoutingLab();
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1'] }, 'router ospf 1', 'network 10.0.0.0 255.255.255.0 area 0', 'timers spf 7 14', 'timers throttle spf 100 200 50', 'timers throttle lsa 10 4000 5000', 'timers lsa-group-pacing 60');
    const engine = fw.getRouting().ospfProcess(1).getEngine()!;
    expect(engine.getThrottleSPFConfig()).toEqual({ initial: 100, hold: 200, max: 200 });
    expect(engine.getLsaPacing()).toMatchObject({ lsaGroupSec: 60, throttle: { initial: 10, hold: 4000, max: 5000 } });
    expect(await play(fw, 'show running-config router')).toMatch(/\n timers throttle spf 100 200 200\n timers throttle lsa 10 4000 5000\n timers lsa-group-pacing 60\n/);
    expect(await play(fw, 'show ospf')).toContain('Minimum LSA interval 4 secs');
    await play(fw, 'configure terminal', 'router ospf 1', 'timers spf 7 14', 'no timers throttle lsa');
    expect(await play(fw, 'show running-config router')).not.toContain('throttle');
    expect(engine.getThrottleSPFConfig()).toEqual({ initial: 7000, hold: 14000, max: 14000 });
  });

  it('an IOS router applies its own LSA throttle', async () => {
    const lab = new AsaRoutingLab();
    const router = await lab.router('R1', { 'GigabitEthernet0/0': '10.0.0.1' }, 'router ospf 1', 'network 10.0.0.0 0.0.0.255 area 0', 'timers throttle lsa 200 700 9000', 'timers pacing flood 40', 'timers pacing retransmission 80');
    expect(router._getOSPFEngineInternal()!.getLsaPacing()).toMatchObject({ floodMs: 40, retransmissionMs: 80, throttle: { initial: 200, hold: 700, max: 9000 } });
  });
});

describe('encryption', () => {
  const link = (words: string): string[] => [`ipv6 ospf encryption ipsec spi 1001 esp ${words}`];

  it.each([
    ['null', `null sha1 ${SHA_KEY}`], ['3des', `3des ${'ab'.repeat(24)} md5 ${'cd'.repeat(16)}`], ['aes', `aes-cdc ${'0f'.repeat(16)} sha1 0 ${SHA_KEY}`],
  ])('two neighbours that share the keys become adjacent under ESP (%s)', async (_name, words) => {
    const { one, two, lab } = await pair([], [], [link(words), link(words)]);
    expect(await routes(one)).toContain('2001:db8:2::');
    expect(await play(one, 'show ipv6 ospf neighbor')).toContain('2.2.2.2');
    await play(two, 'configure terminal', OUTSIDE, 'no ipv6 ospf encryption ipsec spi 1001 esp null');
    await lab.pass(SETTLED);
    expect(await routes(one)).not.toContain('2001:db8:2::');
  });

  it('a different key or a missing one keeps the neighbours apart', async () => {
    const other = await pair([], [], [link(`null sha1 ${SHA_KEY}`), link(`null sha1 ${SHA_KEY.replace('1', '2')}`)]);
    expect(await play(other.one, 'show ipv6 ospf neighbor')).not.toContain('2.2.2.2');
    const missing = await pair([], [], [link(`null sha1 ${SHA_KEY}`), ['ipv6 ospf encryption null']]);
    expect(await play(missing.one, 'show ipv6 ospf neighbor')).not.toContain('2.2.2.2');
    expect(await play(missing.one, 'show ipv6 ospf interface outside')).toContain('NULL Encryption SHA-1 Auth, SPI 1001');
  });
});

describe('the remaining settings', () => {
  it('`database-filter all out` keeps the LSAs of the box to itself', async () => {
    const { one, two } = await pair([], [], [['ipv6 ospf database-filter all out'], []]);
    expect(await routes(one)).toContain('2001:db8:2::');
    expect(await routes(two)).not.toContain('2001:db8:1::');
  });

  it('is written back, read again by a reopened topology, refused when wrong, and cleared', async () => {
    const lab = new AsaRoutingLab();
    const router = [' area 1 virtual-link 9.9.9.9 ttl-security hops 3', ' distance 120', ' distance ospf external 200', ' timers lsa arrival 2000', ' timers pacing flood 20', ' timers pacing lsa-group 300', ' timers pacing retransmission 55', ' timers throttle spf 6000 12000 14000'];
    const own = [' ipv6 ospf database-filter all out', ` ipv6 ospf encryption ipsec spi 256 esp des 0123456789abcdef md5 ${'ab'.repeat(16)}`];
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1', ...own.map((line) => line.trim())] }, 'ipv6 router ospf 1', ...router.map((line) => line.trim()), 'end', 'write memory');
    for (const device of [fw, await reopenedFrom(fw)]) {
      const text = await play(device, 'show running-config');
      for (const line of [...router, ...own]) expect(text).toContain(`\n${line}\n`);
    }
    await play(fw, 'configure terminal', OUTSIDE);
    for (const line of [`ipv6 ospf encryption ipsec spi 255 esp null sha1 ${SHA_KEY}`, 'ipv6 ospf encryption ipsec spi 256 esp null sha1 1234', `ipv6 ospf encryption ipsec spi 256 esp blowfish 00 sha1 ${SHA_KEY}`]) expect(await play(fw, line), line).toMatch(REFUSED);
    await play(fw, 'exit', 'ipv6 router ospf 1', 'no timers throttle spf', 'no timers pacing flood', 'no distance');
    for (const line of ['timers pacing flood 200', 'timers throttle spf 1 2', 'area 1 virtual-link 9.9.9.9 ttl-security hops 255']) expect(await play(fw, line), line).toMatch(/ERROR: %|Incomplete/);
    expect(await play(fw, 'show running-config ipv6 router')).not.toMatch(/throttle|pacing flood|distance/);
    await play(fw, 'end', 'configure terminal', 'clear configure ipv6 router');
    expect(await play(fw, 'show running-config')).not.toContain('ipv6 router ospf');
  });
});
