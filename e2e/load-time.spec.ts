/**
 * Load-time budget, measured in the browser.
 *
 * The first screen used to import the whole simulator (28 MB of source, 3 788
 * module requests in dev, one 16 MB chunk in production) and its stylesheet
 * went through a Tailwind scan of every source file (26 s on a cold dev
 * server). This spec drives the real UI with the platform-lazy mode switched
 * on (`ubuntu-sandbox.lazyPlatforms`) and proves three things:
 *
 *   - the first screen reaches the palette without requesting any simulation
 *     module (device platforms, Oracle, PowerShell, bash, terminal sessions);
 *   - each heavy piece arrives on demand, at the gesture that needs it:
 *     a device platform on hover or click, the terminal on double-click, the
 *     topology serializer on Save;
 *   - an automated browser that does NOT ask for lazy mode still gets every
 *     platform before the store handle appears, which is what the other
 *     specs rely on to call `addDevice` synchronously.
 *
 * In the page as a visitor opens it nothing is lazy any more once the first
 * screen is up: every platform, every terminal and Oracle are prepared in the
 * background, because the first click paid for the whole load (3,4 s on a
 * processor four times slower at 20 Mb/s, 5,5 s on a cold dev server) after
 * that preparation had been taken away to save memory. The visitor's tests
 * demand that a click then asks for no script, draws the device at once, and
 * that the device and its terminal follow within a second (measured: 0,3 s and
 * 0,14 s), and that a saved topology is drawn at the click that opens it, its
 * machines following (measured: six machines in 2,5 s, nothing drawn before,
 * then drawn in 0,04 s and built in 0,7 to 1 s). An export says in the next
 * frame that it writes the file, and the file of a lab of nine machines that
 * carries 40 MB of logs follows (measured: 2,2 to 2,5 s with a frozen page,
 * then 1,0 to 1,2 s).
 *
 * The thresholds sit far above what was measured (158 requests, 1.5 s cold)
 * and far below what the monolithic entry cost (3 788 requests, 29 s), so
 * they catch a regression of the old shape without tracking machine noise.
 */
import { readFileSync } from 'node:fs';
import { test, expect, type Page, type Request } from '@playwright/test';
import { DEVICE_CATEGORIES } from '../src/network/core/deviceCatalog';
import { LAZY_PLATFORMS_FLAG } from '../src/lazyPlatforms';

const SIMULATION_PREFIXES = [
  '/src/network/devices/platforms/',
  '/src/network/devices/Linux',
  '/src/network/devices/Windows',
  '/src/network/devices/Cisco',
  '/src/network/devices/Huawei',
  '/src/network/devices/EndHost',
  '/src/network/ospf/',
  '/src/network/bgp/',
  '/src/network/tcp/',
  '/src/database/',
  '/src/powershell/',
  '/src/bash/',
  '/src/terminal/sessions/',
  '/src/terminal/commands/',
  '/src/store/topologySerializer',
  '/src/components/network/TerminalModal',
];

interface DeviceSnapshot { type: string; x: number; y: number }

interface StoreHandle {
  getState(): {
    getDevices(): DeviceSnapshot[];
    addDevice(type: string, x: number, y: number): unknown;
  };
}

const MAX_SCRIPT_REQUESTS_FIRST_SCREEN = 400;
const MAX_DRAWN_MS = 200;
const MAX_GESTURE_MS = 1_000;
const MAX_OPENING_MS = 3_000;
const MAX_EXPORT_MS = 5_000;
const LARGE_LAB = 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/34-fin-de-la-partie-8.json';
const MAX_FIRST_SCREEN_MS = 15_000;

async function lastRequestAnswered(page: Page, log: RequestLog): Promise<void> {
  let before = -1;
  await expect.poll(async () => {
    const asked = log.paths.length;
    const quiet = asked === before;
    before = asked;
    if (!quiet) await page.waitForTimeout(1_500);
    return quiet;
  }, { timeout: 60_000 }).toBe(true);
}

