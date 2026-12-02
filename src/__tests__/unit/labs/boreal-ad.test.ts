/*
 * Lab "Boreal Industries" : un domaine Active Directory sur deux sites (Paris, Lyon) relies par un routeur Cisco, deux controleurs de domaine, un serveur de
 * fichiers membre, deux postes de travail, DHCP avec relais, unites d'organisation, groupes, comptes, partages. Le lab est construit en tapant les commandes,
 * exporte, puis reimporte dans un canevas vierge ; les memes verifications doivent passer sur le lab neuf ET sur le lab rouvert. Un second fichier, le lab de
 * DEPART (reseau adresse, aucun role Windows installe), est celui sur lequel le tutoriel construit l'annuaire pas a pas.
 *
 * Regenerate the committed files with:  UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/boreal-ad.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { __setLegacyRouterPortCount, __setInterfacesBootShutdown } from '@/network/devices/inspection/InterfaceStatusView';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';
import type { Equipment } from '@/network';
import { buildBoreal } from '@/labs/borealAd/build';
import { BOREAL_CHECKS, runBorealChecks } from '@/labs/borealAd/checks';
import { PROJECT_NAME } from '@/labs/borealAd/plan';

const LAB_FILE = resolve(process.cwd(), 'labs/boreal-ad/topology.json');
const START_FILE = resolve(process.cwd(), 'labs/boreal-ad/topology-depart.json');

beforeEach(() => {
  __setLegacyRouterPortCount(null);
  __setInterfacesBootShutdown(true);
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  resetForestRegistry();
  Logger.reset();
  useNetworkStore.getState().clearAll();
});

function byName(): Map<string, Equipment> {
  return new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
}

async function failedChecks(devices: ReadonlyMap<string, Equipment>): Promise<string[]> {
  return (await runBorealChecks(devices))
    .filter((result) => result.missing.length > 0)
    .map((result) => `${result.check.id}: missing ${result.missing.join(' ')}\n${result.output}`);
}

function writeLab(file: string, name: string): void {
  const { deviceInstances, connections } = useNetworkStore.getState();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(exportTopology(name, deviceInstances, connections), null, 2)}\n`);
}

describe('Lab Boreal Industries', () => {
  it('declares one check per lesson, each with an expectation', () => {
    expect(new Set(BOREAL_CHECKS.map((check) => check.id)).size).toBe(BOREAL_CHECKS.length);
    for (const check of BOREAL_CHECKS) expect(check.expects.length).toBeGreaterThan(0);
  });

  it('refuses nothing while it is typed in', async () => {
    const lab = await buildBoreal({ directory: true });
    const refused = lab.bench.transcript.filter((step) => /not recognized|Cannot process|Cannot find|failed to|Access is denied|System error|Unable to|Invalid|Error:|ERROR:/i.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
  }, 300000);

  it('builds the topology, exports it as JSON, and the lab passes every check', async () => {
    await buildBoreal({ directory: true });
    if (process.env.UPDATE_LABS === '1') writeLab(LAB_FILE, PROJECT_NAME);
    expect(await failedChecks(byName())).toEqual([]);
  }, 300000);

  it('exports the starting lab: the network is addressed and no Windows role is installed', async () => {
    await buildBoreal({ directory: false });
    if (process.env.UPDATE_LABS === '1') writeLab(START_FILE, `${PROJECT_NAME} (depart)`);
    const devices = byName();
    const domain = await (devices.get('DC1') as unknown as { executeCommand(command: string): Promise<string> }).executeCommand('ipconfig');
    expect(domain).toContain('10.30.10.10');
    const failures = (await runBorealChecks(devices)).filter((result) => result.missing.length === 0).map((result) => result.check.id);
    expect(failures).toEqual([]);
  }, 300000);

  describe('the committed topology file', () => {
    it.skipIf(!existsSync(LAB_FILE))('passes every check once reopened, exactly like the lab that was exported', async () => {
      const topology = JSON.parse(readFileSync(LAB_FILE, 'utf8')) as TopologyExport;
      const result = await importTopology(topology);
      expect(result.warnings).toEqual([]);
      expect(result.connections).toHaveLength(topology.connections.length);
      expect(result.deviceInstances.size).toBe(topology.devices.length);
      useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
      expect(await failedChecks(byName())).toEqual([]);
    }, 300000);
  });
});
