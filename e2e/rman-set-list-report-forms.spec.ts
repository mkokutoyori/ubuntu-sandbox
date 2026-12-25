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

test.describe('RMAN : SET, LIST et REPORT mesures sur RMAN 19.3 (terminal du navigateur)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('SET dans un bloc RUN, SET ENCRYPTION et mot en trop apres un prefixe valide', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'run { set until scn 5; }');
    const until = await modalText(page);
    expect(until.slice(until.lastIndexOf('run { set until scn 5; }'))).toContain('executing command: SET until clause');
    await typeCmd(page, 'run { set echo on; }');
    const echo = await modalText(page);
    expect(echo.slice(echo.lastIndexOf('run { set echo on; }'))).toContain('RMAN-03032: this option of set command needs to be used outside of a run block');
    await typeCmd(page, "set encryption on identified by 'x' only;");
    const encryption = await modalText(page);
    expect(encryption.slice(encryption.lastIndexOf('set encryption on identified by'))).toContain('executing command: SET encryption');
    await typeCmd(page, 'host foo bar baz;');
    const host = await modalText(page);
    expect(host.slice(host.lastIndexOf('host foo bar baz;'))).toContain('found "identifier": expecting one of: "double-quoted-string, single-quoted-string, ;"');
  });

  test('LIST BACKUP LIKE refuse, LIST COPY TAG, REPORT SCHEMA AT SEQUENCE et REPORT OBSOLETE ORPHAN', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "list backup like '%x%';");
    const like = await modalText(page);
    expect(like.slice(like.lastIndexOf("list backup like"))).toContain('RMAN-06143: LIKE may only be specified with COPY');
    await typeCmd(page, 'list copy tag foo;');
    const copy = await modalText(page);
    expect(copy.slice(copy.lastIndexOf('list copy tag foo;'))).toContain('specification does not match any control file copy in the repository');
    await typeCmd(page, 'report schema at sequence 1;');
    const schema = await modalText(page);
    expect(schema.slice(schema.lastIndexOf('report schema at sequence 1;'))).toContain('RMAN-06137: must have recovery catalog for REPORT SCHEMA AT TIME');
    await typeCmd(page, 'report obsolete orphan;');
    const orphan = await modalText(page);
    expect(orphan.slice(orphan.lastIndexOf('report obsolete orphan;'))).toContain('no obsolete backups found');
    await typeCmd(page, 'alter foo;');
    const alter = await modalText(page);
    expect(alter.slice(alter.lastIndexOf('alter foo;'))).toContain('ORA-00940: invalid ALTER command');
  });
  test('le mot qui suit un nom, une chaine ou un entier est refuse avec la liste mesuree', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'delete obsolete device foo bar baz;');
    const device = await modalText(page);
    expect(device.slice(device.lastIndexOf('delete obsolete device'))).toContain('found "identifier": expecting one of: "type"');
    await typeCmd(page, "configure retention policy to 'x' bar baz;");
    const literal = await modalText(page);
    expect(literal.slice(literal.lastIndexOf('configure retention policy to'))).toContain('found "single-quoted-string": expecting one of: "none, recovery, redundancy"');
    await typeCmd(page, 'configure retention policy to redundancy 5 bar baz;');
    const number = await modalText(page);
    expect(number.slice(number.lastIndexOf('configure retention policy to redundancy'))).toContain('RMAN-01008: the bad identifier was: bar');
    await typeCmd(page, 'show retention policy;');
    const alive = await modalText(page);
    expect(alive.slice(alive.lastIndexOf('show retention policy;'))).toContain('CONFIGURE RETENTION POLICY');
  });
  test('LIST BACKUPSET, DEVICE TYPE avant le mot-cle, LIST FOREIGN ARCHIVELOG et SHOW COMPRESSION USING', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'list backupset;');
    const backupset = await modalText(page);
    expect(backupset.slice(backupset.lastIndexOf('list backupset;'))).toContain('specification does not match any backup in the repository');
    await typeCmd(page, 'list device type disk backup summary;');
    const device = await modalText(page);
    expect(device.slice(device.lastIndexOf('list device type disk backup summary;'))).toContain('found "summary": expecting one of: "of, ;"');
    await typeCmd(page, 'list foreign archivelog all;');
    const foreign = await modalText(page);
    expect(foreign.slice(foreign.lastIndexOf('list foreign archivelog all;'))).toContain('specification does not match any foreign archived log in the repository');
    await typeCmd(page, 'show compression using;');
    const compression = await modalText(page);
    expect(compression.slice(compression.lastIndexOf('show compression using;'))).toContain("CONFIGURE COMPRESSION ALGORITHM 'BASIC'");
  });
  test('UNTIL RESTORE POINT : point inconnu, nom entre guillemets et SET UNTIL RESTORE POINT dans un bloc', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'restore database until restore point foo preview;');
    const unknown = await modalText(page);
    expect(unknown.slice(unknown.lastIndexOf('restore database until restore point foo preview;'))).toContain('RMAN-06749: restore point FOO does not exist.');
    await typeCmd(page, "recover database until restore point 'Foo';");
    const quoted = await modalText(page);
    expect(quoted.slice(quoted.lastIndexOf("recover database until restore point 'Foo';"))).toContain('RMAN-06749: restore point Foo does not exist.');
    await typeCmd(page, 'run { set until restore point foo; }');
    const block = await modalText(page);
    expect(block.slice(block.lastIndexOf('run { set until restore point foo; }'))).toContain('executing command: SET until clause');
    await typeCmd(page, 'restore database until restore point;');
    const missing = await modalText(page);
    expect(missing.slice(missing.lastIndexOf('restore database until restore point;'))).toContain('expecting one of: "double-quoted-string, identifier, single-quoted-string"');
  });
  test('FLASHBACK DATABASE PREVIEW et SET NEWNAME / SWITCH DATAFILE', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'flashback database to scn 5 preview;');
    const preview = await modalText(page);
    expect(preview.slice(preview.lastIndexOf('flashback database to scn 5 preview;'))).toContain('Flashback database logging is not on.');
    await typeCmd(page, 'flashback database to restore point nosuch preview;');
    const unknown = await modalText(page);
    expect(unknown.slice(unknown.lastIndexOf('flashback database to restore point nosuch preview;'))).toContain('RMAN-06749: restore point NOSUCH does not exist.');
    await typeCmd(page, 'switch datafile all;');
    const outside = await modalText(page);
    expect(outside.slice(outside.lastIndexOf('switch datafile all;'))).toContain('found "all": expecting one of: "double-quoted-string, integer, single-quoted-string"');
    await typeCmd(page, 'run { switch datafile 1; }');
    const missing = await modalText(page);
    expect(missing.slice(missing.lastIndexOf('run { switch datafile 1; }'))).toContain('RMAN-06039: SET NEWNAME command has not been issued for datafile 1');
  });

  test('FILESPERSET refusals, VALIDATE DATAFILE SECTION SIZE et BACKUP COPY OF sans copie', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'backup datafile 4 filesperset 2 filesperset 3;');
    const duplicate = await modalText(page);
    expect(duplicate.slice(duplicate.lastIndexOf('backup datafile 4 filesperset 2 filesperset 3;'))).toContain('RMAN-06018: duplicate operand specified in backup specification: FPERSET');
    await typeCmd(page, 'backup as copy filesperset 2 datafile 4;');
    const copy = await modalText(page);
    expect(copy.slice(copy.lastIndexOf('backup as copy filesperset 2 datafile 4;'))).toContain('RMAN-06580: the FPERSET option cannot be used with AS COPY');
    await typeCmd(page, 'validate datafile 4 section size 40m;');
    const sections = await modalText(page);
    const validated = sections.slice(sections.lastIndexOf('validate datafile 4 section size 40m;'));
    expect(validated).toContain('validating blocks 1 through 5120');
    expect(validated).toContain('validating blocks 10241 through 12800');
    await typeCmd(page, 'validate datafile 4 section size;');
    const syntax = await modalText(page);
    expect(syntax.slice(syntax.lastIndexOf('validate datafile 4 section size;'))).toContain('found ";": expecting one of: "integer, "');
    await typeCmd(page, 'backup copies 5 datafile 4;');
    const copies = await modalText(page);
    expect(copies.slice(copies.lastIndexOf('backup copies 5 datafile 4;'))).toContain('RMAN-06411: backup copies setting out of range (1-4): 5');
    await typeCmd(page, 'restore datafile 1, 99;');
    const list = await modalText(page);
    expect(list.slice(list.lastIndexOf('restore datafile 1, 99;'))).toContain('RMAN-06010: error while looking up datafile: 99');
    await typeCmd(page, 'backup copy of database;');
    const nocopy = await modalText(page);
    expect(nocopy.slice(nocopy.lastIndexOf('backup copy of database;'))).toContain('RMAN-06587: one or more datafile copies were not found');
  });

  test('ALLOCATE CHANNEL refuse une option inconnue, applique FORMAT et MAXPIECESIZE, et BACKUP DATABASE ne fait qu un jeu', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'run { allocate channel c1 device type disk foo 5; }');
    const refused = await modalText(page);
    const refusal = refused.slice(refused.lastIndexOf('run { allocate channel c1 device type disk foo 5; }'));
    expect(refusal).toContain('expecting one of: "auxiliary, connect, format, maxopenfiles, maxpiecesize, parms, rate, send, to, ;"');
    expect(refusal).toContain('RMAN-01008: the bad identifier was: foo');
    await typeCmd(page, 'shutdown immediate;');
    await typeCmd(page, 'startup mount;');
    await typeCmd(page, "run { allocate channel c1 device type disk format '/tmp/e2e_%U.bkp' maxpiecesize 30m; backup datafile 4 tag 'E2E1'; }");
    const cut = await modalText(page);
    const backup = cut.slice(cut.lastIndexOf("backup datafile 4 tag 'E2E1'; }"));
    expect(backup).toContain('piece handle=/tmp/e2e_');
    expect(backup.match(/starting piece \d+ at/g)?.length).toBe(4);
    expect(backup.match(/backup set complete/g)?.length).toBe(1);
  });
  test('LIST COPY TAG RECOVERABLE, mots en trop apres un perimetre, BLOCKRECOVER FROM TAG sur un bloc sain', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'list copy tag foo recoverable;');
    const copies = await modalText(page);
    const listed = copies.slice(copies.lastIndexOf('list copy tag foo recoverable;'));
    expect(listed).toContain('specification does not match any control file copy in the repository');
    expect(listed).not.toContain('specification does not match any datafile copy in the repository');
    await typeCmd(page, 'list backup of datafile 1 2;');
    const stray = await modalText(page);
    expect(stray.slice(stray.lastIndexOf('list backup of datafile 1 2;'))).toContain('found "integer": expecting one of: "application, archivelog, backed, by, completed');
    await typeCmd(page, "blockrecover datafile 4 block 5 datafile 4 block 6 from tag 'x';");
    const blocks = await modalText(page);
    const recovered = blocks.slice(blocks.lastIndexOf("from tag 'x';"));
    expect(recovered).toContain('starting media recovery');
    expect(recovered).toContain('media recovery complete');
    expect(recovered).not.toContain('restoring block');
  });
});
