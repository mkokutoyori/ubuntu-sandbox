/*
 * What OSPFv3 on the ASA refused until now: a second process, `redistribute ospf`
 * with its match and include-connected, `area ... virtual-link`, `ipv6 ospf neighbor`,
 * and the process number in the views. The tag of `redistribute ... tag` was stored
 * and never sent.
 * Authority: ASA command reference (ipv6 router ospf: "a maximum of two processes",
 * redistribute (ipv6 router ospf), area virtual-link (ipv6 router ospf), ipv6 ospf
 * neighbor, show ipv6 ospf).
 *
 * On the previous sources every case falls but the witness.
 */
import { describe, expect, it } from 'vitest';
import type { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { AsaRoutingLab, play, reopenedFrom } from '@/__tests__/support/asaRoutingLab';

const REFUSED = /ERROR: %/;
const INSIDE = 'GigabitEthernet0/0';
const DMZ = 'GigabitEthernet0/1';
const process = (pid: number, id: string, ...lines: string[]) => [`ipv6 router ospf ${pid}`, `router-id ${id}`, ...lines, 'exit'];
const area = (port: string, pid: number, id: string | number, ...lines: string[]) => [`interface ${port}`, `ipv6 ospf ${pid} area ${id}`, ...lines, 'exit'];

async function between(fwLines: readonly string[], one: readonly string[], two: readonly string[]) {
  const lab = new AsaRoutingLab();
  const fw = await lab.asa('MID', { 0: ['inside', '10.1.0.1', 'ipv6 address 2001:db8:1::1/64'], 1: ['dmz', '10.2.0.1', 'ipv6 address 2001:db8:2::1/64'] }, ...fwLines);
  const router = (name: string, net: number, lines: readonly string[]): Promise<CiscoRouter> => lab.router(name, { 'GigabitEthernet0/0': `10.${net}.0.2`, Loopback1: `172.16.${net}.1` }, 'ipv6 unicast-routing',
    `interface GigabitEthernet0/0`, `ipv6 address 2001:db8:${net}::2/64`, 'exit', 'interface Loopback1', `ipv6 address 2001:db8:9${net}::1/64`, 'exit', ...lines);
  const left = await router('ONE', 1, one);
  const right = await router('TWO', 2, two);
  lab.cable(fw, INSIDE, left, 'GigabitEthernet0/0');
  lab.cable(fw, DMZ, right, 'GigabitEthernet0/0');
  await lab.pass(70);
  const change = async (...lines: string[]): Promise<void> => { await play(fw, 'end', 'configure terminal', ...lines, 'end'); await lab.pass(70); };
  return { lab, fw, left, right, change };
}

const peer = (id: string, ...lines: string[]) => [...process(1, id), ...area('GigabitEthernet0/0', 1, 0), ...area('Loopback1', 1, 0), ...lines];
const TWO_PROCESSES = [...process(1, '1.1.1.1'), ...process(2, '1.1.1.2'), ...area(INSIDE, 1, 0), ...area(DMZ, 2, 0)];
const learnt = (router: CiscoRouter): Promise<string> => play(router, 'end', 'show ipv6 route ospf');
const learntBy = (fw: AsaFirewall): Promise<string> => play(fw, 'end', 'show ipv6 route ospf');

describe('two OSPFv3 processes', () => {
  it('witness: one process joins one neighbour', async () => {
    const { fw } = await between([...process(1, '1.1.1.1'), ...area(INSIDE, 1, 0)], peer('2.2.2.2'), peer('3.3.3.3'));
    expect(await learntBy(fw)).toContain('2001:db8:91::');
    expect(await learntBy(fw)).not.toContain('2001:db8:92::');
  });

  it('each process keeps its own neighbours and routes, a third one is refused', async () => {
    const { fw, left, right, change } = await between(TWO_PROCESSES, peer('2.2.2.2'), peer('3.3.3.3'));
    expect(await learntBy(fw)).toMatch(/2001:db8:91::.*\n.*inside/);
    expect(await learntBy(fw)).toMatch(/2001:db8:92::.*\n.*dmz/);
    expect(await learnt(left)).not.toMatch(/2001:DB8:92::/);
    expect(await learnt(right)).not.toMatch(/2001:DB8:91::/);
    expect(await play(fw, 'show ipv6 ospf 1 neighbor')).toMatch(/2\.2\.2\.2/);
    expect(await play(fw, 'show ipv6 ospf 1 neighbor')).not.toMatch(/3\.3\.3\.3/);
    expect(await play(fw, 'show ipv6 ospf neighbor')).toMatch(/2\.2\.2\.2[^]*3\.3\.3\.3/);
    expect(await play(fw, 'show ipv6 ospf 2')).toContain(' Routing Process "ospfv3 2" with ID 1.1.1.2');
    expect(await play(fw, 'configure terminal', 'ipv6 router ospf 3')).toMatch(REFUSED);
    await change('no ipv6 router ospf 2');
    expect(await learntBy(fw)).toContain('2001:db8:91::');
    expect(await learntBy(fw)).not.toContain('2001:db8:92::');
  });

  it('redistribute ospf carries the routes of the other process, chosen by match and include-connected', async () => {
    const { fw, left, right, change } = await between([...TWO_PROCESSES, ...process(2, '1.1.1.2', 'redistribute ospf 1 metric 40 metric-type 1 tag 77')], peer('2.2.2.2'), peer('3.3.3.3'));
    expect(await learnt(right)).toMatch(/OE1 +2001:DB8:91::\S* \[110\/41\]/);
    expect(await learnt(right)).not.toContain('2001:DB8:1::');
    expect(await learnt(left)).not.toContain('2001:DB8:92::');
    expect([...fw.getRouting().getOspf6(2).getEngine()!.getLSDB().external.values()].map((lsa) => (lsa as { externalRouteTag?: number }).externalRouteTag)).toEqual([77]);
    await change('ipv6 router ospf 2', 'redistribute ospf 1 include-connected');
    expect(await learnt(right)).toContain('2001:DB8:1::');
    await change('ipv6 router ospf 2', 'no redistribute ospf 1', 'redistribute ospf 1 match external 1');
    expect(await learnt(right)).not.toMatch(/2001:DB8:91::|2001:DB8:1::/);
  });
});

describe('virtual links and static neighbours', () => {
  it('a virtual link gives a backbone to an area that has none', async () => {
    const firewall = (...extra: string[]) => [...process(1, '1.1.1.1', ...extra), ...area(INSIDE, 1, 1), ...area(DMZ, 1, 2)];
    const border = (...extra: string[]) => [...process(1, '2.2.2.2', ...extra), ...area('GigabitEthernet0/0', 1, 1), ...area('Loopback1', 1, 0)];
    const far = [...process(1, '3.3.3.3'), ...area('GigabitEthernet0/0', 1, 2), ...area('Loopback1', 1, 2)];
    expect(await learnt((await between(firewall(), border(), far)).left)).not.toContain('2001:DB8:92::');
    const { fw, left, right } = await between(firewall('area 1 virtual-link 2.2.2.2'), border('area 1 virtual-link 1.1.1.1'), far);
    expect(await learnt(left)).toMatch(/OI +2001:DB8:92::/);
    expect(await learnt(right)).toMatch(/OI +2001:DB8:91::/);
    expect(await play(fw, 'show ipv6 ospf')).toContain('It is an area border router');
  });

  it('a point-to-point non-broadcast interface speaks to its static neighbour alone', async () => {
    const { fw, left, change } = await between([...process(1, '1.1.1.1'), ...area(INSIDE, 1, 0, 'ipv6 ospf network point-to-point non-broadcast')],
      [...peer('2.2.2.2'), 'interface GigabitEthernet0/0', 'ipv6 ospf network point-to-point', 'exit'], peer('3.3.3.3'));
    await change('interface GigabitEthernet0/0', 'ipv6 ospf neighbor fe80::1');
    expect(await play(fw, 'show ipv6 ospf neighbor')).not.toContain('2.2.2.2');
    const address = left.getPort('GigabitEthernet0/0')!.getLinkLocalIPv6()!.withScopeId(null).toString();
    await change('interface GigabitEthernet0/0', 'no ipv6 ospf neighbor fe80::1', `ipv6 ospf neighbor ${address}`);
    expect(await play(fw, 'show ipv6 ospf neighbor')).toContain('2.2.2.2');
  });
});

describe('the configuration', () => {
  it('is written back, read again by a reopened topology, and undone', async () => {
    const lab = new AsaRoutingLab();
    const router = [' area 1 virtual-link 9.9.9.9 hello-interval 5 dead-interval 20', ' redistribute ospf 2 include-connected metric 5 match internal external 1 tag 9'];
    const own = ' ipv6 ospf neighbor fe80::5 priority 3 poll-interval 60 cost 7';
    const fw = await lab.asa('A', { 1: ['outside', '10.0.0.1', own.trim()] }, 'ipv6 router ospf 1', ...router.map((line) => line.trim()), 'exit', 'ipv6 router ospf 2', 'end', 'write memory');
    for (const device of [fw, await reopenedFrom(fw)]) {
      for (const line of [...router, own, 'ipv6 router ospf 2']) expect(await play(device, 'show running-config')).toContain(`\n${line}\n`);
    }
    await play(fw, 'configure terminal', 'ipv6 router ospf 1', 'no area 1 virtual-link 9.9.9.9 hello-interval');
    for (const line of ['area 1 virtual-link 9.9.9.9 hello-interval 9000', 'area 1 virtual-link nowhere', 'redistribute bgp 1', 'no area 1 virtual-link 8.8.8.8']) expect(await play(fw, line), line).toMatch(REFUSED);
    await play(fw, 'no area 1 virtual-link 9.9.9.9', 'no redistribute ospf 2', 'interface GigabitEthernet0/1', 'no ipv6 ospf neighbor fe80::5');
    expect(await play(fw, 'show running-config')).not.toMatch(/virtual-link|redistribute|ospf neighbor/);
    expect(await play(fw, 'ipv6 ospf neighbor 2001:db8::1')).toMatch(REFUSED);
  });
});
