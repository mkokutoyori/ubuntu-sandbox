import type { TutorialStep } from '@/labs/tutorial/engine';
import { dotted, ios, linux, powershell } from '@/labs/tutorial/deviceSteps';
import { MUSEUM } from '../plan';
import { ENABLE_SECRET, NO_LOSS, REFUSED, SAVED } from './shared';

const configure = (id: string, device: string, lines: string, expects: readonly RegExp[] = [/^Enter configuration commands/m], extra: Parameters<typeof ios>[4] = {}): TutorialStep =>
  ios(id, device, `configure terminal
${lines}
end`, expects, { ...REFUSED, ...extra });

const { admin, fibre, operator, reserve, servers, transit, visitors } = MUSEUM;
const SWITCH = admin.welcome;
const ADMIN_SECRET = 'Ressort-Central-2027';
const WATCHMAN = { auth: 'Pendule-Auth-27', priv: 'Pendule-Priv-27' };
const AS_WATCHMAN = `-v3 -l authPriv -u veilleur -a SHA -A ${WATCHMAN.auth} -x AES -X ${WATCHMAN.priv}`;

const intruder = (id: string, input: string, expects: readonly RegExp[] = [], extra: Parameters<typeof linux>[4] = {}): TutorialStep =>
  linux(id, 'PC-INTRUS', input, expects, extra);

const THINK_LIKE_THEM: readonly TutorialStep[] = [
  intruder('ch27-prise', 'ip -br addr show eth0\ndhclient -v eth0 2>&1 | tail -2\nip -br addr show eth0',
    [/bound to 10\.1\.40\./, /eth0 +UP +10\.1\.40\./]),
  intruder('ch27-balayage', `nmap -sn ${visitors.network}/24`, [new RegExp(`Nmap scan report for _gateway \\(${dotted(visitors.gateway)}\\)`), /\(2 hosts up\)/], { head: 6, tail: 3 }),
  intruder('ch27-portes', `nmap -F ${visitors.gateway}\nnmap -p 22,80,1812 ${servers.server}`, [/^22\/tcp +open +ssh/m, /^80\/tcp +open +http/m, /^1812\/tcp +closed/m]),
  intruder('ch27-caisse', `curl -s http://${servers.server}/ | head -1`, [/caisse et reservations/]),
  intruder('ch27-ecoute', 'tcpdump -i eth0 -w ecoute.pcap &', [/^tcpdump: listening on eth0/m]),
  intruder('ch27-ecoute-lue', 'kill %1; sleep 1\ntcpdump -n -e -r ecoute.pcap "ether dst 01:80:c2:00:00:00" | head -2', [/STP 802\.1w/], { advanceMs: 40_000 }),
  intruder('ch27-dtp', 'tcpdump -n -v -r ecoute.pcap -c 1 "ether host 01:00:0c:cc:cc:cc"', [/DTPv1/, /Neighbor .*TLV/]),
  intruder('ch27-mac', 'ip link set eth0 down; macchanger -r eth0 | tail -1; ip link set eth0 up\ndhclient eth0 2>/dev/null; ip -br addr show eth0', [/New MAC:/, /10\.1\.40\./], { advanceMs: 15_000 }),
  intruder('ch27-mac-rendu', 'ip link set eth0 down; macchanger -p eth0 | tail -1; ip link set eth0 up\ndhclient eth0 2>/dev/null; ip -br addr show eth0', [/New MAC: +02:00:00:00:01:28/, /10\.1\.40\./], { advanceMs: 15_000 }),
  ios('ch27-table', 'SW-ACCUEIL', 'show mac address-table count | include Total|40 ', [/Total Mac Addresses/], { ...REFUSED, typed: ENABLE_SECRET, logon: ENABLE_SECRET }),
];

