import type { TutorialStep } from '@/labs/tutorial/engine';
import { NO_REPLY, REPLIES } from '@/labs/tutorial/pingResults';
import { administrator, dotted, ios, linux, powershell } from '@/labs/tutorial/deviceSteps';
import { MUSEUM } from '../plan';
import { ALL_LOST, CONFIGURED, IOS_PINGED, NO_LOSS, REFUSED, SAVED, configure, openAndConfigure } from './shared';

const { admin, direction, fibre, flat, operator, parking, reserve, servers, tickets, transit, visitors } = MUSEUM;
const CORE_LINKS = '10,20,40,50,99';
const STP_SETTLES_MS = 60_000;
const VLAN_NAMES = [[tickets.vlan, 'BILLETTERIE'], [direction.vlan, 'DIRECTION'], [visitors.vlan, 'VISITEURS'], [servers.vlan, 'SERVEURS'], [admin.vlan, 'ADMIN'], [parking.vlan, 'PARKING']] as const;
const named = (...ids: readonly number[]): string =>
  VLAN_NAMES.filter(([id]) => ids.length === 0 || ids.includes(id)).map(([id, name]) => `vlan ${id}\nname ${name}`).join('\n');
const access = (range: string, vlan: number): string => `interface ${range}\nswitchport mode access\nswitchport access vlan ${vlan}`;
const trunk = (range: string): string =>
  `interface ${range}\nswitchport trunk encapsulation dot1q\nswitchport trunk native vlan ${parking.vlan}\nswitchport trunk allowed vlan ${CORE_LINKS}\nswitchport mode trunk`;
const svi = (vlan: number, address: string, mask: string = MUSEUM.mask): string => `interface vlan ${vlan}\nip address ${address} ${mask}\nno shutdown`;
const readdress = (id: string, device: string, from: string, to: string, gateway: string): TutorialStep =>
  linux(id, device, `sed -i 's/${dotted(from)}/${to}/; s/${dotted(flat.gateway)}$/${gateway}/' /etc/netplan/01-netcfg.yaml\nnetplan apply\nip -br address show eth0`, [new RegExp(`^eth0 +UP +${dotted(to)}/24`, 'm')]);
const saveAll = (prefix: string, ...devices: readonly string[]): readonly TutorialStep[] =>
  devices.map((device) => ios(`${prefix}-sauver-${device.toLowerCase()}`, device, 'write memory', [SAVED], REFUSED));

const VLANS: readonly TutorialStep[] = [
  openAndConfigure('ch08-creer', 'SW-ACCUEIL', named(tickets.vlan, visitors.vlan)),
  configure('ch08-placer', 'SW-ACCUEIL', `${access('FastEthernet0/1', tickets.vlan)}\n${access('range FastEthernet0/2 - 3', visitors.vlan)}`),
  ios('ch08-lire', 'SW-ACCUEIL', 'show vlan brief', [/^10 +BILLETTERIE +active +Fa0\/1$/m, /^40 +VISITEURS +active +Fa0\/2, Fa0\/3$/m], REFUSED),
  linux('ch08-visiteur', 'PC-VISITEUR', `curl -s -m 3 http://${flat.server}/ || echo "la caisse ne repond pas"\nnmap -sn ${flat.network}/24 | tail -n 1`, [/^la caisse ne repond pas$/m, /\(1 host up\)/]),
  powershell('ch08-nour', 'PC-BILLETTERIE', `ping -n 1 ${flat.server}`, [NO_REPLY(1)]),
  openAndConfigure('ch08-ex-config', 'SW-ATELIER', `${named(direction.vlan, admin.vlan)}\n${access('FastEthernet0/1', direction.vlan)}\n${access('FastEthernet0/2', admin.vlan)}`),
  ios('ch08-ex-verif', 'SW-ATELIER', 'show vlan brief | include active', [/^20 +DIRECTION +active +Fa0\/1$/m, /^99 +ADMIN +active +Fa0\/2$/m], REFUSED),
];

