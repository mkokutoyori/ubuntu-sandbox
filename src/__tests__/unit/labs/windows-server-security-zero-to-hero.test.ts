/*
 * Livre « Administrer et securiser un serveur Windows, de zero a heros ». Le lab de depart du Cabinet Arpege est construit par
 * src/labs/windowsServerSecurityZeroToHero/arpege.ts, exporte dans tutoriels/securiser-windows-server-de-zero-a-heros/labs/00-cabinet.json, puis
 * chaque fichier du dossier labs/ est rouvert comme le fait le bouton Import (canevas vide, reglages de production) : ni exception, ni
 * avertissement, toutes les machines et tous les cables, et le lab fait ce que le livre dit a ce point (LAB_HEALTH). Le livre se rejoue par
 * segments : chaque partie part du lab que le lecteur ouvre (BOOK_SEGMENTS), a la date du livre (BOOK_OPENS_AT), chaque etape doit afficher ce que
 * le texte annonce, et la fin du segment est le lab de la partie suivante. Les chapitres sources (sources/*.md) nomment les etapes par {{step:id}},
 * le rendu (rendu/*.md) porte les sorties capturees, et la chaine PDF (scripts/tutorial-pdf) le met en page.
 *
 * Regenerate the labs and the chapters with: UPDATE_LABS=1 UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/labs/windows-server-security-zero-to-hero.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { appendFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { runTutorial } from '@/labs/tutorial/engine';
import { bookChapters, exportCanvas, openBookAt, openedLikeTheImportButton, stepFailures, STEP_REFERENCE } from '../../support/tutorialBook';
import { renderTutorial } from '@/labs/tutorial/render';
import { buildArpege } from '@/labs/windowsServerSecurityZeroToHero/arpege';
import { ARPEGE_DEVICES, BOOK_OPENS_AT, PROJECT_NAME } from '@/labs/windowsServerSecurityZeroToHero/plan';
import { LAB_HEALTH } from '@/labs/windowsServerSecurityZeroToHero/labHealth';
import { BOOK_SEGMENTS, BOOK_STEPS, stepsOfSegment } from '@/labs/windowsServerSecurityZeroToHero/steps';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros');
const LAB_DIR = join(BOOK_DIR, 'labs');
const DEPARTURE_LAB = '00-cabinet.json';
const SOURCE_DIR = join(BOOK_DIR, 'sources');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const LAB_FILES = existsSync(LAB_DIR) ? readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort() : [];

beforeEach(() => openBookAt(BOOK_OPENS_AT));

const canvasDevices = (): string[] => [...useNetworkStore.getState().deviceInstances.values()].map((device) => device.getName()).sort();

const leaveLab = (file: string): void => {
  if (process.env.UPDATE_LABS === '1') exportCanvas(PROJECT_NAME, join(LAB_DIR, file), { moment: 'frozen' });
};

const stepsShownIn = (text: string): string[] => [...text.matchAll(STEP_REFERENCE)].map((match) => match[1]);

const chapters = (): { name: string; text: string }[] => bookChapters(SOURCE_DIR);

describe('Livre Administrer et securiser un serveur Windows, de zero a heros', () => {
  it('declares unique steps, each with an expectation, each shown exactly once in the chapters', () => {
    expect(new Set(BOOK_STEPS.map((step) => step.id)).size).toBe(BOOK_STEPS.length);
    for (const step of BOOK_STEPS) expect(step.expects.length, step.id).toBeGreaterThan(0);
    const shown = chapters().flatMap(({ text }) => stepsShownIn(text));
    expect([...shown].sort()).toEqual(BOOK_STEPS.map((step) => step.id).sort());
  });

  it('builds the departure lab without a refused command and exports it', async () => {
    const lab = await buildArpege();
    const refused = lab.bench.transcript.filter((step) => /Command fail|not found|Unknown action|Failed to|No such file|Invalid input|^%/im.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    expect(canvasDevices()).toEqual([...ARPEGE_DEVICES].sort());
    leaveLab(DEPARTURE_LAB);
  }, 300_000);

  it.each(BOOK_SEGMENTS)('replays the book from $from through $through, and each step prints what the book says', async (segment) => {
    const { devices } = await openedLikeTheImportButton(join(LAB_DIR, segment.from));
    const run = await runTutorial(devices, stepsOfSegment(segment));
    if (process.env.TUTORIAL_DUMP) {
      appendFileSync(process.env.TUTORIAL_DUMP, run.records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.command}\n${record.output}\n\n`).join(''));
    }
    if (process.env.UPDATE_TUTORIAL === '1') {
      mkdirSync(RENDER_DIR, { recursive: true });
      const played = new Set(run.records.map((record) => record.step.id));
      for (const { name, text } of chapters().filter((chapter) => stepsShownIn(chapter.text).every((id) => played.has(id)))) {
        writeFileSync(join(RENDER_DIR, name), renderTutorial(text, run, { fenceLanguages: true }));
      }
    }
    expect(stepFailures(run)).toEqual([]);
    expect(canvasDevices()).toEqual([...segment.devices].sort());
    if (segment.leaves !== null) leaveLab(segment.leaves);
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
});
