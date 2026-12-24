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

test.describe('RMAN : BACKUP KEEP UNTIL (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('une commande, trois jeux sous une banniere, Keep: NOLOGS dans LIST BACKUP', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, "backup datafile 4 keep until time 'sysdate+1' tag 'K1';");
    const out = await modalText(page);
    const backup = out.slice(out.lastIndexOf("tag 'K1';"));
    expect(backup).toMatch(/backup will be obsolete on date \d\d-[A-Z]{3}-\d\d\narchived logs will not be kept or backed up\nchannel ORA_DISK_1: starting full datafile backup set/);
    expect(backup).toMatch(/using channel ORA_DISK_1\nbackup will be obsolete on date[^\n]*\narchived logs will not be kept or backed up\nchannel ORA_DISK_1: starting full datafile backup set\nchannel ORA_DISK_1: specifying datafile\(s\) in backup set\nincluding current SPFILE in backup set/);
    expect(backup).toContain('including current control file in backup set');
    expect(backup.match(/Finished backup at/g)?.length).toBe(1);
    await typeCmd(page, "list backup tag 'K1';");
    const listing = await modalText(page);
    expect(listing.slice(listing.lastIndexOf("list backup tag 'K1';")).match(/Keep: NOLOGS\s+Until: \d\d-[A-Z]{3}-\d\d/g)?.length).toBe(3);
  });
});