const TRUNKS: readonly TutorialStep[] = [
  openAndConfigure('ch09-coeur-vlans', 'SW-COEUR', `${named()}\n${access('FastEthernet0/1', servers.vlan)}`),
  configure('ch09-accueil-vlans', 'SW-ACCUEIL', named(direction.vlan, servers.vlan, admin.vlan, parking.vlan)),
  configure('ch09-atelier-vlans', 'SW-ATELIER', named(tickets.vlan, visitors.vlan, servers.vlan, parking.vlan)),
  configure('ch09-svi-coeur', 'SW-COEUR', svi(admin.vlan, admin.gateway)),
  configure('ch09-svi-accueil', 'SW-ACCUEIL', svi(admin.vlan, admin.welcome)),
  configure('ch09-svi-atelier', 'SW-ATELIER', svi(admin.vlan, admin.workshop)),
  readdress('ch09-poste', 'PC-RESEAU', flat.admin, admin.station, admin.gateway),
  linux('ch09-avant', 'PC-RESEAU', `ping -c 2 -q ${admin.workshop}\nping -c 2 -q ${admin.gateway}`, [NO_LOSS, ALL_LOST]),
  configure('ch09-trunk-coeur', 'SW-COEUR', trunk('range FastEthernet0/21 - 23')),
  configure('ch09-trunk-accueil', 'SW-ACCUEIL', `${trunk('range FastEthernet0/21 - 22')}\n${trunk('FastEthernet0/24')}`),
  configure('ch09-trunk-atelier', 'SW-ATELIER', trunk('range FastEthernet0/23 - 24')),
  linux('ch09-apres', 'PC-RESEAU', `ping -c 2 -q ${admin.gateway}\nping -c 2 -q ${admin.welcome}`, [NO_LOSS], { advanceMs: STP_SETTLES_MS, forbids: [ALL_LOST] }),
  ios('ch09-lire', 'SW-ATELIER', 'show interfaces trunk', [/^Fa0\/23 +on +802\.1q +trunking +999$/m, /^Fa0\/23 +10,20,40,50,99$/m], REFUSED),
  ios('ch09-ex', 'SW-COEUR', 'show interfaces FastEthernet0/23 switchport', [/^Administrative Mode: trunk$/m, /^Trunking Native Mode VLAN: 999/m], { ...REFUSED, head: 14, shows: [/^Trunking VLANs Enabled/] }),
];

const SPANNING_TREE: readonly TutorialStep[] = [
  ios('ch10-coeur', 'SW-COEUR', 'show spanning-tree vlan 99', [/^ +Root ID +Priority +32867$/m], REFUSED),
  ios('ch10-accueil', 'SW-ACCUEIL', 'show spanning-tree vlan 99', [/^ +Root ID +Priority +32867$/m], REFUSED),
  ios('ch10-atelier', 'SW-ATELIER', 'show spanning-tree vlan 99', [/^ +Root ID +Priority +32867$/m], REFUSED),
  configure('ch10-racine', 'SW-COEUR', 'spanning-tree mode rapid-pvst\nspanning-tree vlan 1-999 root primary'),
  configure('ch10-seconde', 'SW-ATELIER', 'spanning-tree mode rapid-pvst\nspanning-tree vlan 1-999 root secondary'),
  configure('ch10-accueil-mode', 'SW-ACCUEIL', 'spanning-tree mode rapid-pvst'),
  ios('ch10-elu', 'SW-COEUR', 'show spanning-tree vlan 99', [/This bridge is the root/, /protocol rstp/], { ...REFUSED, advanceMs: STP_SETTLES_MS }),
  ios('ch10-bloque', 'SW-ACCUEIL', 'show spanning-tree vlan 99', [/Altn BLK/, /Root FWD/], REFUSED),
  configure('ch10-coupure', 'SW-COEUR', 'interface FastEthernet0/23\nshutdown'),
  linux('ch10-survie', 'PC-RESEAU', `ping -c 3 ${admin.gateway}`, [NO_LOSS], { advanceMs: 5_000 }),
  ios('ch10-detour', 'SW-ATELIER', 'show spanning-tree vlan 99', [/^Fa0\/24 +Root FWD/m], REFUSED),
  configure('ch10-retablir', 'SW-COEUR', 'interface FastEthernet0/23\nno shutdown'),
  configure('ch10-portfast', 'SW-ACCUEIL', 'interface range FastEthernet0/1 - 3\nspanning-tree portfast', [/%Portfast will be configured in 3 interfaces due to the range command/]),
  configure('ch10-ex-portfast', 'SW-ATELIER', 'interface range FastEthernet0/1 - 2\nspanning-tree portfast', [CONFIGURED]),
  configure('ch10-ex-portfast-coeur', 'SW-COEUR', 'interface FastEthernet0/1\nspanning-tree portfast', [CONFIGURED]),
  ios('ch10-ex-lire', 'SW-ATELIER', 'show spanning-tree vlan 99', [/^Fa0\/2 +Desg FWD .*Edge$/m, /^Fa0\/24 +(?:Altn BLK|Desg FWD)/m], { ...REFUSED, advanceMs: STP_SETTLES_MS }),
];

