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

test.describe('RMAN : CHANGE COPY ... UNCATALOG et DELETE (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('desenregistrer sans confirmation, supprimer avec confirmation', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'backup as copy tablespace users tag pc1;');
    await typeCmd(page, 'backup as copy tablespace users tag pc2;');
    await typeCmd(page, 'change datafilecopy tag pc1 uncatalog;');
    const uncataloged = await modalText(page);
    expect(uncataloged.slice(uncataloged.lastIndexOf('change datafilecopy tag pc1 uncatalog;'))).toContain('Uncataloged 1 objects');
    await typeCmd(page, 'change copy of datafile 4 delete;');
    const asked = await modalText(page);
    expect(asked.slice(asked.lastIndexOf('change copy of datafile 4 delete;'))).toContain('Do you really want to delete the above objects (enter YES or NO)?');
    await typeCmd(page, 'yes');
    const deleted = await modalText(page);
    expect(deleted.slice(deleted.lastIndexOf('yes'))).toContain('Deleted 1 objects');
    await typeCmd(page, 'list copy;');
    const listed = await modalText(page);
    expect(listed.slice(listed.lastIndexOf('list copy;'))).not.toContain('List of Datafile Copies');
  });
});
