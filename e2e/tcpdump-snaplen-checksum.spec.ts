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

async function captureTwiceAround(page: Page, host: string, commandA: string, commandB: string, action: () => Promise<void>): Promise<void> {
  await page.evaluate(({ id, commandA, commandB }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { deviceInstances: Map<string, Record<string, unknown>> } };
    const device = store.getState().deviceInstances.get(id) as Record<string, unknown>;
    const execute = device.executeCommand as (command: string) => Promise<string> | string;
    (window as Record<string, unknown>).__captures = Promise.all([commandA, commandB].map((command) => Promise.resolve(execute.call(device, command))));
  }, { id: host, commandA, commandB });
  await page.waitForTimeout(300);
  await action();
  await page.evaluate(async () => { await (window as Record<string, unknown>).__captures; });
}

test.describe('tcpdump : somme de contrôle d\'un segment coupé par la longueur de capture', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('une session BGP lue avec -v porte sa somme TCP entière et n\'en porte pas une fois coupée à 60 octets', async ({ page }) => {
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
    await captureTwiceAround(page, host, 'sudo tcpdump -w /tmp/whole.cap -c 8', 'sudo tcpdump -s 60 -w /tmp/cut.cap -c 8', async () => {
      await configure(page, first, ['configure terminal', 'router bgp 65001', 'bgp router-id 1.1.1.1', 'neighbor 10.9.0.2 remote-as 65002', 'end']);
    });
    await openTerminal(page, host);
    const whole = await output(page, 'tcpdump -nn -v -r /tmp/whole.cap', 1500);
    expect(whole).toContain('.179: Flags [');
    expect(whole).toMatch(/cksum 0x[0-9a-f]{4} \(correct\)/);
    const cut = await output(page, 'tcpdump -nn -v -r /tmp/cut.cap', 1500);
    expect(cut).toContain('.179: Flags [');
    expect(cut).not.toContain('cksum');
  });

  test('une capture vivante coupée à 40 octets s\'arrête dans l\'en-tête ICMP et le dit comme tcpdump', async ({ page }) => {
    test.slow();
    const host = await addDevice(page, 'linux-pc', 120, 260);
    const hub = await addDevice(page, 'hub', 360, 260);
    const router = await addDevice(page, 'router-cisco', 600, 260);
    await cable(page, host, 0, hub, 0);
    await cable(page, router, 0, hub, 1);
    await configure(page, host, ['sudo ifconfig eth0 10.9.0.9 netmask 255.255.255.0']);
    await configure(page, router, ['enable', 'configure terminal', 'no cdp run', 'interface GigabitEthernet0/0', 'ip address 10.9.0.1 255.255.255.0', 'no shutdown', 'end']);
    await captureTwiceAround(page, host, 'sudo tcpdump -s 40 -w /tmp/short.cap -c 4', 'sudo tcpdump -w /tmp/full.cap -c 4', async () => {
      await configure(page, router, ['ping 10.9.0.9']);
    });
    await openTerminal(page, host);
    const full = await output(page, 'tcpdump -nn -r /tmp/full.cap', 1500);
    expect(full).toMatch(/IP 10\.9\.0\.1 > 10\.9\.0\.9: ICMP echo request, id \d+, seq \d+, length \d+/);
    const short = await output(page, 'tcpdump -nn -r /tmp/short.cap', 1500);
    expect(short).toMatch(/IP 10\.9\.0\.1 > 10\.9\.0\.9:  \[\|icmp\]/);
    expect(short).not.toContain('echo request');
  });
});