const ETHERCHANNEL: readonly TutorialStep[] = [
  configure('ch11-coeur', 'SW-COEUR', 'interface range FastEthernet0/21 - 22\nchannel-group 1 mode active'),
  configure('ch11-accueil', 'SW-ACCUEIL', 'interface range FastEthernet0/21 - 22\nchannel-group 1 mode active'),
  ios('ch11-resume', 'SW-ACCUEIL', 'show etherchannel summary', [/^1 +Po1\(SU\) +LACP +Fa0\/21\(P\) +Fa0\/22\(P\)/m], { ...REFUSED, advanceMs: STP_SETTLES_MS }),
  ios('ch11-stp', 'SW-ACCUEIL', 'show spanning-tree vlan 99', [/^Po1 +Root FWD 12 /m], { ...REFUSED, forbids: [...REFUSED.forbids, /^Fa0\/2[12] /m] }),
  configure('ch11-coupure', 'SW-COEUR', 'interface FastEthernet0/21\nshutdown'),
  linux('ch11-survie', 'PC-RESEAU', `ping -c 3 ${admin.welcome}`, [NO_LOSS]),
  ios('ch11-membre', 'SW-ACCUEIL', 'show etherchannel summary | include Po1', [/Po1\(SU\).*Fa0\/21\(D\).*Fa0\/22\(P\)/], REFUSED),
  configure('ch11-retablir', 'SW-COEUR', 'interface FastEthernet0/21\nno shutdown'),
  ios('ch11-ex', 'SW-COEUR', 'show running-config | section interface Port-channel1', [/^interface Port-channel1$/m, /switchport mode trunk/], REFUSED),
];

const INTER_VLAN: readonly TutorialStep[] = [
  readdress('ch12-serveur', 'SRV-MUSEE', flat.server, servers.server, servers.gateway),
  linux('ch12-avant', 'PC-RESEAU', `ping -c 2 -q ${servers.server}`, [ALL_LOST]),
  configure('ch12-svi', 'SW-COEUR', `ip routing\n${svi(tickets.vlan, tickets.gateway)}\n${svi(direction.vlan, direction.gateway)}\n${svi(visitors.vlan, visitors.gateway)}\n${svi(servers.vlan, servers.gateway)}`, [/Interface Vlan50, changed state to up/]),
  ios('ch12-table', 'SW-COEUR', 'show ip route connected', [/^C +10\.1\.50\.0\/24 is directly connected, Vlan50$/m, /^C +10\.1\.99\.0\/24 is directly connected, Vlan99$/m], REFUSED),
  linux('ch12-apres', 'PC-RESEAU', `ping -c 2 ${servers.server}\ntraceroute -n ${servers.server}`, [/, [05]0?% packet loss/, new RegExp(`^ *1 +${dotted(admin.gateway)} `, 'm'), new RegExp(`^ *2 +${dotted(servers.server)} `, 'm')]),
  configure('ch12-adieu-vlan1', 'SW-COEUR', 'interface vlan 1\nno ip address\nshutdown', [/Interface Vlan1, changed state to administratively down/]),
  configure('ch12-ex-accueil', 'SW-ACCUEIL', `interface vlan 1\nno ip address\nshutdown\nexit\nno ip default-gateway\nip default-gateway ${admin.gateway}`),
  configure('ch12-ex-atelier', 'SW-ATELIER', `interface vlan 1\nno ip address\nshutdown\nexit\nno ip default-gateway\nip default-gateway ${admin.gateway}`),
  linux('ch12-ex-verif', 'SRV-MUSEE', `ping -c 2 -q ${admin.welcome}\nping -c 2 -q ${admin.workshop}`, [/, [05]0?% packet loss/], { forbids: [ALL_LOST] }),
];

