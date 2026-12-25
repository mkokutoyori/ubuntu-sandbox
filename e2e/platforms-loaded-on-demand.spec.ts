/*
 * What a visitor loads: the lazy mode of the application (no preloading by the automation), a real browser, the modules asked over the network.
 * A Linux server and its terminal ask neither for Oracle, nor for Windows, nor for the network operating systems; `sqlplus` typed at the prompt then
 * brings Oracle and answers; the terminal of a router brings no Linux.
 */
import { test, expect, type Page } from '@playwright/test';
import { LAZY_PLATFORMS_FLAG } from '../src/lazyPlatforms';
import { openTerminal, typeCmd, waitForStore } from './helpers/terminalLab';

test.setTimeout(180_000);

const ORACLE = '/src/adapters/oracle/oracleEngine';
const WINDOWS = '/src/network/devices/WindowsPC';
const LINUX = '/src/network/devices/LinuxMachine';
const NETWORK_OS = ['/src/network/devices/Router.ts', '/src/network/devices/Switch.ts', '/src/network/devices/firewall/Firewall'];

function modulesAsked(page: Page): (fragment: string) => string[] {
  const paths: string[] = [];
  page.on('request', (request) => { if (request.resourceType() === 'script') paths.push(new URL(request.url()).pathname); });
  return (fragment) => paths.filter((path) => path.includes(fragment));
}

async function place(page: Page, type: string): Promise<string> {
  await page.addInitScript((flag) => window.localStorage.setItem(flag, '1'), LAZY_PLATFORMS_FLAG);
  await page.goto('/');
  await waitForStore(page);
  return page.evaluate(async (wanted) => {
    const store = (window as unknown as { __networkStore: { getState(): { addDeviceAsync(type: string, x: number, y: number): Promise<{ id: string }> } } }).__networkStore;
    return (await store.getState().addDeviceAsync(wanted, 300, 300)).id;
  }, type);
}

const terminal = (page: Page) => page.locator('[data-testid="terminal-modal"]');

test('a Linux server loads Oracle when sqlplus is typed, not before', async ({ page }) => {
  const asked = modulesAsked(page);
  const id = await place(page, 'linux-server');
  await openTerminal(page, id);
  await typeCmd(page, 'uname -s');
  await expect(terminal(page)).toContainText('Linux');
  for (const other of [ORACLE, WINDOWS, ...NETWORK_OS]) expect(asked(other)).toEqual([]);

  await typeCmd(page, 'sqlplus / as sysdba');
  await expect(terminal(page)).toContainText('SQL>', { timeout: 90_000 });
  expect(asked(ORACLE)).not.toEqual([]);
  await typeCmd(page, 'select 6*7 from dual;');
  await expect(terminal(page)).toContainText('42');
});

test('the terminal of a Cisco router loads no Linux', async ({ page }) => {
  const asked = modulesAsked(page);
  const id = await place(page, 'router-cisco');
  await openTerminal(page, id);
  expect(asked('/src/terminal/sessions/CiscoTerminalSession')).not.toEqual([]);
  for (const other of [ORACLE, WINDOWS, LINUX]) expect(asked(other)).toEqual([]);
});
