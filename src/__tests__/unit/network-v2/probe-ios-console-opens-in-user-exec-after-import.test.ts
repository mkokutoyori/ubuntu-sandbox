/*
 * Probe: the console of a Cisco router or switch reopened from a topology file starts in user EXEC, as after any boot.
 *
 * Measured on the Syslog book lab (R-MIRABELLE imported by the Import button): the first command of the console was typed at
 * `R-MIRABELLE#` and `show privilege` answered `Current privilege level is 15`. The import replays the running-config through
 * the device's own CLI (`enable`, `configure terminal`, …) and left that shell in privileged mode, so a reopened router whose
 * configuration holds an `enable secret` let anyone at its console in without the secret. A `reload` already returned the
 * console to user EXEC (`reinitialiserSessionApresRedemarrage`); the import's boot now ends the same way.
 *
 * Authority: Cisco IOS Configuration Fundamentals — after the system boots, the CLI is in user EXEC mode (prompt `Router>`)
 * and `enable` requires the enable secret when one is configured (the non-interactive console path has no password to give, so
 * it answers `% Access denied` and stays at level 1).
 *
 * Discriminated with git stash on src/network: 4 of 6 cases fall before the fix. Pass either way: the witness (after `enable`
 * without a secret the console is at level 15, proof that the lab is sound) and the `reload` case (the path the import now
 * shares).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import type { Equipment } from '@/network/equipment/Equipment';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

interface Console { executeCommand(cmd: string): Promise<string>; getName(): string; getPrompt(): string }

const run = async (device: Console, commands: readonly string[]): Promise<string> => {
  let last = '';
  for (const command of commands) last = await device.executeCommand(command);
  return last;
};

async function exportedLab(routerSecret: boolean): Promise<TopologyExport> {
  const router = new CiscoRouter('R1', 0, 0) as unknown as Console & Equipment;
  const sw = new CiscoSwitch('switch-cisco', 'SW1', 26, 0, 0) as unknown as Console & Equipment;
  const connections = [buildConnection(router, 'GigabitEthernet0/0', sw, 'FastEthernet0/1', 'ethernet')].filter((link) => link !== null);
  await run(router, ['enable', 'configure terminal', 'hostname R1', ...(routerSecret ? ['enable secret Mirabelle42'] : []),
    'interface GigabitEthernet0/0', 'ip address 192.168.10.1 255.255.255.0', 'no shutdown', 'exit', 'end', 'write memory']);
  await run(sw, ['enable', 'configure terminal', 'hostname SW1',
    'interface vlan 1', 'ip address 192.168.10.2 255.255.255.0', 'no shutdown', 'exit', 'ip default-gateway 192.168.10.1', 'end', 'write memory']);
  const devices = new Map<string, Equipment>([router, sw].map((device) => [device.getId(), device]));
  const exported = exportTopology('console', devices, connections);
  EquipmentRegistry.resetInstance();
  return JSON.parse(JSON.stringify(exported)) as TopologyExport;
}

async function reopened(name: string, routerSecret = false): Promise<Console> {
  const { deviceInstances } = await importTopology(await exportedLab(routerSecret));
  return [...deviceInstances.values()].find((device) => device.getName() === name) as unknown as Console;
}

describe('the console of a reopened Cisco device starts in user EXEC', () => {
  beforeEach(() => {
    restoreProductionDefaults();
    EquipmentRegistry.resetInstance();
  });

  it('a reopened router answers privilege level 1', async () => {
    expect(await (await reopened('R1')).executeCommand('show privilege')).toBe('Current privilege level is 1');
  });

  it('a reopened router shows the user EXEC prompt', async () => {
    expect((await reopened('R1')).getPrompt()).toBe('R1>');
  });

  it('a reopened switch shows the user EXEC prompt', async () => {
    expect((await reopened('SW1')).getPrompt()).toBe('SW1>');
  });

  it('a reopened router with an enable secret does not reach level 15 without it', async () => {
    const router = await reopened('R1', true);
    await router.executeCommand('enable');
    expect(await router.executeCommand('show privilege')).toBe('Current privilege level is 1');
  });

  it('witness: after enable without a secret the console is at level 15', async () => {
    const router = await reopened('R1');
    await router.executeCommand('enable');
    expect(await router.executeCommand('show privilege')).toBe('Current privilege level is 15');
    expect(router.getPrompt()).toBe('R1#');
  });

  it('witness: a reload returns the console to user EXEC', async () => {
    const router = await reopened('R1');
    await run(router, ['enable', 'reload', '']);
    expect(router.getPrompt()).toBe('R1>');
  });
});