const pool = (name: string, network: string, gateway: string): string => `ip dhcp pool ${name}\nnetwork ${network} ${MUSEUM.mask}\ndefault-router ${gateway}`;
const DHCP_LEASED = (network: string): RegExp => new RegExp(`IPv4 Address[. ]+: ${dotted(network.replace(/0$/, ''))}\\d+`);
const windowsAsksForAnAddress = 'netsh interface ipv4 set address name="Ethernet 0" source=dhcp\nipconfig';

const ADDRESSING: readonly TutorialStep[] = [
  configure('ch13-exclure', 'SW-COEUR', [tickets, direction, visitors].map(({ gateway }) => `ip dhcp excluded-address ${gateway} ${gateway}0`).join('\n')),
  configure('ch13-pools', 'SW-COEUR', `${pool('BILLETTERIE', tickets.network, tickets.gateway)}\n${pool('DIRECTION', direction.network, direction.gateway)}\n${pool('VISITEURS', visitors.network, visitors.gateway)}`),
  administrator('ch13-nour', 'PC-BILLETTERIE', windowsAsksForAnAddress, [DHCP_LEASED(tickets.network)]),
  linux('ch13-visiteur', 'PC-VISITEUR', 'ip address flush dev eth0\ndhclient -v eth0', [/^DHCPDISCOVER on eth0/m, /^DHCPOFFER of 10\.1\.40\.\d+ from 10\.1\.40\.1$/m, /^DHCPACK of 10\.1\.40\.\d+ from 10\.1\.40\.1 /m]),
  ios('ch13-baux', 'SW-COEUR', 'show ip dhcp binding', [/^10\.1\.10\.11 /m, /^10\.1\.40\.11 /m], REFUSED),
  powershell('ch13-nour-caisse', 'PC-BILLETTERIE', `curl.exe -s http://${servers.server}/`, [/caisse et reservations/]),
  linux('ch13-visiteur-caisse', 'PC-VISITEUR', `curl -s http://${servers.server}/`, [/caisse et reservations/]),
  administrator('ch13-ex-adele', 'PC-DIRECTION', windowsAsksForAnAddress, [DHCP_LEASED(direction.network)]),
  configure('ch13-ex-bail', 'SW-COEUR', 'ip dhcp pool VISITEURS\nlease 0 2'),
  ios('ch13-ex-verif', 'SW-COEUR', 'show running-config | section dhcp', [/^ip dhcp pool VISITEURS$/m, /^ lease 0 2$/m], REFUSED),
];

const TRANSIT_WILDCARD = '0.0.0.7';
const FIBRE_WILDCARD = '0.0.0.3';

