/*
 * Livre « RMAN, de zero a heros ». Le lab Le Refuge est construit par src/labs/rmanZeroToHero/build.ts, exporte dans tutoriels/rman-de-zero-a-heros/labs/refuge.json,
 * puis rouvert depuis ce fichier : chaque etape du livre y est tapee et doit afficher ce que le texte annonce. Les chapitres sources (sources/*.md) nomment les etapes
 * par {{step:id}} ; le rendu (rendu/*.md) porte les sorties capturees, et c'est lui que la chaine PDF met en page.
 *
 * Regenerate the lab with:      UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/rman-zero-to-hero.test.ts
 * Regenerate the chapters with: UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/labs/rman-zero-to-hero.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';
import { __setLegacyRouterPortCount, __setInterfacesBootShutdown } from '@/network/devices/inspection/InterfaceStatusView';
import { __setOpenNoarchivelogBackupAllowed } from '@/terminal/subshells/rman/job/NoarchivelogBackupPolicy';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import type { Equipment } from '@/network';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { runTutorial } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';
import { buildRefuge } from '@/labs/rmanZeroToHero/build';
import { PROJECT_NAME } from '@/labs/rmanZeroToHero/plan';
import { BOOK_STEPS } from '@/labs/rmanZeroToHero/steps';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/rman-de-zero-a-heros');
const LAB_FILE = join(BOOK_DIR, 'labs/refuge.json');
const SOURCE_DIR = join(BOOK_DIR, 'sources');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const STEP_REFERENCE = /\{\{step:([a-z0-9-]+)\}\}/g;

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  __setLegacyRouterPortCount(null);
  __setSuperuserIsOsdba(false);
  __setOpenNoarchivelogBackupAllowed(false);
  __setInterfacesBootShutdown(true);
  resetAllOracleInstances();
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  useNetworkStore.getState().clearAll();
});

function chapters(): { name: string; text: string }[] {
  return readdirSync(SOURCE_DIR).filter((name) => name.endsWith('.md')).sort().map((name) => ({ name, text: readFileSync(join(SOURCE_DIR, name), 'utf8') }));
}

async function reopenedLab(): Promise<Map<string, Equipment>> {
  const topology = JSON.parse(readFileSync(LAB_FILE, 'utf8')) as TopologyExport;
  const result = await importTopology(topology);
  expect(result.warnings).toEqual([]);
  expect(result.deviceInstances.size).toBe(topology.devices.length);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  return new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
}

describe('Livre RMAN, de zero a heros', () => {
  it('declares unique steps, each with an expectation, each shown exactly once in the chapters', () => {
    expect(new Set(BOOK_STEPS.map((step) => step.id)).size).toBe(BOOK_STEPS.length);
    for (const step of BOOK_STEPS) expect(step.expects.length, step.id).toBeGreaterThan(0);
    const shown = chapters().flatMap(({ text }) => [...text.matchAll(STEP_REFERENCE)].map((match) => match[1]));
    expect([...shown].sort()).toEqual(BOOK_STEPS.map((step) => step.id).sort());
  });

  it('builds the lab without a refused command and exports it', async () => {
    const lab = await buildRefuge();
    const refused = lab.bench.transcript.filter((step) => /Command fail|not found|ORA-\d|SP2-\d|Failed to|No such file/i.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    const { deviceInstances, connections } = useNetworkStore.getState();
    const topology = exportTopology(PROJECT_NAME, deviceInstances, connections);
    expect(topology.devices.map((device) => device.name).sort()).toEqual(['PC-ADMIN', 'SRV-ORA', 'SRV-SAUV', 'SRV-SECOURS', 'SW-REFUGE']);
    if (process.env.UPDATE_LABS === '1') {
      mkdirSync(dirname(LAB_FILE), { recursive: true });
      writeFileSync(LAB_FILE, `${JSON.stringify(topology, null, 2)}\n`);
    }
  }, 300_000);

  it.skipIf(!existsSync(LAB_FILE))('replays every step on the reopened lab and each prints what the book says', async () => {
    const run = await runTutorial(await reopenedLab(), BOOK_STEPS);
    const failures = run.records
      .filter((record) => record.missing.length > 0 || record.forbidden.length > 0)
      .map((record) => `${record.step.id} @${record.step.device}: missing ${record.missing.join(' ')} forbidden ${record.forbidden.join(' ')}\n${record.command}\n${record.output}`);
    if (process.env.TUTORIAL_DUMP) {
      writeFileSync(process.env.TUTORIAL_DUMP, run.records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.command}\n${record.output}`).join('\n\n'));
    }
    if (process.env.UPDATE_TUTORIAL === '1') {
      mkdirSync(RENDER_DIR, { recursive: true });
      for (const { name, text } of chapters()) writeFileSync(join(RENDER_DIR, name), renderTutorial(text, run, { fenceLanguages: true }));
    }
    expect(failures).toEqual([]);
  }, 1_800_000);
});
