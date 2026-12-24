import { test, expect, type Page } from '@playwright/test';

interface StoreHandle {
  getState(): { addDevice(type: string, x: number, y: number): { id: string } };
}

const terminal = '[data-testid="terminal-modal"]';

async function addDevice(page: Page, type: string, x: number, y: number): Promise<void> {
  await page.evaluate(({ type, x, y }) => {
    (window as unknown as { __networkStore: StoreHandle }).__networkStore.getState().addDevice(type, x, y);
  }, { type, x, y });
}

async function openTerminal(page: Page, index: number): Promise<void> {
  await page.locator('[data-device-id]').nth(index).dblclick({ timeout: 8_000 });
  await page.locator(terminal).waitFor({ state: 'visible', timeout: 10_000 });
  await page.waitForTimeout(800);
}

async function closeTerminal(page: Page): Promise<void> {
  await page.locator(`${terminal} button[title="Close"]`).click();
  await page.locator(terminal).waitFor({ state: 'hidden', timeout: 10_000 });
}

async function typeLine(page: Page, line: string): Promise<void> {
  const input = page.locator(`${terminal} input[type="text"]`).last();
  await input.click();
  await input.fill(line);
  await input.press('Enter');
  await page.waitForTimeout(400);
}

async function saveAs(page: Page, name: string): Promise<void> {
  await page.locator('button[title="Save"]').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByPlaceholder('Topology name').fill(name);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key) !== null, `ubuntu-sandbox:topology:${name}`), { timeout: 20_000 }).toBe(true);
}

async function open(page: Page, name: string): Promise<void> {
  await page.locator('button[title="Open"]').click();
  await page.getByRole('dialog', { name: 'Open topology' }).getByText(name).click();
}

test('logs written before Save are still there after a reload and Open', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__networkStore' in window, undefined, { timeout: 15_000 });
  await addDevice(page, 'linux-pc', 340, 260);
  await addDevice(page, 'router-cisco', 640, 260);

  await openTerminal(page, 0);
  await typeLine(page, 'logger MARK-before-save');
  await closeTerminal(page);
  await openTerminal(page, 1);
  await typeLine(page, 'enable');
  await typeLine(page, 'configure terminal');
  await typeLine(page, 'logging buffered 64000');
  await typeLine(page, 'end');
  await closeTerminal(page);

  await saveAs(page, 'with-logs');
  await page.reload();
  await page.waitForFunction(() => '__networkStore' in window, undefined, { timeout: 15_000 });
  await open(page, 'with-logs');
  await expect(page.locator('[data-device-id]')).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByRole('alertdialog')).toHaveCount(0);

  await openTerminal(page, 0);
  await typeLine(page, 'clear');
  await typeLine(page, 'journalctl --no-pager | grep MARK; journalctl --list-boots');
  await expect(page.locator(terminal)).toContainText('MARK-before-save');
  await expect(page.locator(terminal)).toContainText(/-1 [0-9a-f]{32}/);
  await closeTerminal(page);

  await openTerminal(page, 1);
  await typeLine(page, 'enable');
  await typeLine(page, 'terminal length 0');
  await typeLine(page, 'show logging');
  await expect(page.locator(terminal)).toContainText('Configured from console by console');
  await expect(page.locator(terminal)).toContainText('%SYS-5-RESTART');
});
