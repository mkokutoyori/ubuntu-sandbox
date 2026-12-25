import type { TutorialStep } from '@/labs/tutorial/engine';
import { dotted, ios, linux, powershell } from '@/labs/tutorial/deviceSteps';
import { MUSEUM } from './plan';
import { ALL_LOST, ENABLE_SECRET, IOS_PINGED, NO_LOSS, REPLIES } from './steps/shared';

const { admin, direction, flat, operator, reserve, servers, tickets, transit, visitors } = MUSEUM;
const SETTLE_MS = 60_000;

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
  ios(`serrure-${device}`, device, 'enable\nshow running-config | include username|enable', [/^enable secret 5 /m], { typed: ENABLE_SECRET, forbids: [/^username (?:alice|bob|carl|dave)/m] })));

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
  powershell('adele', 'PC-DIRECTION', `ping -n 3 ${direction.gateway}\ncurl.exe -s http://${servers.server}/`, [/Received = 3, Lost = 0/, /caisse et reservations/]),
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
  ios('panne', 'R-ORVALLE', 'configure terminal\ninterface GigabitEthernet0/0\nshutdown\nend', [/CONFIG_I/]),
  linux('releve', 'PC-RESEAU', `ping -c 3 -q ${operator.web}`, [/ (?:0|33.*)% packet loss/], { advanceMs: 15_000 }),
  ios('retour', 'R-ORVALLE', 'configure terminal\ninterface GigabitEthernet0/0\nno shutdown\nend', [/CONFIG_I/]),
  linux('apres-retour', 'PC-RESEAU', `ping -c 3 -q ${operator.web}`, [/ (?:0|33.*)% packet loss/], { advanceMs: SETTLE_MS }),
]);

const LOCKED = ['R-ORVALLE', 'R-SECOURS', 'R-RESERVES', 'SW-COEUR', 'SW-ACCUEIL', 'SW-ATELIER', 'SW-RESERVES'];

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-depart.json': [...theFlatNetworkWorks('00'), ...theOperatorAnswers('00'), ...theMuseumIsBlank('00')],
  '01-fin-partie-1.json': [...theFlatNetworkWorks('01'), ...theOperatorAnswers('01'), ...everyDeviceIsLocked('01', LOCKED), ...theFirstRoutersRoute('01')],
  '02-fin-partie-2.json': [...theOperatorAnswers('02'), ...theZonesWork('02'), ...theFibreCarriesTheInventory('02'), ...nothingHangsByASingleThread('02'), ...everyDeviceIsLocked('02', LOCKED)],
};
