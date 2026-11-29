/*
 * Tutoriel Windows Server / Active Directory du lab Boreal Industries. Le tutoriel n'est pas ecrit a la main : chaque etape est une commande tapee sur le lab de DEPART
 * rouvert depuis labs/boreal-ad/topology-depart.json (reseau adresse, aucun role installe), avec ce qu'elle doit afficher, et les blocs de sortie du README sont ceux que
 * cette execution a captures. Un tutoriel dont une commande ne produit plus ce qu'il annonce fait donc echouer ce test. A la fin, l'annuaire que le tutoriel a construit a la
 * main doit passer les memes verifications que le lab fini.
 *
 * Regenerate the README with:  UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/boreal-ad-tutorial.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { __setLegacyRouterPortCount, __setInterfacesBootShutdown } from '@/network/devices/inspection/InterfaceStatusView';
import { resetForestRegistry } from '@/network/devices/windows/server/ad/forest/Forest';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { Equipment } from '@/network';
import { runTutorial } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';
import { TUTORIAL_STEPS } from '@/labs/borealAd/tutorial/steps';
import { runBorealChecks } from '@/labs/borealAd/checks';

const START_FILE = resolve(process.cwd(), 'labs/boreal-ad/topology-depart.json');
const TEMPLATE_FILE = resolve(process.cwd(), 'src/labs/borealAd/tutorial/template.md');
const README_FILE = resolve(process.cwd(), 'labs/boreal-ad/tutoriel-windows-active-directory/README.md');

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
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

async function reopenedStart(): Promise<Map<string, Equipment>> {
  const topology = JSON.parse(readFileSync(START_FILE, 'utf8')) as TopologyExport;
  const result = await importTopology(topology);
  expect(result.warnings).toEqual([]);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  return new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
}

describe('Tutoriel Windows Server / Active Directory du lab Boreal Industries', () => {
  it('declares unique steps, each with an expectation', () => {
    expect(new Set(TUTORIAL_STEPS.map((step) => step.id)).size).toBe(TUTORIAL_STEPS.length);
    for (const step of TUTORIAL_STEPS) expect(step.expects.length).toBeGreaterThan(0);
  });

  it.skipIf(!existsSync(START_FILE))('replays every step on the starting lab and each prints what the tutorial says', async () => {
    const devices = await reopenedStart();
    const run = await runTutorial(devices, TUTORIAL_STEPS);
    const failures = run.records
      .filter((record) => record.missing.length > 0 || record.forbidden.length > 0)
      .map((record) => `${record.step.id} @${record.step.device}: missing ${record.missing.join(' ')} forbidden ${record.forbidden.join(' ')}\n${record.command}\n${record.output}`);
    if (process.env.TUTORIAL_DUMP) {
      writeFileSync(process.env.TUTORIAL_DUMP, run.records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.command}\n${record.output}`).join('\n\n'));
    }
    if (process.env.UPDATE_LABS === '1' && existsSync(TEMPLATE_FILE)) {
      mkdirSync(dirname(README_FILE), { recursive: true });
      writeFileSync(README_FILE, renderTutorial(readFileSync(TEMPLATE_FILE, 'utf8'), run));
    }
    expect(failures).toEqual([]);
  }, 600_000);

  it.skipIf(!existsSync(START_FILE))('leaves a directory that passes the verifications of the finished lab', async () => {
    const devices = await reopenedStart();
    await runTutorial(devices, TUTORIAL_STEPS);
    const unmet = (await runBorealChecks(devices)).filter((result) => result.missing.length > 0).map((result) => `${result.check.id}\n${result.output}`);
    expect(unmet).toEqual([]);
  }, 600_000);
});