const PORT_SECURITY: readonly TutorialStep[] = [
  configure('ch28-accueil', 'SW-ACCUEIL', [
    'interface FastEthernet0/1', 'switchport port-security', 'switchport port-security maximum 2', 'switchport port-security mac-address sticky', 'switchport port-security violation restrict',
    'interface range FastEthernet0/2 - 3', 'switchport port-security', 'switchport port-security maximum 1', 'switchport port-security mac-address sticky', 'switchport port-security violation shutdown', 'exit',
    'errdisable recovery cause psecure-violation', 'errdisable recovery interval 300',
  ].join('\n')),
  ios('ch28-etat', 'SW-ACCUEIL', 'show port-security', [/^ +Fa0\/1 +2 /m, /^ +Fa0\/3 +1 .*Shutdown$/m], REFUSED),
  linux('ch28-apprises', 'PC-VISITEUR', 'dhclient eth0 2>/dev/null; ping -c 1 10.1.40.1', [NO_LOSS], { advanceMs: 15_000 }),
  intruder('ch28-legitime', 'dhclient eth0 2>/dev/null; ping -c 1 10.1.40.1', [NO_LOSS]),
  ios('ch28-collantes', 'SW-ACCUEIL', 'show port-security address | include Sticky', [/SecureSticky/], REFUSED),
  intruder('ch28-usurpation', 'ip link set eth0 down; macchanger -m 02:22:22:22:22:02 eth0; ip link set eth0 up\narping -c 3 -I eth0 10.1.40.1', [/New MAC: +02:22:22:22:22:02/, /Sent 3 probes/], { advanceMs: 3_000 }),
  ios('ch28-violation', 'SW-ACCUEIL', 'show port-security interface FastEthernet0/3', [/Port Status +: Secure-shutdown/, /Security Violation Count +: [1-9]/], REFUSED),
  ios('ch28-journal', 'SW-ACCUEIL', 'show logging | include PSECURE|ERR_DISABLE', [/%PORT_SECURITY-2-PSECURE_VIOLATION/, /psecure-violation error detected on Fa0\/3/], REFUSED),
  intruder('ch28-rendu', 'ip link set eth0 down; macchanger -p eth0; ip link set eth0 up', [/New MAC: +02:00:00:00:01:28/]),
  configure('ch28-relever', 'SW-ACCUEIL', 'interface FastEthernet0/3\nshutdown\nno shutdown', [/changed state to up/]),
  linux('ch28-revenu', 'PC-INTRUS', 'dhclient eth0 2>/dev/null; ping -c 1 10.1.40.1', [NO_LOSS]),
];

const SNOOPING_TRUST = (trusted: readonly string[]): string[] => [
  'ip dhcp snooping', 'ip dhcp snooping vlan 10,20,40', 'no ip dhcp snooping information option',
  'ip arp inspection vlan 10,20,40',
  ...trusted.flatMap((iface) => [`interface ${iface}`, 'ip dhcp snooping trust', 'ip arp inspection trust', 'exit']),
];

const ROGUE_LEASES = [
  "cat > /etc/dhcp/dhcpd.conf <<'FIN'", 'authoritative;', `subnet ${visitors.network} netmask 255.255.255.0 {`, '  range 10.1.40.100 10.1.40.150;', '  option routers 10.1.40.66;', '}', 'FIN',
].join('\n');

