/*
 * BGP route reflection (RFC 4456) on IOS, VRP and FortiOS, in IPv4 unicast and VPNv4.
 *
 * Authorities. RFC 4456 sections 6, 8 and 9; Cisco IOS IP Routing: BGP Command Reference (neighbor route-reflector-client, bgp cluster-id, bgp client-to-client
 * reflection); Cisco document 200153 (captures: `(Received from a RR-client)`, `Originator: ..., Cluster list: ...`); FortiOS 7.6.7 CLI Reference
 * (route-reflector-client, cluster-id, client-to-client-reflection); Huawei AR V300R019 configuration guide, Route Reflector.
 *
 * Before the change the commands were stored or unknown and no route learnt from an internal peer was ever passed on: every case falls but the witnesses.
 */
import { describe, expect, it } from 'vitest';
import type { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { BgpStreamDecoder, encodeBgpMessage } from '@/network/bgp/BgpWire';
import { compareBgpPaths, type BgpRankedPath } from '@/network/bgp/bestPath';
import { AsaRoutingLab, play, type Cli } from '@/__tests__/support/asaRoutingLab';
import type { Equipment } from '@/network/equipment/Equipment';

const SETTLED = 130;
const SPOKES = [1, 2, 3] as const;
const CLIENTS = ['neighbor 10.0.1.2 route-reflector-client', 'neighbor 10.0.2.2 route-reflector-client'];

async function star(reflector: readonly string[], spokeTwo: readonly string[] = []) {
  const lab = new AsaRoutingLab();
  const hub = await lab.router('RR', { 'GigabitEthernet0/0': '10.0.1.1', 'GigabitEthernet0/1': '10.0.2.1', 'GigabitEthernet0/2': '10.0.3.1' },
    'router bgp 65000', 'bgp router-id 9.9.9.9', ...SPOKES.map((n) => `neighbor 10.0.${n}.2 remote-as 65000`), ...reflector);
  const spokes: CiscoRouter[] = [];
  for (const n of SPOKES) {
    spokes.push(await lab.router(`R${n}`, { 'GigabitEthernet0/0': `10.0.${n}.2`, Loopback1: `172.20.${n}.1` }, `ip route 10.0.0.0 255.255.0.0 10.0.${n}.1`,
      'router bgp 65000', `bgp router-id ${n}.${n}.${n}.${n}`, `neighbor 10.0.${n}.1 remote-as 65000`, `network 172.20.${n}.0 mask 255.255.255.0`, ...(n === 2 ? spokeTwo : [])));
    lab.cable(hub, `GigabitEthernet0/${n - 1}`, spokes[n - 1], 'GigabitEthernet0/0');
  }
  await lab.pass(SETTLED);
  const change = async (router: Cli, ...lines: string[]): Promise<void> => { await play(router, 'configure terminal', ...lines, 'end'); await lab.pass(SETTLED); };
  return { lab, hub, spokes, change };
}

const learnt = async (router: Cli): Promise<string[]> => [...(await play(router, 'show ip route')).matchAll(/^B\S* +(\d[\d.]+)/gm)].map(([, network]) => network).sort();

async function throughReflector(hub: Cli & Equipment, [first, second]: readonly [string, string]) {
  const lab = new AsaRoutingLab();
  const spokes: CiscoRouter[] = [];
  for (const [at, port] of [first, second].entries()) {
    const n = at + 1;
    spokes.push(await lab.router(`R${n}`, { 'GigabitEthernet0/0': `10.0.${n}.2`, Loopback1: `172.20.${n}.1` }, `ip route 10.0.0.0 255.255.0.0 10.0.${n}.1`,
      'router bgp 65000', `bgp router-id ${n}.${n}.${n}.${n}`, `neighbor 10.0.${n}.1 remote-as 65000`, `network 172.20.${n}.0 mask 255.255.255.0`));
    lab.cable(hub, port, spokes[at], 'GigabitEthernet0/0');
  }
  return { lab, spokes };
}

describe('a route reflector', () => {
  it('witness: without a client, an internal route is not passed on', async () => {
    const { hub, spokes } = await star([]);
    expect(await learnt(hub)).toEqual(['172.20.1.0', '172.20.2.0', '172.20.3.0']);
    for (const spoke of spokes) expect(await learnt(spoke)).toEqual([]);
  });

  it('reflects between clients and non-clients, and keeps the next hop', async () => {
    const { hub, spokes, lab } = await star(CLIENTS);
    expect(await learnt(spokes[0])).toEqual(['172.20.2.0', '172.20.3.0']);
    expect(await learnt(spokes[1])).toEqual(['172.20.1.0', '172.20.3.0']);
    expect(await learnt(spokes[2])).toEqual(['172.20.1.0', '172.20.2.0']);
    const entry = await play(spokes[1], 'show ip bgp 172.20.1.0');
    expect(entry).toMatch(/^BGP routing table entry for 172\.20\.1\.0\/24, version \d+\nPaths: \(1 available, best #1, table default\)\n {2}Not advertised to any peer\n {2}Local\n {4}10\.0\.1\.2 from 10\.0\.2\.1 \(9\.9\.9\.9\)\n {6}Origin IGP, metric 0, localpref 100, valid, internal, best\n {6}Originator: 1\.1\.1\.1, Cluster list: 9\.9\.9\.9$/);
    expect(await play(hub, 'show ip bgp 172.20.1.0')).toContain('\n  Local, (Received from a RR-client)\n    10.0.1.2 from 10.0.1.2 (1.1.1.1)\n');
    expect(await play(hub, 'show ip bgp 172.20.3.0')).toContain('\n  Local\n');
    expect(await lab.run(spokes[0], 'ping 172.20.2.1 source Loopback1')).toContain('!!!!');
  });

  it('stops between clients on demand, and when a client leaves', async () => {
    const { hub, spokes, change } = await star(CLIENTS);
    await change(hub, 'router bgp 65000', 'no bgp client-to-client reflection');
    expect(await play(hub, 'show running-config')).toContain('no bgp client-to-client reflection');
    expect(await learnt(spokes[0])).toEqual(['172.20.3.0']);
    expect(await learnt(spokes[2])).toEqual(['172.20.1.0', '172.20.2.0']);
    await change(hub, 'router bgp 65000', 'bgp client-to-client reflection');
    expect(await learnt(spokes[0])).toEqual(['172.20.2.0', '172.20.3.0']);
    await change(hub, 'router bgp 65000', 'no neighbor 10.0.1.2 route-reflector-client', 'no neighbor 10.0.2.2 route-reflector-client');
    expect(await learnt(spokes[0])).toEqual([]);
  });

  it('refuses a route that comes back to its cluster', async () => {
    const { spokes, change } = await star([...CLIENTS, 'bgp cluster-id 7'], ['bgp cluster-id 0.0.0.7']);
    expect(await play(spokes[0], 'show ip bgp 172.20.2.0')).toContain('Originator: 2.2.2.2, Cluster list: 0.0.0.7');
    expect(await learnt(spokes[1])).toEqual([]);
    await change(spokes[1], 'router bgp 65000', 'bgp cluster-id 8', 'end', 'clear ip bgp *');
    expect(await learnt(spokes[1])).toEqual(['172.20.1.0', '172.20.3.0']);
  });

  it('works on a Huawei router', async () => {
    const hub = new HuaweiRouter('RR');
    const { lab, spokes } = await throughReflector(hub, ['GE0/0/0', 'GE0/0/1']);
    await play(hub, 'system-view', 'interface GE0/0/0', 'ip address 10.0.1.1 255.255.255.0', 'undo shutdown', 'quit', 'interface GE0/0/1', 'ip address 10.0.2.1 255.255.255.0', 'undo shutdown', 'quit',
      'bgp 65000', 'router-id 9.9.9.9', 'peer 10.0.1.2 as-number 65000', 'peer 10.0.2.2 as-number 65000');
    await lab.pass(SETTLED);
    expect(await learnt(spokes[1])).toEqual([]);
    expect(await play(hub, 'peer 10.0.1.2 reflect-client', 'reflector cluster-id 7')).toBe('');
    await lab.pass(SETTLED);
    expect(await play(spokes[1], 'show ip bgp 172.20.1.0')).toContain('Originator: 1.1.1.1, Cluster list: 0.0.0.7');
    await play(hub, 'quit', 'quit');
    const configuration = await play(hub, 'display current-configuration');
    await play(hub, 'system-view', 'bgp 65000');
    for (const line of ['peer 10.0.1.2 reflect-client', 'reflector cluster-id 7']) expect(configuration).toContain(line);
    await play(hub, 'peer 10.0.2.2 reflect-client', 'undo reflect between-clients');
    await lab.pass(SETTLED);
    expect(await learnt(spokes[1])).toEqual([]);
    for (const line of ['reflector cluster-id zorglub', 'reflector cluster-id 0', 'reflector zorglub 7', 'undo reflect zorglub']) expect(await play(hub, line), line).toMatch(/^Error/);
  });

  it('works on a FortiGate', async () => {
    const hub = new FortiGate('firewall-fortinet', 'RR', 0, 0);
    const { lab, spokes } = await throughReflector(hub, ['port1', 'port2']);
    const neighbors = (client: string): string[] => ['config neighbor', ...[1, 2].flatMap((n) => [`edit "10.0.${n}.2"`, 'set remote-as 65000', `set route-reflector-client ${client}`, 'next']), 'end'];
    await play(hub, 'config system interface', 'edit port1', 'set mode static', 'set ip 10.0.1.1 255.255.255.0', 'next', 'edit port2', 'set mode static', 'set ip 10.0.2.1 255.255.255.0', 'next', 'end',
      'config router bgp', 'set as 65000', 'set router-id 9.9.9.9', ...neighbors('disable'), 'end');
    await lab.pass(SETTLED);
    expect(await learnt(spokes[1])).toEqual([]);
    await play(hub, 'config router bgp', 'set cluster-id 9.9.0.7', ...neighbors('enable'), 'end');
    await lab.pass(SETTLED);
    expect(await play(spokes[1], 'show ip bgp 172.20.1.0')).toContain('Originator: 1.1.1.1, Cluster list: 9.9.0.7');
    await play(hub, 'config router bgp', 'set client-to-client-reflection disable', 'end');
    await lab.pass(SETTLED);
    expect(await learnt(spokes[1])).toEqual([]);
  });
});

describe('a route reflector of VPNv4', () => {
  const site = (n: number): string[] => [
    'ip vrf RED', 'rd 65000:1', 'route-target export 65000:1', 'route-target import 65000:1', 'exit', 'interface GigabitEthernet0/1', 'ip vrf forwarding RED', `ip address 192.168.${n}.1 255.255.255.0`, 'no shutdown', 'exit',
    `ip route 10.0.0.0 255.255.0.0 10.0.${n}.1`, 'router bgp 65000', `bgp router-id ${n}.${n}.${n}.${n}`, `neighbor 10.0.${n}.1 remote-as 65000`,
    'address-family vpnv4', `neighbor 10.0.${n}.1 activate`, `neighbor 10.0.${n}.1 send-community extended`, 'exit-address-family', 'address-family ipv4 vrf RED', 'redistribute connected', 'exit-address-family',
  ];

  it.each([['witness: keeps the customer routes of a peer to itself without a client', false], ['passes them to its clients with their next hop', true]])('%s', async (_, reflects) => {
    const lab = new AsaRoutingLab();
    const hub = await lab.router('RR', { 'GigabitEthernet0/0': '10.0.1.1', 'GigabitEthernet0/1': '10.0.2.1' }, 'router bgp 65000', 'bgp router-id 9.9.9.9', 'neighbor 10.0.1.2 remote-as 65000', 'neighbor 10.0.2.2 remote-as 65000',
      'address-family vpnv4', ...[1, 2].flatMap((n) => [`neighbor 10.0.${n}.2 activate`, ...(reflects ? [`neighbor 10.0.${n}.2 route-reflector-client`] : [])]), 'exit-address-family');
    const edges = [await lab.router('PE1', { 'GigabitEthernet0/0': '10.0.1.2' }, ...site(1)), await lab.router('PE2', { 'GigabitEthernet0/0': '10.0.2.2' }, ...site(2))];
    edges.forEach((edge, at) => {
      lab.cable(hub, `GigabitEthernet0/${at}`, edge, 'GigabitEthernet0/0');
      lab.cable(edge, 'GigabitEthernet0/1', new LinuxPC('linux-pc', `CE${at}`, 0, 0), 'eth0');
    });
    await lab.pass(SETTLED);
    expect(hub.getBGPEngine().vpnSpeaker()!.receivedCount('10.0.1.2')).toBe(1);
    const imported = edges[1].getBGPEngine().vpnSpeaker()!.paths().filter(({ source }) => source === 'ibgp');
    expect(imported.map(({ network, nextHop, originatorId, clusterList }) => ({ network: String(network), nextHop, originatorId, clusterList })))
      .toEqual(reflects ? [{ network: '192.168.1.0', nextHop: '10.0.1.2', originatorId: '1.1.1.1', clusterList: ['9.9.9.9'] }] : []);
    expect((await play(edges[1], 'show ip route vrf RED')).includes('192.168.1.0')).toBe(reflects);
  });
});

describe('the attributes of the reflection', () => {
  const attributes = { origin: 'igp', asPath: [], nextHop: '10.0.1.2', localPref: 100, originatorId: '1.1.1.1', clusterList: ['9.9.9.9', '0.0.0.7'] } as const;

  it('travel as the optional non-transitive attributes 9 and 10', () => {
    const bytes = encodeBgpMessage({ type: 'bgp', message: 'update', withdrawn: [], announced: [{ network: '172.20.1.0', prefixLength: 24 }], attributes });
    const text = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    expect(text).toContain('80090401010101');
    expect(text).toContain('800a080909090900000007');
    expect(new BgpStreamDecoder().push(bytes)).toMatchObject([{ attributes }]);
  });

  it('decide between equal paths: the originator, then the shorter cluster list', () => {
    const path = (own: Partial<BgpRankedPath>): BgpRankedPath => ({
      weight: 0, localPref: 100, locallyOriginated: false, asPath: [], origin: 'igp', med: 0, isEbgp: false, peerRouterId: '5.5.5.5', peerIp: '10.0.0.5', ...own,
    });
    expect(compareBgpPaths(path({ peerRouterId: '9.9.9.9', originatorId: '1.1.1.1' }), path({}))).toBeLessThan(0);
    expect(compareBgpPaths(path({ originatorId: '1.1.1.1', clusterList: ['7.7.7.7', '8.8.8.8'] }), path({ originatorId: '1.1.1.1', clusterList: ['7.7.7.7'], peerIp: '10.0.0.9' }))).toBeGreaterThan(0);
  });
});
