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

test.describe('RMAN : sortie de RESTORE (mesures sur RMAN 19.3)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('RESTORE DATAFILE puis RESTORE TABLESPACE : un bloc par jeu de sauvegarde, puis le fichier deja restaure est ignore', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, "backup database tag 'B1';");
    await typeCmd(page, 'restore datafile 4;');
    const first = await modalText(page);
    const restored = first.slice(first.lastIndexOf('restore datafile 4;'));
    expect(restored).toMatch(/channel ORA_DISK_1: starting datafile backup set restore\nchannel ORA_DISK_1: specifying datafile\(s\) to restore from backup set\nchannel ORA_DISK_1: restoring datafile 00004 to \S+\nchannel ORA_DISK_1: reading from backup piece \S+\nchannel ORA_DISK_1: piece handle=\S+ tag=B1\nchannel ORA_DISK_1: restored backup piece 1\nchannel ORA_DISK_1: restore complete, elapsed time: \d\d:\d\d:\d\d/);
    await typeCmd(page, 'restore tablespace users;');
    const second = await modalText(page);
    expect(second.slice(second.lastIndexOf('restore tablespace users;'))).toMatch(/skipping datafile 4; already restored to file \S+\nrestore not done; all files read only, offline, excluded, or already restored/);
    await typeCmd(page, 'exit');
  });

  test('RESTORE sur une base ouverte demarre puis s arrete sur ORA-19870, ORA-19573, ORA-19890 et ORA-45909', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, 'sql "alter database archivelog";');
    await typeCmd(page, 'alter database open;');
    await typeCmd(page, "backup database tag 'B1';");
    await typeCmd(page, 'restore datafile 4;');
    const text = await modalText(page);
    const failed = text.slice(text.lastIndexOf('restore datafile 4;'));
    expect(failed).toMatch(/restoring datafile 00004 to \S+\nchannel ORA_DISK_1: reading from backup piece \S+/);
    expect(failed).toMatch(/ORA-19870: error while restoring backup piece \S+\nORA-19573: cannot obtain exclusive enqueue for datafile 4\nORA-19890: data file already in use\nORA-45909: restore, recover or block media recovery may be in progress/);
    await typeCmd(page, 'exit');
  });

  test('SHUTDOWN IMMEDIATE puis STARTUP MOUNT : ligne de connexion, etats, puis le bloc SGA aligne a droite', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    const text = await modalText(page);
    const started = text.slice(text.lastIndexOf('startup mount;'));
    expect(started).toMatch(/connected to target database \(not started\)\nOracle instance started\ndatabase mounted\nTotal System Global Area {2,}\d+ bytes\nFixed Size {2,}\d+ bytes\nVariable Size {2,}\d+ bytes\nDatabase Buffers {2,}\d+ bytes\nRedo Buffers {2,}\d+ bytes/);
    await typeCmd(page, 'alter database open;');
    const opened = await modalText(page);
    expect(opened.slice(opened.lastIndexOf('alter database open;'))).toMatch(/^alter database open;\nStatement processed\nRMAN>$/);
    await typeCmd(page, 'exit');
  });

  test('RESTORE SPFILE depuis l autobackup : TO obligatoire, puis le fichier de parametres est ecrit', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'configure controlfile autobackup on;');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, 'backup database;');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup nomount;');
    await typeCmd(page, 'restore spfile from autobackup;');
    const refused = await modalText(page);
    expect(refused.slice(refused.lastIndexOf('restore spfile from autobackup;'))).toContain('RMAN-06564: must use the TO clause when the instance is started with SPFILE');
    await typeCmd(page, "restore spfile to '/tmp/sp.ora' from autobackup;");
    const restored = await modalText(page);
    expect(restored.slice(restored.lastIndexOf("restore spfile to '/tmp/sp.ora' from autobackup;"))).toMatch(/channel ORA_DISK_1: AUTOBACKUP \S+ found in the recovery area\nAUTOBACKUP search with format "%F" not attempted because DBID was not set\nchannel ORA_DISK_1: restoring spfile from AUTOBACKUP \S+\nchannel ORA_DISK_1: SPFILE restore from AUTOBACKUP complete/);
    await typeCmd(page, "host 'cat /tmp/sp.ora';");
    expect(await modalText(page)).toContain("*.db_name='ORCL'");
    await typeCmd(page, 'alter database mount;');
    const mounted = await modalText(page);
    expect(mounted.slice(mounted.lastIndexOf('alter database mount;'))).toContain('Statement processed');
    await typeCmd(page, 'exit');
  });
});