const SNOOPING_AND_DAI: readonly TutorialStep[] = [
  intruder('ch29-paquet', 'dhclient eth0 2>/dev/null\napt install -y isc-dhcp-server | tail -1', [/Setting up isc-dhcp-server/]),
  intruder('ch29-faux-serveur', `${ROGUE_LEASES}\nsystemctl restart isc-dhcp-server; systemctl is-active isc-dhcp-server`, [/^active$/m]),
  linux('ch29-victime', 'PC-VISITEUR', 'dhclient -r eth0 2>/dev/null; dhclient -v eth0 2>&1 | tail -4\nip route | head -1', [/DHCPOFFER of 10\.1\.40\.1\d\d from/, /default via 10\.1\.40\.66/]),
  configure('ch29-coeur', 'SW-COEUR', SNOOPING_TRUST(['Port-channel1', 'FastEthernet0/23', 'range GigabitEthernet0/1 - 2']).join('\n')),
  configure('ch29-accueil', 'SW-ACCUEIL', [...SNOOPING_TRUST(['Port-channel1', 'FastEthernet0/24']), 'interface range FastEthernet0/1 - 3', 'ip dhcp snooping limit rate 15'].join('\n')),
  configure('ch29-atelier', 'SW-ATELIER', SNOOPING_TRUST(['range FastEthernet0/23 - 24']).join('\n')),
  ios('ch29-etat', 'SW-ACCUEIL', 'show ip dhcp snooping', [/Switch DHCP snooping is enabled/, /^10,20,40$/m, /Port-channel1 +yes/m], { ...REFUSED, tail: 0, head: 20 }),
  linux('ch29-bail', 'PC-VISITEUR', 'dhclient -r eth0 2>/dev/null; dhclient -v eth0 2>&1 | tail -4\nip route | head -1', [/bound to 10\.1\.40\./, /default via 10\.1\.40\.1 /], { forbids: [/10\.1\.40\.66/] }),
  ios('ch29-journal', 'SW-ACCUEIL', 'show logging | include DHCP_SNOOPING', [/DHCP_SNOOPING_UNTRUSTED_PORT/], { ...REFUSED, tail: 2, head: 0 }),
  powershell('ch29-nour', 'PC-BILLETTERIE', 'ipconfig /renew | findstr IPv4', [/10\.1\.10\./]),
  powershell('ch29-adele', 'PC-DIRECTION', 'ipconfig /renew | findstr IPv4', [/10\.1\.20\./]),
  ios('ch29-liaison', 'SW-ACCUEIL', 'show ip dhcp snooping binding', [/02:00:00:00:00:78 +10\.1\.40\.\d+ +\d+ +dynamic +40 +FastEthernet0\/2/], REFUSED),
  ios('ch29-dai', 'SW-ACCUEIL', 'show ip arp inspection interfaces | include Fa0/1 |Po1 ', [/Fa0\/1 +Untrusted/], REFUSED),
  intruder('ch29-arp-menteur', 'systemctl stop isc-dhcp-server\nip addr add 10.1.40.1/24 dev eth0\narping -c 2 -U -I eth0 10.1.40.1\nip addr del 10.1.40.1/24 dev eth0', [/ARPING 10\.1\.40\.1 from 10\.1\.40\.1 eth0/, /Sent 2 probes/]),
  linux('ch29-cache-sain', 'PC-VISITEUR', 'dhclient -v eth0 2>&1 | tail -1\nping -c 1 10.1.40.1\nip neigh show 10.1.40.1', [new RegExp(`10\\.1\\.40\\.1 dev eth0 lladdr ${dotted('02:00:00:00:00:26')}`), NO_LOSS]),
  ios('ch29-stats', 'SW-ACCUEIL', 'show ip arp inspection statistics | include Vlan|40 ', [/^ 40 +\d+ +[1-9]/m], REFUSED),
  ios('ch29-journal-dai', 'SW-ACCUEIL', 'show logging | include SW_DAI', [/%SW_DAI-4-DHCP_SNOOPING_DENY: 1 Invalid ARPs \(Req\) on Fa0\/3, vlan 40/], { ...REFUSED, tail: 1, head: 0 }),
];

const GUARD_STP: readonly TutorialStep[] = [
  ios('ch30-libres', 'SW-ACCUEIL', 'show interfaces status | include notconnect', [/^Fa0\/4 +notconnect +1 /m], { ...REFUSED, head: 4, tail: 0 }),
  configure('ch30-accueil', 'SW-ACCUEIL', [
    'interface range FastEthernet0/1 - 3', 'spanning-tree bpduguard enable', 'switchport nonegotiate', 'no cdp enable', 'exit',
    'interface range FastEthernet0/4 - 20', 'switchport mode access', 'switchport access vlan 999', 'shutdown', 'exit',
    'interface range GigabitEthernet0/1 - 2', 'switchport mode access', 'switchport access vlan 999', 'shutdown', 'exit',
    'errdisable recovery cause bpduguard',
  ].join('\n')),
  ios('ch30-prises', 'SW-ACCUEIL', 'show interfaces FastEthernet0/3 switchport | include Mode|Negotiation\nshow interfaces status | include disabled', [/Operational Mode: static access/, /Negotiation of Trunking: Off/, /^Fa0\/4 +disabled +999 /m], { ...REFUSED, head: 7, tail: 0 }),
  intruder('ch30-silence', 'timeout 65 tcpdump -n -i eth0 "ether host 01:00:0c:cc:cc:cc" 2>&1 | tail -3', [/^0 packets captured/m], { advanceMs: 1_000 }),
  configure('ch30-repetition', 'SW-ATELIER', 'interface FastEthernet0/24\nspanning-tree bpduguard enable'),
  ios('ch30-tombe', 'SW-ATELIER', 'show interfaces status | include err\nshow logging | include BPDUGUARD|ERR_DISABLE', [/^Fa0\/24 .*err-disabled/m, /%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port/, /%PM-4-ERR_DISABLE: bpduguard error detected on Fa0\/24/], { ...REFUSED, advanceMs: 5_000 }),
  configure('ch30-releve', 'SW-ATELIER', 'interface FastEthernet0/24\nno spanning-tree bpduguard enable\nshutdown\nno shutdown'),
  ios('ch30-releve-vu', 'SW-ATELIER', 'show spanning-tree vlan 99 | include Fa0', [/Fa0\/24 +Altn BLK/], { ...REFUSED, advanceMs: 5_000 }),
  configure('ch30-racine', 'SW-COEUR', 'interface Port-channel1\nspanning-tree guard root\nexit\ninterface FastEthernet0/23\nspanning-tree guard root'),
  ios('ch30-racine-vue', 'SW-COEUR', 'show spanning-tree vlan 10 | include root|Root ID\nshow spanning-tree inconsistentports | include Number', [/This bridge is the root/, /Number of inconsistent ports \(segments\) in the system : 0/], REFUSED),
  configure('ch30-ex-atelier', 'SW-ATELIER', [
    'interface range FastEthernet0/1 - 2', 'spanning-tree bpduguard enable', 'switchport nonegotiate', 'no cdp enable', 'exit',
    'interface range FastEthernet0/3 - 22', 'switchport mode access', 'switchport access vlan 999', 'shutdown', 'exit',
    'interface range GigabitEthernet0/1 - 2', 'switchport mode access', 'switchport access vlan 999', 'shutdown', 'exit',
    'errdisable recovery cause bpduguard',
  ].join('\n')),
  configure('ch30-ex-coeur', 'SW-COEUR', 'interface FastEthernet0/1\nspanning-tree portfast\nspanning-tree bpduguard enable\nswitchport nonegotiate\nno cdp enable\nexit\nerrdisable recovery cause bpduguard'),
];

