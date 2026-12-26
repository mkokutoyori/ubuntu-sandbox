/*
 * Livre « Cisco, de zero a heros ». Le reseau du Musee des Automates est construit par src/labs/ciscoZeroToHero/museum.ts et exporte dans
 * tutoriels/cisco-de-zero-a-heros/labs/00-depart.json ; chaque partie du livre est rejouee sur le lab rouvert depuis le point de controle
 * precedent, puis le lab obtenu est exporte comme point de controle suivant (labs/NN-*.json). Les chapitres sources (sources/*.md) nomment
 * les etapes par {{step:id}} ; le rendu (rendu/*.md) porte les sorties capturees, et c'est lui que la chaine PDF met en page.
 *
 * Regenerate the labs with:     UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/cisco-zero-to-hero.test.ts
 * Regenerate the chapters with: UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/labs/cisco-zero-to-hero.test.ts
 * Read every step with:         TUTORIAL_DUMP=/tmp/steps.txt npx vitest run src/__tests__/unit/labs/cisco-zero-to-hero.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { runTutorial, type TutorialRecord } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';
import { buildMuseum } from '@/labs/ciscoZeroToHero/museum';
import { BOOK_OPENS_AT, MUSEUM_DEVICES, MUSEUM_LINKS, PROJECT_NAME } from '@/labs/ciscoZeroToHero/plan';
import { BOOK_PARTS, BOOK_STEPS, DEPARTURE_LAB } from '@/labs/ciscoZeroToHero/steps';
import { STEP_REFERENCE, blankCanvas, bookChapters, exportCanvas, openBookAt, openedLikeTheImportButton, stepFailures } from '../../support/tutorialBook';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/cisco-de-zero-a-heros');
const LAB_DIR = join(BOOK_DIR, 'labs');
const SOURCE_DIR = join(BOOK_DIR, 'sources');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const DEPARTURE_FILE = join(LAB_DIR, DEPARTURE_LAB);
const UPDATES_LABS = process.env.UPDATE_LABS === '1';
const REFUSED = /Command fail|not found|Unknown action|Failed to|No such file|Invalid input|^%|^Error:/im;

beforeEach(() => openBookAt(BOOK_OPENS_AT));

describe('Livre Cisco, de zero a heros', () => {
  it('declares unique steps, each with an expectation, each shown exactly once in the chapters', () => {
    expect(new Set(BOOK_STEPS.map((step) => step.id)).size).toBe(BOOK_STEPS.length);
    for (const step of BOOK_STEPS) expect(step.expects.length, step.id).toBeGreaterThan(0);
    const shown = bookChapters(SOURCE_DIR).flatMap(({ text }) => [...text.matchAll(STEP_REFERENCE)].map((match) => match[1]));
    expect([...shown].sort()).toEqual(BOOK_STEPS.map((step) => step.id).sort());
  });

  it('lays out every chapter, in order, and only them', () => {
    const { chapters } = JSON.parse(readFileSync(join(BOOK_DIR, 'book.json'), 'utf8')) as { chapters: string[] };
    expect(chapters).toEqual(bookChapters(SOURCE_DIR).map(({ name }) => `rendu/${name}`));
  });

  it('builds the departure lab without a refused command and exports it', async () => {
    const lab = await buildMuseum();
    const refused = lab.bench.transcript.filter((step) => REFUSED.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    expect([...lab.devices.keys()].sort()).toEqual([...MUSEUM_DEVICES].sort());
    expect(useNetworkStore.getState().connections).toHaveLength(MUSEUM_LINKS);
    if (UPDATES_LABS) exportCanvas(PROJECT_NAME, DEPARTURE_FILE, { moment: 'frozen' });
  }, 300_000);

  it.skipIf(!existsSync(DEPARTURE_FILE) && !UPDATES_LABS)('replays every part from the previous checkpoint and each step prints what the book says', async () => {
    const records: TutorialRecord[] = [];
    const variables: Record<string, string> = {};
    let checkpoint = DEPARTURE_FILE;
    for (const part of BOOK_PARTS) {
      const { devices, warnings, errors } = await openedLikeTheImportButton(checkpoint);
      expect([...warnings, ...errors], part.name).toEqual([]);
      const run = await runTutorial(devices, part.steps);
      records.push(...run.records);
      Object.assign(variables, run.variables);
      if (process.env.TUTORIAL_DUMP) {
        writeFileSync(process.env.TUTORIAL_DUMP, records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.command}\n${record.output}`).join('\n\n'));
      }
      expect(stepFailures(run), part.name).toEqual([]);
      checkpoint = join(LAB_DIR, part.snapshot);
      if (UPDATES_LABS) exportCanvas(PROJECT_NAME, checkpoint, { moment: 'frozen' });
      blankCanvas();
    }
    if (process.env.UPDATE_TUTORIAL === '1') {
      mkdirSync(RENDER_DIR, { recursive: true });
      for (const { name, text } of bookChapters(SOURCE_DIR)) {
        writeFileSync(join(RENDER_DIR, name), renderTutorial(text, { records, variables }, { fenceLanguages: true }));
      }
    }
  }, 1_800_000);
});
