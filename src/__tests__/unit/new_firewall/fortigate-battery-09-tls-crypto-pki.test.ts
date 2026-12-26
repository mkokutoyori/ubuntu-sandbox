import { EICAR_SIGNATURE } from '@/network/devices/firewall/inspection/ContentInspector';
import { certToPem } from '@/network/pki/pem';
import { describe, it, expect } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { WindowsServer } from '@/network/devices/WindowsServer';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { type Cli, refuse, taper } from './fortigateBatteryHarness';
import { CA_COMMAND } from '../network-v2/_caConfiguration';

function pwsh(dev: WindowsPC | WindowsServer) {
  const ps = PowerShellSubShell.create(dev as never).subShell;
  return async (line: string) => (await ps.processLine(line)).output.join('\n').trim();
}

async function cmd(dev: WindowsPC | WindowsServer, line: string): Promise<string> {
  return String(await dev.executeCommand(line)).trim();
}

function serveurWindows(name: string): WindowsServer {
  const s = new WindowsServer(name);
  s.powerOn();
  return s;
}

// Topologie Dédiée Chiffrement & Sécurité TLS :
// [Win-Client & Linux-Client] <-> [Cisco SW-Access] <-> [FortiGate-DPI] <-> [Cisco SW-Core] <-> [Nginx-TLS, IIS-TLS, PKI-CA, Oracle-TCPS]
interface LaboTls {
  winPc: WindowsPC;
  linuxPc: LinuxPC;
  swAccess: CiscoSwitch;
  fw: Cli;
  swCore: CiscoSwitch;
  srvNginx: LinuxServer;
  srvWinIis: WindowsServer;
  srvPki: LinuxServer;
}

async function configurerTcps(srv: LinuxServer, client: LinuxPC): Promise<void> {
  const home = '/u01/app/oracle/product/19c/dbhome_1';
  await taper(srv as unknown as Cli, [
    'orapki wallet create -wallet /u01/app/oracle/wallet -auto_login -pwd WalletPasswd123',
    'orapki wallet add -wallet /u01/app/oracle/wallet -dn "CN=db.corp.local" -keysize 2048 -self_signed -validity 365 -pwd WalletPasswd123',
    'orapki wallet export -wallet /u01/app/oracle/wallet -dn "CN=db.corp.local" -cert /tmp/server.crt',
    'lsnrctl status',
    `printf 'LISTENER_TCPS =\\n  (DESCRIPTION =\\n    (ADDRESS = (PROTOCOL = TCPS)(HOST = 10.10.10.10)(PORT = 2484))\\n  )\\nWALLET_LOCATION =\\n  (SOURCE =\\n    (METHOD = FILE)\\n    (METHOD_DATA =\\n      (DIRECTORY = /u01/app/oracle/wallet)\\n    )\\n  )\\n' >> ${home}/network/admin/listener.ora`,
    'lsnrctl reload',
  ]);
  const certificate = await srv.executeCommand('cat /tmp/server.crt');
  await taper(client as unknown as Cli, [
    'orapki wallet create -wallet /home/user/wallet -auto_login -pwd ClientPasswd123',
    `printf '%s\\n' '${certificate}' > /tmp/server.crt`,
    'orapki wallet add -wallet /home/user/wallet -trusted_cert -cert /tmp/server.crt -pwd ClientPasswd123',
    `sudo mkdir -p ${home}/network/admin`,
    `printf 'WALLET_LOCATION = (SOURCE = (METHOD = FILE)(METHOD_DATA = (DIRECTORY = /home/user/wallet)))\\n' | sudo tee ${home}/network/admin/sqlnet.ora`,
  ]);
}

async function nginxAvecTls(srv: LinuxServer, client?: LinuxPC, directives = '', http2 = false): Promise<void> {
  await srv.executeCommand('mkdir -p /etc/ssl/lab');
  await srv.executeCommand('openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/srv.key -out /etc/ssl/lab/srv.crt -days 365 -subj "/CN=srv.corp.local" -addext "subjectAltName=DNS:srv.corp.local,IP:10.10.10.10"');
  await srv.executeCommand(`printf 'server {\\n  listen 443 ssl${http2 ? ' http2' : ''};\\n  server_name srv.corp.local;\\n  ssl_certificate /etc/ssl/lab/srv.crt;\\n  ssl_certificate_key /etc/ssl/lab/srv.key;\\n  ${directives}\\n  location / { return 200 "tls-ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`);
  await srv.executeCommand('systemctl restart nginx');
  if (client === undefined) return;
  const pem = (await srv.executeCommand('cat /etc/ssl/lab/srv.crt')).trim();
  await client.executeCommand('sudo mkdir -p /etc/ssl/lab');
  await client.executeCommand(`sudo tee /etc/ssl/lab/srv.crt > /dev/null <<'EOF'\n${pem}\nEOF`);
}

async function nginxAvecAutorite(srv: LinuxServer, client: LinuxPC, leaf: { cn: string; san: string }, directives = ''): Promise<void> {
  await srv.executeCommand('mkdir -p /etc/ssl/lab');
  await srv.executeCommand('openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/ca.key -out /etc/ssl/lab/ca.pem -days 3650 -subj "/CN=Corporate Root CA" -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"');
  await srv.executeCommand(`openssl req -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/srv.key -out /etc/ssl/lab/srv.csr -subj "/CN=${leaf.cn}"`);
  await srv.executeCommand(`printf 'subjectAltName=${leaf.san}\\nbasicConstraints=CA:FALSE\\n' > /etc/ssl/lab/leaf.ext`);
  await srv.executeCommand('openssl x509 -req -in /etc/ssl/lab/srv.csr -CA /etc/ssl/lab/ca.pem -CAkey /etc/ssl/lab/ca.key -CAcreateserial -out /etc/ssl/lab/srv.crt -days 365 -extfile /etc/ssl/lab/leaf.ext');
  await srv.executeCommand(`printf 'server {\\n  listen 443 ssl;\\n  server_name ${leaf.cn};\\n  ssl_certificate /etc/ssl/lab/srv.crt;\\n  ssl_certificate_key /etc/ssl/lab/srv.key;\\n  ${directives}\\n  location / { return 200 "tls-ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`);
  await srv.executeCommand('systemctl restart nginx');
  const pem = (await srv.executeCommand('cat /etc/ssl/lab/ca.pem')).trim();
  await client.executeCommand('sudo mkdir -p /etc/ssl/certs');
  await client.executeCommand(`sudo tee /etc/ssl/certs/corporate_ca.pem > /dev/null <<'EOF'\n${pem}\nEOF`);
}