const INTERNET_WALL = [
  'ip access-list extended ENTREE-INTERNET', 'permit icmp any any echo-reply', 'permit icmp any any unreachable', 'permit udp any eq domain any',
  'permit tcp any any established', 'deny ip 10.0.0.0 0.255.255.255 any', 'deny ip any any log', 'exit',
  'interface GigabitEthernet0/0', 'ip access-group ENTREE-INTERNET in',
];

const VISITOR_ACL: readonly TutorialStep[] = [
  configure('ch31-liste', 'SW-COEUR', [
    'ip access-list extended ISOLER-VISITEURS',
    `deny ip ${visitors.network} 0.0.0.255 ${MUSEUM.tickets.network} 0.0.0.255`,
    `deny ip ${visitors.network} 0.0.0.255 ${MUSEUM.direction.network} 0.0.0.255`,
    `deny ip ${visitors.network} 0.0.0.255 ${admin.network} 0.0.0.255`,
    `deny ip ${visitors.network} 0.0.0.255 ${servers.network} 0.0.0.255`,
    'permit ip any any', 'exit', 'interface vlan 40', 'ip access-group ISOLER-VISITEURS in',
  ].join('\n')),
  ios('ch31-lue', 'SW-COEUR', 'show ip access-lists ISOLER-VISITEURS', [/deny ip 10\.1\.40\.0 0\.0\.0\.255 10\.1\.99\.0/, /permit ip any any/], REFUSED),
  linux('ch31-visiteur-internet', 'PC-VISITEUR', `dhclient eth0 2>/dev/null\nping -c 2 ${operator.web}\ncurl -s -m 3 http://${operator.web}/ | head -1`, [NO_LOSS, /Gazette/]),
  linux('ch31-visiteur-bloque', 'PC-VISITEUR', `ping -c 2 ${admin.station}\nping -c 2 ${servers.server}`, [/Packet filtered|100% packet loss/]),
  ios('ch31-compteurs', 'SW-COEUR', 'show ip access-lists ISOLER-VISITEURS | include matches', [/deny .*\([1-9]\d* matches\)/], REFUSED),
  configure('ch31-ex-routeur', 'R-ORVALLE', INTERNET_WALL.join('\n')),
  linux('ch31-ex-sortie', 'PC-RESEAU', `ping -c 2 ${operator.web}`, [NO_LOSS]),
  linux('ch31-ex-masque', 'SRV-INTERNET', `ip addr add ${admin.station}/32 dev lo\nping -c 3 -W 1 -I ${admin.station} ${operator.museum}\nip addr del ${admin.station}/32 dev lo`, [/100% packet loss/]),
  ios('ch31-ex-lue', 'R-ORVALLE', 'show ip access-lists ENTREE-INTERNET | include established|deny ip', [/permit tcp any any established/, /deny ip 10\.0\.0\.0 0\.255\.255\.255 any \(3 matches\)/], REFUSED),
];

