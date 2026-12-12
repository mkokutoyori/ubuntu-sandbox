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

test.describe('RMAN : VALIDATE CURRENT CONTROLFILE, SPFILE et copies de datafile (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('fichiers systeme, copie absente puis copie presente', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'validate current controlfile;');
    const control = await modalText(page);
    expect(control.slice(control.lastIndexOf('validate current controlfile;'))).toContain('including current control file for validation');
    await typeCmd(page, 'validate spfile;');
    const spfile = await modalText(page);
    expect(spfile.slice(spfile.lastIndexOf('validate spfile;'))).toContain('including current SPFILE in backup set');
    await typeCmd(page, 'validate copy of datafile 4;');
    const none = await modalText(page);
    expect(none.slice(none.lastIndexOf('validate copy of datafile 4;'))).toContain('RMAN-06587: one or more datafile copies were not found');
    await typeCmd(page, 'backup as copy tablespace users tag pc;');
    await typeCmd(page, 'validate datafilecopy all;');
    const copies = await modalText(page);
    expect(copies.slice(copies.lastIndexOf('validate datafilecopy all;'))).toContain('List of Datafile Copies');
  });
});
