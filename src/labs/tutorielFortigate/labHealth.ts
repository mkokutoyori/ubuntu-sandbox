import type { TutorialStep } from '@/labs/tutorial/engine';
import { REPLIES } from '@/labs/tutorial/pingResults';
import { fortios, host, ios, powershell } from './steps/builders';

const SETTLE_MS = 60_000;
const RECEIVED = /received, 0% packet loss/;
const LOST = /100% packet loss/;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const campusBase = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('statut', 'get system status', [/^Version: FortiGate-VM64-KVM v7\.6/m], { advanceMs: SETTLE_MS }),
  ios('fai', 'show ip interface brief', [/203\.0\.113\.1/, /198\.51\.100\.1/]),
  host('admin-adresse', 'PC-ADMIN', 'ip -4 addr show eth0', [/192\.168\.10\.10\/24/]),
  host('web-local', 'SRV-WEB', 'curl -s http://127.0.0.1/', [/prise de rendez-vous/]),
  powershell('nomade-adresse', 'PORTABLE-WIN', 'ipconfig\nping -n 1 203.0.113.13', [/203\.0\.113\.14/, REPLIES(1)]),
  host('internet-local', 'INTERNET', 'curl -s http://127.0.0.1/', [/Bienvenue sur Internet/]),
]);

const lanReachesGateway = (lab: string): readonly TutorialStep[] => health(lab, [
  host('passerelle', 'PC-ADMIN', 'ping -c 2 192.168.10.1', [RECEIVED]),
]);

const policiesWork = (lab: string): readonly TutorialStep[] => health(lab, [
  host('sortie', 'PC-ADMIN', 'curl -s -m 5 http://198.51.100.10/', [/Bienvenue sur Internet/]),
  host('vip', 'INTERNET', 'curl -s -m 5 http://203.0.113.2/', [/prise de rendez-vous/]),
  host('compta-bloquee', 'PC-COMPTA', 'ping -c 2 198.51.100.10', [LOST]),
  host('dmz-vers-lan-refuse', 'SRV-WEB', 'curl -s -m 3 http://192.168.10.10/; echo "[code=$?]"', [/\[code=28\]/]),
]);

const servicesWork = (lab: string): readonly TutorialStep[] => health(lab, [
  host('dhcp-reserve', 'PC-SALLE', 'dhclient -v eth0\nip -4 addr show eth0', [/inet 192\.168\.30\.50\/24/]),
  host('dns-local', 'PC-SALLE', 'dig @192.168.30.1 srv-web.brumevent.local', [/^srv-web\.brumevent\.local\.\s+\d+\s+IN\s+A\s+192\.168\.20\.10$/m]),
  host('filtre-web', 'PC-ADMIN', 'curl -s -m 5 -H "Host: example.com" http://198.51.100.10/', [/Web Page Blocked/], { forbids: [/Bienvenue/] }),
]);

const vpnWork = (lab: string): readonly TutorialStep[] => health(lab, [
  host('vers-valmont', 'PC-ADMIN', 'ping -c 3 -W 1 10.50.0.10', [/received/], { forbids: [LOST] }),
  fortios('tunnel-valmont', 'get vpn ipsec tunnel summary', [/'VPN-Valmont' 203\.0\.113\.6:0\s+selectors\(total,up\): 1\/1/]),
  host('teletravail', 'PORTABLE', 'ipsec up siege\nping -c 3 192.168.10.10', [/^connection 'siege' established successfully$/m, /3 received, 0% packet loss/]),
  powershell('nomade-windows', 'PORTABLE-WIN', 'rasdial Siege paul.martin Clientele2026!\nping -n 3 192.168.10.10', [/Successfully connected to Siege\./, REPLIES(3)]),
  fortios('nomade-identifie', 'diagnose vpn ike gateway list name VPN-Nomades', [/paul\.martin/, /192\.168\.201\.1\d/]),
]);

const sslVpnWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  host('ipsec-bloque', 'PORTABLE', 'ipsec up siege', [/establishing connection 'siege' failed/]),
  host('ssl-vpn', 'PORTABLE', 'systemctl start openfortivpn@agence\nping -c 3 192.168.10.10', [/3 received, 0% packet loss/]),
  fortios('session', 'get vpn ssl monitor', [/marie\.durand +GRP-Teletravailleurs/, /192\.168\.202\.10/]),
]);

