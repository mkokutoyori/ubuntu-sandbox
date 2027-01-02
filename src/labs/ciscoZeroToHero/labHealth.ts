import type { TutorialStep } from '@/labs/tutorial/engine';
import { REPLIES } from '@/labs/tutorial/pingResults';
import { dotted, ios, linux, powershell } from '@/labs/tutorial/deviceSteps';
import { MUSEUM } from './plan';
import { ALL_LOST, ENABLE_SECRET, IOS_PINGED, NO_LOSS } from './steps/shared';

const { admin, direction, flat, operator, reserve, servers, tickets, transit, visitors } = MUSEUM;
const RESERVE_SWITCH = '10.2.0.3';
const SETTLE_MS = 60_000;
const BGP_SETTLES_MS = 260_000;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const theFlatNetworkWorks = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('voisins', 'PC-VISITEUR', `for ip in ${flat.admin} ${flat.server} ${flat.tickets} ${flat.direction}; do ping -c 2 -q $ip | grep packets; done`, [/(?:^.*, 0% packet loss.*\n?){4}/m], { advanceMs: SETTLE_MS }),
  linux('caisse', 'PC-VISITEUR', `curl -s http://${flat.server}/`, [/caisse et reservations/]),
  powershell('billetterie', 'PC-BILLETTERIE', `ping -n 2 ${flat.server}`, [REPLIES(2)]),
]);

const theOperatorAnswers = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('internet', 'SRV-INTERNET', `ping -c 2 ${operator.webSide}`, [NO_LOSS]),
  ios('operateur', 'R-FAI', 'show ip interface brief', [new RegExp(`${dotted(operator.museumSide)} +YES \\S+ +up +up`)]),
]);

const theMuseumIsBlank = (lab: string): readonly TutorialStep[] => health(lab, [
  ...['R-ORVALLE', 'R-SECOURS', 'R-RESERVES'].map((router) =>
    ios(`vierge-${router}`, router, 'enable\nshow ip interface brief', [/^GigabitEthernet0\/0 +unassigned +YES unset +administratively down down$/m])),
  ios('comptes-fantomes', 'R-ORVALLE', 'show running-config | include username', [/^username alice /m]),
  linux('dehors', 'PC-RESEAU', `ping -c 1 ${operator.web}`, [ALL_LOST]),
  ios('voisins-cdp', 'SW-COEUR', 'show cdp neighbors', [/^SW-ACCUEIL +Fas 0\/21/m, /^SW-ATELIER +Fas 0\/23/m]),
]);

const everyDeviceIsLocked = (lab: string, devices: readonly string[]): readonly TutorialStep[] => health(lab, devices.map((device) =>
  ios(`serrure-${device}`, device, 'enable\nshow running-config | include username|enable', [/^enable secret [59] /m], { typed: ENABLE_SECRET, forbids: [/^username (?:alice|bob|carl|dave)/m] })));

const theFirstRoutersRoute = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('ronde', 'PC-RESEAU', `for ip in ${flat.gateway} ${flat.core} ${flat.welcome} ${flat.workshop}; do ping -c 2 -q $ip | grep packets; done`, [/(?:^.*, [05]0?% packet loss.*\n?){4}/m]),
  ios('orvalle-internet', 'R-ORVALLE', `ping ${operator.web}`, [IOS_PINGED]),
  ios('orvalle-reserves', 'R-ORVALLE', `ping ${operator.reserve}`, [IOS_PINGED]),
  ios('operateur-reserves', 'R-FAI', 'show ip interface brief', [new RegExp(`${dotted(operator.reserveSide)} +YES \\S+ +up +up`)]),
  linux('poste-reserves', 'PC-RESERVES', `ping -c 2 ${reserve.gateway}`, [NO_LOSS]),
  linux('pas-encore-de-nat', 'PC-RESEAU', `ping -c 1 ${operator.web}`, [ALL_LOST]),
]);

const theZonesWork = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('administration', 'PC-RESEAU', `for ip in ${admin.gateway} ${admin.welcome} ${admin.workshop} ${servers.server} ${operator.web}; do ping -c 3 -q $ip | grep packets; done`, [/(?:^.*, (?:0|33.*)% packet loss.*\n?){5}/m], { advanceMs: SETTLE_MS }),
  powershell('nour', 'PC-BILLETTERIE', `ipconfig\ncurl.exe -s http://${servers.server}/\ncurl.exe -s http://${operator.web}/`, [new RegExp(dotted(tickets.network.replace(/0$/, ''))), /caisse et reservations/, /Gazette des Musees/]),
  powershell('adele', 'PC-DIRECTION', `ping -n 3 ${direction.gateway}\ncurl.exe -s http://${servers.server}/`, [REPLIES(3), /caisse et reservations/]),
  linux('visiteur', 'PC-VISITEUR', `ip -br address show eth0\ncurl -s http://${operator.web}/`, [new RegExp(dotted(visitors.network.replace(/0$/, ''))), /Gazette des Musees/]),
]);

