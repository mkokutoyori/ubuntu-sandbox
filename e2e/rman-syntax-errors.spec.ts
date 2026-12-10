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

test.describe('RMAN : erreurs de syntaxe sur un mot inconnu (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('un mot inconnu en tete, puis apres BACKUP et LIST : liste attendue, mot fautif et colonne', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'foo;');
    const first = await modalText(page);
    expect(first.slice(first.lastIndexOf('foo;'))).toMatch(/RMAN-00558: error encountered while parsing input commands\nRMAN-01009: syntax error: found "identifier": expecting one of: "allocate, alter, analyze, .*, rename"\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 1 file: standard input/);
    await typeCmd(page, 'backup foo;');
    const backup = await modalText(page);
    expect(backup.slice(backup.lastIndexOf('backup foo;'))).toMatch(/expecting one of: "application, archivelog, as, auxiliary, backuppiece, .*xml backup, "\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 8 file: standard input/);
    await typeCmd(page, 'list foo;');
    const list = await modalText(page);
    expect(list.slice(list.lastIndexOf('list foo;'))).toMatch(/expecting one of: "all, archivelog, backed, .*waiting"\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 6 file: standard input/);
    await typeCmd(page, 'exit');
  });

  test('la queue de BACKUP : mot errant, tag sans valeur, base conteneur inconnue, canal non alloue', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, "backup tablespace users zorglub;");
    const stray = await modalText(page);
    expect(stray.slice(stray.lastIndexOf('zorglub;'))).toMatch(/xml backup, colon, comma, \(, ;"\nRMAN-01008: the bad identifier was: zorglub\nRMAN-01007: at line 1 column 25 file: standard input/);
    await typeCmd(page, 'backup database tag;');
    const tag = await modalText(page);
    expect(tag.slice(tag.lastIndexOf('tag;'))).toMatch(/found ";": expecting one of: "double-quoted-string, identifier, single-quoted-string, "\nRMAN-01007: at line 1 column 20/);
    await typeCmd(page, 'backup database zorglub;');
    const pdb = await modalText(page);
    expect(pdb.slice(pdb.lastIndexOf('backup database zorglub;'))).toMatch(/(?:using channel ORA_DISK_1|device type=DISK)\nRMAN-00571[^\n]*\nRMAN-00569[^\n]*\nRMAN-00571[^\n]*\nRMAN-03002: failure of backup command at [^\n]+\nRMAN-06813: could not translate pluggable database ZORGLUB/);
    await typeCmd(page, 'backup database channel nope;');
    const channel = await modalText(page);
    expect(channel.slice(channel.lastIndexOf('channel nope;'))).toMatch(/RMAN-06033: channel NOPE not allocated/);
    await typeCmd(page, 'exit');
  });
});