const ospfWork = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('voisin', 'get router info ospf neighbor', [/Full/], { advanceMs: SETTLE_MS }),
  fortios('defaut-ospf', 'get router info routing-table ospf', [/O\*E2\s+0\.0\.0\.0\/0/]),
  host('internet-par-ospf', 'PC-ADMIN', 'curl -s -m 5 http://198.51.100.10/', [/Bienvenue sur Internet/]),
]);

const logsWork = (lab: string): readonly TutorialStep[] => health(lab, [
  host('collecteur', 'PC-ADMIN', 'systemctl is-active rsyslog\ngrep -c "^module(load=\\"imudp\\")" /etc/rsyslog.conf', [/^active$/m, /^1$/m]),
  host('trafic', 'PC-ADMIN', 'curl -s -m 5 http://198.51.100.10/', [/Bienvenue sur Internet/]),
  host('reception', 'PC-ADMIN', 'sudo grep -a "type=\\"traffic\\"" /var/log/syslog | tail -n 1', [/devname="FGT-01"/], { advanceMs: 15_000 }),
]);

const troubleshootingRepaired = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('politique-3', 'show firewall policy 3', [/set name "Internet-vers-Web"/], { forbids: [/set status disable/] }),
  fortios('vip-repare', 'show firewall vip VIP-WEB', [/set mappedip "192\.168\.20\.10"/]),
]);

const hardeningWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('mots-de-passe', 'show system password-policy', [/set minimum-length 12/]),
  fortios('auditeur', 'show system admin auditeur', [/set accprofile "lecture-seule"/]),
  host('tftpd', 'PC-ADMIN', 'systemctl is-active tftpd-hpa\ngrep TFTP_OPTIONS /etc/default/tftpd-hpa', [/^active$/m, /--create/]),
  fortios('sauvegarde', 'execute backup config tftp controle-import.conf 192.168.10.10 MotDePasseSauvegarde2026', [/^(?![\s\S]*(?:Command fail|error))[\s\S]*$/i]),
  host('sauvegarde-recue', 'PC-ADMIN', 'head -n 1 /srv/tftp/controle-import.conf', [/#FGTCONFIG-ENCRYPTED-AES256-GCM/]),
]);

const SDWAN_BASE = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('operateur-a', 'show ip interface brief', [/198\.18\.1\.1/], {}, 'R-OPA'),
  ios('operateur-b', 'show ip interface brief', [/198\.18\.2\.1/], {}, 'R-OPB'),
  host('cible', 'CIBLE', 'ip -4 addr show eth0', [/100\.64\.0\.10\/24/, /100\.64\.0\.11\/24/]),
  host('client', 'PC-SD', 'ip -4 addr show eth0', [/192\.168\.40\.10\/24/]),
]);

const HA_BASE = (lab: string): readonly TutorialStep[] => health(lab, [
  host('client', 'PC-HA', 'ip -4 addr show eth0', [/192\.168\.10\.10\/24/]),
  host('serveur', 'SRV-HA', 'ip -4 addr show eth0', [/192\.168\.20\.10\/24/]),
]);

const CLAIRVAL = 'FGT-CLV';
const clairvalLogin = (gateway: string, user: string, password: string): string =>
  `curl -sS -m 5 --data-urlencode "username=${user}" --data-urlencode "password=${password}" http://${gateway}:1000/fgtauth`;

const clairvalBase = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('operateur', 'show ip interface brief', [/203\.0\.113\.17/, /198\.51\.100\.1/], {}, 'R-OPC'),
  host('sites', 'SITES', 'curl -s http://198.51.100.20/\ncurl -s http://198.51.100.30/', [/Le Journal du Port/, /espace client/]),
  host('rendez-vous', 'SRV-RDV', 'curl -s http://127.0.0.1/', [/prise de rendez-vous/]),
  host('documents', 'SRV-DOC', 'curl -s http://127.0.0.1/', [/espace documentaire/]),
  powershell('annuaire', 'SRV-AD', 'Get-ADGroupMember -Identity "GG-Guichet" | Select-Object -ExpandProperty SamAccountName', [/rosalie\.menard/]),
]);

const clairvalVlansWork = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('trunk', 'show interfaces trunk', [/Fa0\/1\s+10,20,30,40/], {}, 'SW-CLV'),
  host('passerelle-guichet', 'PC-GUICHET', 'ping -c 2 10.60.10.1', [RECEIVED]),
  host('cloison', 'PC-GUICHET', 'ping -c 2 10.60.40.10', [LOST]),
  host('visiteur-web', 'PC-VISITEUR', 'curl -s -m 5 http://actualites.example.com/', [/Le Journal du Port/]),
  host('visiteur-isole', 'PC-VISITEUR', 'ping -c 2 10.60.30.10', [LOST]),
]);

