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

test.describe('RMAN : commandes incompletes (mesures sur RMAN 19.3)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('un verbe nu, une valeur manquante et une clause incomplete donnent la liste mesuree et la colonne', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'backup;');
    const bare = await modalText(page);
    expect(bare.slice(bare.lastIndexOf('backup;'))).toMatch(/RMAN-01009: syntax error: found ";": expecting one of: "application, archivelog, as, auxiliary, backuppiece, backupset, backup,[^\n]*"\nRMAN-01007: at line 1 column 7 file: standard input/);
    await typeCmd(page, 'backup tag;');
    const tag = await modalText(page);
    expect(tag.slice(tag.lastIndexOf('backup tag;'))).toMatch(/found ";": expecting one of: "double-quoted-string, identifier, single-quoted-string, "\nRMAN-01007: at line 1 column 11/);
    await typeCmd(page, 'restore database until;');
    const until = await modalText(page);
    expect(until.slice(until.lastIndexOf('restore database until;'))).toMatch(/RMAN-01009: syntax error: found ";"[^\n]*\nRMAN-01007: at line 1 column 23 file: standard input/);
  });
});
