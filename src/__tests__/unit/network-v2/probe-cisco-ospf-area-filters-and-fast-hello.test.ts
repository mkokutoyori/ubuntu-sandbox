/*
 * On a Cisco router `area N filter-list` was refused, `area N nssa` only knew
 * its bare form, `ip ospf database-filter all out` was stored without effect,
 * `ip ospf dead-interval minimal` did not exist, `no area N virtual-link` did
 * nothing, and a virtual link was never authenticated by its own area.
 * Authority: Cisco IOS IP Routing: OSPF Command Reference (official_docs).
 * `ip prefix-list` was kept by the shell alone: no engine could read it.
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, it, expect } from 'vitest';
import { AsaRoutingLab, play } from '@/__tests__/support/asaRoutingLab';

const WHOLE = ['interface Loopback1', 'ip ospf network point-to-point', 'exit', 'interface Loopback2', 'ip ospf network point-to-point', 'exit'];

async function threeRouters(border: readonly string[] = [], branch: readonly string[] = [], before: readonly string[] = [], core: readonly string[] = []) {
  const lab = new AsaRoutingLab();
  const abr = await lab.router('ABR', { 'GigabitEthernet0/0': '192.168.1.1', 'GigabitEthernet0/1': '10.0.0.1' }, ...before,
    'router ospf 1', 'router-id 1.1.1.1', 'network 10.0.0.0 0.0.0.255 area 0', 'network 192.168.1.0 0.0.0.255 area 1', ...border);
  const top = await lab.router('CORE', { 'GigabitEthernet0/0': '10.0.0.2' }, ...core, 'router ospf 1', 'router-id 9.9.9.9', 'network 10.0.0.0 0.0.0.255 area 0');
  const leaf = await lab.router('LEAF', { 'GigabitEthernet0/0': '192.168.1.2', Loopback1: '172.16.1.1', Loopback2: '172.16.2.1' }, ...WHOLE,
    'router ospf 1', 'router-id 3.3.3.3', 'network 192.168.1.0 0.0.0.255 area 1', 'network 172.16.0.0 0.0.255.255 area 1', ...branch);
  lab.cable(abr, 'GigabitEthernet0/1', top, 'GigabitEthernet0/0');
  lab.cable(abr, 'GigabitEthernet0/0', leaf, 'GigabitEthernet0/0');
  await lab.pass(70);
  const change = async (...lines: string[]): Promise<void> => { await play(abr, 'configure terminal', ...lines, 'end'); await lab.pass(60); };
  return { lab, abr, top, leaf, change, on: (router: typeof abr) => play(router, 'show ip route ospf') };
}

describe('Cisco IOS OSPF areas and interfaces', () => {
  it('witness: both networks of the area reach the backbone', async () => {
    const { top, on } = await threeRouters();
    expect(await on(top)).toMatch(/O IA.*172\.16\.1\.0/);
    expect(await on(top)).toMatch(/O IA.*172\.16\.2\.0/);
  });

  it('a filter list stops the prefixes it denies, in both directions', async () => {
    const { abr, top, on, change } = await threeRouters(['area 0 filter-list prefix KEPT in'], [], ['ip prefix-list KEPT seq 5 deny 172.16.1.0/24', 'ip prefix-list KEPT seq 10 permit 0.0.0.0/0 le 32']);
    expect(await on(top)).not.toMatch(/172\.16\.1\.0/);
    expect(await on(top)).toMatch(/O IA.*172\.16\.2\.0/);
    expect(await play(abr, 'show running-config')).toContain(' area 0 filter-list prefix KEPT in');
    await change('router ospf 1', 'no area 0 filter-list prefix KEPT in');
    expect(await on(top)).toMatch(/O IA.*172\.16\.1\.0/);
    await change('router ospf 1', 'area 1 filter-list prefix KEPT out');
    expect(await on(top)).not.toMatch(/172\.16\.1\.0/);
  });

  it('the options of an NSSA: default route, no summary, and their removal', async () => {
    const { abr, leaf, on, change } = await threeRouters(['area 1 nssa default-information-originate metric 7 metric-type 1'], ['area 1 nssa']);
    expect(await on(leaf)).toMatch(/O\*N1.*0\.0\.0\.0\/0/);
    expect(await play(abr, 'show running-config')).toContain(' area 1 nssa default-information-originate metric-type 1 metric 7');
    await change('router ospf 1', 'no area 1 nssa default-information-originate metric 7 metric-type 1', 'area 1 nssa no-summary');
    expect(await on(leaf)).toMatch(/O\*IA.*0\.0\.0\.0\/0/);
    expect(await play(abr, 'show running-config')).toMatch(/^ area 1 nssa no-summary$/m);
  });

  it('a database filter withholds the announcements of the interface', async () => {
    const { leaf, top, abr, on, change } = await threeRouters([], [], ['interface GigabitEthernet0/1', 'ip ospf database-filter all out', 'exit']);
    expect(await play(top, 'show ip ospf neighbor')).toContain('FULL');
    expect(await on(top)).not.toMatch(/172\.16\./);
    expect(await on(leaf)).toMatch(/10\.0\.0\.0/);
    await change('interface GigabitEthernet0/1', 'no ip ospf database-filter all out');
    expect(await on(top)).toMatch(/172\.16\.1\.0/);
    expect(await play(abr, 'show running-config')).not.toContain('database-filter');
  });

  it('fast hellos: several a second, a dead interval of one second', async () => {
    const fast = ['interface GigabitEthernet0/1', 'ip ospf dead-interval minimal hello-multiplier 4', 'exit'];
    const { abr, top, on } = await threeRouters([], [], fast, [fast[0].replace('0/1', '0/0'), ...fast.slice(1)]);
    expect(await on(top)).toMatch(/172\.16\.1\.0/);
    expect(await play(abr, 'show ip ospf interface GigabitEthernet0/1')).toContain('Hello 250 msec, Dead 1');
    expect(await play(abr, 'show running-config')).toContain(' ip ospf dead-interval minimal hello-multiplier 4');
    await play(abr, 'configure terminal', 'interface GigabitEthernet0/1', 'no ip ospf dead-interval', 'end');
    expect(await play(abr, 'show ip ospf interface GigabitEthernet0/1')).toContain('Hello 10, Dead 40');
  });
});