const clairvalIdentitiesWork = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('ldap', 'diagnose test authserver ldap AD-CLAIRVAL rosalie.menard Guichet#2026', [/succeeded!/, /CN=GG-Guichet/], {}, CLAIRVAL),
  host('portail', 'PC-GUICHET', 'curl -s -m 5 -i http://actualites.example.com/', [/303 See Other/]),
  host('identification', 'PC-GUICHET', `${clairvalLogin('10.60.10.1', 'rosalie.menard', 'Guichet#2026')}\ncurl -s -m 5 http://actualites.example.com/`, [/Welcome, rosalie\.menard/, /Le Journal du Port/]),
  host('reserve', 'SITES', 'tail -n 1 /var/log/nginx/access.log', [/^192\.0\.2\.10 /m]),
  host('publication', 'SITES', 'curl -s -m 5 http://192.0.2.9/\ncurl -s -m 5 http://192.0.2.9:8080/', [/prise de rendez-vous/, /espace documentaire/]),
  host('epingle', 'PC-GUICHET', 'curl -s -m 5 http://192.0.2.9/', [/prise de rendez-vous/]),
]);

const clairvalInspectionWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  host('https-inspecte', 'PC-GUICHET', 'curl -s -m 5 https://actualites.example.com/facture.txt', [/High Security Alert/]),
  host('banque-exemptee', 'PC-GUICHET', 'curl -sv -m 5 https://banque.example.net/ 2>&1', [/issuer: CN=Autorite Publique de Test/, /espace client/]),
  host('ips', 'SITES', 'curl -s -m 5 "http://192.0.2.9/lire?fichier=../../etc/passwd"; echo "[code=$?]"', [/\[code=28\]/]),
  host('ssh-refuse', 'PC-GUICHET', 'nc -w 2 198.51.100.20 8443; echo "[fin]"', [/\[fin\]/], { forbids: [/SSH-2\.0/] }),
]);

const clairvalOpeningWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  host('documents-guichet', 'PC-GUICHET', 'curl -s -m 5 http://172.16.60.20/', [/espace documentaire/]),
  host('documents-conseil', 'PC-CONSEIL', `${clairvalLogin('10.60.40.1', 'hugo.delmas', 'Conseil#2026')}\ncurl -s -m 5 http://172.16.60.20/`, [/Welcome, hugo\.delmas/], { forbids: [/espace documentaire/] }),
  host('borne-antivirus', 'PC-VISITEUR', 'curl -s -m 5 http://actualites.example.com/facture.txt', [/High Security Alert/]),
]);

const ospfRepaired = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('salle-annoncee', 'show ip route ospf', [/192\.168\.30\.0/]),
]);

const sdwanWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('sondes', 'diagnose sys sdwan health-check', [/Seq\(1 port1\): state\(alive\)/, /Seq\(2 port4\): state\(alive\)/], { advanceMs: 30_000 }, 'FGT-SD'),
  host('sortie', 'PC-SD', 'ping -c 2 100.64.0.10', [RECEIVED]),
]);

const clusterWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('grappe', 'get system ha status', [/HA Health Status: OK/, /Mode: HA A-P/, /in-sync/], { advanceMs: 20_000 }, 'FGT-B'),
  host('trafic', 'PC-HA', 'ping -c 2 192.168.20.10', [RECEIVED]),
]);

const HA_ROUTING_BASE = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('grappe', 'get system ha status', [/HA Health Status: OK/, /Primary {5}: FGT-A/, /Secondary {3}: FGT-B/, /in-sync/], { advanceMs: 60_000 }, 'FGT-A'),
  host('passerelle', 'PC-HA', 'ping -c 2 192.168.10.1', [RECEIVED]),
  host('serveur', 'SRV-REGION', 'ping -c 2 10.80.0.1', [RECEIVED]),
]);

const haRoutingWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  fortios('voisin', 'get router info ospf neighbor', [/10\.255\.80\.1 .*Full/], { advanceMs: 60_000 }, 'FGT-A'),
  fortios('noyau-copie', 'get router info kernel', [/->10\.80\.0\.0\/24 /], {}, 'FGT-B'),
  host('region', 'PC-HA', 'ping -c 2 10.80.0.10', [RECEIVED]),
  host('coupure', 'PC-HA', 'ping -c 30 10.80.0.10 | tail -n 3', [/(?:2[5-9]|30) received/], { powerSwitch: { device: 'FGT-A', to: 'off' } }),
]);

