import type { TutorialStep } from '@/labs/tutorial/engine';
import { NO_REPLY, REPLIES } from '@/labs/tutorial/pingResults';
import { dotted, ios, linux, powershell } from '@/labs/tutorial/deviceSteps';
import { MUSEUM } from '../plan';
import { ALL_LOST, CONFIGURED, ENABLE_SECRET, IOS_PINGED, NO_LOSS, REFUSED, SAVED, configure, elevated, upLine } from './shared';

const { flat, operator, reserve } = MUSEUM;
const BANNER = 'Musee des Automates - acces reserve au personnel autorise';
const TICKETS_MAC = '0200.0000.0074';
const DIRECTION_MAC = '0200.0000.0080';
const GHOSTS = ['alice', 'bob', 'carl', 'dave'] as const;
const FIRST_SETTINGS = [
  'no ip domain-lookup', ...GHOSTS.map((name) => `no username ${name}`),
  'service password-encryption', `enable secret ${ENABLE_SECRET}`, `banner motd #${BANNER}#`,
  'line console 0', 'logging synchronous', 'exec-timeout 10 0',
];

const FOREWORD: readonly TutorialStep[] = [
  linux('avant-propos-invite', 'PC-RESEAU', 'hostname', [/^pc-reseau$/m]),
];

const ONE_BIG_ROOM: readonly TutorialStep[] = [
  linux('ch01-visiteur', 'PC-VISITEUR', 'ip -br address show eth0', [new RegExp(`^eth0 +UP +${dotted(flat.visitor)}/24`, 'm')]),
  linux('ch01-appel', 'PC-VISITEUR', `nmap -sn ${flat.network}/24`, [new RegExp(`^Nmap scan report for ${dotted(flat.tickets)}$`, 'm'), /\(5 hosts up\)/]),
  linux('ch01-caisse', 'PC-VISITEUR', `curl -s http://${flat.server}/`, [/caisse et reservations/]),
  linux('ch01-portes', 'PC-VISITEUR', `nmap -F ${flat.server}`, [/^22\/tcp +open +ssh/m, /^80\/tcp +open +http/m]),
  powershell('ch01-billetterie', 'PC-BILLETTERIE', `ping -n 2 ${flat.visitor}`, [REPLIES(2)]),
  linux('ch01-dehors', 'PC-RESEAU', `ping -c 2 ${operator.web}`, [ALL_LOST]),
  linux('ch01-ex-direction', 'PC-VISITEUR', `nmap -F ${flat.direction}`, [/^Nmap scan report for/m, /^135\/tcp +open/m, /^139\/tcp +open/m, /^445\/tcp +open/m], { forbids: [/^22\/tcp/m] }),
];

const LABORATORY: readonly TutorialStep[] = [
  ios('ch02-routeur', 'R-ORVALLE', 'show ip interface brief', [/^GigabitEthernet0\/0 +unassigned +YES unset +administratively down down$/m]),
  ios('ch02-version', 'R-ORVALLE', 'show version', [/^Cisco IOS Software, C2900/m, /^3 Gigabit Ethernet interfaces$/m]),
  ios('ch02-commutateur', 'SW-COEUR', 'show interfaces status', [/^Fa0\/1 .*connected +1 /m, /^Fa0\/21 .*connected/m], { head: 5, tail: 7 }),
  ios('ch02-voisins', 'SW-COEUR', 'show cdp neighbors', [/^SW-ACCUEIL +Fas 0\/21/m, /^SW-ATELIER +Fas 0\/23/m]),
  ios('ch02-ex-voisins', 'SW-ACCUEIL', 'show cdp neighbors', [/^SW-COEUR +Fas 0\/21/m, /^SW-ATELIER +Fas 0\/24/m]),
];

