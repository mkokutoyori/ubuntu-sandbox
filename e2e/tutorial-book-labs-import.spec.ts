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

for (const [file, drawer] of [
  ['07-fin-de-la-partie-1.json', null], ['12-fin-de-la-partie-2.json', '/var/log/syslog'],
  ['17-fin-de-la-partie-3.json', '/var/log/machines/srv-web/messages.log'], ['22-fin-de-la-partie-4.json', '/var/log/machines/srv-web/messages.log'],
] as const) {
  test(`${file} (Syslog book) opens through the Import button, every device and cable, and the collector hears the web server as at the end of the part`, async ({ page }) => {
    const opened = await openLabThroughImportButton(page, join(process.cwd(), 'tutoriels/syslog-de-zero-a-heros/labs', file));
    expect(opened.missingCables).toEqual([]);
    expect(opened.cables).toBe(opened.expectedCables);
    expect(await runOnLabDevice(page, 'PC-ADMIN', 'ping -c 2 srv-logs')).toMatch(/(?<![0-9])0% packet loss/);
    expect(await runOnLabDevice(page, 'SRV-WEB', 'logger -t reprise "e2e"; tail -n 1 /var/log/syslog')).toMatch(/ srv-web reprise: e2e$/m);
    if (drawer !== null) expect(await runOnLabDevice(page, 'SRV-LOGS', `sleep 1; grep -c 'reprise: e2e' ${drawer}`)).toMatch(/^1$/m);
    expect(opened.pageErrors).toEqual([]);
  });
}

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

const LINUX_SECURITY_REDUCED_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/23-surface-reduite.json');

test('23-surface-reduite.json (Linux security book, end of part 5) opens through the Import button, every device and cable, with /tmp mounted noexec and the access log append-only', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_REDUCED_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', 'findmnt -n -o FSTYPE,OPTIONS /tmp')).toMatch(/^tmpfs +rw,nosuid,nodev,noexec,relatime,size=524288k,inode64$/m);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', 'lsattr /srv/dossiers/acces.log')).toMatch(/^-----a--------e------- \/srv\/dossiers\/acces\.log$/m);
  expect(await runOnLabDevice(page, 'PC-PIRATE', 'curl -s -o /dev/null -w "%{http_code}\\n" http://192.168.20.10')).toMatch(/^200$/m);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_ENCRYPTED_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/25-clinique-chiffree.json');

