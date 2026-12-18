/*
 * Livre « Syslog, de zero a heros ». Le lab de depart de la Brulerie Mirabelle est construit par src/labs/syslogZeroToHero/brulerie.ts,
 * exporte dans tutoriels/syslog-de-zero-a-heros/labs/00-brulerie.json, puis chaque fichier du dossier labs/ est rouvert comme le fait
 * le bouton Import (JSON.parse, importTopology, replaceTopology, dans un canevas vide et sous les reglages de production) : ni exception,
 * ni avertissement, ni console.error, toutes les machines et tous les cables, et le lab fait ce que le livre dit a ce point (LAB_HEALTH).
 * Un fichier du dossier sans ses verifications fait tomber la suite. Enfin chaque etape du livre est tapee sur le lab rouvert et doit
 * afficher ce que le texte annonce ; les chapitres sources (sources/*.md) nomment les etapes par {{step:id}}, le rendu (rendu/*.md)
 * porte les sorties capturees, et c'est lui que la chaine PDF met en page.
 *
 * Regenerate the lab with:      UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/syslog-zero-to-hero.test.ts
 * Regenerate the chapters with: UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/labs/syslog-zero-to-hero.test.ts
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import type { Equipment } from '@/network';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { runTutorial, type TutorialRun } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';
import { buildBrulerie } from '@/labs/syslogZeroToHero/brulerie';
import { BRULERIE_DEVICES, PROJECT_NAME } from '@/labs/syslogZeroToHero/plan';
import { LAB_HEALTH } from '@/labs/syslogZeroToHero/labHealth';
import { BOOK_STEPS } from '@/labs/syslogZeroToHero/steps';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/syslog-de-zero-a-heros');
const LAB_DIR = join(BOOK_DIR, 'labs');
const DEPARTURE_LAB = join(LAB_DIR, '00-brulerie.json');
const SOURCE_DIR = join(BOOK_DIR, 'sources');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const STEP_REFERENCE = /\{\{step:([a-z0-9-]+)\}\}/g;
const LAB_FILES = existsSync(LAB_DIR) ? readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort() : [];

beforeEach(() => {
  __setDefaultScheduler(new VirtualTimeScheduler());
  restoreProductionDefaults();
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

async function openedLikeTheImportButton(file: string): Promise<{ devices: Map<string, Equipment>; topology: TopologyExport; warnings: string[]; errors: string[] }> {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const topology = JSON.parse(readFileSync(file, 'utf8')) as TopologyExport;
  const result = await importTopology(topology);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  errors.mockRestore();
  const devices = new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
  return { devices, topology, warnings: result.warnings, errors: errors.mock.calls.map((call) => call.map(String).join(' ')) };
}

function failuresOf(run: TutorialRun): string[] {
  return run.records
    .filter((record) => record.missing.length > 0 || record.forbidden.length > 0)
    .map((record) => `${record.step.id} @${record.step.device}: missing ${record.missing.join(' ')} forbidden ${record.forbidden.join(' ')}\n${record.command}\n${record.output}`);
}

describe('Livre Syslog, de zero a heros', () => {
  it('declares unique steps, each with an expectation, each shown exactly once in the chapters', () => {
    expect(new Set(BOOK_STEPS.map((step) => step.id)).size).toBe(BOOK_STEPS.length);
    for (const step of BOOK_STEPS) expect(step.expects.length, step.id).toBeGreaterThan(0);
    const shown = chapters().flatMap(({ text }) => [...text.matchAll(STEP_REFERENCE)].map((match) => match[1]));
    expect([...shown].sort()).toEqual(BOOK_STEPS.map((step) => step.id).sort());
  });

  it('builds the departure lab without a refused command and exports it', async () => {
    const lab = await buildBrulerie();
    const refused = lab.bench.transcript.filter((step) => /Command fail|not found|Unknown action|Failed to|No such file|Invalid input|^%/im.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    const { deviceInstances, connections } = useNetworkStore.getState();
    const topology = exportTopology(PROJECT_NAME, deviceInstances, connections);
    expect(topology.devices.map((device) => device.name).sort()).toEqual([...BRULERIE_DEVICES].sort());
    if (process.env.UPDATE_LABS === '1') {
      mkdirSync(dirname(DEPARTURE_LAB), { recursive: true });
      writeFileSync(DEPARTURE_LAB, `${JSON.stringify(topology, null, 2)}\n`);
    }
  }, 300_000);

  it('has checks for every lab of the folder, and every check names a lab of the folder', () => {
    expect(LAB_FILES.length).toBeGreaterThan(0);
    expect(LAB_FILES).toEqual(Object.keys(LAB_HEALTH).sort());
  });

  it.each(LAB_FILES)('%s imports like the Import button, without error, and works', async (file) => {
    const { devices, topology, warnings, errors } = await openedLikeTheImportButton(join(LAB_DIR, file));
    expect(warnings, file).toEqual([]);
    expect(errors, file).toEqual([]);
    expect([...devices.keys()].sort(), file).toEqual(topology.devices.map((device) => device.name).sort());
    expect(useNetworkStore.getState().connections, file).toHaveLength(topology.connections.length);
    expect(failuresOf(await runTutorial(devices, LAB_HEALTH[file])), file).toEqual([]);
  }, 600_000);

  it.skipIf(!existsSync(DEPARTURE_LAB))('replays every step on the reopened lab and each prints what the book says', async () => {
    const { devices } = await openedLikeTheImportButton(DEPARTURE_LAB);
    const run = await runTutorial(devices, BOOK_STEPS);
    if (process.env.TUTORIAL_DUMP) {
      writeFileSync(process.env.TUTORIAL_DUMP, run.records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.command}\n${record.output}`).join('\n\n'));
    }
    if (process.env.UPDATE_TUTORIAL === '1') {
      mkdirSync(RENDER_DIR, { recursive: true });
      for (const { name, text } of chapters()) writeFileSync(join(RENDER_DIR, name), renderTutorial(text, run, { fenceLanguages: true }));
    }
    expect(failuresOf(run)).toEqual([]);
  }, 1_800_000);
});
