/*
 * Livre « Administrer et securiser une base Oracle, de zero a heros ». Le lab de l'Hotel des Trois Sapins est construit par src/labs/oracleAdminZeroToHero/build.ts,
 * exporte dans tutoriels/oracle-administrer-securiser-de-zero-a-heros/labs/00-hotel.json, puis chaque partie du livre rouvre SON fichier de lab et y tape toutes ses
 * etapes : chacune doit afficher ce que le texte annonce. Une partie qui « laisse » un lab (parts.ts, `leaves`) exporte l'etat ou elle finit ; la partie suivante en part,
 * et labHealth.ts verifie chaque fichier rouvert seul.
 *
 * Regenerate the starting lab with:        UPDATE_LABS=1 npx vitest run --maxWorkers=1 src/__tests__/unit/labs/oracle-admin-zero-to-hero.test.ts -t "builds the lab"
 * Regenerate one part (and what it leaves): UPDATE_TUTORIAL=1 npx vitest run --maxWorkers=1 src/__tests__/unit/labs/oracle-admin-zero-to-hero.test.ts -t "part 2 replays"
 * TUTORIAL_DUMP=<file> writes what every step printed.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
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
import { BOOK_PARTS } from '@/labs/oracleAdminZeroToHero/parts';
import { LAB_HEALTH } from '@/labs/oracleAdminZeroToHero/labHealth';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/oracle-administrer-securiser-de-zero-a-heros');
const LAB_DIR = join(BOOK_DIR, 'labs');
const SOURCE_DIR = join(BOOK_DIR, 'sources');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const STEP_REFERENCE = /\{\{step:([a-z0-9-]+)\}\}/g;
const REFUSAL = /Command fail|not found|ORA-\d|SP2-\d|Failed to|No such file/i;
const ALL_STEPS = BOOK_PARTS.flatMap((part) => part.steps);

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

async function reopened(file: string): Promise<Map<string, Equipment>> {
  const topology = JSON.parse(readFileSync(join(LAB_DIR, file), 'utf8')) as TopologyExport;
  const result = await importTopology(topology);
  expect(result.warnings).toEqual([]);
  expect(result.deviceInstances.size).toBe(topology.devices.length);
  expect(result.connections.length).toBe(topology.connections.length);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  return new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
}

function writeLab(file: string): void {
  const { deviceInstances, connections } = useNetworkStore.getState();
  mkdirSync(LAB_DIR, { recursive: true });
  writeFileSync(join(LAB_DIR, file), `${JSON.stringify(exportTopology(PROJECT_NAME, deviceInstances, connections), null, 2)}\n`);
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

  const playable = BOOK_PARTS.filter((part) => part.steps.length > 0 && existsSync(join(LAB_DIR, part.lab)));
  it.each(playable.map((part) => [part.name, part] as const))('%s replays every step on its reopened lab and each prints what the book says', async (_name, part) => {
    const run = await runTutorial(await reopened(part.lab), part.steps);
    if (process.env.TUTORIAL_DUMP) {
      writeFileSync(process.env.TUTORIAL_DUMP, run.records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.parts.map((typed) => `${typed.prompt ?? ''}${typed.command}\n${typed.output}`).join('\n')}`).join('\n\n'));
    }
    if (process.env.UPDATE_TUTORIAL === '1') {
      writeChapters(run);
      if (part.leaves !== undefined) writeLab(part.leaves);
    }
    const failures = run.records
      .filter((record) => record.missing.length > 0 || record.forbidden.length > 0)
      .map((record) => `${record.step.id} @${record.step.device}: missing ${record.missing.join(' ')} forbidden ${record.forbidden.join(' ')}\n${record.command}\n${record.output}`);
    expect(failures).toEqual([]);
  }, 1_800_000);
});
