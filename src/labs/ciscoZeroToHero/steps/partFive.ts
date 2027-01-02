import type { TutorialStep } from '@/labs/tutorial/engine';
import { dotted, ios, linux } from '@/labs/tutorial/deviceSteps';
import { MUSEUM } from '../plan';
import { BGP_SECRETS, installSecondOperator } from '../secondOperator';
import { CONFIGURED, IOS_PINGED, REFUSED, SAVED, configure as configureOn, openAndConfigure as openOn } from './shared';

const { firstOperator, operator, owned, secondOperator, transit } = MUSEUM;
const SESSIONS_SETTLE_MS = 130_000;
const WEB_NETWORK = operator.webSide.replace(/1$/, '0');
const AGGREGATE_ROUTE = `ip route ${owned.network} ${MUSEUM.mask} Null0`;

const CONFIGURING = /^Enter configuration commands/m;
type Extra = Parameters<typeof ios>[4];
const show = (id: string, device: string, command: string, expects: readonly RegExp[], extra: Extra = {}): TutorialStep =>
  ios(id, device, command, expects, { ...REFUSED, ...extra });
const configure = (id: string, device: string, lines: string, extra: Extra = {}): TutorialStep => configureOn(id, device, lines, [CONFIGURING], extra);
const openAndConfigure = (id: string, device: string, lines: string): TutorialStep => openOn(id, device, lines, [CONFIGURING]);
const onOperator = (id: string, device: string, lines: string): TutorialStep =>
  ios(id, device, `configure terminal\n${lines}\nend`, [CONFIGURED], REFUSED);
const bgpRow = (network: string, hop: string, path: string, mark = '\\*>'): RegExp =>
  new RegExp(`^${mark}i? *${dotted(network)}/24 +${dotted(hop)} .*[ 0-9]${path} i$`, 'm');
const session = (peer: string, received: string): RegExp => new RegExp(`^${dotted(peer)} .* ${received}$`, 'm');
const reachesTheGazette = (id: string, hops: readonly string[], advanceMs: number, mostHops = hops.length + 1): TutorialStep =>
  linux(id, 'PC-RESEAU', `curl -s -m 5 http://${operator.web}/\ntraceroute -n -m ${mostHops} ${operator.web}`,
    [/Gazette des Musees/, ...hops.map((hop, index) => new RegExp(`^ *${index + 2} +${dotted(hop)} `, 'm'))], { advanceMs });