const HEADQUARTERS = 'FGT-SRG';
const OUTSIDE_SITE = 'curl -s -m 5 http://198.51.100.50/';

const headquartersBase = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('operateur-nord', 'show ip interface brief', [/198\.18\.10\.1/, /198\.51\.100\.1/], {}, 'R-OPN'),
  ios('operateur-sud', 'show ip interface brief', [/198\.18\.20\.1/, /198\.51\.100\.2/], {}, 'R-OPS'),
  host('externe', 'EXTERNE', 'curl -s http://127.0.0.1/\nip -6 addr show eth0', [/Un site sur Internet/, /2001:db8:cafe::50/]),
  host('site-public', 'SRV-PUB', 'curl -s http://127.0.0.1/', [/site public/]),
  host('adresse-supervision', 'SRV-SUP', 'ip -4 addr show eth0', [/10\.70\.10\.20\/24/]),
]);

const headquartersIpv6 = (lab: string): readonly TutorialStep[] => health(lab, [
  host('v6-sortie', 'PC-SRG', 'curl -s -m 5 "http://[2001:db8:cafe::50]/"', [/Un site sur Internet/], { advanceMs: SETTLE_MS }),
  host('v6-publication', 'EXTERNE', 'curl -s -m 5 "http://[2001:db8:70:20::10]/"', [/site public/]),
]);

const headquartersBgp = (lab: string): readonly TutorialStep[] => health(lab, [
  host('v4-sortie', 'PC-SRG', OUTSIDE_SITE, [/Un site sur Internet/], { advanceMs: 150_000 }),
  host('v4-publication', 'EXTERNE', 'curl -s -m 5 http://203.0.113.10/', [/site public/]),
  ios('pas-de-transit', 'show ip bgp', [/203\.0\.113\.0\/24/], { forbids: [/64500 64501/] }, 'R-OPS'),
]);

const headquartersVdom = (lab: string): readonly TutorialStep[] => health(lab, [
  host('filiale-sortie', 'PC-FILIALE', OUTSIDE_SITE, [/Un site sur Internet/]),
  host('filiale-cloison', 'PC-FILIALE', 'ping -c 2 10.70.10.10', [LOST]),
]);