const ZONES = [
  'zone security INTERNE', 'zone security INTERNET',
  'class-map type inspect match-any TRAFIC-SORTANT', 'match protocol tcp', 'match protocol udp', 'match protocol icmp', 'exit',
  'policy-map type inspect DEDANS-VERS-DEHORS', 'class type inspect TRAFIC-SORTANT', 'inspect', 'exit', 'class class-default', 'drop', 'exit', 'exit',
  'zone-pair security SORTIE source INTERNE destination INTERNET', 'service-policy type inspect DEDANS-VERS-DEHORS', 'exit',
  'interface GigabitEthernet0/1', 'zone-member security INTERNE', 'exit',
  'interface GigabitEthernet0/0', 'zone-member security INTERNET',
];

const ZONE_FIREWALL: readonly TutorialStep[] = [
  configure('ch32-zones', 'R-ORVALLE', [...ZONES, 'exit', 'interface GigabitEthernet0/2', 'zone-member security INTERNE'].join('\n')),
  ios('ch32-paires', 'R-ORVALLE', 'show zone-pair security', [/Zone-pair name SORTIE/, /Source-Zone INTERNE +Destination-Zone INTERNET/], REFUSED),
  linux('ch32-sortie', 'PC-RESEAU', `curl -s -m 3 http://${operator.web}/ | head -1\nping -c 2 ${operator.web}`, [/Gazette/, NO_LOSS]),
  ios('ch32-sessions', 'R-ORVALLE', 'show policy-map type inspect zone-pair sessions | include Established Sessions|Session [0-9]', [/Number of Established Sessions = [1-9]/], REFUSED),
linux('ch32-entrant', 'SRV-INTERNET', `nmap -Pn -p 22,23,80 ${operator.museum}`, [/^22\/tcp +filtered +ssh/m, /^80\/tcp +filtered +http/m]),
  configure('ch32-ex-secours', 'R-SECOURS', [...INTERNET_WALL, 'exit', ...ZONES].join('\n')),
  ios('ch32-ex-vu', 'R-SECOURS', 'show zone-pair security\nshow ip interface GigabitEthernet0/0 | include access list', [/Zone-pair name SORTIE/, /ENTREE-INTERNET/], REFUSED),
  ios('ch32-defaut', 'R-ORVALLE', 'show policy-map type inspect zone-pair | include Drop|class-default', [/class-default/, /Drop/], REFUSED),
];

const HARDEN_ROUTER: readonly TutorialStep[] = [
  configure('ch33-services', 'R-ORVALLE', [
    'no ip http server', 'no ip http secure-server', 'no cdp run', 'no service pad', 'no ip source-route',
    'service tcp-keepalives-in', 'service tcp-keepalives-out',
    'login block-for 60 attempts 4 within 30', 'login quiet-mode access-class ADMINISTRATEURS', 'login on-failure log', 'login delay 2',
  ].join('\n')),
  ios('ch33-login', 'R-ORVALLE', 'show login', [/Router enabled to watch for login Attacks/, /more than 4 login failures occur in 30 seconds/], REFUSED),
  linux('ch33-brute', 'PC-RESEAU', `for i in 1 2 3 4 5; do ssh ${transit.router} exit 2>&1 | tail -1; done`, [/Permission denied|closed|refused/], { typed: Array(15).fill('mauvais').join('\n'), advanceMs: 1_000 }),
  ios('ch33-quiet', 'R-ORVALLE', 'show login', [/Router presently in Quiet-Mode/], REFUSED),
  linux('ch33-admin-passe', 'PC-RESEAU', `ssh ${transit.router} show clock`, [/UTC|CET/], { typed: ADMIN_SECRET }),
  configure('ch33-urpf', 'R-ORVALLE', 'interface GigabitEthernet0/0\nip verify unicast source reachable-via rx allow-default'),
  ios('ch33-urpf-vu', 'R-ORVALLE', 'show ip interface GigabitEthernet0/0 | include verif', [/IP verify source reachable-via RX, allow default/], REFUSED),
  linux('ch33-avant', 'PC-VISITEUR', `dhclient eth0 2>/dev/null\nping -q -s 1000 -c 30 -i 0.2 ${transit.router}`, [/30 packets transmitted, 30 received/]),
  configure('ch33-copp', 'R-ORVALLE', [
    'access-list 150 permit icmp any any',
    'class-map match-all PINGS', 'match access-group 150', 'exit',
    'policy-map PROTEGER-CPU', 'class PINGS', 'police 8000 conform-action transmit exceed-action drop', 'exit', 'exit',
    'control-plane', 'service-policy input PROTEGER-CPU',
  ].join('\n')),
  linux('ch33-apres', 'PC-VISITEUR', `ping -q -s 1000 -c 30 -i 0.2 ${transit.router}`, [/30 packets transmitted, \d received|30 packets transmitted, 1\d received/]),
  ios('ch33-copp-lue', 'R-ORVALLE', 'show policy-map control-plane', [/Control Plane/, /Service-policy input: PROTEGER-CPU/, /exceeded [1-9]\d* packets/], REFUSED),
  linux('ch33-admin-calme', 'PC-RESEAU', `ping -c 3 ${transit.router}`, [NO_LOSS], { advanceMs: 3_000 }),
];

