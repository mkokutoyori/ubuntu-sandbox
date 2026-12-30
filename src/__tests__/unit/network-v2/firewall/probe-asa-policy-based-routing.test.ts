/*
 * Prefix lists, route maps, policy based routing and route maps in redistribution on the ASA.
 * Authority: ASA command reference (prefix-list, route-map, match ip address, match metric, match route-type, set ip next-hop,
 * set ip next-hop verify-availability, set ip default next-hop, set interface, set metric, policy-route, show prefix-list,
 * show route-map, show policy-route).
 * On the previous sources every case falls but the witness (ordinary routing).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

interface Cli { executeCommand(line: string): Promise<string> }

const REFUSED = /ERROR: %/;
let clock: VirtualTimeScheduler;

async function type(device: Cli, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function seconds(count: number): Promise<void> {
  for (let at = 0; at < count * 2; at++) {
    clock.advance(500);
    for (let turn = 0; turn < 4; turn++) await new Promise((resolve) => { setImmediate(resolve); });
  }
}

async function meanwhile<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => { done = true; });
  while (!done) {
    clock.advance(500);
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  return run;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const TARGET = '198.51.100.1';

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const [pc, first, second] = ['PC', 'ISP1', 'ISP2'].map((name) => new LinuxPC('linux-pc', name, 0, 0));
  [pc, first, second].forEach((host, at) => { new Cable(`c${at}`).connect(fw.getPort(`GigabitEthernet0/${at}`)!, host.getPort('eth0')!); });
  await type(pc, 'sudo ip addr add 10.0.1.10/24 dev eth0', 'sudo ip link set eth0 up', 'sudo ip route add default via 10.0.1.1');
  for (const [host, net] of [[first, '10.1.1'], [second, '10.2.2']] as const) {
    await type(host, `sudo ip addr add ${net}.2/24 dev eth0`, 'sudo ip link set eth0 up', `sudo ip addr add ${TARGET}/32 dev lo`, `sudo ip route add default via ${net}.1`);
  }
  await type(fw, 'enable', 'configure terminal');
  for (const [at, name, level, net] of [[0, 'inside', 100, '10.0.1'], [1, 'isp1', 0, '10.1.1'], [2, 'isp2', 0, '10.2.2']] as const) {
    await type(fw, `interface GigabitEthernet0/${at}`, `nameif ${name}`, `security-level ${level}`, `ip address ${net}.1 255.255.255.0`, 'no shutdown', 'exit');
  }
  await type(fw, 'route isp1 0.0.0.0 0.0.0.0 10.1.1.2', 'policy-map global_policy', 'class inspection_default', 'inspect icmp', 'exit', 'exit', ...settings);
  return { fw, pc, first, second };
}

async function exitTaken(fw: AsaFirewall, destination = TARGET, port = 80): Promise<string | undefined> {
  return /output-interface: ([^\s(]+)/.exec(await type(fw, `packet-tracer input inside tcp 10.0.1.10 40000 ${destination} ${port}`))?.[1];
}

const PBR = ['access-list WEB extended permit tcp any any eq 80', 'route-map PBR permit 10', 'match ip address WEB', 'set ip next-hop 10.2.2.2', 'exit', 'interface GigabitEthernet0/0', 'policy-route route-map PBR', 'exit'];

describe('policy based routing', () => {
  it('witness: the routing table alone decides', async () => {
    const { fw } = await lab();
    expect(await exitTaken(fw)).toBe('isp1');
  });

  it('sends what the list permits to the next hop, the rest to the table', async () => {
    const { fw, pc, second } = await lab(...PBR);
    expect(await exitTaken(fw)).toBe('isp2');
    expect(await exitTaken(fw, TARGET, 443)).toBe('isp1');
    expect(await type(fw, `packet-tracer input inside tcp 10.0.1.10 40000 ${TARGET} 80`)).toMatch(/Type: PBR-LOOKUP\nSubtype: policy-route\nResult: ALLOW\nConfig:\nroute-map PBR permit 10\n match ip address WEB\n set ip next-hop 10\.2\.2\.2\n/);
    await type(fw, 'access-list WEB extended permit icmp any any');
    const seen = second.getPort('eth0')!.getCounters().framesIn;
    expect(await meanwhile(type(pc, `ping -c 1 -W 1 ${TARGET}`))).toContain(' 0% packet loss');
    expect(second.getPort('eth0')!.getCounters().framesIn).toBeGreaterThan(seen);
  });

  it('a deny clause and an unreachable next hop give the packet back to the table', async () => {
    const { fw } = await lab(...PBR);
    await type(fw, 'route-map PBR deny 5', 'match ip address WEB', 'exit');
    expect(await exitTaken(fw)).toBe('isp1');
    await type(fw, 'no route-map PBR deny 5');
    expect(await exitTaken(fw)).toBe('isp2');
    await type(fw, 'interface GigabitEthernet0/2', 'shutdown', 'exit');
    expect(await exitTaken(fw)).toBe('isp1');
  });

  it('a default next hop only serves the destinations without an explicit route', async () => {
    const { fw } = await lab('route isp1 203.0.113.0 255.255.255.0 10.1.1.2', 'route-map D permit 10', 'set ip default next-hop 10.2.2.2', 'exit', 'interface GigabitEthernet0/0', 'policy-route route-map D', 'exit');
    expect(await exitTaken(fw)).toBe('isp2');
    expect(await exitTaken(fw, '203.0.113.9')).toBe('isp1');
  });

  it('set interface follows the route of that interface, Null0 drops', async () => {
    const { fw } = await lab('route isp2 0.0.0.0 0.0.0.0 10.2.2.2 200', 'route-map I permit 10', 'set interface isp2', 'exit', 'interface GigabitEthernet0/0', 'policy-route route-map I', 'exit');
    expect(await exitTaken(fw)).toBe('isp2');
    await type(fw, 'route-map I permit 10', 'no set interface isp2', 'set interface Null0', 'exit');
    expect(await type(fw, `packet-tracer input inside tcp 10.0.1.10 40000 ${TARGET} 80`)).toMatch(/Action: drop/);
  });

  it('a verified next hop follows its tracked object', async () => {
    const { fw, second } = await lab('sla monitor 1', 'type echo protocol ipIcmpEcho 10.2.2.2 interface isp2', 'timeout 1000', 'frequency 2', 'exit', 'sla monitor schedule 1 life forever start-time now', 'track 1 rtr 1 reachability',
      'route-map V permit 10', 'set ip next-hop verify-availability 10.2.2.2 1 track 1', 'exit', 'interface GigabitEthernet0/0', 'policy-route route-map V', 'exit');
    await seconds(3);
    expect(await exitTaken(fw)).toBe('isp2');
    await type(second, 'sudo sysctl -w net.ipv4.icmp_echo_ignore_all=1');
    await seconds(5);
    expect(await exitTaken(fw)).toBe('isp1');
  });

  it('marks the packets it steers', async () => {
    const { fw, pc } = await lab('route-map M permit 10', 'set ip next-hop 10.2.2.2', 'set ip dscp af21', 'exit', 'interface GigabitEthernet0/0', 'policy-route route-map M', 'exit', 'capture C interface isp2');
    await meanwhile(type(pc, `ping -c 2 -W 1 ${TARGET}`));
    expect((await type(fw, 'show capture C dump')).match(/\b4548 /g)).toHaveLength(4);
  });
});

describe('the lists and the maps', () => {
  it('numbers, renders and removes the entries of a prefix list', async () => {
    const { fw } = await lab('prefix-list P permit 10.0.0.0/8 le 24', 'prefix-list P seq 20 deny 192.168.0.0/16 ge 24', 'prefix-list P permit 172.16.0.0/12', 'prefix-list P description Allowed networks');
    expect((await type(fw, 'show running-config prefix-list')).split('\n')).toEqual([
      'prefix-list P description Allowed networks', 'prefix-list P seq 5 permit 10.0.0.0/8 le 24', 'prefix-list P seq 20 deny 192.168.0.0/16 ge 24', 'prefix-list P seq 25 permit 172.16.0.0/12']);
    expect(await type(fw, 'show prefix-list')).toBe('prefix-list P: 3 entries\n   seq 5 permit 10.0.0.0/8 le 24\n   seq 20 deny 192.168.0.0/16 ge 24\n   seq 25 permit 172.16.0.0/12');
    expect(await type(fw, 'show prefix-list summary')).toMatch(/^Prefix-list with the last deletion\/insertion: P\nprefix-list P: {3}Description: Allowed networks\n {3}count: 3, range entries: 2, sequences: 5 - 25, refcount: \d+$/);
    expect(await type(fw, 'show prefix-list P 10.1.0.0/16 first-match')).toContain('seq 5 permit');
    await type(fw, 'no prefix-list P seq 20 deny 192.168.0.0/16 ge 24');
    expect(await type(fw, 'show prefix-list')).toContain('P: 2 entries');
    for (const line of ['prefix-list P permit 10.0.0.0/33', 'prefix-list P permit 10.0.0.0/8 ge 8', 'prefix-list P allow 10.0.0.0/8', 'prefix-list P permit 10.0.0.0/8 ge 24 le 16']) expect(await type(fw, line), line).toMatch(REFUSED);
  });

  it('shows the clauses of a route map and refuses what does not exist', async () => {
    const { fw } = await lab(...PBR, 'route-map PBR permit 20', 'set metric 10000 60 100 1 1500', 'exit');
    expect(await type(fw, 'show route-map PBR')).toBe('route-map PBR, permit, sequence 10\n  Match clauses:\n    ip address (access-lists): WEB\n  Set clauses:\n    ip next-hop 10.2.2.2\nroute-map PBR, permit, sequence 20\n  Match clauses:\n  Set clauses:\n    metric 10000 60 100 1 1500');
    expect(await type(fw, 'show policy-route')).toMatch(/^Interface +Route map\nGigabitEthernet0\/0 +PBR$/);
    await type(fw, 'route-map PBR permit 30');
    for (const line of ['match ip address MISSING', 'match interface dmz', 'set ip next-hop 300.1.1.1', 'set metric-type type-3', 'set ip dscp af99', 'match route-type other']) expect(await type(fw, line), line).toMatch(REFUSED);
  });

  it('comes back from the topology with its bindings and follows the interface names', async () => {
    const { fw } = await lab(...PBR, 'interface GigabitEthernet0/1', 'policy-route cost 5', 'exit', 'route-map I permit 10', 'set interface isp2', 'exit');
    await type(fw, 'interface GigabitEthernet0/2', 'nameif backup', 'exit');
    expect(await type(fw, 'show running-config route-map')).toContain('set interface backup');
    const twin = [...(await importTopology(JSON.parse(JSON.stringify(exportTopology('t', new Map([[fw.getId(), fw]]), []))))).deviceInstances.values()][0] as AsaFirewall;
    await type(twin, 'enable', 'configure terminal');
    for (const view of ['show running-config route-map', 'show running-config interface GigabitEthernet0/0', 'show running-config interface GigabitEthernet0/1']) expect(await type(twin, view)).toBe(await type(fw, view));
    expect(await type(twin, 'show policy-route')).toContain('PBR');
    await type(fw, 'clear configure route-map');
    expect(await type(fw, 'show running-config route-map')).toBe('');
  });
});

describe('redistribution through a route map', () => {
  async function neighbours(...settings: string[]) {
    const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
    const router = new CiscoRouter('R1', 0, 0);
    new Cable('r').connect(fw.getPort('GigabitEthernet0/0')!, router.getPort('GigabitEthernet0/0')!);
    await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ip address 10.0.1.1 255.255.255.0', 'no shutdown', 'exit',
      'route inside 172.16.1.0 255.255.255.0 10.0.1.9', 'route inside 172.16.2.0 255.255.255.0 10.0.1.9', ...settings);
    await type(router, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.1.2 255.255.255.0', 'no shutdown', 'exit', 'router ospf 1', 'network 10.0.1.0 0.0.0.255 area 0', 'end');
    await seconds(60);
    return { fw, router };
  }

  it('filters the routes and sets their metric and type', async () => {
    const { fw, router } = await neighbours('prefix-list ONE permit 172.16.1.0/24', 'route-map R permit 10', 'match ip address prefix-list ONE', 'set metric 77', 'set metric-type type-1', 'exit',
      'router ospf 1', 'network 10.0.1.0 255.255.255.0 area 0', 'redistribute static subnets route-map R', 'exit');
    expect(await type(fw, 'show running-config router')).toContain(' redistribute static subnets route-map R');
    const routes = await type(router, 'show ip route');
    expect(routes).toMatch(/O E1 +172\.16\.1\.0(?:\/24)? \[110\/78\]/);
    expect(routes).not.toContain('172.16.2.0');
    await type(fw, 'route-map R permit 20', 'set metric 5', 'exit');
    await seconds(10);
    expect(await type(router, 'show ip route')).toMatch(/O E2 +172\.16\.2\.0(?:\/24)? \[110\/5\]/);
  });

  it('a standard access list matches the network of the route', async () => {
    const { router } = await neighbours('access-list NET standard permit 172.16.2.0 255.255.255.0', 'route-map R permit 10', 'match ip address NET', 'exit', 'router ospf 1', 'network 10.0.1.0 255.255.255.0 area 0', 'redistribute static subnets route-map R', 'exit');
    const routes = await type(router, 'show ip route');
    expect(routes).toContain('172.16.2.0');
    expect(routes).not.toContain('172.16.1.0');
  });
});
