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

async function cable(page: Page, a: string, aIndex: number, b: string, bIndex: number): Promise<void> {
  await page.evaluate(({ a, aIndex, b, bIndex }) => {
    const store = (window as Record<string, unknown>).__networkStore as {
      getState(): {
        addConnection(f: string, fi: string, t: string, ti: string): unknown;
        getDevices(): Array<{ id: string; interfaces: Array<{ name: string }> }>;
      };
    };
    const devices = store.getState().getDevices();
    const src = devices.find((d) => d.id === a)!;
    const dst = devices.find((d) => d.id === b)!;
    store.getState().addConnection(a, src.interfaces[aIndex].name, b, dst.interfaces[bIndex].name);
  }, { a, aIndex, b, bIndex });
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

async function typeCmd(page: Page, command: string, settleMs = 400): Promise<void> {
  const input = page.locator('[data-testid="terminal-modal"] input[type="text"]').last();
  await input.waitFor({ state: 'attached', timeout: 15_000 });
  await input.focus();
  await input.fill(command);
  await input.press('Enter');
  await page.waitForTimeout(settleMs);
}

async function output(page: Page, command: string, settleMs = 400): Promise<string> {
  await typeCmd(page, 'clear');
  await typeCmd(page, command, settleMs);
  return (await page.locator('[data-testid="terminal-modal"]').innerText()).trim();
}

async function configure(page: Page, id: string, commands: string[]): Promise<void> {
  await page.evaluate(async ({ id, commands }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { deviceInstances: Map<string, Record<string, unknown>> } };
    const device = store.getState().deviceInstances.get(id) as Record<string, unknown>;
    const execute = device.executeCommand as (command: string) => Promise<string> | string;
    for (const command of commands) await Promise.resolve(execute.call(device, command));
  }, { id, commands });
}

async function captureWhile(page: Page, host: string, file: string, count: number, router: string, commands: string[]): Promise<void> {
  await page.evaluate(({ id, file, count }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { deviceInstances: Map<string, Record<string, unknown>> } };
    const device = store.getState().deviceInstances.get(id) as Record<string, unknown>;
    const execute = device.executeCommand as (command: string) => Promise<string> | string;
    (window as Record<string, unknown>).__capture = Promise.resolve(execute.call(device, `sudo tcpdump -w ${file} -c ${count}`));
  }, { id: host, file, count });
  await configure(page, router, commands);
  await page.evaluate(async () => { await (window as Record<string, unknown>).__capture; });
}

test.describe('tcpdump : VRRP, HSRP et PIM en octets réels', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('un hôte derrière un concentrateur lit les annonces VRRP, HSRP et les Hello PIM d un routeur Cisco', async ({ page }) => {
    test.slow();
    const host = await addDevice(page, 'linux-pc', 120, 260);
    const hub = await addDevice(page, 'hub', 360, 260);
    const router = await addDevice(page, 'router-cisco', 600, 260);
    await cable(page, host, 0, hub, 0);
    await cable(page, router, 0, hub, 1);
    await configure(page, host, ['sudo ifconfig eth0 10.9.0.2 netmask 255.255.255.0']);
    await configure(page, router, ['enable', 'configure terminal', 'no cdp run', 'interface GigabitEthernet0/0', 'ip address 10.9.0.1 255.255.255.0', 'no shutdown', 'end']);

    await captureWhile(page, host, '/tmp/vrrp.cap', 3, router, ['configure terminal', 'interface GigabitEthernet0/0', 'vrrp 1 ip 10.9.0.254', 'vrrp 1 priority 120', 'end']);
    await captureWhile(page, host, '/tmp/hsrp.cap', 3, router, ['configure terminal', 'interface GigabitEthernet0/0', 'standby 1 ip 10.9.0.253', 'standby 1 priority 110', 'end']);
    await captureWhile(page, host, '/tmp/pim.cap', 2, router, ['configure terminal', 'interface GigabitEthernet0/0', 'ip pim sparse-mode', 'end']);

    await openTerminal(page, host);
    const vrrp = await output(page, 'tcpdump -nn -v -r /tmp/vrrp.cap', 1500);
    expect(vrrp).toContain('proto VRRP (112)');
    expect(vrrp).toContain('10.9.0.1 > 224.0.0.18: VRRPv2, Advertisement, vrid 1');
    expect(vrrp).toContain('addrs: 10.9.0.254');
    const hsrp = await output(page, 'tcpdump -nn -v -r /tmp/hsrp.cap', 1500);
    expect(hsrp).toContain('10.9.0.1.1985 > 224.0.0.2.1985');
    expect(hsrp).toContain('HSRPv0-hello 20: state=');
    expect(hsrp).toContain('group=1 addr=10.9.0.253');
    expect(hsrp).toContain('auth="cisco"');
    const pim = await output(page, 'tcpdump -nn -v -r /tmp/pim.cap', 1500);
    expect(pim).toContain('proto PIM (103)');
    expect(pim).toContain('PIMv2, length 34');
    expect(pim).toContain('Hello, cksum');
    expect(pim).toContain('(correct)');
    expect(pim).toContain('Hold Time Option (1), length 2, Value: 1m45s');
  });
});
