/*
 * The next hop of a route inside an AS, and BGP confederations, on IOS, VRP and FortiOS.
 *
 * Authorities. RFC 4271 section 5.1.3 (the next hop is not changed towards an internal peer) and 9.1.2 (an unreachable next hop excludes the route); RFC 5065
 * sections 4 and 5; Cisco IOS IP Routing: BGP Command Reference (neighbor next-hop-self [all], bgp confederation identifier, bgp confederation peers); FortiOS 7.6.7
 * CLI Reference (next-hop-self, next-hop-self-rr, confederation-identifier, confederation-peers).
 *
 * Before the change every router announced itself as the next hop and `next-hop-self` did nothing; the confederation commands were stored without effect on IOS
 * and unknown on VRP and FortiOS. Measured on 3cc58dcf4: nine of the ten cases fall, the witness too, because `show ip bgp PREFIX` did not print the detail
 * yet; the refusal of a path that crossed its member passes on both, no confederation existed to accept it.
 */
import { describe, expect, it } from 'vitest';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import type { Equipment } from '@/network/equipment/Equipment';
import { BgpStreamDecoder, encodeBgpMessage } from '@/network/bgp/BgpWire';
import { AsaRoutingLab, play, type Cli } from '@/__tests__/support/asaRoutingLab';

const SETTLED = 130;
const learnt = async (router: Cli): Promise<string[]> => [...(await play(router, 'show ip route')).matchAll(/^B\S* +(\d[\d.]+)/gm)].map(([, network]) => network).sort();
const entry = (router: Cli, network: string): Promise<string> => play(router, `show ip bgp ${network}`);
const FAR = '172.30.0.0';
const LINKS = { left: '10.0.1', right: '10.0.2' };

interface Middle { readonly device: Cli & Equipment; readonly left: string; readonly right: string }

async function chain(build: (lab: AsaRoutingLab) => Promise<Middle>, left: { readonly asn: number; readonly peer: number; readonly lines?: readonly string[] }, right: { readonly asn: number; readonly peer: number; readonly lines?: readonly string[] }) {
  const lab = new AsaRoutingLab();
  const far = await lab.router('FAR', { 'GigabitEthernet0/0': `${LINKS.left}.2`, Loopback1: '172.30.0.1' }, `ip route ${LINKS.right}.0 255.255.255.0 ${LINKS.left}.1`, 'ip route 172.31.0.0 255.255.255.0 10.0.1.1',
    `router bgp ${left.asn}`, 'bgp router-id 1.1.1.1', `neighbor ${LINKS.left}.1 remote-as ${left.peer}`, 'network 172.30.0.0 mask 255.255.255.0', ...left.lines ?? []);
  const near = await lab.router('NEAR', { 'GigabitEthernet0/0': `${LINKS.right}.2`, Loopback1: '172.31.0.1' },
    `router bgp ${right.asn}`, 'bgp router-id 2.2.2.2', `neighbor ${LINKS.right}.1 remote-as ${right.peer}`, ...right.lines ?? []);
  const middle = await build(lab);
  lab.cable(far, 'GigabitEthernet0/0', middle.device, middle.left);
  lab.cable(middle.device, middle.right, near, 'GigabitEthernet0/0');
  await lab.pass(SETTLED);
  const change = async (router: Cli, ...lines: string[]): Promise<void> => { await play(router, 'configure terminal', ...lines, 'end'); await lab.pass(SETTLED); };
  return { lab, far, near, middle: middle.device, change };
}