const AUTH_PROTOCOLS: readonly TutorialStep[] = [
  configure('ch34-ospf-orvalle', 'R-ORVALLE', [
    'interface GigabitEthernet0/2', 'ip ospf authentication message-digest', 'ip ospf message-digest-key 1 md5 Charpente-du-Musee-1874', 'exit',
    'router ospf 1', 'area 0 authentication message-digest',
  ].join('\n')),
  ios('ch34-ospf-rompu', 'R-ORVALLE', 'show ip ospf neighbor', [/^2\.2\.2\.2 /m], { ...REFUSED, advanceMs: 45_000, forbids: [/3\.3\.3\.3/] }),
  configure('ch34-ospf-reserves', 'R-RESERVES', [
    'interface GigabitEthernet0/2', 'ip ospf authentication message-digest', 'ip ospf message-digest-key 1 md5 Charpente-du-Musee-1874', 'exit',
    'router ospf 1', 'area 0 authentication message-digest',
  ].join('\n')),
  ios('ch34-ospf-voisins', 'R-ORVALLE', 'show ip ospf neighbor', [/^3\.3\.3\.3 +\d+ +FULL\/\S+ +\S+ +10\.0\.0\.2 /m], { ...REFUSED, advanceMs: 60_000 }),
  ios('ch34-ospf-auth', 'R-RESERVES', 'show ip ospf interface GigabitEthernet0/2 | include Cryptographic|Message|authentication', [/[Mm]essage digest authentication|Cryptographic/], REFUSED),
  configure('ch34-hsrp-orvalle', 'R-ORVALLE', 'interface GigabitEthernet0/1\nstandby 1 authentication md5 key-string Beffroi-du-Musee'),
  configure('ch34-hsrp-secours', 'R-SECOURS', 'interface GigabitEthernet0/1\nstandby 1 authentication md5 key-string Beffroi-du-Musee'),
  ios('ch34-hsrp-etat', 'R-ORVALLE', 'show standby GigabitEthernet0/1', [/State is Active/, /Standby router is 10\.1\.100\.3/], { ...REFUSED, advanceMs: 15_000, head: 12, tail: 0 }),
];