const ROUTES: readonly TutorialStep[] = [
  configure('ch14-transit-coeur', 'SW-COEUR', `vlan ${transit.vlan}\nname TRANSIT\n${access('range GigabitEthernet0/1 - 2', transit.vlan)}\n${svi(transit.vlan, transit.core, transit.mask)}\nexit\nip route 0.0.0.0 0.0.0.0 ${transit.router}`),
  openAndConfigure('ch14-transit-orvalle', 'R-ORVALLE', `interface GigabitEthernet0/1\nip address ${transit.router} ${transit.mask}\nexit\nip route 10.1.0.0 255.255.0.0 ${transit.core}`),
  linux('ch14-poste', 'PC-RESEAU', `ping -c 3 -q ${transit.router}\ntraceroute -n ${transit.router}`, [/ 0% packet loss| 33% packet loss/, new RegExp(`^ *2 +${dotted(transit.router)} `, 'm')], { advanceMs: STP_SETTLES_MS }),
  configure('ch14-fibre-orvalle', 'R-ORVALLE', `interface GigabitEthernet0/2\ndescription Fibre vers les Reserves\nip address ${fibre.museum} ${fibre.mask}\nno shutdown`),
  openAndConfigure('ch14-fibre-reserves', 'R-RESERVES', `interface GigabitEthernet0/2\ndescription Fibre vers le musee\nip address ${fibre.reserve} ${fibre.mask}\nno shutdown`),
  linux('ch14-sans-route', 'PC-RESERVES', `ping -c 2 -q ${servers.server}`, [ALL_LOST]),
  configure('ch14-ospf-orvalle', 'R-ORVALLE', `router ospf 1\nrouter-id 1.1.1.1\npassive-interface default\nno passive-interface GigabitEthernet0/1\nno passive-interface GigabitEthernet0/2\nnetwork ${transit.network} ${TRANSIT_WILDCARD} area 0\nnetwork ${fibre.network} ${FIBRE_WILDCARD} area 0`),
  configure('ch14-ospf-reserves', 'R-RESERVES', `router ospf 1\nrouter-id 3.3.3.3\npassive-interface GigabitEthernet0/1\nnetwork ${fibre.network} ${FIBRE_WILDCARD} area 0\nnetwork ${reserve.network} 0.0.0.255 area 0`, [/%OSPF-5-ADJCHG: .*Nbr 1\.1\.1\.1 on GigabitEthernet0\/2 from LOADING to FULL/]),
  ios('ch14-voisin', 'R-ORVALLE', 'show ip ospf neighbor', [/^3\.3\.3\.3 +\d+ +FULL\/\S+ +\S+ +10\.0\.0\.2 +GigabitEthernet0\/2$/m], REFUSED),
  ios('ch14-appris-orvalle', 'R-ORVALLE', 'show ip route ospf', [/^O +10\.2\.0\.0\/24 \[110\/2\] via 10\.0\.0\.2, .*GigabitEthernet0\/2$/m], { ...REFUSED, tail: 6 }),
  ios('ch14-appris-reserves', 'R-RESERVES', 'show ip route ospf', [/^O +10\.1\.100\.0\/29 \[110\/2\] via 10\.0\.0\.1/m], { ...REFUSED, tail: 6, forbids: [...REFUSED.forbids, /10\.1\.0\.0\/16/] }),
  configure('ch14-redistribuer', 'R-ORVALLE', 'router ospf 1\nredistribute static subnets'),
  ios('ch14-appris-musee', 'R-RESERVES', 'show ip route ospf', [/^O E2 +10\.1\.0\.0\/16 \[110\/20\] via 10\.0\.0\.1/m], { ...REFUSED, tail: 6 }),
  linux('ch14-inventaire', 'PC-RESERVES', `curl -s http://${servers.server}/\ntraceroute -n ${servers.server}`, [/caisse et reservations/, new RegExp(`^ *4 +${dotted(servers.server)} `, 'm')]),
  configure('ch14-coupure', 'R-RESERVES', 'interface GigabitEthernet0/2\nshutdown'),
  ios('ch14-oubliee', 'R-ORVALLE', 'show ip route 10.2.0.0', [/% (?:Subnet|Network) not in table/], REFUSED),
  configure('ch14-retablir', 'R-RESERVES', 'interface GigabitEthernet0/2\nno shutdown'),
  linux('ch14-ex', 'SRV-MUSEE', `ping -c 3 -q ${reserve.desk}\ntraceroute -n ${reserve.desk}`, [/ (?:0|33)% packet loss/, new RegExp(`^ *4 +${dotted(reserve.desk)} `, 'm')], { advanceMs: STP_SETTLES_MS }),
];

const TRANSLATION: readonly TutorialStep[] = [
  configure('ch15-cotes', 'R-ORVALLE', 'interface GigabitEthernet0/1\nip nat inside\ninterface GigabitEthernet0/0\nip nat outside'),
  configure('ch15-regle', 'R-ORVALLE', 'access-list 1 permit 10.1.0.0 0.0.255.255\nip nat inside source list 1 interface GigabitEthernet0/0 overload'),
  powershell('ch15-nour', 'PC-BILLETTERIE', `curl.exe -s http://${operator.web}/`, [/Gazette des Musees/]),
  linux('ch15-poste', 'PC-RESEAU', `curl -s http://${operator.web}/\nping -c 2 ${operator.web}`, [/Gazette des Musees/, NO_LOSS]),
  ios('ch15-table', 'R-ORVALLE', 'show ip nat translations', [/^tcp +203\.0\.113\.2:\d+ +10\.1\.10\.11:\d+ +198\.51\.100\.10:80 +198\.51\.100\.10:80/m, /^tcp +203\.0\.113\.2:\d+ +10\.1\.99\.10:\d+ /m], REFUSED),
  linux('ch15-dehors', 'SRV-INTERNET', 'tail -n 2 /var/log/nginx/access.log', [/^203\.0\.113\.2 /m]),
  linux('ch15-ex', 'PC-VISITEUR', `curl -s http://${operator.web}/`, [/Gazette des Musees/]),
  ios('ch15-ex-table', 'R-ORVALLE', 'show ip nat translations | include 10.1.40', [/10\.1\.40\.11:/], REFUSED),
];

