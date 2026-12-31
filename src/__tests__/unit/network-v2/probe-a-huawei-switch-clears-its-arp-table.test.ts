/**
 * `reset arp` on VRP: a switch that routes had no command to clear its ARP table (`Error: Unrecognized command`),
 * while the router had four forms of it, and `reset arp interface` of the router compared the first word typed
 * with the stored name of the port, so `reset arp interface GigabitEthernet 0/0/0` cleared nothing and said nothing.
 *
 * On the parent tree 6 of the 7 cases fall. `reset arp dynamic` on a router passes either way: it is the witness
 * that the lab learns an address and that the command clears it.
 */
import { describe, it, expect } from 'vitest';
import { HuaweiRouter } from '@/network/devices/HuaweiRouter';
import { HuaweiSwitch } from '@/network/devices/HuaweiSwitch';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

interface Cli { executeCommand(command: string): Promise<string> }

async function type(device: Cli, lines: readonly string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

async function serverAt(name: string, address: string): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', name);
  await type(server, [`ip addr add ${address}/24 dev eth0`, 'ip link set eth0 up']);
  return server;
}

async function switchWithTwoVlans(): Promise<HuaweiSwitch> {
  const sw = new HuaweiSwitch('switch-huawei', 'SW', 24);
  const near = await serverAt('near', '10.0.10.2');
  const far = await serverAt('far', '10.0.20.2');
  new Cable('near').connect(near.getPort('eth0')!, sw.getPort('GigabitEthernet0/0/1')!);
  new Cable('far').connect(far.getPort('eth0')!, sw.getPort('GigabitEthernet0/0/2')!);
  await type(sw, [
    'system-view', 'vlan batch 10 20',
    'interface GigabitEthernet0/0/1', 'port link-type access', 'port default vlan 10', 'quit',
    'interface GigabitEthernet0/0/2', 'port link-type access', 'port default vlan 20', 'quit',
    'interface Vlanif10', 'ip address 10.0.10.1 24', 'quit',
    'interface Vlanif20', 'ip address 10.0.20.1 24', 'quit', 'quit',
    'ping -c 1 10.0.10.2', 'ping -c 1 10.0.20.2',
  ]);
  const table = await sw.executeCommand('display arp');
  expect(table).toContain('10.0.10.2');
  expect(table).toContain('10.0.20.2');
  return sw;
}

async function routerWithOneNeighbour(): Promise<HuaweiRouter> {
  const router = new HuaweiRouter('R1');
  const server = await serverAt('near', '10.0.10.2');
  const port = router.getPortNames()[0];
  new Cable('near').connect(server.getPort('eth0')!, router.getPort(port)!);
  await type(router, [
    'system-view', 'interface GigabitEthernet0/0/0', 'ip address 10.0.10.1 24', 'undo shutdown', 'quit', 'quit',
    'ping -c 1 10.0.10.2',
  ]);
  expect(await router.executeCommand('display arp')).toContain('10.0.10.2');
  return router;
}

describe('reset arp on VRP', () => {
  it.each(['reset arp all', 'reset arp dynamic'])('%s empties the table of a switch', async (command) => {
    const sw = await switchWithTwoVlans();
    expect(await sw.executeCommand(command)).toBe('');
    const table = await sw.executeCommand('display arp');
    expect(table).not.toContain('10.0.10.2');
    expect(table).not.toContain('10.0.20.2');
  });

  it.each(['GigabitEthernet0/0/1', 'GigabitEthernet 0/0/1', 'Vlanif10'])(
    'reset arp interface %s forgets only what was heard there', async (name) => {
      const sw = await switchWithTwoVlans();
      expect(await sw.executeCommand(`reset arp interface ${name}`)).toBe('');
      const table = await sw.executeCommand('display arp');
      expect(table).not.toContain('10.0.10.2');
      expect(table).toContain('10.0.20.2');
    });

  it('a router reads the name of the interface as every other command does', async () => {
    const router = await routerWithOneNeighbour();
    expect(await router.executeCommand('reset arp interface GigabitEthernet 0/0/0')).toBe('');
    expect(await router.executeCommand('display arp')).not.toContain('10.0.10.2');
  });

  it('reset arp dynamic empties the table of a router', async () => {
    const router = await routerWithOneNeighbour();
    await router.executeCommand('reset arp dynamic');
    expect(await router.executeCommand('display arp')).not.toContain('10.0.10.2');
  });
});