const headquartersMonitoring = (lab: string): readonly TutorialStep[] => health(lab, [
  host('snmpv3', 'SRV-SUP', 'snmpget -v3 -l authPriv -u superviseur -a SHA-256 -A Brumevent-Auth-26 -x AES-256 -X Brumevent-Priv-26 10.70.10.1 1.3.6.1.2.1.1.5.0', [/"FGT-SRG"/]),
  host('intrus', 'PC-SRG', "sshpass -p azerty ssh -o StrictHostKeyChecking=accept-new admin@10.70.10.1 'get system status'", [/Permission denied/]),
  host('courriel', 'SRV-SUP', 'grep -c "Admin login failed" /var/mail/securite', [/^[1-9]/m], { advanceMs: SETTLE_MS }),
  host('journal', 'SRV-SUP', 'grep "Admin login failed" /var/log/fortigate.log | tail -n 1', [/FGT-SRG/]),
]);

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-depart.json': [...campusBase('00'), ...health('00', [host('sans-passerelle', 'PC-ADMIN', 'ping -c 1 192.168.10.1', [LOST])])],
  '01-reseau-de-base.json': [...campusBase('01'), ...lanReachesGateway('01'), ...health('01', [host('internet-encore-ferme', 'PC-ADMIN', 'ping -c 2 198.51.100.10', [LOST])])],
  '02-politiques-et-nat.json': [...campusBase('02'), ...lanReachesGateway('02'), ...policiesWork('02')],
  '03-services-et-inspection.json': [...campusBase('03'), ...lanReachesGateway('03'), ...policiesWork('03'), ...servicesWork('03')],
  '04-vpn-ipsec.json': [...campusBase('04'), ...policiesWork('04'), ...vpnWork('04')],
  '27-ssl-vpn.json': [...campusBase('27'), ...policiesWork('27'), ...sslVpnWorks('27')],
  '05-routage-dynamique.json': [...campusBase('05'), ...ospfWork('05'), ...vpnWork('05')],
  '06-sdwan-depart.json': [...SDWAN_BASE('06d'), ...health('06d', [fortios('usine', 'get system status', [/^Hostname: FGT-SD$/m], {}, 'FGT-SD')])],
  '06-sdwan.json': [...SDWAN_BASE('06'), ...sdwanWorks('06')],
  '07-ha-depart.json': HA_BASE('07d'),
  '07-ha.json': [...HA_BASE('07'), ...clusterWorks('07')],
  '08-journaux.json': [...campusBase('08'), ...ospfWork('08'), ...logsWork('08')],
  '09-depannage.json': [...campusBase('09'), ...ospfWork('09'), ...policiesWork('09'), ...troubleshootingRepaired('09')],
  '10-durcissement.json': [...campusBase('10'), ...ospfWork('10'), ...hardeningWorks('10')],
  '11-audit.json': [...campusBase('11'), ...ospfWork('11'), ...policiesWork('11'), ...vpnWork('11'), ...hardeningWorks('11')],
  '26-dossier-audit.json': [...campusBase('26'), ...ospfWork('26'), ...policiesWork('26'), ...hardeningWorks('26'), ...health('26', [
    host('dossier-intact', 'PC-ADMIN', 'cd /root/audit && sha256sum -c --quiet empreintes.sha256 && ls preuves | wc -l', [/^8$/m]),
  ])],
  '12-clairval-depart.json': [...clairvalBase('12'), ...health('12', [
    fortios('usine', 'get system status', [/^Version: FortiGate-VM64-KVM v7\.6/m], {}, CLAIRVAL),
    host('sans-vlan', 'PC-GUICHET', 'ping -c 1 10.60.10.1', [LOST]),
  ])],
  '13-clairval-vlan.json': [...clairvalBase('13'), ...clairvalVlansWork('13'), ...health('13', [
    host('guichet-web', 'PC-GUICHET', 'curl -s -m 5 http://actualites.example.com/', [/Le Journal du Port/]),
  ])],
  '14-clairval-identites.json': [...clairvalBase('14'), ...clairvalVlansWork('14'), ...clairvalIdentitiesWork('14')],
  '15-clairval-inspection.json': [...clairvalBase('15'), ...clairvalVlansWork('15'), ...clairvalIdentitiesWork('15'), ...clairvalInspectionWorks('15')],
  '16-clairval-tp.json': [...clairvalBase('16'), ...clairvalVlansWork('16'), ...clairvalIdentitiesWork('16'), ...clairvalInspectionWorks('16'), ...clairvalOpeningWorks('16')],
  '17-tp5-ospf.json': [...campusBase('17'), ...ospfWork('17'), ...ospfRepaired('17')],
  '18-tp5-sdwan.json': [...SDWAN_BASE('18'), ...sdwanWorks('18'), ...health('18', [
    host('sauvegarde-par-b', 'PC-SD', 'traceroute -n -I -m 4 100.64.0.11', [/198\.18\.2\.1/]),
  ])],
  '19-tp5-ha.json': [...HA_BASE('19'), ...clusterWorks('19'), ...health('19', [
    fortios('regle-repliquee', 'show firewall policy 2', [/DMZ-vers-LAN-interdit/], {}, 'FGT-A'),
  ])],
  '20-siege-depart.json': [...headquartersBase('20'), ...health('20', [
    fortios('usine', 'get system status', [/^Version: FortiGate-VM64-KVM v7\.6/m], {}, HEADQUARTERS),
    host('sans-passerelle', 'PC-SRG', 'ping -c 1 10.70.10.1', [LOST]),
  ])],
  '21-siege-ipv6.json': [...headquartersBase('21'), ...headquartersIpv6('21')],
  '22-siege-bgp.json': [...headquartersBase('22'), ...headquartersIpv6('22'), ...headquartersBgp('22')],
  '23-siege-vdom.json': [...headquartersBase('23'), ...headquartersIpv6('23'), ...headquartersBgp('23'), ...headquartersVdom('23')],
  '24-siege-supervision.json': [...headquartersBase('24'), ...headquartersIpv6('24'), ...headquartersBgp('24'), ...headquartersVdom('24'), ...headquartersMonitoring('24')],
  '28-ha-routage-depart.json': [...HA_ROUTING_BASE('28'), ...health('28', [host('region-encore-inconnue', 'PC-HA', 'ping -c 1 10.80.0.10', [LOST])])],
  '29-ha-routage.json': [...HA_ROUTING_BASE('29'), ...haRoutingWorks('29')],
  '25-siege-tp.json': [...headquartersBase('25'), ...headquartersIpv6('25'), ...headquartersBgp('25'), ...headquartersVdom('25'), ...headquartersMonitoring('25')],
};