const UNDERSTUDY: readonly TutorialStep[] = [
  openAndConfigure('ch16-secours', 'R-SECOURS', `interface GigabitEthernet0/0\ndescription Operateur\nip address ${operator.backup} ${operator.museumMask}\nip nat outside\nno shutdown\ninterface GigabitEthernet0/1\ndescription Transit vers SW-COEUR\nip address ${transit.backup} ${transit.mask}\nip nat inside\nno shutdown\nexit\nip route 0.0.0.0 0.0.0.0 ${operator.museumSide}\nip route 10.1.0.0 255.255.0.0 ${transit.core}\naccess-list 1 permit 10.1.0.0 0.0.255.255\nip nat inside source list 1 interface GigabitEthernet0/0 overload\nrouter ospf 1\nrouter-id 2.2.2.2\npassive-interface GigabitEthernet0/0\nnetwork ${transit.network} ${TRANSIT_WILDCARD} area 0`),
  configure('ch16-hsrp-orvalle', 'R-ORVALLE', `interface GigabitEthernet0/1\nstandby 1 ip ${transit.virtual}\nstandby 1 priority 110\nstandby 1 preempt`),
  configure('ch16-hsrp-secours', 'R-SECOURS', `interface GigabitEthernet0/1\nstandby 1 ip ${transit.virtual}\nstandby 1 preempt`),
  ios('ch16-lire', 'R-ORVALLE', 'show standby', [/State is Active/, /Virtual IP address is 10\.1\.100\.6/, /Standby router is 10\.1\.100\.3/], { ...REFUSED, advanceMs: STP_SETTLES_MS }),
  ios('ch16-lire-secours', 'R-SECOURS', 'show standby brief', [/^Gi0\/1 +1 +100 +P Standby +10\.1\.100\.2 +local +10\.1\.100\.6/m], REFUSED),
  configure('ch16-passerelle', 'SW-COEUR', `no ip route 0.0.0.0 0.0.0.0 ${transit.router}\nip route 0.0.0.0 0.0.0.0 ${transit.virtual}`),
  linux('ch16-avant', 'PC-RESEAU', `ping -c 2 -q ${operator.web}\ntraceroute -n ${operator.web}`, [NO_LOSS, new RegExp(`^ *2 +${dotted(transit.router)} `, 'm')]),
  configure('ch16-panne', 'R-ORVALLE', 'interface GigabitEthernet0/1\nshutdown'),
  linux('ch16-releve', 'PC-RESEAU', `ping -c 2 -q ${operator.web}\ntraceroute -n ${operator.web}`, [NO_LOSS, new RegExp(`^ *2 +${dotted(transit.backup)} `, 'm')], { advanceMs: 15_000 }),
  ios('ch16-journal', 'R-SECOURS', 'show logging | include HSRP', [/%HSRP-5-STATECHANGE: GigabitEthernet0\/1 Grp 1 state Standby -> Active/], REFUSED),
  configure('ch16-retour', 'R-ORVALLE', 'interface GigabitEthernet0/1\nno shutdown'),
  ios('ch16-reprise', 'R-ORVALLE', 'show standby brief', [/^Gi0\/1 +1 +110 +P Active +local +10\.1\.100\.3 +10\.1\.100\.6/m], { ...REFUSED, advanceMs: STP_SETTLES_MS }),
  configure('ch16-angle-mort', 'R-ORVALLE', 'interface GigabitEthernet0/0\nshutdown'),
  linux('ch16-trou', 'PC-RESEAU', `ping -c 2 -q ${operator.web}`, [ALL_LOST], { advanceMs: 15_000 }),
  configure('ch16-ex-suivi', 'R-ORVALLE', 'track 1 interface GigabitEthernet0/0 line-protocol\ninterface GigabitEthernet0/1\nstandby 1 track 1 decrement 20'),
  linux('ch16-ex-verif', 'PC-RESEAU', `ping -c 2 -q ${operator.web}`, [NO_LOSS], { advanceMs: 15_000 }),
  configure('ch16-ex-retablir', 'R-ORVALLE', 'interface GigabitEthernet0/0\nno shutdown'),
];