const TALKING: readonly TutorialStep[] = [
  ios('ch03-aide', 'R-ORVALLE', '?', [/^ {2}enable +Turn on privileged commands$/m], { head: 8, tail: 6 }),
  ios('ch03-refus', 'R-ORVALLE', 'configure terminal', [/^ +\^\n% Invalid input detected at '\^' marker\.$/m]),
  ios('ch03-enable', 'R-ORVALLE', 'enable\nshow privilege', [/^Current privilege level is 15$/m]),
  ios('ch03-aide-show', 'R-ORVALLE', 'show ip ro?', [/route/]),
  ios('ch03-aide-suite', 'R-ORVALLE', 'show ip interface ?', [/brief/], { head: 6, tail: 3 }),
  ios('ch03-abrege', 'R-ORVALLE', 'sh ip int br', [/^GigabitEthernet0\/2 +unassigned/m]),
  ios('ch03-ambigu', 'R-ORVALLE', 'sh ip i', [/% Ambiguous command: {2}"sh ip i"/]),
  ios('ch03-incomplet', 'R-ORVALLE', 'show ip', [/% Incomplete command\./]),
  ios('ch03-faute', 'R-ORVALLE', 'show ip interfaze brief', [/\^\n% Invalid input detected at '\^' marker\./]),
  ios('ch03-tiroirs', 'R-ORVALLE', "configure terminal\ninterface GigabitEthernet0/0\ndescription Vers l'operateur\nexit\nend", [CONFIGURED], REFUSED),
  ios('ch03-do', 'R-ORVALLE', 'configure terminal\ninterface GigabitEthernet0/0\ndo show interfaces description\nno description\nend', [/^Gi0\/0 +admin down +down +Vers l'operateur$/m], REFUSED),
  ios('ch03-filtre', 'R-ORVALLE', 'show running-config | include interface\nshow running-config | section interface GigabitEthernet0/1', [/^interface GigabitEthernet0\/2$/m, /^ shutdown$/m], REFUSED),
  ios('ch03-ex', 'SW-COEUR', 'enable\nshow interfaces status | include 0/2[1-4]', [/^Fa0\/24 .*notconnect/m], REFUSED),
];

const FIRST_CONFIGURATION: readonly TutorialStep[] = [
  ios('ch04-comptes', 'R-ORVALLE', 'show running-config | include username', [/^username alice secret 5 /m, /^username dave secret 5 /m], REFUSED),
  configure('ch04-menage', 'R-ORVALLE', GHOSTS.map((name) => `no username ${name}`).join('\n')),
  configure('ch04-mots-de-passe', 'R-ORVALLE', 'enable password orvalle'),
  ios('ch04-en-clair', 'R-ORVALLE', 'show running-config | include enable', [/^enable password orvalle$/m], REFUSED),
  configure('ch04-type7', 'R-ORVALLE', 'service password-encryption'),
  ios('ch04-type7-lecture', 'R-ORVALLE', 'show running-config | include enable', [/^enable password 7 [0-9A-F]+$/m], { ...REFUSED, capture: { TYPE7: /^enable password 7 ([0-9A-F]+)$/m } }),
  configure('ch04-secret', 'R-ORVALLE', `no enable password\nenable secret ${ENABLE_SECRET}`),
  ios('ch04-secret-lecture', 'R-ORVALLE', 'show running-config | include enable', [/^enable secret 5 \$1\$/m], { forbids: [/orvalle|password 7/] }),
  ios('ch04-porte-fermee', 'R-ORVALLE', 'disable\nenable\nshow privilege', [/^Current privilege level is 15$/m], { typed: ENABLE_SECRET, forbids: [/denied|Bad secrets/] }),
  ios('ch04-faute-de-frappe', 'R-ORVALLE', 'shwo clock', [/Translating "shwo"/]),
  configure('ch04-confort', 'R-ORVALLE', `no ip domain-lookup\nbanner motd #${BANNER}#\nline console 0\nlogging synchronous\nexec-timeout 10 0`),
  ios('ch04-deux-memoires', 'R-ORVALLE', 'show startup-config', [/startup-config is not present/]),
  ios('ch04-sauver', 'R-ORVALLE', 'copy running-config startup-config', [SAVED]),
  ios('ch04-sauve', 'R-ORVALLE', 'show startup-config | include hostname|enable|banner', [/^hostname R-ORVALLE$/m, /^enable secret 5 /m]),
  ios('ch04-ex-config', 'SW-COEUR', `configure terminal\n${FIRST_SETTINGS.join('\n')}\nend\nwrite memory`, [SAVED], REFUSED),
  ios('ch04-ex-verif', 'SW-COEUR', 'show running-config | include username|enable|domain', [/^enable secret 5 /m, /^no ip domain[- ]lookup$/m], { forbids: [/^username/m] }),
];

const SWITCHING: readonly TutorialStep[] = [
  ios('ch05-table', 'SW-COEUR', 'show mac address-table', [/^Total Mac Addresses for this criterion: \d+$/m], REFUSED),
  ios('ch05-vider', 'SW-COEUR', 'clear mac address-table dynamic', [/^$/], REFUSED),
  linux('ch05-parler', 'PC-RESEAU', `ping -c 1 ${flat.server}\nip neigh show ${flat.server}`, [NO_LOSS, new RegExp(`^${dotted(flat.server)} dev eth0 lladdr [0-9a-f:]{17} `, 'm')], { capture: { MAC_SERVEUR: /lladdr ([0-9a-f:]{17})/ } }),
  ios('ch05-apprise', 'SW-COEUR', 'show mac address-table', [/DYNAMIC +Fa0\/1$/m, /DYNAMIC +Fa0\/23$/m], REFUSED),
  linux('ch05-chasse-mac', 'PC-RESEAU', `ping -c 1 ${flat.tickets}\nip neigh show ${flat.tickets}`, [NO_LOSS, /lladdr 02:00:00:00:00:74/]),
  ios('ch05-chasse-coeur', 'SW-COEUR', `show mac address-table address ${TICKETS_MAC}`, [/DYNAMIC +Fa0\/21$/m], REFUSED),
  elevated('ch05-chasse-accueil', 'SW-ACCUEIL', `show mac address-table address ${TICKETS_MAC}`, [/DYNAMIC +Fa0\/1$/m]),
  ios('ch05-descriptions', 'SW-ATELIER', 'enable\nconfigure terminal\ninterface FastEthernet0/1\ndescription Bureau de la directrice\ninterface FastEthernet0/2\ndescription Administration du reseau\ninterface FastEthernet0/23\ndescription Vers SW-COEUR\ninterface FastEthernet0/24\ndescription Vers SW-ACCUEIL\nend', [CONFIGURED], REFUSED),
  ios('ch05-descriptions-lecture', 'SW-ATELIER', 'show interfaces status | include connected ', [/^Fa0\/1 +Bureau de la dir/m], REFUSED),
  configure('ch05-adresse', 'SW-COEUR', `interface vlan 1\nip address ${flat.core} ${MUSEUM.mask}\nno shutdown`),
  linux('ch05-adresse-ping', 'PC-RESEAU', `ping -c 2 ${flat.core}`, [NO_LOSS]),
  linux('ch05-ex-mac', 'SRV-MUSEE', `ping -c 1 ${flat.direction}\nip neigh show ${flat.direction}`, [NO_LOSS, /lladdr 02:00:00:00:00:80/]),
  ios('ch05-ex-coeur', 'SW-COEUR', `show mac address-table address ${DIRECTION_MAC}`, [/DYNAMIC +Fa0\/23$/m], REFUSED),
  ios('ch05-ex-atelier', 'SW-ATELIER', `show mac address-table address ${DIRECTION_MAC}`, [/DYNAMIC +Fa0\/1$/m], REFUSED),
];

const ROUTING: readonly TutorialStep[] = [
  configure('ch06-interne', 'R-ORVALLE', `interface GigabitEthernet0/1\ndescription Reseau du musee\nip address ${flat.gateway} ${MUSEUM.mask}\nno shutdown`, [/Interface GigabitEthernet0\/1, changed state to up/]),
  configure('ch06-externe', 'R-ORVALLE', `interface GigabitEthernet0/0\ndescription Operateur\nip address ${operator.museum} ${operator.museumMask}\nno shutdown`, [/Interface GigabitEthernet0\/0, changed state to up/]),
  ios('ch06-verif', 'R-ORVALLE', 'show ip interface brief', [upLine('GigabitEthernet0/0', operator.museum), upLine('GigabitEthernet0/1', flat.gateway)], REFUSED),
  ios('ch06-ping-voisin', 'R-ORVALLE', `ping ${operator.museumSide}`, [IOS_PINGED]),
  ios('ch06-table', 'R-ORVALLE', 'show ip route', [/^Gateway of last resort is not set$/m, /^C +192\.168\.1\.0\/24 is directly connected, GigabitEthernet0\/1$/m]),
  ios('ch06-ping-loin', 'R-ORVALLE', `ping ${operator.web}`, [/^Success rate is 0 percent/m]),
  configure('ch06-defaut', 'R-ORVALLE', `ip route 0.0.0.0 0.0.0.0 ${operator.museumSide}`),
  ios('ch06-defaut-ping', 'R-ORVALLE', `show ip route static\nping ${operator.web}`, [/^S\* +0\.0\.0\.0\/0 \[1\/0\] via 203\.0\.113\.1$/m, IOS_PINGED]),
  linux('ch06-poste', 'PC-RESEAU', `ping -c 2 ${flat.gateway}\nping -c 2 ${operator.web}`, [NO_LOSS, ALL_LOST]),
  linux('ch06-ecoute', 'SRV-INTERNET', 'tcpdump -i eth0 -n icmp -w visite.pcap &', [/^tcpdump: listening on eth0/m]),
  linux('ch06-ecoute-ping', 'PC-RESEAU', `ping -c 1 ${operator.web}`, [ALL_LOST]),
  linux('ch06-ecoute-lecture', 'SRV-INTERNET', 'kill %1\ntcpdump -n -r visite.pcap', [new RegExp(`IP ${dotted(flat.admin)} > ${dotted(operator.web)}: ICMP echo request`), new RegExp(`IP ${dotted(operator.web)} > ${dotted(flat.admin)}: ICMP echo reply`)]),
  powershell('ch06-billetterie', 'PC-BILLETTERIE', `ping -n 1 ${flat.gateway}\nping -n 1 ${operator.web}`, [REPLIES(1), NO_REPLY(1)]),
  ios('ch06-ex-reserves', 'R-RESERVES', `enable\nconfigure terminal\ninterface GigabitEthernet0/0\ndescription Operateur\nip address ${operator.reserve} ${operator.reserveMask}\nno shutdown\ninterface GigabitEthernet0/1\ndescription Reseau des Reserves\nip address ${reserve.gateway} ${MUSEUM.mask}\nno shutdown\nexit\nip route 0.0.0.0 0.0.0.0 ${operator.reserveSide}\nend`, [CONFIGURED], REFUSED),
  ios('ch06-ex-ping', 'R-RESERVES', `ping ${operator.museum}`, [IOS_PINGED]),
  linux('ch06-ex-poste', 'PC-RESERVES', `ping -c 2 ${reserve.gateway}`, [NO_LOSS]),
];

const baseline = (id: string, device: string, ...lines: string[]): TutorialStep =>
  ios(id, device, `enable\nconfigure terminal\n${[...FIRST_SETTINGS, 'exit', ...lines].join('\n')}\nend\nwrite memory`, [SAVED], REFUSED);

const switchAddress = (address: string): string[] => ['interface vlan 1', `ip address ${address} ${MUSEUM.mask}`, 'no shutdown', 'exit', `ip default-gateway ${flat.gateway}`];

const PRACTICAL: readonly TutorialStep[] = [
  ios('ch07-accueil', 'SW-ACCUEIL', `configure terminal\n${[...FIRST_SETTINGS, 'exit', ...switchAddress(flat.welcome), 'interface FastEthernet0/1', 'description Billetterie', 'interface range FastEthernet0/2 - 3', 'description Prises de la galerie', 'interface range FastEthernet0/21 - 22', 'description Vers SW-COEUR', 'interface FastEthernet0/24', 'description Vers SW-ATELIER'].join('\n')}\nend\nwrite memory`, [SAVED], REFUSED),
  ios('ch07-atelier', 'SW-ATELIER', `configure terminal\n${[...FIRST_SETTINGS, 'exit', ...switchAddress(flat.workshop)].join('\n')}\nend\nwrite memory`, [SAVED], REFUSED),
  baseline('ch07-secours', 'R-SECOURS'),
  baseline('ch07-reserves', 'R-RESERVES'),
  baseline('ch07-sw-reserves', 'SW-RESERVES', 'interface GigabitEthernet0/1', 'description Vers R-RESERVES', 'interface FastEthernet0/1', 'description Poste des Reserves'),
  ios('ch07-coeur', 'SW-COEUR', 'configure terminal\ninterface FastEthernet0/1\ndescription SRV-MUSEE\ninterface range FastEthernet0/21 - 22\ndescription Vers SW-ACCUEIL\ninterface FastEthernet0/23\ndescription Vers SW-ATELIER\ninterface GigabitEthernet0/1\ndescription Vers R-ORVALLE\ninterface GigabitEthernet0/2\ndescription Vers R-SECOURS\nend\nwrite memory', [SAVED], REFUSED),
  ios('ch07-orvalle', 'R-ORVALLE', 'write memory', [SAVED], REFUSED),
  linux('ch07-ronde', 'PC-RESEAU', `for ip in ${flat.gateway} ${flat.core} ${flat.welcome} ${flat.workshop} ${flat.server}; do echo "$ip : $(ping -c 2 -q $ip | grep packets)"; done`, [/(?:^192\.168\.1\.\d+ : .*, [05]0?% packet loss.*\n?){5}/m]),
  ios('ch07-comptes', 'SW-ATELIER', 'show running-config | include username|enable', [/^enable secret 5 /m], { forbids: [/^username/m] }),
];

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  ...FOREWORD, ...ONE_BIG_ROOM, ...LABORATORY, ...TALKING, ...FIRST_CONFIGURATION, ...SWITCHING, ...ROUTING, ...PRACTICAL,
];
