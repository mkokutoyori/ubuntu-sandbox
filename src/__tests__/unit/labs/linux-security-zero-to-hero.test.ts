/*
 * Livre « Securiser un serveur Linux, de zero a heros ». Le lab de depart de la Clinique des Tilleuls est construit par
 * src/labs/linuxSecurityZeroToHero/clinic.ts, exporte dans tutoriels/securiser-linux-de-zero-a-heros/labs/00-clinique.json, puis chaque
 * fichier du dossier labs/ est rouvert comme le fait le bouton Import (JSON.parse, importTopology, replaceTopology, dans un canevas vide et
 * sous les reglages de production) : ni exception, ni avertissement, ni console.error, toutes les machines et tous les cables, et le lab fait
 * ce que le livre dit a ce point (LAB_HEALTH). Un fichier du dossier sans ses verifications fait tomber la suite. Enfin chaque etape du livre
 * est tapee sur le lab rouvert et doit afficher ce que le texte annonce ; les chapitres sources (sources/*.md) nomment les etapes par
 * {{step:id}}, le rendu (rendu/*.md) porte les sorties capturees, et c'est lui que la chaine PDF met en page.
 *
 * Regenerate the lab with:      UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/linux-security-zero-to-hero.test.ts
 * Regenerate the chapters with: UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/labs/linux-security-zero-to-hero.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { runTutorial, type TutorialRun } from '@/labs/tutorial/engine';
import { bookChapters, openedLikeTheImportButton, stepFailures, STEP_REFERENCE } from '../../support/tutorialBook';
import { renderTutorial } from '@/labs/tutorial/render';
import { buildClinic } from '@/labs/linuxSecurityZeroToHero/clinic';
import { CLINIC_DEVICES, PROJECT_NAME } from '@/labs/linuxSecurityZeroToHero/plan';
import { LAB_HEALTH } from '@/labs/linuxSecurityZeroToHero/labHealth';
import { BOOK_STEPS, CHECKPOINT_LABS, REPLAYS, stepsThrough } from '@/labs/linuxSecurityZeroToHero/steps';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros');
const LAB_DIR = join(BOOK_DIR, 'labs');
const DEPARTURE_LAB = join(LAB_DIR, '00-clinique.json');
const SOURCE_DIR = join(BOOK_DIR, 'sources');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const LAB_FILES = existsSync(LAB_DIR) ? readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort() : [];

const BOOK_OPENS_AT = Date.UTC(2026, 11, 23, 14, 0, 0);

beforeEach(() => {
  const clock = new VirtualTimeScheduler();
  clock.setEpochOrigin(BOOK_OPENS_AT);
  __setDefaultScheduler(clock);
  restoreProductionDefaults();
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  useNetworkStore.getState().clearAll();
});

const chapters = (): { name: string; text: string }[] => bookChapters(SOURCE_DIR);

describe('Livre Securiser un serveur Linux, de zero a heros', () => {
  it('declares unique steps, each with an expectation, each shown exactly once in the chapters', () => {
    expect(new Set(BOOK_STEPS.map((step) => step.id)).size).toBe(BOOK_STEPS.length);
    for (const step of BOOK_STEPS) expect(step.expects.length, step.id).toBeGreaterThan(0);
    const shown = chapters().flatMap(({ text }) => [...text.matchAll(STEP_REFERENCE)].map((match) => match[1]));
    expect([...shown].sort()).toEqual(BOOK_STEPS.map((step) => step.id).sort());
  });

  it('builds the departure lab without a refused command and exports it', async () => {
    const lab = await buildClinic();
    const refused = lab.bench.transcript.filter((step) => /Command fail|not found|Unknown action|Failed to|No such file|Invalid input|^%/im.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    const { deviceInstances, connections } = useNetworkStore.getState();
    const topology = exportTopology(PROJECT_NAME, deviceInstances, connections);
    expect(topology.devices.map((device) => device.name).sort()).toEqual([...CLINIC_DEVICES].sort());
    if (process.env.UPDATE_LABS === '1') {
      mkdirSync(dirname(DEPARTURE_LAB), { recursive: true });
      writeFileSync(DEPARTURE_LAB, `${JSON.stringify(topology, null, 2)}\n`);
    }
  }, 300_000);

  it.each(CHECKPOINT_LABS)('builds the checkpoint lab $file by replaying the book through $through', async (checkpoint) => {
    const { file, from, extend } = checkpoint;
    const { devices } = await openedLikeTheImportButton(join(LAB_DIR, from));
    expect(stepFailures(await runTutorial(devices, stepsThrough(checkpoint))), file).toEqual([]);
    await extend?.();
    const { deviceInstances, connections } = useNetworkStore.getState();
    const topology = exportTopology(PROJECT_NAME, deviceInstances, connections, { moment: 'frozen' });
    expect(topology.devices.map((device) => device.name).sort()).toEqual([...checkpoint.devices].sort());
    if (process.env.UPDATE_LABS === '1') writeFileSync(join(LAB_DIR, file), `${JSON.stringify(topology, null, 2)}\n`);
  }, 1_800_000);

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
    expect(stepFailures(await runTutorial(devices, LAB_HEALTH[file])), file).toEqual([]);
  }, 600_000);

  it.skipIf(!existsSync(DEPARTURE_LAB))('replays every step on the reopened lab and each prints what the book says', async () => {
    const runs: TutorialRun[] = [];
    for (const { lab, steps } of REPLAYS) {
      const { devices } = await openedLikeTheImportButton(join(LAB_DIR, lab));
      runs.push(await runTutorial(devices, steps));
    }
    const run: TutorialRun = { records: runs.flatMap(({ records }) => records), variables: Object.assign({}, ...runs.map(({ variables }) => variables)) };
    if (process.env.TUTORIAL_DUMP) {
      writeFileSync(process.env.TUTORIAL_DUMP, run.records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.command}\n${record.output}`).join('\n\n'));
    }
    if (process.env.UPDATE_TUTORIAL === '1') {
      mkdirSync(RENDER_DIR, { recursive: true });
      for (const { name, text } of chapters()) writeFileSync(join(RENDER_DIR, name), renderTutorial(text, run, { fenceLanguages: true }));
    }
    expect(stepFailures(run)).toEqual([]);
  }, 1_800_000);
});
