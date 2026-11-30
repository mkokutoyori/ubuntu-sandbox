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

test.describe('RMAN : lignes de BACKUP et refus mesures sur RMAN 23.26', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('BACKUP nomme ses fichiers et ses pieces, SWITCH et RESTORE refusent sur une base ouverte', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);

    await typeCmd(page, 'sqlplus / as sysdba');
    for (const statement of ['shutdown immediate', 'startup mount', 'alter database archivelog;', 'alter database open;']) await typeCmd(page, statement);
    await typeCmd(page, 'exit');

    await typeCmd(page, 'rman target /');
    expect(await modalText(page)).toContain('connected to target database');

    await typeCmd(page, 'backup datafile 4 tag t1;');
    const backup = await modalText(page);
    expect(backup).toContain('using target database control file instead of recovery catalog');
    expect(backup).toMatch(/input datafile file number=00004 name=\/\S+/);
    expect(backup).toMatch(/channel ORA_DISK_1: starting piece 1 at \d\d-[A-Z]{3}-\d\d/);
    expect(backup).toMatch(/piece handle=\S+ tag=T1 comment=NONE/);

    await typeCmd(page, 'switch datafile 4 to copy;');
    expect(await modalText(page)).toContain('RMAN-06572: database is open and datafile 4 is not offline');

    await typeCmd(page, 'restore controlfile from autobackup;');
    expect(await modalText(page)).toContain('RMAN-06496: must use the TO clause when the database is mounted or open');

    await typeCmd(page, 'exit');
  });

  test('une instance arretee ne donne pas de session autorisee', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);

    await typeCmd(page, 'sqlplus / as sysdba');
    await typeCmd(page, 'shutdown immediate');
    await typeCmd(page, 'exit');
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'recover database;');
    const text = await modalText(page);
    expect(text).toContain('RMAN-06403: could not obtain a fully authorized session');
    expect(text).toContain('ORA-27101: shared memory realm does not exist');
    await typeCmd(page, 'exit');
  });
});
