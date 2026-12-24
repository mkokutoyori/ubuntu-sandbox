import { appendFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

async function waitForStore(page: Page): Promise<void> {
  await page.waitForFunction(() => !!(window as Record<string, unknown>).__networkStore, undefined, { timeout: 60_000 });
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
  await page.waitForTimeout(700);
}

async function modalText(page: Page): Promise<string> {
  return (await page.locator('[data-testid="terminal-modal"]').innerText()).trim();
}


const PLANS: readonly [string, readonly string[]][] = [
  ['linux-pc', ['ssh user@localhost', 'yes', 'admin', 'cd /tmp', 'true', '', 'echo b', 'cd /nope', 'exit', 'uptime']],
  ['windows-pc', ['cd \\', '', 'echo hi', 'ipconfig', 'cmd', 'ver', 'exit', 'ping -n 1 127.0.0.1', 'powershell', 'Get-Date', 'cmd', 'echo x', 'exit', '1+1', 'exit', 'cls', 'echo z', 'set /p A=val: ', 'q']],
];
for (const [type, commands] of PLANS) {
  test(`dump ${type}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto('/');
    await waitForStore(page);
    const id = await addDevice(page, type, 340, 260);
    await openTerminal(page, id);
    await page.waitForTimeout(2500);
    for (const command of commands) {
      const input = page.locator('[data-testid="terminal-modal"] input, [data-testid="terminal-modal"] textarea').last();
      if (await input.count() === 0) { await page.keyboard.press('Space'); await page.waitForTimeout(500); }
      try { await input.fill(command, { timeout: 3000 }); await input.press('Enter', { timeout: 3000 }); } catch { await page.keyboard.type(command); await page.keyboard.press('Enter'); }
      await page.waitForTimeout(500);
    }
    const lines = await page.locator('[data-testid="terminal-modal"] pre').evaluateAll((all) => all.map((line) => `${Math.round(line.getBoundingClientRect().height)}|${line.textContent}`));
    appendFileSync(`${process.env.OUT}/survey.txt`, `\n######## ${type}\n${lines.join('\n')}\n`);
    await page.locator('[data-testid="terminal-modal"]').screenshot({ path: `${process.env.OUT}/sv-${type}.png` });
  });
}
