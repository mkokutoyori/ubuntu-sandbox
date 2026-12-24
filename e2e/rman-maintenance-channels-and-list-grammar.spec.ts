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

test.describe('RMAN : canaux de maintenance (mesures sur RMAN 23.26)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('allocate channel for maintenance, avertissement de parallelisme, release channel', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'allocate channel for maintenance device type disk;');
    await typeCmd(page, 'allocate channel for maintenance device type disk;');
    const allocated = await modalText(page);
    expect(allocated).toContain('allocated channel: ORA_MAINT_DISK_1');
    expect(allocated).toMatch(/RMAN-06908: warning: operation will not run in parallel on the allocated channels\nRMAN-06909: warning: parallelism require Enterprise Edition\nallocated channel: ORA_MAINT_DISK_2/);
    await typeCmd(page, 'release channel;');
    const released = await modalText(page);
    expect(released.slice(released.lastIndexOf('release channel;'))).toContain('released channel: ORA_MAINT_DISK_1\nreleased channel: ORA_MAINT_DISK_2');
    await typeCmd(page, 'release channel;');
    const again = await modalText(page);
    expect(again.slice(again.lastIndexOf('release channel;'))).toContain('RMAN-06474: maintenance channels are not allocated');
    await typeCmd(page, 'allocate channel for maintenance;');
    const incomplete = await modalText(page);
    expect(incomplete.slice(incomplete.lastIndexOf('allocate channel for maintenance;'))).toContain('found ";": expecting one of: "device, type"');
  });

  test('list backup ... recoverable : grammaire mesuree', async ({ page }) => {
    test.slow();
    const server = await addDevice(page, 'linux-server', 340, 260);
    await openTerminal(page, server);
    await typeCmd(page, 'rman target /');
    await typeCmd(page, 'list backup recoverable summary;');
    const refused = await modalText(page);
    expect(refused.slice(refused.lastIndexOf('list backup recoverable summary;'))).toMatch(/found "summary": expecting one of: "backed, completed, device, for, guid, high, like, recoverable, tag, to restore point, until restore point, until, ;"\nRMAN-01007: at line 1 column 25/);
    await typeCmd(page, 'list backup summary recoverable;');
    const accepted = await modalText(page);
    expect(accepted.slice(accepted.lastIndexOf('list backup summary recoverable;'))).not.toContain('RMAN-01009');
  });
});
