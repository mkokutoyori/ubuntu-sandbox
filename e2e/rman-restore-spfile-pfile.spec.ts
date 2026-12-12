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

test.describe('RMAN : RESTORE SPFILE TO PFILE depuis le depot (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('restauration depuis le depot, repertoire absent et absence de sauvegarde', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "restore spfile to '/tmp/e2e-sp.ora';");
    const none = await modalText(page);
    expect(none.slice(none.lastIndexOf("restore spfile to '/tmp/e2e-sp.ora';"))).toContain('RMAN-06729: no backup of the SPFILE found to restore');
    await typeCmd(page, 'configure controlfile autobackup on;');
    await typeCmd(page, 'backup tablespace users tag pa;');
    await typeCmd(page, "restore spfile to pfile '/tmp/e2e-p.ora';");
    const restored = await modalText(page);
    expect(restored.slice(restored.lastIndexOf("restore spfile to pfile '/tmp/e2e-p.ora';"))).toContain('restoring SPFILE to PFILE\noutput file name=/tmp/e2e-p.ora');
    await typeCmd(page, "restore spfile to '/tmp/nodir/x/sp.ora';");
    const missing = await modalText(page);
    expect(missing.slice(missing.lastIndexOf("restore spfile to '/tmp/nodir/x/sp.ora';"))).toContain('ORA-32015: unable to restore SPFILE');
  });
});
