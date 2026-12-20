import { test, expect } from '@playwright/test';
import { join } from 'path';
import { readFileSync } from 'fs';
import { openLabThroughImportButton, runOnLabDevice } from './helpers/bookLab';

test.use({ deviceScaleFactor: 1, viewport: { width: 1800, height: 1000 } });
test.setTimeout(240_000);

type LabWithOracle = { devices: Array<{ name: string; oracleIdentity?: { dbid: number } }> };

const RMAN_LAB = join(process.cwd(), 'tutoriels/rman-de-zero-a-heros/labs/refuge.json');

test('refuge.json (RMAN book) opens through the Import button, every device and cable, and its database is the one the book shows', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, RMAN_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  const lab = JSON.parse(readFileSync(RMAN_LAB, 'utf8')) as LabWithOracle;
  const dbid = lab.devices.find((device) => device.name === 'SRV-ORA')?.oracleIdentity?.dbid;
  expect(dbid).toBeDefined();
  const database = await runOnLabDevice(page, 'SRV-ORA',
    "su - oracle -c \"sqlplus -s / as sysdba <<'EOF'\nSET HEADING OFF\nSELECT dbid, open_mode FROM v\\$database;\nEOF\"");
  expect(database).toMatch(new RegExp(`\\b${dbid}\\s+READ WRITE\\b`));
  expect(await runOnLabDevice(page, 'SRV-ORA', 'ping -c 2 srv-sauv')).toMatch(/(?<![0-9])0% packet loss/);
  expect(opened.pageErrors).toEqual([]);
});

const SYSLOG_LAB = join(process.cwd(), 'tutoriels/syslog-de-zero-a-heros/labs/00-brulerie.json');

test('00-brulerie.json (Syslog book) opens through the Import button, every device and cable, its offices reach the collector and the web server writes its own journal', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, SYSLOG_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-ADMIN', 'ping -c 2 srv-logs')).toMatch(/(?<![0-9])0% packet loss/);
  expect(await runOnLabDevice(page, 'SRV-LOGS', 'systemctl is-active rsyslog systemd-journald')).toMatch(/^active\nactive$/m);
  expect(await runOnLabDevice(page, 'SRV-WEB', 'logger -t brulerie "e2e"; tail -n 1 /var/log/syslog')).toMatch(/ srv-web brulerie: e2e$/m);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/00-clinique.json');

test('00-clinique.json (Linux security book) opens through the Import button, every device and cable, the clinic server answers and its weak points are the ones the book audits', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-ADMIN', 'ping -c 2 srv-tilleuls')).toMatch(/(?<![0-9])0% packet loss/);
  expect(await runOnLabDevice(page, 'PC-ADMIN', 'curl -s http://srv-tilleuls')).toMatch(/Clinique veterinaire des Tilleuls/);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', "sudo sshd -T | grep -E '^permitrootlogin'")).toMatch(/^permitrootlogin yes$/m);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', 'stat -c %a /srv/dossiers/patients.csv')).toMatch(/^666$/m);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_ACCOUNTS_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/09-comptes-en-ordre.json');

test('09-comptes-en-ordre.json (Linux security book, end of part 2) opens through the Import button, every device and cable, with the accounts the TP put in order', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_ACCOUNTS_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-ADMIN', 'ping -c 2 srv-tilleuls')).toMatch(/(?<![0-9])0% packet loss/);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', 'sudo passwd -S root')).toMatch(/^root L /m);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', "sudo stat -c '%a %G' /srv/dossiers")).toMatch(/^2770 veto$/m);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_DOOR_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/14-porte-blindee.json');

test('14-porte-blindee.json (Linux security book, end of part 3) opens through the Import button, every device and cable, with sshd hardened and fail2ban on guard', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_DOOR_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-ADMIN', 'ping -c 2 srv-tilleuls')).toMatch(/(?<![0-9])0% packet loss/);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', "sudo sshd -T | grep -E '^(permitrootlogin|passwordauthentication)'")).toMatch(/^permitrootlogin no\npasswordauthentication no$/m);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', 'sudo systemctl is-active fail2ban')).toMatch(/^active$/m);
  expect(await runOnLabDevice(page, 'SRV-SAUVEGARDE', 'ssh -o BatchMode=yes -o StrictHostKeyChecking=no camille@srv-tilleuls hostname')).toMatch(/Permission denied \(publickey\)/);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_LOCKED_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/19-clinique-verrouillee.json');

test('19-clinique-verrouillee.json (Linux security book, end of part 4) opens through the Import button, every device and cable, with both servers behind UFW and the router filtering Internet', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_LOCKED_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'SRV-SAUVEGARDE', 'sudo ufw status')).toMatch(/^22\/tcp +ALLOW +192\.168\.10\.10 +# PC-ADMIN$/m);
  expect(await runOnLabDevice(page, 'PC-ADMIN', 'nc -zv -w 2 192.168.20.20 22')).toMatch(/succeeded!$/m);
  expect(await runOnLabDevice(page, 'PC-PIRATE', 'nc -zv -w 2 192.168.20.20 22')).toMatch(/No route to host$/m);
  expect(await runOnLabDevice(page, 'PC-PIRATE', 'curl -s -o /dev/null -w "%{http_code}\\n" http://192.168.20.10')).toMatch(/^200$/m);
  expect(opened.pageErrors).toEqual([]);
});
