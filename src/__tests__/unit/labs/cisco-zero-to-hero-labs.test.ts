/*
 * Every lab shipped with the book « Cisco, de zero a heros » (tutoriels/cisco-de-zero-a-heros/labs/*.json) is opened exactly as the Import
 * button does it (the file text through JSON.parse, importTopology, replaceTopology) in a blank canvas and under the production defaults:
 * the import must neither throw, nor warn, nor log an error, must bring back every device and every cable of the file, and the lab must then
 * do what the book says it does at that checkpoint (LAB_HEALTH). A file of the folder without its checks fails the suite, so a new
 * checkpoint cannot ship unchecked.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readdirSync } from 'fs';
import { join, resolve } from 'path';
import { useNetworkStore } from '@/store/networkStore';
import { runTutorial } from '@/labs/tutorial/engine';
import { LAB_HEALTH } from '@/labs/ciscoZeroToHero/labHealth';
import { BOOK_OPENS_AT } from '@/labs/ciscoZeroToHero/plan';
import { openBookAt, openedLikeTheImportButton, stepFailures } from '../../support/tutorialBook';

const LAB_DIR = resolve(process.cwd(), 'tutoriels/cisco-de-zero-a-heros/labs');
const LAB_FILES = readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort();

beforeEach(() => openBookAt(BOOK_OPENS_AT));

describe('Labs du livre Cisco, de zero a heros', () => {
  it('every lab of the folder has its checks, and every check names a lab of the folder', () => {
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
