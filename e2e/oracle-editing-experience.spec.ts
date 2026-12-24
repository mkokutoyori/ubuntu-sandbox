import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { waitForStore, addLinuxServer, openTerminal, typeLine, launchSqlplus, buildWindowsOracleLab } from './helpers/oracleTerminal';
import { typeCommand } from './helpers/sshLab';
import { modal, promptInput, completionItems, completionPopup } from './helpers/completionPrompt';

interface Frame {
  readonly line: string;
  readonly popup: readonly string[];
  readonly ghost: string;
}

async function frame(page: Page): Promise<Frame> {
  return {
    line: await promptInput(page).inputValue(),
    popup: (await completionItems(page).allInnerTexts()).map((text) => text.trim().split(/\s+/)[0]),
    ghost: (await modal(page).locator('[data-testid="ghost-suggestion"]').allInnerTexts()).join(''),
  };
}

async function holdBackspace(page: Page, cdp: CDPSession, presses: number): Promise<Frame[]> {
  const frames: Frame[] = [];
  const event = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 };
  for (let press = 0; press < presses; press++) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event, autoRepeat: press > 0 });
    await page.waitForTimeout(35);
    frames.push(await frame(page));
  }
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  return frames;
}

async function typeSlowly(page: Page, text: string): Promise<void> {
  const input = promptInput(page);
  await input.focus();
  await input.pressSequentially(text, { delay: 25 });
}

async function clearLine(page: Page): Promise<void> {
  await promptInput(page).fill('');
}

async function charWidth(page: Page): Promise<number> {
  return promptInput(page).evaluate((element: HTMLInputElement) => {
    const probe = document.createElement('span');
    probe.textContent = 'M'.repeat(40);
    probe.style.font = getComputedStyle(element).font;
    probe.style.position = 'absolute';
    probe.style.whiteSpace = 'pre';
    document.body.appendChild(probe);
    const width = probe.getBoundingClientRect().width / 40;
    probe.remove();
    return width;
  });
}

async function expectHeldBackspaceToEditCleanly(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await typeSlowly(page, 'SELECT salary FROM employees e WHERE e.sal');
  await expect(completionItems(page).first()).toContainText('SALARY');
  await expect(modal(page).locator('[data-testid="ghost-suggestion"]')).toHaveText('ARY');

  const frames = await holdBackspace(page, cdp, 18);
  expect(frames.map((f) => f.line)).toEqual(Array.from({ length: 18 }, (_, i) => 'SELECT salary FROM employees e WHERE e.sal'.slice(0, 41 - i)));
  expect(frames[0].popup).toContain('SALARY');
  expect(frames[2].popup).toEqual(expect.arrayContaining(['EMP_ID', 'SALARY']));
  expect(frames.slice(3).filter((f) => f.popup.length > 0).map((f) => f.line)).toEqual([]);
  expect(frames.filter((f) => f.ghost !== '').map((f) => `${f.line}|${f.ghost}`)).toEqual([]);

  await promptInput(page).press('y');
  await expect(modal(page).locator('[data-testid="ghost-suggestion"]')).toHaveText('EES');

  await clearLine(page);
  await typeSlowly(page, 'SELECT COUNT(');
  await expect(promptInput(page)).toHaveValue('SELECT COUNT()');
  await holdBackspace(page, cdp, 2);
  await expect(promptInput(page)).toHaveValue('SELECT COUN');
}

test.describe('Éditer une requête SQL*Plus : Backspace maintenu, schéma courant, popup sous le mot', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('SQL*Plus local (Linux) : Backspace maintenu sans popup ni aperçu fantômes, paires effacées ensemble', async ({ page }) => {
    const id = await addLinuxServer(page);
    await openTerminal(page, id);
    await launchSqlplus(page);
    await typeLine(page, 'CREATE TABLE employees (emp_id NUMBER, salary NUMBER);');
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await expectHeldBackspaceToEditCleanly(page);
  });

  test('SQL*Plus local (Linux) : ALTER SESSION SET CURRENT_SCHEMA se complète et les tables du schéma courant sont proposées', async ({ page }) => {
    const id = await addLinuxServer(page);
    await openTerminal(page, id);
    await launchSqlplus(page);
    for (const statement of [
      'CREATE USER app IDENTIFIED BY app;',
      'CREATE TABLE app.orders (order_id NUMBER, amount NUMBER);',
      'CREATE TABLE app.order_lines (line_id NUMBER, order_id NUMBER);',
    ]) await typeLine(page, statement);
    await page.locator('[data-testid="ghost-text-toggle"]').click();

    await typeSlowly(page, 'ALTER SESSION SET CU');
    await expect(completionItems(page)).toHaveCount(1);
    await expect(completionItems(page).first()).toContainText('CURRENT_SCHEMA');
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('ALTER SESSION SET CURRENT_SCHEMA');
    await typeSlowly(page, ' = A');
    await expect(completionItems(page).first()).toContainText('APP');
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('ALTER SESSION SET CURRENT_SCHEMA = APP');
    await promptInput(page).press('End');
    await typeSlowly(page, ';');
    await promptInput(page).press('Enter');
    await expect(modal(page).getByText('Session altered.')).toBeVisible();

    await typeSlowly(page, 'SELECT * FROM ord');
    await expect(completionItems(page).nth(0)).toContainText('ORDERS');
    await expect(completionItems(page).nth(1)).toContainText('ORDER_LINES');
    await expect(completionItems(page).nth(0)).toContainText('APP');

    const input = await promptInput(page).boundingBox();
    const popup = await completionPopup(page).boundingBox();
    const width = await charWidth(page);
    expect(input).not.toBeNull();
    expect(popup).not.toBeNull();
    expect(Math.abs(popup!.x - (input!.x + 'SELECT * FROM '.length * width))).toBeLessThan(width * 1.5);
    await page.screenshot({ path: 'e2e/__shots__/oracle-editing-current-schema.png' });

    await clearLine(page);
    await typeSlowly(page, 'desc ord');
    await expect(completionItems(page).first()).toContainText('ORDERS');
    await expect(completionItems(page).first()).toContainText('table');
  });

  test('client SQL*Plus de Windows (cmd, Oracle Net) : même édition, et le schéma courant suit la session du serveur', async ({ page }) => {
    const lab = await buildWindowsOracleLab(page);
    await openTerminal(page, lab.win);
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
    for (const statement of [
      'CREATE TABLE employees (emp_id NUMBER, salary NUMBER);',
      'CREATE USER app IDENTIFIED BY app;',
      'CREATE TABLE app.orders (order_id NUMBER, amount NUMBER);',
    ]) await typeCommand(page, statement);
    await page.waitForTimeout(600);
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await expectHeldBackspaceToEditCleanly(page);

    await clearLine(page);
    await typeCommand(page, 'ALTER SESSION SET CURRENT_SCHEMA = APP;');
    await expect(modal(page).getByText('Session altered.')).toBeVisible({ timeout: 10_000 });
    await typeSlowly(page, 'SELECT * FROM ord');
    await expect(completionItems(page).first()).toContainText('ORDERS');
    await page.screenshot({ path: 'e2e/__shots__/oracle-editing-windows-client.png' });
  });
});
