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

test.describe('RMAN : erreurs de syntaxe sur un mot inconnu (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('un mot inconnu en tete, puis apres BACKUP et LIST : liste attendue, mot fautif et colonne', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'foo;');
    const first = await modalText(page);
    expect(first.slice(first.lastIndexOf('foo;'))).toMatch(/RMAN-00558: error encountered while parsing input commands\nRMAN-01009: syntax error: found "identifier": expecting one of: "allocate, alter, analyze, .*, rename"\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 1 file: standard input/);
    await typeCmd(page, 'backup foo;');
    const backup = await modalText(page);
    expect(backup.slice(backup.lastIndexOf('backup foo;'))).toMatch(/expecting one of: "application, archivelog, as, auxiliary, backuppiece, .*xml backup, "\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 8 file: standard input/);
    await typeCmd(page, 'list foo;');
    const list = await modalText(page);
    expect(list.slice(list.lastIndexOf('list foo;'))).toMatch(/expecting one of: "all, archivelog, backed, .*waiting"\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 6 file: standard input/);
    await typeCmd(page, 'exit');
  });
});
