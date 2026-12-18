import { test, expect } from '@playwright/test';
import { join } from 'path';
import { readdirSync } from 'fs';
import { openLabThroughImportButton, runOnLabDevice } from './helpers/bookLab';

test.use({ deviceScaleFactor: 1, viewport: { width: 1800, height: 1000 } });
test.setTimeout(240_000);

const LAB_DIR = join(process.cwd(), 'tutoriels/fortigate-de-zero-a-heros/labs');
const LAB_FILES = readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort();

const CAMPUS_PING = { device: 'INTERNET', command: 'ping -c 2 198.51.100.1' };

for (const file of LAB_FILES) {
  test(`${file} opens through the Import button with no warning, every device and cable, and answers`, async ({ page }) => {
    const opened = await openLabThroughImportButton(page, join(LAB_DIR, file));
    expect(opened.missingCables).toEqual([]);
    expect(opened.cables).toBe(opened.expectedCables);
    if (opened.deviceNames.includes(CAMPUS_PING.device)) {
      expect(await runOnLabDevice(page, CAMPUS_PING.device, CAMPUS_PING.command)).toMatch(/(?<![0-9])0% packet loss/);
    }
    expect(opened.pageErrors).toEqual([]);
  });
}
