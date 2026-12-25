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

const QUESTION = 'Do you really want to delete the above objects (enter YES or NO)?';

test.describe('RMAN : DELETE demande confirmation, DELETE COPY, DELETE EXPIRED ARCHIVELOG et DELETE dans un bloc RUN (mesures sur RMAN 19.3)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('DELETE COPY liste la copie, pose la question, NO la garde, YES la supprime', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "backup as copy tablespace users tag 'CP1';");
    await typeCmd(page, "delete copy tag 'cp1';");
    const asked = await modalText(page);
    const listing = asked.slice(asked.lastIndexOf("delete copy tag 'cp1';"));
    expect(listing).toContain('specification does not match any control file copy in the repository');
    expect(listing).toMatch(/List of Datafile Copies\n=+\nKey +File S Completion Time Ckp SCN +Ckp Time +Sparse\n/);
    expect(listing).toContain('Tag: CP1');
    expect(listing).toContain(QUESTION);

    await typeCmd(page, 'maybe');
    expect(await modalText(page)).toContain('"maybe" is an invalid response - please re-enter.');
    await typeCmd(page, 'no');
    await typeCmd(page, 'list copy of tablespace users;');
    expect(await modalText(page)).toContain('Tag: CP1');

    await typeCmd(page, "delete copy tag 'cp1';");
    await typeCmd(page, 'yes');
    const done = await modalText(page);
    expect(done).toMatch(/deleted datafile copy\ndatafile copy file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects/);
    await typeCmd(page, 'list copy of tablespace users;');
    const after = await modalText(page);
    expect(after.slice(after.lastIndexOf('list copy of tablespace users;'))).toContain('specification does not match any datafile copy in the repository');
    await typeCmd(page, 'exit');
  });

  test('DELETE EXPIRED ARCHIVELOG pose la question puis compte des objets EXPIRED', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, 'sql "alter database archivelog";');
    await typeCmd(page, 'alter database open;');
    for (let index = 0; index < 3; index++) await typeCmd(page, 'sql "alter system switch logfile";');
    await typeCmd(page, 'list archivelog sequence 2;');
    const text = await modalText(page);
    const name = /Name: (\S+)/.exec(text.slice(text.lastIndexOf('List of Archived Log Copies')))?.[1] ?? '';
    expect(name).not.toBe('');
    await typeCmd(page, `host 'mv ${name} /tmp/moved.arc';`);
    await typeCmd(page, 'crosscheck archivelog all;');
    await typeCmd(page, 'delete expired archivelog all;');
    const asked = await modalText(page);
    const listing = asked.slice(asked.lastIndexOf('delete expired archivelog all;'));
    expect(listing).toMatch(/List of Archived Log Copies for database with db_unique_name \w+\n=+\nKey +Thrd Seq +S Low Time\s*\n[- ]+\n\d+ +1 +2 +X \S+\n {8}Name: \S+\n/);
    expect(listing).toContain(QUESTION);
    await typeCmd(page, 'yes');
    const done = await modalText(page);
    expect(done).toContain('deleted archived log');
    expect(done).toContain('Deleted 1 EXPIRED objects');
    await typeCmd(page, 'exit');
  });

  test('DELETE EXPIRED COPY liste la copie dont le fichier a disparu apres CROSSCHECK et compte des objets EXPIRED', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "backup as copy tablespace users tag 'CP1';");
    await typeCmd(page, 'list copy of tablespace users;');
    const text = await modalText(page);
    const name = /Name: (\S+)/.exec(text.slice(text.lastIndexOf('List of Datafile Copies')))?.[1] ?? '';
    expect(name).not.toBe('');
    await typeCmd(page, `host 'rm -f ${name}';`);
    await typeCmd(page, 'crosscheck copy;');
    await typeCmd(page, 'delete expired copy;');
    const asked = await modalText(page);
    const listing = asked.slice(asked.lastIndexOf('delete expired copy;'));
    expect(listing).toMatch(/List of Datafile Copies\n=+\nKey +File S Completion Time Ckp SCN +Ckp Time +Sparse\n[- ]+\n\d+ +\d+ +X /);
    expect(listing).toContain('Tag: CP1');
    expect(listing).toContain(QUESTION);
    await typeCmd(page, 'yes');
    const done = await modalText(page);
    expect(done).toContain('deleted datafile copy');
    expect(done).toContain('Deleted 1 EXPIRED objects');
    await typeCmd(page, 'exit');
  });

  test('BACKUP AS COPY CURRENT CONTROLFILE, LIST COPY OF CONTROLFILE puis DELETE COPY OF CONTROLFILE', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "backup as copy current controlfile tag 'C1';");
    expect(await modalText(page)).toMatch(/copying current control file\noutput file name=\S+ tag=C1 RECID=\d+ STAMP=\d+/);
    await typeCmd(page, 'list copy of controlfile;');
    const listed = await modalText(page);
    const listing = listed.slice(listed.lastIndexOf('list copy of controlfile;'));
    expect(listing).toMatch(/List of Control File Copies\n=+\nKey +S Completion Time Ckp SCN +Ckp Time\s*\n[- ]+\n\d+ +A /);
    expect(listing).toContain('Tag: C1');
    await typeCmd(page, 'list backup summary;');
    const summary = await modalText(page);
    expect(summary.slice(summary.lastIndexOf('list backup summary;'))).not.toContain(' C1');
    await typeCmd(page, 'delete copy of controlfile;');
    expect(await modalText(page)).toContain(QUESTION);
    await typeCmd(page, 'yes');
    const done = await modalText(page);
    expect(done).toMatch(/deleted control file copy\ncontrol file copy file name=\S+ RECID=\d+ STAMP=\d+\nDeleted 1 objects/);
    await typeCmd(page, 'exit');
  });

  test('REPORT OBSOLETE liste les journaux archives devenus inutiles puis DELETE OBSOLETE les supprime', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, 'sql "alter database archivelog";');
    await typeCmd(page, 'alter database open;');
    await typeCmd(page, 'sql "alter system switch logfile";');
    await typeCmd(page, "backup database tag 'DB1';");
    await typeCmd(page, "backup archivelog all tag 'AL1';");
    await typeCmd(page, "backup database tag 'DB2';");
    await typeCmd(page, 'report obsolete redundancy 1;');
    const reported = await modalText(page);
    const report = reported.slice(reported.lastIndexOf('report obsolete redundancy 1;'));
    expect(report).toContain('Report of obsolete backups and copies');
    expect(report).toMatch(/Archive Log +\d+ +\d\d-[A-Z]{3}-\d\d +\S+\/1_\d+_\d+\.dbf/);
    expect(report).toMatch(/Backup Set +\d+ +\d\d-[A-Z]{3}-\d\d/);
    await typeCmd(page, 'delete noprompt obsolete redundancy 1;');
    const deleted = await modalText(page);
    expect(deleted.slice(deleted.lastIndexOf('delete noprompt obsolete redundancy 1;'))).toMatch(/deleted archived log\narchived log file name=\S+ RECID=\d+ STAMP=\d+/);
    await typeCmd(page, 'exit');
  });

  test('un DELETE dans un bloc RUN liste a l accolade fermante, lit la ligne suivante, puis le bloc continue', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "backup as copy tablespace users tag 'CP1';");
    await typeCmd(page, 'run {');
    await typeCmd(page, "delete copy tag 'cp1';");
    await typeCmd(page, "backup as copy tablespace users tag 'AFTER';");
    await typeCmd(page, '}');
    const closed = await modalText(page);
    const tail = closed.slice(closed.lastIndexOf('}'));
    expect(tail).toContain('List of Datafile Copies');
    expect(tail).toContain(QUESTION);
    expect(tail).not.toContain('Starting backup');
    await typeCmd(page, 'yes');
    const answered = await modalText(page);
    const after = answered.slice(answered.lastIndexOf('yes'));
    expect(after).toContain('deleted datafile copy');
    expect(after).toContain('Starting backup at');
    await typeCmd(page, 'exit');
  });
});
