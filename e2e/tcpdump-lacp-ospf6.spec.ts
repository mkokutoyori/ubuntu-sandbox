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

async function interfaceName(page: Page, id: string, index: number): Promise<string> {
  return page.evaluate(({ id, index }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { getDevices(): Array<{ id: string; interfaces: Array<{ name: string }> }> } };
    return store.getState().getDevices().find((d) => d.id === id)!.interfaces[index].name;
  }, { id, index });
}

async function captureAround(page: Page, host: string, file: string, count: number, action: () => Promise<void>): Promise<void> {
  await page.evaluate(({ id, file, count }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { deviceInstances: Map<string, Record<string, unknown>> } };
    const device = store.getState().deviceInstances.get(id) as Record<string, unknown>;
    const execute = device.executeCommand as (command: string) => Promise<string> | string;
    (window as Record<string, unknown>).__capture = Promise.resolve(execute.call(device, `sudo tcpdump -w ${file} -c ${count}`));
  }, { id: host, file, count });
  await page.waitForTimeout(300);
  await action();
  await page.evaluate(async () => { await (window as Record<string, unknown>).__capture; });
}

test.describe('tcpdump : LACP et OSPFv3 en octets réels', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('un hôte derrière un concentrateur lit les LACPDU de deux commutateurs Cisco', async ({ page }) => {
    test.slow();
    const host = await addDevice(page, 'linux-pc', 120, 260);
    const hub = await addDevice(page, 'hub', 360, 260);
    const first = await addDevice(page, 'switch-cisco', 600, 160);
    const second = await addDevice(page, 'switch-cisco', 600, 360);
    await cable(page, host, 0, hub, 0);
    await cable(page, first, 0, hub, 1);
    await cable(page, second, 0, hub, 2);
    const port = await interfaceName(page, first, 0);
    const peerPort = await interfaceName(page, second, 0);
    await captureAround(page, host, '/tmp/lacp.cap', 4, async () => {
      await configure(page, second, ['enable', 'configure terminal', `interface ${peerPort}`, 'channel-group 1 mode active', 'end']);
      await configure(page, first, ['enable', 'configure terminal', `interface ${port}`, 'channel-group 1 mode active', 'end']);
    });
    await openTerminal(page, host);
    const lacp = await output(page, 'tcpdump -e -v -r /tmp/lacp.cap', 1500);
    expect(lacp).toContain('ethertype Slow Protocols (0x8809), length 124: LACPv1, length 110');
    expect(lacp).toContain('Actor Information TLV (0x01), length 20');
    expect(lacp).toContain('Partner Information TLV (0x02), length 20');
    expect(lacp).toContain('State Flags [Activity, Aggregation');
  });

  test('un hôte derrière un concentrateur lit le Hello OSPFv3 de deux routeurs Cisco', async ({ page }) => {
    test.slow();
    const host = await addDevice(page, 'linux-pc', 120, 260);
    const hub = await addDevice(page, 'hub', 360, 260);
    const first = await addDevice(page, 'router-cisco', 600, 160);
    const second = await addDevice(page, 'router-cisco', 600, 360);
    await cable(page, host, 0, hub, 0);
    for (const [router, id, address] of [[first, '1.1.1.1', '2001:db8:12::1'], [second, '1.1.1.2', '2001:db8:12::2']] as const) {
      await configure(page, router, [
        'enable', 'configure terminal', 'ipv6 unicast-routing', 'interface GigabitEthernet0/0', `ipv6 address ${address}/64`, 'no shutdown', 'exit',
        'ipv6 router ospf 1', `router-id ${id}`, 'exit', 'interface GigabitEthernet0/0', 'ipv6 ospf 1 area 0', 'end',
      ]);
    }
    await captureAround(page, host, '/tmp/ospf6.cap', 3, async () => {
      await cable(page, first, 0, hub, 1);
      await cable(page, second, 0, hub, 2);
      await configure(page, first, ['show ipv6 ospf neighbor']);
    });
    await openTerminal(page, host);
    const ospf = await output(page, 'tcpdump -n -vv -r /tmp/ospf6.cap', 1500);
    expect(ospf).toContain('next-header OSPF (89)');
    expect(ospf).toMatch(/> ff02::5: OSPFv3, Hello, length (36|40)/);
    expect(ospf).toContain('Options [V6, External, Router]');
    expect(ospf).toContain('Hello Timer 10s, Dead Timer 40s');
  });
});
