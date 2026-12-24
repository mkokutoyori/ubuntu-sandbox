import { test, expect, type Page } from '@playwright/test';
import { buildSshLab, openTerminal, termText, waitForStore } from './helpers/sshLab';

const MODAL = '[data-testid="terminal-modal"]';
const GREEN = 'rgb(138, 226, 52)';
const BLUE = 'rgb(114, 159, 207)';

async function type(page: Page, line: string): Promise<void> {
  await expect(page.locator(`${MODAL} input:focus`)).toHaveCount(1);
  await page.waitForTimeout(100);
  await page.keyboard.type(line);
  await page.keyboard.press('Enter');
}

async function waitFor(page: Page, text: string): Promise<void> {
  await expect.poll(async () => (await termText(page)).slice(-60).includes(text), { timeout: 20_000 }).toBe(true);
}

async function colourOf(page: Page, text: string): Promise<string> {
  return page.locator(`${MODAL} span`, { hasText: new RegExp(`^${text}$`) }).last().evaluate((element) => getComputedStyle(element).color);
}

const CLIENTS = [
  { from: 'linux1', connect: [['ssh -o StrictHostKeyChecking=no alice@10.0.0.2', "password:"]] },
  { from: 'win1', connect: [['ssh -o StrictHostKeyChecking=no alice@10.0.0.2', "password:"]] },
  { from: 'ciscoR1', connect: [['enable', 'Password:'], ['Admin@123', 'ciscoR1#'], ['ssh -l alice 10.0.0.2', 'password:']] },
  { from: 'hwR1', connect: [['stelnet 10.0.0.2', 'username:'], ['alice', 'password:']] },
] as const;

for (const { from, connect } of CLIENTS) {
  test(`${from}: a password typed key by key opens a coloured Linux shell`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    await waitForStore(page);
    const lab = await buildSshLab(page);
    await page.evaluate(async (pc) => {
      const store = (window as unknown as { __networkStore: { getState(): { deviceInstances: Map<string, { executeCommand(line: string): Promise<string> }> } } }).__networkStore;
      const server = store.getState().deviceInstances.get(pc)!;
      await server.executeCommand("sudo sh -c \"printf 'KexAlgorithms +diffie-hellman-group14-sha1\\nHostKeyAlgorithms +ssh-rsa\\n' >> /etc/ssh/sshd_config\"");
      await server.executeCommand('sudo systemctl restart ssh');
    }, lab.linux2);
    await openTerminal(page, lab[from]);
    await page.waitForTimeout(1_500);
    for (const [line, answer] of connect) {
      await type(page, line);
      await waitFor(page, answer);
    }
    await type(page, 'alice');
    await waitFor(page, 'alice@PC2:~$');
    expect(await colourOf(page, 'alice@PC2')).toBe(GREEN);
    await type(page, 'ls -d /etc');
    await expect(page.locator(`${MODAL} pre`, { hasText: 'alice@PC2:~$ ls -d /etc' })).toBeVisible();
    await expect.poll(() => colourOf(page, '/etc'), { timeout: 20_000 }).toBe(BLUE);
  });
}
