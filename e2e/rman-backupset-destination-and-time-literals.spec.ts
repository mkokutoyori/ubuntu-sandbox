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


async function since(page: Page, marker: string): Promise<string> {
  const text = await modalText(page);
  return text.slice(text.lastIndexOf(marker));
}

test.describe('RMAN : BACKUP BACKUPSET, TO DESTINATION, litteraux de temps et syntaxe DEBUG (terminal du navigateur)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('BACKUP BACKUPSET ajoute une copie, TO DESTINATION range le jeu sous le repertoire', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, 'sql "alter database archivelog";');
    await typeCmd(page, 'alter database open;');
    await typeCmd(page, 'backup backupset all;');
    expect(await since(page, 'backup backupset all;')).toContain('backup cancelled because there are no files to backup');
    await typeCmd(page, 'backup datafile 4 tag t1;');
    await typeCmd(page, 'backup backupset all;');
    const copy = await since(page, 'backup backupset all;');
    expect(copy).toMatch(/input backup set: count=\d+, stamp=\d+, piece=1/);
    expect(copy).toMatch(/piece handle=\S+o1_mf_nnnnf__[a-z0-9]{8}_\.bkp comment=NONE/);
    await typeCmd(page, "backup datafile 4 to destination '/tmp';");
    expect(await since(page, "backup datafile 4 to destination '/tmp';")).toMatch(/piece handle=\/tmp\/[A-Za-z0-9_]+\/backupset\/\d{4}_\d\d_\d\d\/o1_mf_nnndf_TAG\d{8}T\d{6}_[a-z0-9]{8}_\.bkp/);
    await typeCmd(page, "backup as copy datafile 4 to destination '/nonexistent_destination';");
    expect(await since(page, "backup as copy datafile 4 to destination '/nonexistent_destination';")).toContain('ORA-01264: Unable to create datafile copy file name');
    await typeCmd(page, 'backup backupset;');
    expect(await since(page, 'backup backupset;')).toContain('found ";": expecting one of: "all, completed, from, integer"');
  });

  test('litteraux de temps entre guillemets doubles et syntaxe DEBUG', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'list archivelog from time "zzz";');
    expect(await since(page, 'list archivelog from time "zzz";')).toContain('ORA-01858');
    await typeCmd(page, 'list archivelog from time "";');
    expect(await since(page, 'list archivelog from time "";')).toContain('ORA-01858: a non-numeric character was found where a numeric was expected');
    await typeCmd(page, 'debug;');
    expect(await since(page, 'debug;')).toContain('found ";": expecting one of: "all, duplicate, off, on, recover, restore, resync, sql"');
    await typeCmd(page, 'debug off;');
    expect(await since(page, 'debug off;')).toContain('Debugging set to level=0[HIGHEST]');
  });
});
