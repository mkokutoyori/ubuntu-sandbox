import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, ios, linux, powershell, vrp } from '@/labs/tutorial/deviceSteps';
import { MILLS } from '../../plan';
import { FORTIOS_REFUSED, IOS_CONFIGURED, REFUSED, SILENT, VRP_CONFIGURED, VRP_REFUSED } from '../listening';
import { ALL_LOST, IOS_SAVED, NO_LOSS, REPLIES, VRP_SAVED, WILDCARD, editPhaseOne } from './shared';

const { treval, extranet, kermaric, ancelin, brezac } = MILLS;
const SILO = '10.21.0.1';
export const MANAGER = { login: 'gerant', password: 'Tamis-Fin-7719-Bluteau' } as const;
const RANDOM_KEY = /^([A-Za-z0-9+/=]{32})$/m;
const gatewaysOnly = (service: string): readonly string[] =>
  [treval.public, ancelin.public].map((peer) => `permit ${service.startsWith('esp') ? 'esp' : 'udp'} host ${peer} host ${kermaric.public}${service === 'esp' ? '' : ` eq ${service}`}`);
const phaseTwoLifetime = (name: string): string => `edit "${name}"\nset keylifeseconds 3600\nnext`;
export const manage = (address: string, command: string, login: string = MANAGER.login): string =>
  `sshpass -p ${MANAGER.password} ssh -o StrictHostKeyChecking=accept-new ${login}@${address} "${command}"`;
export const OLD_CISCO_SSH = `-o KexAlgorithms=+diffie-hellman-group14-sha1 -o HostKeyAlgorithms=+ssh-rsa`;