const TWO_OPERATORS: readonly TutorialStep[] = [
  show('ch38-monde', 'R-MONDE', 'enable\nshow ip bgp', [bgpRow(firstOperator.block, firstOperator.exchange, '64501'), bgpRow(secondOperator.block, secondOperator.exchange, '64502')], { forbids: [/192\.0\.2\.0/] }),
  openAndConfigure('ch38-adresses', 'R-ORVALLE', AGGREGATE_ROUTE),
  configure('ch38-premier', 'R-ORVALLE', `router bgp ${owned.as}\nbgp router-id 1.1.1.1\nbgp log-neighbor-changes\nneighbor ${operator.museumSide} remote-as ${firstOperator.as}\nneighbor ${operator.museumSide} description Premier operateur`),
  show('ch38-rien', 'R-ORVALLE', 'show ip bgp summary', [session(operator.museumSide, '(?:Idle|Active|Connect)'), / never /], { advanceMs: 30_000 }),
  show('ch38-journal', 'R-ORVALLE', 'show logging | include \\(179\\)', [/list ENTREE-INTERNET denied tcp 203\.0\.113\.1\(\d+\) -> 203\.0\.113\.2\(179\)/], { tail: 2, head: 0 }),
  show('ch38-journal-fai', 'R-FAI', 'enable\nshow logging | include BADAUTH', [/%TCP-6-BADAUTH: No MD5 digest from 203\.0\.113\.2:\d+ to 203\.0\.113\.1:179/], { tail: 2, head: 0 }),
  configure('ch38-liste', 'R-ORVALLE', `ip access-list extended ENTREE-INTERNET\n35 permit tcp host ${operator.museumSide} host ${operator.museum} eq bgp`),
  configure('ch38-cle', 'R-ORVALLE', `router bgp ${owned.as}\nneighbor ${operator.museumSide} password ${BGP_SECRETS.first}`),
  show('ch38-monte', 'R-ORVALLE', 'show ip bgp summary', [session(operator.museumSide, '3')], { advanceMs: SESSIONS_SETTLE_MS }),
  show('ch38-table', 'R-ORVALLE', 'show ip bgp', [bgpRow(WEB_NETWORK, operator.museumSide, '64501 64510')]),
  configure('ch38-annonce', 'R-ORVALLE', `router bgp ${owned.as}\nnetwork ${owned.network}`),
  show('ch38-annonce-vue', 'R-MONDE', 'show ip bgp | include 192.0.2.0|Network', [bgpRow(owned.network, firstOperator.exchange, '64501 64500')], { advanceMs: 60_000 }),
  show('ch38-route', 'R-ORVALLE', `show ip route ${operator.web}`, [/Known via "bgp 64500", distance 20/, /Tag 64501, type external/, /AS Hops 2/]),
  configure('ch38-sans-defaut', 'R-ORVALLE', `no ip route 0.0.0.0 0.0.0.0 ${operator.museumSide}`),
  openAndConfigure('ch38-cable', 'R-SECOURS', [
    'interface GigabitEthernet0/0', 'description Second operateur', `ip address ${secondOperator.museum} ${secondOperator.museumMask}`, 'exit',
    `no ip route 0.0.0.0 0.0.0.0 ${operator.museumSide}`, AGGREGATE_ROUTE,
    'ip access-list extended ENTREE-INTERNET', `35 permit tcp host ${secondOperator.museumSide} host ${secondOperator.museum} eq bgp`, 'exit',
  ].join('\n')),
  show('ch38-cable-ping', 'R-SECOURS', `ping ${secondOperator.museumSide}`, [IOS_PINGED]),
  configure('ch38-second', 'R-SECOURS', [
    `router bgp ${owned.as}`, 'bgp router-id 2.2.2.2', 'bgp log-neighbor-changes', `network ${owned.network}`,
    `neighbor ${secondOperator.museumSide} remote-as ${secondOperator.as}`, `neighbor ${secondOperator.museumSide} description Second operateur`, `neighbor ${secondOperator.museumSide} password ${BGP_SECRETS.second}`,
  ].join('\n')),
  configure('ch38-interne-secours', 'R-SECOURS', `router bgp ${owned.as}\nneighbor ${transit.router} remote-as ${owned.as}\nneighbor ${transit.router} description R-ORVALLE`),
  configure('ch38-interne-orvalle', 'R-ORVALLE', `router bgp ${owned.as}\nneighbor ${transit.backup} remote-as ${owned.as}\nneighbor ${transit.backup} description R-SECOURS`),
  show('ch38-inaccessible', 'R-ORVALLE', `show ip bgp ${secondOperator.block}`, [/198\.19\.2\.1 \(inaccessible\)/], { advanceMs: SESSIONS_SETTLE_MS }),
  configure('ch38-soi-secours', 'R-SECOURS', `router bgp ${owned.as}\nneighbor ${transit.router} next-hop-self`),
  configure('ch38-soi-orvalle', 'R-ORVALLE', `router bgp ${owned.as}\nneighbor ${transit.backup} next-hop-self`),
  show('ch38-accessible', 'R-ORVALLE', 'show ip bgp', [bgpRow(secondOperator.block, transit.backup, '64502', '\\*>'), bgpRow(WEB_NETWORK, operator.museumSide, '64501 64510')], { advanceMs: 60_000 }),
  configure('ch38-nat-orvalle', 'R-ORVALLE', `no ip nat inside source list 1 interface GigabitEthernet0/0 overload\nip nat pool MUSEE ${owned.main} ${owned.main} netmask ${MUSEUM.mask}\nip nat inside source list 1 pool MUSEE overload`),
  configure('ch38-nat-secours', 'R-SECOURS', `no ip nat inside source list 1 interface GigabitEthernet0/0 overload\nip nat pool MUSEE ${owned.backup} ${owned.backup} netmask ${MUSEUM.mask}\nip nat inside source list 1 pool MUSEE overload`),
  linux('ch38-sortie', 'PC-RESEAU', `curl -s http://${operator.web}/`, [/Gazette des Musees/]),
  linux('ch38-vu', 'SRV-INTERNET', 'tail -1 /var/log/nginx/access.log', [new RegExp(`^${dotted(owned.main)} `, 'm')]),
  show('ch38-ex', 'R-MONDE', `show ip bgp ${owned.network}`, [/Paths: \(2 available, best #\d/, /^ {2}64501 64500$/m, /^ {2}64502 64500$/m]),
];

const CHOOSING_A_PATH: readonly TutorialStep[] = [
  show('ch39-fuite', 'R-FAI2', `enable\nshow ip bgp ${firstOperator.block}`, [/^ {2}64500 64501$/m]),
  show('ch39-annoncees', 'R-SECOURS', `show ip bgp neighbors ${secondOperator.museumSide} advertised-routes`, [/Total number of prefixes [2-9]/]),
  configure('ch39-dehors-orvalle', 'R-ORVALLE', `ip prefix-list NOS-ADRESSES seq 5 permit ${owned.network}/24\nrouter bgp ${owned.as}\nneighbor ${operator.museumSide} prefix-list NOS-ADRESSES out`),
  configure('ch39-dehors-secours', 'R-SECOURS', `ip prefix-list NOS-ADRESSES seq 5 permit ${owned.network}/24\nrouter bgp ${owned.as}\nneighbor ${secondOperator.museumSide} prefix-list NOS-ADRESSES out`),
  show('ch39-relire-orvalle', 'R-ORVALLE', 'clear ip bgp * soft out', [/^$/]),
  show('ch39-relire-secours', 'R-SECOURS', 'clear ip bgp * soft out', [/^$/]),
  show('ch39-annoncees-apres', 'R-SECOURS', `show ip bgp neighbors ${secondOperator.museumSide} advertised-routes`, [/Total number of prefixes 1$/m, bgpRow(owned.network, '0.0.0.0', '')], { advanceMs: 60_000 }),
  configure('ch39-dedans-orvalle', 'R-ORVALLE', `ip prefix-list ARRIVEES seq 5 deny ${owned.network}/24 le 32\nip prefix-list ARRIVEES seq 10 deny 10.0.0.0/8 le 32\nip prefix-list ARRIVEES seq 15 permit 0.0.0.0/0 le 24\nrouter bgp ${owned.as}\nneighbor ${operator.museumSide} prefix-list ARRIVEES in\nneighbor ${operator.museumSide} maximum-prefix 1000`),
  configure('ch39-dedans-secours', 'R-SECOURS', `ip prefix-list ARRIVEES seq 5 deny ${owned.network}/24 le 32\nip prefix-list ARRIVEES seq 10 deny 10.0.0.0/8 le 32\nip prefix-list ARRIVEES seq 15 permit 0.0.0.0/0 le 24\nrouter bgp ${owned.as}\nneighbor ${secondOperator.museumSide} prefix-list ARRIVEES in\nneighbor ${secondOperator.museumSide} maximum-prefix 1000`),
  show('ch39-avant', 'R-SECOURS', `show ip route ${operator.web}`, [new RegExp(`\\* ${dotted(secondOperator.museumSide)}`)]),
  configure('ch39-preference', 'R-ORVALLE', `route-map PAR-ICI permit 10\nset local-preference 200\nexit\nrouter bgp ${owned.as}\nneighbor ${operator.museumSide} route-map PAR-ICI in`),
  show('ch39-relire-preference', 'R-ORVALLE', 'clear ip bgp * soft in', [/^$/]),
  show('ch39-preference-vue', 'R-SECOURS', 'show ip bgp', [new RegExp(`^\\*>i${dotted(WEB_NETWORK)}/24 +${dotted(transit.router)} +0 +200 `, 'm')], { advanceMs: 60_000 }),
  configure('ch39-detour', 'R-SECOURS', `route-map DETOUR permit 10\nset as-path prepend ${owned.as} ${owned.as}\nexit\nrouter bgp ${owned.as}\nneighbor ${secondOperator.museumSide} route-map DETOUR out`),
  show('ch39-relire-detour', 'R-SECOURS', 'clear ip bgp * soft out', [/^$/]),
  show('ch39-detour-vu', 'R-MONDE', `show ip bgp ${owned.network}`, [/^ {2}64501 64500$/m, /^ {2}64502 64501 64500$/m], { advanceMs: 60_000 }),
  configure('ch39-ex', 'R-SECOURS', `ip prefix-list CHEZ-LE-SECOND seq 5 permit ${secondOperator.block}/24\nroute-map VOISINS permit 10\nmatch ip address prefix-list CHEZ-LE-SECOND\nset local-preference 300\nexit\nroute-map VOISINS permit 20\nexit\nrouter bgp ${owned.as}\nneighbor ${secondOperator.museumSide} route-map VOISINS in\nend\nclear ip bgp * soft in\nconfigure terminal`),
  show('ch39-ex-verif', 'R-ORVALLE', 'show ip bgp', [new RegExp(`^\\*>i${dotted(secondOperator.block)}/24 +${dotted(transit.backup)} +0 +300 `, 'm'), new RegExp(`^\\*> +${dotted(WEB_NETWORK)}/24 +${dotted(operator.museumSide)} +200 `, 'm')], { advanceMs: 60_000 }),
];

const noAnswer = (id: string, advanceMs: number): TutorialStep =>
  linux(id, 'PC-RESEAU', `curl -s -m 5 http://${operator.web}/ || echo "pas de reponse"`, [/^pas de reponse$/m], { advanceMs });
const hurried = (id: string, device: string, peers: readonly string[]): TutorialStep =>
  configure(id, device, [`router bgp ${owned.as}`, ...peers.map((peer) => `neighbor ${peer} timers 10 30`)].join('\n'));

const BLACK_SATURDAY: readonly TutorialStep[] = [
  reachesTheGazette('ch40-avant', [transit.router], 0),
  onOperator('ch40-loin', 'R-FAI', 'interface GigabitEthernet0/2\nshutdown'),
  show('ch40-loin-etat', 'R-ORVALLE', 'show ip interface brief | include 0/0\nshow standby brief', [/^GigabitEthernet0\/0 .* up +up$/m, /Active +local/], { advanceMs: 5_000 }),
  show('ch40-loin-route', 'R-ORVALLE', `show ip route ${operator.web}`, [/type internal/, new RegExp(`\\* ${dotted(transit.backup)}, from`)]),
  noAnswer('ch40-loin-trop-tot', 25_000),
  show('ch40-loin-monde', 'R-MONDE', 'show ip bgp summary\nshow ip bgp | include Network|192.0.2.0', [session(firstOperator.exchange, '\\d+'), bgpRow(owned.network, firstOperator.exchange, '64501 64500')]),
  reachesTheGazette('ch40-loin-verif', [transit.router, transit.backup], 180_000),
  onOperator('ch40-loin-repare', 'R-FAI', 'interface GigabitEthernet0/2\nno shutdown'),
  hurried('ch40-minuteries-orvalle', 'R-ORVALLE', [operator.museumSide, transit.backup]),
  hurried('ch40-minuteries-secours', 'R-SECOURS', [secondOperator.museumSide, transit.router]),
  show('ch40-relancer-orvalle', 'R-ORVALLE', 'clear ip bgp *', [/^$/]),
  show('ch40-relancer-secours', 'R-SECOURS', 'clear ip bgp *', [/^$/]),
  show('ch40-relance', 'R-ORVALLE', 'show ip bgp summary', [session(operator.museumSide, '\\d+'), session(transit.backup, '\\d+')], { advanceMs: 2 * SESSIONS_SETTLE_MS }),
  configure('ch40-pelleteuse', 'R-ORVALLE', 'interface GigabitEthernet0/0\nshutdown'),
  reachesTheGazette('ch40-pelleteuse-verif', [transit.backup], 45_000),
  show('ch40-pelleteuse-monde', 'R-MONDE', 'show ip bgp | include Network|192.0.2.0', [bgpRow(owned.network, secondOperator.exchange, '64502 64500 64500 64500')]),
  configure('ch40-pelleteuse-repare', 'R-ORVALLE', 'interface GigabitEthernet0/0\nno shutdown'),
  configure('ch40-cable', 'R-ORVALLE', 'interface GigabitEthernet0/1\nshutdown', { advanceMs: 2 * SESSIONS_SETTLE_MS }),
  noAnswer('ch40-cable-verif', 45_000),
  show('ch40-piste-secours', 'R-SECOURS', `show standby brief\nshow ip route ${operator.web}\nshow ip nat translations`, [/Active +local/, new RegExp(`\\* ${dotted(secondOperator.museumSide)}`), new RegExp(`${dotted(owned.backup)}:`)]),
  show('ch40-piste-monde', 'R-MONDE', `show ip route ${owned.backup}`, [new RegExp(`\\* ${dotted(firstOperator.exchange)}`)]),
  show('ch40-piste-orvalle', 'R-ORVALLE', `show ip route ${owned.backup}`, [/Null0/]),
  configure('ch40-remede-orvalle', 'R-ORVALLE', `track 2 interface GigabitEthernet0/1 line-protocol\nexit\nno ${AGGREGATE_ROUTE}\n${AGGREGATE_ROUTE} track 2`),
  configure('ch40-remede-secours', 'R-SECOURS', `track 2 interface GigabitEthernet0/1 line-protocol\nexit\nno ${AGGREGATE_ROUTE}\n${AGGREGATE_ROUTE} track 2`),
  reachesTheGazette('ch40-cable-apres', [transit.backup], 60_000),
  configure('ch40-cable-repare', 'R-ORVALLE', 'interface GigabitEthernet0/1\nno shutdown'),
  reachesTheGazette('ch40-retour', [transit.router], 2 * SESSIONS_SETTLE_MS),
  show('ch40-config', 'R-ORVALLE', 'show running-config | section router bgp', [/^ neighbor 203\.0\.113\.1 password 7 /m, / network 192\.0\.2\.0/]),
  ...(['R-ORVALLE', 'R-SECOURS'] as const).map((device) => ios(`ch40-sauver-${device.toLowerCase()}`, device, 'write memory', [SAVED], REFUSED)),
];

export const SECOND_OPERATOR_STEPS: readonly TutorialStep[] = [
  {
    ...show('ch38-operateur', 'R-FAI2', 'enable\nshow running-config | section router bgp', [new RegExp(`neighbor ${dotted(secondOperator.museum)} remote-as ${owned.as}`)]),
    newHardware: installSecondOperator,
  },
];

export const PART_FIVE_STEPS: readonly TutorialStep[] = [...TWO_OPERATORS, ...CHOOSING_A_PATH, ...BLACK_SATURDAY];