test('25-clinique-chiffree.json (Linux security book, end of part 6) opens through the Import button, every device and cable, with the site in HTTPS signed by the authority of the clinic', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_ENCRYPTED_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-ADMIN', 'curl -s -o /dev/null -w "%{http_code} %{ssl_verify_result}\\n" https://srv-tilleuls')).toMatch(/^200 0$/m);
  expect(await runOnLabDevice(page, 'PC-PIRATE', 'curl -s -o /dev/null -w "%{http_code} %{redirect_url}\\n" http://192.168.20.10')).toMatch(/^301 https:\/\//m);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_WATCHED_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/28-coffre-et-boite-noire.json');

test('28-coffre-et-boite-noire.json (Linux security book, chapter 28) opens through the Import button, every device and cable, with auditd locked, the logs forwarded and the vault filled', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_WATCHED_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', 'auditctl -s | head -n 1')).toMatch(/^enabled 2$/m);
  expect(await runOnLabDevice(page, 'SRV-SAUVEGARDE', 'ls /srv/depots/*.tar | wc -l')).toMatch(/^[1-9]\d*$/m);
  expect(await runOnLabDevice(page, 'SRV-SAUVEGARDE', 'grep -c "command not allowed" /var/log/distant/srv-tilleuls/sudo.log')).toMatch(/^[1-9]\d*$/m);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_INCIDENT_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/29-vendredi-soir.json');

test('29-vendredi-soir.json (Linux security book, the Friday evening practical) opens through the Import button, every device and cable, with the traces of the intruder and the black box switched off', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_INCIDENT_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', 'systemctl is-active auditd; auditctl -s | head -n 1')).toMatch(/^inactive\nenabled 2$/m);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', 'ausearch -k racine -ul julien -i | grep -c proctitle=')).toMatch(/^9$/m);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_TELEWORK_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/30-teletravail.json');

test('30-teletravail.json (Linux security book, start of part 8) opens through the Import button, every device and cable, with the laptop reaching the site and nothing else', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_TELEWORK_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PORTABLE-CAMILLE', 'curl -sko /dev/null -w "%{http_code}\\n" https://192.168.20.10')).toMatch(/^200$/m);
  expect(await runOnLabDevice(page, 'PORTABLE-CAMILLE', 'nc -zv -w 2 192.168.20.10 22')).toMatch(/No route to host/);
  expect(opened.pageErrors).toEqual([]);
});

const LINUX_SECURITY_STOLEN_LAPTOP_LAB = join(process.cwd(), 'tutoriels/securiser-linux-de-zero-a-heros/labs/36-portable-vole.json');

test('36-portable-vole.json (Linux security book, the last practical) opens through the Import button, every device and cable, with the tunnel up and AIDE finding its files as it left them', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, LINUX_SECURITY_STOLEN_LAPTOP_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PORTABLE-CAMILLE', 'ping -c 2 -W 1 10.8.0.1')).toMatch(/ 0% packet loss/);
  expect(await runOnLabDevice(page, 'SRV-TILLEULS', "aide --check --config=/etc/aide/aide.conf | grep -c '^f.*: /etc'")).toMatch(/^0$/m);
  expect(opened.pageErrors).toEqual([]);
});

const WINDOWS_SECURITY_LAB = join(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/00-cabinet.json');

test('00-cabinet.json (Windows Server security book) opens through the Import button, every device and cable, the offices reach the server and its weak points are the ones the book audits', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, WINDOWS_SECURITY_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-ADMIN', 'ping -n 2 192.168.20.10')).toMatch(/\(0% loss\)/);
  expect(await runOnLabDevice(page, 'SRV-ARPEGE', 'net localgroup Administrators')).toMatch(/^stagiaire$/m);
  expect(await runOnLabDevice(page, 'SRV-SAUVEGARDE', "smbclient //192.168.20.10/Compta -U 'paul%azerty' -c 'get clients.csv /tmp/clients.csv'")).toMatch(/^getting file \\clients\.csv/m);
  expect(opened.pageErrors).toEqual([]);
});

const WINDOWS_SECURITY_PART_TWO_LAB = join(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/10-fin-de-la-partie-2.json');

test('10-fin-de-la-partie-2.json (Windows Server security book, end of part 2) opens through the Import button, every device and cable, with the accounts, the policy and the share the TP left', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, WINDOWS_SECURITY_PART_TWO_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'ping -n 2 192.168.20.10')).toMatch(/\(0% loss\)/);
  expect(await runOnLabDevice(page, 'SRV-ARPEGE', 'net accounts')).toMatch(/^Minimum password length:\s+12$/m);
  expect(await runOnLabDevice(page, 'SRV-SAUVEGARDE', "smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/clients.csv'")).toMatch(/^getting file \\clients\.csv/m);
  expect(await runOnLabDevice(page, 'SRV-SAUVEGARDE', "smbclient //192.168.20.10/Compta -U 'paul%Le-chat-de-Marie-dort!' -c 'get clients.csv /tmp/clients.csv'")).toMatch(/^session setup failed: NT_STATUS_ACCOUNT_DISABLED$/m);
  expect(opened.pageErrors).toEqual([]);
});

