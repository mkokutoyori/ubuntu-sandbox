/*
 * EVPN routes that cross a spine: reflection inside an AS, relay between AS. VPNv4 routes that cross a confederation.
 *
 * Authorities. RFC 4456 (route reflection), RFC 7432 (EVPN routes, MAC mobility), RFC 4364 section 4.3.2 (a route reflector keeps the routes whose route targets it
 * does not import), RFC 5065; Cisco IOS IP Routing: BGP Command Reference (neighbor route-reflector-client, with its `address-family l2vpn evpn` example, neighbor
 * next-hop-unchanged [allpaths], bgp cluster-id); Cisco IOS XE 17.15 Catalyst 9600 Command Reference (rewrite-evpn-rt-asn).
 *
 * Before the change a switch announced its own EVPN routes only, whatever it had learnt: the leaves of a spine never heard of each other. Measured on 3cc58dcf4:
 * six of the seven cases fall, the witness passes.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { AsaRoutingLab, play } from '@/__tests__/support/asaRoutingLab';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const configure = (sw: CiscoSwitch, ...lines: string[]): Promise<string> => play(sw, 'enable', 'configure terminal', ...lines, 'end');
const address = (own: string): string[] => ['interface Vlan1', `ip address ${own} 255.255.255.0`, 'no shutdown', 'exit'];

const leaf = (own: string, asn: number, spineAs: number): string[] => [
  'vlan 10', 'exit', ...address(own),
  `router bgp ${asn}`, `bgp router-id ${own}`, `neighbor 10.0.0.9 remote-as ${spineAs}`, 'address-family l2vpn evpn', 'neighbor 10.0.0.9 activate', 'exit-address-family', 'exit',
  'l2vpn evpn instance 101 vlan-based', 'encapsulation vxlan', 'exit', 'vlan configuration 10', 'member evpn-instance 101 vni 10101', 'exit',
  'interface nve1', 'source-interface Vlan1', 'host-reachability protocol bgp', 'member vni 10101 ingress-replication', 'exit',
  'interface FastEthernet0/2', 'switchport mode access', 'switchport access vlan 10', 'exit',
];

async function fabric(asns: readonly [spine: number, left: number, right: number], ...family: string[]) {
  const [spine, left, right] = ['SPINE', 'L1', 'L2'].map((name) => new CiscoSwitch('switch-cisco', name, 6));
  const [h1, h2] = ['H1', 'H2'].map((name) => new LinuxPC('linux-pc', name, 0, 0));
  for (const device of [spine, left, right, h1, h2]) device.powerOn();
  new Cable('a').connect(spine.getPort('FastEthernet0/1')!, left.getPort('FastEthernet0/1')!);
  new Cable('b').connect(spine.getPort('FastEthernet0/3')!, right.getPort('FastEthernet0/1')!);
  new Cable('c').connect(h1.getPorts()[0], left.getPort('FastEthernet0/2')!);
  new Cable('d').connect(h2.getPorts()[0], right.getPort('FastEthernet0/2')!);
  await configure(spine, ...address('10.0.0.9'), `router bgp ${asns[0]}`, 'bgp router-id 10.0.0.9', `neighbor 10.0.0.1 remote-as ${asns[1]}`, `neighbor 10.0.0.2 remote-as ${asns[2]}`,
    'address-family l2vpn evpn', 'neighbor 10.0.0.1 activate', 'neighbor 10.0.0.2 activate', ...family);
  await configure(left, ...leaf('10.0.0.1', asns[1], asns[0]));
  await configure(right, ...leaf('10.0.0.2', asns[2], asns[0]));
  for (const [host, ip] of [[h1, '10.10.10.1'], [h2, '10.10.10.2']] as const) await play(host, 'sudo ip link set eth0 up', `sudo ip addr add ${ip}/24 dev eth0`);
  const settle = async (): Promise<void> => { for (const sw of [spine, left, right, spine, left, right]) await play(sw, 'show bgp l2vpn evpn summary'); };
  await settle();
  const change = async (...lines: string[]): Promise<void> => { await configure(spine, `router bgp ${asns[0]}`, ...lines); await settle(); };
  return { spine, left, right, h1, h2, change, settle };
}

const heard = (sw: CiscoSwitch): string[] => sw.getSwitchBgp().evpnRoutes().filter(({ route }) => route.routeType === 3).map(({ nextHop }) => nextHop).sort();
const pings = async (from: LinuxPC, to: string): Promise<boolean> => /1 received/.test(await play(from, `ping -c 1 -W 1 ${to}`));
const REFLECTOR = ['neighbor 10.0.0.1 route-reflector-client', 'neighbor 10.0.0.2 route-reflector-client'];
const INSIDE = [65000, 65000, 65000] as const;
const OUTSIDE = [65000, 65001, 65002] as const;

describe('EVPN through a spine of the same AS', () => {
  it('witness: without a client the leaves do not hear of each other', async () => {
    const { spine, left, right, h1 } = await fabric(INSIDE, 'retain route-target all');
    expect(heard(spine)).toEqual(['10.0.0.1', '10.0.0.2']);
    expect([heard(left), heard(right)]).toEqual([[], []]);
    expect(await pings(h1, '10.10.10.2')).toBe(false);
  });

  it('a reflector keeps every route, passes them with their next hop, and the hosts talk', async () => {
    const { spine, left, right, h1, h2 } = await fabric(INSIDE, ...REFLECTOR);
    expect([heard(left), heard(right)]).toEqual([['10.0.0.2'], ['10.0.0.1']]);
    expect(right.getSwitchBgp().evpnRoutes().find(({ route }) => route.routeType === 3)).toMatchObject({ originatorId: '10.0.0.1', clusterList: ['10.0.0.9'] });
    expect(await pings(h1, '10.10.10.2')).toBe(true);
    expect(await pings(h2, '10.10.10.1')).toBe(true);
    const configuration = await play(spine, 'show running-config');
    for (const line of REFLECTOR) expect(configuration).toContain(`  ${line}`);
  });

  it('withdraws what it reflected when the client leaves or the session closes', async () => {
    const { left, right, change } = await fabric(INSIDE, ...REFLECTOR);
    await change('address-family l2vpn evpn', ...REFLECTOR.map((line) => `no ${line}`));
    expect([heard(left), heard(right)]).toEqual([[], []]);
    await change('address-family l2vpn evpn', ...REFLECTOR);
    expect(heard(right)).toEqual(['10.0.0.1']);
    await change('neighbor 10.0.0.1 shutdown');
    expect(heard(right)).toEqual([]);
  });

  it('marks the routes with the cluster, and refuses the client of another AS', async () => {
    const { right, change } = await fabric(INSIDE, ...REFLECTOR);
    await change('bgp cluster-id 9.9.9.9');
    expect(right.getSwitchBgp().evpnRoutes()[0]).toMatchObject({ clusterList: ['9.9.9.9'] });
    const outside = await fabric(OUTSIDE);
    expect(await play(outside.spine, 'configure terminal', 'router bgp 65000', 'address-family l2vpn evpn', REFLECTOR[0])).toContain('%');
  });
});

describe('EVPN through a spine of another AS', () => {
  const KEPT = ['neighbor 10.0.0.1 next-hop-unchanged', 'neighbor 10.0.0.2 next-hop-unchanged'];

  it('names the spine as the next hop, unless the next hop is kept for all paths', async () => {
    const { right, change, settle } = await fabric(OUTSIDE, 'retain route-target all');
    await configure(right, 'router bgp 65002', 'address-family l2vpn evpn', 'retain route-target all', 'end', 'clear ip bgp *');
    await change('neighbor 10.0.0.2 shutdown');
    await change('no neighbor 10.0.0.2 shutdown');
    expect(heard(right)).toEqual(['10.0.0.9']);
    expect(right.getSwitchBgp().evpnRoutes()[0].asPath).toEqual([65000, 65001]);
    await change('address-family l2vpn evpn', ...KEPT);
    expect(heard(right)).toEqual(['10.0.0.9']);
    await change('address-family l2vpn evpn', ...KEPT.map((line) => `${line} allpaths`));
    await settle();
    expect(heard(right)).toEqual(['10.0.0.1']);
  });

  it('rewrite-evpn-rt-asn puts the own AS in the automatic route targets of the routes of types 2 and 5', async () => {
    const { left, right, h1, h2, change, settle } = await fabric(OUTSIDE, 'retain route-target all', ...KEPT.map((line) => `${line} allpaths`));
    const macs = (): boolean[] => [left, right].map((sw) => sw.getSwitchBgp().evpnRoutes().some(({ route, imported }) => route.routeType === 2 && imported));
    await pings(h1, '10.10.10.2');
    await pings(h2, '10.10.10.1');
    await settle();
    expect(macs()).toEqual([false, false]);
    for (const [leafSwitch, asn] of [[left, 65001], [right, 65002]] as const) await configure(leafSwitch, `router bgp ${asn}`, 'address-family l2vpn evpn', 'rewrite-evpn-rt-asn');
    await change();
    await settle();
    expect(macs()).toEqual([true, true]);
    expect(await play(left, 'show running-config')).toContain('  rewrite-evpn-rt-asn');
  });
});

describe('VPNv4 through a confederation', () => {
  const edge = (n: number, asn: number): string[] => [
    'ip vrf RED', 'rd 65000:1', 'route-target export 65000:1', 'route-target import 65000:1', 'exit', 'interface GigabitEthernet0/1', 'ip vrf forwarding RED', `ip address 192.168.${n}.1 255.255.255.0`, 'no shutdown', 'exit',
    `router bgp ${asn}`, `bgp router-id ${n}.${n}.${n}.${n}`, 'bgp confederation identifier 100', 'bgp confederation peers 65009', `neighbor 10.0.${n}.1 remote-as 65009`,
    'address-family vpnv4', `neighbor 10.0.${n}.1 activate`, `neighbor 10.0.${n}.1 send-community extended`, 'exit-address-family', 'address-family ipv4 vrf RED', 'redistribute connected', 'exit-address-family',
  ];

  it('carries the members of the confederation and the local preference', async () => {
    const lab = new AsaRoutingLab();
    const middle = await lab.router('MID', { 'GigabitEthernet0/0': '10.0.1.1', 'GigabitEthernet0/1': '10.0.2.1' }, 'router bgp 65009', 'bgp router-id 9.9.9.9', 'bgp confederation identifier 100', 'bgp confederation peers 65001 65002',
      'neighbor 10.0.1.2 remote-as 65001', 'neighbor 10.0.2.2 remote-as 65002', 'address-family vpnv4', 'neighbor 10.0.1.2 activate', 'neighbor 10.0.2.2 activate', 'exit-address-family');
    const edges = [await lab.router('PE1', { 'GigabitEthernet0/0': '10.0.1.2' }, ...edge(1, 65001)), await lab.router('PE2', { 'GigabitEthernet0/0': '10.0.2.2' }, ...edge(2, 65002))];
    edges.forEach((router, at) => {
      lab.cable(middle, `GigabitEthernet0/${at}`, router, 'GigabitEthernet0/0');
      lab.cable(router, 'GigabitEthernet0/1', new LinuxPC('linux-pc', `CE${at}`, 0, 0), 'eth0');
    });
    await lab.pass(130);
    const [path] = edges[1].getBGPEngine().vpnSpeaker()!.paths().filter(({ source }) => source !== 'local');
    expect(path).toMatchObject({ asPath: [], confederationPath: [65009, 65001], relation: 'confederation', source: 'ibgp', localPref: 100 });
    expect(String(path.network)).toBe('192.168.1.0');
  });
});
