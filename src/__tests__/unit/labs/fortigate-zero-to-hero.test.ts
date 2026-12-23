/*
 * Livre « FortiGate, de zero a heros ». Le lab Campus est construit par src/labs/tutorielFortigate/campus.ts et exporte dans
 * tutoriels/fortigate-de-zero-a-heros/labs/00-depart.json ; chaque partie du livre est rejouee sur le lab rouvert depuis le
 * point de controle precedent, puis le lab obtenu est exporte comme point de controle suivant (labs/NN-*.json). Les chapitres
 * sources (sources/*.md) nomment les etapes par {{step:id}} ; le rendu (rendu/*.md) porte les sorties capturees.
 *
 * The book opens on a fixed day in the past. The parts advance the simulated clock by the better part of an hour, so a book that opened at the wall
 * clock shipped certificates born in the future: labs 15 and 16, imported within that hour, refused the inspected HTTPS (certificate is not yet valid).
 *
 * Regenerate the labs with:     UPDATE_LABS=1 npx vitest run src/__tests__/unit/labs/fortigate-zero-to-hero.test.ts
 * Regenerate the chapters with: UPDATE_TUTORIAL=1 npx vitest run src/__tests__/unit/labs/fortigate-zero-to-hero.test.ts
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { restoreProductionDefaults } from '../../support/productionDefaults';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import type { Equipment } from '@/network';
import { runTutorial, type TutorialRecord, type TutorialRun } from '@/labs/tutorial/engine';
import { renderTutorial } from '@/labs/tutorial/render';
import { buildCampus } from '@/labs/tutorielFortigate/campus';
import { CAMPUS_DEVICES, PROJECT_NAME } from '@/labs/tutorielFortigate/plan';
import { BOOK_PARTS, BOOK_STEPS } from '@/labs/tutorielFortigate/steps';

const BOOK_DIR = resolve(process.cwd(), 'tutoriels/fortigate-de-zero-a-heros');
const LAB_DIR = join(BOOK_DIR, 'labs');
const DEPART_FILE = join(LAB_DIR, '00-depart.json');
const SOURCE_DIR = join(BOOK_DIR, 'sources');
const RENDER_DIR = join(BOOK_DIR, 'rendu');
const BOOK_OPENS_AT = Date.UTC(2026, 11, 22, 7, 30);
const STEP_REFERENCE = /\{\{step:([a-z0-9-]+)\}\}/g;

beforeEach(() => {
  const scheduler = new VirtualTimeScheduler();
  scheduler.setEpochOrigin(BOOK_OPENS_AT);
  __setDefaultScheduler(scheduler);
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

async function reopened(file: string): Promise<Map<string, Equipment>> {
  const topology = JSON.parse(readFileSync(file, 'utf8')) as TopologyExport;
  const result = await importTopology(topology);
  expect(result.warnings).toEqual([]);
  expect(result.deviceInstances.size).toBe(topology.devices.length);
  useNetworkStore.getState().replaceTopology(result.deviceInstances, result.connections);
  return new Map([...useNetworkStore.getState().deviceInstances.values()].map((device) => [device.getName(), device]));
}

function exported(file: string): void {
  const { deviceInstances, connections } = useNetworkStore.getState();
  const topology = exportTopology(PROJECT_NAME, deviceInstances, connections);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(topology, null, 2)}\n`);
}

function failures(records: readonly TutorialRecord[]): string[] {
  return records
    .filter((record) => record.missing.length > 0 || record.forbidden.length > 0)
    .map((record) => `${record.step.id} @${record.step.device}: missing ${record.missing.join(' ')} forbidden ${record.forbidden.join(' ')}\n${record.command}\n${record.output}`);
}

describe('Livre FortiGate, de zero a heros', () => {
  it('declares unique steps, each with an expectation, each shown exactly once in the chapters', () => {
    expect(new Set(BOOK_STEPS.map((step) => step.id)).size).toBe(BOOK_STEPS.length);
    for (const step of BOOK_STEPS) expect(step.expects.length, step.id).toBeGreaterThan(0);
    const shown = chapters().flatMap(({ text }) => [...text.matchAll(STEP_REFERENCE)].map((match) => match[1]));
    expect([...shown].sort()).toEqual(BOOK_STEPS.map((step) => step.id).sort());
  });

  it('builds the starting lab without a refused command and exports it', async () => {
    const lab = await buildCampus();
    const refused = lab.bench.transcript.filter((step) => /Command fail|not found|Unknown action|Failed to|No such file/i.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    expect([...lab.devices.keys()].sort()).toEqual([...CAMPUS_DEVICES].sort());
    expect(useNetworkStore.getState().connections).toHaveLength(12);
    if (process.env.UPDATE_LABS === '1') exported(DEPART_FILE);
  }, 300_000);

  it.each(BOOK_PARTS.filter((part) => part.lab !== undefined))('builds the starting lab of $name and exports it', async (part) => {
    const lab = await part.lab!.build();
    const refused = lab.bench.transcript.filter((step) => /Command fail|not found|Unknown action|Failed to|No such file/i.test(step.output));
    expect(refused.map((step) => `${step.device}> ${step.command}\n${step.output}`)).toEqual([]);
    expect([...lab.devices.keys()].sort()).toEqual([...part.lab!.devices].sort());
    expect(useNetworkStore.getState().connections).toHaveLength(part.lab!.links);
    if (process.env.UPDATE_LABS === '1') exported(join(LAB_DIR, part.lab!.file));
  }, 300_000);

  it.skipIf(!existsSync(DEPART_FILE))('replays every part from the previous checkpoint and each step prints what the book says', async () => {
    const records: TutorialRecord[] = [];
    const variables: Record<string, string> = {};
    let checkpoint = DEPART_FILE;
    for (const part of BOOK_PARTS) {
      if (part.lab !== undefined) checkpoint = join(LAB_DIR, part.lab.file);
      if (part.resume !== undefined) checkpoint = join(LAB_DIR, part.resume);
      const devices = await reopened(checkpoint);
      const run = await runTutorial(devices, part.steps);
      records.push(...run.records);
      Object.assign(variables, run.variables);
      expect(failures(run.records), part.name).toEqual([]);
      const snapshot = join(LAB_DIR, part.snapshot);
      if (process.env.UPDATE_LABS === '1') exported(snapshot);
      if (existsSync(snapshot) || process.env.UPDATE_LABS === '1') checkpoint = snapshot;
      resetCounters();
      resetDeviceCounters();
      MACAddress.resetCounter();
      EquipmentRegistry.resetInstance();
      useNetworkStore.getState().clearAll();
    }
    const whole: TutorialRun = { records, variables };
    if (process.env.TUTORIAL_DUMP) {
      writeFileSync(process.env.TUTORIAL_DUMP, records.map((record) => `### ${record.step.id} @${record.step.device}\n${record.command}\n${record.output}`).join('\n\n'));
    }
    if (process.env.UPDATE_TUTORIAL === '1') {
      mkdirSync(RENDER_DIR, { recursive: true });
      for (const { name, text } of chapters()) writeFileSync(join(RENDER_DIR, name), renderTutorial(text, whole, { fenceLanguages: true }));
    }
  }, 1_800_000);
});
