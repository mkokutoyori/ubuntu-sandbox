import { expect, type Page } from '@playwright/test';

export async function waitForStore(page: Page): Promise<void> {
  await page.waitForFunction(
    () => !!(window as Record<string, unknown>).__networkStore,
    { timeout: 10_000 },
  );
}

export async function addLinuxServer(page: Page): Promise<string> {
  return page.evaluate(() => {
    const store = (window as Record<string, unknown>).__networkStore as {
      getState(): { addDevice(t: string, x: number, y: number): { id: string } };
    };
    return store.getState().addDevice('linux-server', 400, 300).id;
  });
}

export async function openTerminal(page: Page, deviceId: string): Promise<void> {
  await page.locator(`[data-device-id="${deviceId}"]`).first().dblclick({ timeout: 5_000 });
  await expect(page.locator('[data-testid="terminal-modal"]')).toBeVisible({ timeout: 8_000 });
}

export function termText(page: Page): Promise<string> {
  return page.locator('[data-testid="terminal-modal"]').innerText();
}

export async function typeLine(page: Page, text: string): Promise<void> {
  const input = page.locator('[data-testid="terminal-modal"] input[type="text"]').last();
  await input.focus();
  await input.fill(text);
  await input.press('Enter');
}

export async function sql(page: Page, statement: string): Promise<string> {
  const before = (await termText(page)).length;
  await typeLine(page, statement);
  await expect.poll(async () => (await termText(page)).length, { timeout: 8_000 })
    .toBeGreaterThan(before);
  await page.waitForTimeout(150);
  return (await termText(page)).slice(before);
}

export async function runBlock(page: Page, lines: string[]): Promise<string> {
  const before = (await termText(page)).length;
  for (const line of lines) {
    await typeLine(page, line);
    await page.waitForTimeout(120);
  }
  await page.waitForTimeout(250);
  return (await termText(page)).slice(before);
}

export async function launchSqlplus(page: Page): Promise<void> {
  await typeLine(page, 'sqlplus / as sysdba');
  await expect(
    page.locator('[data-testid="terminal-modal"]').getByText('Connected to:', { exact: false }),
  ).toBeVisible({ timeout: 10_000 });
}

export async function setupSqlplus(page: Page): Promise<string> {
  await page.goto('/');
  await waitForStore(page);
  const id = await addLinuxServer(page);
  await openTerminal(page, id);
  await launchSqlplus(page);
  return id;
}

export async function buildWindowsOracleLab(page: Page): Promise<{ win: string; server: string }> {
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
    await exec(server, 'id oracle >/dev/null 2>&1 || useradd -m -s /bin/bash oracle');
    await exec(server, 'groupadd -f dba');
    await exec(server, 'usermod -aG dba oracle');
    await exec(server, 'echo oracle:oracle | chpasswd');
    await exec(win, `netsh interface ip set address name="${eth(win)}" static 10.0.0.4 255.255.255.0`);
    store.getState().addConnection(server, eth(server), sw, ports(sw)[0], 'ethernet');
    store.getState().addConnection(win, eth(win), sw, ports(sw)[1], 'ethernet');
    return { win, server };
  });
}
