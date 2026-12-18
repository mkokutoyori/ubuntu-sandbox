import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';

type Device = { getName(): string; executeCommand(command: string): Promise<string> };
type StoreHandle = { getState: () => { deviceInstances: Map<string, Device>; connections: unknown[] } };
type Link = { sourceDeviceId: string; sourceInterfaceId: string; targetDeviceId: string; targetInterfaceId: string };
type LabFile = { devices: Array<{ id: string; name: string }>; connections: Link[] };

export interface OpenedLab {
  readonly deviceNames: readonly string[];
  readonly missingCables: readonly string[];
  readonly cables: number;
  readonly expectedCables: number;
  readonly pageErrors: readonly string[];
}

export async function openLabThroughImportButton(page: Page, file: string): Promise<OpenedLab> {
  const lab = JSON.parse(readFileSync(file, 'utf8')) as LabFile;
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.goto('/');
  await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>).__networkStore, undefined, { timeout: 30_000 });
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /import/i }).first().click();
  (await chooser).setFiles(file);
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
  return {
    deviceNames: lab.devices.map((device) => device.name),
    missingCables: wanted.filter((link) => !present.includes(link)),
    cables: present.length,
    expectedCables: wanted.length,
    pageErrors,
  };
}

export async function runOnLabDevice(page: Page, device: string, command: string): Promise<string> {
  return page.evaluate(async (probe) => {
    const state = (window as unknown as { __networkStore: StoreHandle }).__networkStore.getState();
    const target = [...state.deviceInstances.values()].find((candidate) => candidate.getName() === probe.device)!;
    return target.executeCommand(probe.command);
  }, { device, command });
}