interface Gestures { drawn: number; built: number; terminal: number }

async function watchGestures(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen: Record<string, number> = {};
    (window as unknown as { __gestures: Record<string, number> }).__gestures = seen;
    const note = (name: string): void => { seen[name] ??= performance.now(); };
    addEventListener('click', () => note('click'), true);
    addEventListener('dblclick', () => note('dblclick'), true);
    new MutationObserver(() => {
      if (document.querySelector('[data-arriving-device], [data-device-id]')) note('drawn');
      if (document.querySelector('[data-device-id]')) note('built');
      if (document.querySelector('[data-testid="terminal-modal"] input')) note('terminal');
    }).observe(document.body, { childList: true, subtree: true });
  });
}

async function readGestures(page: Page): Promise<Gestures> {
  const seen = await page.evaluate(() => (window as unknown as { __gestures: Record<string, number> }).__gestures);
  return { drawn: seen.drawn - seen.click, built: seen.built - seen.click, terminal: seen.terminal - seen.dblclick };
}

interface RequestLog {
  readonly paths: string[];
  matching(fragment: string): string[];
}

function recordScriptRequests(page: Page): RequestLog {
  const paths: string[] = [];
  page.on('request', (request: Request) => {
    if (request.resourceType() !== 'script') return;
    paths.push(new URL(request.url()).pathname);
  });
  return {
    paths,
    matching: (fragment) => paths.filter((path) => path.includes(fragment)),
  };
}

async function enterLazyMode(page: Page, value: 'strict' | 'idle' = 'strict'): Promise<void> {
  await page.addInitScript(({ flag, stored }) => {
    try {
      window.localStorage.setItem(flag, stored);
    } catch {
      return;
    }
  }, { flag: LAZY_PLATFORMS_FLAG, stored: value === 'strict' ? '1' : 'idle' });
}

async function waitForStore(page: Page): Promise<void> {
  await page.waitForFunction(
    () => !!(window as unknown as Record<string, unknown>).__networkStore,
    null,
    { timeout: 20_000 },
  );
}

function addButton(page: Page, name: string) {
  return page.getByRole('button', { name: new RegExp(`^Add ${name} to canvas`) });
}

function simulationRequests(log: RequestLog): string[] {
  return log.paths.filter((path) => SIMULATION_PREFIXES.some((prefix) => path.includes(prefix)));
}

