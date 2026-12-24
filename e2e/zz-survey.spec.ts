import { appendFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

async function waitForStore(page: Page): Promise<void> {
  await page.waitForFunction(() => !!(window as Record<string, unknown>).__networkStore, { timeout: 15_000 });
}

async function addDevice(page: Page, type: string, x: number, y: number): Promise<string> {
  return page.evaluate(({ type, x, y }) => {
    const store = (window as Record<string, unknown>).__networkStore as { getState(): { addDevice(t: string, x: number, y: number): { id: string } } };
    return store.getState().addDevice(type, x, y).id;
  }, { type, x, y });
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

async function typeCmd(page: Page, command: string): Promise<void> {
  const input = page.locator('[data-testid="terminal-modal"] input[type="text"]').last();
  await input.click();
  await input.fill(command);
  await input.press('Enter');
  await page.waitForTimeout(700);
}

async function modalText(page: Page): Promise<string> {
  return (await page.locator('[data-testid="terminal-modal"]').innerText()).trim();
}


const PLANS: readonly [string, readonly string[]][] = [
  ['linux-pc', ['cd /tmp', 'true', '', 'echo a; echo; echo b', 'nosuchcmd', 'systemctl status ssh | head -5', 'ls', 'ls /nope', 'ssh user@localhost', 'yes', 'admin', 'cd /tmp', 'true', '', 'echo b', 'exit', 'ftp', 'exit', 'bc', '1+1', 'quit']],
  ['windows-pc', ['cd \\', 'set X=1', '', 'echo hi', 'ver', 'ipconfig', 'badcmd', 'mkdir zz', 'dir', 'powershell', '$x = 1', 'cd C:\\', '', 'Get-Date', 'Get-Service W32Time', 'Get-Item zz', 'echo a "" b', 'nosuch', 'exit']],
  ['cisco-router', ['enable', '', 'show clock', 'show ip interface brief', 'configure terminal', 'hostname R9', 'interface GigabitEthernet0/0', 'ip address 10.0.0.1 255.255.255.0', 'no shutdown', 'end', 'show running-config | include hostname', 'badcmd', 'ping 10.0.0.1', 'show ip route']],
  ['huawei-router', ['', 'display clock', 'system-view', 'sysname H9', 'interface GigabitEthernet0/0/0', 'ip address 10.0.0.1 24', 'quit', 'display ip interface brief', 'badcmd', 'return', 'ping 10.0.0.1']],
  ['cisco-switch', ['enable', 'show vlan brief', 'configure terminal', 'vlan 10', 'name X', 'end', '']],
  ['firewall-fortinet', ['admin', '', 'get system status', 'config system global', 'set hostname FG', 'end', '', 'badcmd']],
  ['firewall-cisco', ['enable', '', 'show version', 'configure terminal', 'hostname A9', 'end']],
  ['linux-server', ['su - oracle', 'sqlplus / as sysdba', 'select 1 from dual;', '', 'select * from dual where 1=2;', 'create table t(a number);', 'exit', 'rman target /', 'show all;', 'exit', 'lsnrctl status']],
];
for (const [type, commands] of PLANS) {
  test(`dump ${type}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto('/');
    await waitForStore(page);
    const id = await addDevice(page, type, 340, 260);
    await openTerminal(page, id);
    await page.waitForTimeout(2500);
    for (const command of commands) {
      const input = page.locator('[data-testid="terminal-modal"] input, [data-testid="terminal-modal"] textarea').last();
      if (await input.count() === 0) { await page.keyboard.press('Space'); await page.waitForTimeout(500); }
      try { await input.fill(command, { timeout: 3000 }); await input.press('Enter', { timeout: 3000 }); } catch { await page.keyboard.type(command); await page.keyboard.press('Enter'); }
      await page.waitForTimeout(900);
    }
    const lines = await page.locator('[data-testid="terminal-modal"] pre').evaluateAll((all) => all.map((line) => `${Math.round(line.getBoundingClientRect().height)}|${line.textContent}`));
    appendFileSync(`${process.env.OUT}/survey.txt`, `\n######## ${type}\n${lines.join('\n')}\n`);
    await page.locator('[data-testid="terminal-modal"]').screenshot({ path: `${process.env.OUT}/sv-${type}.png` });
  });
}