export const HARDENING: readonly TutorialStep[] = [
  linux('ch25-cle-neuve', 'GW-BREZAC', 'openssl rand -base64 24', [RANDOM_KEY], { capture: { CLE_NEUVE: RANDOM_KEY } }),
  ios('ch25-v2-cisco', 'R-KERMARIC', `configure terminal\ncrypto ikev2 proposal PROP-ANCELIN\nencryption aes-cbc-256\nintegrity sha256\ngroup 19\nexit\ncrypto ikev2 policy POL-MOULINS\nproposal PROP-ANCELIN\nexit\ncrypto ikev2 keyring CLES\npeer ANCELIN\naddress ${ancelin.public}\npre-shared-key $CLE_NEUVE\nexit\nexit\ncrypto ikev2 profile PROFIL-ANCELIN\nmatch identity remote address ${ancelin.public} 255.255.255.255\nauthentication remote pre-share\nauthentication local pre-share\nkeyring local CLES\nlifetime 28800\ndpd 10 3 periodic\nexit\ncrypto map MOULINS 10 ipsec-isakmp\nset ikev2-profile PROFIL-ANCELIN\nset pfs group19\nend`, [IOS_CONFIGURED], REFUSED),
  vrp('ch25-v2-huawei', 'R-ANCELIN', 'system-view\nike peer KERMARIC\nversion 2\nundo version 1\nike-proposal 20\npre-shared-key cipher $CLE_NEUVE\nquit\nipsec policy MOULINS 10 isakmp\npfs dh-group19\nquit\nquit\ndisplay ike peer brief\nreset ike sa', [/KERMARIC +v2 +main +20/], VRP_REFUSED),
  ios('ch25-v2-raz', 'R-KERMARIC', 'clear crypto session', SILENT),
  powershell('ch25-v2-ping', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  ios('ch25-v2-etat', 'R-KERMARIC', 'show crypto ikev2 sa\nshow crypto isakmp sa', [/203\.0\.113\.14\/500 .*READY *\n.*DH Grp:19/], { forbids: [/QM_IDLE/] }),
  linux('ch25-v2-retour', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}\nping -c 2 ${SILO}`, [/(?:[\s\S]*, 0% packet loss){2}/]),

  ios('ch25-placard-vider', 'R-KERMARIC', `configure terminal\nno crypto isakmp key Meule-Bise-1187 address ${ancelin.public}\nno crypto isakmp policy 10\nend`, [IOS_CONFIGURED], REFUSED),
  ios('ch25-placard-surprise', 'R-KERMARIC', 'show crypto isakmp policy', [/Default protection suite/, /triple DES/], { head: 8, tail: 6 }),
  ios('ch25-placard-fermer', 'R-KERMARIC', 'configure terminal\nno crypto isakmp default policy\nend\nshow crypto isakmp policy\nwrite memory', IOS_SAVED, { forbids: [/^%|protection suite/m] }),
  vrp('ch25-placard-huawei', 'R-ANCELIN', 'system-view\nundo ike proposal 10\nquit\ndisplay current-configuration | begin ike proposal\nsave', VRP_SAVED, { ...VRP_REFUSED, head: 0, tail: 5, shows: [/^#|ike proposal|^ike peer|^ (?:undo version|encryption|dh |authentication|integrity|sa duration|ike-proposal|remote-address|dpd)/] }),

  ios('ch25-porte-cisco', 'R-KERMARIC', `configure terminal\nip access-list extended PORTE-INTERNET\nremark Les passerelles des moulins, et elles seules\n${[...gatewaysOnly('isakmp'), ...gatewaysOnly('non500-isakmp'), ...gatewaysOnly('esp')].join('\n')}\nremark Ce que le reseau doit pouvoir nous dire\npermit icmp any host ${kermaric.public} echo\npermit icmp any any echo-reply\npermit icmp any any unreachable\npermit icmp any any time-exceeded\nremark Les reponses a nos postes\npermit tcp any any established\ndeny ip any any log\nexit\ninterface GigabitEthernet0/0\nip access-group PORTE-INTERNET in\nexit\nno ip access-list extended FILTRE-INTERNET\nend\nclear crypto session\nwrite memory`, IOS_SAVED, REFUSED),
  powershell('ch25-porte-pings', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}\nping -n 1 ${treval.server}\nping -n 1 ${extranet.public}`, [/(?:[\s\S]*Received = 1, Lost = 0){3}/]),
  linux('ch25-porte-curieux', 'ECOUTE', `nmap -sU -p 500 ${kermaric.public}\nnmap -p 22,23 ${kermaric.public}`, [/22\/tcp +filtered/]),
  ios('ch25-porte-compteurs', 'R-KERMARIC', 'show ip access-lists PORTE-INTERNET', [/permit udp host 203\.0\.113\.14 host 203\.0\.113\.10 eq 500 \(\d+ match/, /permit esp host 203\.0\.113\.14 .*\(\d+ match/, /deny ip any any log \(\d+ match/]),
  vrp('ch25-porte-huawei', 'R-ANCELIN', `system-view\nacl number 3100\nrule 5 permit udp source ${treval.public} 0 destination ${ancelin.public} 0 destination-port eq 500\nrule 10 permit udp source ${kermaric.public} 0 destination ${ancelin.public} 0 destination-port eq 500\nrule 15 permit udp source ${treval.public} 0 destination ${ancelin.public} 0 destination-port eq 4500\nrule 20 permit udp source ${kermaric.public} 0 destination ${ancelin.public} 0 destination-port eq 4500\nrule 25 permit 50 source ${treval.public} 0 destination ${ancelin.public} 0\nrule 30 permit 50 source ${kermaric.public} 0 destination ${ancelin.public} 0\nrule 35 permit icmp\nrule 40 permit tcp tcp-flag established\nrule 45 deny ip\nquit\ninterface GigabitEthernet0/0/0\ntraffic-filter inbound acl 3100\nquit\nquit\nsave`, VRP_SAVED, VRP_REFUSED),
  linux('ch25-porte-linux', 'GW-BREZAC', `iptables -A INPUT -i lo -j ACCEPT\niptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT\niptables -A INPUT -s ${treval.public} -p udp -m multiport --dports 500,4500 -j ACCEPT\niptables -A INPUT -s ${treval.public} -p esp -j ACCEPT\niptables -A INPUT -p icmp -j ACCEPT\niptables -A INPUT -s ${treval.network}/24 -p tcp --dport 22 -m policy --dir in --pol ipsec -j ACCEPT\niptables -P INPUT DROP\napt install -y iptables-persistent | tail -n 1\nnetfilter-persistent save\nipsec restart`, [/Setting up iptables-persistent/], { forbids: [/unknown|Bad argument/] }),
  linux('ch25-porte-verifier', 'SRV-ERP', `for ip in ${kermaric.desk} ${ancelin.desk} ${brezac.server}; do ping -c 3 -q $ip | grep packets; done`, [/(?:^.*[23] received.*\n?){3}/m]),
  linux('ch25-porte-linux-dehors', 'ECOUTE', `nmap -p 22 ${brezac.public}`, [/22\/tcp +filtered/]),

  ios('ch25-gestion-cisco', 'R-KERMARIC', `configure terminal\nip domain-name moulins.example\ncrypto key generate rsa modulus 2048\nip ssh version 2\nusername ${MANAGER.login} privilege 15 secret ${MANAGER.password}\nip access-list standard GESTION\npermit ${treval.network} ${WILDCARD}\nexit\nline vty 0 4\nlogin local\ntransport input ssh\naccess-class GESTION in\nexec-timeout 5 0\nend\nwrite memory`, IOS_SAVED, { forbids: [/Invalid input/] }),
  vrp('ch25-gestion-huawei', 'R-ANCELIN', `system-view\nrsa local-key-pair create\nstelnet server enable\naaa\nlocal-user ${MANAGER.login} password irreversible-cipher ${MANAGER.password}\nlocal-user ${MANAGER.login} privilege level 15\nlocal-user ${MANAGER.login} service-type ssh\nquit\nssh user ${MANAGER.login} authentication-type password\nssh user ${MANAGER.login} service-type stelnet\nacl number 2001\nrule 5 permit source ${treval.network} ${WILDCARD}\nquit\nuser-interface vty 0 4\nauthentication-mode aaa\nprotocol inbound ssh\nacl 2001 inbound\nquit\nquit\nsave`, VRP_SAVED, VRP_REFUSED),
  fortios('ch25-gestion-fgt', 'FGT-TREVAL', `show system interface wan1 | grep allowaccess\nconfig system admin\nedit "admin"\nset password ${MANAGER.password}\nset trusthost1 ${treval.network} 255.255.255.0\nnext\nend`, [/set allowaccess ping$/m], FORTIOS_REFUSED),
  linux('ch25-gestion-ok', 'SRV-ERP', `apt install -y sshpass > /dev/null\n${manage(ancelin.lanGateway, 'display ike peer brief')}`, [/TREVAL +v2/]),
  linux('ch25-gestion-vieux', 'SRV-ERP', manage(kermaric.lanGateway, 'show crypto session brief'), [/Unable to negotiate .*no matching key exchange method found/]),
  linux('ch25-gestion-vieux-ok', 'SRV-ERP', manage(kermaric.lanGateway, 'show crypto session brief').replace('ssh -o', `ssh ${OLD_CISCO_SSH} -o`), [/203\.0\.113\.14 +Gi0\/0 .*UA/]),
  linux('ch25-gestion-refus', 'PC-ANCELIN', `ssh -o StrictHostKeyChecking=accept-new ${MANAGER.login}@${kermaric.lanGateway} "show clock"\nssh -o StrictHostKeyChecking=accept-new admin@${treval.lanGateway} "get system status"`, [/Connection (?:refused|timed out)[\s\S]*Connection (?:refused|timed out)/]),

  fortios('ch25-durees-fgt', 'FGT-TREVAL', `config vpn ipsec phase2-interface\n${phaseTwoLifetime('VPN-ANCELIN-P2')}\n${phaseTwoLifetime('VPN-BREZAC-P2')}\nend\ndiagnose vpn tunnel list name VPN-ANCELIN | grep -e dpd -e life`, [/dpd: mode=on-demand/, /life=3600 pfs=enabled dh=19/], FORTIOS_REFUSED),

  linux('ch25-rotation-cle', 'GW-BREZAC', 'openssl rand -base64 24', [RANDOM_KEY], { capture: { CLE_SUIVANTE: RANDOM_KEY } }),
  vrp('ch25-rotation-huawei', 'R-ANCELIN', 'system-view\nike peer TREVAL\npre-shared-key cipher $CLE_SUIVANTE\nquit\nquit\nsave', VRP_SAVED, VRP_REFUSED),
  linux('ch25-rotation-pendant', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),
  fortios('ch25-rotation-fgt', 'FGT-TREVAL', `${editPhaseOne('VPN-ANCELIN', 'set psksecret "$CLE_SUIVANTE"')}\ndiagnose vpn ike gateway clear name VPN-ANCELIN`, SILENT, FORTIOS_REFUSED),
  linux('ch25-rotation-verifier', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),
  linux('ch25-rotation-verifier-retour', 'SRV-ERP', `ping -c 2 ${ancelin.desk}`, [NO_LOSS]),

  fortios('ch25-exo-coulisses', 'FGT-TREVAL', editPhaseOne('VPN-ANCELIN', 'set proposal aes256-sha256 3des-sha1', 'set dhgrp 19 2'), SILENT, FORTIOS_REFUSED),
  linux('ch25-exo-marche', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),
  vrp('ch25-exo-vieil-equipement', 'R-ANCELIN', 'system-view\nike proposal 30\nencryption-algorithm 3des\nauthentication-algorithm sha1\nintegrity-algorithm hmac-sha1-96\ndh group2\nquit\nike peer TREVAL\nike-proposal 30\nquit\nquit\nreset ike sa', [VRP_CONFIGURED], VRP_REFUSED),
  linux('ch25-exo-hop', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),
  vrp('ch25-exo-constat', 'R-ANCELIN', `display ike sa verbose remote ${treval.public} | include Version|Algorithm`, [/3DES/, /SHA1/]),
  fortios('ch25-exo-reparer', 'FGT-TREVAL', `${editPhaseOne('VPN-ANCELIN', 'set proposal aes256-sha256', 'set dhgrp 19')}\ndiagnose vpn ike gateway clear name VPN-ANCELIN`, SILENT, FORTIOS_REFUSED),
  linux('ch25-exo-refus', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [ALL_LOST]),
  vrp('ch25-exo-remettre', 'R-ANCELIN', 'system-view\nike peer TREVAL\nike-proposal 20\nquit\nundo ike proposal 30\nquit\nreset ike sa\nsave', VRP_SAVED, VRP_REFUSED),
  linux('ch25-exo-verifier', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),
];
