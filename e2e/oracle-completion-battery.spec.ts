import { test, expect, type Page } from '@playwright/test';
import { waitForStore, openTerminal, typeCommand, termText } from './helpers/sshLab';

const modal = (page: Page) => page.locator('[data-testid="terminal-modal"]');
const promptInput = (page: Page) => modal(page).locator('input[type="text"]').last();
const items = (page: Page) => modal(page).locator('[data-testid="completion-item"]');
const popup = (page: Page) => modal(page).locator('[data-testid="completion-popup"]');

async function lab(page: Page): Promise<{ win: string; server: string }> {
  return page.evaluate(async () => {
    type Dev = Record<string, unknown>;
    type S = { addDevice(t: string, x: number, y: number): { id: string }; deviceInstances: Map<string, Dev>; addConnection(a: string, b: string, c: string, d: string, t?: string): unknown };
    const store = (window as Record<string, unknown>).__networkStore as { getState(): S };
    const add = (t: string, x: number, y: number) => store.getState().addDevice(t, x, y).id;
    const inst = (id: string) => store.getState().deviceInstances.get(id) as Dev;
    const exec = async (id: string, c: string) => { const d = inst(id); return Promise.resolve((d.executeCommand as (c: string) => unknown).call(d, c)); };
    const ports = (id: string) => (inst(id).getPortNames as () => string[])();
    const eth = (id: string) => ports(id).find((n) => n.startsWith('eth')) ?? ports(id)[0];
    const sw = add('switch-generic', 450, 80);
    const server = add('linux-server', 220, 260);
    const win = add('windows-pc', 520, 260);
    await exec(server, `sudo ip addr add 10.0.0.2/24 dev ${eth(server)}`);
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

async function connect(page: Page, ghost: boolean): Promise<void> {
  const l = await lab(page);
  await openTerminal(page, l.win);
  await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
  await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
  await typeCommand(page, 'CREATE TABLE departments (dept_id NUMBER PRIMARY KEY, dept_name VARCHAR2(30));');
  await typeCommand(page, 'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, first_name VARCHAR2(20), salary NUMBER(8,2), dept_id NUMBER REFERENCES departments(dept_id));');
  await page.waitForTimeout(600);
  if (ghost) await page.locator('[data-testid="ghost-text-toggle"]').click();
}

test.describe('Batterie de complétion — console Windows, client direct', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('hôte injoignable puis service inconnu : erreurs Oracle, aucune complétion, pas de plantage', async ({ page }) => {
    const l = await lab(page);
    await openTerminal(page, l.win);
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.99:1521/ORCL');
    await expect(modal(page).getByText(/ORA-12|TNS-12/).first()).toBeVisible({ timeout: 40_000 });
    await setLine(page, 'SELECT * FROM emp');
    await page.waitForTimeout(400);
    await expect(popup(page)).toHaveCount(0);
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('SELECT * FROM emp');
  });

  test('service Oracle inexistant : ORA-12514, aucune complétion, puis connexion valide possible', async ({ page }) => {
    const l = await lab(page);
    await openTerminal(page, l.win);
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/NOSUCH');
    await expect(modal(page).getByText('ORA-12514', { exact: false }).first()).toBeVisible({ timeout: 30_000 });
    await setLine(page, 'SELECT * FROM emp');
    await page.waitForTimeout(400);
    await expect(popup(page)).toHaveCount(0);
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('SELECT * FROM emp');
    await setLine(page, '');
    await typeCommand(page, 'system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false }).last()).toBeVisible({ timeout: 20_000 });
    await typeCommand(page, 'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, salary NUMBER);');
    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await expect(items(page).first()).toContainText('SALARY');
  });

  test('mot de passe expiré : ORA-28001, puis invite du nouveau mot de passe, aucune complétion', async ({ page }) => {
    const l = await lab(page);
    await openTerminal(page, l.win);
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
    await typeCommand(page, 'CREATE USER hr IDENTIFIED BY hr;');
    await typeCommand(page, 'GRANT CREATE SESSION TO hr;');
    await typeCommand(page, 'ALTER USER hr PASSWORD EXPIRE;');
    await typeCommand(page, 'exit');
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await typeCommand(page, 'sqlplus hr/hr@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('ORA-28001', { exact: false }).first()).toBeVisible({ timeout: 20_000 });
    await expect(modal(page).getByText('New password:', { exact: false }).last()).toBeVisible({ timeout: 10_000 });
    await expect(popup(page)).toHaveCount(0);
    await expect(modal(page).locator('input[type="text"]')).toHaveCount(0);
  });

  test('instruction sur plusieurs lignes : le menu voit le FROM de la ligne précédente', async ({ page }) => {
    await connect(page, true);
    await typeCommand(page, 'SELECT e.first_name');
    await typeCommand(page, 'FROM employees e');
    await setLine(page, 'WHERE e.sa');
    await expect(items(page).first()).toContainText('SALARY');
  });

  test('navigation : flèches, Échap, Entrée sur sélection, puis Entrée exécute la ligne', async ({ page }) => {
    await connect(page, true);
    await setLine(page, 'SELECT * FROM employees e WHERE e.s');
    await expect(popup(page)).toBeVisible();
    await promptInput(page).press('Escape');
    await expect(popup(page)).toHaveCount(0);
    await setLine(page, 'SELECT * FROM employees e WHERE e.');
    await expect(popup(page)).toBeVisible();
    await promptInput(page).press('ArrowDown');
    await promptInput(page).press('ArrowDown');
    await expect(items(page).nth(1)).toHaveAttribute('data-selected', 'true');
    await promptInput(page).press('ArrowUp');
    await expect(items(page).nth(0)).toHaveAttribute('data-selected', 'true');
    await promptInput(page).press('Enter');
    await expect(promptInput(page)).toHaveValue(/^SELECT \* FROM employees e WHERE e\.\w+$/);
    await setLine(page, 'SELECT COUNT(*) FROM employees;');
    await expect(popup(page)).toHaveCount(0);
    await promptInput(page).press('Enter');
    await expect(modal(page).getByText('COUNT(*)', { exact: false }).first()).toBeVisible();
  });

  test('flèche haut sans sélection rappelle l’historique malgré le menu ouvert', async ({ page }) => {
    await connect(page, true);
    await typeCommand(page, 'SELECT 42 FROM dual;');
    await setLine(page, 'SELECT * FROM employees e WHERE e.s');
    await expect(popup(page)).toBeVisible();
    await promptInput(page).press('ArrowUp');
    await expect(promptInput(page)).toHaveValue('SELECT 42 FROM dual;');
  });

  test('défilement : plus de 8 propositions, le compteur apparaît à la sélection', async ({ page }) => {
    await connect(page, true);
    await setLine(page, 'SELECT * FROM dba_');
    await expect(items(page)).toHaveCount(8);
    for (let i = 0; i < 10; i++) await promptInput(page).press('ArrowDown');
    await expect(modal(page).getByText(/\(\d+\/\d+\)/)).toBeVisible();
    await expect(items(page).last()).toHaveAttribute('data-selected', 'true');
  });

  test('sous-requête, CTE et alias de colonne dans le navigateur', async ({ page }) => {
    await connect(page, true);
    await setLine(page, 'SELECT * FROM (SELECT salary AS pay FROM employees) x WHERE x.');
    await expect(items(page).first()).toContainText('PAY');
    await setLine(page, 'WITH t AS (SELECT emp_id FROM employees) SELECT * FROM t WHERE t.');
    await expect(items(page).first()).toContainText('EMP_ID');
    await setLine(page, 'SELECT salary AS pay FROM employees ORDER BY p');
    await expect(items(page).first()).toContainText('PAY');
  });

  test('saisie sans résultat ferme le menu ; correspondance par initiales', async ({ page }) => {
    await connect(page, true);
    await setLine(page, 'SELECT * FROM employees WHERE zzzz');
    await expect(popup(page)).toHaveCount(0);
    await setLine(page, 'SELECT * FROM employees WHERE fn');
    await expect(items(page).first()).toContainText('FIRST_NAME');
  });

  test('après exit, plus de menu ; relancer sqlplus le rétablit', async ({ page }) => {
    await connect(page, true);
    await typeCommand(page, 'exit');
    await expect(modal(page).getByText('C:\\', { exact: false }).last()).toBeVisible();
    await setLine(page, 'SELECT * FROM emp');
    await page.waitForTimeout(400);
    await expect(popup(page)).toHaveCount(0);
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false }).last()).toBeVisible({ timeout: 20_000 });
    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await expect(items(page).first()).toContainText('SALARY');
  });

  test('désactiver l’ampoule en cours de saisie ferme le menu', async ({ page }) => {
    await connect(page, true);
    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await expect(popup(page)).toBeVisible();
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await expect(popup(page)).toHaveCount(0);
    expect(await termText(page)).toContain('SQL>');
  });
});

test.describe('Batterie de complétion — autres chemins', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('PowerShell sans ampoule : Tab marche, aucun menu', async ({ page }) => {
    const l = await lab(page);
    await openTerminal(page, l.win);
    await typeCommand(page, 'powershell');
    await expect(modal(page).getByText('PowerShell 7', { exact: false }).first()).toBeVisible({ timeout: 15_000 });
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
    await typeCommand(page, 'CREATE TABLE employees (emp_id NUMBER PRIMARY KEY, salary NUMBER);');
    await setLine(page, 'SELECT * FROM employees e WHERE e.sa');
    await page.waitForTimeout(400);
    await expect(popup(page)).toHaveCount(0);
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('SELECT * FROM employees e WHERE e.SALARY');
  });

  test('PowerShell : exit de sqlplus rend la main à PowerShell, plus de menu', async ({ page }) => {
    const l = await lab(page);
    await openTerminal(page, l.win);
    await typeCommand(page, 'powershell');
    await expect(modal(page).getByText('PowerShell 7', { exact: false }).first()).toBeVisible({ timeout: 15_000 });
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await typeCommand(page, 'sqlplus system/oracle@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false })).toBeVisible({ timeout: 20_000 });
    await typeCommand(page, 'exit');
    await expect(modal(page).getByText('PS ', { exact: false }).last()).toBeVisible({ timeout: 10_000 });
    await setLine(page, 'SELECT * FROM emp');
    await page.waitForTimeout(400);
    await expect(popup(page)).toHaveCount(0);
  });

  test('RMAN par ssh : saisie inconnue, aucun menu ; Échap ferme ; flèches choisissent', async ({ page }) => {
    const l = await lab(page);
    await page.evaluate(async (server) => {
      const store = (window as Record<string, unknown>).__networkStore as { getState(): { deviceInstances: Map<string, Record<string, unknown>> } };
      const d = store.getState().deviceInstances.get(server)!;
      const run = (c: string) => Promise.resolve((d.executeCommand as (c: string) => unknown).call(d, c));
      await run('id oracle >/dev/null 2>&1 || useradd -m oracle');
      await run('groupadd -f dba');
      await run('usermod -aG dba oracle');
      await run('echo oracle:oracle | chpasswd');
    }, l.server);
    await openTerminal(page, l.win);
    await typeCommand(page, 'ssh -o StrictHostKeyChecking=no oracle@10.0.0.2');
    const { typePassword } = await import('./helpers/sshLab');
    await typePassword(page, 'oracle');
    await expect.poll(async () => /oracle@Server\d+:/.test(await termText(page)), { timeout: 15_000 }).toBe(true);
    await typeCommand(page, 'rman target /');
    await expect(modal(page).getByText('connected to target database', { exact: false })).toBeVisible({ timeout: 15_000 });
    await page.locator('[data-testid="ghost-text-toggle"]').click();
    await setLine(page, 'ZZZZ');
    await page.waitForTimeout(500);
    await expect(popup(page)).toHaveCount(0);
    await setLine(page, 'BACKUP TABLESPACE ');
    await promptInput(page).press('Control+Space');
    await expect(items(page).first()).toContainText('tablespace', { timeout: 8_000 });
    await promptInput(page).press('Escape');
    await expect(popup(page)).toHaveCount(0);
    await setLine(page, 'BACKUP TABLESPACE s');
    await expect(items(page).first()).toContainText('tablespace', { timeout: 8_000 });
    await promptInput(page).press('ArrowDown');
    await promptInput(page).press('Enter');
    await expect(promptInput(page)).toHaveValue(/^BACKUP TABLESPACE S\w+$/);
  });
});

test.describe('Complétion — qualificatif sans FROM, droits et syntaxe, console Windows', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('employee.sal se complète en SALARY avant tout FROM, et les mots-clés suivent la place', async ({ page }) => {
    await connect(page, true);
    await setLine(page, 'SELECT employee.sal');
    await expect(items(page).first()).toContainText('SALARY', { timeout: 10_000 });
    await expect(items(page)).toHaveCount(1);
    await setLine(page, 'SELECT salary ');
    await promptInput(page).press('Control+Space');
    await expect(items(page).first()).toBeVisible();
    const words = await items(page).allTextContents();
    expect(words.some((word) => word.includes('FROM'))).toBe(true);
    expect(words.some((word) => /^SALARY\b/.test(word.trim()))).toBe(false);
    expect(words.some((word) => /\bWHERE\b/.test(word))).toBe(false);
  });

  test('le texte qui suit le curseur décide des colonnes proposées et de ce qui est remplacé', async ({ page }) => {
    await connect(page, true);
    const tail = ' FROM employees e';
    await setLine(page, `SELECT e.sal${tail}`);
    for (let step = 0; step < tail.length; step++) await promptInput(page).press('ArrowLeft');
    await expect(items(page).first()).toContainText('SALARY', { timeout: 10_000 });
    await expect(items(page)).toHaveCount(1);
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue(`SELECT e.SALARY${tail}`);
    await setLine(page, 'SELECT e.salXX FROM employees e');
    const rest = 'XX FROM employees e';
    await expect(promptInput(page)).toHaveValue('SELECT e.salXX FROM employees e');
    await promptInput(page).press('End');
    for (let step = 0; step < rest.length; step++) await promptInput(page).press('ArrowLeft');
    await expect(items(page).first()).toContainText('SALARY', { timeout: 10_000 });
    await promptInput(page).press('Tab');
    await expect(promptInput(page)).toHaveValue('SELECT e.SALARY FROM employees e');
    const caret = await promptInput(page).evaluate((el) => (el as HTMLInputElement).selectionStart);
    expect(caret).toBe('SELECT e.SALARY'.length);
  });

  test('un compte restreint ne voit que ce qui lui est accordé', async ({ page }) => {
    await connect(page, true);
    await typeCommand(page, 'CREATE USER clerk IDENTIFIED BY Clerk1#pw;');
    await typeCommand(page, 'GRANT CREATE SESSION TO clerk;');
    await typeCommand(page, 'GRANT SELECT ON employees TO clerk;');
    await page.waitForTimeout(500);
    await typeCommand(page, 'CONNECT clerk/Clerk1#pw@10.0.0.2:1521/ORCL');
    await expect(modal(page).getByText('Connected', { exact: false }).last()).toBeVisible({ timeout: 20_000 });
    await setLine(page, 'SELECT * FROM system.');
    await promptInput(page).press('Control+Space');
    await expect(items(page).first()).toContainText('EMPLOYEES');
    const listed = await items(page).allTextContents();
    expect(listed.some((entry) => entry.includes('DEPARTMENTS'))).toBe(false);
    await setLine(page, 'SELECT * FROM dba_us');
    await promptInput(page).press('Control+Space');
    await page.waitForTimeout(400);
    const dictionary = await items(page).allTextContents();
    expect(dictionary.some((entry) => entry.includes('DBA_USERS'))).toBe(false);
  });
});