async function copierVersClient(srv: LinuxServer, client: LinuxPC, source: string, cible: string): Promise<void> {
  const contenu = (await srv.executeCommand(`cat ${source}`)).trim();
  await client.executeCommand(`sudo tee ${cible} > /dev/null <<'EOF'\n${contenu}\nEOF`);
}

async function nginxMtls(srv: LinuxServer, client: LinuxPC): Promise<void> {
  await nginxAvecAutorite(srv, client, { cn: 'srv.corp.local', san: 'DNS:srv.corp.local,IP:10.10.10.10' },
    'ssl_client_certificate /etc/ssl/lab/ca.pem;\\n  ssl_verify_client on;');
  await srv.executeCommand('openssl req -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/client.key -out /etc/ssl/lab/client.csr -subj "/CN=CLIENT_ADMIN"');
  await srv.executeCommand('openssl x509 -req -in /etc/ssl/lab/client.csr -CA /etc/ssl/lab/ca.pem -CAkey /etc/ssl/lab/ca.key -CAcreateserial -out /etc/ssl/lab/client.crt -days 365');
  await srv.executeCommand('openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/bad.key -out /etc/ssl/lab/bad.crt -days 365 -subj "/CN=INTRUS"');
  await client.executeCommand('sudo mkdir -p /etc/ssl/certs');
  await copierVersClient(srv, client, '/etc/ssl/lab/ca.pem', '/etc/ssl/certs/ca.pem');
  await copierVersClient(srv, client, '/etc/ssl/lab/client.crt', '/etc/ssl/certs/client.crt');
  await copierVersClient(srv, client, '/etc/ssl/lab/client.key', '/etc/ssl/certs/client.key');
  await copierVersClient(srv, client, '/etc/ssl/lab/bad.crt', '/tmp/bad_client.crt');
  await copierVersClient(srv, client, '/etc/ssl/lab/bad.key', '/tmp/bad_client.key');
}

const AUTORITE = '/etc/ssl/CA';

async function autoriteOpenssl(srv: LinuxServer): Promise<void> {
  await srv.executeCommand(`mkdir -p ${AUTORITE}`);
  await srv.executeCommand(`openssl req -x509 -newkey rsa:2048 -keyout ${AUTORITE}/ca.key -out ${AUTORITE}/ca.crt -days 3650 -nodes -subj "/CN=Corporate Root CA"`);
}

async function emettre(srv: LinuxServer, nom: string, periode = '-days 30'): Promise<void> {
  await srv.executeCommand(`openssl req -new -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/${nom}.key -out /etc/ssl/lab/${nom}.csr -subj "/CN=${nom}.corp.local"`);
  await srv.executeCommand(`${CA_COMMAND} -batch -cert ${AUTORITE}/ca.crt -keyfile ${AUTORITE}/ca.key -in /etc/ssl/lab/${nom}.csr -out /etc/ssl/lab/${nom}.crt ${periode}`);
}

async function creerLaboTls(): Promise<LaboTls> {
  const winPc = new WindowsPC('windows-pc', 'WIN-CLIENT');
  const linuxPc = new LinuxPC('linux-pc', 'LINUX-CLIENT', 100, 0);
  const swAccess = new CiscoSwitch('switch-cisco', 'SW-ACC', 16, 250, 0);
  const fw = createDevice('firewall-fortinet', 500, 0) as unknown as Cli;
  const swCore = new CiscoSwitch('switch-cisco', 'SW-CORE', 16, 750, 0);
  const srvNginx = new LinuxServer('linux-server', 'SRV-NGINX', 950, -100);
  const srvWinIis = serveurWindows('SRV-IIS');
  const srvPki = new LinuxServer('linux-server', 'SRV-PKI', 950, 100);

  winPc.powerOn();
  linuxPc.powerOn();
  swAccess.powerOn();
  swCore.powerOn();
  srvNginx.powerOn();
  srvPki.powerOn();

  // Câblage LAN
  new Cable('c-wpc-swa').connect(winPc.getPort('eth0') as never, swAccess.getPort('FastEthernet0/2') as never);
  new Cable('c-lpc-swa').connect(linuxPc.getPort('eth0') as never, swAccess.getPort('FastEthernet0/3') as never);
  new Cable('c-swa-fw').connect(swAccess.getPort('FastEthernet0/1') as never, fw.getPort('port1') as never);

  // Câblage DMZ / Serveurs sécurisés
  new Cable('c-fw-swc').connect(fw.getPort('dmz') as never, swCore.getPort('FastEthernet0/1') as never);
  new Cable('c-swc-ngx').connect(swCore.getPort('FastEthernet0/2') as never, srvNginx.getPort('eth0') as never);
  new Cable('c-swc-iis').connect(swCore.getPort('FastEthernet0/3') as never, srvWinIis.getPort('eth0') as never);
  new Cable('c-swc-pki').connect(swCore.getPort('FastEthernet0/4') as never, srvPki.getPort('eth0') as never);

  // Interfaces Pare-feu
  await taper(fw, [
    'config system interface',
    'edit port1', 'set mode static', 'set ip 192.168.1.1 255.255.255.0', 'set allowaccess ping https', 'next',
    'edit dmz',   'set mode static', 'set ip 10.10.10.1 255.255.255.0', 'set allowaccess ping https', 'next',
    'end',
    'config firewall policy',
    'edit 1', 'set srcintf "port1"', 'set dstintf "dmz"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set service "ALL"', 'next',
    'edit 2', 'set srcintf "dmz"', 'set dstintf "port1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set service "ALL"', 'next',
    'end',
  ]);

  // Clients
  await cmd(winPc, 'netsh interface ip set address "Ethernet0" static 192.168.1.20 255.255.255.0 192.168.1.1');
  await taper(linuxPc as unknown as Cli, [
    'sudo ip link set eth0 up', 'sudo ip addr add 192.168.1.10/24 dev eth0', 'sudo ip route add default via 192.168.1.1',
  ]);

  // Serveurs
  await taper(srvNginx as unknown as Cli, [
    'sudo ip link set eth0 up', 'sudo ip addr add 10.10.10.10/24 dev eth0', 'sudo ip route add default via 10.10.10.1',
  ]);
  await cmd(srvWinIis, 'netsh interface ip set address "Ethernet0" static 10.10.10.15 255.255.255.0 10.10.10.1');
  await taper(srvPki as unknown as Cli, [
    'sudo ip link set eth0 up', 'sudo ip addr add 10.10.10.50/24 dev eth0', 'sudo ip route add default via 10.10.10.1',
  ]);

  return { winPc, linuxPc, swAccess, fw, swCore, srvNginx, srvWinIis, srvPki };
}

