import { test, expect, type Page } from '@playwright/test';

async function waitForStore(page: Page): Promise<void> {
  await page.waitForFunction(() => !!(window as Record<string, unknown>).__networkStore, { timeout: 45_000 });
}

async function addDevice(page: Page, type: string, x: number, y: number): Promise<string> {
  return page.evaluate(({ type, x, y }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { addDevice(t: string, x: number, y: number): { id: string } } };
    return store.getState().addDevice(type, x, y).id;
  }, { type, x, y });
}

async function openTerminal(page: Page, id: string): Promise<void> {
  await page.locator(`[data-device-id="${id}"]`).first().dblclick({ timeout: 8_000 });
  await page.locator('[data-testid="terminal-modal"]').waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForTimeout(800);
}

async function typeCmd(page: Page, command: string): Promise<void> {
  const input = page.locator('[data-testid="terminal-modal"] input[type="text"]').last();
  await input.click();
  await input.fill(command);
  await input.press('Enter');
  await page.waitForTimeout(600);
}

async function modalText(page: Page): Promise<string> {
  return (await page.locator('[data-testid="terminal-modal"]').innerText()).trim();
}

test.describe('RMAN : VALIDATE (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('VALIDATE DATAFILE liste les fichiers puis le rapport, VALIDATE BACKUPSET lit les pieces, un jeu inconnu donne RMAN-20215', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, "backup tablespace users tag 'T1';");
    await typeCmd(page, 'validate datafile 4;');
    const report = await modalText(page);
    const tail = report.slice(report.lastIndexOf('validate datafile 4;'));
    expect(tail).toMatch(/specifying datafile\(s\) for validation\ninput datafile file number=00004 name=\S+\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:01\nList of Datafiles/);
    expect(tail).toMatch(/File Name: \S+\n\s+Block Type Blocks Failing Blocks Processed/);
    await typeCmd(page, 'validate backupset 1;');
    const set = await modalText(page);
    expect(set.slice(set.lastIndexOf('validate backupset 1;'))).toMatch(/starting validation of datafile backup set\nchannel ORA_DISK_1: reading from backup piece \S+\nchannel ORA_DISK_1: piece handle=\S+ tag=T1\nchannel ORA_DISK_1: restored backup piece 1\nchannel ORA_DISK_1: validation complete/);
    await typeCmd(page, 'validate backupset 999;');
    const missing = await modalText(page);
    expect(missing.slice(missing.lastIndexOf('validate backupset 999;'))).toMatch(/RMAN-20215: backup set not found\nRMAN-06159: error while looking up backup set/);
  });

  test('RESTORE DATABASE VALIDATE valide les jeux un par un, VALIDATE DATABASE finit par le fichier de controle et le SPFILE', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, "backup tablespace users tag 'T1';");
    await typeCmd(page, 'restore database validate;');
    const restore = await modalText(page);
    const restoreTail = restore.slice(restore.lastIndexOf('restore database validate;'));
    expect(restoreTail).toMatch(/channel ORA_DISK_1: starting validation of datafile backup set\nchannel ORA_DISK_1: reading from backup piece \S+\nchannel ORA_DISK_1: piece handle=\S+ tag=T1\nchannel ORA_DISK_1: restored backup piece 1\nchannel ORA_DISK_1: validation complete, elapsed time: 00:00:01\n/);
    await typeCmd(page, 'validate database;');
    const database = await modalText(page);
    expect(database.slice(database.lastIndexOf('validate database;'))).toMatch(/including current control file for validation\nincluding current SPFILE in backup set\nchannel ORA_DISK_1: validation complete[^\n]*\nList of Control File and SPFILE\n=+\nFile Type\s+Status Blocks Failing Blocks Examined\n-+[ -]*\nSPFILE\s+OK\s+0\s+\d+\s*\nControl File\s+OK\s+0\s+\d+/);
  });
});
