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

test.describe('RMAN : SHOW, LIST INCARNATION et erreurs d analyse mesures sur RMAN 19.3', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('SHOW, LIST INCARNATION et REPORT UNRECOVERABLE ont les textes du vrai RMAN', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    expect(await modalText(page)).toContain('connected to target database');

    await typeCmd(page, 'show maxsetsize;');
    const show = await modalText(page);
    expect(show).toContain('using target database control file instead of recovery catalog');
    expect(show).toMatch(/RMAN configuration parameters for database with db_unique_name \w+ are:/);
    expect(show).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED; # default');

    await typeCmd(page, 'show exclude;');
    expect(await modalText(page)).toContain('RMAN configuration has no stored or default parameters');

    await typeCmd(page, 'list incarnation;');
    const incarnations = await modalText(page);
    expect(incarnations).toContain('------- ------- -------- ---------------- --- ---------- ----------');
    expect(incarnations).toMatch(/CURRENT 1\s+\d\d-[A-Z]{3}-\d\d/);

    await typeCmd(page, 'report unrecoverable;');
    const report = await modalText(page);
    expect(report).toContain('Report of files that need backup due to unrecoverable operations');
    expect(report).not.toContain('no files require backup');
    await typeCmd(page, 'exit');
  });

  test('SWITCH, CROSSCHECK et DELETE d une cible inconnue donnent les piles mesurees sur RMAN 19.3', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');

    await typeCmd(page, 'switch datafile 999 to copy;');
    const switched = await modalText(page);
    expect(switched).toContain('using target database control file instead of recovery catalog');
    expect(switched).toContain('RMAN-03002: failure of switch to copy command at');
    expect(switched).toContain('RMAN-20201: datafile not found in the recovery catalog');
    expect(switched).toContain('RMAN-06010: error while looking up datafile: 999');

    await typeCmd(page, 'crosscheck backup of tablespace nosuch;');
    const crosscheck = await modalText(page);
    expect(crosscheck).toContain('RMAN-03002: failure of crosscheck command at');
    expect(crosscheck).toContain('RMAN-06019: could not translate tablespace name "NOSUCH"');

    await typeCmd(page, 'delete backupset 999;');
    const deleted = await modalText(page);
    expect(deleted).toContain('RMAN-20215: backup set not found');
    expect(deleted).toContain('RMAN-06159: error while looking up backup set');
    expect(deleted).not.toContain('Starting delete');
    await typeCmd(page, 'exit');
  });

  test('REPORT SCHEMA liste les fichiers temporaires de la base et LIST COPY sans copie parle d un seul type', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');

    await typeCmd(page, 'report schema;');
    const schema = await modalText(page);
    expect(schema).toContain('List of Temporary Files');
    expect(schema).toContain('File Size(MB) Tablespace           Maxsize(MB) Tempfile Name');
    expect(schema).toMatch(/\n1\s+\d+\s+TEMP\s+32767\s+\S+temp01\.dbf/);

    await typeCmd(page, 'list copy of controlfile;');
    const copies = await modalText(page);
    expect(copies).toContain('specification does not match any control file copy in the repository');
    await typeCmd(page, 'exit');
  });

  test('CONFIGURE affiche ce qu il a range, CLEAR remet la valeur par defaut, SQL n ajoute pas de ligne', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');

    await typeCmd(page, 'configure retention policy to redundancy 2;');
    const stored = await modalText(page);
    expect(stored).toContain('new RMAN configuration parameters:');
    expect(stored).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 2;');
    expect(stored).toContain('new RMAN configuration parameters are successfully stored');

    await typeCmd(page, 'configure retention policy clear;');
    const cleared = await modalText(page);
    expect(cleared).toContain('old RMAN configuration parameters:');
    expect(cleared).toContain('RMAN configuration parameters are successfully reset to default value');

    await typeCmd(page, 'configure maxsetsize to 500;');
    expect(await modalText(page)).toContain('RMAN-06192: maximum value for MAXPIECESIZE or MAXSETSIZE must be between 1 KB and 2048 GB');

    await typeCmd(page, "sql 'select 1 from dual';");
    const sql = await modalText(page);
    expect(sql).toContain('sql statement: select 1 from dual');
    expect(sql).not.toContain('Statement processed');
    await typeCmd(page, 'exit');
  });

  test('une commande inconnue de l analyseur donne la pile de RMAN : EXECUTE hors RUN, --, fichier inconnu', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');

    await typeCmd(page, 'execute script a;');
    const execute = await modalText(page);
    expect(execute).toContain('RMAN-01009: syntax error: found "execute": expecting one of: "advise, allocate, alter, analyze,');
    expect(execute).toContain('RMAN-01007: at line 1 column 1 file: standard input');

    await typeCmd(page, '-- un commentaire');
    const dashes = await modalText(page);
    expect(dashes).toContain('RMAN-01006: error signaled during parse');
    expect(dashes).toContain('RMAN-02001: unrecognized punctuation symbol "-"');

    await typeCmd(page, 'backup datafile 999;');
    const datafile = await modalText(page);
    expect(datafile).toMatch(/RMAN-03002: failure of backup command at \d\d\/\d\d\/\d{4}/);
    expect(datafile).toContain('RMAN-20201: datafile not found in the recovery catalog');
    expect(datafile).toContain('RMAN-06010: error while looking up datafile: 999');
    await typeCmd(page, 'exit');
  });
});