const IPSEC_FIBRE: readonly TutorialStep[] = [
  ios('ch35-oreille', 'R-ORVALLE', [
    'monitor capture buffer FIBRE size 512 max-size 512 linear', 'monitor capture point ip cef OREILLE GigabitEthernet0/2 both',
    'monitor capture point associate OREILLE FIBRE', 'monitor capture point start OREILLE',
  ].join('\n'), [/^/], REFUSED),
  linux('ch35-avant', 'PC-RESERVES', `curl -s http://${servers.server}/ | head -1`, [/caisse et reservations/]),
  ios('ch35-en-clair', 'R-ORVALLE', 'monitor capture point stop OREILLE\nshow monitor capture buffer FIBRE dump | include GET|Host|html|caisse|reserv', [/GET/], REFUSED),
  configure('ch35-orvalle', 'R-ORVALLE', [
    'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256', 'group 14', 'authentication pre-share', 'lifetime 28800', 'exit',
    `crypto isakmp key Fibre-Reserves-1888 address ${fibre.reserve}`,
    'crypto ipsec transform-set RESERVES esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit',
    'ip access-list extended CHIFFRER-RESERVES', `permit ip ${MUSEUM.tickets.network.replace(/\.\d+\.0$/, '.0.0')} 0.0.255.255 ${reserve.network} 0.0.0.255`, 'exit',
    'crypto map FIBRE 10 ipsec-isakmp', `set peer ${fibre.reserve}`, 'set transform-set RESERVES', 'match address CHIFFRER-RESERVES', 'exit',
    'interface GigabitEthernet0/2', 'crypto map FIBRE',
  ].join('\n')),
  configure('ch35-reserves', 'R-RESERVES', [
    'crypto isakmp policy 10', 'encryption aes 256', 'hash sha256', 'group 14', 'authentication pre-share', 'lifetime 28800', 'exit',
    `crypto isakmp key Fibre-Reserves-1888 address ${fibre.museum}`,
    'crypto ipsec transform-set ORVALLE esp-aes 256 esp-sha256-hmac', 'mode tunnel', 'exit',
    'ip access-list extended CHIFFRER-ORVALLE', `permit ip ${reserve.network} 0.0.0.255 10.1.0.0 0.0.255.255`, 'exit',
    'crypto map FIBRE 10 ipsec-isakmp', `set peer ${fibre.museum}`, 'set transform-set ORVALLE', 'match address CHIFFRER-ORVALLE', 'exit',
    'interface GigabitEthernet0/2', 'crypto map FIBRE',
  ].join('\n')),
  linux('ch35-declenche', 'PC-RESEAU', `ping -c 3 ${reserve.desk}`, [NO_LOSS]),
  ios('ch35-isakmp', 'R-ORVALLE', 'show crypto isakmp sa', [new RegExp(`${dotted(fibre.museum)} +${dotted(fibre.reserve)} +QM_IDLE +\\d+ +ACTIVE`)], REFUSED),
  ios('ch35-ipsec', 'R-ORVALLE', 'show crypto ipsec sa | include local ident|remote ident|pkts encaps|pkts decaps|current_peer', [/#pkts encaps: [1-9]/, /#pkts decaps: [1-9]/, /remote ident .*10\.2\.0\.0/], REFUSED),
  ios('ch35-reecoute', 'R-ORVALLE', 'monitor capture buffer FIBRE clear\nmonitor capture point start OREILLE', [/^/], REFUSED),
  linux('ch35-apres', 'PC-RESERVES', `curl -s http://${servers.server}/ | head -1`, [/caisse et reservations/]),
  ios('ch35-chiffre', 'R-ORVALLE', 'monitor capture point stop OREILLE\nshow monitor capture buffer FIBRE dump', [/IPv4/], { ...REFUSED, forbids: [/caisse|GET/], head: 12, tail: 0 }),
  ios('ch35-session', 'R-ORVALLE', 'show crypto session', [/Session status: UP-ACTIVE/, new RegExp(`Peer: ${dotted(fibre.reserve)} port 500`), /Active SAs: 2/], { ...REFUSED, head: 10, tail: 0 }),
  ios('ch35-reserves-vu', 'R-RESERVES', 'show crypto ipsec sa | include pkts encaps|pkts decaps', [/#pkts encaps: [1-9]/, /#pkts decaps: [1-9]/], REFUSED),
];

const AUDIT: readonly TutorialStep[] = [
  linux('ch36-portes', 'PC-RESEAU', `for ip in ${transit.router} ${SWITCH} ${admin.workshop}; do echo "== $ip"; nmap -p 22,23,80,443 $ip | awk '/open|closed/'; done`, [/22\/tcp +open +ssh/, /23\/tcp +closed/]),
  ios('ch36-comptes', 'R-ORVALLE', 'show running-config | include ^username|enable secret|service password', [/enable secret 9 \$9\$|enable secret 5 /, /service password-encryption/], { forbids: [/alice|bob|carl|dave/] }),
  configure('ch36-scrypt', 'R-ORVALLE', 'username firmin view RONDE algorithm-type scrypt secret Ronde-de-Nuit-1874'),
  ios('ch36-scrypt-vu', 'R-ORVALLE', 'show running-config | include ^username', [/^username firmin .*secret 9 /m], { ...REFUSED, forbids: [/secret 5/] }),
  ios('ch36-vty', 'R-ORVALLE', 'show running-config | section line vty', [/transport input ssh/, /access-class ADMINISTRATEURS in/], { ...REFUSED, forbids: [/transport input (all|telnet)/] }),
  ios('ch36-snmp', 'R-ORVALLE', 'show snmp user', [/Privacy Protocol: AES128/], { ...REFUSED, forbids: [/No SNMP/] }),
  ios('ch36-accueil-l2', 'SW-ACCUEIL', 'show port-security\nshow ip dhcp snooping | include enabled\nshow ip arp inspection | include Enabled', [/Fa0\/1 /, /DHCP snooping is enabled/], { ...REFUSED, head: 24, tail: 0 }),
  linux('ch36-ssh-intrus', 'PC-INTRUS', `ssh -o ConnectTimeout=2 -o StrictHostKeyChecking=no adminreseau@${admin.gateway} 2>&1 | tail -1`, [/refused|timed out|No route/i], { typed: 'x' }),
  ios('ch36-journaux', 'R-ORVALLE', `show logging | include Logging to`, [new RegExp(`Logging to ${dotted(servers.server)}`)], REFUSED),
  ios('ch36-sauver', 'R-ORVALLE', 'write memory', [SAVED], REFUSED),
];

const GRAND_TP: readonly TutorialStep[] = [
  configure('ch37-reserves-port', 'SW-RESERVES', 'interface FastEthernet0/1\nswitchport port-security\nswitchport port-security maximum 1\nswitchport port-security mac-address sticky\nswitchport port-security violation shutdown\nspanning-tree portfast\nspanning-tree bpduguard enable'),
  configure('ch37-reserves-snoop', 'SW-RESERVES', [...SNOOPING_TRUST(['GigabitEthernet0/1']).map((l) => l.replace('vlan 10,20,40', 'vlan 1')), 'interface FastEthernet0/1', 'ip dhcp snooping limit rate 15'].join('\n')),
  linux('ch37-visage', 'PC-RESERVES', 'ip -br link show eth0', [/02:00:00:00:00:a9/]),
  configure('ch37-reserves-fixe', 'SW-RESERVES', 'arp access-list POSTE-INVENTAIRE\npermit ip host 10.2.0.10 mac host 0200.0000.00a9\nexit\nip arp inspection filter POSTE-INVENTAIRE vlan 1'),
  linux('ch37-poste', 'PC-RESERVES', `ip neigh flush dev eth0; ping -c 2 ${reserve.gateway}`, [NO_LOSS]),
  configure('ch37-reserves-acl', 'R-RESERVES', [
    'ip access-list extended ENTREE-FIBRE', 'permit esp any any', 'permit udp any any eq isakmp', 'permit ospf any any', 'permit icmp any any',
    'permit ip 10.1.0.0 0.0.255.255 10.2.0.0 0.0.0.255', 'deny ip any any log', 'exit', 'interface GigabitEthernet0/2', 'ip access-group ENTREE-FIBRE in',
  ].join('\n')),
  linux('ch37-fibre', 'PC-RESERVES', `ping -c 2 ${admin.station}`, [NO_LOSS], { advanceMs: 5_000 }),
  ios('ch37-fibre-chiffree', 'R-RESERVES', 'show crypto ipsec sa | include pkts encaps|pkts decaps', [/#pkts encaps: [1-9]/], REFUSED),
  intruder('ch37-dernier-essai', `nmap -p 22,23 ${admin.gateway}\nping -c 2 -W 1 ${servers.server}`, [/Host seems down/, /100% packet loss/]),
  linux('ch37-surveillance', 'SRV-MUSEE', `snmpget ${AS_WATCHMAN} ${transit.router} 1.3.6.1.2.1.1.5.0\ngrep -l PSECURE /var/log/reseau/*.log 2>/dev/null | head -1; echo controle-termine`, [/STRING: "R-ORVALLE/, /controle-termine/]),
  ...(['R-ORVALLE', 'R-SECOURS', 'R-RESERVES', 'SW-COEUR', 'SW-ACCUEIL', 'SW-ATELIER', 'SW-RESERVES'] as const).map((device) =>
    ios(`ch37-sauver-${device.toLowerCase()}`, device, 'write memory', [SAVED], REFUSED)),
];

export const PART_FOUR_STEPS: readonly TutorialStep[] = withFirstEnable([
  ...THINK_LIKE_THEM, ...PORT_SECURITY, ...SNOOPING_AND_DAI, ...GUARD_STP, ...VISITOR_ACL,
  ...ZONE_FIREWALL, ...HARDEN_ROUTER, ...AUTH_PROTOCOLS, ...IPSEC_FIBRE, ...AUDIT, ...GRAND_TP,
]);

function withFirstEnable(steps: readonly TutorialStep[]): readonly TutorialStep[] {
  const seen = new Set<string>();
  return steps.map((step) => {
    if (step.kind !== 'ios' || seen.has(step.device)) return step;
    seen.add(step.device);
    if (/^enable(\n|$)/.test(step.input)) return step;
    return { ...step, input: `enable\n${step.input}`, typed: step.typed ?? ENABLE_SECRET };
  });
}
