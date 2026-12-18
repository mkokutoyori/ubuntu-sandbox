import { test, expect } from '@playwright/test';
import { join } from 'path';
import { readFileSync } from 'fs';
import { openLabThroughImportButton, runOnLabDevice } from './helpers/bookLab';

test.use({ deviceScaleFactor: 1, viewport: { width: 1800, height: 1000 } });
test.setTimeout(240_000);

type LabWithOracle = { devices: Array<{ name: string; oracleIdentity?: { dbid: number } }> };

const RMAN_LAB = join(process.cwd(), 'tutoriels/rman-de-zero-a-heros/labs/refuge.json');

test('refuge.json (RMAN book) opens through the Import button, every device and cable, and its database is the one the book shows', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, RMAN_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  const lab = JSON.parse(readFileSync(RMAN_LAB, 'utf8')) as LabWithOracle;
  const dbid = lab.devices.find((device) => device.name === 'SRV-ORA')?.oracleIdentity?.dbid;
  expect(dbid).toBeDefined();
  const database = await runOnLabDevice(page, 'SRV-ORA',
    "su - oracle -c \"sqlplus -s / as sysdba <<'EOF'\nSET HEADING OFF\nSELECT dbid, open_mode FROM v\\$database;\nEOF\"");
  expect(database).toMatch(new RegExp(`\\b${dbid}\\s+READ WRITE\\b`));
  expect(await runOnLabDevice(page, 'SRV-ORA', 'ping -c 2 srv-sauv')).toMatch(/(?<![0-9])0% packet loss/);
  expect(opened.pageErrors).toEqual([]);
});
