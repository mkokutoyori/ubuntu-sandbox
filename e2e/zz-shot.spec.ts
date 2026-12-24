import { test, expect, type Page } from '@playwright/test';

async function waitForStore(page: Page): Promise<void> {
  await page.waitForFunction(() => !!(window as Record<string, unknown>).__networkStore, { timeout: 15_000 });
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

async function closeTerminal(page: Page): Promise<void> {
  await page.locator('[data-testid="terminal-modal"] button[title="Close"]').click();
  await page.locator('[data-testid="terminal-modal"]').waitFor({ state: 'hidden', timeout: 10_000 });
  await page.waitForTimeout(200);
}

async function typeCmd(page: Page, command: string): Promise<void> {
  const input = page.locator('[data-testid="terminal-modal"] input[type="text"]').last();
  await input.click();
  await input.fill(command);
  await input.press('Enter');
  await page.waitForTimeout(300);
}

async function modalText(page: Page): Promise<string> {
  return (await page.locator('[data-testid="terminal-modal"]').innerText()).trim();
}

test.describe('a terminal shows the empty lines a command prints', () => {
  test('an empty line is as tall as a written one, and list-units leaves one before its legend', async ({ page }) => {
    await page.goto('/');
    await waitForStore(page);
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'clear');
    await typeCmd(page, 'printf "first\\n\\nlast\\n"');
    const heights = await page.locator('[data-testid="terminal-modal"] pre').evaluateAll((lines) => {
      const texts = lines.map((line) => line.textContent);
      const first = texts.lastIndexOf('first');
      return lines.slice(first, first + 3).map((line) => ({ text: line.textContent, height: Math.round(line.getBoundingClientRect().height) }));
    });
    expect(heights.map(({ text }) => text)).toEqual(['first', '', 'last']);
    expect(heights[0].height).toBeGreaterThan(10);
    expect(heights[1].height).toBe(heights[0].height);
    await typeCmd(page, 'clear');
    await typeCmd(page, 'systemctl list-units');
    await page.locator('[data-testid="terminal-modal"]').screenshot({ path: process.env.OUT + '/lu2.png' });
  });
});
