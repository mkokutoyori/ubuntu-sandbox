/**
 * The primary of an FGCP cluster copies its kernel routes to the subordinate.
 *
 * Authorities: FortiOS 6.0.0 handbook "Synchronizing kernel routing tables" (the
 * regular table is not synchronised, `get router info kernel` is the same on every
 * unit, `route-ttl` counts from the promotion, `route-wait` delays an update,
 * `route-hold` spaces two updates) and the FortiOS 7.6.7 CLI reference for the
 * ranges and defaults (5-3600 s, 10; 0-3600 s, 0; 0-3600 s, 10).
 *
 * 8 of the 9 cases fall on d6957ed00: a subordinate held no learned route and the
 * three settings did not exist. The one that passes either way is the witness: the
 * primary alone learns the route by OSPF and carries the traffic.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { IPv6Address } from '@/network/core/types';
import { Cable } from '@/network/hardware/Cable';
import { restoreProductionDefaults } from '../../../support/productionDefaults';

interface Cli { executeCommand(line: string): Promise<string> }

const type = async (device: Cli, ...lines: string[]): Promise<string> => {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
};

let clock: VirtualTimeScheduler;

beforeEach(() => {
  restoreProductionDefaults();
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
});

const pass = async (seconds: number): Promise<void> => {
  for (let i = 0; i < seconds; i++) { clock.advance(1000); await new Promise((resolve) => setImmediate(resolve)); }
};

const FAR = '172.20.1.0/24';
const kernel = (unit: FortiGate) => type(unit, 'get router info kernel');
const knows = async (unit: FortiGate, network = FAR): Promise<boolean> => (await kernel(unit)).includes(`->${network} `);

async function cluster(...timers: string[]) {
  const units = [new FortiGate('firewall-fortinet', 'A', 0, 0), new FortiGate('firewall-fortinet', 'B', 0, 0)];
  const router = new CiscoRouter('R1');
  const pc = new LinuxPC('linux-pc', 'PC');
  const [wan, lan] = ['WAN', 'LAN'].map((name) => new GenericSwitch('switch-generic', name, 8, 0, 0));
  const plug = (from: { getPort(name: string): Parameters<Cable['connect']>[0] | undefined }, port: string, to: GenericSwitch, socket: string): Cable => {
    const cable = new Cable(`${port}-${socket}`);
    cable.connect(from.getPort(port)!, to.getPort(socket)!);
    return cable;
  };
  const heartbeat = new Cable('hb');
  heartbeat.connect(units[0].getPort('port5')!, units[1].getPort('port5')!);
  const wanCable = plug(units[0], 'port1', wan, 'eth0');
  plug(units[1], 'port1', wan, 'eth1');
  plug(router, 'GigabitEthernet0/0', wan, 'eth2');
  plug(units[0], 'port2', lan, 'eth0');
  plug(units[1], 'port2', lan, 'eth1');
  plug(pc, 'eth0', lan, 'eth2');
  for (const [index, unit] of units.entries()) {
    await type(unit, 'config system interface',
      'edit "port1"', 'set mode static', 'set ip 10.0.0.1 255.255.255.0', 'config ipv6', 'set ip6-address 2001:db8:1::1/64', 'end', 'next',
      'edit "port2"', 'set mode static', 'set ip 192.168.9.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
      'config firewall policy', 'edit 1', 'set srcintf "port2"', 'set dstintf "port1"', 'set srcaddr "all"', 'set dstaddr "all"',
      'set action accept', 'set schedule "always"', 'set service "ALL"', 'next', 'end',
      'config router ospf', 'set router-id 9.9.9.9', 'set restart-mode graceful-restart', 'config area', 'edit 0.0.0.0', 'next', 'end',
      'config network', 'edit 1', 'set prefix 10.0.0.0 255.255.255.0', 'next', 'edit 2', 'set prefix 192.168.9.0 255.255.255.0', 'next', 'end', 'end',
      'config router ospf6', 'set router-id 9.9.9.9', 'set restart-mode graceful-restart', 'config area', 'edit 0.0.0.0', 'next', 'end',
      'config ospf6-interface', 'edit "p1"', 'set interface "port1"', 'next', 'end', 'end',
      'config system ha', 'set group-name "C"', 'set mode a-p', 'set password "HALab2026!"', 'set hbdev "port5" 50', 'set hb-interval 10',
      `set priority ${200 - index * 100}`, 'set monitor "port1"', ...timers, 'end');
  }
  await type(router, 'enable', 'configure terminal', 'ipv6 unicast-routing', 'ipv6 router ospf 1', 'router-id 2.2.2.2', 'redistribute static', 'exit',
    'ipv6 route 2001:db8:99::/64 Null0', 'interface Loopback1', 'ip address 172.20.1.1 255.255.255.0', 'ip ospf network point-to-point', 'exit',
    'interface GigabitEthernet0/0', 'ip address 10.0.0.2 255.255.255.0', 'ipv6 address 2001:db8:1::2/64', 'ipv6 ospf 1 area 0', 'no shutdown', 'exit',
    'router ospf 1', 'router-id 2.2.2.2', 'network 10.0.0.0 0.0.0.255 area 0', 'network 172.20.0.0 0.0.255.255 area 0', 'end');
  await type(pc, 'sudo ip link set eth0 up', 'sudo ip addr add 192.168.9.10/24 dev eth0', 'sudo ip route add default via 192.168.9.1');
  await pass(80);
  const reaches = async (): Promise<boolean> => {
    const answer = type(pc, 'ping -c 1 -W 1 172.20.1.1');
    await pass(2);
    return /1 received/.test(await answer);
  };
  const another = (network: string) => type(router, 'configure terminal', `interface Loopback${network.split('.')[2]}`,
    'ip ospf network point-to-point', `ip address ${network} 255.255.255.0`, 'end');
  return { primary: units[0], subordinate: units[1], wanCable, heartbeat, reaches, another };
}

describe('the subordinate holds the kernel routes of the primary', () => {
  it('WITNESS: the primary learns the route by OSPF and forwards', async () => {
    const { primary, subordinate, reaches } = await cluster();
    expect([primary.getHa().role(), subordinate.getHa().role()]).toEqual(['master', 'slave']);
    expect(await knows(primary)).toBe(true);
    expect(await reaches()).toBe(true);
  });

  it('has the same kernel table, and none of it in its regular table', async () => {
    const { primary, subordinate } = await cluster();
    expect((await kernel(subordinate)).split('\n').sort()).toEqual((await kernel(primary)).split('\n').sort());
    for (const view of ['all', 'database', 'details 172.20.1.1']) {
      expect(await type(primary, `get router info routing-table ${view}`)).toContain('172.20.1.0/24');
      expect(await type(subordinate, `get router info routing-table ${view}`)).not.toContain('172.20.1.0/24');
    }
  });

  it('holds the IPv6 routes as well', async () => {
    const { subordinate } = await cluster();
    const route = subordinate.getIpv6().dataPlane().lookupRoute(new IPv6Address('2001:db8:99::5'));
    expect(route).toMatchObject({ iface: 'port1', type: 'ospf' });
    expect(await type(subordinate, 'get router info6 routing-table')).not.toContain('2001:db8:99::/64');
  });

  it('follows a new route, and forgets them all when it leaves the cluster', async () => {
    const { subordinate, another } = await cluster('set route-hold 0');
    await another('172.20.7.1');
    await pass(15);
    expect(await knows(subordinate, '172.20.7.0/24')).toBe(true);
    await type(subordinate, 'config system ha', 'set mode standalone', 'end');
    expect(await knows(subordinate)).toBe(false);
  });
});

describe('the three timers decide', () => {
  it.each([[60, true], [5, false]])('under `route-ttl %i` traffic crosses the whole failover: %s', async (ttl, kept) => {
    const { subordinate, wanCable, reaches } = await cluster(`set route-ttl ${ttl}`);
    wanCable.disconnect();
    const seen: boolean[] = [];
    await pass(1);
    expect(subordinate.getHa().role()).toBe('master');
    for (let i = 0; i < 12; i++) seen.push(await reaches());
    expect(seen[0]).toBe(true);
    expect(!seen.includes(false)).toBe(kept);
    expect(seen[seen.length - 1]).toBe(true);
  });

  it('`route-wait` delays the update after a change', async () => {
    const { primary, subordinate, another } = await cluster('set route-wait 30', 'set route-hold 0');
    await another('172.20.7.1');
    await pass(15);
    expect([await knows(primary, '172.20.7.0/24'), await knows(subordinate, '172.20.7.0/24')]).toEqual([true, false]);
    await pass(25);
    expect(await knows(subordinate, '172.20.7.0/24')).toBe(true);
  });

  it('`route-hold` spaces two updates', async () => {
    const { primary, subordinate, another } = await cluster('set route-hold 60');
    await pass(130);
    await another('172.20.7.1');
    await pass(15);
    expect(await knows(subordinate, '172.20.7.0/24')).toBe(true);
    await another('172.20.8.1');
    await pass(15);
    expect([await knows(primary, '172.20.8.0/24'), await knows(subordinate, '172.20.8.0/24')]).toEqual([true, false]);
    await pass(50);
    expect(await knows(subordinate, '172.20.8.0/24')).toBe(true);
  });

  it('are rendered, and refused out of range', async () => {
    const unit = new FortiGate('firewall-fortinet', 'A', 0, 0);
    await type(unit, 'config system ha', 'set route-ttl 60', 'set route-wait 30', 'set route-hold 20');
    expect(await type(unit, 'set route-ttl 4')).toContain('5-3600');
    expect(await type(unit, 'end', 'show system ha')).toMatch(/set route-ttl 60\n\s+set route-wait 30\n\s+set route-hold 20/);
  });
});