const WINDOWS_SECURITY_PART_THREE_LAB = join(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/17-fin-de-la-partie-3.json');

test('17-fin-de-la-partie-3.json (Windows Server security book, end of part 3) opens through the Import button, every device and cable, with a firewall closed by default that still lets the firm work', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, WINDOWS_SECURITY_PART_THREE_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'ping -n 2 192.168.20.10')).toMatch(/\(0% loss\)/);
  expect(await runOnLabDevice(page, 'SRV-SAUVEGARDE', "smbclient //192.168.20.10/Compta -U 'sophie%Un-bureau-pres-de-la-fenetre!' -c 'get clients.csv /tmp/clients.csv'")).toMatch(/^getting file \\clients\.csv/m);
  expect(await runOnLabDevice(page, 'PC-PIRATE', 'nmap -Pn 192.168.20.10')).toMatch(/1000 filtered/);
  expect(opened.pageErrors).toEqual([]);
});

const WINDOWS_SECURITY_PART_FOUR_LAB = join(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/21-fin-de-la-partie-4.json');

test('21-fin-de-la-partie-4.json (Windows Server security book, end of part 4) opens through the Import button, every device and cable, with a server up to date that passes its own daily check', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, WINDOWS_SECURITY_PART_FOUR_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'ping -n 2 192.168.20.10')).toMatch(/\(0% loss\)/);
  const checkup = await runOnLabDevice(page, 'SRV-ARPEGE', 'pwsh -File C:\\Administration\\controle.ps1');
  expect(checkup).toMatch(/^Dernier correctif +: KB5073457$/m);
  expect(checkup).toMatch(/^Services modifies +: *$/m);
  expect(await runOnLabDevice(page, 'PC-PIRATE', 'nmap -Pn 192.168.20.10')).toMatch(/1000 filtered/);
  expect(opened.pageErrors).toEqual([]);
});

const WINDOWS_SECURITY_PART_SIX_LAB = join(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/26-fin-de-la-partie-6.json');

test('26-fin-de-la-partie-6.json (Windows Server security book, end of part 6) opens through the Import button, every device and cable, with an audit that writes and a copy of the log on the other server', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, WINDOWS_SECURITY_PART_SIX_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'ping -n 2 192.168.20.10')).toMatch(/\(0% loss\)/);
  expect(await runOnLabDevice(page, 'SRV-ARPEGE', 'auditpol /get "/subcategory:File System"')).toMatch(/File System +Success and Failure/);
  expect(await runOnLabDevice(page, 'SRV-ARPEGE', 'net user passage Un-bref-detour-1 /add')).toMatch(/The command completed successfully/);
  await runOnLabDevice(page, 'SRV-ARPEGE', 'schtasks /run /tn Arpege-Journaux');
  await expect.poll(() => runOnLabDevice(page, 'SRV-SAUVEGARDE', "grep -c 'passage' /var/log/distants/192.168.20.10.log"), { timeout: 60_000 }).toMatch(/^[1-9]\d*$/m);
  expect(opened.pageErrors).toEqual([]);
});

const WINDOWS_SECURITY_PART_SEVEN_LAB = join(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/31-fin-de-la-partie-7.json');

test('31-fin-de-la-partie-7.json (Windows Server security book, end of part 7) opens through the Import button, every device and cable, with a domain whose members, policies and controller hold', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, WINDOWS_SECURITY_PART_SEVEN_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'ping -n 2 192.168.20.10')).toMatch(/\(0% loss\)/);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'pwsh -Command Test-ComputerSecureChannel')).toMatch(/^True$/m);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'gpresult /r /scope computer')).toMatch(/^\s+Postes - protections$/m);
  expect(await runOnLabDevice(page, 'SRV-DOMAINE', 'pwsh -File C:\\Administration\\domaine.ps1')).toMatch(/^Chefs en plus ou en moins : *$/m);
  expect(await runOnLabDevice(page, 'PC-PIRATE', 'nmap -Pn 192.168.20.30')).toMatch(/1000 filtered/);
  expect(opened.pageErrors).toEqual([]);
});

const WINDOWS_SECURITY_PART_EIGHT_LAB = join(process.cwd(), 'tutoriels/securiser-windows-server-de-zero-a-heros/labs/34-fin-de-la-partie-8.json');