test.describe('lazy mode', () => {
  test.beforeEach(async ({ page }) => {
    await enterLazyMode(page);
  });

  test('the first screen is usable without requesting any simulation module', async ({ page }) => {
    test.setTimeout(60_000);
    const log = recordScriptRequests(page);
    const startedAt = Date.now();

    await page.goto('/');
    await expect(addButton(page, 'Linux PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);
    const elapsed = Date.now() - startedAt;

    expect(simulationRequests(log)).toEqual([]);
    expect(log.paths.length).toBeGreaterThan(20);
    expect(log.paths.length).toBeLessThan(MAX_SCRIPT_REQUESTS_FIRST_SCREEN);
    expect(elapsed).toBeLessThan(MAX_FIRST_SCREEN_MS);

    const devices = await page.evaluate(
      () => (window as unknown as { __networkStore: StoreHandle }).__networkStore.getState().getDevices().length,
    );
    expect(devices).toBe(0);
  });

  test('hovering a palette entry starts loading its platform, and only its platform', async ({ page }) => {
    test.setTimeout(60_000);
    const log = recordScriptRequests(page);
    await page.goto('/');
    await expect(addButton(page, 'Linux PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);
    expect(log.matching('/platforms/')).toEqual([]);

    const waitForPlatform = page.waitForRequest((request) => request.url().includes('/platforms/linuxPlatform'));
    await addButton(page, 'Linux PC').hover();
    await waitForPlatform;

    expect(log.matching('/platforms/linuxPlatform').length).toBeGreaterThan(0);
    expect(log.matching('/platforms/windowsPlatform')).toEqual([]);
    expect(log.matching('/platforms/ciscoPlatform')).toEqual([]);
    expect(log.matching('/platforms/huaweiPlatform')).toEqual([]);
  });

  test('clicking a palette entry whose platform is not loaded still adds the device', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await expect(addButton(page, 'Windows PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);

    await addButton(page, 'Windows PC').click();
    await expect(page.locator('[data-device-id]')).toHaveCount(1, { timeout: 60_000 });

    const added = await page.evaluate(() => {
      const store = (window as unknown as { __networkStore: StoreHandle }).__networkStore;
      return store.getState().getDevices().map((device) => device.type);
    });
    expect(added).toEqual(['windows-pc']);
  });

  test('adding through an unloaded platform is announced as an addition, not only as a selection', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await expect(addButton(page, 'Windows PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);

    await addButton(page, 'Windows PC').click();
    await expect(page.getByRole('status')).toContainText('added to canvas', { timeout: 60_000 });
  });

  test('two quick clicks on an unloaded platform give two devices on distinct positions', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await expect(addButton(page, 'Linux PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);

    const button = addButton(page, 'Linux PC');
    await button.click();
    await button.click();
    await expect(page.locator('[data-device-id]')).toHaveCount(2, { timeout: 60_000 });

    const positions = await page.evaluate(() =>
      (window as unknown as { __networkStore: StoreHandle }).__networkStore.getState().getDevices()
        .map((device) => ({ x: device.x, y: device.y })),
    );
    expect(positions).toHaveLength(2);
    expect(positions[0]).not.toEqual(positions[1]);
  });

  test('the terminal arrives at the double-click, not before', async ({ page }) => {
    test.setTimeout(90_000);
    const log = recordScriptRequests(page);
    await page.goto('/');
    await expect(addButton(page, 'Linux PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);

    await addButton(page, 'Linux PC').click();
    const device = page.locator('[data-device-id]').first();
    await expect(device).toBeVisible({ timeout: 60_000 });
    expect(log.matching('/components/network/TerminalModal')).toEqual([]);
    expect(log.matching('/terminal/sessions/TerminalManager')).toEqual([]);

    await device.dblclick();
    await expect(page.locator('[data-testid="terminal-modal"]')).toBeVisible({ timeout: 60_000 });
    expect(log.matching('/components/network/TerminalModal').length).toBeGreaterThan(0);
    expect(log.matching('/terminal/sessions/TerminalManager').length).toBeGreaterThan(0);

    const input = page.locator('[data-testid="terminal-modal"] input[type="text"]').last();
    await input.waitFor({ state: 'attached', timeout: 15_000 });
    await input.focus();
    await input.fill('echo load-time-ok');
    await input.press('Enter');
    await expect(page.locator('[data-testid="terminal-modal"]')).toContainText('load-time-ok', { timeout: 10_000 });
  });

  test('Save loads the topology serializer on demand and persists the device', async ({ page }) => {
    test.setTimeout(90_000);
    const log = recordScriptRequests(page);
    await page.goto('/');
    await expect(addButton(page, 'Linux PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);

    await addButton(page, 'Linux PC').click();
    await expect(page.locator('[data-device-id]')).toHaveCount(1, { timeout: 60_000 });
    expect(log.matching('/store/topologySerializer')).toEqual([]);

    const topologyName = `e2e-load-time-${Date.now()}`;
    await page.locator('button[title="Save"]').click();
    const saveDialog = page.getByRole('dialog');
    await expect(saveDialog).toBeVisible();
    await saveDialog.getByPlaceholder('Topology name').fill(topologyName);
    await saveDialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(saveDialog).toBeHidden({ timeout: 20_000 });

    expect(log.matching('/store/topologySerializer').length).toBeGreaterThan(0);
    const saved = await page.evaluate(
      (name) => JSON.parse(localStorage.getItem(`ubuntu-sandbox:topology:${name}`) ?? 'null'),
      topologyName,
    );
    expect(saved).not.toBeNull();
    expect(saved.devices).toHaveLength(1);
  });

  test('a saved topology reopens in a fresh page whose platforms are not loaded yet', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    await expect(addButton(page, 'Linux PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);
    await addButton(page, 'Linux PC').click();
    await addButton(page, 'Linux PC').click();
    await expect(page.locator('[data-device-id]')).toHaveCount(2, { timeout: 60_000 });

    const topologyName = `e2e-reopen-${Date.now()}`;
    await page.locator('button[title="Save"]').click();
    const saveDialog = page.getByRole('dialog');
    await saveDialog.getByPlaceholder('Topology name').fill(topologyName);
    await saveDialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(saveDialog).toBeHidden({ timeout: 20_000 });

    await page.reload();
    await expect(addButton(page, 'Linux PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
    await waitForStore(page);
    await expect(page.locator('[data-device-id]')).toHaveCount(0);

    await page.locator('button[title="Open"]').click();
    const openDialog = page.getByRole('dialog', { name: 'Open topology' });
    await expect(openDialog).toBeVisible();
    await openDialog.getByText(topologyName).click();
    await expect(page.locator('[data-device-id]')).toHaveCount(2, { timeout: 60_000 });
  });
});

async function openPreparedPage(page: Page): Promise<RequestLog> {
  const log = recordScriptRequests(page);
  await page.goto('/');
  await expect(addButton(page, 'Linux PC')).toBeVisible({ timeout: MAX_FIRST_SCREEN_MS });
  await expect.poll(() => log.matching('/adapters/oracle/oracleEngine').length, { timeout: 90_000 }).toBeGreaterThan(0);
  await lastRequestAnswered(page, log);
  return log;
}

test.describe('the page as a visitor opens it', () => {
  test('everything a first gesture needs is there before it, and the gestures answer at once', async ({ page }) => {
    test.setTimeout(120_000);
    await enterLazyMode(page, 'idle');
    const log = await openPreparedPage(page);
    for (const platform of ['linux', 'windows', 'cisco', 'huawei', 'generic', 'asa', 'fortigate']) {
      expect(log.matching(`/platforms/${platform}Platform`).length).toBeGreaterThan(0);
    }
    for (const session of ['Linux', 'Windows', 'Cisco', 'Huawei', 'Asa', 'Forti']) {
      expect(log.matching(`/terminal/sessions/${session}TerminalSession`).length).toBeGreaterThan(0);
    }
    const askedBefore = log.paths.length;

    await watchGestures(page);
    await addButton(page, 'Linux PC').click();
    const device = page.locator('[data-device-id]').first();
    await expect(device).toBeVisible();
    await device.dblclick();
    await expect(page.locator('[data-testid="terminal-modal"] input').first()).toBeAttached();

    const gestures = await readGestures(page);
    expect(log.paths.slice(askedBefore)).toEqual([]);
    expect(gestures.drawn).toBeLessThan(MAX_DRAWN_MS);
    expect(gestures.built).toBeLessThan(MAX_GESTURE_MS);
    expect(gestures.terminal).toBeLessThan(MAX_GESTURE_MS);
  });

  test('a saved topology is drawn at the click that opens it, and its machines follow', async ({ page }) => {
    test.setTimeout(180_000);
    await enterLazyMode(page, 'idle');
    await openPreparedPage(page);
    for (const count of [1, 2]) {
      await addButton(page, 'Linux PC').click();
      await expect(page.locator('[data-device-id]')).toHaveCount(count);
    }
    const topologyName = `e2e-opening-${Date.now()}`;
    await page.locator('button[title="Save"]').click();
    const saveDialog = page.getByRole('dialog');
    await saveDialog.getByPlaceholder('Topology name').fill(topologyName);
    await saveDialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(saveDialog).toBeHidden({ timeout: 20_000 });

    const log = await openPreparedPage(page);
    await expect(page.locator('[data-device-id]')).toHaveCount(0);
    const askedBefore = log.paths.length;
    await page.locator('button[title="Open"]').click();
    await watchGestures(page);
    await page.getByRole('dialog', { name: 'Open topology' }).getByText(topologyName).click();
    await expect(page.locator('[data-device-id]')).toHaveCount(2);
    await expect(page.locator('[data-arriving-device]')).toHaveCount(0);

    const gestures = await readGestures(page);
    expect(log.paths.slice(askedBefore)).toEqual([]);
    expect(gestures.drawn).toBeLessThan(MAX_DRAWN_MS);
    expect(gestures.built).toBeGreaterThan(gestures.drawn);
    expect(gestures.built).toBeLessThan(MAX_OPENING_MS);
  });

  test('an export says at once that it writes the file, which follows and opens again', async ({ page }) => {
    test.setTimeout(180_000);
    await enterLazyMode(page, 'idle');
    await openPreparedPage(page);
    const lab = JSON.parse(readFileSync(LARGE_LAB, 'utf8')) as { devices: unknown[] };
    const open = async (file: string | { name: string; mimeType: string; buffer: Buffer }, confirmed: boolean): Promise<void> => {
      const chooser = page.waitForEvent('filechooser');
      await page.locator('button[title="Import"]').click();
      if (confirmed) await page.getByRole('alertdialog').getByRole('button', { name: 'Replace', exact: true }).click();
      await (await chooser).setFiles(file);
      await expect(page.locator('[data-device-id]')).toHaveCount(lab.devices.length, { timeout: 60_000 });
      await expect(page.locator('[data-arriving-device]')).toHaveCount(0);
    };
    await open(LARGE_LAB, false);

    let helpers = 0;
    page.on('worker', () => { helpers++; });
    await page.locator('button[title="Export"]').click();
    const confirm = page.getByRole('alertdialog').getByRole('button', { name: 'Export', exact: true });
    await expect(confirm).toBeVisible();
    await page.evaluate(() => {
      const seen: { click?: number; notice?: number } = {};
      (window as unknown as { __export: typeof seen }).__export = seen;
      addEventListener('click', () => { seen.click ??= performance.now(); }, true);
      new MutationObserver(() => {
        if (document.body.textContent?.includes('Writing the topology')) seen.notice ??= performance.now();
      }).observe(document.body, { childList: true, subtree: true });
    });
    const downloading = page.waitForEvent('download');
    const clickedAt = Date.now();
    await confirm.click();
    const written = readFileSync(await (await downloading).path());
    const elapsed = Date.now() - clickedAt;
    const seen = await page.evaluate(() => (window as unknown as { __export: { click: number; notice: number } }).__export);

    expect(seen.notice - seen.click).toBeLessThan(MAX_DRAWN_MS);
    expect(elapsed).toBeLessThan(MAX_EXPORT_MS);
    expect(helpers).toBeGreaterThan(0);
    await expect(page.getByText('Writing the topology')).toHaveCount(0);
    await open({ name: 'again.json', mimeType: 'application/json', buffer: written }, true);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('automated browser without lazy mode', () => {
  test('every palette device can be added synchronously as soon as the store handle exists', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    await waitForStore(page);

    const types = DEVICE_CATEGORIES.flatMap((category) => category.devices.map((device) => device.type));
    expect(types.length).toBeGreaterThan(10);

    const created = await page.evaluate((deviceTypes) => {
      const store = (window as unknown as { __networkStore: StoreHandle }).__networkStore;
      return deviceTypes.map((type, index) => {
        store.getState().addDevice(type, 100 + index * 10, 100);
        return store.getState().getDevices().length;
      });
    }, types);
    expect(created).toEqual(types.map((_, index) => index + 1));
  });
});
