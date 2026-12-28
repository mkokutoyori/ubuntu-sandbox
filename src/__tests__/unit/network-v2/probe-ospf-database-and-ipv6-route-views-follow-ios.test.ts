/*
 * Probe: `show ip ospf database`, `show ipv6 route`, IPv6 static routes and the cost of a loopback, on a lab of two IOS routers, a VRP router
 * and a FortiGate.
 *
 * Measured before: `show ip ospf database router <id>` ignored its selector and printed the short list; the detailed view existed only behind
 * a `detail` word IOS does not have, and invented lines (`Number of MTRICS`); `show ipv6 route` was one line per route without the local
 * addresses; `ipv6 route <prefix> Null0` answered `% Invalid next-hop address`, `no ipv6 route` did not exist, and the distance typed on an
 * IPv6 static route was printed and never compared; every loopback was advertised with cost 0, so 2.2.2.2/32 read [110/1] where IOS reads
 * [110/2]; the FortiGate printed a frozen `00:00:38` dead time and no role; VRP answered `[110/n]` where its own table says preference 10.
 *
 * Authorities. Captures of real devices: ntc-templates (cisco_ios show_ip_ospf_database_router and _network, show_ipv6_route) and
 * genieparser (ShowIpOspfDatabase, ShowIpOspfDatabaseSummary, ShowIpOspfDatabaseExternal, ShowIpv6RouteUpdated, ShowIpv6RouteSummary,
 * ShowIpv6RouteWord). Selectors: Cisco IOS IP Routing OSPF Command Reference, `show ip ospf database`. FortiGate: administration guide
 * "Basic OSPF example" (358640) and community articles 189487 and 219732.
 *
 * Discriminated on d05f5e575: 11 of 12 fall. The one that passes either way is the WITNESS (the adjacencies of the lab are up).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '../../support/productionDefaults';

interface Typist { executeCommand(line: string): Promise<string> }

const type = async (device: Typist, ...lines: string[]): Promise<string> => {
  const said: string[] = [];
  for (const line of lines) said.push(await device.executeCommand(line));
  return said.filter((text) => text !== '').join('\n');
};

let clock: VirtualTimeScheduler;
beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

async function lab() {
  const [r1, r2] = [new CiscoRouter('R1'), new CiscoRouter('R2')];
  const vrp = new HuaweiRouter('AR');
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  new Cable('1').connect(r1.getPort('GigabitEthernet0/0')!, r2.getPort('GigabitEthernet0/0')!);
  new Cable('2').connect(r1.getPort('GigabitEthernet0/1')!, fgt.getPort('port1')!);
  new Cable('3').connect(r2.getPort('GigabitEthernet0/1')!, vrp.getPort('GE0/0/0')!);
  await type(r1, 'enable', 'configure terminal', 'ipv6 unicast-routing', 'interface Loopback0', 'ip address 1.1.1.1 255.255.255.255', 'ipv6 address 2001:db8:1::1/128',
    'interface g0/0', 'ip address 10.0.0.1 255.255.255.0', 'ipv6 address 2001:db8:12::1/64', 'no shutdown',
    'interface g0/1', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit',
    'router ospf 1', 'router-id 1.1.1.1', 'network 0.0.0.0 255.255.255.255 area 0', 'end');
  await type(r2, 'enable', 'configure terminal', 'ipv6 unicast-routing', 'interface Loopback0', 'ip address 2.2.2.2 255.255.255.255',
    'interface g0/0', 'ip address 10.0.0.2 255.255.255.0', 'ipv6 address 2001:db8:12::2/64', 'no shutdown',
    'interface g0/1', 'ip address 10.0.2.1 255.255.255.0', 'no shutdown', 'exit',
    'ip route 203.0.113.0 255.255.255.0 Null0', 'router ospf 1', 'router-id 2.2.2.2', 'network 0.0.0.0 255.255.255.255 area 0', 'redistribute static subnets', 'end');
  await type(vrp, 'system-view', 'interface LoopBack0', 'ip address 3.3.3.3 255.255.255.255', 'interface GE0/0/0', 'ip address 10.0.2.3 255.255.255.0', 'undo shutdown', 'quit',
    'ospf 1 router-id 3.3.3.3', 'area 0', 'network 0.0.0.0 255.255.255.255', 'return');
  await type(fgt, 'config system interface', 'edit port1', 'set mode static', 'set ip 10.0.1.2 255.255.255.0', 'next', 'end',
    'config router ospf', 'set router-id 4.4.4.4', 'config area', 'edit 0.0.0.0', 'next', 'end', 'config network', 'edit 1', 'set prefix 10.0.1.0 255.255.255.0', 'next', 'end', 'end');
  for (let second = 0; second < 60; second++) {
    clock.advance(1000);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return { r1, r2, vrp, fgt };
}

const ROUTER_LINK = /\n {4}Link connected to: a Stub Network\n {5}\(Link ID\) Network\/subnet number: 2\.2\.2\.2\n {5}\(Link Data\) Network Mask: 255\.255\.255\.255\n {6}Number of MTID metrics: 0\n {7}TOS 0 Metrics: 1$/m;

describe('OSPF database views of IOS', () => {
  it('WITNESS: the adjacencies of the lab are up', async () => {
    const { r1 } = await lab();
    const neighbours = await type(r1, 'show ip ospf neighbor');
    expect(neighbours).toMatch(/2\.2\.2\.2 +1 +FULL/);
    expect(neighbours).toMatch(/4\.4\.4\.4 +1 +FULL/);
  });

  it('the list has the columns of the capture, an 8 digit sequence and a 6 digit checksum, and the tag of an external', async () => {
    const list = await type((await lab()).r1, 'show ip ospf database');
    expect(list).toContain('                Router Link States (Area 0)\n\nLink ID         ADV Router      Age         Seq#       Checksum Link count\n');
    expect(list).toMatch(/^2\.2\.2\.2 {9}2\.2\.2\.2 {9}\d+ +0x8000000\d 0x00[0-9A-F]{4} 3$/m);
    expect(list).toMatch(/Type-5 AS External Link States\n\nLink ID {9}ADV Router {6}Age {9}Seq# {7}Checksum Tag\n203\.0\.113\.0 {5}2\.2\.2\.2 {9}\d+ +0x8000000\d 0x00[0-9A-F]{4} 0$/);
  });

  it('`router` is the detailed view, and a link state ID, adv-router or self-originate narrows it', async () => {
    const { r1 } = await lab();
    const one = await type(r1, 'show ip ospf database router 2.2.2.2');
    expect(one).toMatch(/LS Type: Router Links\n {2}Link State ID: 2\.2\.2\.2\n {2}Advertising Router: 2\.2\.2\.2\n {2}LS Seq Number: 8000000\d\n {2}Checksum: 0x[0-9A-F]+\n {2}Length: 60\n {2}AS Boundary Router\n {2}Number of Links: 3\n/);
    expect(one).toMatch(ROUTER_LINK);
    expect(one).not.toContain('Link State ID: 1.1.1.1');
    expect(await type(r1, 'show ip ospf database router self-originate')).toBe(await type(r1, 'show ip ospf database router adv-router'));
    expect(await type(r1, 'show ip ospf database router adv-router 2.2.2.2')).toBe(one);
  });

  it('`network` and `external` are detailed too', async () => {
    const { r1 } = await lab();
    expect(await type(r1, 'show ip ospf database network')).toMatch(/Link State ID: 10\.0\.0\.\d \(address of Designated Router\)[\s\S]*? {2}Network Mask: \/24\n {8}Attached Router: \d/);
    expect(await type(r1, 'show ip ospf database external')).toMatch(
      /Link State ID: 203\.0\.113\.0 \(External Network Number \)[\s\S]*? {2}Network Mask: \/24\n {8}Metric Type: 2 \(Larger than any link state path\)\n {8}MTID: 0\n {8}Metric: 20\n {8}Forward Address: 0\.0\.0\.0\n {8}External Route Tag: 0$/);
  });

  it('`detail` is not a word of this command, and what `?` offers is', async () => {
    const { r1 } = await lab();
    expect(await type(r1, 'show ip ospf database router detail')).toContain('% Invalid input detected');
    const offered = await type(r1, 'show ip ospf database router ?');
    expect(offered).toMatch(/A\.B\.C\.D[\s\S]*adv-router[\s\S]*self-originate/);
    expect(offered).not.toContain('detail');
  });
});

describe('the cost of a loopback', () => {
  it('IOS and FortiOS add the cost of the interface, VRP does not', async () => {
    const { r1, vrp } = await lab();
    const routes = await type(r1, 'show ip route ospf');
    expect(routes).toMatch(/2\.2\.2\.2 \[110\/2\] via 10\.0\.0\.2/);
    expect(routes).toMatch(/3\.3\.3\.3 \[110\/2\] via 10\.0\.0\.2/);
    expect(await type(vrp, 'display ip routing-table protocol ospf')).toMatch(/^ +2\.2\.2\.2\/32 +OSPF +10 +2 +/m);
  });
});

describe('IPv6 routes of IOS', () => {
  it('the table carries the connected prefix, the local address and the multicast entry in the layout of the capture', async () => {
    const table = await type((await lab()).r1, 'show ipv6 route');
    expect(table).toContain('IPv6 Routing Table - default - 4 entries\nCodes: C - Connected, L - Local, S - Static, U - Per-user Static route');
    expect(table.split('Application\n')[1]).toBe([
      'LC  2001:DB8:1::1/128 [0/0]', '     via Loopback0, receive', 'C   2001:DB8:12::/64 [0/0]', '     via GigabitEthernet0/0, directly connected',
      'L   2001:DB8:12::1/128 [0/0]', '     via GigabitEthernet0/0, receive', 'L   FF00::/8 [0/0]', '     via Null0, receive'].join('\n'));
  });

  it('a route to Null0 is accepted, written back and swallows its traffic', async () => {
    const { r1 } = await lab();
    await type(r1, 'configure terminal', 'ipv6 route ::/0 2001:db8:12::2', 'ipv6 route 2001:db8:dead::/48 Null0', 'end');
    expect(await type(r1, 'show ipv6 route static')).toMatch(/S {3}2001:DB8:DEAD::\/48 \[1\/0\]\n {5}via Null0, directly connected$/);
    expect(await type(r1, 'show running-config | include ipv6 route')).toBe('ipv6 route ::/0 2001:db8:12::2\nipv6 route 2001:db8:dead::/48 Null0');
    const sent: string[] = [];
    r1.getPort('GigabitEthernet0/0')!.attachTap(({ frame }) => {
      const packet = frame.payload as { type?: string; destinationIP?: { toString(): string } };
      if (packet.type === 'ipv6') sent.push(String(packet.destinationIP));
    });
    const ping = r1.executeCommand('ping ipv6 2001:db8:dead::1');
    for (let second = 0; second < 15; second++) { await new Promise((resolve) => setImmediate(resolve)); clock.advance(1000); }
    expect(await ping).toContain('Success rate is 0 percent');
    expect(sent.filter((address) => address.startsWith('2001:db8:dead'))).toEqual([]);
  });

  it('an interface and its next hop are both kept, and an interface may be abbreviated', async () => {
    const { r1 } = await lab();
    await type(r1, 'configure terminal', 'ipv6 route 2001:db8:77::/48 g0/0 FE80::9 150', 'end');
    expect(await type(r1, 'show ipv6 route static')).toContain('S   2001:DB8:77::/48 [150/0]\n     via FE80::9, GigabitEthernet0/0');
    expect(await type(r1, 'show running-config | include ipv6 route')).toBe('ipv6 route 2001:db8:77::/48 GigabitEthernet0/0 fe80::9 150');
  });

  it('the distance decides between two routes for one prefix, and `no ipv6 route` brings the other back', async () => {
    const { r1 } = await lab();
    await type(r1, 'configure terminal', 'ipv6 route 2001:db8:99::/48 Null0 200', 'ipv6 route 2001:db8:99::/48 2001:db8:12::2 10', 'end');
    expect(await type(r1, 'show ipv6 route 2001:db8:99::1')).toBe([
      'Routing entry for 2001:DB8:99::/48', '  Known via "static", distance 10, metric 0', '  Route count is 1/1, share count 0', '  Routing paths:', '    2001:DB8:12::2'].join('\n'));
    await type(r1, 'configure terminal', 'no ipv6 route 2001:db8:99::/48 2001:db8:12::2', 'end');
    expect(await type(r1, 'show ipv6 route static')).toMatch(/S {3}2001:DB8:99::\/48 \[200\/0\]\n {5}via Null0, directly connected$/);
    expect(await type(r1, 'configure terminal', 'no ipv6 route 2001:db8:99::/48', 'no ipv6 route 2001:db8:99::/48')).toContain('% Route not found');
  });

  it('the summary counts every source, 192 and 216 bytes a route, and the prefix lengths', async () => {
    const summary = await type((await lab()).r1, 'show ipv6 route summary');
    expect(summary).toContain('IPv6 routing table name is default(0) global scope - 4 entries');
    expect(summary).toMatch(/^connected {7}1 {11}192 {9}216$/m);
    expect(summary).toMatch(/^Total {11}4 {11}768 {9}864$/m);
    expect(summary).toMatch(/ {2}Number of prefixes:\n {4}\/8: 1, \/64: 1, \/128: 2$/);
  });
});

describe('`get router info ospf neighbor` on the FortiGate', () => {
  it('names the role of the neighbour and counts its dead time down', async () => {
    const { fgt } = await lab();
    const first = await type(fgt, 'get router info ospf neighbor');
    expect(first).toMatch(/^OSPF process 0, VRF 0:\nNeighbor ID {5}Pri {3}State {11}Dead Time {3}Address {9}Interface\n1\.1\.1\.1 {11}1 {3}Full\/DR {9}00:00:\d\d {4}10\.0\.1\.1 {8}port1$/);
    clock.advance(5000);
    const seconds = (view: string): number => Number(/00:00:(\d\d)/.exec(view)?.[1]);
    expect(seconds(first) - seconds(await type(fgt, 'get router info ospf neighbor'))).toBe(5);
  });
});
