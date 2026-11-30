/**
 * Cisco IOS XE OSPF command reference: `distance <1-255>` and `distance ospf intra-area|inter-area|external <d>` set the administrative distance of
 * the routes OSPF installs; `shutdown` under `router ospf` stops the process (adjacencies are torn down, its routes withdrawn) without removing its
 * configuration, `no shutdown` brings it back. Both were stored, rendered in the running-config and read by nothing: routes always carried 110 and
 * the neighbour stayed Full.
 *
 * Measured on the base: 3 of 4 cases fall (distance applied, distance ospf intra-area applied, shutdown drops the route); the witness (the route
 * is installed with 110) passes either way. The IPv4 installation only: OSPFv3 routes keep 110.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset(); });

const cfg = async (device: CiscoRouter, commands: string[]) => { for (const command of commands) await device.executeCommand(command); };

async function lab() {
  const left = new CiscoRouter('R-LEFT', 0, 0);
  const right = new CiscoRouter('R-RIGHT', 200, 0);
  new Cable('link').connect(left.getPort('GigabitEthernet0/1')!, right.getPort('GigabitEthernet0/1')!);
  await cfg(left, [
    'enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'ip address 10.1.1.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.0.0.1 255.255.255.252', 'no shutdown', 'exit',
    'router ospf 1', 'router-id 1.1.1.1', 'network 10.1.1.0 0.0.0.255 area 0', 'network 10.0.0.0 0.0.0.3 area 0', 'end',
  ]);
  await cfg(right, [
    'enable', 'configure terminal',
    'interface GigabitEthernet0/0', 'ip address 10.2.2.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 10.0.0.2 255.255.255.252', 'no shutdown', 'exit',
    'router ospf 1', 'router-id 2.2.2.2', 'network 10.2.2.0 0.0.0.255 area 0', 'network 10.0.0.0 0.0.0.3 area 0', 'end',
  ]);
  return { left, right };
}

const route = async (device: CiscoRouter) => (await device.executeCommand('show ip route 10.2.2.0')).replace(/\s+/g, ' ');

describe('router ospf: distance and shutdown', () => {
  it('witness: the route to the neighbour LAN is installed with distance 110', async () => {
    const { left } = await lab();
    expect(await route(left)).toContain('distance 110,');
  });

  it('distance <n> sets the distance of every OSPF route', async () => {
    const { left } = await lab();
    await cfg(left, ['configure terminal', 'router ospf 1', 'distance 95', 'end']);
    expect(await route(left)).toContain('distance 95,');
  });

  it('distance ospf intra-area <n> sets the distance of intra-area routes only', async () => {
    const { left } = await lab();
    await cfg(left, ['configure terminal', 'router ospf 1', 'distance ospf intra-area 80', 'end']);
    expect(await route(left)).toContain('distance 80,');
  });

  it('shutdown withdraws the OSPF routes and no shutdown brings them back', async () => {
    const { left } = await lab();
    await cfg(left, ['configure terminal', 'router ospf 1', 'shutdown', 'end']);
    expect(await route(left)).not.toContain('10.2.2.0');
    await cfg(left, ['configure terminal', 'router ospf 1', 'no shutdown', 'end']);
    expect(await route(left)).toContain('10.2.2.0');
  });
});
