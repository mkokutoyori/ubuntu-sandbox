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

test.describe('RMAN : erreurs de syntaxe dans un bloc RUN (mesures sur RMAN 19.3)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('LIST refuse, mot inconnu, instruction incomplete, et bloc multi-ligne abandonne a la ligne fautive', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'run { list backup summary; }');
    const list = await modalText(page);
    expect(list.slice(list.lastIndexOf('run { list backup summary; }'))).toMatch(/found "list": expecting one of: "advise, allocate, alter[^\n]*\nRMAN-01007: at line 1 column 7 file: standard input/);
    await typeCmd(page, 'run { report schema; foo; }');
    const unknown = await modalText(page);
    expect(unknown.slice(unknown.lastIndexOf('foo; }'))).toMatch(/found "identifier"[^\n]*\nRMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 1 column 22/);
    await typeCmd(page, 'run { backup tag; }');
    const incomplete = await modalText(page);
    expect(incomplete.slice(incomplete.lastIndexOf('run { backup tag; }'))).toMatch(/found ";": expecting one of: "double-quoted-string, identifier, single-quoted-string, "\nRMAN-01007: at line 1 column 17/);
    await typeCmd(page, 'run {');
    await typeCmd(page, 'list backup summary;');
    const multi = await modalText(page);
    expect(multi.slice(multi.lastIndexOf('list backup summary;'))).toMatch(/found "list"[^\n]*\nRMAN-01007: at line 2 column 1 file: standard input/);
  });
});