const theFibreCarriesTheInventory = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('voisins-ospf', 'R-ORVALLE', 'enable\nshow ip ospf neighbor', [/^3\.3\.3\.3 .*FULL/m, /^2\.2\.2\.2 .*FULL/m], { typed: ENABLE_SECRET }),
  linux('inventaire', 'PC-RESERVES', `curl -s http://${servers.server}/`, [/caisse et reservations/]),
]);

const nothingHangsByASingleThread = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('agregat', 'SW-COEUR', 'enable\nshow etherchannel summary', [/^1 +Po1\(SU\) +LACP +Fa0\/21\(P\) +Fa0\/22\(P\)/m], { typed: ENABLE_SECRET }),
  ios('racine', 'SW-COEUR', 'show spanning-tree vlan 10', [/This bridge is the root/, /protocol rstp/]),
  ios('hsrp', 'R-ORVALLE', 'show standby brief', [new RegExp(`Active +local +${dotted(transit.backup)} +${dotted(transit.virtual)}`)]),
  ios('panne', 'R-ORVALLE', 'configure terminal\ninterface GigabitEthernet0/0\nshutdown\nend', [/^Enter configuration commands/m]),
  linux('releve', 'PC-RESEAU', `ping -c 3 -q ${operator.web}`, [/ (?:0|33.*)% packet loss/], { advanceMs: 15_000 }),
  ios('retour', 'R-ORVALLE', 'configure terminal\ninterface GigabitEthernet0/0\nno shutdown\nend', [/^Enter configuration commands/m]),
  linux('apres-retour', 'PC-RESEAU', `ping -c 3 -q ${operator.web}`, [/ (?:0|33.*)% packet loss/], { advanceMs: SETTLE_MS }),
]);

const everyDeviceIsAdministered = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('portes', 'PC-RESEAU', `for ip in ${admin.gateway} ${admin.welcome} ${admin.workshop} ${transit.router} ${transit.backup} ${reserve.gateway} ${RESERVE_SWITCH}; do nc -vz -w 2 $ip 22; nc -vz -w 2 $ip 23; done`, [/(?:^Connection to \S+ 22 port \[tcp\/ssh\] succeeded!\n^.*port 23 \(tcp\) failed: Connection refused\n?){7}/m]),
  linux('registre', 'PC-RESEAU', `ssh -o StrictHostKeyChecking=accept-new ${transit.router} show privilege`, [/Current privilege level is 15/], { typed: 'Ressort-Central-2027' }),
  linux('veilleur', 'SRV-MUSEE', `for ip in ${admin.gateway} ${transit.router} ${RESERVE_SWITCH}; do snmpget -v3 -l authPriv -u veilleur -a SHA -A Pendule-Auth-27 -x AES -X Pendule-Priv-27 $ip 1.3.6.1.2.1.1.5.0; done`, [/"SW-COEUR"[\s\S]*"R-ORVALLE"[\s\S]*"SW-RESERVES"/]),
  ios('heure', 'R-ORVALLE', 'show ntp status', [/Clock is synchronized/], { advanceMs: 900_000 }),
  linux('journal', 'SRV-MUSEE', `systemctl is-active rsyslog freeradius chrony; grep -c SYS-5-CONFIG_I /var/log/reseau/${transit.router}.log`, [/active\nactive\nactive\n[1-9]/]),
]);

const theGalleryIsLocked = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('galerie-fermee', 'PC-VISITEUR', `ping -c 2 ${admin.station}; ping -c 2 ${servers.server}`, [/Packet filtered[\s\S]*Packet filtered/]),
  linux('dehors-ferme', 'SRV-INTERNET', `nmap -Pn -p 22,80 ${operator.museum}`, [/^22\/tcp +filtered/m]),
  ios('prises', 'SW-ACCUEIL', 'show port-security\nshow ip dhcp snooping', [/^ +Fa0\/3 +1 .*Shutdown$/m, /Switch DHCP snooping is enabled/]),
  linux('fibre', 'PC-RESERVES', `ping -c 3 ${servers.server}`, [/ (?:0|33.*)% packet loss/]),
  ios('tunnel', 'R-RESERVES', 'show crypto isakmp sa\nshow crypto ipsec sa', [/QM_IDLE/, /#pkts encaps: [1-9]/, /#pkts decaps: [1-9]/]),
  linux('imposteur', 'PC-INTRUS', 'dhclient eth0 2>/dev/null\nip addr add 10.1.40.1/24 dev eth0; arping -c 1 -U -I eth0 10.1.40.1; ip addr del 10.1.40.1/24 dev eth0', [/Sent 1 probes/]),
  ios('imposteur-vu', 'SW-ACCUEIL', 'show logging', [/%SW_DAI-4-DHCP_SNOOPING_DENY: 1 Invalid ARPs \(Req\) on Fa0\/3/]),
]);

