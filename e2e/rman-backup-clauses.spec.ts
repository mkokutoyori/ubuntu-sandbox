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

test.describe('RMAN : clauses de BACKUP (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('compresse, DELETE INPUT refuse, FILESPERSET construit', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'backup as compressed backupset tablespace users tag c;');
    const compressed = await modalText(page);
    expect(compressed.slice(compressed.lastIndexOf('backup as compressed'))).toContain('starting compressed full datafile backup set');
    await typeCmd(page, 'backup tablespace users delete input tag v;');
    const refused = await modalText(page);
    expect(refused.slice(refused.lastIndexOf('delete input tag v;'))).toContain('RMAN-06030: the DELETE [ALL] INPUT option may not be used with a datafile backup set');
    await typeCmd(page, 'backup tablespace users filesperset 1 tag a;');
    const unbuilt = await modalText(page);
    const tail = unbuilt.slice(unbuilt.lastIndexOf('filesperset 1 tag a;'));
    expect(tail).not.toContain('Tablespace not found');
    expect(tail).not.toContain('unknown command');
    expect(tail).toContain('starting full datafile backup set');
  });
});
