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

test.describe('RMAN : objets inexistants et SET hors bloc (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('datafile inconnu, SET hors RUN, RELEASE CHANNEL et CATALOG d un fichier absent', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'report need backup datafile 999;');
    const report = await modalText(page);
    expect(report.slice(report.lastIndexOf('report need backup datafile 999;'))).toMatch(/RMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/);
    await typeCmd(page, 'set until scn 5;');
    const set = await modalText(page);
    expect(set.slice(set.lastIndexOf('set until scn 5;'))).toContain('RMAN-03031: this option of set command needs to be used inside a run block');
    await typeCmd(page, 'release channel nope;');
    const release = await modalText(page);
    expect(release.slice(release.lastIndexOf('release channel nope;'))).toMatch(/found "identifier": expecting one of: ";"\nRMAN-01008: the bad identifier was: nope\nRMAN-01007: at line 1 column 17/);
    await typeCmd(page, "sql 'foo bar';");
    const sql = await modalText(page);
    expect(sql.slice(sql.lastIndexOf("sql 'foo bar';"))).toMatch(/RMAN-11003: failure during parse\/execution of SQL statement: foo bar\nORA-00900: invalid SQL statement\nHelp: https:\/\/docs\.oracle\.com\/error-help\/db\/ora-00900\//);
    await typeCmd(page, "catalog datafilecopy '/nonexistent/x.dbf';");
    const catalog = await modalText(page);
    expect(catalog.slice(catalog.lastIndexOf("catalog datafilecopy"))).toMatch(/RMAN-03009: failure of catalog command on ORA_DISK_1 channel at[^\n]*\nORA-19625: error identifying file \/nonexistent\/x\.dbf\nORA-27037: unable to obtain file status/);
  });
});
