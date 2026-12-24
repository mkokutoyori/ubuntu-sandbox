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

test.describe('RMAN : formes de LIST et REPORT (mesures sur RMAN 19.3)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('LIST RESTORE POINT ALL, LIST EXPIRED COPY, OF PLUGGABLE DATABASE, REPORT SCHEMA AT TIME, SPFILE', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, 'list restore point all;');
    const restorePoints = await modalText(page);
    expect(restorePoints.slice(restorePoints.lastIndexOf('list restore point all;'))).toMatch(/SCN\s+RSP Time\s+Type\s+Time\s+Name\n-{16} -{9} -{10} -{9} -{4}/);
    await typeCmd(page, 'list expired copy;');
    const expired = await modalText(page);
    expect(expired.slice(expired.lastIndexOf('list expired copy;'))).toMatch(/specification does not match any datafile copy in the repository\nspecification does not match any control file copy in the repository\nspecification does not match any archived log in the repository/);
    await typeCmd(page, 'list backup of pluggable database x;');
    const pdb = await modalText(page);
    expect(pdb.slice(pdb.lastIndexOf('pluggable database x;'))).toMatch(/RMAN-07537: command only allowed in a container database/);
    await typeCmd(page, "report schema at time 'sysdate-1';");
    const schema = await modalText(page);
    expect(schema.slice(schema.lastIndexOf('report schema at time'))).toMatch(/RMAN-06137: must have recovery catalog for REPORT SCHEMA AT TIME/);
    await typeCmd(page, "backup spfile tag 'S1';");
    await typeCmd(page, 'list backup of spfile;');
    const spfile = await modalText(page);
    expect(spfile.slice(spfile.lastIndexOf('list backup of spfile;'))).toContain('SPFILE Included');
  });
});
