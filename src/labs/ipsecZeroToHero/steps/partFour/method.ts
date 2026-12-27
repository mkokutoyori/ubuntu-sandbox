import type { TutorialStep } from '@/labs/tutorial/engine';
import { NO_REPLY, REPLIES } from '@/labs/tutorial/pingResults';
import { fortios, ios, linux, powershell, vrp } from '@/labs/tutorial/deviceSteps';
import { MILLS } from '../../plan';
import { FORTIOS_REFUSED, IOS_CONFIGURED, REFUSED, listen, stopAndRead } from '../listening';
import { ALL_LOST, IOS_SAVED, NO_LOSS, VPN_LOG } from './shared';

const { treval, kermaric, ancelin } = MILLS;

export const TROUBLESHOOTING_METHOD: readonly TutorialStep[] = [
  ios('ch22-joignable-cisco', 'R-KERMARIC', `enable\nping ${ancelin.public}`, [/Success rate is (?:80|100) percent/]),
  fortios('ch22-joignable-fgt', 'FGT-TREVAL', `execute ping ${ancelin.public}`, [NO_LOSS]),
  ios('ch22-session-dort', 'R-KERMARIC', 'show crypto session', [/Session status: DOWN\nPeer: 203\.0\.113\.14/, /Active SAs: 0, origin: crypto map/], REFUSED),
  ios('ch22-journal-session', 'R-KERMARIC', 'configure terminal\ncrypto logging session\nend\nwrite memory', IOS_SAVED, REFUSED),
  listen('ch22-ecoute', 'saine.pcap', `host ${ancelin.public} and not icmp`),
  powershell('ch22-reveil', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  ios('ch22-session-debout', 'R-KERMARIC', 'show crypto session', [/Session status: UP-ACTIVE\nPeer: 203\.0\.113\.14/, /Active SAs: 2/, /Active SAs: 0/]),
  linux('ch22-reveil-treval', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),
  linux('ch22-reveil-brezac', 'SRV-LABO', `ping -c 3 ${treval.server}`, [/[23] received/]),

  ios('ch22-phase1-cisco', 'R-KERMARIC', 'show crypto isakmp sa', [/QM_IDLE/]),
  vrp('ch22-phase1-huawei', 'R-ANCELIN', 'display ike sa', [/203\.0\.113\.10:500 +RD\|A +v1:1/, /203\.0\.113\.2:500 +RD\|ST\|A +v2:1/]),
  fortios('ch22-phase1-fgt', 'FGT-TREVAL', 'diagnose vpn ike gateway list name VPN-ANCELIN', [/IKE SA: created 1\/1/, /IPsec SA: created 1\/1/]),
  linux('ch22-phase1-linux', 'GW-BREZAC', 'ipsec status', [/ESTABLISHED/, /INSTALLED, TUNNEL/]),

  ios('ch22-compteurs-1', 'R-KERMARIC', `show crypto ipsec sa peer ${ancelin.public} | include ident|caps|error`, [/#pkts encaps: 2,/, /#pkts decaps: 2,/]),
  powershell('ch22-compteurs-ping', 'PC-KERMARIC', `ping -n 4 ${ancelin.desk}`, [REPLIES(4)]),
  ios('ch22-compteurs-2', 'R-KERMARIC', `show crypto ipsec sa peer ${ancelin.public} | include caps|error`, [/#pkts encaps: 6,/, /#pkts decaps: 6,/]),
  vrp('ch22-compteurs-huawei', 'R-ANCELIN', `display ipsec sa remote ${kermaric.public} | include packet`, [/Outpacket count +: 6/, /Inpacket count +: 6/]),
  fortios('ch22-compteurs-fgt', 'FGT-TREVAL', 'get vpn ipsec tunnel summary', [/'VPN-ANCELIN' .*selectors\(total,up\): 1\/1 +rx\(pkt,err\): 2\/0 +tx\(pkt,err\): 2\/0/]),
  linux('ch22-compteurs-linux', 'GW-BREZAC', "ip -s xfrm state | grep -E '^src|\\(bytes\\), [0-9]|failed'", [/src 203\.0\.113\.18 dst 203\.0\.113\.2/, /replay 0 failed 0/]),

  ios('ch22-journal-cisco', 'R-KERMARIC', 'show logging | include CRYPTO', [/%CRYPTO-5-SESSION_STATUS: Crypto tunnel is UP .*Peer 203\.0\.113\.14:500/]),
  fortios('ch22-journal-fgt', 'FGT-TREVAL', `${VPN_LOG}\nexecute log filter view-lines 5\nexecute log display`, [/action="tunnel-up"/, /logid="0101037127"/], { ...FORTIOS_REFUSED, head: 8, tail: 0, shows: [/action="tunnel-up"/] }),
  fortios('ch22-heure-fgt', 'FGT-TREVAL', 'execute time', [/current time is/]),
  ios('ch22-heure-cisco', 'R-KERMARIC', 'show clock', [/UTC/]),
  vrp('ch22-journal-huawei', 'R-ANCELIN', 'display ike error-info', [/current info Num :0/]),
  linux('ch22-journal-linux', 'GW-BREZAC', "grep charon /var/log/syslog | tail -n 3 | cut -d ' ' -f 5-", [/CHILD_SA treval\{\d+\} established/]),
  stopAndRead('ch22-capture-saine', 'tcpdump -n -r saine.pcap | head -n 12', [/phase 1 I ident$/m, /oakley-quick\[E\]$/m, /ESP\(spi/]),

  ios('ch22-exo-coulisses', 'R-KERMARIC', 'configure terminal\ninterface GigabitEthernet0/0\nno crypto map MOULINS\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  listen('ch22-exo-ecoute', 'exercice.pcap', `"host ${kermaric.public} and (udp port 500 or esp)"`),
  powershell('ch22-exo-panne', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [NO_REPLY(2)]),
  linux('ch22-exo-panne-ancelin', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}`, [ALL_LOST]),
  ios('ch22-exo-q1', 'R-KERMARIC', `ping ${ancelin.public}`, [/Success rate is 100 percent/]),
  ios('ch22-exo-q2', 'R-KERMARIC', 'show crypto session\nshow crypto map | include Map|Peer|Interfaces|Gigabit', [/Interfaces using crypto map MOULINS:/], { forbids: [/GigabitEthernet0\/0|Session status/] }),
  stopAndRead('ch22-exo-capture', 'tcpdump -n -r exercice.pcap', [/203\.0\.113\.14\.500 > 203\.0\.113\.10\.500: isakmp: phase 1 I ident$/m], [/203\.0\.113\.10\.500 >/]),
  ios('ch22-exo-reparer', 'R-KERMARIC', 'configure terminal\ninterface GigabitEthernet0/0\ncrypto map MOULINS\nend\nwrite memory\nshow crypto map | include Map|Interfaces|Gigabit', [/^\[OK\]$/m, /GigabitEthernet0\/0/], REFUSED),
  powershell('ch22-exo-verifier', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  linux('ch22-exo-verifier-ancelin', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}`, [NO_LOSS]),
];
