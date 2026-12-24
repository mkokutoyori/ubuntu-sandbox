/*
 * Livre « Administrer et securiser une base Oracle, de zero a heros ». Le lab de l'Hotel des Trois Sapins est construit par src/labs/oracleAdminZeroToHero/build.ts,
 * exporte dans tutoriels/oracle-administrer-securiser-de-zero-a-heros/labs/00-hotel.json. Chaque chapitre a SON lab, chapitre-NN.json : l'hotel tel que le lecteur le
 * trouve en ouvrant le chapitre. Le test rouvre ce fichier, y tape toutes les etapes du chapitre, et chacune doit afficher ce que le texte annonce ; l'etat ou le chapitre
 * finit devient le lab du suivant. labHealth.ts verifie en plus chaque fichier rouvert seul.
 *
 * Regenerate the starting lab with:        UPDATE_LABS=1 npx vitest run --maxWorkers=1 src/__tests__/unit/labs/oracle-admin-zero-to-hero.test.ts -t "builds the lab"
 * Regenerate one part (texts and labs):    UPDATE_TUTORIAL=1 npx vitest run --maxWorkers=1 src/__tests__/unit/labs/oracle-admin-zero-to-hero.test.ts -t "part 2 "
 * Replay one chapter alone:                 npx vitest run --maxWorkers=1 src/__tests__/unit/labs/oracle-admin-zero-to-hero.test.ts -t "chapter 12 "
 * TUTORIAL_DUMP=<file> writes what every step printed.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { appendFileSync, copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import type { Equipment } from '@/network';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { runTutorial, type TutorialRun } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';
import { buildHotel } from '@/labs/oracleAdminZeroToHero/build';
import { BOOK_CLOCK_ORIGIN_MS, LAB_DEVICES, PROJECT_NAME, STARTING_LAB } from '@/labs/oracleAdminZeroToHero/plan';
import { BOOK_CHAPTERS } from '@/labs/oracleAdminZeroToHero/parts';
import { LAB_HEALTH } from '@/labs/oracleAdminZeroToHero/labHealth';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/oracle-administrer-securiser-de-zero-a-heros');
const FIRST_LAB_CARRYING_ITS_LOGS = 44;
const LARGEST_INDENTED_LAB = 2_000_000;
const LAB_DIR = join(BOOK_DIR, 'labs');
const SOURCE_DIR = join(BOOK_DIR, 'sources');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const STEP_REFERENCE = /\{\{step:([a-z0-9-]+)\}\}/g;
const REFUSAL = /Command fail|not found|ORA-\d|SP2-\d|Failed to|No such file/i;
const ALL_STEPS = BOOK_CHAPTERS.flatMap((chapter) => chapter.steps);

let scheduler: VirtualTimeScheduler;

beforeEach(() => {
  scheduler = new VirtualTimeScheduler();
  scheduler.setEpochOrigin(BOOK_CLOCK_ORIGIN_MS);
  __setDefaultScheduler(scheduler);
  restoreProductionDefaults();
  resetAllOracleInstances();
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  useNetworkStore.getState().clearAll();
});

interface Chapter { readonly name: string; readonly text: string; readonly shown: readonly string[] }

function chapters(): Chapter[] {
  return readdirSync(SOURCE_DIR).filter((name) => name.endsWith('.md')).sort().map((name) => {
    const text = readFileSync(join(SOURCE_DIR, name), 'utf8');
    return { name, text, shown: [...text.matchAll(STEP_REFERENCE)].map((match) => match[1]) };
  });
}

const savedInsideTheLab = (text: string): number[] => [...text.matchAll(/"exportedAt": "([^"]+)"/g)].slice(1).map((match) => Date.parse(match[1]));

async function reopened(file: string): Promise<Map<string, Equipment>> {
  const text = readFileSync(join(LAB_DIR, file), 'utf8');
  scheduler.setEpochOrigin(Math.max(BOOK_CLOCK_ORIGIN_MS, ...savedInsideTheLab(text)));
  const topology = JSON.parse(text) as TopologyExport;
  const result = await importTopology(topology);
  expect(result.warnings).toEqual([]);
  expect(result.deviceInstances.size).toBe(topology.devices.length);
  expect(result.connections.length).toBe(topology.connections.length);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  return new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
}

function writeLab(file: string, carriesItsLogs = false): void {
  const { deviceInstances, connections } = useNetworkStore.getState();
  mkdirSync(LAB_DIR, { recursive: true });
  const topology = exportTopology(PROJECT_NAME, deviceInstances, connections, carriesItsLogs ? { moment: 'timePasses' } : {});
  const dense = JSON.stringify(topology);
  writeFileSync(join(LAB_DIR, file), `${dense.length > LARGEST_INDENTED_LAB ? dense : JSON.stringify(topology, null, 2)}\n`);
}

function writeChapters(run: TutorialRun): void {
  const played = new Set(run.records.map((record) => record.step.id));
  mkdirSync(RENDER_DIR, { recursive: true });
  for (const { name, text, shown } of chapters()) {
    if (shown.every((id) => played.has(id))) writeFileSync(join(RENDER_DIR, name), renderTutorial(text, run, { fenceLanguages: true }));
  }
}

describe('Livre Administrer et securiser une base Oracle, de zero a heros', () => {
  it('declares unique steps, each with an expectation, each shown exactly once in the chapters', () => {
    expect(new Set(ALL_STEPS.map((step) => step.id)).size).toBe(ALL_STEPS.length);
    for (const step of ALL_STEPS) expect(step.expects.length, step.id).toBeGreaterThan(0);
    expect(chapters().flatMap(({ shown }) => shown).sort()).toEqual(ALL_STEPS.map((step) => step.id).sort());
  });

  it('builds the lab without a refused command and exports it', async () => {
    const lab = await buildHotel();
    expect(lab.bench.transcript.filter((step) => REFUSAL.test(step.output)).map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    expect([...lab.devices.keys()].sort()).toEqual([...LAB_DEVICES].sort());
    if (process.env.UPDATE_LABS === '1') writeLab(STARTING_LAB);
  }, 300_000);

  it('carries a health check for every lab file of the folder, and only for them', () => {
    expect(Object.keys(LAB_HEALTH).sort()).toEqual(readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort());
  });

  it.each(Object.keys(LAB_HEALTH))('%s reopens without a warning nor an error, and works', async (file) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const devices = await reopened(file);
    for (const { device, command, expects, forbids } of LAB_HEALTH[file]) {
      const output = await scheduler.advanceUntilSettled(devices.get(device)!.executeCommand(command));
      for (const pattern of expects) expect(output, `${file} ${device}> ${command}`).toMatch(pattern);
      for (const pattern of forbids ?? []) expect(output, `${file} ${device}> ${command}`).not.toMatch(pattern);
    }
    expect(errors.mock.calls).toEqual([]);
    errors.mockRestore();
  }, 300_000);

  it('gives every chapter its own lab', () => {
    const written = chapters().map(({ name }) => Number(name.slice(0, 2))).filter((number) => number > 0 && number <= 45);
    const files = new Set(readdirSync(LAB_DIR));
    expect(BOOK_CHAPTERS.map((chapter) => chapter.number)).toEqual(written);
    expect(BOOK_CHAPTERS.filter((chapter) => !files.has(chapter.lab)).map((chapter) => chapter.lab)).toEqual([]);
  });

  it.each(BOOK_CHAPTERS.map((chapter) => [chapter.part, chapter.number, chapter] as const))('part %i chapter %i replays every step on its own lab and each prints what the book says', async (_part, _number, chapter) => {
    const updating = process.env.UPDATE_TUTORIAL === '1';
    if (updating && chapter.startsFromScratch) copyFileSync(join(LAB_DIR, STARTING_LAB), join(LAB_DIR, chapter.lab));
    const run = await runTutorial(await reopened(chapter.lab), chapter.steps);
    if (process.env.TUTORIAL_DUMP) {
      appendFileSync(process.env.TUTORIAL_DUMP, run.records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.parts.map((typed) => `${typed.prompt ?? ''}${typed.command}\n${typed.output}`).join('\n')}\n\n`).join(''));
    }
    if (updating) {
      writeChapters(run);
      const next = BOOK_CHAPTERS.find((candidate) => candidate.number === chapter.number + 1);
      if (next !== undefined && !next.startsFromScratch) writeLab(next.lab, next.number >= FIRST_LAB_CARRYING_ITS_LOGS);
    }
    const failures = run.records
      .filter((record) => record.missing.length > 0 || record.forbidden.length > 0)
      .map((record) => `${record.step.id} @${record.step.device}: missing ${record.missing.join(' ')} forbidden ${record.forbidden.join(' ')}\n${record.command}\n${record.output}`);
    expect(failures).toEqual([]);
  }, 1_800_000);
});
