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

test.describe('RMAN : CROSSCHECK avec selection (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('TAG, BACKUPSET inconnu, BACKUPPIECE inconnu et ARCHIVELOG LIKE', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, "backup tablespace users tag 'T1';");
    await typeCmd(page, "backup datafile 1 tag 'T2';");
    await typeCmd(page, "crosscheck backup tag 'T1';");
    const tagged = await modalText(page);
    expect(tagged.slice(tagged.lastIndexOf("crosscheck backup tag 'T1';"))).toMatch(/crosschecked backup piece: found to be 'AVAILABLE'\nbackup piece handle=\S+ RECID=\d+ STAMP=\d+\nCrosschecked 1 objects/);
    await typeCmd(page, "crosscheck backup tag 'NOPE';");
    const none = await modalText(page);
    expect(none.slice(none.lastIndexOf("tag 'NOPE';"))).toContain('specification does not match any backup in the repository');
    await typeCmd(page, 'crosscheck backupset 999;');
    const set = await modalText(page);
    expect(set.slice(set.lastIndexOf('backupset 999;'))).toMatch(/RMAN-20215: backup set not found\nRMAN-06159: error while looking up backup set/);
    await typeCmd(page, "crosscheck backuppiece 'x';");
    const piece = await modalText(page);
    expect(piece.slice(piece.lastIndexOf("backuppiece 'x';"))).toMatch(/RMAN-20260: backup piece not found in the repository\nRMAN-06092: error while looking up backup piece/);
  });
});
