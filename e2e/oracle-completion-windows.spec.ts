import { test, expect, type Page } from '@playwright/test';
import { waitForStore, openTerminal, typeCommand, typePassword, termText } from './helpers/sshLab';

const modal = (page: Page) => page.locator('[data-testid="terminal-modal"]');
const promptInput = (page: Page) => modal(page).locator('input[type="text"]').last();

async function buildWindowsOracleLab(page: Page): Promise<{ win: string; server: string }> {
  return page.evaluate(async () => {
    type Dev = Record<string, unknown>;
    type StoreState = {
      addDevice(type: string, x: number, y: number): { id: string };
      deviceInstances: Map<string, Dev>;
      addConnection(a: string, b: string, c: string, d: string, t?: string): unknown;
    };
    const store = (window as Record<string, unknown>).__networkStore as { getState(): StoreState };
    const add = (type: string, x: number, y: number) => store.getState().addDevice(type, x, y).id;
    const inst = (id: string) => store.getState().deviceInstances.get(id) as Dev;
    const exec = async (id: string, cmd: string) => {
      const d = inst(id);
      const fn = d.executeCommand as ((c: string) => Promise<string> | string) | undefined;
      return fn ? Promise.resolve(fn.call(d, cmd)) : '';
    };
    const ports = (id: string) => (inst(id).getPortNames as () => string[])();
    const eth = (id: string) => ports(id).find((n) => n.startsWith('eth')) ?? ports(id)[0];
    const sw = add('switch-generic', 450, 80);
    const server = add('linux-server', 220, 260);
    const win = add('windows-pc', 520, 260);
    await exec(server, `sudo ip addr add 10.0.0.2/24 dev ${eth(server)}`);
    await exec(server, 'id oracle >/dev/null 2>&1 || useradd -m oracle');
    await exec(server, 'groupadd -f dba');
    await exec(server, 'usermod -aG dba oracle');
    await exec(server, 'echo oracle:oracle | chpasswd');
    await exec(win, `netsh interface ip set address name="${eth(win)}" static 10.0.0.4 255.255.255.0`);
    store.getState().addConnection(server, eth(server), sw, ports(sw)[0], 'ethernet');
    store.getState().addConnection(win, eth(win), sw, ports(sw)[1], 'ethernet');
    return { win, server };
  });
}

async function setLine(page: Page, text: string): Promise<void> {
  const input = promptInput(page);
  await input.focus();
  await input.fill(text);
}

async function tab(page: Page): Promise<string> {
  const input = promptInput(page);
  await input.press('Tab');
  await page.waitForTimeout(300);
  return input.inputValue();
}

async function sshToServer(page: Page, win: string): Promise<void> {
  await openTerminal(page, win);
  await typeCommand(page, 'ssh -o StrictHostKeyChecking=no oracle@10.0.0.2');
  await typePassword(page, 'oracle');
  await expect.poll(async () => /oracle@Server\d+:/.test(await termText(page)), { timeout: 15_000 }).toBe(true);
  await expect(modal(page).locator('input[type="text"]').last()).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(500);
}

