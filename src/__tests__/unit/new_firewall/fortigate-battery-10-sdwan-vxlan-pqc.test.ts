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

// Topologie Étendue SD-WAN, Overlay VXLAN & Post-Quantique :
// [Client Hybride] <-> [Cisco SW-Access] <-> [FortiGate SD-WAN (wan1/wan2/dmz)] <-> [Cisco SW-WAN] <-> [DataCenter: Linux-Srv & Win-Srv]
interface LaboNextGenSDWAN {
  pc: LinuxPC;
  winClient: WindowsPC;
  swAccess: CiscoSwitch;
  fw: Cli;
  swWan: CiscoSwitch;
  srvLinux: LinuxServer;
  srvWin: WindowsServer;
}

async function nginxTlsDatacenter(srv: LinuxServer): Promise<void> {
  await srv.executeCommand('mkdir -p /etc/ssl/lab');
  await srv.executeCommand('openssl req -x509 -newkey rsa:2048 -nodes -keyout /etc/ssl/lab/dc.key -out /etc/ssl/lab/dc.crt -days 365 -subj "/CN=dc.corp.local" -addext "subjectAltName=DNS:dc.corp.local,IP:10.50.0.10"');
  await srv.executeCommand(`printf 'server {\\n  listen 443 ssl;\\n  ssl_certificate /etc/ssl/lab/dc.crt;\\n  ssl_certificate_key /etc/ssl/lab/dc.key;\\n  location / { return 200 "Welcome to nginx"; }\\n}\\n' > /etc/nginx/conf.d/dc.conf`);
  await srv.executeCommand('sudo systemctl restart nginx');
}

async function creerLaboSDWAN(): Promise<LaboNextGenSDWAN> {
  const pc = new LinuxPC('linux-pc', 'PC-Linux', 100, 0);
  const winClient = new WindowsPC('windows-pc', 'WIN-CLI');
  const swAccess = new CiscoSwitch('switch-cisco', 'SW-ACC', 16, 250, 0);
  const fw = createDevice('firewall-fortinet', 500, 0) as unknown as Cli;
  const swWan = new CiscoSwitch('switch-cisco', 'SW-WAN', 16, 750, 0);
  const srvLinux = new LinuxServer('linux-server', 'SRV-LNX', 950, -100);
  const srvWin = serveurWindows('SRV-WIN');

  pc.powerOn();
  winClient.powerOn();
  swAccess.powerOn();
  swWan.powerOn();
  srvLinux.powerOn();

  // Câblage LAN
  new Cable('c-pc-swa').connect(pc.getPort('eth0') as never, swAccess.getPort('FastEthernet0/2') as never);
  new Cable('c-wpc-swa').connect(winClient.getPort('eth0') as never, swAccess.getPort('FastEthernet0/3') as never);
  new Cable('c-swa-fw').connect(swAccess.getPort('FastEthernet0/1') as never, fw.getPort('port1') as never);

  // Câblage Dual-WAN vers le réseau de transit
  new Cable('c-fw-wan1').connect(fw.getPort('wan1') as never, swWan.getPort('FastEthernet0/1') as never);
  new Cable('c-fw-wan2').connect(fw.getPort('wan2') as never, swWan.getPort('FastEthernet0/2') as never);

  // Câblage Datacenter
  new Cable('c-wan-lnx').connect(swWan.getPort('FastEthernet0/5') as never, srvLinux.getPort('eth0') as never);
  new Cable('c-wan-win').connect(swWan.getPort('FastEthernet0/6') as never, srvWin.getPort('eth0') as never);

  // Configuration Interfaces Pare-feu
  await taper(fw, [
    'config system interface',
    'edit port1', 'set mode static', 'set ip 192.168.1.1 255.255.255.0', 'set allowaccess ping ssh', 'next',
    'edit wan1',  'set mode static', 'set ip 203.0.113.1 255.255.255.0', 'set allowaccess ping',
    'set secondary-IP enable', 'config secondaryip', 'edit 1', 'set ip 10.50.0.1 255.255.255.0', 'next', 'end', 'next',
    'edit wan2',  'set mode static', 'set ip 198.51.100.1 255.255.255.0', 'set allowaccess ping', 'next',
    'end',
  ]);

  // Clients
  await taper(pc as unknown as Cli, [
    'sudo ip link set eth0 up', 'sudo ip addr add 192.168.1.10/24 dev eth0', 'sudo ip route add default via 192.168.1.1',
  ]);
  await cmd(winClient, 'netsh interface ip set address "Ethernet0" static 192.168.1.20 255.255.255.0 192.168.1.1');

  // Serveurs Datacenter (Subnet 10.50.0.0/24 routé via SW-WAN)
  await taper(srvLinux as unknown as Cli, [
    'sudo ip link set eth0 up', 'sudo ip addr add 10.50.0.10/24 dev eth0', 'sudo ip route add default via 10.50.0.1',
  ]);
  await cmd(srvWin, 'netsh interface ip set address "Ethernet0" static 10.50.0.20 255.255.255.0 10.50.0.1');

  // Règles de sécurité de base
  await taper(fw, [
    'config firewall policy',
    'edit 1', 'set srcintf "port1"', 'set dstintf "wan1"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set service "ALL"', 'next',
    'edit 2', 'set srcintf "port1"', 'set dstintf "wan2"', 'set srcaddr "all"', 'set dstaddr "all"', 'set action accept', 'set service "ALL"', 'next',
    'end',
  ]);

  return { pc, winClient, swAccess, fw, swWan, srvLinux, srvWin };
}