test('34-fin-de-la-partie-8.json (Windows Server security book, end of part 8) opens through the Import button, every device and cable, with encrypted disks and an agenda served over HTTPS only', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, WINDOWS_SECURITY_PART_EIGHT_LAB);
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'ping -n 2 192.168.20.10')).toMatch(/\(0% loss\)/);
  const vault = await runOnLabDevice(page, 'SRV-ARPEGE', 'pwsh -File C:\\Administration\\coffre.ps1');
  expect(vault).toMatch(/^Disques non proteges +: *$/m);
  expect(vault).toMatch(/^Sites en clair +: *$/m);
  expect(await runOnLabDevice(page, 'PC-COMPTA', 'curl.exe -s -o NUL -w "%{http_code} %{ssl_verify_result}" https://srv-arpege.arpege.lan/')).toMatch(/^401 0$/m);
  expect(await runOnLabDevice(page, 'PC-PIRATE', 'nmap -Pn 192.168.20.10')).toMatch(/1000 filtered/);
  expect(opened.pageErrors).toEqual([]);
});

const PKI_LABS = join(process.cwd(), 'tutoriels/pki-de-zero-a-heros/labs');

test('00-fruitiere.json (PKI book) opens through the Import button, every device and cable, with a shop in plain HTTP and a root machine without a network', async ({ page }) => {
  const opened = await openLabThroughImportButton(page, join(PKI_LABS, '00-fruitiere.json'));
  expect(opened.missingCables).toEqual([]);
  expect(opened.cables).toBe(opened.expectedCables);
  expect(await runOnLabDevice(page, 'PC-CLIENT', 'curl -s http://boutique.combelune.example/')).toMatch(/Fruitiere de Combelune - la boutique/);
  expect(await runOnLabDevice(page, 'AC-RACINE', 'ping -c 1 192.168.60.10')).toMatch(/unreachable/i);
  expect(opened.pageErrors).toEqual([]);
});

for (const [file, device, command, answer] of [
  ['16-confiance.json', 'SRV-AC', 'cd /root/emettrice; openssl verify -untrusted emettrice.crt boutique.crt', /boutique\.crt: OK/],
  ['22-boutique-en-https.json', 'PC-CLIENT', 'curl -s https://boutique.combelune.example/', /Fruitiere de Combelune - la boutique/],
  ['26-cle-volee.json', 'PC-FAUSSAIRE', 'sudo curl -s -k --cert-type P12 --cert /root/butin.p12:Cuivre-et-epicea-1904 https://artisans.combelune.example/', /The SSL certificate error/],
  ['33-routeurs.json', 'PC-ADMIN', 'ping -c 2 192.168.70.1', /100% packet loss/],
  ['34-autorite-windows.json', 'SRV-AC', 'sudo openssl verify -no-CApath -CAfile /root/releve/racine-r2.crt -untrusted /root/releve/w1.crt /root/releve/domaine.crt', /domaine\.crt: OK/],
  ['37-renouvellement.json', 'SRV-WEB', 'sudo renouveler boutique', /boutique : notAfter=/],
  ['43-nouvelle-emettrice.json', 'PC-BLANCHE', 'curl.exe -sS --resolve boutique.combelune.example:443:203.0.113.66 https://boutique.combelune.example/', /curl: \(60\)/],
] as const) {
  test(`${file} (PKI book) opens through the Import button, every device and cable, and the authority answers as at the end of the chapter`, async ({ page }) => {
    const opened = await openLabThroughImportButton(page, join(PKI_LABS, file));
    expect(opened.missingCables).toEqual([]);
    expect(opened.cables).toBe(opened.expectedCables);
    expect(await runOnLabDevice(page, 'PC-ADMIN', 'ping -c 2 srv-ac')).toMatch(/(?<![0-9])0% packet loss/);
    expect(await runOnLabDevice(page, device, command)).toMatch(answer);
    expect(opened.pageErrors).toEqual([]);
  });
}
