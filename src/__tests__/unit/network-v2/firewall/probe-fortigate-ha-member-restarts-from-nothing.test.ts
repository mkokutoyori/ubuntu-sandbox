/**
 * A cluster member that loses its power restarts from nothing, and a subordinate
 * runs no routing daemon.
 *
 * Authorities: FortiOS handbook "Synchronizing kernel routing tables" (dynamic
 * routing daemons run on the primary only; the regular table of a subordinate has
 * no learned route) and the FortiOS 7.6.7 CLI reference, `config system ha`
 * (`hello-holddown`, 5-300 s, 20 by default, "Time to wait before changing from
 * hello to work state").
 *
 * 8 of the 9 cases fall on 6eeddfc29. The one that passes either way is the witness:
 * the lab forms its cluster and the router sees one neighbour.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { Cable } from '@/network/hardware/Cable';
import type { Port } from '@/network/hardware/Port';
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

const plug = (from: Port | undefined, to: Port | undefined): void => { new Cable('c').connect(from!, to!); };

const ospfLines = [
  'config router ospf', 'set router-id 9.9.9.9', 'config area', 'edit 0.0.0.0', 'next', 'end',
  'config network', 'edit 1', 'set prefix 10.0.0.0 255.255.255.0', 'next', 'end', 'end',
];

async function router(): Promise<CiscoRouter> {
  const device = new CiscoRouter('R1');
  await type(device, 'enable', 'configure terminal', 'interface GigabitEthernet0/0', 'ip address 10.0.0.2 255.255.255.0', 'no shutdown', 'exit',
    'interface Loopback1', 'ip address 172.20.1.1 255.255.255.0', 'ip ospf network point-to-point', 'exit',
    'router ospf 1', 'router-id 2.2.2.2', 'network 10.0.0.0 0.0.0.255 area 0', 'network 172.20.1.0 0.0.0.255 area 0', 'end');
  return device;
}

async function cluster(...ha: string[]) {
  const [a, b] = ['A', 'B'].map((name) => new FortiGate('firewall-fortinet', name, 0, 0));
  const wan = new GenericSwitch('switch-generic', 'WAN', 8, 0, 0);
  const r1 = await router();
  plug(a.getPort('port5'), b.getPort('port5'));
  plug(a.getPort('port1'), wan.getPort('eth0'));
  plug(b.getPort('port1'), wan.getPort('eth1'));
  plug(r1.getPort('GigabitEthernet0/0'), wan.getPort('eth2'));
  for (const [index, unit] of [a, b].entries()) {
    await type(unit, 'config system interface', 'edit "port1"', 'set mode static', 'set ip 10.0.0.1 255.255.255.0', 'next', 'end', ...ospfLines,
      'config system ha', 'set group-name "C"', 'set mode a-p', 'set password "HALab2026!"', 'set hbdev "port5" 50', 'set hb-interval 10',
      `set priority ${200 - index * 100}`, ...ha, 'end');
  }
  await pass(60);
  return { a, b, r1 };
}

const neighbours = (unit: FortiGate) => type(unit, 'get router info ospf neighbor');
const primary = async (unit: FortiGate): Promise<string | undefined> => /^Primary {5}: (\S+)/m.exec(await type(unit, 'get system ha status'))?.[1];
const isPrimary = async (unit: FortiGate): Promise<boolean> => (await type(unit, 'get system ha status')).includes('vcluster 1: work');

describe('a cluster member and its power', () => {
  it('witness: the primary alone is adjacent to the router', async () => {
    const { a, b, r1 } = await cluster();
    expect(await isPrimary(a)).toBe(true);
    expect(await isPrimary(b)).toBe(false);
    expect(await neighbours(a)).toMatch(/2\.2\.2\.2 .*Full/);
    expect((await type(r1, 'show ip ospf neighbor')).match(/9\.9\.9\.9/g)).toHaveLength(1);
  });

  it('a subordinate hears no routing protocol', async () => {
    const { b } = await cluster();
    expect(await neighbours(b)).not.toContain('2.2.2.2');
  });

  it('a member that comes back leaves the primary role where it is', async () => {
    const { a, b } = await cluster('set ha-uptime-diff-margin 30');
    a.powerOff();
    await pass(60);
    expect(await isPrimary(b)).toBe(true);
    a.powerOn();
    await pass(40);
    expect(await isPrimary(a)).toBe(false);
    expect(await isPrimary(b)).toBe(true);
    expect(await neighbours(a)).not.toContain('2.2.2.2');
  });

  it('a member that comes back can take over again and forms its adjacency', async () => {
    const { a, b, r1 } = await cluster();
    a.powerOff();
    await pass(60);
    a.powerOn();
    await pass(40);
    b.powerOff();
    await pass(60);
    expect(await isPrimary(a)).toBe(true);
    expect(await neighbours(a)).toMatch(/2\.2\.2\.2 .*Full/);
    expect(await type(r1, 'show ip ospf neighbor')).toMatch(/9\.9\.9\.9 .*FULL/);
    expect(await primary(a)).toBeDefined();
  });

  it.each([['the default', 20, []], ['a typed value', 40, ['set hello-holddown 40']]] as const)(
    'alone after a power cycle, it waits hello-holddown before working: %s', async (_name, seconds, lines) => {
      const { a, b } = await cluster(...lines);
      b.powerOff();
      a.powerOff();
      await pass(5);
      a.powerOn();
      await pass(seconds - 2);
      expect(await isPrimary(a)).toBe(false);
      await pass(4);
      expect(await isPrimary(a)).toBe(true);
    });

  it('refuses a hello-holddown outside 5-300', async () => {
    const { a } = await cluster();
    expect(await type(a, 'config system ha', 'set hello-holddown 4')).toMatch(/value|range|Command fail/i);
    await type(a, 'set hello-holddown 300', 'end');
    expect(await type(a, 'show system ha')).toContain('set hello-holddown 300');
  });
});

describe('a standalone FortiGate and its power', () => {
  async function pair() {
    const fw = new FortiGate('firewall-fortinet', 'A', 0, 0);
    const r1 = await router();
    plug(fw.getPort('port1'), r1.getPort('GigabitEthernet0/0'));
    await type(fw, 'config system interface', 'edit "port1"', 'set mode static', 'set ip 10.0.0.1 255.255.255.0', 'next', 'end', ...ospfLines);
    await pass(60);
    return { fw, r1 };
  }
  const table = (fw: FortiGate) => type(fw, 'get router info routing-table ospf');

  it('forgets what OSPF had learnt, then learns it again', async () => {
    const { fw } = await pair();
    expect(await table(fw)).toContain('172.20.1.0/24');
    fw.powerOff();
    fw.powerOn();
    expect(await table(fw)).not.toContain('172.20.1.0/24');
    await pass(90);
    expect(await table(fw)).toContain('172.20.1.0/24');
  });

  it('keeps a static ARP entry and forgets a learnt one', async () => {
    const { fw } = await pair();
    await type(fw, 'config system arp-table', 'edit 1', 'set interface "port1"', 'set ip 10.0.0.77', 'set mac 02:00:00:00:00:77', 'next', 'end', 'execute ping 10.0.0.2');
    fw.powerOff();
    fw.powerOn();
    const arp = await type(fw, 'get system arp');
    expect(arp).not.toMatch(/^10\.0\.0\.2 /m);
    expect(await type(fw, 'diagnose ip arp list')).toContain('10.0.0.77');
  });
});
