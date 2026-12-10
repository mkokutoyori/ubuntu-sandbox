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

test.describe('RMAN : operations dans UNIFIED_AUDIT_TRAIL (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('LIST, REPORT SCHEMA et VALIDATE laissent chacun une ligne RMAN_AUDIT avec les libelles du vrai', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'list backup;');
    await typeCmd(page, 'report schema;');
    await typeCmd(page, 'validate datafile 4;');
    await typeCmd(page, 'exit');
    await typeCmd(page, 'sqlplus / as sysdba');
    await typeCmd(page, "select rman_operation, rman_object_type, rman_device_type, return_code from unified_audit_trail where audit_type = 'RMAN_AUDIT' order by entry_id;");
    const rows = await modalText(page);
    const answer = rows.slice(rows.lastIndexOf('order by entry_id;'));
    expect(answer).toMatch(/List\s+DB Full\s+None\s+0/);
    expect(answer).toMatch(/Report Schema\s+None\s+None\s+0/);
    expect(answer).toMatch(/validate\s+DF Full\s+Disk\s+0/);
  });
});
