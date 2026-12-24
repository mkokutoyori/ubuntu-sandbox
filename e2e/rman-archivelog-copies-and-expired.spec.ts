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

test.describe('RMAN : journaux archives, LIST COPY, NOT BACKED UP et EXPIRED mesures sur RMAN 23.26', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('LIST COPY OF ARCHIVELOG, NOT BACKED UP 1 TIMES puis journal deplace : A, X, DELETE EXPIRED', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, 'sql "alter database archivelog";');
    await typeCmd(page, 'alter database open;');
    for (let index = 0; index < 3; index++) await typeCmd(page, 'sql "alter system switch logfile";');

    await typeCmd(page, 'list copy of archivelog from sequence 2;');
    const copies = await modalText(page);
    expect(copies).toContain('List of Archived Log Copies for database with db_unique_name');
    expect(copies).toMatch(/\n2 +1 +2 +A \d\d-[A-Z]{3}-\d\d\n {8}Name: \S+\n/);
    expect(copies).toMatch(/\n3 +1 +3 +A /);

    await typeCmd(page, "backup archivelog from sequence 1 until sequence 2 tag 'AR1';");
    await typeCmd(page, 'backup archivelog all not backed up 1 times;');
    const incremental = await modalText(page);
    expect(incremental).toContain('current log archived');
    const lastBackup = incremental.slice(incremental.lastIndexOf('Starting backup'));
    expect(lastBackup).toMatch(/input archived log thread=1 sequence=3 RECID=\d+ STAMP=\d+/);
    expect(lastBackup).not.toMatch(/input archived log thread=1 sequence=[12] /);

    await typeCmd(page, 'list archivelog sequence 2;');
    const name = /Name: (\S+)/.exec((await modalText(page)).slice((await modalText(page)).lastIndexOf('List of Archived Log Copies')))?.[1] ?? '';
    expect(name).not.toBe('');
    await typeCmd(page, `host 'mv ${name} /tmp/moved.arc';`);
    await typeCmd(page, 'list archivelog sequence 2;');
    expect(await modalText(page)).toMatch(/\n2 +1 +2 +A /);

    await typeCmd(page, 'crosscheck archivelog all;');
    const crosscheck = await modalText(page);
    expect(crosscheck).toContain(`validation failed for archived log\narchived log file name=${name}`);
    await typeCmd(page, 'list expired archivelog all;');
    const expired = await modalText(page);
    expect(expired.slice(expired.lastIndexOf('List of Archived Log Copies'))).toMatch(/\n2 +1 +2 +X /);

    await typeCmd(page, 'delete noprompt expired archivelog all;');
    expect(await modalText(page)).toContain('Deleted 1 EXPIRED objects');
    await typeCmd(page, 'list archivelog all;');
    const after = await modalText(page);
    expect(after.slice(after.lastIndexOf('List of Archived Log Copies'))).not.toMatch(/\n\d+ +1 +2 +[AX] /);
    await typeCmd(page, 'exit');
  });
});