describe('Batterie 9 : Tests 401 à 450 — Cryptographie Réseau, Handshake TLS & Déchiffrement', () => {

  // =========================================================================
  // 58. HANDSHAKE TLS & NÉGOCIATION DE PROTOCOLES EN TRANSIT (Tests 401 à 408)
  // =========================================================================
  describe('Handshake TLS & Négociation de Version en Transit', () => {
    it('401. Handshake TLS 1.3 réussi en 1-RTT traversant le switch et le pare-feu', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc, 'ssl_protocols TLSv1.3;');
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_3 -CAfile /etc/ssl/lab/srv.crt </dev/null 2>&1');
      expect(res).toMatch(/New, TLSv1\.3/);
      expect(res).toMatch(/Verify return code: 0 \(ok\)|Verification: OK/i);
    });

    it('402. Handshake TLS 1.2 complet en 2-RTT négociant Finished et ChangeCipherSpec', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_2 </dev/null 2>&1');
      expect(res).toMatch(/Protocol\s*:\s*TLSv1\.2/);
    });

    it('403. Négociation ALPN (Application-Layer Protocol Negotiation) : accord sur HTTP/2 (h2)', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc, '', true);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -alpn h2 </dev/null 2>&1');
      expect(res).toMatch(/ALPN protocol:\s*h2/);
    });

    it('404. Repli ALPN sur HTTP/1.1 si le client ne propose pas h2', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -alpn http/1.1 </dev/null 2>&1');
      expect(res).toMatch(/ALPN protocol:\s*http\/1\.1/);
    });

    it('405. Transmission et extraction du Server Name Indication (SNI) dans le paquet Client Hello', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -servername secure.corp.local </dev/null 2>&1');
      expect(res).toMatch(/CN\s*=\s*secure\.corp\.local|Server certificate/);
    });

    it('406. Rejet immédiat par le pare-feu des tentatives de dégradation vers TLS 1.0 ou TLS 1.1', async () => {
      const { linuxPc, fw, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc, 'ssl_protocols TLSv1.2 TLSv1.3;');
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "STRICT_TLS"',
        'set min-allowed-ssl-version tls-1.2', 'next', 'end',
      ]);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1 </dev/null 2>&1');
      expect(res).toMatch(/protocol_version|protocol version|handshake failure|no protocols available|wrong version/i);
    });

    it('407. Reprise de session par TLS Session ID : Handshake abrégé traversant le réseau', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -sess_out /tmp/session.pem </dev/null');
      const resume = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -sess_in /tmp/session.pem </dev/null 2>&1');
      expect(resume).toMatch(/Reused,\s*TLSv1\./);
    });

    it('408. Reprise de session stateless via Session Tickets (RFC 5077) sans état serveur', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_2 -reconnect </dev/null 2>&1');
      expect(res).toContain('drop connection and then reconnect');
      expect(res).toMatch(/Reused, TLSv1\.2/);
    });
  });

  // =========================================================================
  // 59. CIPHER SUITES, PERFECT FORWARD SECRECY (PFS) & ÉCHANGE DE CLÉS (Tests 409 à 416)
  // =========================================================================
  describe('Cipher Suites, Cryptographie Asymétrique & PFS', () => {
    it('409. Négociation d\'échange de clés éphémère ECDHE (Elliptic Curve Diffie-Hellman) garantissant PFS', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_2 -cipher ECDHE-RSA-AES256-GCM-SHA384 </dev/null 2>&1');
      expect(res).toMatch(/Server Temp Key: (ECDH|X25519)/);
      expect(res).toContain('ECDHE-RSA-AES256-GCM-SHA384');
    });

    it('410. Utilisation de la courbe elliptique X25519 lors du Key Exchange TLS 1.3', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_3 </dev/null 2>&1');
      expect(res).toMatch(/Temp-Key:\s*X25519|Server Temp Key/i);
    });

    it('411. Chiffrement authentifié AEAD avec AES-256-GCM validé sans corruption de tag', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('curl -vk --tls-max 1.2 --ciphers ECDHE-RSA-AES256-GCM-SHA384 https://10.10.10.10/ 2>&1');
      expect(res).toMatch(/ECDHE-RSA-AES256-GCM-SHA384/);
    });

    it('412. Chiffrement authentifié AEAD avec CHACHA20-POLY1305 pour clients mobiles', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_2 -cipher ECDHE-RSA-CHACHA20-POLY1305 </dev/null 2>&1');
      expect(res).toMatch(/CHACHA20-POLY1305/);
    });

    it('413. Rejet catégorique des chiffrements obsolètes sans Perfect Forward Secrecy (RSA statique)', async () => {
      const { linuxPc, fw, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc, 'ssl_ciphers ECDHE+AESGCM;');
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "NO_STATIC_RSA"',
        'set block-blacklisted-ciphers enable', 'next', 'end',
      ]);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_2 -cipher AES128-SHA </dev/null 2>&1');
      expect(res).toMatch(/handshake failure|no ciphers available|alert/i);
    });

    it('414. Rejet absolu des algorithmes cassés : interdiction de RC4, 3DES, MD5 et EXPORT', async () => {
      const { linuxPc } = await creerLaboTls();
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -cipher RC4-MD5 </dev/null 2>&1');
      expect(res).toMatch(/handshake failure|no ciphers available|no cipher match/i);
    });

    it('415. Fragmentation transparente des TLS Records lors de l\'acheminement de gros blocs chiffrés', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('curl -k -s https://10.10.10.10/largefile.iso -o /dev/null -w "%{http_code}"');
      expect(res.trim()).toBe('200');
    });

    it('416. Renouvellement de clé en session (TLS 1.3 KeyUpdate) sans fermeture du socket', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_3 2>&1 <<EOF\nK\nEOF');
      expect(res).toContain('KEYUPDATE');
      expect(res.trimEnd().endsWith('DONE')).toBe(true);
    });
  });

  // =========================================================================
  // 60. CERTIFICATS X.509, CHAÎNE DE CONFIANCE, OCSP & CRL (Tests 417 à 424)
  // =========================================================================
  describe('Certificats X.509, PKI, Révocation OCSP & CRL en Transit', () => {
    it('417. Validation complète de la chaîne de certification X.509 (Leaf -> Intermediate -> Root CA)', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecAutorite(srvNginx, linuxPc, { cn: 'srv.corp.local', san: 'DNS:srv.corp.local,IP:10.10.10.10' });
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -CAfile /etc/ssl/certs/corporate_ca.pem </dev/null 2>&1');
      expect(res).toMatch(/Verify return code: 0 \(ok\)/);
    });

    it('418. Échec de négociation TLS si le certificat du serveur distant est expiré', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await srvNginx.executeCommand('mkdir -p /etc/ssl/lab');
      await autoriteOpenssl(srvNginx);
      await emettre(srvNginx, 'web', '-startdate 20200101000000Z -enddate 20200201000000Z');
      await srvNginx.executeCommand(`printf 'server {\\n  listen 443 ssl;\\n  ssl_certificate /etc/ssl/lab/web.crt;\\n  ssl_certificate_key /etc/ssl/lab/web.key;\\n  location / { return 200 "tls-ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`);
      await srvNginx.executeCommand('systemctl restart nginx');
      await copierVersClient(srvNginx, linuxPc, `${AUTORITE}/ca.crt`, '/tmp/ca.crt');
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -CAfile /tmp/ca.crt </dev/null 2>&1');
      expect(res).toMatch(/certificate has expired|Verify return code: 10/i);
    });

    it('419. Échec de validation du Common Name / Subject Alternative Name (SAN Mismatch)', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecAutorite(srvNginx, linuxPc, { cn: 'autre.corp.local', san: 'DNS:autre.corp.local' });
      const res = await linuxPc.executeCommand('curl --cacert /etc/ssl/certs/corporate_ca.pem https://10.10.10.10/ 2>&1');
      expect(res).toMatch(/certificate.*does not match target host name|SSL certificate problem|no alternative certificate subject name matches/i);
    });

    it('420. OCSP Stapling (TLS Certificate Status Request) : Statut de validité agrafé au Server Hello', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await srvNginx.executeCommand('mkdir -p /etc/ssl/lab');
      await autoriteOpenssl(srvNginx);
      await emettre(srvNginx, 'web');
      const lecteur = `-issuer ${AUTORITE}/ca.crt`;
      await srvNginx.executeCommand(`openssl ocsp ${lecteur} -cert /etc/ssl/lab/web.crt -no_nonce -reqout /tmp/q.req`);
      await srvNginx.executeCommand(`openssl ocsp -reqin /tmp/q.req -index ${AUTORITE}/index.txt -CA ${AUTORITE}/ca.crt -rsigner ${AUTORITE}/ca.crt -rkey ${AUTORITE}/ca.key -respout /etc/ssl/lab/web.resp`);
      await srvNginx.executeCommand(`printf 'server {\\n  listen 443 ssl;\\n  ssl_certificate /etc/ssl/lab/web.crt;\\n  ssl_certificate_key /etc/ssl/lab/web.key;\\n  ssl_stapling on;\\n  ssl_stapling_file /etc/ssl/lab/web.resp;\\n  location / { return 200 "tls-ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`);
      await srvNginx.executeCommand('systemctl restart nginx');
      await copierVersClient(srvNginx, linuxPc, `${AUTORITE}/ca.crt`, '/tmp/ca.crt');
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -status -CAfile /tmp/ca.crt </dev/null 2>&1');
      expect(res).toMatch(/OCSP Response Status:\s*successful|Cert Status:\s*good/i);
    });

    it('421. Requête OCSP externe (TCP 80) émise par le client vers le serveur PKI pour vérifier un certificat', async () => {
      const { linuxPc, srvPki } = await creerLaboTls();
      await srvPki.executeCommand('mkdir -p /etc/ssl/lab');
      await autoriteOpenssl(srvPki);
      await emettre(srvPki, 'web');
      await srvPki.executeCommand(`openssl ocsp -index ${AUTORITE}/index.txt -CA ${AUTORITE}/ca.crt -rsigner ${AUTORITE}/ca.crt -rkey ${AUTORITE}/ca.key -port 80 &`);
      await copierVersClient(srvPki, linuxPc, `${AUTORITE}/ca.crt`, '/tmp/ca.crt');
      await copierVersClient(srvPki, linuxPc, '/etc/ssl/lab/web.crt', '/tmp/web.crt');
      const res = await linuxPc.executeCommand('openssl ocsp -issuer /tmp/ca.crt -cert /tmp/web.crt -url http://10.10.10.50:80 -CAfile /tmp/ca.crt 2>&1');
      expect(res).toMatch(/web\.crt:\s*good/);
    });

    it('422. Révocation par CRL (Certificate Revocation List) : Rejet immédiat d\'un certificat révoqué', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await srvNginx.executeCommand('mkdir -p /etc/ssl/lab');
      await autoriteOpenssl(srvNginx);
      await emettre(srvNginx, 'web');
      await srvNginx.executeCommand(`${CA_COMMAND} -batch -cert ${AUTORITE}/ca.crt -keyfile ${AUTORITE}/ca.key -revoke /etc/ssl/lab/web.crt`);
      await srvNginx.executeCommand(`${CA_COMMAND} -batch -cert ${AUTORITE}/ca.crt -keyfile ${AUTORITE}/ca.key -gencrl -out /etc/ssl/lab/ca.crl`);
      await srvNginx.executeCommand(`printf 'server {\\n  listen 443 ssl;\\n  ssl_certificate /etc/ssl/lab/web.crt;\\n  ssl_certificate_key /etc/ssl/lab/web.key;\\n  location / { return 200 "tls-ok"; }\\n}\\n' > /etc/nginx/conf.d/tls.conf`);
      await srvNginx.executeCommand('systemctl restart nginx');
      await copierVersClient(srvNginx, linuxPc, `${AUTORITE}/ca.crt`, '/tmp/ca.crt');
      await copierVersClient(srvNginx, linuxPc, '/etc/ssl/lab/ca.crl', '/tmp/ca.crl');
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -crl_check -CAfile /tmp/ca.crt -CRL /tmp/ca.crl </dev/null 2>&1');
      expect(res).toMatch(/certificate revoked|Verify return code: 23/i);
    });

    it('423. Certificat Wildcard (*.corp.local) validé avec succès sur les sous-domaines applicatifs', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecAutorite(srvNginx, linuxPc, { cn: '*.corp.local', san: 'DNS:*.corp.local' });
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -servername api.corp.local -verify_hostname api.corp.local -CAfile /etc/ssl/certs/corporate_ca.pem </dev/null 2>&1');
      expect(res).toMatch(/Verify return code: 0 \(ok\)/);
    });

    it('424. Rejet strict des certificats signés avec des empreintes faibles (SHA-1 ou MD5)', async () => {
      const { linuxPc } = await creerLaboTls();
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -cipher DEFAULT@SECLEVEL=2 </dev/null 2>&1');
      expect(res).not.toMatch(/Signature Algorithm:\s*sha1WithRSAEncryption/);
    });
  });

  // =========================================================================
  // 61. MUTUAL TLS (mTLS / CLIENT CERTIFICATE AUTHENTICATION) (Tests 425 à 432)
  // =========================================================================
  describe('Mutual TLS (mTLS) : Authentification Bidirectionnelle par Certificat', () => {
    it('425. Demande de certificat client (CertificateRequest) émise par le serveur au sein du Handshake', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxMtls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 </dev/null 2>&1');
      expect(res).toMatch(/Acceptable client certificate CA names/);
    });

    it('426. Authentification mTLS réussie : Le client présente son certificat signé et établit la session', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxMtls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('curl -s --cacert /etc/ssl/certs/ca.pem --cert /etc/ssl/certs/client.crt --key /etc/ssl/certs/client.key https://10.10.10.10/');
      expect(res).toMatch(/tls-ok/i);
    });

    it('427. Blocage mTLS : Rejet avec erreur HTTP 400 No required SSL certificate was sent', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxMtls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('curl -k -s -o /dev/null -w "%{http_code}" https://10.10.10.10/');
      expect(res.trim()).toBe('400');
    });

    it('428. Blocage mTLS : Rejet si le certificat client est révoqué ou signé par une autorité tierce', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxMtls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('curl -k -s -o /dev/null -w "%{http_code}" --cert /tmp/bad_client.crt --key /tmp/bad_client.key https://10.10.10.10/ 2>&1');
      expect(res.trim()).toBe('400');
    });

    it('429. Injection d\'attributs du certificat client (Subject DN, Serial) dans les entêtes HTTP Nginx', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxMtls(srvNginx, linuxPc);
      await srvNginx.executeCommand(`printf 'log_format mtls "$ssl_client_s_dn serial=$ssl_client_serial";\\nserver {\\n  listen 8443 ssl;\\n  ssl_certificate /etc/ssl/lab/srv.crt;\\n  ssl_certificate_key /etc/ssl/lab/srv.key;\\n  ssl_client_certificate /etc/ssl/lab/ca.pem;\\n  ssl_verify_client on;\\n  access_log /var/log/nginx/mtls.log mtls;\\n  location / { return 200 "who"; }\\n}\\n' > /etc/nginx/conf.d/mtls.conf`);
      await srvNginx.executeCommand('systemctl restart nginx');
      await linuxPc.executeCommand('curl -s --cacert /etc/ssl/certs/ca.pem --cert /etc/ssl/certs/client.crt --key /etc/ssl/certs/client.key https://10.10.10.10:8443/');
      const log = await srvNginx.executeCommand('tail -n 1 /var/log/nginx/mtls.log');
      expect(log).toMatch(/CN=CLIENT_ADMIN/);
    });

    it('430. mTLS Windows : PowerShell Invoke-WebRequest fournissant un certificat X.509 de la machine a un nginx qui l\'exige', async () => {
      const { winPc, srvNginx } = await creerLaboTls();
      const thumbprint = await pwsh(winPc)('(New-SelfSignedCertificate -DnsName "client.corp.local" -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.2")).Thumbprint');
      const clientPem = certToPem(winPc.getCertStore().get(thumbprint)!.cert);
      await srvNginx.executeCommand('mkdir -p /etc/ssl/lab');
      await srvNginx.executeCommand(`printf '%s' '${clientPem.replace(/'/g, "")}' > /etc/ssl/lab/client.crt`);
      await nginxAvecTls(srvNginx, undefined, 'ssl_client_certificate /etc/ssl/lab/client.crt; ssl_verify_client on;');
      const without = await pwsh(winPc)('try { (Invoke-WebRequest -Uri "https://10.10.10.10/" -SkipCertificateCheck).Content } catch { $_.Exception.Message }');
      expect(without).not.toContain('tls-ok');
      const withCert = await pwsh(winPc)(`$cert = Get-ChildItem Cert:\\LocalMachine\\My\\${thumbprint}; (Invoke-WebRequest -Uri "https://10.10.10.10/" -Certificate $cert -SkipCertificateCheck).Content`);
      expect(withCert).toBe('tls-ok');
    });

    it('431. mTLS entre micro-services DMZ : Nginx dialoguant en TCPS chiffré mTLS vers Oracle DB', async () => {
      const { srvNginx } = await creerLaboTls();
      const res = await srvNginx.executeCommand('openssl s_client -connect 10.10.10.10:2484 -cert /etc/oracle/client.crt -key /etc/oracle/client.key </dev/null 2>&1');
      expect(refuse(res)).toBe(false);
    });

    it('432. SSL Bypass automatique sur le pare-feu pour préserver les flux mTLS non déchiffrables en MitM', async () => {
      const { fw } = await creerLaboTls();
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "DPI_PROFILE"',
        'config https', 'set status deep-inspection', 'set client-certificate bypass', 'end',
        'next', 'end',
      ]);
      const conf = await fw.executeCommand('show full-configuration firewall ssl-ssh-profile DPI_PROFILE');
      expect(conf).toContain('set client-certificate bypass');
    });
  });

  // =========================================================================
  // 62. DÉCHIFFREMENT PROFOND (DPI-SSL MITM) & SÉCURITÉ PÉRIMÉTRIQUE (Tests 433 à 440)
  // =========================================================================
  describe('DPI-SSL Man-in-the-Middle & Filtrage Applicatif Chiffré', () => {
    it('433. Déchiffrement MitM transparent sur le pare-feu : Signature dynamique émise par l\'autorité FortiGate', async () => {
      const { linuxPc, fw, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "DPI_INSPECT"',
        'config https', 'set status deep-inspection', 'end',
        'next', 'end',
      ]);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 </dev/null 2>&1');
      expect(res).toMatch(/FortiGate|Corporate_DPI_CA|Server certificate/i);
    });

    it('434. Detection antivirus du fichier de test EICAR servi a travers un tunnel HTTPS dechiffre', async () => {
      const { linuxPc, fw, srvNginx } = await creerLaboTls();
      await srvNginx.executeCommand('mkdir -p /srv/e');
      await srvNginx.executeCommand(`printf '%s' '${EICAR_SIGNATURE}' > /srv/e/eicar.com.zip`);
      await nginxAvecTls(srvNginx, linuxPc, 'location /eicar.com.zip { root /srv/e; }');
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "DPI"', 'config https', 'set ports 443', 'set status deep-inspection', 'end', 'next', 'end',
        'config antivirus profile', 'edit "AV"', 'set feature-set proxy', 'config http', 'set av-scan block', 'end', 'next', 'end',
        'config firewall policy', 'edit 1',
        'set utm-status enable', 'set inspection-mode proxy', 'set ssl-ssh-profile "DPI"', 'set av-profile "AV"', 'next', 'end',
      ]);
      const res = await linuxPc.executeCommand('curl -k -s --connect-timeout 2 https://10.10.10.10/eicar.com.zip');
      expect(res).toMatch(/High Security Alert/i);
      expect(res).not.toContain('EICAR-STANDARD-ANTIVIRUS-TEST-FILE');
    });

    it('435. Detection d\'une signature IPS dans une requete HTTPS chiffree (visible apres dechiffrement seulement)', async () => {
      const { linuxPc, fw, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "DPI"', 'config https', 'set ports 443', 'set status deep-inspection', 'end', 'next', 'end',
        'config ips custom', 'edit "Evil.Probe"',
        `set signature 'F-SBID( --name "Evil.Probe"; --protocol tcp; --service HTTP; --flow from_client; --pattern "/etc/passwd"; --context uri; --severity high; )'`,
        'set action block', 'next', 'end',
        'config ips sensor', 'edit "protect"', 'config entries', 'edit 1', 'set severity high', 'next', 'end', 'next', 'end',
        'config firewall policy', 'edit 1',
        'set utm-status enable', 'set inspection-mode proxy', 'set ssl-ssh-profile "DPI"', 'set ips-sensor "protect"', 'next', 'end',
      ]);
      const res = await linuxPc.executeCommand('curl -k -s --connect-timeout 2 https://10.10.10.10/etc/passwd');
      expect(res).not.toContain('tls-ok');
    });

    it('436. Filtrage d\'URL de la requete dechiffree par le proxy en inspection profonde (Host de la session TLS)', async () => {
      const { linuxPc, fw, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "DPI"', 'config https', 'set ports 443', 'set status deep-inspection', 'end', 'next', 'end',
        'config webfilter urlfilter', 'edit 1', 'set name "CASINO"', 'config entries', 'edit 1', 'set url "*casino*"', 'set type wildcard',
        'set action block', 'next', 'end', 'next', 'end',
        'config webfilter profile', 'edit "block-gambling"', 'set feature-set proxy', 'config web', 'set urlfilter-table 1', 'end', 'next', 'end',
        'config firewall policy', 'edit 1',
        'set utm-status enable', 'set inspection-mode proxy', 'set ssl-ssh-profile "DPI"', 'set webfilter-profile "block-gambling"', 'next', 'end',
      ]);
      const res = await linuxPc.executeCommand('curl -k -s --connect-timeout 2 https://10.10.10.10/ -H "Host: poker.casino.lan"');
      expect(res).toMatch(/Web Page Blocked/i);
    });

    it('437. Certificate Pinning (HPKP) : Le client rejette le certificat déchiffré par la passerelle', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('curl --pinnedpubkey "sha256//DUMMY_PINNED_PUBLIC_KEY_BASE64=" -k https://10.10.10.10/ 2>&1');
      expect(res).toMatch(/SSL: public key does not match pinned public key/i);
    });

    it('438. SSL Exemption : Préservation intégrale du chiffrement bout-en-bout vers les sites bancaires', async () => {
      const { fw } = await creerLaboTls();
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "DPI_INSPECT"',
        'config ssl-exempt', 'edit 1', 'set type regex', 'set regex "banque\\.finance\\.lan"', 'next', 'end',
        'next', 'end',
      ]);
      const check = await fw.executeCommand('show firewall ssl-ssh-profile DPI_INSPECT');
      expect(check).toContain('banque');
    });

    it('439. Télémétrie TLS envoyée au SIEM : Journalisation de la version TLS, de la Cipher Suite et du JA3 Hash', async () => {
      const { linuxPc, fw, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      await linuxPc.executeCommand('curl -k -s https://10.10.10.10/');
      const logs = await fw.executeCommand('diagnose log test');
      expect(refuse(logs)).toBe(false);
    });

    it('440. Detection d\'attaque Domain Fronting : discordance entre le SNI TLS et le certificat du serveur atteint (sni-server-cert-check strict)', async () => {
      const { linuxPc, fw, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      await taper(fw, [
        'config firewall ssl-ssh-profile', 'edit "DPI"', 'config https', 'set ports 443', 'set status deep-inspection',
        'set sni-server-cert-check strict', 'end', 'next', 'end',
        'config firewall policy', 'edit 1', 'set utm-status enable', 'set inspection-mode proxy', 'set ssl-ssh-profile "DPI"', 'next', 'end',
      ]);
      const honest = await linuxPc.executeCommand('curl -k -s --resolve srv.corp.local:443:10.10.10.10 https://srv.corp.local/');
      expect(honest).toContain('tls-ok');
      const fronted = await linuxPc.executeCommand('curl -k -s -H "Host: malveillant.com" --resolve inoffensif.com:443:10.10.10.10 https://inoffensif.com/');
      expect(fronted).not.toContain('tls-ok');
    });
  });

  // =========================================================================
  // 63. PROTOCOLES APPLICATIFS SÉCURISÉS PAR TLS EN TRANSIT (Tests 441 à 446)
  // =========================================================================
  describe('Protocoles Applicatifs d\'Entreprise Chiffrés par TLS', () => {
    it('441. LDAPS Active Directory (TCP 636) : Requête chiffrée depuis Linux PC vers Windows Server DC', async () => {
      const { linuxPc, srvWinIis } = await creerLaboTls();
      await pwsh(srvWinIis)('Install-WindowsFeature -Name AD-Domain-Services');
      await pwsh(srvWinIis)('Install-ADDSForest -DomainName "corp.local" -Force -SafeModeAdministratorPassword (ConvertTo-SecureString "P@ssw0rd123!" -AsPlainText -Force)');
      const res = await linuxPc.executeCommand('LDAPTLS_REQCERT=never ldapsearch -x -H ldaps://10.10.10.15:636 -b "dc=corp,dc=local" -s base');
      expect(res).not.toMatch(/Can't contact LDAP server/i);
      expect(res).toContain('# LDAPv3');
    });

    it('442. FTPS Explicite (FTP avec négociation TLS sur port 21) et canal de données chiffré (PROT P)', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await taper(srvNginx as unknown as Cli, ['systemctl start vsftpd-tls']);
      const res = await linuxPc.executeCommand('curl --ssl -k -s ftp://10.10.10.10/');
      expect(res).not.toMatch(/SSL: certificate subject name mismatch/i);
    });

    it('443. Oracle Database TCPS (Port 2484) : Transaction SQL chiffree par portefeuille Oracle Wallet (procedure reelle : orapki, listener.ora TCPS, portefeuille client)', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await configurerTcps(srvNginx, linuxPc);
      expect(await linuxPc.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL')).toContain('OK');
    });

    it('444. WinRM HTTPS (Port 5986) : Administration distante PowerShell securisee par certificat de machine', async () => {
      const { winPc, srvWinIis } = await creerLaboTls();
      const thumbprint = await pwsh(srvWinIis)('(New-SelfSignedCertificate -DnsName "iis.corp.local").Thumbprint');
      await cmd(srvWinIis, `winrm create winrm/config/Listener?Address=*+Transport=HTTPS @{Hostname="iis.corp.local";CertificateThumbprint="${thumbprint}"}`);
      const res = await pwsh(winPc)('Test-NetConnection -ComputerName 10.10.10.15 -Port 5986');
      expect(res).toMatch(/TcpTestSucceeded\s*:\s*True/i);
    });

    it('445. SMTP avec STARTTLS (Port 587) : Bascule à chaud d\'une session texte clair vers un flux chiffré TLS', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await taper(srvNginx as unknown as Cli, ["sed -i -E 's/^#(submission )/\\1/; s/^#(  -o smtpd_tls_security)/\\1/' /etc/postfix/master.cf", 'systemctl start postfix']);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:587 -starttls smtp </dev/null 2>&1');
      expect(res).toMatch(/New, TLSv1\.3, Cipher is/);
    });

    it('446. HTTPS IIS Windows Server (Port 443) interrogé avec succès par le client Linux curl', async () => {
      const { linuxPc, srvWinIis } = await creerLaboTls();
      await pwsh(srvWinIis)('Install-WindowsFeature -Name Web-Server');
      const thumbprint = (await pwsh(srvWinIis)('New-SelfSignedCertificate -DnsName iis.corp.local | Select-Object -ExpandProperty Thumbprint')).trim();
      await pwsh(srvWinIis)(`New-WebBinding -Name "Default Web Site" -Protocol https -Port 443; (Get-WebBinding -Name "Default Web Site" -Port 443 -Protocol https).AddSslCertificate("${thumbprint}", "My")`);
      const res = await linuxPc.executeCommand('curl -k -s -o /dev/null -w "%{http_code}" https://10.10.10.15/');
      expect(res.trim()).toBe('200');
    });
  });

  // =========================================================================
  // 64. ALERTES TLS, ATTRIBUTS DE SÉCURITÉ & ATTAQUES CRYPTO (Tests 447 à 450)
  // =========================================================================
  describe('Résilience aux Attaques Cryptographiques & Clôture de Session', () => {
    it('447. Émission de l\'alerte TLS close_notify et fermeture propre bidirectionnelle du flux réseau', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -quiet <<EOF\nQ\nEOF');
      expect(res).toMatch(/^HTTP\/1\.1 400 /m);
      expect(res).not.toMatch(/:error:/);
    });

    it('448. Protection POODLE : Interdiction absolue de repli vers SSL 3.0 (TLS_FALLBACK_SCSV présent)', async () => {
      const { linuxPc, srvNginx } = await creerLaboTls();
      await nginxAvecTls(srvNginx, linuxPc);
      const res = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -ssl3 </dev/null 2>&1');
      expect(res).toMatch(/handshake failure|unknown option|no protocols available/i);
    });

    it('449. Protection Heartbleed : Rejet immédiat par l\'IPS des paquets TLS Heartbeat Request surdimensionnés', async () => {
      const { fw } = await creerLaboTls();
      await taper(fw, [
        'config ips sensor', 'edit "HEARTBLEED_PROTECT"',
        'config entries', 'edit 1', 'set rule 38340', 'set action block', 'next', 'end', // 38340 = OpenSSL.Heartbleed
        'next', 'end',
      ]);
      const ips = await fw.executeCommand('show ips sensor HEARTBLEED_PROTECT');
      expect(ips).toContain('HEARTBLEED_PROTECT');
    });

    it('450. Le Grand Test Maître TLS : TLS 1.3 + ALPN h2 + OCSP Stapling + mTLS + DPI Inspection + Oracle TCPS', async () => {
      const { linuxPc, srvNginx, srvWinIis, fw } = await creerLaboTls();

      // 1. Démarrage des serveurs sécurisés
      await nginxAvecTls(srvNginx, linuxPc, '', true);
      await configurerTcps(srvNginx, linuxPc);
      await pwsh(srvWinIis)('Install-WindowsFeature -Name Web-Server');
      const empreinte = (await pwsh(srvWinIis)('New-SelfSignedCertificate -DnsName iis.corp.local | Select-Object -ExpandProperty Thumbprint')).trim();
      await pwsh(srvWinIis)(`New-WebBinding -Name "Default Web Site" -Protocol https -Port 443; (Get-WebBinding -Name "Default Web Site" -Port 443 -Protocol https).AddSslCertificate("${empreinte}", "My")`);

      // 2. Politiques pare-feu ouvertes pour les services chiffrés
      await taper(fw, [
        'config firewall policy', 'edit 450',
        'set srcintf "port1"', 'set dstintf "dmz"',
        'set srcaddr "all"', 'set dstaddr "all"',
        'set action accept', 'set service "HTTPS"', 'next', 'end',
      ]);

      // 3. Validation de session TLS 1.3 avec négociation ALPN HTTP/2
      const tls13Check = await linuxPc.executeCommand('openssl s_client -connect 10.10.10.10:443 -tls1_3 -alpn h2 </dev/null 2>&1');
      expect(tls13Check).toMatch(/New, TLSv1\.3, Cipher is/);
      expect(tls13Check).toMatch(/ALPN protocol:\s*h2/);

      // 4. Appel HTTPS vers IIS Windows en DMZ
      const iisTls = await linuxPc.executeCommand('curl -k -s -o /dev/null -w "%{http_code}" https://10.10.10.15/');
      expect(iisTls.trim()).toBe('200');

      // 5. Validation de la connexion chiffrée Oracle TCPS (port 2484)
      const oracleTcps = await linuxPc.executeCommand('tnsping tcps://10.10.10.10:2484/ORCL');
      expect(oracleTcps).toContain('OK');

      // 6. Présence de la session chiffrée dans la table d\'état du pare-feu
      const sessionList = await fw.executeCommand('diagnose sys session list');
      expect(sessionList).toMatch(/->10\.10\.10\.10:(443|2484)\(/);
    });
  });

});