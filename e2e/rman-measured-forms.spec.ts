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

test.describe('RMAN : formes mesurees sur RMAN 23.26 (copies, VALIDATE, CONFIGURE, SHOW)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('copies, VALIDATE, RESTORE ARCHIVELOG et CROSSCHECK sans objet', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'backup datafilecopy all;');
    const copies = await modalText(page);
    expect(copies.slice(copies.lastIndexOf('backup datafilecopy all;'))).toContain('RMAN-20230: datafile copy not found in the repository');
    await typeCmd(page, 'validate controlfilecopy all;');
    const validate = await modalText(page);
    expect(validate.slice(validate.lastIndexOf('validate controlfilecopy all;'))).toContain('RMAN-20220: control file copy not found in the repository');
    await typeCmd(page, "restore archivelog like '%';");
    const restore = await modalText(page);
    expect(restore.slice(restore.lastIndexOf("restore archivelog like '%';"))).toContain('RMAN-06141: cannot specify ARCHIVELOG LIKE option with RESTORE');
    await typeCmd(page, 'crosscheck copy of controlfile;');
    const crosscheck = await modalText(page);
    expect(crosscheck.slice(crosscheck.lastIndexOf('crosscheck copy of controlfile;'))).toContain('specification does not match any control file copy in the repository');
  });

  test('CONFIGURE refuse les valeurs invalides, SHOW refuse un mot en trop', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "configure encryption algorithm 'aes192';");
    const encryption = await modalText(page);
    expect(encryption.slice(encryption.lastIndexOf("configure encryption algorithm"))).toContain('RMAN-06763: specified encryption algorithm not supported');
    await typeCmd(page, 'configure device type disk;');
    const incomplete = await modalText(page);
    expect(incomplete.slice(incomplete.lastIndexOf('configure device type disk;'))).toContain('found ";": expecting one of: "backup, clear, parallelism, sparse"');
    await typeCmd(page, 'show device type disk;');
    const show = await modalText(page);
    expect(show.slice(show.lastIndexOf('show device type disk;'))).toContain('found "disk": expecting one of: "for, ;"');
    await typeCmd(page, "configure auxname for datafile 1 to '/tmp/aux1.dbf';");
    const auxname = await modalText(page);
    expect(auxname.slice(auxname.lastIndexOf('configure auxname'))).toContain('auxiliary name for datafile 1 set to: /tmp/aux1.dbf');
  });
  test('CATALOG, CHANGE UNCATALOG, LIST COPY RECOVERABLE et VALIDATE CONTROLFILECOPY', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'catalog start;');
    const incomplete = await modalText(page);
    expect(incomplete.slice(incomplete.lastIndexOf('catalog start;'))).toContain('found ";": expecting one of: "with"');
    await typeCmd(page, "change archivelog '/nonexistent/a.arc' uncatalog;");
    const uncatalog = await modalText(page);
    expect(uncatalog.slice(uncatalog.lastIndexOf('uncatalog;'))).toContain('RMAN-06046: archived log name: /nonexistent/a.arc');
    await typeCmd(page, 'list copy recoverable;');
    const listed = await modalText(page);
    const tail = listed.slice(listed.lastIndexOf('list copy recoverable;'));
    expect(tail).toContain('specification does not match any control file copy in the repository');
    expect(tail).not.toContain('specification does not match any datafile copy');
    await typeCmd(page, "validate controlfilecopy '/nonexistent/c.ctl';");
    const validate = await modalText(page);
    expect(validate.slice(validate.lastIndexOf('validate controlfilecopy'))).toContain('RMAN-06090: error while looking up control file copy: /nonexistent/c.ctl');
  });
  test('un script RMAN lu sur stdin repete chaque commande apres RMAN> et respecte SET ECHO', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, "printf 'show retention policy;\\nset echo off;\\nshow retention policy;\\n' | rman target /");
    const text = await modalText(page);
    const tail = text.slice(text.lastIndexOf('| rman target /'));
    expect(tail).toContain('RMAN> show retention policy;');
    expect(tail).toContain('RMAN> set echo off;\necho set off');
    expect(tail).not.toMatch(/RMAN> show retention policy;[\s\S]*RMAN> show retention policy;/);
    expect(tail).toContain('Recovery Manager complete.');
  });
  test('CONFIGURE accepte DB_UNIQUE_NAME et un type de peripherique inconnu, UNTIL et LIST ARCHIVELOG refusent ou filtrent comme RMAN', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "configure db_unique_name 'nosuch' connect identifier 'x';");
    const stored = await modalText(page);
    expect(stored.slice(stored.lastIndexOf("configure db_unique_name 'nosuch'"))).toContain("CONFIGURE DB_UNIQUE_NAME 'nosuch' CONNECT IDENTIFIER  'x';");
    await typeCmd(page, "configure db_unique_name 'nosuch' clear;");
    const cleared = await modalText(page);
    expect(cleared.slice(cleared.lastIndexOf("configure db_unique_name 'nosuch' clear;"))).toContain('old RMAN configuration parameters are successfully deleted');
    await typeCmd(page, 'configure default device type to foo;');
    await typeCmd(page, 'backup spfile;');
    const unsupported = await modalText(page);
    expect(unsupported.slice(unsupported.lastIndexOf('backup spfile;'))).toContain('ORA-27001: unsupported device type');
    await typeCmd(page, 'configure default device type clear;');
    await typeCmd(page, 'recover database until cancel;');
    const until = await modalText(page);
    expect(until.slice(until.lastIndexOf('recover database until cancel;'))).toMatch(/RMAN-01009: syntax error: found "cancel": expecting one of: "available, scn, sequence, time"\nRMAN-01007: at line 1 column 24/);
    await typeCmd(page, "list archivelog all completed after 'not a time';");
    const unreadable = await modalText(page);
    expect(unreadable.slice(unreadable.lastIndexOf("list archivelog all completed after 'not a time';"))).toContain('ORA-01858');
    await typeCmd(page, 'exit');
  });
  test('une ligne de commande rman erronee affiche la table d usage et rend le shell', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target / foo');
    const refused = await modalText(page);
    const tail = refused.slice(refused.lastIndexOf('rman target / foo'));
    expect(tail).toContain('Argument     Value          Description');
    expect(tail).toContain('RMAN-00552: syntax error in command line arguments');
    expect(tail).toContain('RMAN-01007: at line 2 column 1 file: command line arguments');
    expect(tail).not.toContain('Recovery Manager: Release');
    await typeCmd(page, 'echo back-in-bash');
    expect((await modalText(page)).trimEnd().split('\n').filter(line => line.includes('back-in-bash')).length).toBeGreaterThan(1);
  });
});
