import type { TutorialStep } from '@/labs/tutorial/engine';
import { NO_REPLY, REPLIES } from '@/labs/tutorial/pingResults';
import { fortios, ios, linux, powershell, vrp } from '@/labs/tutorial/deviceSteps';
import { PRE_SHARED_KEYS } from '../../keys';
import { MILLS } from '../../plan';
import { FORTIOS_REFUSED, IOS_CONFIGURED, REFUSED, SILENT, VRP_CONFIGURED, VRP_REFUSED, listen, stopAndRead } from '../listening';
import { ALL_LOST, IOS_SAVED, LAST_RECORD, NO_LOSS, VPN_ERRORS, VRP_SAVED, editPhaseOne } from './shared';

const { treval, kermaric, ancelin, brezac } = MILLS;
const ANCELIN_CALLS = `ping -c 2 ${treval.server}`;
const RETRANSMISSIONS = { head: 4, tail: 3 };

export const PHASE_ONE_DOES_NOT_COME_UP: readonly TutorialStep[] = [
  ios('ch23-filtre-coulisses', 'R-KERMARIC', 'configure terminal\nip access-list extended FILTRE-INTERNET\npermit icmp any any\npermit tcp any any established\ndeny ip any any\nexit\ninterface GigabitEthernet0/0\nip access-group FILTRE-INTERNET in\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  listen('ch23-filtre-ecoute', 'silence.pcap', `"host ${ancelin.public} and host ${kermaric.public} and udp port 500"`),
  powershell('ch23-filtre-panne', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [NO_REPLY(2)]),
  ios('ch23-filtre-q1', 'R-KERMARIC', `ping ${ancelin.public}`, [/Success rate is 100 percent/]),
  ios('ch23-filtre-q2', 'R-KERMARIC', 'show crypto session | include status|Peer|IKE', [/DOWN-NEGOTIATING\nPeer: 203\.0\.113\.14/, /Inactive/]),
  ios('ch23-filtre-q3', 'R-KERMARIC', 'show crypto isakmp sa', [/MM_NO_STATE/]),
  stopAndRead('ch23-filtre-capture', 'tcpdump -n -r silence.pcap | head -n 5', [/phase 1 I ident\n.*phase 1 R ident\n.*phase 1 I ident/]),
  ios('ch23-filtre-coupable', 'R-KERMARIC', 'show running-config interface GigabitEthernet0/0\nshow ip access-lists FILTRE-INTERNET', [/ip access-group FILTRE-INTERNET in/, /30 deny ip any any \(\d+ match/]),
  ios('ch23-filtre-reparer', 'R-KERMARIC', 'configure terminal\ninterface GigabitEthernet0/0\nno ip access-group FILTRE-INTERNET in\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  powershell('ch23-filtre-verifier', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),

  fortios('ch23-algo-coulisses', 'FGT-TREVAL', `${editPhaseOne('VPN-ANCELIN', 'set proposal aes256-sha512')}\ndiagnose vpn ike gateway clear name VPN-ANCELIN`, SILENT, FORTIOS_REFUSED),
  listen('ch23-algo-ecoute', 'refus.pcap', `"host ${ancelin.public} and host ${treval.public} and udp port 500"`),
  linux('ch23-algo-panne', 'PC-ANCELIN', ANCELIN_CALLS, [ALL_LOST]),
  vrp('ch23-algo-huawei', 'R-ANCELIN', 'display ike sa\ndisplay ike error-info', [/203\.0\.113\.2:500 +v2:1/, /phase1 proposal mismatch +v2/]),
  stopAndRead('ch23-algo-capture', "tcpdump -n -v -r refus.pcap | grep -E 'ikev2_|type=(encr|integ|dh|14)'", [/no_protocol_chosen/]),
  fortios('ch23-algo-fgt', 'FGT-TREVAL', VPN_ERRORS, [/peer SA proposal not match local policy/], LAST_RECORD),
  fortios('ch23-algo-comparer-fgt', 'FGT-TREVAL', 'show vpn ipsec phase1-interface VPN-ANCELIN | grep proposal', [/set proposal aes256-sha512/]),
  vrp('ch23-algo-comparer-huawei', 'R-ANCELIN', 'display ike proposal number 20', [/SHA2-256/, /ECP-256/]),
  fortios('ch23-algo-reparer', 'FGT-TREVAL', editPhaseOne('VPN-ANCELIN', 'set proposal aes256-sha256'), SILENT, FORTIOS_REFUSED),
  linux('ch23-algo-verifier', 'PC-ANCELIN', ANCELIN_CALLS, [NO_LOSS]),

  vrp('ch23-cle-coulisses', 'R-ANCELIN', 'system-view\nike peer TREVAL\npre-shared-key cipher Epeautre-Gris-3135\nquit\nquit\nreset ike sa', [VRP_CONFIGURED], VRP_REFUSED),
  fortios('ch23-cle-raz', 'FGT-TREVAL', 'diagnose vpn ike gateway clear name VPN-ANCELIN', SILENT),
  listen('ch23-cle-ecoute', 'cle.pcap', `"host ${ancelin.public} and host ${treval.public}"`),
  linux('ch23-cle-panne', 'PC-ANCELIN', `ping -c 1 ${treval.server}`, [ALL_LOST]),
  stopAndRead('ch23-cle-capture', 'tcpdump -n -r cle.pcap', [/ikev2_init\[R\]/, /ikev2_auth\[R\]/], [/ESP/]),
  vrp('ch23-cle-huawei', 'R-ANCELIN', 'display ike error-info', [/authentication fail +v2/]),
  fortios('ch23-cle-fgt', 'FGT-TREVAL', VPN_ERRORS, [/probable preshared key mismatch/], LAST_RECORD),
  vrp('ch23-cle-illisible', 'R-ANCELIN', 'display ike peer brief\ndisplay current-configuration | include shared', [/pre-shared-key cipher/]),
  vrp('ch23-cle-reparer', 'R-ANCELIN', `system-view\nike peer TREVAL\npre-shared-key cipher ${PRE_SHARED_KEYS.trevalAncelin}\nquit\nquit\nsave`, VRP_SAVED, VRP_REFUSED),
  linux('ch23-cle-verifier', 'PC-ANCELIN', ANCELIN_CALLS, [NO_LOSS]),

  linux('ch23-version-coulisses', 'GW-BREZAC', "sed -i 's/keyexchange=ikev2/keyexchange=ikev1/' /etc/ipsec.conf\nipsec restart", [/Starting strongSwan/]),
  linux('ch23-version-panne', 'SRV-LABO', `ping -c 2 ${treval.desk}`, [ALL_LOST]),
  linux('ch23-version-q1', 'GW-BREZAC', `ping -c 1 ${treval.public}`, [NO_LOSS]),
  listen('ch23-version-ecoute', 'version.pcap', `"host ${brezac.public} and udp port 500"`),
  linux('ch23-version-appel', 'GW-BREZAC', 'ipsec up treval', [/initiating Main Mode IKE_SA/, /peer not responding/], RETRANSMISSIONS),
  stopAndRead('ch23-version-capture', "tcpdump -n -v -r version.pcap | grep isakmp | sort | uniq -c", [/isakmp 1\.0 .*phase 1 I ident/], [/isakmp 2\.0/, /phase 1 R/]),
  fortios('ch23-version-fgt', 'FGT-TREVAL', 'show vpn ipsec phase1-interface VPN-BREZAC | grep ike-version', [/set ike-version 2/]),
  linux('ch23-version-reparer', 'GW-BREZAC', "sed -i 's/keyexchange=ikev1/keyexchange=ikev2/' /etc/ipsec.conf\nipsec restart", [/Starting strongSwan/]),
  linux('ch23-version-verifier', 'SRV-LABO', `ping -c 3 ${treval.desk}`, [/[23] received/]),

  ios('ch23-agressif-coulisses-1', 'R-KERMARIC', 'configure terminal\ncrypto isakmp aggressive-mode disable\nend\nwrite memory\nclear crypto session', IOS_SAVED, REFUSED),
  vrp('ch23-agressif-coulisses-2', 'R-ANCELIN', 'system-view\nike peer KERMARIC\nexchange-mode aggressive\nquit\nquit\nreset ike sa', [VRP_CONFIGURED], VRP_REFUSED),
  listen('ch23-agressif-ecoute', 'agressif.pcap', `"host ${kermaric.public} and udp port 500"`),
  linux('ch23-agressif-panne', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}`, [ALL_LOST]),
  powershell('ch23-agressif-autre-sens', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}`, [/Sent = 1/]),
  stopAndRead('ch23-agressif-capture', 'tcpdump -n -r agressif.pcap | head -n 4', [/phase 1 I agg$/m]),
  ios('ch23-agressif-journal', 'R-KERMARIC', 'show logging | include MODE_FAILURE', [/%CRYPTO-6-IKMP_MODE_FAILURE: Processing of Aggressive mode failed with peer at 203\.0\.113\.14/]),
  vrp('ch23-agressif-reparer', 'R-ANCELIN', 'display ike peer brief\nsystem-view\nike peer KERMARIC\nexchange-mode main\nquit\nquit\nreset ike sa\nsave', [/KERMARIC +v1 +aggressive/, ...VRP_SAVED], VRP_REFUSED),
  ios('ch23-agressif-raz', 'R-KERMARIC', 'clear crypto session', SILENT),
  linux('ch23-agressif-verifier', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}`, [NO_LOSS]),

  fortios('ch23-identite-coulisses', 'FGT-TREVAL', `${editPhaseOne('VPN-BREZAC', 'set peertype one', 'set peerid "labo.brezac.example"')}\ndiagnose vpn ike gateway clear name VPN-BREZAC`, SILENT, FORTIOS_REFUSED),
  linux('ch23-identite-panne', 'GW-BREZAC', 'ipsec restart\nipsec up treval', [/received AUTHENTICATION_FAILED notify error/]),
  fortios('ch23-identite-fgt', 'FGT-TREVAL', 'show vpn ipsec phase1-interface VPN-BREZAC | grep peer', [/set peertype one/, /set peerid "labo\.brezac\.example"/]),
  linux('ch23-identite-linux', 'GW-BREZAC', "ipsec statusall | grep -E 'local|remote'", [/local: +\[C=FR, O=Les Moulins de Treval, CN=203\.0\.113\.18\]/]),
  fortios('ch23-identite-reparer', 'FGT-TREVAL', editPhaseOne('VPN-BREZAC', 'set peertype any'), SILENT, FORTIOS_REFUSED),
  linux('ch23-identite-verifier', 'SRV-LABO', `ping -c 3 ${treval.desk}`, [/[23] received/]),

  vrp('ch23-exo-coulisses', 'R-ANCELIN', 'system-view\nike proposal 20\nauthentication-algorithm sha2-512\nintegrity-algorithm hmac-sha2-512\nquit\nike peer TREVAL\npre-shared-key cipher Epeautre-Gris-3351\nquit\nquit\nreset ike sa', [VRP_CONFIGURED], VRP_REFUSED),
  fortios('ch23-exo-raz', 'FGT-TREVAL', 'diagnose vpn ike gateway clear name VPN-ANCELIN', SILENT),
  linux('ch23-exo-panne', 'PC-ANCELIN', ANCELIN_CALLS, [ALL_LOST]),
  fortios('ch23-exo-indice-1', 'FGT-TREVAL', VPN_ERRORS, [/not match local policy"$/m], LAST_RECORD),
  vrp('ch23-exo-relire', 'R-ANCELIN', 'display ike proposal number 20', [/SHA2-512/]),
  vrp('ch23-exo-reparer-1', 'R-ANCELIN', 'system-view\nike proposal 20\nauthentication-algorithm sha2-256\nintegrity-algorithm hmac-sha2-256\nquit\nquit', [VRP_CONFIGURED], VRP_REFUSED),
  linux('ch23-exo-encore', 'PC-ANCELIN', ANCELIN_CALLS, [ALL_LOST]),
  fortios('ch23-exo-indice-2', 'FGT-TREVAL', VPN_ERRORS, [/probable preshared key mismatch"$(?![\s\S]*logid)/m], LAST_RECORD),
  vrp('ch23-exo-reparer-2', 'R-ANCELIN', `system-view\nike peer TREVAL\npre-shared-key cipher ${PRE_SHARED_KEYS.trevalAncelin}\nquit\nquit\nsave`, VRP_SAVED, VRP_REFUSED),
  linux('ch23-exo-verifier', 'PC-ANCELIN', ANCELIN_CALLS, [NO_LOSS]),
  linux('ch23-exo-verifier-retour', 'SRV-ERP', `ping -c 2 ${ancelin.desk}`, [NO_LOSS]),
];