const cisco = (asn: number, ...lines: string[]) => async (lab: AsaRoutingLab): Promise<Middle> => ({
  device: await lab.router('MID', { 'GigabitEthernet0/0': `${LINKS.left}.1`, 'GigabitEthernet0/1': `${LINKS.right}.1` }, `ip route 172.31.0.0 255.255.255.0 ${LINKS.right}.2`, `router bgp ${asn}`, 'bgp router-id 9.9.9.9', ...lines),
  left: 'GigabitEthernet0/0', right: 'GigabitEthernet0/1',
});
const huawei = (asn: number, ...lines: string[]) => async (): Promise<Middle> => {
  const device = new HuaweiRouter('MID');
  await play(device, 'system-view', 'interface GE0/0/0', 'ip address 10.0.1.1 255.255.255.0', 'undo shutdown', 'quit', 'interface GE0/0/1', 'ip address 10.0.2.1 255.255.255.0', 'undo shutdown', 'quit', `bgp ${asn}`, 'router-id 9.9.9.9', ...lines);
  return { device, left: 'GE0/0/0', right: 'GE0/0/1' };
};
const fortigate = (...lines: string[]) => async (): Promise<Middle> => {
  const device = new FortiGate('firewall-fortinet', 'MID', 0, 0);
  await play(device, 'config system interface', 'edit port1', 'set mode static', 'set ip 10.0.1.1 255.255.255.0', 'next', 'edit port2', 'set mode static', 'set ip 10.0.2.1 255.255.255.0', 'next', 'end',
    'config router bgp', 'set router-id 9.9.9.9', ...lines, 'end');
  return { device, left: 'port1', right: 'port2' };
};
const fortiNeighbors = (left: number, right: number, ...own: string[]): string[] => ['config neighbor', 'edit "10.0.1.2"', `set remote-as ${left}`, 'next', 'edit "10.0.2.2"', `set remote-as ${right}`, ...own, 'next', 'end'];
const peers = (left: number, right: number): string[] => [`neighbor 10.0.1.2 remote-as ${left}`, `neighbor 10.0.2.2 remote-as ${right}`];

describe('the next hop towards an internal peer', () => {
  const OUTSIDE = { asn: 65001, peer: 65000 };
  const INSIDE = { asn: 65000, peer: 65000 };

  it('stays the one of the outside neighbor, and hides the route while nothing leads to it', async () => {
    const { near, change } = await chain(cisco(65000, ...peers(65001, 65000)), OUTSIDE, INSIDE);
    expect(await entry(near, FAR)).toMatch(/Paths: \(1 available, no best path, table default\)[\s\S]*10\.0\.1\.2 \(inaccessible\) from 10\.0\.2\.1 \(9\.9\.9\.9\)/);
    expect(await learnt(near)).toEqual([]);
    await change(near, 'ip route 10.0.1.0 255.255.255.0 10.0.2.1');
    expect(await learnt(near)).toEqual([FAR]);
    expect(await entry(near, FAR)).toContain('    10.0.1.2 from 10.0.2.1 (9.9.9.9)\n');
    await change(near, 'no ip route 10.0.1.0 255.255.255.0 10.0.2.1');
    expect(await learnt(near)).toEqual([]);
  });

  it('becomes the router itself with next-hop-self, and the traffic passes', async () => {
    const { lab, middle, near, change } = await chain(cisco(65000, ...peers(65001, 65000)), OUTSIDE, INSIDE);
    await change(middle, 'router bgp 65000', 'neighbor 10.0.2.2 next-hop-self');
    expect(await entry(near, FAR)).toContain('    10.0.2.1 from 10.0.2.1 (9.9.9.9)\n');
    expect(await learnt(near)).toEqual([FAR]);
    expect(await lab.run(near, 'ping 172.30.0.1 source Loopback1')).toContain('!!!!');
    await change(middle, 'router bgp 65000', 'no neighbor 10.0.2.2 next-hop-self');
    expect(await learnt(near)).toEqual([]);
  });

  it('witness: an outside neighbor always receives the address of the router', async () => {
    const { near } = await chain(cisco(65000, ...peers(65001, 65002)), OUTSIDE, { asn: 65002, peer: 65000 });
    expect(await learnt(near)).toEqual([FAR]);
    expect(await entry(near, FAR)).toContain('    10.0.2.1 from 10.0.2.1 (9.9.9.9)\n');
  });

  it('changes for a reflected route with `all` only', async () => {
    const { middle, near, change } = await chain(cisco(65000, ...peers(65000, 65000), 'neighbor 10.0.2.2 route-reflector-client', 'neighbor 10.0.2.2 next-hop-self'), INSIDE, INSIDE);
    expect(await learnt(near)).toEqual([]);
    await change(middle, 'router bgp 65000', 'neighbor 10.0.2.2 next-hop-self all');
    expect(await learnt(near)).toEqual([FAR]);
  });

  it('follows next-hop-local on a Huawei router and next-hop-self on a FortiGate', async () => {
    const vrp = await chain(huawei(65000, 'peer 10.0.1.2 as-number 65001', 'peer 10.0.2.2 as-number 65000'), OUTSIDE, INSIDE);
    expect(await learnt(vrp.near)).toEqual([]);
    expect(await play(vrp.middle, 'peer 10.0.2.2 next-hop-local')).toBe('');
    await vrp.lab.pass(SETTLED);
    expect(await learnt(vrp.near)).toEqual([FAR]);
    await play(vrp.middle, 'undo peer 10.0.2.2 next-hop-local');
    await vrp.lab.pass(SETTLED);
    expect(await learnt(vrp.near)).toEqual([]);

    for (const [setting, expected] of [['disable', []], ['enable', [FAR]]] as const) {
      const forti = await chain(fortigate('set as 65000', ...fortiNeighbors(65001, 65000, `set next-hop-self ${setting}`)), OUTSIDE, INSIDE);
      expect(await learnt(forti.near), setting).toEqual(expected);
    }
  });
});

