/*
 * Livre « La PKI, de zero a heros ». Le lab de depart de la Fruitiere de Combelune est construit par src/labs/pkiZeroToHero/combelune.ts et
 * exporte dans tutoriels/pki-de-zero-a-heros/labs/00-fruitiere.json, puis chaque fichier du dossier labs/ est rouvert comme le fait le bouton
 * Import (JSON.parse, importTopology, replaceTopology, dans un canevas vide et sous les reglages de production) : ni exception, ni avertissement,
 * ni console.error, toutes les machines et tous les cables, et le lab fait ce que le livre dit a ce point (LAB_HEALTH). Un fichier du dossier
 * sans ses verifications fait tomber la suite. Enfin chaque etape du livre est tapee sur le lab rouvert et doit afficher ce que le texte annonce ;
 * les chapitres sources (sources/*.md) nomment les etapes par {{step:id}}, le rendu (rendu/*.md) porte les sorties capturees, et c'est lui que
 * la chaine PDF met en page. Les points de reprise sont exportes pendant ce meme parcours, a la fin de leur etape.
 *
 * Regenerate the lab with:                       UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/pki-zero-to-hero.test.ts
 * Regenerate the chapters with:                  UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/labs/pki-zero-to-hero.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { runTutorial, type TutorialRun } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';
import { buildCombelune } from '@/labs/pkiZeroToHero/combelune';
import { COMBELUNE_DEVICES, PROJECT_NAME } from '@/labs/pkiZeroToHero/plan';
import { LAB_HEALTH } from '@/labs/pkiZeroToHero/labHealth';
import { BOOK_STEPS, CHECKPOINT_LABS, DEPARTURE_LAB } from '@/labs/pkiZeroToHero/steps';
import { bookChapters, exportCanvas, openBookAt, openedLikeTheImportButton, stepFailures, STEP_REFERENCE } from '../../support/tutorialBook';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/pki-de-zero-a-heros');
const LAB_DIR = join(BOOK_DIR, 'labs');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const LAB_FILES = existsSync(LAB_DIR) ? readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort() : [];
const BOOK_OPENS_AT = Date.UTC(2027, 0, 4, 8, 0, 0);

const chapters = (): { name: string; text: string }[] => bookChapters(join(BOOK_DIR, 'sources'));

beforeEach(() => { openBookAt(BOOK_OPENS_AT); });

describe('Livre La PKI, de zero a heros', () => {
  it('declares unique steps, each with an expectation, each shown exactly once in the chapters', () => {
    expect(new Set(BOOK_STEPS.map((step) => step.id)).size).toBe(BOOK_STEPS.length);
    for (const step of BOOK_STEPS) expect(step.expects.length, step.id).toBeGreaterThan(0);
    const shown = chapters().flatMap(({ text }) => [...text.matchAll(STEP_REFERENCE)].map((match) => match[1]));
    expect([...shown].sort()).toEqual(BOOK_STEPS.map((step) => step.id).sort());
  });

  it('builds the departure lab without a refused command and exports it', async () => {
    const lab = await buildCombelune();
    const refused = lab.bench.transcript.filter((step) => /Command fail|not found|Unknown action|Failed to|No such file|Invalid input|^%/im.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    const names = [...useNetworkStore.getState().deviceInstances.values()].map((device) => device.getName());
    expect(names.sort()).toEqual([...COMBELUNE_DEVICES].sort());
    if (process.env.UPDATE_LABS === '1') exportCanvas(PROJECT_NAME, join(LAB_DIR, DEPARTURE_LAB));
  }, 300_000);

  it('has checks for every lab of the folder, and every check names a lab of the folder', () => {
    expect(LAB_FILES.length).toBeGreaterThan(0);
    expect(LAB_FILES).toEqual(Object.keys(LAB_HEALTH).sort());
    expect(LAB_FILES).toEqual([DEPARTURE_LAB, ...CHECKPOINT_LABS.map(({ file }) => file)].sort());
  });

  it.each(LAB_FILES)('%s imports like the Import button, without error, and works', async (file) => {
    const { devices, topology, warnings, errors } = await openedLikeTheImportButton(join(LAB_DIR, file));
    expect(warnings, file).toEqual([]);
    expect(errors, file).toEqual([]);
    expect([...devices.keys()].sort(), file).toEqual(topology.devices.map((device) => device.name).sort());
    expect(useNetworkStore.getState().connections, file).toHaveLength(topology.connections.length);
    expect(stepFailures(await runTutorial(devices, LAB_HEALTH[file])), file).toEqual([]);
  }, 600_000);

  it.skipIf(!existsSync(join(LAB_DIR, DEPARTURE_LAB)))('replays every step on the reopened lab and each prints what the book says', async () => {
    const { devices } = await openedLikeTheImportButton(join(LAB_DIR, DEPARTURE_LAB));
    const checkpoints = new Map(CHECKPOINT_LABS.map(({ file, through }) => [through, file]));
    const run: TutorialRun = await runTutorial(devices, BOOK_STEPS, (step) => {
      const file = checkpoints.get(step.id);
      if (file !== undefined && process.env.UPDATE_LABS === '1') exportCanvas(PROJECT_NAME, join(LAB_DIR, file), { moment: 'frozen' });
    });
    if (process.env.TUTORIAL_DUMP) {
      writeFileSync(process.env.TUTORIAL_DUMP, run.records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.command}\n>>>\n${record.output}`).join('\n\n'));
    }
    if (process.env.UPDATE_TUTORIAL === '1') {
      mkdirSync(RENDER_DIR, { recursive: true });
      for (const { name, text } of chapters()) writeFileSync(join(RENDER_DIR, name), renderTutorial(text, run, { fenceLanguages: true }));
    }
    expect(stepFailures(run)).toEqual([]);
  }, 1_800_000);
});
