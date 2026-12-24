import { test, expect } from '@playwright/test';
import { join } from 'path';
import { readdirSync } from 'fs';
import { openLabThroughImportButton, runOnLabDevice } from './helpers/bookLab';
import { LAB_HEALTH } from '../src/labs/oracleAdminZeroToHero/labHealth';

test.use({ deviceScaleFactor: 1, viewport: { width: 1800, height: 1000 } });
test.setTimeout(240_000);

const LAB_DIR = join(process.cwd(), 'tutoriels/oracle-administrer-securiser-de-zero-a-heros/labs');

for (const file of readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort()) {
  test(`${file} (Oracle administration book) opens through the Import button, every device and cable, and passes its checks`, async ({ page }) => {
    const opened = await openLabThroughImportButton(page, join(LAB_DIR, file));
    expect(opened.missingCables).toEqual([]);
    expect(opened.cables).toBe(opened.expectedCables);
    for (const { device, command, expects, forbids } of LAB_HEALTH[file]) {
      const output = await runOnLabDevice(page, device, command);
      for (const pattern of expects) expect(output, `${device}> ${command}`).toMatch(pattern);
      for (const pattern of forbids ?? []) expect(output, `${device}> ${command}`).not.toMatch(pattern);
    }
    expect(opened.pageErrors).toEqual([]);
  });
}