test.describe('Complétion SQL*Plus et RMAN depuis un terminal Windows (SSH vers un serveur Oracle)', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('SQL*Plus lancé sur le serveur : Tab et aperçu grisé fonctionnent depuis la console Windows', async ({ page }) => {
    const lab = await buildWindowsOracleLab(page);
    await sshToServer(page, lab.win);

    await typeCommand(page, 'sqlplus / as sysdba');
    await expect(modal(page).getByText('Connected.', { exact: false })).toBeVisible({ timeout: 15_000 });
    await typeCommand(page, 'CREATE TABLE employees (id NUMBER, salary NUMBER);');
    await page.waitForTimeout(500);

    await setLine(page, 'sel');
    expect(await tab(page)).toBe('SELECT');
    await setLine(page, 'SELECT * FROM employ');
    expect(await tab(page)).toBe('SELECT * FROM EMPLOYEES');
    await setLine(page, 'SELECT * FROM employees WHERE sal');
    expect(await tab(page)).toBe('SELECT * FROM employees WHERE SALARY');
    await setLine(page, 'SET SERVEROUTPUT ');
    expect(await tab(page)).toBe('SET SERVEROUTPUT O');

    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await setLine(page, 'SELECT * FROM employ');
    await expect(modal(page).locator('[data-testid="ghost-suggestion"]')).toHaveText('EES', { timeout: 8_000 });
    const items = modal(page).locator('[data-testid="completion-item"]');
    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await expect(items.first()).toContainText('SALARY', { timeout: 8_000 });
    await expect(items.first()).toContainText('NUMBER');
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('SELECT * FROM employees e WHERE e.SALARY');
    await page.screenshot({ path: 'e2e/__shots__/oracle-completion-windows-sqlplus.png' });
  });

  test('SQL*Plus lancé par ssh : le texte après le curseur décide des colonnes, et accepter remplace la fin du mot', async ({ page }) => {
    const lab = await buildWindowsOracleLab(page);
    await sshToServer(page, lab.win);
    await typeCommand(page, 'sqlplus / as sysdba');
    await expect(modal(page).getByText('Connected.', { exact: false })).toBeVisible({ timeout: 15_000 });
    await typeCommand(page, 'CREATE TABLE employees (id NUMBER, salary NUMBER);');
    await page.waitForTimeout(500);
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    const items = modal(page).locator('[data-testid="completion-item"]');
    const tail = 'XX FROM employees e';
    await setLine(page, `SELECT e.salXX FROM employees e`);
    await page.waitForTimeout(400);
    await promptInput(page).press('End');
    for (let step = 0; step < tail.length; step++) await promptInput(page).press('ArrowLeft');
    await expect(items.first()).toContainText('SALARY', { timeout: 10_000 });
    await expect(items).toHaveCount(1);
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('SELECT e.SALARY FROM employees e');
  });

  test('client SQL*Plus de Windows (cmd) : Tab, menu de colonnes et jointure par clé étrangère', async ({ page }) => {
    const lab = await buildWindowsOracleLab(page);
    await openTerminal(page, lab.win);
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
    await typeCommand(page, 'CREATE TABLE departments (dept_id NUMBER PRIMARY KEY, dept_name VARCHAR2(30));');
    await typeCommand(page, 'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, salary NUMBER(8,2), dept_id NUMBER REFERENCES departments(dept_id));');
    await page.waitForTimeout(600);

    await setLine(page, 'SELECT * FROM employ');
    expect(await tab(page)).toBe('SELECT * FROM EMPLOYEES');
    await setLine(page, 'SELECT * FROM employees WHERE sal');
    expect(await tab(page)).toBe('SELECT * FROM employees WHERE SALARY');

    await page.locator('[data-testid="ghost-text-toggle"]').click();
    const items = modal(page).locator('[data-testid="completion-item"]');
    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await expect(items.first()).toContainText('SALARY');
    await expect(items.first()).toContainText('NUMBER(8,2)');

    await setLine(page, 'SELECT * FROM employees e JOIN departments d ON ');
    await page.waitForTimeout(400);
    await promptInput(page).press('Control+Space');
    await expect(items.first()).toContainText('e.DEPT_ID = d.DEPT_ID');
    await promptInput(page).press('ArrowDown');
    await promptInput(page).press('Enter');
    await expect(promptInput(page)).toHaveValue('SELECT * FROM employees e JOIN departments d ON e.DEPT_ID = d.DEPT_ID');
    await page.screenshot({ path: 'e2e/__shots__/oracle-completion-windows-client-popup.png' });
  });

  test('client SQL*Plus de Windows (cmd) sans ampoule : Tab fonctionne, ni menu ni aperçu grisé', async ({ page }) => {
    const lab = await buildWindowsOracleLab(page);
    await openTerminal(page, lab.win);
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
    await typeCommand(page, 'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, salary NUMBER(8,2));');
    await page.waitForTimeout(600);

    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await page.waitForTimeout(500);
    await expect(modal(page).locator('[data-testid="completion-popup"]')).toHaveCount(0);
    await expect(modal(page).locator('[data-testid="ghost-suggestion"]')).toHaveCount(0);
    await promptInput(page).press('Control+Space');
    await page.waitForTimeout(300);
    await expect(modal(page).locator('[data-testid="completion-popup"]')).toHaveCount(0);

    expect(await tab(page)).toBe('SELECT * FROM employees e WHERE e.SALARY');
  });

  test('client SQL*Plus de Windows (cmd) avec connexion refusée : rien à compléter, puis la complétion revient après une connexion valide', async ({ page }) => {
    const lab = await buildWindowsOracleLab(page);
    await openTerminal(page, lab.win);
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await typeCommand(page, 'sqlplus system/mauvais@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('ORA-01017', { exact: false }).first()).toBeVisible({ timeout: 20_000 });
    await expect(modal(page).getByText('Enter user-name:', { exact: false }).last()).toBeVisible();

    await setLine(page, 'SELECT * FROM employ');
    await page.waitForTimeout(500);
    await expect(modal(page).locator('[data-testid="completion-popup"]')).toHaveCount(0);
    await expect(modal(page).locator('[data-testid="ghost-suggestion"]')).toHaveCount(0);
    expect(await tab(page)).toBe('SELECT * FROM employ');

    await setLine(page, '');
    await typeCommand(page, 'system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
    await typeCommand(page, 'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, salary NUMBER(8,2));');
    await page.waitForTimeout(600);
    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await expect(modal(page).locator('[data-testid="completion-item"]').first()).toContainText('SALARY');
  });

  test('client SQL*Plus lancé depuis PowerShell : Tab et menu de colonnes', async ({ page }) => {
    const lab = await buildWindowsOracleLab(page);
    await openTerminal(page, lab.win);
    await typeCommand(page, 'powershell');
    await expect(modal(page).getByText('PowerShell 7', { exact: false }).first()).toBeVisible({ timeout: 15_000 });
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
    await typeCommand(page, 'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, salary NUMBER(8,2));');
    await page.waitForTimeout(600);

    await setLine(page, 'SELECT * FROM employ');
    expect(await tab(page)).toBe('SELECT * FROM EMPLOYEES');

    await page.locator('[data-testid="ghost-text-toggle"]').click();
    const items = modal(page).locator('[data-testid="completion-item"]');
    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await expect(items.first()).toContainText('SALARY');
    await expect(items.first()).toContainText('NUMBER(8,2)');
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('SELECT * FROM employees e WHERE e.SALARY');
    await page.screenshot({ path: 'e2e/__shots__/oracle-completion-windows-powershell.png' });
  });

  test('RMAN lancé sur le serveur : Tab complète commandes, tablespaces et valeurs depuis la console Windows', async ({ page }) => {
    const lab = await buildWindowsOracleLab(page);
    await sshToServer(page, lab.win);

    await typeCommand(page, 'rman target /');
    await expect(modal(page).getByText('connected to target database', { exact: false })).toBeVisible({ timeout: 15_000 });
    await setLine(page, 'crossc');
    expect(await tab(page)).toBe('CROSSCHECK');
    await setLine(page, 'BACKUP TABLESPACE us');
    expect(await tab(page)).toBe('BACKUP TABLESPACE USERS');
    await setLine(page, 'RESTORE DATABASE ');
    expect(await tab(page)).toBe('RESTORE DATABASE ');
    expect(await termText(page)).toMatch(/FROM\s+PREVIEW\s+VALIDATE/);
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    const items = modal(page).locator('[data-testid="completion-item"]');
    await setLine(page, 'BACKUP TABLESPACE us');
    await expect(items.first()).toContainText('USERS', { timeout: 8_000 });
    await expect(items.first()).toContainText('tablespace');
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('BACKUP TABLESPACE USERS');
    await page.screenshot({ path: 'e2e/__shots__/oracle-completion-windows-rman.png' });
  });
});
