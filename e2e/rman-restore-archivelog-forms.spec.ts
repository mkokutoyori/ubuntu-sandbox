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

test.describe('RMAN : RESTORE ARCHIVELOG et petites commandes (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('journaux deja sur disque, selection vide, SHOW AUXNAME, SET COMMAND ID', async ({ page }) => {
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
    await typeCmd(page, 'restore archivelog from sequence 1;');
    const restored = await modalText(page);
    expect(restored.slice(restored.lastIndexOf('restore archivelog from sequence 1;'))).toMatch(/archived log for thread 1 with sequence 1 is already on disk as file \S+\n[\s\S]*restore not done; all files read only, offline, excluded, or already restored\nFinished restore at/);
    await typeCmd(page, 'restore archivelog from sequence 999;');
    const none = await modalText(page);
    expect(none.slice(none.lastIndexOf('sequence 999;'))).toMatch(/RMAN-20242: specification does not match any archived log in the repository/);
    await typeCmd(page, 'show auxname;');
    const aux = await modalText(page);
    expect(aux.slice(aux.lastIndexOf('show auxname;'))).toContain('RMAN configuration has no stored or default parameters');
    await typeCmd(page, "set command id to 'x';");
    const id = await modalText(page);
    expect(id.slice(id.lastIndexOf("set command id to 'x';"))).toContain('executing command: SET COMMAND ID');
  });
});