const REHEARSAL: readonly TutorialStep[] = [
  configure('ch17-basile-accueil', 'SW-ACCUEIL', 'interface FastEthernet0/1\nswitchport access vlan 40'),
  configure('ch17-basile-coeur', 'SW-COEUR', 'interface FastEthernet0/23\nswitchport trunk allowed vlan 10,40,50,99\ninterface vlan 20\nshutdown'),
  configure('ch17-basile-orvalle', 'R-ORVALLE', 'no access-list 1\naccess-list 1 permit 10.1.0.0 0.0.15.255'),
  administrator('ch17-nour', 'PC-BILLETTERIE', `ipconfig /release\nipconfig /renew\nipconfig`, [DHCP_LEASED(visitors.network)], { advanceMs: STP_SETTLES_MS }),
  powershell('ch17-adele', 'PC-DIRECTION', `ping -n 2 ${direction.gateway}`, [NO_REPLY(2)]),
  linux('ch17-vous', 'PC-RESEAU', `ping -c 2 -q ${servers.server}\nping -c 2 -q ${operator.web}`, [NO_LOSS, ALL_LOST]),
  ios('ch17-piste-nour', 'SW-ACCUEIL', 'show vlan brief | include 10 |40 ', [/^40 +VISITEURS +active +Fa0\/1, Fa0\/2, Fa0\/3$/m], REFUSED),
  configure('ch17-remede-nour', 'SW-ACCUEIL', `interface FastEthernet0/1\nswitchport access vlan ${tickets.vlan}`),
  administrator('ch17-nour-verif', 'PC-BILLETTERIE', `ipconfig /release\nipconfig /renew\ncurl.exe -s http://${servers.server}/`, [/caisse et reservations/], { advanceMs: STP_SETTLES_MS }),
  ios('ch17-piste-adele', 'SW-COEUR', 'show ip interface brief | include Vlan\nshow interfaces trunk', [/^Vlan20 +10\.1\.20\.1 +YES \S+ +administratively down down$/m, /^Fa0\/23 +10,40,50,99$/m], REFUSED),
  configure('ch17-remede-adele', 'SW-COEUR', `interface vlan ${direction.vlan}\nno shutdown\ninterface FastEthernet0/23\nswitchport trunk allowed vlan add ${direction.vlan}`),
  powershell('ch17-adele-verif', 'PC-DIRECTION', `ping -n 4 ${servers.server}`, [REPLIES(3)], { advanceMs: STP_SETTLES_MS }),
  ios('ch17-piste-vous', 'R-ORVALLE', 'show running-config | include ip nat inside source\nshow access-lists 1', [/^ip nat inside source list 1 interface GigabitEthernet0\/0 overload$/m, /10 permit 10\.1\.0\.0, wildcard bits 0\.0\.15\.255/], REFUSED),
  configure('ch17-remede-vous', 'R-ORVALLE', 'no access-list 1\naccess-list 1 permit 10.1.0.0 0.0.255.255'),
  linux('ch17-vous-verif', 'PC-RESEAU', `ping -c 2 -q ${operator.web}`, [NO_LOSS]),
  ios('ch17-reserves', 'R-RESERVES', `ping ${servers.server} source GigabitEthernet0/1`, [IOS_PINGED], REFUSED),
  ...saveAll('ch17', 'SW-COEUR', 'SW-ACCUEIL', 'SW-ATELIER', 'R-ORVALLE', 'R-SECOURS', 'R-RESERVES'),
];

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  ...VLANS, ...TRUNKS, ...SPANNING_TREE, ...ETHERCHANNEL, ...INTER_VLAN, ...ADDRESSING, ...ROUTES, ...TRANSLATION, ...UNDERSTUDY, ...REHEARSAL,
];