const theWorldSpeaksBgp = (lab: string, museumKnown: boolean): readonly TutorialStep[] => health(lab, [
  ios('monde', 'R-MONDE', 'enable\nshow ip bgp', [/^\*> 203\.0\.113\.0\/24 +198\.18\.0\.1 /m, /^\*> 198\.18\.2\.0\/24 +198\.18\.0\.2 /m, ...(museumKnown ? [/^\*> 192\.0\.2\.0\/24 +198\.18\.0\.1 .* 64501 64500 i$/m] : [])], { advanceMs: BGP_SETTLES_MS }),
]);

const theMuseumHasTwoOperators = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('sessions', 'R-ORVALLE', 'enable\nshow ip bgp summary', [/^203\.0\.113\.1 .* \d+$/m, /^10\.1\.100\.3 .* \d+$/m], { typed: ENABLE_SECRET }),
  ios('annonces', 'R-SECOURS', 'enable\nshow ip bgp neighbors 198.19.2.1 advertised-routes', [/^\*> 192\.0\.2\.0\/24/m, /^Total number of prefixes 1$/m], { typed: ENABLE_SECRET }),
  linux('sortie', 'PC-RESEAU', `curl -s -m 5 http://${operator.web}/`, [/Gazette des Musees/]),
  linux('sous-notre-nom', 'SRV-INTERNET', 'tail -1 /var/log/nginx/access.log', [/^192\.0\.2\.1 /m]),
  ios('operateur-perdu', 'R-FAI', 'enable\nconfigure terminal\ninterface GigabitEthernet0/2\nshutdown\nend', [/^Enter configuration commands/m]),
  linux('autre-operateur', 'PC-RESEAU', `curl -s -m 5 http://${operator.web}/`, [/Gazette des Musees/], { advanceMs: 185_000 }),
  ios('operateur-retrouve', 'R-FAI', 'configure terminal\ninterface GigabitEthernet0/2\nno shutdown\nend', [/^Enter configuration commands/m]),
  ios('cable-interieur', 'R-ORVALLE', 'configure terminal\ninterface GigabitEthernet0/1\nshutdown\nend', [/^Enter configuration commands/m], { advanceMs: BGP_SETTLES_MS }),
  linux('plus-de-fausse-promesse', 'PC-RESEAU', `curl -s -m 5 http://${operator.web}/`, [/Gazette des Musees/], { advanceMs: 45_000 }),
  ios('cable-rebranche', 'R-ORVALLE', 'configure terminal\ninterface GigabitEthernet0/1\nno shutdown\nend', [/^Enter configuration commands/m]),
  linux('tout-revient', 'PC-RESEAU', `curl -s -m 5 http://${operator.web}/`, [/Gazette des Musees/], { advanceMs: BGP_SETTLES_MS }),
]);

const LOCKED = ['R-ORVALLE', 'R-SECOURS', 'R-RESERVES', 'SW-COEUR', 'SW-ACCUEIL', 'SW-ATELIER', 'SW-RESERVES'];

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-depart.json': [...theFlatNetworkWorks('00'), ...theOperatorAnswers('00'), ...theMuseumIsBlank('00')],
  '01-fin-partie-1.json': [...theFlatNetworkWorks('01'), ...theOperatorAnswers('01'), ...everyDeviceIsLocked('01', LOCKED), ...theFirstRoutersRoute('01')],
  '02-fin-partie-2.json': [...theOperatorAnswers('02'), ...theZonesWork('02'), ...theFibreCarriesTheInventory('02'), ...nothingHangsByASingleThread('02'), ...everyDeviceIsLocked('02', LOCKED)],
  '03-fin-partie-3.json': [...theOperatorAnswers('03'), ...theZonesWork('03'), ...theFibreCarriesTheInventory('03'), ...nothingHangsByASingleThread('03'), ...everyDeviceIsLocked('03', LOCKED), ...everyDeviceIsAdministered('03')],
  '04-fin-partie-4.json': [...theOperatorAnswers('04'), ...theZonesWork('04'), ...theFibreCarriesTheInventory('04'), ...nothingHangsByASingleThread('04'), ...everyDeviceIsLocked('04', LOCKED), ...everyDeviceIsAdministered('04'), ...theGalleryIsLocked('04')],
  '05-deux-operateurs.json': [...theWorldSpeaksBgp('05', false), ...theZonesWork('05'), ...theFibreCarriesTheInventory('05'), ...everyDeviceIsLocked('05', LOCKED), ...everyDeviceIsAdministered('05'), ...theGalleryIsLocked('05')],
  '06-fin-partie-5.json': [...theWorldSpeaksBgp('06', true), ...theMuseumHasTwoOperators('06'), ...theFibreCarriesTheInventory('06'), ...everyDeviceIsLocked('06', LOCKED), ...everyDeviceIsAdministered('06'), ...theGalleryIsLocked('06')],
};