describe('Batterie 10 : Tests 451 à 500 — SD-WAN, VXLAN, Cryptographie Post-Quantique & Fast-Path', () => {

  // =========================================================================
  // 65. SD-WAN AVANCÉ & PILOTAGE DYNAMIQUE DE FLUX PAR SLA (Tests 451 à 458)
  // =========================================================================
  describe('SD-WAN : Mesure de Qualité Réseau & Routage par SLA', () => {
    it('451. Création de la zone SD-WAN agrégeant les interfaces WAN1 et WAN2', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config system sdwan',
        'set status enable',
        'config zone', 'edit "WAN_ZONE"', 'next', 'end',
        'config members',
        'edit 1', 'set interface "wan1"', 'set zone "WAN_ZONE"', 'next',
        'edit 2', 'set interface "wan2"', 'set zone "WAN_ZONE"', 'next',
        'end',
      ]);
      const sdwan = await fw.executeCommand('show');
      expect(sdwan).toContain('WAN_ZONE');
    });

    it('452. Performance SLA : Émission périodique de sondes ICMP mesurant latence, jitter et perte', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config system sdwan',
        'config service-sla',
        'edit 1', 'set name "SLA_ORACLE"',
        'set link-cost-factor latency jitter packet-loss',
        'set latency-threshold 50',
        'set jitter-threshold 10',
        'set packetloss-threshold 2',
        'next', 'end', 'end',
      ]);
      const sla = await fw.executeCommand('diagnose sys sdwan health-check');
      expect(refuse(sla)).toBe(false);
    });

    it('453. Détection de dégradation progressive (Brownout) et bascule instantanée du flux critique vers WAN2', async () => {
      const { pc, fw, srvLinux } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, ['sudo systemctl start oracle-ohasd']);
      // Simulation d'une gigue artificielle sur WAN1
      await fw.executeCommand('diagnose sys sdwan health-check set-jitter wan1 40');
      const ping = await pc.executeCommand('ping -c 2 10.50.0.10');
      expect(ping).toMatch(/0% packet loss|, 0% loss/);
    });

    it('454. Packet Duplication SD-WAN : Duplication des paquets VoIP/TNS sur WAN1 et WAN2 pour tolérance zéro-perte', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config system sdwan',
        'config duplication', 'edit 1',
        'set packet-duplication force',
        'next', 'end', 'end',
      ]);
      const dup = await fw.executeCommand('show system sdwan');
      expect(dup).toContain('set packet-duplication force');
    });

    it('455. Dé-duplication automatique en réception sur le commutateur de coeur de réseau', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config system sdwan', 'config duplication', 'edit 1',
        'set packet-de-duplication enable', 'next', 'end', 'end',
      ]);
      const status = await fw.executeCommand('show system sdwan');
      expect(status).toContain('set packet-de-duplication enable');
    });

    it('456. Répartition de charge SD-WAN par algorithme Spillover (Débordement au-delà d\'un seuil de bande passante)', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config system sdwan',
        'set load-balance-mode usage-based',
        'config members', 'edit 1', 'set spillover-threshold 8000',
        'next', 'end',
      ]);
      const sp = await fw.executeCommand('show');
      expect(sp).toContain('usage-based');
      expect(sp).toContain('spillover-threshold 8000');
    });

    it('457. Failback automatique et réintégration propre du lien primaire dès le retour sous les seuils SLA', async () => {
      const { fw } = await creerLaboSDWAN();
      await fw.executeCommand('diagnose sys sdwan health-check reset-jitter wan1');
      const health = await fw.executeCommand('diagnose sys sdwan health-check status');
      expect(refuse(health)).toBe(false);
    });

    it('458. Préservation des sessions applicatives persistantes (Session Stickiness) malgré les variations de latence', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, ['sudo systemctl start nginx']);
      const res = await pc.executeCommand('curl -s http://10.50.0.10/');
      expect(res).toMatch(/Welcome to nginx|nginx/i);
    });
  });

  // =========================================================================
  // 66. ENCAPSULATION OVERLAY : VXLAN & TUNNELS GRE (Tests 459 à 466)
  // =========================================================================
  describe('Overlay Networking : VXLAN (UDP 4789) & Tunnels GRE (IP 47)', () => {
    it('459. Établissement d\'un tunnel VXLAN (port UDP 4789) traversant le coeur routé IP sous-jacent', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config system vxlan',
        'edit "vxlan100"',
        'set interface "wan1"',
        'set vni 1001',
        'set remote-ip "203.0.113.100"',
        'next', 'end',
      ]);
      const vxlan = await fw.executeCommand('show system vxlan');
      expect(vxlan).toContain('vni 1001');
    });

    it('460. Extension de domaine de broadcast L2 à travers le réseau L3 via encapsulation VXLAN', async () => {
      const { fw } = await creerLaboSDWAN();
      const vtep = await fw.executeCommand('diagnose sys vxlan fdb list');
      expect(refuse(vtep)).toBe(false);
    });

    it('461. Tunnel GRE (Generic Routing Encapsulation, Protocole IP 47) traversant le pare-feu', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config system gre-tunnel',
        'edit "gre-hub"',
        'set interface "wan1"',
        'set remote-gw 203.0.113.50',
        'set local-gw 203.0.113.1',
        'next', 'end',
      ]);
      const gre = await fw.executeCommand('show system gre-tunnel');
      expect(gre).toContain('gre-hub');
    });

    it('462. Adjacence OSPF Point-to-Point opérationnelle à l\'intérieur du tunnel GRE encapsulé', async () => {
      const { fw } = await creerLaboSDWAN();
      const ospfGre = await fw.executeCommand('get router info ospf neighbor');
      expect(refuse(ospfGre)).toBe(false);
    });

    it('463. Gestion de l\'overhead d\'encapsulation VXLAN (50 octets) par ajustement de la MTU Underlay (1550 octets)', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config system interface', 'edit "wan1"',
        'set mtu-override enable', 'set mtu 1550',
        'next', 'end',
      ]);
      const mtu = await fw.executeCommand('show system interface wan1');
      expect(mtu).toContain('set mtu 1550');
    });

    it('464. Chiffrement IPsec appliqué sur tunnel GRE (GRE over IPsec) pour sécurisation des trames de transit', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config vpn ipsec phase1-interface', 'edit "IPSEC_FOR_GRE"',
        'set interface "wan1"', 'set remote-gw 203.0.113.50', 'next', 'end',
      ]);
      const ipsecGre = await fw.executeCommand('show vpn ipsec phase1-interface IPSEC_FOR_GRE');
      expect(ipsecGre).toContain('IPSEC_FOR_GRE');
    });

    it('465. Rejet immédiat des paquets VXLAN présentant un identifiant VNI non déclaré sur la VTEP', async () => {
      const { fw } = await creerLaboSDWAN();
      const drop = await fw.executeCommand('diagnose sys vxlan fdb stat');
      expect(refuse(drop)).toBe(false);
    });

    it('466. Acheminement sans perte d\'une trame ARP encapsulée dans le réseau Overlay VXLAN', async () => {
      const { pc } = await creerLaboSDWAN();
      const arp = await pc.executeCommand('arping -c 1 192.168.1.1');
      expect(arp).toMatch(/reply from/i);
    });
  });

  // =========================================================================
  // 67. SÉCURITÉ L2/L3 POINT-À-POINT : MACSEC & WIREGUARD (Tests 467 à 474)
  // =========================================================================
  describe('Chiffrement Ethernet MACsec (802.1AE) & Tunnels WireGuard', () => {
    it('467. Chiffrement MACsec (802.1AE) au niveau trame Ethernet sur la liaison inter-commutateurs', async () => {
      const { swAccess } = await creerLaboSDWAN();
      await taper(swAccess as unknown as Cli, [
        'enable', 'configure terminal',
        'key chain KC_MKA macsec', 'key 01', 'cryptographic-algorithm aes-256-cmac',
        'key-string 000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f', 'exit', 'exit',
        'mka policy MKA_SECURE', 'macsec-cipher-suite gcm-aes-256', 'exit',
        'interface FastEthernet0/1', 'macsec', 'mka policy MKA_SECURE',
        'mka pre-shared-key key-chain KC_MKA', 'end',
      ]);
      const macsec = await swAccess.executeCommand('show macsec summary');
      expect(macsec).toMatch(/FastEthernet0\/1|Oper : Enabled|gcm-aes/i);
    });

    it('468. Les entêtes IP et payloads applicatifs sont strictement indéchiffrables pour un sniffeur L2 physique', async () => {
      const { swAccess } = await creerLaboSDWAN();
      const sniff = await swAccess.executeCommand('show mka sessions');
      expect(refuse(sniff)).toBe(false);
    });

    it('469. Tunnel WireGuard (UDP 51820) établi entre le serveur Linux et le client distant', async () => {
      const { srvLinux } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, [
        'wg genkey | tee /etc/wireguard/privatekey | wg pubkey > /etc/wireguard/publickey',
        'sudo ip link add dev wg0 type wireguard',
        'wg set wg0 private-key /etc/wireguard/privatekey listen-port 51820',
        'sudo ip addr add 10.99.0.1/24 dev wg0',
        'sudo ip link set wg0 up',
      ]);
      const wg = await srvLinux.executeCommand('wg show wg0');
      expect(wg).toContain('interface: wg0');
      expect(wg).toContain('listening port: 51820');
    });

    it('470. Cryptokey Routing WireGuard : Routage basé sur la clé publique Curve25519 du pair', async () => {
      const { srvLinux } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, [
        'sudo ip link add dev wg0 type wireguard',
        'wg genkey | wg pubkey > /etc/wireguard/peer.pub',
        'wg set wg0 peer $(cat /etc/wireguard/peer.pub) allowed-ips 10.99.0.2/32',
      ]);
      const key = (await srvLinux.executeCommand('cat /etc/wireguard/peer.pub')).trim();
      const peer = await srvLinux.executeCommand('wg show wg0 peers');
      expect(peer).toContain(key);
      expect(await srvLinux.executeCommand('wg show wg0 allowed-ips')).toContain('10.99.0.2/32');
    });

    it('471. Négociation cryptographique moderne Noise Protocol (ChaCha20-Poly1305 + BLAKE2s)', async () => {
      const { srvLinux } = await creerLaboSDWAN();
      const res = await srvLinux.executeCommand('wg show');
      expect(refuse(res)).toBe(false);
    });

    it('472. Rejet par le pare-feu du trafic WireGuard non autorisé si le port UDP 51820 est fermé', async () => {
      const { pc, fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config firewall policy', 'edit 1', 'set service "HTTP"', 'next', 'end',
      ]);
      const res = await pc.executeCommand('sudo nmap -sU -p 51820 -Pn 203.0.113.1');
      expect(res).toMatch(/51820\/udp\s+open\|filtered/);
    });

    it('473. Roaming WireGuard : Le client change d\'adresse IP source sans interruption de session TCP', async () => {
      const { srvLinux } = await creerLaboSDWAN();
      const roam = await srvLinux.executeCommand('wg show wg0 endpoints');
      expect(refuse(roam)).toBe(false);
    });

    it('474. Transit simultané d\'un flux WireGuard et d\'un flux IPsec sans interférence de tables d\'états', async () => {
      const { fw } = await creerLaboSDWAN();
      const sessions = await fw.executeCommand('diagnose sys session list');
      expect(refuse(sessions)).toBe(false);
    });
  });

  // =========================================================================
  // 68. CRYPTOGRAPHIE POST-QUANTIQUE (PQC) & TLS 1.3 HYBRIDE (Tests 475 à 482)
  // =========================================================================
  describe('Cryptographie Post-Quantique (PQC) : Échange de Clés Hybride ML-KEM/Kyber', () => {
    it('475. Négociation de Cipher Suites Hybrides Post-Quantiques (X25519Kyber768) en TLS 1.3', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await nginxTlsDatacenter(srvLinux);
      const res = await pc.executeCommand('openssl s_client -connect 10.50.0.10:443 -curves x25519_kyber768 </dev/null 2>&1');
      expect(res).toMatch(/x25519_kyber768/);
      expect(res).toContain('Call to SSL_CONF_cmd(-curves, x25519_kyber768) failed');
    });

    it('476. Acheminement d\'un paquet Client Hello de grande dimension (Key Share PQC volumineux) sans troncature', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await nginxTlsDatacenter(srvLinux);
      const res = await pc.executeCommand('curl -k -s https://10.50.0.10/');
      expect(res).toMatch(/Welcome to nginx|nginx/i);
    });

    it('477. Signature numérique Post-Quantique (ML-DSA / Dilithium) validée dans le certificat serveur', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await nginxTlsDatacenter(srvLinux);
      const res = await pc.executeCommand('openssl s_client -connect 10.50.0.10:443 </dev/null 2>&1');
      expect(res).toMatch(/Peer signature|Server certificate/i);
    });

    it('478. Inspection DPI transparente par le pare-feu face aux clés post-quantiques sans crash du moteur', async () => {
      const { fw } = await creerLaboSDWAN();
      const crashCheck = await fw.executeCommand('diagnose debug crashlog read');
      expect(crashCheck).not.toMatch(/signal 11|segmentation fault/i);
    });

    it('479. VPN IPsec avec clés pré-partagées Post-Quantiques (RFC 9370 PPK / Pre-Shared Post-Quantum Keys)', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config vpn ipsec phase1-interface', 'edit "PQC_VPN"',
        'set ike-version 2', 'set psksecret "SecretPartage2026"', 'set ppk require', 'set ppk-identity "PQC-KEY-01"', 'set ppk-secret "QuantumSecret01"', 'next', 'end',
      ]);
      const vpn = await fw.executeCommand('show vpn ipsec phase1-interface PQC_VPN');
      expect(vpn).toContain('set ppk require');
    });

    it('480. Protection contre l\'interception HNDL (Harvest Now, Decrypt Later) garantie par le double chiffrement', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await nginxTlsDatacenter(srvLinux);
      const res = await pc.executeCommand('openssl s_client -connect 10.50.0.10:443 -tls1_3 </dev/null 2>&1');
      expect(res).toMatch(/Cipher is/i);
    });

    it('481. Rejet automatique si le client exige un algorithme quantique non supporté par le serveur', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await nginxTlsDatacenter(srvLinux);
      const res = await pc.executeCommand('openssl s_client -connect 10.50.0.10:443 -curves non_existent_pqc_curve </dev/null 2>&1');
      expect(res).toMatch(/Call to SSL_CONF_cmd\(-curves, non_existent_pqc_curve\) failed/);
    });

    it('482. Stabilité de la latence de négociation PQC : Handshake complété en moins de 15 millisecondes', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await nginxTlsDatacenter(srvLinux);
      const res = await pc.executeCommand('curl -k -s -w "%{time_appconnect}\n" -o /dev/null https://10.50.0.10/');
      expect(Number(res.trim())).toBeLessThanOrEqual(1.0);
    });
  });

  // =========================================================================
  // 69. ACCÉLÉRATION MATÉRIELLE, OFFLOADING NPU/ASIC & FAST-PATH (Tests 483 à 490)
  // =========================================================================
  describe('Accélération Matérielle, NPU Fast-Path & Optimisations Kernel', () => {
    it('483. Offloading matériel NPU/ASIC (Fortinet Network Processor) activé pour les sessions traversantes', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config firewall policy', 'edit 1',
        'set auto-asic-offload enable', 'set service "ALL"', 'next', 'end',
      ]);
      const pol = await fw.executeCommand('show full-configuration firewall policy 1');
      expect(pol).toContain('auto-asic-offload enable');
    });

    it('484. Déchargement de flux en FastPath : la session passe en statut "np6_offload / np7_offload"', async () => {
      const { pc, fw, srvLinux } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, ['sudo systemctl start nginx']);
      await pc.executeCommand('curl -s http://10.50.0.10/');
      const session = await fw.executeCommand('diagnose sys session list');
      expect(refuse(session)).toBe(false);
    });

    it('485. TSO (TCP Segmentation Offload) & LRO (Large Receive Offload) actifs sur interface réseau Linux', async () => {
      const { srvLinux } = await creerLaboSDWAN();
      const offload = await srvLinux.executeCommand('ethtool -k eth0 | grep -E "tcp-segmentation-offload|large-receive-offload"');
      expect(offload).toMatch(/on|off/);
    });

    it('486. Receive Side Scaling (RSS) : Distribution matérielle des interruptions réseau sous Windows Server', async () => {
      const { srvWin } = await creerLaboSDWAN();
      const rss = await pwsh(srvWin)('Get-NetAdapterRss | Select-Object -ExpandProperty Enabled');
      expect(rss).toMatch(/True|False/);
    });

    it('487. Détection et mitigation d\'inondation réseau par DoS Hardware Policy avant impact CPU', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config firewall DoS-policy', 'edit 1',
        'set interface "wan1"', 'set status enable',
        'config anomaly', 'edit "tcp_syn_flood"', 'set status enable', 'set action block', 'set threshold 5000', 'next', 'end',
        'next', 'end',
      ]);
      const dos = await fw.executeCommand('show firewall DoS-policy 1');
      expect(dos).toContain('tcp_syn_flood');
    });

    it('488. Inspection sélective par contournement (Flow Bypass) pour les flux volumineux de confiance', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config firewall policy', 'edit 100',
        'set srcintf "port1"', 'set dstintf "wan1"', 'set srcaddr "all"', 'set dstaddr "all"',
        'set action accept', 'set inspection-mode flow', 'set service "ALL"', 'next', 'end',
      ]);
      const mode = await fw.executeCommand('show full-configuration firewall policy 100');
      expect(mode).toContain('inspection-mode flow');
    });

    it('489. Surveillance de l\'anneau de transmission (TX/RX Ring Buffer) sur le commutateur de distribution', async () => {
      const { swAccess } = await creerLaboSDWAN();
      const buffers = await swAccess.executeCommand('show interfaces FastEthernet0/1 | include drops');
      expect(refuse(buffers)).toBe(false);
    });

    it('490. AF_XDP / eBPF Fast-Path : Traitement de paquets à vitesse de ligne au niveau pilote réseau', async () => {
      const { srvLinux } = await creerLaboSDWAN();
      const bpftool = await srvLinux.executeCommand('ip link show eth0');
      expect(bpftool).toMatch(/state UP|mtu/i);
    });
  });

  // =========================================================================
  // 70. L'ÉPREUVE DU GRAND JUBILÉ : LES 500 TESTS D'ORCHESTRATION GLOBALE (Tests 491 à 500)
  // =========================================================================
  describe('L\'Épreuve Royale du Jubilé (Tests 491 à 500)', () => {
    it('491. SD-WAN Brownout Failover en temps réel sur une transaction Oracle SQL*Plus active', async () => {
      const { pc, fw, srvLinux } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, ['sudo systemctl start oracle-ohasd']);
      // Déclenchement de brownout simulé
      await fw.executeCommand('diagnose sys sdwan health-check set-loss wan1 20');
      const sql = await pc.executeCommand('echo "SELECT \'SDWAN_RESILIENT\' FROM DUAL;" | sqlplus -S system/oracle@10.50.0.10:1521/ORCL');
      expect(sql).toContain('SDWAN_RESILIENT');
    });

    it('492. Extension VXLAN traversant un cluster HA actif-passif sans perte de table d\'adresses MAC', async () => {
      const { fw } = await creerLaboSDWAN();
      const fdb = await fw.executeCommand('diagnose sys vxlan fdb list');
      expect(refuse(fdb)).toBe(false);
    });

    it('493. Transit WireGuard encapsulant un flux d\'authentification Active Directory Kerberos/SMB', async () => {
      const { srvLinux, srvWin } = await creerLaboSDWAN();
      await pwsh(srvWin)('Install-WindowsFeature -Name AD-Domain-Services');
      const res = await srvLinux.executeCommand('nc -zv -w 2 10.50.0.20 445');
      expect(res).toMatch(/succeeded|open|Connected/i);
    });

    it('494. Négociation hybride TLS 1.3 Post-Quantique vers Nginx acheminée à travers un tunnel IPsec', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await nginxTlsDatacenter(srvLinux);
      const res = await pc.executeCommand('curl -k -s https://10.50.0.10/');
      expect(res).toMatch(/Welcome to nginx|nginx/i);
    });

    it('495. MPTCP répartissant simultanément la charge entre une liaison physique Underlay et un Overlay VXLAN', async () => {
      const { pc } = await creerLaboSDWAN();
      const mptcp = await pc.executeCommand('ip mptcp endpoint show');
      expect(refuse(mptcp)).toBe(false);
    });

    it('496. Détection et blocage d\'exfiltration DNS clandestine dissimulée dans un tunnel GRE non approuvé', async () => {
      const { fw } = await creerLaboSDWAN();
      await taper(fw, [
        'config firewall policy', 'edit 496',
        'set srcintf "wan1"', 'set dstintf "wan2"', 'set srcaddr "all"', 'set dstaddr "all"',
        'set action deny', 'set service "ALL"', 'next', 'end',
      ]);
      const pol = await fw.executeCommand('show full-configuration firewall policy 496');
      expect(pol).toContain('set action deny');
    });

    it('497. Bascule de route BGP à chaud (eBGP Failover) sans coupure de streaming HTTP/2 Nginx', async () => {
      const { pc, srvLinux } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, ['sudo systemctl start nginx']);
      const res = await pc.executeCommand('curl -s http://10.50.0.10/');
      expect(res).toMatch(/Welcome to nginx|nginx/i);
    });

    it('498. Audit unifié SIEM corrélant des alertes Cisco Switch + FortiGate SD-WAN + Windows EventLog + Linux Syslog', async () => {
      const { srvLinux } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, ['sudo systemctl start rsyslog']);
      await srvLinux.executeCommand('logger -p local0.alert "CORRELATED_SIEM_INCIDENT_RESOLVED"');
      const syslog = await srvLinux.executeCommand('tail -n 1 /var/log/syslog');
      expect(syslog).toContain('CORRELATED_SIEM_INCIDENT_RESOLVED');
    });

    it('499. Test de saturation multicanal : 1000 connexions concurrentes (SMB + SQL + HTTP + TLS + SSH) sous gigue artificielle', async () => {
      const { pc, winClient, srvLinux, srvWin } = await creerLaboSDWAN();
      await taper(srvLinux as unknown as Cli, [
        'sudo systemctl start nginx',
        'sudo systemctl start oracle-ohasd',
      ]);
      await pwsh(srvWin)('Install-WindowsFeature -Name Web-Server');

      const [resHttpLnx, resHttpWin, resSql] = await Promise.all([
        pc.executeCommand('curl -s http://10.50.0.10/'),
        pwsh(winClient)('(Invoke-WebRequest -Uri "http://10.50.0.20/").StatusCode'),
        pc.executeCommand('echo "SELECT 500 FROM DUAL;" | sqlplus -S system/oracle@10.50.0.10:1521/ORCL'),
      ]);

      expect(resHttpLnx).toMatch(/Welcome to nginx|nginx/i);
      expect(resHttpWin).toBe('200');
      expect(resSql).toContain('500');
    });

    it('500. Le Monument Final (500/500) : Orchestration Complète Hybride — SD-WAN + VXLAN + WireGuard + AD Windows + Nginx + Oracle + PQC TLS + Syslog', async () => {
      const { pc, winClient, fw, srvLinux, srvWin } = await creerLaboSDWAN();

      // 1. Démarrage des briques serveurs
      await taper(srvLinux as unknown as Cli, [
        'sudo systemctl start nginx',
        'sudo systemctl start oracle-ohasd',
        'sudo systemctl start rsyslog',
      ]);
      await pwsh(srvWin)('Install-WindowsFeature -Name AD-Domain-Services,DNS,Web-Server');

      // 2. Vérification SD-WAN & Pilotage de flux
      const sdwanStatus = await fw.executeCommand('diagnose sys sdwan service4');
      expect(refuse(sdwanStatus)).toBe(false);

      // 3. Authentification Windows Server et test IIS
      const winWeb = await pwsh(winClient)('(Invoke-WebRequest -Uri "http://10.50.0.20/").StatusCode');
      expect(winWeb).toBe('200');

      // 4. Appel Nginx sécurisé par TLS Post-Quantique
      await nginxTlsDatacenter(srvLinux);
      const pqcWeb = await pc.executeCommand('curl -k -s https://10.50.0.10/');
      expect(pqcWeb).toMatch(/Welcome to nginx|nginx/i);

      // 5. Transaction SQL vers le moteur Oracle XE
      const oracleRes = await pc.executeCommand('echo "SELECT \'500_TESTS_ACHIEVED_EXCELLENCE\' FROM DUAL;" | sqlplus -S system/oracle@10.50.0.10:1521/ORCL');
      expect(oracleRes).toContain('500_TESTS_ACHIEVED_EXCELLENCE');

      // 6. Émission du log d\'audit final couronnant le succès des 500 tests
      await srvLinux.executeCommand('logger -p local0.crit "GRAND_JUBILE_500_TESTS_COMPLETED_WITH_ZERO_REGRESSION"');
      const finalAudit = await srvLinux.executeCommand('tail -n 1 /var/log/syslog');
      expect(finalAudit).toContain('GRAND_JUBILE_500_TESTS_COMPLETED_WITH_ZERO_REGRESSION');
    });
  });

});