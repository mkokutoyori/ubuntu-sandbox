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

test.describe('tcpdump : BGP et LDP en octets réels', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('un hôte derrière un concentrateur lit les sessions BGP et LDP de deux routeurs Cisco', async ({ page }) => {
    test.slow();
    const host = await addDevice(page, 'linux-pc', 120, 260);
    const hub = await addDevice(page, 'hub', 360, 260);
    const first = await addDevice(page, 'router-cisco', 600, 160);
    const second = await addDevice(page, 'router-cisco', 600, 360);
    await cable(page, host, 0, hub, 0);
    await cable(page, first, 0, hub, 1);
    await cable(page, second, 0, hub, 2);
    await configure(page, host, ['sudo ifconfig eth0 10.9.0.9 netmask 255.255.255.0']);
    await configure(page, first, ['enable', 'configure terminal', 'no cdp run', 'interface GigabitEthernet0/0', 'ip address 10.9.0.1 255.255.255.0', 'no shutdown', 'end']);
    await configure(page, second, ['enable', 'configure terminal', 'no cdp run', 'interface GigabitEthernet0/0', 'ip address 10.9.0.2 255.255.255.0', 'no shutdown', 'end']);

    await configure(page, second, ['configure terminal', 'router bgp 65002', 'bgp router-id 2.2.2.2', 'neighbor 10.9.0.1 remote-as 65001', 'end']);
    await captureWhile(page, host, '/tmp/bgp.cap', 8, first, [
      'configure terminal', 'router bgp 65001', 'bgp router-id 1.1.1.1', 'neighbor 10.9.0.2 remote-as 65002', 'end',
    ]);

    await captureWhile(page, host, '/tmp/ldp.cap', 6, first, [
      'configure terminal', 'interface Loopback0', 'ip address 1.1.1.1 255.255.255.255', 'exit', 'interface GigabitEthernet0/0', 'mpls ip', 'end',
    ]);

    await openTerminal(page, host);
    const bgp = await output(page, 'tcpdump -nn -v -r /tmp/bgp.cap', 1500);
    expect(bgp).toContain('.179: ');
    expect(bgp).toMatch(/Open Message \(1\), length: \d+/);
    expect(bgp).toContain('32-Bit AS Number (65), length: 4');
    const ldp = await output(page, 'tcpdump -nn -v -r /tmp/ldp.cap', 1500);
    expect(ldp).toContain('.646: ');
    expect(ldp).toContain('LDP, Label-Space-ID: 1.1.1.1:0');
    expect(ldp).toContain('Hello Message (0x0100)');
    expect(ldp).toContain('IPv4 Transport Address TLV (0x0401)');
  });
});
