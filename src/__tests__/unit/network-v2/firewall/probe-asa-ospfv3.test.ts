/*
 * OSPFv3 on the ASA, on the engine shared by the routers and the FortiGate, facing a simulated IOS router.
 * Authority: ASA command reference (ipv6 router ospf, ipv6 ospf area, cost, priority, hello-interval, network, mtu-ignore,
 * area, redistribute, default-information originate, summary-prefix, passive-interface, show ipv6 ospf and its views).
 * On the previous sources every case falls but the witness (without OSPFv3 nothing is learnt).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { AsaFirewall } from '@/network/devices/firewall/vendors/asa/AsaFirewall';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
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
  for (let at = 0; at < count; at++) {
    clock.advance(1000);
    for (let turn = 0; turn < 2; turn++) await new Promise((resolve) => { setImmediate(resolve); });
  }
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const ON_LINK = ['ipv6 router ospf 1', 'router-id 1.1.1.1', 'exit', 'interface GigabitEthernet0/0', 'ipv6 ospf 1 area 0', 'exit'];

async function lab(...settings: string[]) {
  const fw = new AsaFirewall('firewall-cisco', 'HQ', 0, 0);
  const router = new CiscoRouter('R1', 0, 0);
  new Cable('r').connect(fw.getPort('GigabitEthernet0/0')!, router.getPort('GigabitEthernet0/0')!);
  await type(fw, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'nameif inside', 'ipv6 address 2001:db8:1::1/64', 'no shutdown',
    'interface GigabitEthernet0/1', 'nameif dmz', 'ipv6 address 2001:db8:2::1/64', 'no shutdown', 'exit', ...settings);
  await type(router, 'enable', 'configure terminal', 'ipv6 unicast-routing', 'ipv6 router ospf 1', 'router-id 2.2.2.2', 'exit', 'interface GigabitEthernet0/0', 'ipv6 address 2001:db8:1::2/64', 'ipv6 ospf 1 area 0', 'no shutdown', 'exit',
    'interface Loopback0', 'ipv6 address 2001:db8:99::1/64', 'ipv6 ospf 1 area 0', 'end');
  await seconds(60);
  return { fw, router };
}

describe('the adjacency', () => {
  it('witness: without OSPFv3 nothing is learnt', async () => {
    const { fw } = await lab();
    expect(await type(fw, 'show ipv6 route')).not.toMatch(/\nO /);
  });

  it('becomes full and brings the routes of the neighbour', async () => {
    const { fw } = await lab(...ON_LINK);
    expect(await type(fw, 'show ipv6 ospf neighbor')).toMatch(/^Neighbor ID +Pri +State +Dead Time +Interface ID +Interface\n2\.2\.2\.2 +1 +FULL\/(?:DR|BDR) +00:00:\d\d +\d+ +inside$/);
    expect(await type(fw, 'show ipv6 route ospf')).toMatch(/\nO {3}2001:db8:99::(?:1\/128|\/64) \[110\/\d+\]\n {5}via fe80::[0-9a-f:]+, inside/);
    expect(await type(fw, 'show ipv6 ospf')).toMatch(/^ Routing Process "ospfv3 1" with ID 1\.1\.1\.1\n/);
    expect(await type(fw, 'show ipv6 ospf interface inside')).toMatch(/^inside is up, line protocol is up\n {2}Link Local Address FE80::[0-9A-F:]+, Interface ID \d+[^\n]*\n {2}Area 0(?:\.0\.0\.0)?, Process ID 1, Instance ID 0, Router ID 1\.1\.1\.1\n {2}Network Type BROADCAST, Cost: 10\n/);
    expect(await type(fw, 'show ipv6 ospf database')).toMatch(/Router Link States[\s\S]*Link \(Type-8\) Link States[\s\S]* inside/);
  });

  it('follows the timers, the passive interfaces and the network type', async () => {
    const { fw } = await lab(...ON_LINK, 'interface GigabitEthernet0/0', 'ipv6 ospf hello-interval 5', 'exit');
    expect(await type(fw, 'show ipv6 ospf neighbor')).not.toContain('2.2.2.2');
    await type(fw, 'interface GigabitEthernet0/0', 'no ipv6 ospf hello-interval', 'exit');
    await seconds(60);
    expect(await type(fw, 'show ipv6 ospf neighbor')).toContain('2.2.2.2');
    await type(fw, 'ipv6 router ospf 1', 'passive-interface inside', 'exit');
    await seconds(45);
    expect(await type(fw, 'show ipv6 ospf neighbor')).not.toContain('2.2.2.2');
  });
});

describe('what it announces', () => {
  it('redistributes through a metric and a type, and originates a default route', async () => {
    const { fw, router } = await lab(...ON_LINK, 'ipv6 route dmz 2001:db8:77::/48 2001:db8:2::9', 'ipv6 router ospf 1', 'redistribute static metric 33 metric-type 1', 'default-information originate always metric 7', 'exit');
    const routes = await type(router, 'show ipv6 route ospf');
    expect(routes).toMatch(/OE1 +2001:DB8:77::\/48 \[110\/34\]/);
    expect(routes).toMatch(/OE2 +::\/0 \[110\/7\]/);
    await type(fw, 'ipv6 router ospf 1', 'no redistribute static', 'no default-information originate', 'exit');
    await seconds(60);
    expect(await type(router, 'show ipv6 route ospf')).not.toContain('2001:DB8:77::');
  });

  it('does not announce the network of an interface that is down', async () => {
    const { router } = await lab(...ON_LINK, 'interface GigabitEthernet0/1', 'ipv6 ospf 1 area 0', 'ipv6 ospf cost 5', 'exit');
    const routes = await type(router, 'show ipv6 route ospf');
    expect(routes.includes('2001:DB8:2::/64')).toBe(false);
  });
});

describe('the configuration', () => {
  const FULL = ['ipv6 router ospf 1', 'router-id 1.1.1.1', 'area 2 stub no-summary', 'area 2 default-cost 9', 'area 0 range 2001:db8:40::/44', 'passive-interface dmz', 'redistribute connected metric 5 tag 9', 'summary-prefix 2001:db8:70::/44 not-advertise', 'exit',
    'interface GigabitEthernet0/0', 'ipv6 ospf 1 area 0', 'ipv6 ospf priority 7', 'ipv6 ospf network point-to-point non-broadcast', 'ipv6 ospf mtu-ignore', 'exit'];

  it('is rendered whole and comes back from the topology', async () => {
    const { fw } = await lab(...FULL);
    const running = await type(fw, 'show running-config');
    expect(running).toContain(['ipv6 router ospf 1', ' router-id 1.1.1.1', ' area 2 stub no-summary', ' area 2 default-cost 9', ' area 0 range 2001:db8:40::/44', ' passive-interface dmz', ' log-adjacency-changes', ' redistribute connected metric 5 tag 9', ' summary-prefix 2001:db8:70::/44 not-advertise', '!'].join('\n'));
    expect(running).toContain(' ipv6 ospf priority 7\n ipv6 ospf mtu-ignore\n ipv6 ospf network point-to-point non-broadcast\n ipv6 ospf 1 area 0\n');
    const twin = [...(await importTopology(JSON.parse(JSON.stringify(exportTopology('t', new Map([[fw.getId(), fw]]), []))))).deviceInstances.values()][0] as AsaFirewall;
    await type(twin, 'enable', 'configure terminal');
    expect(await type(twin, 'show running-config ipv6')).toBe(await type(fw, 'show running-config ipv6'));
    expect(await type(twin, 'show running-config interface GigabitEthernet0/0')).toBe(await type(fw, 'show running-config interface GigabitEthernet0/0'));
  });

  it('refuses nonsense and disappears with its process', async () => {
    const { fw } = await lab(...ON_LINK);
    await type(fw, 'ipv6 router ospf 1');
    expect(fw.getPrompt()).toBe('HQ(config-rtr)#');
    for (const line of ['router-id 300.1.1.1', 'area 0 stub', 'area 1 other', 'passive-interface nowhere', 'summary-prefix 10.0.0.0/8', 'no redistribute static']) expect(await type(fw, line), line).toMatch(REFUSED);
    await type(fw, 'exit');
    await type(fw, 'ipv6 router ospf 2', 'exit');
    expect(await type(fw, 'ipv6 router ospf 3')).toMatch(REFUSED);
    await type(fw, 'no ipv6 router ospf 2');
    await type(fw, 'no ipv6 router ospf 1');
    expect(await type(fw, 'show ipv6 ospf neighbor')).toBe('');
    expect(await type(fw, 'show ipv6 route')).not.toMatch(/\nO /);
  });
});
