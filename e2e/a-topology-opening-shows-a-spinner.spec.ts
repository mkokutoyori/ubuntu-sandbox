/**
 * What the page shows while a topology is imported or opened.
 *
 * The machines were drawn dimmed at once, then nothing moved until they were built: 1,4 s for a lab of nine machines on a quiet
 * computer, 3 s on a busy one, with a frozen page. A notice with a turning wheel now stands from the choice of the file (or of the
 * saved topology) to the end. The page is busy meanwhile, so the wheel has to be turned by the compositor of the browser: the test
 * films the page and measures how long the picture stands still.
 *
 * Discrimination (sources of c30562856): the four tests fall there, no notice is ever shown. The messages of a file or of an
 * entry that cannot be read were already right.
 */
import { createHash } from 'node:crypto';
import { test, expect, type CDPSession, type Page } from '@playwright/test';

const LARGE_LAB = 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/34-fin-de-la-partie-8.json';
const MACHINES = 9;
const MAX_ANSWER_MS = 200;
const MAX_STILL_MS = 500;
const NOTICE = 'Opening the topology';

interface Watched { asked: number; shown?: number; hidden?: number }

const machines = (page: Page) => page.locator('[data-device-id]');

async function openPage(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!(window as unknown as Record<string, unknown>).__networkStore, null, { timeout: 60_000 });
}

async function watchNotice(page: Page, asks: 'change' | 'click'): Promise<void> {
  await page.evaluate(([notice, event]) => {
    const watched: { asked?: number; shown?: number; hidden?: number } = {};
    (window as unknown as { __watched: typeof watched }).__watched = watched;
    const ask = (): void => { watched.asked = Date.now(); };
    if (event === 'click') addEventListener('click', ask, true);
    const choose = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function (this: HTMLInputElement) {
      this.addEventListener('change', ask, true);
      choose.call(this);
    };
    new MutationObserver(() => {
      const shown = [...document.querySelectorAll('[role="status"]')].some((status) => status.textContent?.includes(notice));
      if (shown) watched.shown ??= Date.now();
      else if (watched.shown !== undefined) watched.hidden ??= Date.now();
    }).observe(document.body, { childList: true, subtree: true });
  }, [NOTICE, asks] as const);
}

async function noticeSeen(page: Page): Promise<Required<Watched>> {
  await page.waitForFunction(() => (window as unknown as { __watched: Watched }).__watched.hidden !== undefined, null, { timeout: 60_000 });
  return page.evaluate(() => (window as unknown as { __watched: Required<Watched> }).__watched);
}

async function chooseFile(page: Page, file: string | { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.locator('button[title="Import"]').click();
  await (await chooser).setFiles(file);
}

async function film(session: CDPSession): Promise<() => Promise<readonly number[]>> {
  const changes: number[] = [];
  let last = '';
  session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const picture = createHash('md5').update(data).digest('hex');
    if (picture !== last) changes.push((metadata.timestamp ?? 0) * 1000);
    last = picture;
    void session.send('Page.screencastFrameAck', { sessionId }).catch(() => undefined);
  });
  await session.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  return async () => {
    await session.send('Page.stopScreencast');
    return changes.sort((one, other) => one - other);
  };
}

function longestStill(changes: readonly number[], from: number, to: number): number {
  const moments = [from, ...changes.filter((at) => at > from && at < to), to];
  return Math.max(...moments.slice(1).map((at, index) => at - moments[index]));
}

test.describe('a topology that opens', () => {
  test('turns a wheel from the choice of the file to the last machine', async ({ page }) => {
    test.setTimeout(120_000);
    await openPage(page);
    await watchNotice(page, 'change');
    const developed = await film(await page.context().newCDPSession(page));
    await chooseFile(page, LARGE_LAB);
    const { asked, shown, hidden } = await noticeSeen(page);
    const changes = await developed();

    expect(shown - asked).toBeLessThan(MAX_ANSWER_MS);
    expect(longestStill(changes, shown, hidden)).toBeLessThan(MAX_STILL_MS);
    await expect(machines(page)).toHaveCount(MACHINES);
    await expect(page.locator('[data-arriving-device]')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('turns it too when it comes from the browser', async ({ page }) => {
    await openPage(page);
    await page.getByRole('button', { name: /^Add Linux PC to canvas/ }).click();
    await expect(machines(page)).toHaveCount(1);
    await page.locator('button[title="Save"]').click();
    const saving = page.getByRole('dialog', { name: 'Save topology' });
    await saving.getByPlaceholder('Topology name').fill('un poste');
    await saving.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(saving).toBeHidden({ timeout: 20_000 });
    await openPage(page);
    await page.locator('button[title="Open"]').click();
    await watchNotice(page, 'click');
    await page.getByRole('dialog', { name: 'Open topology' }).getByText('un poste').click();
    const { asked, shown } = await noticeSeen(page);

    expect(shown - asked).toBeLessThan(MAX_ANSWER_MS);
    await expect(machines(page)).toHaveCount(1);
  });

  test('takes the wheel away when the file is not a topology', async ({ page }) => {
    await openPage(page);
    await watchNotice(page, 'change');
    await chooseFile(page, { name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('bonjour') });
    await noticeSeen(page);

    await expect(page.getByText('Import failed')).toBeVisible();
    await expect(page.getByText('Invalid JSON file')).toBeVisible();
    await expect(page.getByText(NOTICE)).toHaveCount(0);
  });

  test('takes the wheel away when the saved topology cannot be read', async ({ page }) => {
    await openPage(page);
    await page.evaluate(() => {
      const summary = { savedAt: new Date().toISOString(), deviceCount: 1, connectionCount: 0, deviceTypes: ['linux-pc'] };
      localStorage.setItem('ubuntu-sandbox:topology:illisible', JSON.stringify({ summary, gzip: 'AAAA' }));
    });
    await page.locator('button[title="Open"]').click();
    await watchNotice(page, 'click');
    await page.getByRole('dialog', { name: 'Open topology' }).getByText('illisible').click();
    await noticeSeen(page);

    await expect(page.getByText('Open failed')).toBeVisible();
    await expect(page.getByText('Could not read this topology from storage')).toBeVisible();
    await expect(page.getByText(NOTICE)).toHaveCount(0);
  });
});
