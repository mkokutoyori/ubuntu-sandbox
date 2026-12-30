/**
 * Save and Open in the browser with a topology larger than localStorage accepts.
 *
 * Measured with tutoriels/securiser-windows-server-de-zero-a-heros/labs/34-fin-de-la-partie-8.json (7.4 MB of text): Save
 * answered "Save failed ... exceeded the quota", and the reader of the book could keep the lab only through Export. The text
 * now goes to IndexedDB and localStorage keeps the line of the list.
 *
 * Discrimination (sources of the parent commit): the test falls at the first Save.
 */
import { test, expect, type Page } from '@playwright/test';

const LARGE_LAB = 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/34-fin-de-la-partie-8.json';
const MACHINES = 9;
const NAME = 'grand laboratoire';
const COPY = 'copie';

interface Canvas {
  clearAll(): void;
  addDevice(type: string, x: number, y: number): unknown;
}

const machines = (page: Page) => page.locator('[data-device-id]');

async function save(page: Page, name: string, replaces: boolean): Promise<void> {
  await page.locator('button[title="Save"]').click();
  const dialog = page.getByRole('dialog', { name: 'Save topology' });
  await dialog.getByPlaceholder('Topology name').fill(name);
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  if (replaces) await page.getByRole('alertdialog').getByRole('button', { name: 'Overwrite', exact: true }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(page.getByText('Save failed')).toHaveCount(0);
}

async function openSaved(page: Page, replaces: boolean): Promise<void> {
  await page.locator('button[title="Open"]').click();
  await page.getByRole('dialog', { name: 'Open topology' }).getByText(NAME).click();
  if (replaces) await page.getByRole('alertdialog').getByRole('button', { name: 'Replace', exact: true }).click();
}

const keptApart = (page: Page): Promise<string[]> => page.evaluate(() => new Promise<string[]>((resolve, reject) => {
  const opening = indexedDB.open('ubuntu-sandbox');
  opening.onerror = () => reject(opening.error);
  opening.onsuccess = () => {
    const names = opening.result.transaction('topologies').objectStore('topologies').getAllKeys();
    names.onsuccess = () => { opening.result.close(); resolve(names.result as string[]); };
  };
}));

test('a topology of several megabytes is saved, opened by another page, deleted and replaced by a small one', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/');
  await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>).__networkStore);
  const chooser = page.waitForEvent('filechooser');
  await page.locator('button[title="Import"]').click();
  await (await chooser).setFiles(LARGE_LAB);
  await expect(machines(page)).toHaveCount(MACHINES, { timeout: 60_000 });
  await save(page, NAME, false);
  await expect.poll(() => keptApart(page)).toEqual([NAME]);

  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>).__networkStore);
  await openSaved(page, false);
  await expect(machines(page)).toHaveCount(MACHINES, { timeout: 60_000 });
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await save(page, COPY, false);
  await expect.poll(() => keptApart(page)).toEqual([COPY, NAME]);
  await page.locator('button[title="Open"]').click();
  const saved = page.getByRole('dialog', { name: 'Open topology' });
  await saved.getByRole('button', { name: `Delete ${COPY}`, exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(saved).toBeVisible();
  await expect(saved.getByText(COPY)).toHaveCount(0);
  await expect.poll(() => keptApart(page)).toEqual([NAME]);
  await page.keyboard.press('Escape');
  await expect(saved).toBeHidden();

  await page.evaluate(() => {
    const store = (window as unknown as { __networkStore: { getState(): Canvas } }).__networkStore;
    store.getState().clearAll();
    store.getState().addDevice('linux-pc', 100, 100);
  });
  await expect(machines(page)).toHaveCount(1);
  await save(page, NAME, true);
  await expect.poll(() => keptApart(page)).toEqual([]);
  await expect(page.getByRole('dialog', { name: 'Save topology' })).toBeHidden();
  await openSaved(page, true);
  await expect(machines(page)).toHaveCount(1);
});
