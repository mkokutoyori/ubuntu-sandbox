/*
 * What `router eigrp` of the Cisco ASA refused until now: `eigrp stub`,
 * `neighbor`, `distribute-list`, an access list in `default-information`,
 * `summary-address eigrp`, `eigrp log-neighbor-warnings`, `show eigrp neighbors
 * detail|static`, `show eigrp topology` of a network and `show eigrp traffic`.
 * The shared engine only announced the stub flag: a stub router went on sending
 * every route, on the IOS routers as well.
 *
 * Authority: Cisco Secure Firewall ASA Series Command Reference (the pages of
 * these commands). `offset-list` has no page there and stays refused.
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, it, expect } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { AsaRoutingLab, asaBesideAsa, learntRoutes, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const STATIC = ['route inside 172.20.1.0 255.255.255.0 192.168.1.10', 'route inside 172.20.2.0 255.255.255.0 192.168.1.10'];
const ACLS = ['access-list ONE standard permit 172.20.1.0 255.255.255.0', 'access-list REST standard deny 172.20.1.0 255.255.255.0', 'access-list REST standard permit any4'];
const learnt = (fw: AsaFirewall): Promise<string> => learntRoutes(fw, 'eigrp');

async function pair(left: readonly string[] = [], right: readonly string[] = [], outside: readonly string[] = []) {
  const process = (inside: string, extra: readonly string[]) => ['router eigrp 100', 'no auto-summary', 'network 10.0.0.0 255.255.255.0', `network ${inside} 255.255.255.0`, ...extra, 'exit'];
  const site = await asaBesideAsa(
    { routing: [...STATIC, ...ACLS, ...process('192.168.1.0', ['redistribute static metric 1000 10 255 1 1500', ...left])], outside }, { routing: [...ACLS, ...process('192.168.2.0', right)] });
  const change = async (fw: AsaFirewall, ...lines: string[]): Promise<void> => { await play(fw, 'end', 'configure terminal', 'router eigrp 100', ...lines, 'end'); await site.lab.pass(20); };
  return { ...site, change };
}

describe('ASA EIGRP decides on what it sends and accepts', () => {
  it('witness: every route goes out without a filter', async () => {
    const { right } = await pair();
    expect(await learnt(right)).toMatch(/192\.168\.1\.0[^]*172\.20\.1\.0[^]*172\.20\.2\.0/);
  });

  it('distribute-list, out by source and by interface, and in', async () => {
    const { left, right, change } = await pair(['distribute-list REST out']);
    expect(await learnt(right)).not.toContain('172.20.1.0');
    expect(await learnt(right)).toContain('172.20.2.0');
    await change(left, 'no distribute-list REST out', 'distribute-list ONE out interface outside static');
    expect(await learnt(right)).toMatch(/192\.168\.1\.0[^]*172\.20\.1\.0/);
    expect(await learnt(right)).not.toContain('172.20.2.0');
    await change(left, 'no distribute-list ONE out interface outside static', 'distribute-list ONE out interface inside');
    expect(await learnt(right)).toContain('172.20.2.0');
    await change(right, 'distribute-list ONE in');
    expect(await learnt(right)).toContain('172.20.1.0');
    expect(await learnt(right)).not.toMatch(/172\.20\.2\.0|192\.168\.1\.0/);
  });

  it('a stub sends the kinds of routes it names, and nothing with receive-only', async () => {
    const { left, right, change } = await pair(['eigrp stub connected']);
    expect(await learnt(right)).toContain('192.168.1.0');
    expect(await learnt(right)).not.toContain('172.20.');
    expect(await play(right, 'show eigrp neighbors detail')).toMatch(/^0 {3}10\.0\.0\.1 .* outside .* S\n {4}Version .*, Retrans: 0, Retries: 0$/m);
    await change(left, 'eigrp stub static');
    expect(await learnt(right)).toContain('172.20.1.0');
    expect(await learnt(right)).not.toContain('192.168.1.0');
    await change(left, 'eigrp stub receive-only');
    expect(await learnt(right)).toBe('');
    expect(await learnt(left)).toContain('192.168.2.0');
    await change(left, 'eigrp stub');
    expect(await learnt(right)).toMatch(/192\.168\.1\.0[^]*172\.20\.1\.0/);
    expect(await play(left, 'configure terminal', 'router eigrp 100', 'eigrp stub receive-only static')).toContain('Invalid input');
  });

  it('a stub never repeats what it learnt, an ASA in the middle does', async () => {
    const middle = async (option: string) => {
      const lab = new AsaRoutingLab();
      const process = ['router eigrp 100', 'no auto-summary', 'network 0.0.0.0 0.0.0.0', option, 'exit'];
      const fw = await lab.asa('MID', { 0: ['inside', '192.168.1.1'], 1: ['outside', '10.0.0.1'] }, ...process);
      const one = await lab.router('ONE', { 'GigabitEthernet0/0': '192.168.1.2', Loopback1: '172.16.1.1' }, 'router eigrp 100', 'no auto-summary', 'network 192.168.1.0', 'network 172.16.0.0');
      const two = await lab.router('TWO', { 'GigabitEthernet0/0': '10.0.0.2' }, 'router eigrp 100', 'no auto-summary', 'network 10.0.0.0');
      lab.cable(fw, 'GigabitEthernet0/0', one, 'GigabitEthernet0/0');
      lab.cable(fw, 'GigabitEthernet0/1', two, 'GigabitEthernet0/0');
      await lab.pass(30);
      return play(two, 'show ip route eigrp');
    };
    expect(await middle('auto-summary')).toContain('172.16.');
    expect(await middle('eigrp stub connected')).not.toContain('172.16.');
  });

  it('summary-address announces one route on its interface', async () => {
    const { left, right, lab } = await pair([], [], ['summary-address eigrp 100 172.20.0.0 255.255.0.0']);
    expect(await learnt(right)).toMatch(/172\.20\.0\.0 255\.255\.0\.0/);
    expect(await learnt(right)).not.toMatch(/172\.20\.[12]\.0/);
    await play(left, 'interface GigabitEthernet0/1', 'no summary-address eigrp 100 172.20.0.0 255.255.0.0');
    await lab.pass(20);
    expect(await learnt(right)).toMatch(/172\.20\.1\.0/);
  });

  it('static neighbors speak in unicast, on both sides, and nobody else is heard', async () => {
    const { left, right, change } = await pair(['neighbor 10.0.0.2 interface outside']);
    expect(await learnt(left)).toBe('');
    await change(right, 'neighbor 10.0.0.1 interface outside');
    expect(await learnt(left)).toContain('192.168.2.0');
    expect(await play(left, 'show eigrp neighbors static')).toBe('EIGRP-IPv4 neighbors for process 100\nStatic Address                 Interface\n10.0.0.2                       outside');
    await change(right, 'no neighbor 10.0.0.1 interface outside', 'neighbor 10.0.0.7 interface outside');
    expect(await learnt(right)).toBe('');
    expect(await play(right, 'configure terminal', 'router eigrp 100', 'neighbor 172.31.0.1 interface outside')).toContain('Invalid input');
  });

  it('an access list of default-information decides on the default route alone', async () => {
    const { left, right, change, lab } = await pair(['default-information out NODEF']);
    await play(left, 'access-list NODEF standard deny host 0.0.0.0', 'route inside 0.0.0.0 0.0.0.0 192.168.1.10');
    await lab.pass(20);
    expect(await learnt(right)).not.toContain('0.0.0.0 0.0.0.0');
    expect(await learnt(right)).toContain('172.20.1.0');
    expect(await play(left, 'show running-config router')).toContain(' default-information out NODEF');
    await change(left, 'default-information out');
    expect(await learnt(right)).toContain('0.0.0.0 0.0.0.0');
  });
});

describe('ASA EIGRP views and configuration', () => {
  it('describes one network of the topology, and counts the packets', async () => {
    const { left, right } = await pair();
    const own = await play(left, 'show eigrp topology 192.168.1.0 255.255.255.0');
    expect(own).toMatch(/^EIGRP-IPv4 \(AS 100\): Topology Default-IP-Routing-Table\(0\) entry for 192\.168\.1\.0 255\.255\.255\.0\n State is Passive, Query origin flag is 1, 1 Successor\(s\), FD is \d+\n Routing Descriptor Blocks:\n 0\.0\.0\.0 \(inside\), from Connected, Send flag is 0x0/);
    const external = await play(right, 'show eigrp topology 172.20.1.0 255.255.255.0');
    expect(external).toMatch(/10\.0\.0\.1 \(outside\), from 10\.0\.0\.1[^]*Route is External[^]*Minimum bandwidth is 1000 Kbit[^]*Hop count is 1[^]*Originating router is 192\.168\.1\.1[^]*External protocol is Static, external metric is 0/);
    expect(await play(left, 'show eigrp 100 traffic')).toMatch(/^EIGRP-IPv4 Traffic Statistics for AS 100\n {2}Hellos sent\/received: [1-9]\d*\/[1-9]/);
    await play(left, 'clear eigrp traffic');
    expect(await play(left, 'show eigrp traffic')).toContain('Hellos sent/received: 0/0');
  });

  it('is written back, read again by a reopened topology, and undone', async () => {
    const lab = new AsaRoutingLab();
    const lines = [' eigrp log-neighbor-warnings 300', ' eigrp stub connected static', ' neighbor 10.0.0.2 interface outside', ' distribute-list REST out interface outside ospf 1', ' distribute-list REST in', ' default-information in REST'];
    const summary = ' summary-address eigrp 100 172.20.0.0 255.255.0.0 90';
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1', summary.trim()] }, ...ACLS, 'router eigrp 100', ...lines.map((line) => line.trim()), 'end', 'write memory');
    for (const device of [fw, await reopenedFrom(fw)]) {
      for (const line of lines) expect(await play(device, 'show running-config router')).toContain(line);
      expect(await play(device, 'show running-config interface GigabitEthernet0/1')).toContain(summary);
    }
    await play(fw, 'configure terminal', 'interface GigabitEthernet0/1', 'nameif wan', 'exit');
    expect(await play(fw, 'show running-config router')).toMatch(/neighbor 10\.0\.0\.2 interface wan\n distribute-list REST in\n distribute-list REST out interface wan ospf 1|distribute-list REST out interface wan ospf 1/);
    await play(fw, 'router eigrp 100', 'eigrp log-neighbor-warnings', 'no eigrp stub', 'no neighbor 10.0.0.2 interface wan', 'no distribute-list REST out interface wan ospf 1', 'no distribute-list REST in', 'default-information in');
    expect(await play(fw, 'show running-config router')).toBe('router eigrp 100');
    expect(await play(fw, 'offset-list REST in 5')).toMatch(/Invalid input|Incomplete/);
  });
});
