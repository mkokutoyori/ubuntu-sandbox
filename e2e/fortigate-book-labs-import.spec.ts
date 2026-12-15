import { test, expect } from '@playwright/test';
import { join } from 'path';
import { readdirSync, readFileSync } from 'fs';

test.use({ deviceScaleFactor: 1, viewport: { width: 1800, height: 1000 } });
test.setTimeout(240_000);

const LAB_DIR = join(process.cwd(), 'tutoriels/fortigate-de-zero-a-heros/labs');
const LAB_FILES = readdirSync(LAB_DIR).filter((name) => name.endsWith('.json')).sort();

type Device = { getName(): string; executeCommand(command: string): Promise<string> };
type StoreHandle = { getState: () => { deviceInstances: Map<string, Device>; connections: unknown[] } };
type Link = { sourceDeviceId: string; sourceInterfaceId: string; targetDeviceId: string; targetInterfaceId: string };
type LabFile = { devices: Array<{ id: string; name: string }>; connections: Link[] };

const CAMPUS_PING = { device: 'INTERNET', command: 'ping -c 2 198.51.100.1' };

for (const file of LAB_FILES) {
  test(`${file} opens through the Import button with no warning, every device and cable, and answers`, async ({ page }) => {
    const lab = JSON.parse(readFileSync(join(LAB_DIR, file), 'utf8')) as LabFile;
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await page.goto('/');
    await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>).__networkStore, undefined, { timeout: 30_000 });
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /import/i }).first().click();
    (await chooser).setFiles(join(LAB_DIR, file));
    await page.waitForFunction((count) => (window as unknown as { __networkStore: StoreHandle }).__networkStore.getState().deviceInstances.size === count,
      lab.devices.length, { timeout: 120_000 });
    await page.waitForTimeout(1500);
    await expect(page.getByText(/could not be replayed|was not restored|warning|avertissement|import failed|échec/i)).toHaveCount(0);

    const present = await page.evaluate(() => {
      const state = (window as unknown as { __networkStore: StoreHandle }).__networkStore.getState();
      const names = new Map([...state.deviceInstances.entries()].map(([id, device]) => [id, device.getName()]));
      return (state.connections as Link[]).map((link) => `${names.get(link.sourceDeviceId)}:${link.sourceInterfaceId}-${names.get(link.targetDeviceId)}:${link.targetInterfaceId}`);
    });
    const names = new Map(lab.devices.map((device) => [device.id, device.name]));
    const wanted = lab.connections.map((link) => `${names.get(link.sourceDeviceId)}:${link.sourceInterfaceId}-${names.get(link.targetDeviceId)}:${link.targetInterfaceId}`);
    expect(wanted.filter((link) => !present.includes(link))).toEqual([]);
    expect(present).toHaveLength(wanted.length);

    if (lab.devices.some((device) => device.name === CAMPUS_PING.device)) {
      const ping = await page.evaluate(async (probe) => {
        const state = (window as unknown as { __networkStore: StoreHandle }).__networkStore.getState();
        const device = [...state.deviceInstances.values()].find((candidate) => candidate.getName() === probe.device)!;
        return device.executeCommand(probe.command);
      }, CAMPUS_PING);
      expect(ping).toMatch(/(?<![0-9])0% packet loss/);
    }
    expect(pageErrors).toEqual([]);
  });
}
