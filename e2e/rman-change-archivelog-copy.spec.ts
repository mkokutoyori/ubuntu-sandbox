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

test.describe('RMAN : CHANGE ARCHIVELOG et CHANGE COPY (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('un journal devient UNAVAILABLE (U dans LIST ARCHIVELOG), une copie aussi', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, 'alter database archivelog;');
    await typeCmd(page, 'alter database open;');
    await typeCmd(page, 'sql "alter system switch logfile";');
    await typeCmd(page, 'sql "alter system switch logfile";');
    await typeCmd(page, 'change archivelog all unavailable;');
    const changed = await modalText(page);
    const answer = changed.slice(changed.lastIndexOf('change archivelog all unavailable;'));
    expect(answer).toMatch(/changed archived log unavailable\narchived log file name=\S+ RECID=\d+ STAMP=\d+/);
    expect(answer).toMatch(/Changed \d+ objects to UNAVAILABLE status/);
    await typeCmd(page, 'list archivelog all;');
    const listing = await modalText(page);
    expect(listing.slice(listing.lastIndexOf('list archivelog all;'))).toMatch(/\n\d+\s+1\s+\d+\s+U /);
    await typeCmd(page, "backup as copy datafile 4 tag 'CP1';");
    await typeCmd(page, 'change copy of datafile 4 unavailable;');
    const copy = await modalText(page);
    expect(copy.slice(copy.lastIndexOf('change copy of datafile 4 unavailable;'))).toMatch(/changed datafile copy unavailable\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+\nChanged 1 objects to UNAVAILABLE status/);
    await typeCmd(page, 'list copy of datafile 4;');
    const copies = await modalText(page);
    expect(copies.slice(copies.lastIndexOf('list copy of datafile 4;'))).toMatch(/\n\d+\s+4\s+U /);
  });
});
