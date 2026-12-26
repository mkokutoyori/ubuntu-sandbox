import { test, expect, type CDPSession, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { join } from 'path';

test.setTimeout(240_000);

const LAB = join(process.cwd(), 'tutoriels/ipsec-de-zero-a-heros/labs/04-fin-partie-4.json');
const MACHINES = (JSON.parse(readFileSync(LAB, 'utf8')) as { devices: unknown[] }).devices.length;
const GROWTH_ALLOWED_MB = 15;
const MEGABYTE = 1024 * 1024;

type Store = { getState(): { deviceInstances: Map<string, unknown>; clearAll(): void } };

async function heapMegabytes(session: CDPSession): Promise<number> {
  for (let turn = 0; turn < 3; turn++) await session.send('HeapProfiler.collectGarbage');
  const { usedSize, backingStorageSize } = await session.send('Runtime.getHeapUsage') as { usedSize: number; backingStorageSize?: number };
  return (usedSize + (backingStorageSize ?? 0)) / MEGABYTE;
}

async function openLab(page: Page): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /import/i }).first().click();
  await (await chooser).setFiles(LAB);
  await page.waitForFunction((count) => (window as unknown as { __networkStore: Store }).__networkStore.getState().deviceInstances.size === count, MACHINES, { timeout: 120_000 });
  await page.waitForTimeout(1_000);
}

test('opening the same lab again does not add to the memory of the page, and clearing it gives the memory back', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>).__networkStore);
  const session = await page.context().newCDPSession(page);
  await session.send('HeapProfiler.enable');
  const opened: number[] = [];
  const cleared: number[] = [];
  for (let round = 0; round < 3; round++) {
    await openLab(page);
    opened.push(await heapMegabytes(session));
    await page.evaluate(() => (window as unknown as { __networkStore: Store }).__networkStore.getState().clearAll());
    await page.waitForTimeout(500);
    cleared.push(await heapMegabytes(session));
  }
  expect(opened[2] - opened[0]).toBeLessThan(GROWTH_ALLOWED_MB);
  expect(cleared[2] - cleared[0]).toBeLessThan(GROWTH_ALLOWED_MB);
  expect(opened[2] - cleared[2]).toBeGreaterThan(GROWTH_ALLOWED_MB);
});
