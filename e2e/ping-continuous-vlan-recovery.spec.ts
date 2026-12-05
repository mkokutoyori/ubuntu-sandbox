import { test, expect, type Page } from '@playwright/test';
import { openTerminal, typeIn, waitForStore } from './helpers/natLab';

interface VlanLab { sw: string; win: string; target: string; router: string; ports: string[] }

async function buildVlanLab(page: Page): Promise<VlanLab> {
  return page.evaluate(async () => {
    type Device = Record<string, unknown>;
    type StoreState = {
      addDevice(type: string, x: number, y: number): { id: string };
      deviceInstances: Map<string, Device>;
      addConnection(srcId: string, srcIf: string, dstId: string, dstIf: string, t?: string): unknown;
    };
    const store = (window as Record<string, unknown>).__networkStore as { getState(): StoreState };
    const add = (type: string, x: number, y: number): { id: string; device: Device } => {
      const dto = store.getState().addDevice(type, x, y);
      return { id: dto.id, device: store.getState().deviceInstances.get(dto.id) as Device };
    };
    const ports = (d: Device): string[] => (d.getPortNames as () => string[])();
    const run = async (d: Device, lines: string[]): Promise<void> => {
      for (const line of lines) await Promise.resolve((d.executeCommand as (c: string) => Promise<string>).call(d, line));
    };
    const sw = add('switch-cisco', 450, 300);
    const target = add('linux-pc', 150, 150);
    const win = add('windows-pc', 150, 450);
    const router = add('router-cisco', 800, 300);
    const swPorts = ports(sw.device);
    store.getState().addConnection(target.id, ports(target.device)[0], sw.id, swPorts[0], 'ethernet');
    store.getState().addConnection(win.id, ports(win.device)[0], sw.id, swPorts[1], 'ethernet');
    store.getState().addConnection(router.id, 'GigabitEthernet0/0', sw.id, swPorts[2], 'ethernet');
    await run(sw.device, ['enable', 'configure terminal', 'vlan 10', 'exit', 'vlan 20', 'exit',
      `interface ${swPorts[0]}`, 'switchport mode access', 'switchport access vlan 10', 'exit',
      `interface ${swPorts[1]}`, 'switchport mode access', 'switchport access vlan 20', 'exit',
      `interface ${swPorts[2]}`, 'switchport mode access', 'switchport access vlan 20', 'end', 'disable']);
    await run(target.device, [`sudo ip addr add 10.0.0.1/24 dev ${ports(target.device)[0]}`]);
    await run(win.device, ['netsh interface ip set address "Ethernet0" static 10.0.0.2 255.255.255.0']);
    await run(router.device, ['enable', 'configure terminal', 'interface GigabitEthernet0/0',
      'ip address 10.0.0.3 255.255.255.0', 'no shutdown', 'end']);
    return { sw: sw.id, win: win.id, target: target.id, router: router.id, ports: swPorts.slice(0, 3) };
  });
}

function terminal(page: Page, id: string) {
  return page.locator(`[data-testid="terminal-modal"][data-device-id="${id}"]`);
}

async function moveIntoVlan10(page: Page, lab: VlanLab, port: string): Promise<void> {
  await openTerminal(page, lab.sw);
  for (const command of ['enable', 'configure terminal', `interface ${port}`, 'switchport access vlan 10', 'end']) {
    await typeIn(page, lab.sw, command);
    await page.waitForTimeout(250);
  }
  await expect(terminal(page, lab.sw).getByText('switchport access vlan 10')).toBeVisible();
}

test.describe('Un ping continu reprend dès que le switch met le port dans le bon VLAN', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/', { timeout: 60_000 });
    await waitForStore(page);
  });

  test('Windows : ping -t échoue dans le mauvais VLAN puis reçoit les réponses sans être relancé', async ({ page }) => {
    const lab = await buildVlanLab(page);
    await openTerminal(page, lab.win);
    await typeIn(page, lab.win, 'ping -t 10.0.0.1');
    await expect(terminal(page, lab.win).getByText('Destination host unreachable.').nth(1)).toBeVisible({ timeout: 30_000 });
    await expect(terminal(page, lab.win).getByText(/Reply from 10\.0\.0\.1: bytes=32/)).toHaveCount(0);

    await moveIntoVlan10(page, lab, lab.ports[1]);

    await expect(terminal(page, lab.win).getByText(/Reply from 10\.0\.0\.1: bytes=32/).nth(1)).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: 'e2e/__shots__/ping-t-vlan-recovery-windows.png' });
    await terminal(page, lab.win).locator('input[name="terminalStreamCapture"]').focus();
    await page.keyboard.press('Control+c');
    await expect(terminal(page, lab.win).getByText(/Ping statistics for 10\.0\.0\.1/)).toBeVisible({ timeout: 10_000 });
  });

  test('Cisco IOS : ping ... repeat affiche des points puis des ! une fois le port déplacé', async ({ page }) => {
    const lab = await buildVlanLab(page);
    await openTerminal(page, lab.router);
    await typeIn(page, lab.router, 'ping 10.0.0.1 repeat 12');
    await expect(terminal(page, lab.router).getByText(/^\.\.+/)).toBeVisible({ timeout: 30_000 });

    await moveIntoVlan10(page, lab, lab.ports[2]);

    const verdict = terminal(page, lab.router).getByText(/Success rate is \d+ percent \(\d+\/12\)/);
    await expect(verdict).toBeVisible({ timeout: 60_000 });
    const text = await verdict.innerText();
    const received = Number(/\((\d+)\/12\)/.exec(text)![1]);
    expect(received).toBeGreaterThan(0);
    expect(received).toBeLessThan(12);
    await expect(terminal(page, lab.router).getByText(/^\.+!+$/)).toBeVisible();
    await page.screenshot({ path: 'e2e/__shots__/ping-repeat-vlan-recovery-cisco.png' });
  });
});
