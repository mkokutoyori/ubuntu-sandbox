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

  test('SQL*Plus : la fenêtre de complétion montre colonnes typées, jointure par clé étrangère et sous-requêtes', async ({ page }) => {
    test.slow();
    const id = await addLinuxServer(page);
    await openTerminal(page, id);
    await launchSqlplus(page);
    await typeLine(page, 'CREATE TABLE departments (dept_id NUMBER PRIMARY KEY, dept_name VARCHAR2(30));');
    await typeLine(page, 'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, salary NUMBER(8,2), dept_id NUMBER REFERENCES departments(dept_id));');
    await page.waitForTimeout(500);
    await page.locator('[data-testid="ghost-text-toggle"]').click();

    const popup = modal(page).locator('[data-testid="completion-popup"]');
    const items = modal(page).locator('[data-testid="completion-item"]');

    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await expect(popup).toBeVisible();
    await expect(items.first()).toContainText('SALARY');
    await expect(items.first()).toContainText('NUMBER(8,2)');

    await setLine(page, 'SELECT * FROM employees e JOIN departments d ON ');
    await page.waitForTimeout(400);
    await promptInput(page).press('Control+Space');
    await expect(items.first()).toContainText('e.DEPT_ID = d.DEPT_ID');
    await page.screenshot({ path: 'e2e/__shots__/oracle-completion-popup.png' });

    await promptInput(page).press('ArrowDown');
    await expect(items.first()).toHaveAttribute('data-selected', 'true');
    await promptInput(page).press('Enter');
    await expect(promptInput(page)).toHaveValue('SELECT * FROM employees e JOIN departments d ON e.DEPT_ID = d.DEPT_ID');

    await setLine(page, 'SELECT * FROM (SELECT salary AS pay FROM employees) x WHERE x.p');
    await expect(items.first()).toContainText('PAY');
    await promptInput(page).press('Escape');
    await expect(popup).toHaveCount(0);
  });

  test('SQL*Plus : parenthèse et guillemet se ferment seuls, une table inconnue est signalée, la signature s\'affiche', async ({ page }) => {
    test.slow();
    const id = await addLinuxServer(page);
    await openTerminal(page, id);
    await launchSqlplus(page);
    await typeLine(page, 'CREATE TABLE employees (id NUMBER);');
    await page.waitForTimeout(400);

    const input = promptInput(page);
    await input.focus();
    await input.pressSequentially('SELECT COUNT(', { delay: 120 });
    expect(await input.inputValue()).toBe('SELECT COUNT()');
    expect(await input.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(13);

    await input.evaluate((el: HTMLInputElement) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await input.pressSequentially("SELECT * FROM employees WHERE id = '", { delay: 120 });
    expect(await input.inputValue()).toBe("SELECT * FROM employees WHERE id = ''");

    await input.evaluate((el: HTMLInputElement) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, ''); el.dispatchEvent(new Event('input', { bubbles: true })); });
    await input.pressSequentially('SELECT * FROM employes ', { delay: 120 });
    await expect(modal(page).locator('[data-testid="input-diagnosis"]')).toContainText('ORA-00942');
    await expect(modal(page).locator('[data-testid="input-diagnosis"]')).toContainText('EMPLOYEES');

    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await input.fill('SELECT TO_DAT');
    await input.press('ArrowDown');
    await expect(modal(page).locator('[data-testid="completion-doc"]')).toContainText('TO_DATE(char');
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
