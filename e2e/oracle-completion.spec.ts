import { test, expect, type Page } from '@playwright/test';
import { waitForStore, addLinuxServer, openTerminal, typeLine, termText, launchSqlplus } from './helpers/oracleTerminal';

const modal = (page: Page) => page.locator('[data-testid="terminal-modal"]');
const promptInput = (page: Page) => modal(page).locator('input[type="text"]').last();

async function setLine(page: Page, text: string): Promise<void> {
  const input = promptInput(page);
  await input.focus();
  await input.fill(text);
}

async function tab(page: Page): Promise<string> {
  const input = promptInput(page);
  await input.press('Tab');
  await page.waitForTimeout(200);
  return input.inputValue();
}

test.describe('Complétion SQL*Plus et RMAN dans le vrai terminal', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('SQL*Plus : Tab complète une commande, un objet du dictionnaire, une table, et liste les ambiguïtés', async ({ page }) => {
    test.slow();
    const id = await addLinuxServer(page);
    await openTerminal(page, id);
    await launchSqlplus(page);

    await typeLine(page, 'CREATE TABLE employees (id NUMBER, salary NUMBER);');
    await page.waitForTimeout(400);

    await setLine(page, 'sel');
    expect(await tab(page)).toBe('SELECT');

    await setLine(page, 'SELECT * FROM employ');
    expect(await tab(page)).toBe('SELECT * FROM EMPLOYEES');

    await setLine(page, 'DESC v$versi');
    expect(await tab(page)).toBe('DESC V$VERSION');

    await setLine(page, 'SET SERVEROUTPUT ');
    expect(await tab(page)).toBe('SET SERVEROUTPUT O');
    expect(await tab(page)).toBe('SET SERVEROUTPUT O');
    expect(await termText(page)).toMatch(/ON\s+OFF/);

    await setLine(page, 'SHOW ');
    expect(await tab(page)).toBe('SHOW ');
    expect(await termText(page)).toMatch(/USER\s+CON_NAME/);

    await setLine(page, 'SELECT * FROM employees WHERE sal');
    expect(await tab(page)).toBe('SELECT * FROM employees WHERE SALARY');

    await setLine(page, '');
    await page.screenshot({ path: 'e2e/__shots__/oracle-completion-sqlplus.png' });
  });

  test("SQL*Plus : l'aperçu grisé s'affiche une fois activé et la flèche droite l'accepte", async ({ page }) => {
    test.slow();
    const id = await addLinuxServer(page);
    await openTerminal(page, id);
    await launchSqlplus(page);
    await typeLine(page, 'CREATE TABLE employees (id NUMBER);');
    await page.waitForTimeout(400);

    await expect(modal(page).locator('[data-testid="ghost-suggestion"]')).toHaveCount(0);
    await page.locator('[data-testid="ghost-text-toggle"]').click();

    await setLine(page, 'SELECT * FROM employ');
    await expect(modal(page).locator('[data-testid="ghost-suggestion"]')).toHaveText('EES');
    await page.screenshot({ path: 'e2e/__shots__/oracle-completion-ghost.png' });

    await promptInput(page).press('ArrowRight');
    await expect(promptInput(page)).toHaveValue('SELECT * FROM employEES');
  });

  test('RMAN : Tab complète les commandes, les tablespaces et les tags du catalogue', async ({ page }) => {
    test.slow();
    const id = await addLinuxServer(page);
    await openTerminal(page, id);

    await typeLine(page, 'rman target /');
    await expect(modal(page).getByText('connected to target database', { exact: false })).toBeVisible({ timeout: 15_000 });

    await setLine(page, 'crossc');
    expect(await tab(page)).toBe('CROSSCHECK');

    await setLine(page, 'BACKUP TABLESPACE us');
    expect(await tab(page)).toBe('BACKUP TABLESPACE USERS');

    await typeLine(page, 'SHUTDOWN IMMEDIATE;');
    await page.waitForTimeout(800);
    await typeLine(page, 'STARTUP MOUNT;');
    await page.waitForTimeout(800);
    await typeLine(page, "BACKUP DATABASE TAG 'WEEKLY';");
    await expect(modal(page).getByText('Finished backup', { exact: false })).toBeVisible({ timeout: 20_000 });

    await setLine(page, 'DELETE BACKUP TAG ');
    expect(await tab(page)).toBe("DELETE BACKUP TAG 'WEEKLY'");

    await setLine(page, 'RESTORE DATABASE ');
    expect(await tab(page)).toBe('RESTORE DATABASE ');
    expect(await termText(page)).toMatch(/FROM\s+PREVIEW\s+VALIDATE/);
    await page.screenshot({ path: 'e2e/__shots__/oracle-completion-rman.png' });
  });
});