describe('a confederation', () => {
  const MEMBERS = ['bgp confederation identifier 100', 'bgp confederation peers 65001 65002'];
  const member = (asn: number, peer: number, ...lines: string[]) => ({ asn, peer, lines: [...MEMBERS, ...lines] });

  it('carries its members in parentheses, keeps the local preference and the next hop', async () => {
    const { near, middle, change } = await chain(cisco(65002, ...MEMBERS, 'bgp confederation peers 65003', ...peers(65001, 65003)), member(65001, 65002), member(65003, 65002));
    await change(near, 'ip route 10.0.1.0 255.255.255.0 10.0.2.1');
    expect(await entry(near, FAR)).toMatch(/\n {2}\(65002 65001\)\n {4}10\.0\.1\.2 from 10\.0\.2\.1 \(9\.9\.9\.9\)\n {6}Origin IGP, metric 0, localpref 100, valid, confed-external, best$/);
    expect(await play(near, 'show ip route')).toMatch(/^B +172\.30\.0\.0\S* \[200\/0\]/m);
    expect(await play(middle, 'show running-config')).toContain('bgp confederation peers 65001 65002 65003');
  });

  it('is one AS for the outside', async () => {
    const { near } = await chain(cisco(65002, ...MEMBERS, ...peers(65001, 300)), member(65001, 65002), { asn: 300, peer: 100 });
    expect(await entry(near, FAR)).toMatch(/\n {2}100\n {4}10\.0\.2\.1 from 10\.0\.2\.1/);
  });

  it('refuses a path that already crossed its member or its identifier', async () => {
    const { near } = await chain(cisco(65002, ...MEMBERS, ...peers(65001, 65001)), member(65001, 65002), member(65001, 65002));
    expect(await learnt(near)).toEqual([]);
    const outside = await chain(cisco(300, ...peers(100, 100)), { asn: 100, peer: 300 }, { asn: 65001, peer: 300, lines: MEMBERS });
    expect(await play(outside.near, 'show ip bgp')).not.toContain(FAR);
  });

  it('joins a Huawei router and a FortiGate', async () => {
    const vrp = await chain(huawei(65002, 'confederation id 100', 'confederation peer-as 65001', 'peer 10.0.1.2 as-number 65001', 'peer 10.0.2.2 as-number 300'), member(65001, 65002), { asn: 300, peer: 100 });
    expect(await entry(vrp.near, FAR)).toMatch(/\n {2}100\n/);
    for (const line of ['confederation id 0', 'confederation zorglub 1', 'confederation peer-as x']) expect(await play(vrp.middle, line), line).toMatch(/^Error/);
    await play(vrp.middle, 'quit', 'quit');
    const configuration = await play(vrp.middle, 'display current-configuration');
    for (const line of ['confederation id 100', 'confederation peer-as 65001']) expect(configuration).toContain(line);

    const forti = await chain(fortigate('set as 65002', 'set confederation-identifier 100', 'set confederation-peers "65001" "65003"', ...fortiNeighbors(65001, 300)), member(65001, 65002), { asn: 300, peer: 100 });
    expect(await entry(forti.near, FAR)).toMatch(/\n {2}100\n/);
    expect(await play(forti.middle, 'show router bgp')).toContain('set confederation-peers "65001" "65003"');
  });

  it('writes its members in a segment of type 3, before the AS_SEQUENCE', () => {
    const attributes = { origin: 'igp', asPath: [300], nextHop: '10.0.1.2', confederationPath: [65002, 65001] } as const;
    const bytes = encodeBgpMessage({ type: 'bgp', message: 'update', withdrawn: [], announced: [{ network: FAR, prefixLength: 24 }], attributes });
    expect([...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')).toContain('03020000fdea0000fde902010000012c');
    expect(new BgpStreamDecoder().push(bytes)).toMatchObject([{ attributes }]);
  });
});

