import { test, expect, type Page } from '@playwright/test';
import { join } from 'path';
import { openLabThroughImportButton } from './helpers/bookLab';

test.use({ deviceScaleFactor: 1, viewport: { width: 1800, height: 1000 } });
test.setTimeout(240_000);

type NamedDevice = { id: string; getName(): string };
type StoreWindow = { __networkStore: { getState(): { deviceInstances: Map<string, NamedDevice> } } };

const MODAL = '[data-testid="terminal-modal"]';
const RETRY_INTERVAL_MS = 30_000;

async function typeOn(page: Page, name: string, lines: readonly string[]): Promise<string> {
  const id = await page.evaluate((wanted) => {
    const devices = (window as unknown as StoreWindow).__networkStore.getState().deviceInstances;
    return [...devices.values()].find((device) => device.getName() === wanted)?.id ?? '';
  }, name);
  await page.locator(`[data-device-id="${id}"]`).first().dblclick();
  await page.locator(MODAL).waitFor({ state: 'visible' });
  await page.waitForTimeout(800);
  for (const line of lines) {
    const input = page.locator(`${MODAL} input[type="text"]`).last();
    await input.click();
    await input.fill(line);
    await input.press('Enter');
    await page.waitForTimeout(400);
  }
  const screen = await page.locator(MODAL).innerText();
  await page.locator(`${MODAL} button[title="Close"]`).click();
  await page.locator(MODAL).waitFor({ state: 'hidden' });
  return screen;
}

const forwardingFile = (...action: string[]): string[] => ["cat > /etc/rsyslog.d/90-centralisation.conf <<'FIN'", ...action, 'FIN', 'rsyslogd -N1', 'systemctl restart rsyslog'];

test('Syslog book, chapter 9: SRV-LOGS falls, first without a queue, then with one that sleeps in /var/spool/rsyslog', async ({ page }) => {
  await openLabThroughImportButton(page, join(process.cwd(), 'tutoriels/syslog-de-zero-a-heros/labs/00-brulerie.json'));
  await typeOn(page, 'SRV-LOGS', [`sed -i '/load="imtcp"\\|type="imtcp"/s/^#//' /etc/rsyslog.conf`, 'systemctl restart rsyslog']);
  expect(await typeOn(page, 'SRV-WEB', [...forwardingFile('*.* action(type="omfwd" target="srv-logs" port="514" protocol="tcp")'), "ss -tnp | grep ':514'"])).toMatch(/ESTAB/);

  expect(await typeOn(page, 'SRV-LOGS', ['systemctl stop rsyslog', 'systemctl is-active rsyslog'])).toMatch(/^inactive$/m);
  const outage = await typeOn(page, 'SRV-WEB', ["ss -tnp | grep ':514'", 'logger -t brulerie "Panne 1"', 'logger -t brulerie "Panne 2"', 'grep rsyslogd /var/log/syslog | tail -n 5', 'ls -l /var/spool/rsyslog']);
  expect(outage).toMatch(/CLOSE-WAIT/);
  expect(outage).toMatch(/remote server closed connection/);
  expect(outage).toMatch(/Connection refused/);
  expect(outage).toMatch(/^total 0$/m);

  await typeOn(page, 'SRV-LOGS', ['systemctl start rsyslog']);
  await page.waitForTimeout(RETRY_INTERVAL_MS + 1_000);
  await typeOn(page, 'SRV-WEB', ['logger -t brulerie "Retour 1"']);
  const lost = await typeOn(page, 'SRV-LOGS', ["grep 'srv-web brulerie' /var/log/syslog"]);
  expect(lost).toMatch(/srv-web brulerie: Retour 1/);
  expect(lost).not.toMatch(/Panne/);

  await typeOn(page, 'SRV-WEB', forwardingFile(
    '*.* action(type="omfwd" target="srv-logs" port="514" protocol="tcp"',
    '          queue.type="LinkedList" queue.filename="vers-srv-logs"',
    '          queue.saveOnShutdown="on" action.resumeRetryCount="-1")',
  ));
  await typeOn(page, 'SRV-LOGS', ['systemctl stop rsyslog']);
  const saved = await typeOn(page, 'SRV-WEB', ['logger -t brulerie "Panne 3"', 'logger -t brulerie "Panne 4"', 'systemctl stop rsyslog', 'ls -l /var/spool/rsyslog', 'ls -l /var/spool/rsyslog/vers-srv-logs.segq']);
  expect(saved).toMatch(/syslog syslog .* vers-srv-logs\.da-engine$/m);
  expect(saved).toMatch(/syslog syslog .* vers-srv-logs\.segq$/m);
  expect(saved).toMatch(/syslog syslog .* segment-0+1\.seg$/m);

  await typeOn(page, 'SRV-LOGS', ['systemctl start rsyslog']);
  await typeOn(page, 'SRV-WEB', ['systemctl start rsyslog', 'logger -t brulerie "Retour 2"']);
  expect(await typeOn(page, 'SRV-LOGS', ["grep 'srv-web brulerie' /var/log/syslog | tail -n 3"]))
    .toMatch(/brulerie: Panne 3\n.*brulerie: Panne 4\n.*brulerie: Retour 2/);
});
