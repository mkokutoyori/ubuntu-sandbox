/**
 * Sonde : ce qu'un routeur ou un commutateur Cisco a dans son tampon apres
 * un demarrage — un import de topologie ou un `reload`.
 *
 * Autorite : Cisco IOS Embedded Syslog Manager Command Reference
 * (official_docs/cisco/ios-management/ios-embedded-syslog-manager-command-reference.pdf),
 * exemple de `show logging` apres demarrage : la premiere ligne du tampon
 * est `%SYS-5-CONFIG_I: Configured from memory by console`, le chargement de
 * la startup-config. Le `%SYS-5-RESTART: System restarted --` qui le suit
 * etait deja produit par le `reload` du simulateur.
 *
 * Mesure avant le correctif : l'import rejouait la configuration ligne a
 * ligne par la CLI et chaque bloc refermé ecrivait un
 * `%SYS-5-CONFIG_I: Configured from console by console` (14 pour le routeur
 * du lab du livre Syslog), sans aucun `%SYS-5-RESTART` ; les remontees
 * d'interface du rejeu precedaient tout ; un `reload` apres `write memory`
 * n'ecrivait pas la ligne « from memory ».
 *
 * Discrimination (`git stash`) : 6 des 8 cas tombent avant le correctif.
 * Passent des deux cotes : le TEMOIN (une configuration tapee apres
 * l'import ecrit bien son `Configured from console by console`, la preuve
 * que la ligne n'est pas simplement supprimee) et le `reload` sans
 * startup-config (aucune ligne « from memory », le RESTART en tete).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import type { Equipment } from '@/network/equipment/Equipment';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { buildConnection } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

interface Cli { executeCommand(cmd: string): Promise<string>; getName(): string }

const run = async (device: Cli, commands: string[]): Promise<void> => {
  for (const command of commands) await device.executeCommand(command);
};

const bufferLines = async (device: Cli): Promise<string[]> => {
  await device.executeCommand('enable');
  const output = await device.executeCommand('show logging');
  return output.split('\n').filter((line) => /%[A-Z0-9_]+-\d-[A-Z_]+:/.test(line));
};

async function exportedLab(): Promise<TopologyExport> {
  const router = new CiscoRouter('R1', 0, 0);
  const sw = new CiscoSwitch('switch-cisco', 'SW1', 26, 0, 0);
  const connections = [
    buildConnection(router, 'GigabitEthernet0/0', sw, 'FastEthernet0/1', 'ethernet'),
  ].filter((connection) => connection !== null);
  await run(router, ['enable', 'configure terminal', 'hostname R1',
    'interface GigabitEthernet0/0', 'ip address 192.168.10.1 255.255.255.0', 'no shutdown', 'exit',
    'interface GigabitEthernet0/1', 'ip address 192.168.50.1 255.255.255.0', 'shutdown', 'exit',
    'ip route 0.0.0.0 0.0.0.0 192.168.10.254', 'end']);
  await run(sw, ['enable', 'configure terminal', 'vlan 10', 'name BUREAUX', 'exit',
    'interface FastEthernet0/1', 'switchport mode access', 'switchport access vlan 10', 'exit', 'end']);
  const devices = new Map<string, Equipment>([router, sw].map((device) => [device.getId(), device]));
  const exported = exportTopology('boot', devices, connections);
  EquipmentRegistry.resetInstance();
  return JSON.parse(JSON.stringify(exported)) as TopologyExport;
}

async function importNamed(topology: TopologyExport, name: string): Promise<Cli> {
  const { deviceInstances } = await importTopology(topology);
  return [...deviceInstances.values()].find((device) => device.getName() === name) as unknown as Cli;
}

describe('un demarrage Cisco ecrit dans son tampon ce que la documentation montre', () => {
  beforeEach(() => {
    restoreProductionDefaults();
    EquipmentRegistry.resetInstance();
  });

  it('un routeur importe commence son tampon par « Configured from memory » puis RESTART', async () => {
    const lines = await bufferLines(await importNamed(await exportedLab(), 'R1'));
    expect(lines[0]).toContain('%SYS-5-CONFIG_I: Configured from memory by console');
    expect(lines[1]).toContain('%SYS-5-RESTART: System restarted --');
  });

  it('le rejeu de la configuration n\'ecrit aucun « Configured from console »', async () => {
    const lines = await bufferLines(await importNamed(await exportedLab(), 'R1'));
    expect(lines.filter((line) => line.includes('Configured from console'))).toEqual([]);
    expect(lines.filter((line) => line.includes('%SYS-5-CONFIG_I'))).toHaveLength(1);
  });

  it('les remontees d\'interface du demarrage suivent le RESTART', async () => {
    const lines = await bufferLines(await importNamed(await exportedLab(), 'R1'));
    const restart = lines.findIndex((line) => line.includes('%SYS-5-RESTART'));
    const linkUp = lines.findIndex((line) =>
      line.includes('%LINK-3-UPDOWN: Interface GigabitEthernet0/0, changed state to up'));
    expect(linkUp).toBeGreaterThan(restart);
    expect(restart).toBeGreaterThanOrEqual(0);
  });

  it('un commutateur importe suit la meme sequence, y compris pour le lien que le routeur leve', async () => {
    const lines = await bufferLines(await importNamed(await exportedLab(), 'SW1'));
    expect(lines[0]).toContain('%SYS-5-CONFIG_I: Configured from memory by console');
    expect(lines[1]).toContain('%SYS-5-RESTART: System restarted --');
    const restart = lines.findIndex((line) => line.includes('%SYS-5-RESTART'));
    const linkUp = lines.findIndex((line) => line.includes('Interface FastEthernet0/1, changed state to up'));
    expect(linkUp).toBeGreaterThan(restart);
  });

  it('un routeur importe sans configuration redemarre sans ligne « from memory »', async () => {
    const topology = await exportedLab();
    for (const device of topology.devices) delete device.runningConfigText;
    const lines = await bufferLines(await importNamed(topology, 'R1'));
    expect(lines[0]).toContain('%SYS-5-RESTART: System restarted --');
    expect(lines.some((line) => line.includes('Configured from memory'))).toBe(false);
  });

  it('`reload` apres `write memory` ecrit « Configured from memory » avant le RESTART', async () => {
    const router = new CiscoRouter('R1', 0, 0);
    await run(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0',
      'ip address 10.0.0.1 255.255.255.0', 'end', 'write memory', 'reload']);
    const lines = await bufferLines(router);
    expect(lines[0]).toContain('%SYS-5-CONFIG_I: Configured from memory by console');
    expect(lines[1]).toContain('%SYS-5-RESTART: System restarted --');
  });

  it('`reload` sans startup-config : le RESTART en tete, rien « from memory »', async () => {
    const router = new CiscoRouter('R1', 0, 0);
    await run(router, ['enable', 'configure terminal', 'interface GigabitEthernet0/0',
      'ip address 10.0.0.1 255.255.255.0', 'end', 'reload']);
    const lines = await bufferLines(router);
    expect(lines[0]).toContain('%SYS-5-RESTART: System restarted --');
    expect(lines.some((line) => line.includes('Configured from memory'))).toBe(false);
  });

  it('TEMOIN : une configuration tapee apres l\'import ecrit son « Configured from console »', async () => {
    const router = await importNamed(await exportedLab(), 'R1');
    const fromConsole = (lines: string[]) =>
      lines.filter((line) => line.includes('%SYS-5-CONFIG_I: Configured from console by console')).length;
    const before = fromConsole(await bufferLines(router));
    await run(router, ['configure terminal', 'logging buffered 8192', 'end']);
    expect(fromConsole(await bufferLines(router)) - before).toBe(1);
  });
});
