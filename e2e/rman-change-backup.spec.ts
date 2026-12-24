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

const QUESTION = 'Do you really want to delete the above objects (enter YES or NO)?';

test.describe('RMAN : CHANGE BACKUP (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('KEEP UNTIL, UNAVAILABLE, KEEP FOREVER refuse, DELETE demande confirmation, UNCATALOG garde le fichier', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, "backup tablespace users tag 'T1';");
    await typeCmd(page, "list backup of tablespace users summary tag 'T1';");
    expect(await modalText(page)).toMatch(/Key +TY LV S Device Type[^\n]*\n[- ]+\n\d+ +B +F +A DISK[^\n]* T1/);
    await typeCmd(page, "list backup of tablespace users tag 'T1';");
    expect(await modalText(page)).toContain('List of Backup Sets');
    await typeCmd(page, "change backup tag 'T1' keep until time 'sysdate+7';");
    const kept = await modalText(page);
    expect(kept.slice(kept.lastIndexOf("keep until time 'sysdate+7';"))).toMatch(/keep attributes for the backup are changed\nbackup will be obsolete on date \d\d-[A-Z]{3}-\d\d\nbackup set key=\d+ RECID=\d+ STAMP=\d+/);
    await typeCmd(page, 'list backup of tablespace users;');
    expect(await modalText(page)).toMatch(/Piece Name: \S+\n +Keep: BACKUP_LOGS +Until: \d\d-[A-Z]{3}-\d\d/);
    await typeCmd(page, "change backup tag 'T1' unavailable;");
    expect(await modalText(page)).toMatch(/Changed 1 objects to UNAVAILABLE status/);
    await typeCmd(page, 'list backup summary;');
    expect(await modalText(page)).toMatch(/\d+ +B +F +U DISK/);
    await typeCmd(page, "change backup tag 'T1' available;");
    await typeCmd(page, "change backup tag 'T1' keep forever;");
    const forever = await modalText(page);
    expect(forever.slice(forever.lastIndexOf("keep forever;"))).toContain('RMAN-06522: KEEP FOREVER option is not supported without the recovery catalog');
    await typeCmd(page, "change backup tag 'T1' delete;");
    expect(await modalText(page)).toContain(QUESTION);
    await typeCmd(page, 'no');
    await typeCmd(page, "change backup tag 'T1' uncatalog;");
    await typeCmd(page, 'yes');
    const done = await modalText(page);
    expect(done).toMatch(/uncataloged backup piece\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\nUncataloged 1 objects/);
    await typeCmd(page, 'exit');
  });
});
