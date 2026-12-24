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

test.describe('RMAN : jeu du fichier de controle et du SPFILE apres le fichier 1 (mesure sur RMAN 19.3)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('BACKUP DATABASE ecrit un second jeu sans autosauvegarde, BACKUP DATAFILE 4 non', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'configure controlfile autobackup off;');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await page.waitForTimeout(2_000);
    await typeCmd(page, 'backup database tag s1;');
    await page.waitForFunction(() => (document.querySelector('[data-testid="terminal-modal"]') as HTMLElement | null)?.innerText.includes('Finished backup'), undefined, { timeout: 60_000 });
    const database = await modalText(page);
    const tail = database.slice(database.lastIndexOf('backup database tag s1;'));
    expect(tail).toContain('including current control file in backup set\nincluding current SPFILE in backup set');
    expect(tail).not.toContain('Autobackup');
    await typeCmd(page, 'backup datafile 4 include current controlfile tag s3;');
    const included = await modalText(page);
    expect(included.slice(included.lastIndexOf('include current controlfile tag s3;'))).toContain('including current control file in backup set');
    await typeCmd(page, 'backup datafile 4 tag s2;');
    const datafile = await modalText(page);
    expect(datafile.slice(datafile.lastIndexOf('backup datafile 4 tag s2;'))).not.toContain('including current control file');
  });
});
