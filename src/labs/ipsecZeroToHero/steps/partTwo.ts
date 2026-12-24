import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, ios, linux, powershell, vrp } from '@/labs/tutorial/deviceSteps';
import { PRE_SHARED_KEYS } from '../keys';
import { MILLS } from '../plan';
import { LINUX_GATEWAY } from './brezac';
import { IOS_CONFIGURED, VRP_CONFIGURED, listen, stopAndRead } from './listening';

const { treval, kermaric, ancelin, brezac, extranet } = MILLS;
const SILO = '10.21.0.1';
const CATALOGUE = `curl.exe -s -m 5 -o NUL -w "%{http_code} %{size_download} octets\\n" http://${treval.server}/catalogue.txt`;
const NO_LOSS = /, 0% packet loss/;
const ALL_LOST = /, 100% packet loss/;
const LINK_LAN = '0.0.0.255';
const REPLIES = (count: number): RegExp => new RegExp(`Received = ${count}, Lost = 0`);
const NO_REPLY = (count: number): RegExp => new RegExp(`Received = 0, Lost = ${count}`);
const SILENT = [/^\s*$/];
const REFUSED = { forbids: [/^%/m] };
const VRP_REFUSED = { forbids: [/^Error/m] };
const FORTIOS_REFUSED = { forbids: [/Command fail|command parse error|Unknown action/i] };

const TWO_SIZES = `for s in 56 1372; do ping -c 1 -q -s $s ${kermaric.desk} | grep packets; done`;
const TWICE_NO_LOSS = /(?:^.*, 0% packet loss.*\n?){2}/m;
const ANCELIN_POLICY = (proposal: string): string => `system-view\nipsec policy MOULINS 10 isakmp\nproposal ${proposal}\nquit\nquit\nreset ike sa`;
const KERMARIC_MAP = (transformSet: string): string => `configure terminal\ncrypto map MOULINS 10 ipsec-isakmp\nset transform-set ${transformSet}\nend\nclear crypto session`;

const READING_IKEV1: readonly TutorialStep[] = [
  ios('ch07-remise-a-zero', 'R-KERMARIC', 'enable\nclear crypto session', SILENT),
  listen('ch07-ecoute', 'ikev1.pcap', 'udp port 500'),
  ios('ch07-debug', 'R-KERMARIC', 'debug crypto isakmp', [/Crypto ISAKMP debugging is on/]),
  powershell('ch07-ping', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}`, [REPLIES(1)]),
  stopAndRead('ch07-bavarde', 'tcpdump -n -v -r ikev1.pcap', [/type=enc value=aes/, /ke: key len=256/, /\[encrypted id\]/, /oakley-quick\[E\]/]),
  linux('ch07-cookies', 'ECOUTE', 'tcpdump -n -vv -c 2 -r ikev1.pcap | grep cookie', [/cookie [0-9a-f]{16}->0000000000000000/, /cookie [0-9a-f]{16}->(?!0000000000000000)[0-9a-f]{16}/]),
  linux('ch07-octets', 'ECOUTE', 'tcpdump -n -X -c 1 -r ikev1.pcap', [/0x0030: {2}0000 0000 0000 007c 0d00 0038 0000 0001/, /8001 0007 8002 0004 8004 000e/, /8003 0001 800b 0001 800c 7080 800e 0100/]),
  ios('ch07-journal-complet', 'R-KERMARIC', 'undebug all\nshow logging | include ISAKMP', [/beginning Main Mode exchange/, /atts are acceptable/, /SKEYID state generated/, /has been authenticated/, /beginning Quick Mode exchange/]),
  ios('ch07-journal', 'R-KERMARIC', 'show logging | include State', [/New State = IKE_I_MM_SA_SETUP/, /New State = IKE_I_MM_KEY_EXCH/, /IKE_P1_COMPLETE/]),
  ios('ch07-sa-detail', 'R-KERMARIC', 'show crypto isakmp sa detail', [/203\.0\.113\.14 +ACTIVE aes +sha256 psk +14 07:5\d:\d\d/]),

  ios('ch07-mauvaise-cle', 'R-KERMARIC', `configure terminal\ncrypto isakmp key Meule-Brise-1187 address ${ancelin.public}\nend\nclear crypto session`, [IOS_CONFIGURED], REFUSED),
  listen('ch07-mauvaise-cle-ecoute', 'cle.pcap', 'udp port 500'),
  powershell('ch07-mauvaise-cle-ping', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}`, [NO_REPLY(1)]),
  ios('ch07-mauvaise-cle-etat', 'R-KERMARIC', 'show crypto isakmp sa', [/MM_KEY_EXCH/]),
  stopAndRead('ch07-mauvaise-cle-lecture', 'tcpdump -n -r cle.pcap', [/phase 1 I ident\[E\]$/m, /phase 1 R inf$/m], [/R ident\[E\]/]),
  ios('ch07-mauvais-hachage', 'R-KERMARIC', `configure terminal\ncrypto isakmp key ${PRE_SHARED_KEYS.kermaricAncelin} address ${ancelin.public}\ncrypto isakmp policy 10\nhash sha384\nend\nclear crypto session`, [IOS_CONFIGURED], REFUSED),
  listen('ch07-mauvais-hachage-ecoute', 'hachage.pcap', 'udp port 500'),
  powershell('ch07-mauvais-hachage-ping', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}`, [NO_REPLY(1)]),
  ios('ch07-mauvais-hachage-etat', 'R-KERMARIC', 'show crypto isakmp sa', [/MM_NO_STATE/]),
  stopAndRead('ch07-mauvais-hachage-lecture', "tcpdump -n -v -r hachage.pcap | grep -E 'phase|type=hash|type=NO'", [/value=sha2-384/, /phase 1 R inf:/, /type=NO-PROPOSAL-CHOSEN/]),
  ios('ch07-reparer', 'R-KERMARIC', 'configure terminal\ncrypto isakmp policy 10\nhash sha256\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  vrp('ch07-silence-coupure', 'R-ANCELIN', 'display clock', [/./], { powerSwitch: { device: 'R-ANCELIN', to: 'off' } }),
  listen('ch07-silence-ecoute', 'silence.pcap', 'udp port 500'),
  powershell('ch07-silence-ping', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}`, [NO_REPLY(1)]),
  ios('ch07-silence-etat', 'R-KERMARIC', 'show crypto isakmp sa', [/MM_NO_STATE/]),
  stopAndRead('ch07-silence-lecture', 'tcpdump -n -r silence.pcap', [/phase 1 I ident$/m], [/ R /]),
  vrp('ch07-silence-retour', 'R-ANCELIN', 'display clock', [/2026-12-28/], { powerSwitch: { device: 'R-ANCELIN', to: 'on' } }),

  vrp('ch07-agressif', 'R-ANCELIN', 'system-view\nike peer KERMARIC\nexchange-mode aggressive\nquit\nquit\nreset ike sa', [VRP_CONFIGURED], VRP_REFUSED),
  listen('ch07-agressif-ecoute', 'agressif.pcap', 'udp port 500'),
  linux('ch07-agressif-ping', 'PC-ANCELIN', `ping -c 1 ${kermaric.desk}`, [NO_LOSS]),
  stopAndRead('ch07-agressif-lecture', "tcpdump -n -v -r agressif.pcap | grep -E 'phase|hash: len|nonce|ke: key'", [/phase 1 I agg:/, /phase 1 R agg:/, /\(hash: len=32\)/]),
  vrp('ch07-principal', 'R-ANCELIN', 'system-view\nike peer KERMARIC\nexchange-mode main\nquit\nquit\nreset ike sa\nsave', [/Save the configuration successfully\./], VRP_REFUSED),
  linux('ch07-principal-ping', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}`, [NO_LOSS]),

  vrp('ch07-exo-coulisses', 'R-ANCELIN', 'system-view\nike proposal 10\ndh group19\nquit\nipsec proposal AES256-SHA256\nesp authentication-algorithm sha2-384\nquit\nquit\nreset ike sa', [VRP_CONFIGURED], VRP_REFUSED),
  ios('ch07-exo-raz', 'R-KERMARIC', 'clear crypto session', SILENT),
  powershell('ch07-exo-panne', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [NO_REPLY(2)]),
  ios('ch07-exo-etat', 'R-KERMARIC', 'show crypto isakmp sa', [/MM_NO_STATE/]),
  vrp('ch07-exo-relire', 'R-ANCELIN', 'display ike proposal number 10', [/DH group/]),
  vrp('ch07-exo-reparer', 'R-ANCELIN', 'system-view\nike proposal 10\ndh group14\nquit\nquit', [VRP_CONFIGURED], VRP_REFUSED),
  ios('ch07-exo-repartir', 'R-KERMARIC', 'clear crypto session', SILENT),
  listen('ch07-exo-ecoute', 'autopsie.pcap', 'udp port 500'),
  powershell('ch07-exo-encore', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}`, [NO_REPLY(1)]),
  ios('ch07-exo-etat-2', 'R-KERMARIC', `show crypto isakmp sa\nshow crypto ipsec sa peer ${ancelin.public} | include spi`, [/QM_IDLE/]),
  stopAndRead('ch07-exo-lecture', 'tcpdump -n -r autopsie.pcap', [/phase 1 R ident\[E\]$/m, /phase 2\/others I oakley-quick\[E\]$/m, /phase 2\/others R inf\[E\]$/m]),
  vrp('ch07-exo-relire-2', 'R-ANCELIN', 'display ipsec proposal name AES256-SHA256', [/SHA2-HMAC-384/]),
  vrp('ch07-exo-reparer-2', 'R-ANCELIN', 'system-view\nipsec proposal AES256-SHA256\nesp authentication-algorithm sha2-256\nquit\nquit\nsave', [/Save the configuration successfully\./], VRP_REFUSED),
  ios('ch07-exo-repartir-2', 'R-KERMARIC', 'clear crypto session\nwrite memory', [/^\[OK\]$/m]),
  powershell('ch07-exo-verifier', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
];

const IKEV2: readonly TutorialStep[] = [
  fortios('ch08-fgt-phase1', 'FGT-TREVAL', `config vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset interface "wan1"\nset ike-version 2\nset peertype any\nset proposal aes256-sha256\nset dhgrp 14\nset remote-gw ${kermaric.public}\nset psksecret "${PRE_SHARED_KEYS.trevalKermaric}"\nnext\nend`, [/new entry 'VPN-KERMARIC' added/], FORTIOS_REFUSED),
  fortios('ch08-fgt-phase2', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit "VPN-KERMARIC-P2"\nset phase1name "VPN-KERMARIC"\nset proposal aes256-sha256\nset pfs disable\nset src-subnet 10.10.0.0 255.255.255.0\nset dst-subnet 10.20.0.0 255.255.255.0\nnext\nend', [/new entry 'VPN-KERMARIC-P2' added/], FORTIOS_REFUSED),
  fortios('ch08-fgt-route', 'FGT-TREVAL', 'config router static\nedit 10\nset dst 10.20.0.0 255.255.255.0\nset device "VPN-KERMARIC"\nnext\nend', [/new entry '10' added/], FORTIOS_REFUSED),
  fortios('ch08-fgt-politiques', 'FGT-TREVAL', 'config firewall address\nedit "NET-TREVAL"\nset subnet 10.10.0.0 255.255.255.0\nnext\nedit "NET-KERMARIC"\nset subnet 10.20.0.0 255.255.255.0\nnext\nend\nconfig firewall policy\nedit 10\nset name "Treval-vers-Kermaric"\nset srcintf "port1"\nset dstintf "VPN-KERMARIC"\nset srcaddr "NET-TREVAL"\nset dstaddr "NET-KERMARIC"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nedit 11\nset name "Kermaric-vers-Treval"\nset srcintf "VPN-KERMARIC"\nset dstintf "port1"\nset srcaddr "NET-KERMARIC"\nset dstaddr "NET-TREVAL"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nend', [/new entry 'NET-KERMARIC' added/, /new entry '11' added/], FORTIOS_REFUSED),
  fortios('ch08-fgt-resume', 'FGT-TREVAL', 'get vpn ipsec tunnel summary', [/'VPN-KERMARIC' 203\.0\.113\.10:0 +selectors\(total,up\): 1\/0/]),
  ios('ch08-cisco-proposition', 'R-KERMARIC', 'configure terminal\ncrypto ikev2 proposal PROP-MOULINS\nencryption aes-cbc-256\nintegrity sha256\ngroup 14\nexit\ncrypto ikev2 policy POL-MOULINS\nproposal PROP-MOULINS\nexit', [IOS_CONFIGURED], REFUSED),
  ios('ch08-cisco-profil', 'R-KERMARIC', `crypto ikev2 keyring CLES\npeer TREVAL\naddress ${treval.public}\npre-shared-key ${PRE_SHARED_KEYS.trevalKermaric}\nexit\nexit\ncrypto ikev2 profile PROFIL-TREVAL\nmatch identity remote address ${treval.public} 255.255.255.255\nauthentication remote pre-share\nauthentication local pre-share\nkeyring local CLES\nexit`, SILENT, REFUSED),
  ios('ch08-cisco-map', 'R-KERMARIC', `ip access-list extended KERMARIC-TREVAL\npermit ip 10.20.0.0 ${LINK_LAN} 10.10.0.0 ${LINK_LAN}\nexit\ncrypto map MOULINS 20 ipsec-isakmp\nset peer ${treval.public}\nset transform-set AES256-SHA256\nset ikev2-profile PROFIL-TREVAL\nmatch address KERMARIC-TREVAL\nend\nwrite memory`, [/^\[OK\]$/m], REFUSED),
  listen('ch08-ecoute', 'ikev2.pcap', 'ip'),
  powershell('ch08-premier', 'PC-KERMARIC', `curl.exe -s http://${treval.server}/`, [/commandes de farine/], { advanceMs: 2_000 }),
  stopAndRead('ch08-lecture', 'tcpdump -n -r ikev2.pcap -c 8', [/ikev2_init\[I\]/, /ikev2_init\[R\]/, /ikev2_auth\[I\]/, /ikev2_auth\[R\]/, /ESP/]),
  linux('ch08-bavarde', 'ECOUTE', 'tcpdump -n -v -c 4 -r ikev2.pcap udp port 500', [/v2ke: len=256 group=modp2048/, /nat_detection_source_ip/, /v2e: len=/]),
  linux('ch08-octets', 'ECOUTE', 'tcpdump -n -X -c 1 -r ikev2.pcap udp port 500 | head -n 6', [/0x0020: {2}.{9} 0000 0000 0000 0000 2120 2208/, /0x0030: {2}0000 0000 0000 01b0/]),
  ios('ch08-cisco-sa', 'R-KERMARIC', 'show crypto ikev2 sa\nshow crypto ikev2 session', [/READY/, /DH Grp:14, Auth sign: PSK/, /Child sa: local selector +10\.20\.0\.0\/0 - 10\.20\.0\.255\/65535/]),
  ios('ch08-cisco-isakmp', 'R-KERMARIC', 'show crypto isakmp sa', [/IPv4 Crypto ISAKMP SA/], { forbids: [/203\.0\.113\.2 /] }),
  fortios('ch08-fgt-etat', 'FGT-TREVAL', 'get vpn ipsec tunnel summary\ndiagnose vpn ike gateway list name VPN-KERMARIC', [/selectors\(total,up\): 1\/1/, /IKE SA: created 1\/1/]),
  powershell('ch08-direction', 'PC-DIRECTION', `ping -n 2 ${kermaric.desk}`, [REPLIES(2)]),

  ios('ch08-debug', 'R-KERMARIC', 'clear logging\ndebug crypto ikev2\nclear crypto session', [/IKEv2 default debugging is on/]),
  powershell('ch08-debug-ping', 'PC-KERMARIC', `ping -n 1 ${treval.desk}`, [REPLIES(1)]),
  ios('ch08-debug-journal', 'R-KERMARIC', 'undebug all\nshow logging | begin IKEv2:', [/Responder SPI : 0{16} Message id: 0/, /IKE_SA_INIT Exchange RESPONSE/, /SA KE N NOTIFY\(NAT_DETECTION_SOURCE_IP\)/, /Message id: 1/, /IKE_AUTH Exchange RESPONSE/]),
  ios('ch08-detail', 'R-KERMARIC', 'show crypto ikev2 sa detailed', [/Local spi: [0-9A-F]{16}/, /Local req msg id: +2/, /Initiator of SA : Yes/]),

  listen('ch08-ke-ecoute', 'groupes.pcap', 'udp port 500'),
  fortios('ch08-ke-groupes', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset dhgrp 19 14\nnext\nend\ndiagnose vpn ike gateway clear name VPN-KERMARIC', SILENT, { ...FORTIOS_REFUSED, advanceMs: 1_000 }),
  powershell('ch08-ke-ping', 'PC-DIRECTION', `ping -n 1 ${kermaric.desk}`, [REPLIES(1)], { advanceMs: 1_000 }),
  stopAndRead('ch08-ke-lecture', "tcpdump -n -v -r groupes.pcap | grep -E 'ikev2_|v2ke|type=17'", [/v2ke: len=65 group=#19/, /type=17/, /v2ke: len=256 group=modp2048/, /ikev2_auth\[R\]/]),
  listen('ch08-aucun-ecoute', 'refus.pcap', 'udp port 500'),
  fortios('ch08-aucun-groupes', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset dhgrp 19\nnext\nend\ndiagnose vpn ike gateway clear name VPN-KERMARIC', SILENT, { ...FORTIOS_REFUSED, advanceMs: 1_000 }),
  powershell('ch08-aucun-ping', 'PC-DIRECTION', `ping -n 1 ${kermaric.desk}`, [NO_REPLY(1)], { advanceMs: 1_000 }),
  stopAndRead('ch08-aucun-lecture', "tcpdump -n -v -r refus.pcap | grep -E 'ikev2_|v2ke|type=14'", [/no_protocol_chosen/], [/ikev2_auth/]),
  fortios('ch08-aucun-reparer', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset dhgrp 14\nnext\nend', SILENT, FORTIOS_REFUSED),

  ios('ch08-etroit', 'R-KERMARIC', `configure terminal\nip access-list extended KERMARIC-TREVAL\nno permit ip 10.20.0.0 ${LINK_LAN} 10.10.0.0 ${LINK_LAN}\npermit ip 10.20.0.0 ${LINK_LAN} host ${treval.server}\nend\nclear crypto session`, [IOS_CONFIGURED], REFUSED),
  powershell('ch08-etroit-pings', 'PC-KERMARIC', `ping -n 1 ${treval.server}\nping -n 1 ${treval.desk}`, [REPLIES(1), NO_REPLY(1)]),
  ios('ch08-etroit-session', 'R-KERMARIC', 'show crypto ikev2 session | include selector', [/remote selector 10\.10\.0\.20\/0 - 10\.10\.0\.20\/65535/]),
  ios('ch08-etroit-reparer', 'R-KERMARIC', `configure terminal\nip access-list extended KERMARIC-TREVAL\nno permit ip 10.20.0.0 ${LINK_LAN} host ${treval.server}\npermit ip 10.20.0.0 ${LINK_LAN} 10.10.0.0 ${LINK_LAN}\nend\nclear crypto session\nwrite memory`, [/^\[OK\]$/m], REFUSED),
  fortios('ch08-etroit-raz', 'FGT-TREVAL', 'diagnose vpn ike gateway clear name VPN-KERMARIC', SILENT),

  linux('ch08-comptes', 'ECOUTE', `for f in ikev1 ikev2; do tcpdump -n -v -r $f.pcap udp port 500 2>/dev/null | awk -v f=$f '/length [0-9]+\\)$/ { gsub(/\\)/, ""); n++; o += $NF } END { print f " : " n " messages, " o " octets" }'; done`, [/^ikev1 : 9 messages, 1848 octets$/m, /^ikev2 : 4 messages, 1424 octets$/m]),

  ios('ch08-enfant', 'R-KERMARIC', 'configure terminal\ncrypto ipsec transform-set VIEUX esp-aes 128 esp-sha-hmac\ncrypto map MOULINS 20 ipsec-isakmp\nset transform-set VIEUX\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  listen('ch08-enfant-ecoute', 'enfant.pcap', 'udp port 500'),
  powershell('ch08-enfant-ping', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [NO_REPLY(2)]),
  ios('ch08-enfant-etat', 'R-KERMARIC', 'show crypto ikev2 sa\nshow crypto session', [/READY/, /Session status: UP-IDLE/]),
  fortios('ch08-enfant-fgt', 'FGT-TREVAL', 'diagnose vpn ike gateway list name VPN-KERMARIC', [/IKE SA: created 1\/1/, /IPsec SA: created 0\/1/]),
  stopAndRead('ch08-enfant-lecture', 'tcpdump -n -r enfant.pcap', [/ikev2_auth\[R\]/, /child_sa\[I\]/, /child_sa\[R\]/]),
  ios('ch08-enfant-reparer', 'R-KERMARIC', 'configure terminal\ncrypto map MOULINS 20 ipsec-isakmp\nset transform-set AES256-SHA256\nexit\nno crypto ipsec transform-set VIEUX\nend\nclear crypto session\nwrite memory', [/^\[OK\]$/m], REFUSED),

  ios('ch08-exo-coulisses', 'R-KERMARIC', 'configure terminal\ncrypto ikev2 keyring CLES\npeer TREVAL\npre-shared-key Froment-Dore-2460\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  listen('ch08-exo-ecoute', 'exercice.pcap', 'udp port 500'),
  powershell('ch08-exo-panne', 'PC-KERMARIC', `ping -n 1 ${treval.desk}`, [NO_REPLY(1)]),
  stopAndRead('ch08-exo-lecture', 'tcpdump -n -r exercice.pcap', [/ikev2_auth\[R\]/]),
  ios('ch08-exo-etat', 'R-KERMARIC', 'show crypto ikev2 sa', [/There are no IKEv2 SAs\./]),
  ios('ch08-exo-reparer', 'R-KERMARIC', `configure terminal\ncrypto ikev2 keyring CLES\npeer TREVAL\npre-shared-key ${PRE_SHARED_KEYS.trevalKermaric}\nend\nclear crypto session\nwrite memory`, [/^\[OK\]$/m], REFUSED),
  powershell('ch08-exo-verifier', 'PC-KERMARIC', `ping -n 2 ${treval.desk}`, [REPLIES(2)]),
];

const ALGORITHMS: readonly TutorialStep[] = [
  ios('ch09-menu', 'R-KERMARIC', 'configure terminal\ncrypto isakmp policy 99\nencryption ?\nhash ?\ngroup ?\nexit\nno crypto isakmp policy 99\nend', [/3des +Three key triple DES/, /md5 +Message Digest 5/, /19 +Diffie-Hellman group 19/], REFUSED),
  ios('ch09-pfs-cisco', 'R-KERMARIC', 'configure terminal\ncrypto map MOULINS 10 ipsec-isakmp\nset pfs group14\nend\nwrite memory\nclear crypto session', [/^\[OK\]$/m], REFUSED),
  linux('ch09-pfs-seul', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}`, [ALL_LOST]),
  vrp('ch09-pfs-huawei', 'R-ANCELIN', 'system-view\nipsec policy MOULINS 10 isakmp\npfs dh-group14\nquit\nquit\nsave', [/Save the configuration successfully\./], VRP_REFUSED),
  ios('ch09-pfs-raz', 'R-KERMARIC', 'clear crypto session', SILENT),
  listen('ch09-pfs-ecoute', 'pfs.pcap', 'udp port 500'),
  powershell('ch09-pfs-ping', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}`, [REPLIES(1)]),
  stopAndRead('ch09-pfs-lecture', "tcpdump -n -v -r pfs.pcap | grep -o 'length [0-9]*' | tail -n 9 | nl", [/7\s+length 472/, /9\s+length 104/]),
  ios('ch09-pfs-vue', 'R-KERMARIC', `show crypto ipsec sa peer ${ancelin.public} | include PFS`, [/PFS \(Y\/N\): Y, DH group: group14/]),
  fortios('ch09-gcm-fgt', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset proposal aes256-sha384\nset dhgrp 19\nnext\nend\nconfig vpn ipsec phase2-interface\nedit "VPN-KERMARIC-P2"\nset proposal aes256gcm\nset pfs enable\nset dhgrp 19\nnext\nend', SILENT, FORTIOS_REFUSED),
  ios('ch09-gcm-cisco', 'R-KERMARIC', 'configure terminal\ncrypto ikev2 proposal PROP-MOULINS\nintegrity sha384\ngroup 19\nexit\ncrypto ipsec transform-set AES256-GCM esp-gcm 256\nmode tunnel\nexit\ncrypto map MOULINS 20 ipsec-isakmp\nset transform-set AES256-GCM\nset pfs group19\nend\nwrite memory\nclear crypto session', [/^\[OK\]$/m], REFUSED),
  fortios('ch09-gcm-raz', 'FGT-TREVAL', 'diagnose vpn ike gateway clear name VPN-KERMARIC', SILENT),
  listen('ch09-gcm-ecoute', 'gcm.pcap', 'esp'),
  linux('ch09-gcm-ping', 'SRV-ERP', TWO_SIZES, [TWICE_NO_LOSS]),
  linux('ch09-cbc-ping', 'PC-ANCELIN', TWO_SIZES, [TWICE_NO_LOSS]),
  stopAndRead('ch09-gcm-lecture', 'tcpdump -n -r gcm.pcap', [/203\.0\.113\.2 > 203\.0\.113\.10: ESP\(.*length 120$/m, /203\.0\.113\.14 > 203\.0\.113\.10: ESP\(.*length 136$/m]),
  ios('ch09-gcm-ike', 'R-KERMARIC', `show crypto ikev2 sa\nshow crypto ipsec sa peer ${treval.public} | include PFS|transform|IV|mtu`, [/PRF: SHA384, Hash: SHA384, DH Grp:19/, /IV size: 8 bytes/, /plaintext mtu 1446/]),

  ios('ch09-peser-cisco', 'R-KERMARIC', `configure terminal\ncrypto ipsec transform-set ESSAI-1 esp-3des esp-sha-hmac\ncrypto ipsec transform-set ESSAI-2 esp-aes 256 esp-sha512-hmac\nend\n${KERMARIC_MAP('ESSAI-1')}`, [IOS_CONFIGURED], REFUSED),
  vrp('ch09-peser-huawei', 'R-ANCELIN', `system-view\nipsec proposal ESSAI-1\nesp encryption-algorithm 3des\nesp authentication-algorithm sha1\nquit\nipsec proposal ESSAI-2\nesp encryption-algorithm aes-256\nesp authentication-algorithm sha2-512\nquit\nquit\n${ANCELIN_POLICY('ESSAI-1')}`, [VRP_CONFIGURED], VRP_REFUSED),
  listen('ch09-peser-ecoute', 'pesee.pcap', 'esp'),
  linux('ch09-peser-ping-1', 'PC-ANCELIN', TWO_SIZES, [TWICE_NO_LOSS]),
  ios('ch09-peser-bascule-cisco', 'R-KERMARIC', KERMARIC_MAP('ESSAI-2'), [IOS_CONFIGURED], REFUSED),
  vrp('ch09-peser-bascule-huawei', 'R-ANCELIN', ANCELIN_POLICY('ESSAI-2'), [VRP_CONFIGURED], VRP_REFUSED),
  linux('ch09-peser-ping-2', 'PC-ANCELIN', TWO_SIZES, [TWICE_NO_LOSS]),
  stopAndRead('ch09-peser-lecture', 'tcpdump -n -r pesee.pcap | grep "14 >"', [/length 116$/m, /length 1436$/m, /length 152$/m, /length 1464$/m]),
  ios('ch09-peser-retour-cisco', 'R-KERMARIC', `${KERMARIC_MAP('AES256-SHA256')}\nconfigure terminal\nno crypto ipsec transform-set ESSAI-1\nno crypto ipsec transform-set ESSAI-2\nend\nwrite memory`, [/^\[OK\]$/m], REFUSED),
  vrp('ch09-peser-retour-huawei', 'R-ANCELIN', `${ANCELIN_POLICY('AES256-SHA256')}\nsystem-view\nundo ipsec proposal ESSAI-1\nundo ipsec proposal ESSAI-2\nquit\nsave`, [/Save the configuration successfully\./], VRP_REFUSED),
  linux('ch09-peser-verifier', 'PC-ANCELIN', TWO_SIZES, [TWICE_NO_LOSS]),

  ios('ch09-prf-casser', 'R-KERMARIC', 'configure terminal\ncrypto ikev2 proposal PROP-MOULINS\nprf sha256\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  listen('ch09-prf-ecoute', 'prf.pcap', 'udp port 500'),
  powershell('ch09-prf-ping', 'PC-KERMARIC', `ping -n 1 ${treval.desk}`, [NO_REPLY(1)]),
  stopAndRead('ch09-prf-lecture', "tcpdump -n -v -r prf.pcap | grep -E 'init|type=prf|type=integ|type=14'", [/type=prf id=#5/, /type=integ id=#13/, /no_protocol_chosen/]),
  ios('ch09-ike-gcm-cisco', 'R-KERMARIC', 'configure terminal\ncrypto ikev2 proposal PROP-MOULINS\nencryption aes-gcm-256\nno integrity\nprf sha384\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  fortios('ch09-ike-gcm-fgt', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset proposal aes256gcm-prfsha384\nnext\nend\ndiagnose vpn ike gateway clear name VPN-KERMARIC', SILENT, FORTIOS_REFUSED),
  powershell('ch09-ike-gcm-ping', 'PC-KERMARIC', `ping -n 1 ${treval.desk}`, [REPLIES(1)]),
  ios('ch09-ike-gcm-vue', 'R-KERMARIC', 'show crypto ikev2 sa', [/Encr: AES-GCM, keysize: 256, PRF: SHA384, Hash: None/]),
  ios('ch09-ike-retour-cisco', 'R-KERMARIC', 'configure terminal\ncrypto ikev2 proposal PROP-MOULINS\nencryption aes-cbc-256\nintegrity sha384\nno prf\nend\nclear crypto session\nwrite memory', [/^\[OK\]$/m], REFUSED),
  fortios('ch09-ike-retour-fgt', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-KERMARIC"\nset proposal aes256-sha384\nnext\nend\ndiagnose vpn ike gateway clear name VPN-KERMARIC', SILENT, FORTIOS_REFUSED),
  powershell('ch09-ike-retour-ping', 'PC-KERMARIC', `ping -n 1 ${treval.desk}`, [REPLIES(1)]),
];

const TUNNEL_LIFE: readonly TutorialStep[] = [
  ios('ch10-duree-cisco', 'R-KERMARIC', 'configure terminal\ncrypto map MOULINS 10 ipsec-isakmp\nset security-association lifetime seconds 600\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  listen('ch10-ecoute', 'vie.pcap', `host ${ancelin.public}`),
  powershell('ch10-ping-1', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  ios('ch10-jeune', 'R-KERMARIC', `show crypto ipsec sa peer ${ancelin.public} | include outbound spi|remaining|encaps`, [/\/599\)/], { advanceMs: 1_000 }),
  ios('ch10-vieux', 'R-KERMARIC', `show crypto ipsec sa peer ${ancelin.public} | include outbound spi|remaining|encaps`, [/\/9\)/], { advanceMs: 590_000 }),
  ios('ch10-neuf', 'R-KERMARIC', `show crypto ipsec sa peer ${ancelin.public} | include outbound spi|remaining|encaps`, [/\/59\d\)|\/58\d\)/], { advanceMs: 20_000 }),
  powershell('ch10-ping-2', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  stopAndRead('ch10-lecture', 'tcpdump -n -r vie.pcap | tail -n 11', [/oakley-quick\[E\]$/m, /seq=0x1\)/]),
  ios('ch10-duree-retour', 'R-KERMARIC', 'configure terminal\ncrypto map MOULINS 10 ipsec-isakmp\nno set security-association lifetime seconds\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  ios('ch10-volume-vue', 'R-KERMARIC', 'show crypto map | include Peer|lifetime', [/4608000 kilobytes\/3600 seconds/]),
  ios('ch10-volume', 'R-KERMARIC', 'configure terminal\ncrypto map MOULINS 10 ipsec-isakmp\nset security-association lifetime kilobytes 2560\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  powershell('ch10-volume-ping', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)], { advanceMs: 1_000 }),
  ios('ch10-volume-sa', 'R-KERMARIC', `show crypto ipsec sa peer ${ancelin.public} | include remaining`, [/\(k\/sec\): \(2559\/3599\)/], { advanceMs: 1_000 }),
  ios('ch10-volume-retour', 'R-KERMARIC', 'configure terminal\ncrypto map MOULINS 10 ipsec-isakmp\nno set security-association lifetime kilobytes\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),

  powershell('ch10-amnesie-avant', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  vrp('ch10-amnesie-coupure', 'R-ANCELIN', 'display clock', [/./], { powerSwitch: { device: 'R-ANCELIN', to: 'off' } }),
  vrp('ch10-amnesie-retour', 'R-ANCELIN', 'display ike sa', [/Number of IKE SA : 0/], { powerSwitch: { device: 'R-ANCELIN', to: 'on' } }),
  powershell('ch10-amnesie-ping', 'PC-KERMARIC', `ping -n 4 ${ancelin.desk}`, [NO_REPLY(4)], { advanceMs: 60_000 }),
  ios('ch10-amnesie-vue', 'R-KERMARIC', `show crypto isakmp sa\nshow crypto ipsec sa peer ${ancelin.public} | include caps`, [/QM_IDLE/]),
  ios('ch10-amnesie-clear', 'R-KERMARIC', 'clear crypto session', SILENT),
  powershell('ch10-amnesie-apres', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),

  ios('ch10-dpd-cisco', 'R-KERMARIC', 'configure terminal\ncrypto isakmp keepalive 10 3 periodic\nend\nwrite memory\nclear crypto session', [/^\[OK\]$/m], REFUSED),
  vrp('ch10-dpd-huawei', 'R-ANCELIN', 'system-view\nike peer KERMARIC\ndpd type periodic\ndpd idle-time 10\nquit\nquit\nsave', [/Save the configuration successfully\./], VRP_REFUSED),
  listen('ch10-dpd-ecoute', 'mort.pcap', `udp port 500 and host ${ancelin.public}`),
  powershell('ch10-dpd-ping', 'PC-KERMARIC', `ping -n 1 ${ancelin.desk}`, [REPLIES(1)]),
  vrp('ch10-dpd-panne', 'R-ANCELIN', 'display clock', [/./], { powerSwitch: { device: 'R-ANCELIN', to: 'off' } }),
  ios('ch10-dpd-constat', 'R-KERMARIC', 'show crypto isakmp sa\nshow logging | include DPD', [/DPD: peer 203\.0\.113\.14 declared dead/], { advanceMs: 60_000 }),
  vrp('ch10-dpd-retour', 'R-ANCELIN', 'display ike sa', [/Number of IKE SA : 0/], { powerSwitch: { device: 'R-ANCELIN', to: 'on' } }),
  powershell('ch10-dpd-guerison', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)], { advanceMs: 60_000 }),
  stopAndRead('ch10-dpd-lecture', 'tcpdump -n -r mort.pcap | tail -n +11', [/ inf\[E\]$/m, /ident$/m]),

  fortios('ch10-demande-reglage', 'FGT-TREVAL', 'show full-configuration vpn ipsec phase1-interface VPN-KERMARIC | grep dpd', [/set dpd on-demand/, /set dpd-retryinterval 15/, /set dpd-retrycount 3/]),
  powershell('ch10-demande-avant', 'PC-DIRECTION', `ping -n 1 ${kermaric.desk}`, [REPLIES(1)]),
  listen('ch10-demande-ecoute', 'demande.pcap', `udp port 500 and host ${treval.public}`),
  ios('ch10-demande-panne', 'R-KERMARIC', 'show clock', [/./], { powerSwitch: { device: 'R-KERMARIC', to: 'off' }, advanceMs: 60_000 }),
  linux('ch10-demande-silence', 'ECOUTE', 'tcpdump -n -r demande.pcap', [/^reading from file demande\.pcap/m], { forbids: [/isakmp/] }),
  fortios('ch10-demande-croyance', 'FGT-TREVAL', 'get vpn ipsec tunnel summary | grep KERMARIC', [/selectors\(total,up\): 1\/1/]),
  powershell('ch10-demande-ping', 'PC-DIRECTION', `ping -n 3 ${kermaric.desk}`, [NO_REPLY(3)]),
  { ...stopAndRead('ch10-demande-lecture', 'tcpdump -n -r demande.pcap', [/(?:inf2\[I\]\n[\s\S]*){3}/], [/inf2\[R\]/]), advanceMs: 60_000 },
  fortios('ch10-demande-verdict', 'FGT-TREVAL', 'get vpn ipsec tunnel summary | grep KERMARIC', [/selectors\(total,up\): 1\/0/]),
  fortios('ch10-journal-fgt', 'FGT-TREVAL', 'execute log filter category event\nexecute log filter field subtype vpn\nexecute log filter field action dpd\nexecute log display', [/^1 logs found\.$/m, /logdesc="IPsec DPD failed"/, /status="dpd_failure"/], FORTIOS_REFUSED),
  fortios('ch10-journal-bilan', 'FGT-TREVAL', 'execute log filter reset\nexecute log filter category event\nexecute log filter field subtype vpn\nexecute log filter field action tunnel-down\nexecute log filter start-line 10\nexecute log display\nexecute log filter reset', [/action="tunnel-down"/, /duration=\d+ sentbyte=\d+ rcvdbyte=\d+/], FORTIOS_REFUSED),
  ios('ch10-demande-retour', 'R-KERMARIC', 'enable\nshow crypto ikev2 sa', [/There are no IKEv2 SAs/], { powerSwitch: { device: 'R-KERMARIC', to: 'on' }, advanceMs: 60_000 }),
  powershell('ch10-demande-guerison', 'PC-DIRECTION', `ping -n 2 ${kermaric.desk}`, [REPLIES(2)]),

  ios('ch10-session-journal', 'R-KERMARIC', 'configure terminal\ncrypto logging session\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  listen('ch10-adieu-ecoute', 'adieu.pcap', `udp port 500 and host ${treval.public}`),
  powershell('ch10-adieu-ping', 'PC-DIRECTION', `ping -n 1 ${kermaric.desk}`, [REPLIES(1)], { advanceMs: 1_000 }),
  ios('ch10-adieu', 'R-KERMARIC', 'clear crypto ikev2 sa', [/Crypto tunnel is DOWN\. +Peer 203\.0\.113\.2:500/], { advanceMs: 1_000 }),
  stopAndRead('ch10-adieu-lecture', 'tcpdump -n -r adieu.pcap', [/inf2/]),
  fortios('ch10-adieu-fgt', 'FGT-TREVAL', 'get vpn ipsec tunnel summary', [/selectors\(total,up\)/]),
  powershell('ch10-adieu-reprise', 'PC-DIRECTION', `ping -n 1 ${kermaric.desk}`, [REPLIES(1)]),
  ios('ch10-session-lecture', 'R-KERMARIC', 'show logging | include SESSION_STATUS', [/Crypto tunnel is UP +\. +Peer 203\.0\.113\.2:500/, /Crypto tunnel is DOWN\. +Peer 203\.0\.113\.2:500/]),
  ios('ch10-session-retour', 'R-KERMARIC', 'configure terminal\nno crypto logging session\nend', [IOS_CONFIGURED], REFUSED),
];

const THREE_BRANDS: readonly TutorialStep[] = [
  vrp('ch12-huawei-phase1', 'R-ANCELIN', `system-view\nike proposal 20\nencryption-algorithm aes-256\nauthentication-algorithm sha2-256\nintegrity-algorithm hmac-sha2-256\nauthentication-method pre-share\ndh group19\nquit\nike peer TREVAL\nundo version 1\npre-shared-key cipher ${PRE_SHARED_KEYS.trevalAncelin}\nike-proposal 20\nremote-address ${treval.public}\ndpd type periodic\nquit`, [VRP_CONFIGURED], VRP_REFUSED),
  vrp('ch12-huawei-phase2', 'R-ANCELIN', `acl number 3001\nrule 5 permit ip source 10.30.0.0 ${LINK_LAN} destination 10.10.0.0 ${LINK_LAN}\nquit\nipsec policy MOULINS 20 isakmp\nsecurity acl 3001\nike-peer TREVAL\nproposal AES256-SHA256\npfs dh-group19\nquit\nquit\nsave\ndisplay ike peer brief`, [/TREVAL +v2 +main +20 +IP +203\.0\.113\.2/], VRP_REFUSED),
  fortios('ch12-fgt-tunnel', 'FGT-TREVAL', `config vpn ipsec phase1-interface\nedit "VPN-ANCELIN"\nset interface "wan1"\nset ike-version 2\nset peertype any\nset proposal aes256-sha256\nset dhgrp 19\nset remote-gw ${ancelin.public}\nset psksecret "${PRE_SHARED_KEYS.trevalAncelin}"\nnext\nend\nconfig vpn ipsec phase2-interface\nedit "VPN-ANCELIN-P2"\nset phase1name "VPN-ANCELIN"\nset proposal aes256-sha256\nset pfs enable\nset dhgrp 19\nset src-subnet 10.10.0.0 255.255.255.0\nset dst-subnet 10.30.0.0 255.255.255.0\nnext\nend`, [/new entry 'VPN-ANCELIN-P2' added/], FORTIOS_REFUSED),
  fortios('ch12-fgt-acheminer', 'FGT-TREVAL', 'config firewall address\nedit "NET-ANCELIN"\nset subnet 10.30.0.0 255.255.255.0\nnext\nend\nconfig router static\nedit 11\nset dst 10.30.0.0 255.255.255.0\nset device "VPN-ANCELIN"\nnext\nend\nconfig firewall policy\nedit 20\nset name "Treval-vers-Ancelin"\nset srcintf "port1"\nset dstintf "VPN-ANCELIN"\nset srcaddr "NET-TREVAL"\nset dstaddr "NET-ANCELIN"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nedit 21\nset name "Ancelin-vers-Treval"\nset srcintf "VPN-ANCELIN"\nset dstintf "port1"\nset srcaddr "NET-ANCELIN"\nset dstaddr "NET-TREVAL"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nend', [/new entry '21' added/], FORTIOS_REFUSED),
  linux('ch12-commandes', 'PC-ANCELIN', `curl -s http://${treval.server}/`, [/commandes de farine/]),
  vrp('ch12-huawei-ike', 'R-ANCELIN', 'display ike sa', [/203\.0\.113\.2:500 +RD\|ST\|A +v2:1/, /203\.0\.113\.2:500 +RD\|ST\|A +v2:2/]),
  vrp('ch12-huawei-ipsec', 'R-ANCELIN', `display ipsec sa remote ${treval.public}`, [/Sequence number +: 20/, /Acl group +: 3001/, /Flow destination +: 10\.10\.0\.0/]),
  fortios('ch12-fgt-vue', 'FGT-TREVAL', 'diagnose vpn tunnel list name VPN-ANCELIN', [/pfs=enabled dh=19 enc=aes256-sha256/]),
  linux('ch12-triangle', 'SRV-ERP', `for ip in ${kermaric.desk} ${ancelin.desk}; do ping -c 2 -q $ip | grep packets; done`, [/(?:^.*, 0% packet loss.*\n?){2}/m]),

  fortios('ch12-defauts-fgt', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "BROUILLON"\nset interface "wan1"\nset remote-gw 198.51.100.77\nset psksecret "Brouillon-0000"\nnext\nend\nconfig vpn ipsec phase2-interface\nedit "BROUILLON-P2"\nset phase1name "BROUILLON"\nnext\nend', [/new entry 'BROUILLON-P2' added/], FORTIOS_REFUSED),
  fortios('ch12-defauts-fgt-vue', 'FGT-TREVAL', 'show full-configuration vpn ipsec phase1-interface BROUILLON | grep ike-version\nshow full-configuration vpn ipsec phase1-interface BROUILLON | grep proposal\nshow full-configuration vpn ipsec phase1-interface BROUILLON | grep dhgrp\nshow full-configuration vpn ipsec phase2-interface BROUILLON-P2', [/set ike-version 1$/m, /set dhgrp 14 5$/m, /set src-subnet 0\.0\.0\.0 0\.0\.0\.0/, /set keylifeseconds 43200/]),
  fortios('ch12-defauts-fgt-fin', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\ndelete "BROUILLON-P2"\nend\nconfig vpn ipsec phase1-interface\ndelete "BROUILLON"\nend', SILENT, FORTIOS_REFUSED),
  vrp('ch12-defauts-huawei', 'R-ANCELIN', 'system-view\nike proposal 99\ndisplay this\nquit\nundo ike proposal 99\nike peer BROUILLON\nquit\ndisplay ike peer name BROUILLON | include version|DPD\nundo ike peer BROUILLON\nquit', [/encryption-algorithm des$/m, /dh group1$/m, /Version one and two/], VRP_REFUSED),
  ios('ch12-defauts-cisco', 'R-KERMARIC', 'configure terminal\ncrypto isakmp policy 99\nend\nshow crypto isakmp policy\nconfigure terminal\nno crypto isakmp policy 99\nend', [/priority 99\n\s+encryption algorithm:\s+DES/, /Rivest-Shamir-Adleman Signature/, /#1 \(768 bit\)/], REFUSED),

  fortios('ch12-panne-poser', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit "VPN-ANCELIN-P2"\nset dhgrp 14\nnext\nend\ndiagnose vpn ike gateway clear name VPN-ANCELIN', SILENT, FORTIOS_REFUSED),
  linux('ch12-panne-commande', 'PC-ANCELIN', `curl -s http://${treval.server}/`, [/commandes de farine/]),
  vrp('ch12-panne-avant', 'R-ANCELIN', 'display ike sa | include 203.0.113.2', [/v2:2/, /v2:1/]),
  linux('ch12-panne-heure', 'PC-ANCELIN', `curl -s -m 5 http://${treval.server}/ || echo 'rien'`, [/^rien$/m], { advanceMs: 3_600_000 }),
  vrp('ch12-panne-apres', 'R-ANCELIN', 'display ike sa | include 203.0.113.2\ndisplay ipsec sa brief', [/v2:1/], { forbids: [/203\.0\.113\.2 .*v2:2/, /203\.0\.113\.2 +203\.0\.113\.14|203\.0\.113\.14 +203\.0\.113\.2 /] }),
  fortios('ch12-panne-bilan', 'FGT-TREVAL', 'execute log filter category event\nexecute log filter field subtype vpn\nexecute log filter field action tunnel-down\nexecute log filter start-line 17\nexecute log display\nexecute log filter reset', [/^1 logs returned\.$/m, /vpntunnel="VPN-ANCELIN".*duration=3600 /], FORTIOS_REFUSED),
  fortios('ch12-panne-raison', 'FGT-TREVAL', 'execute log filter category event\nexecute log filter field subtype vpn\nexecute log filter field level error\nexecute log filter start-line 11\nexecute log display\nexecute log filter reset', [/^1 logs returned\.$/m, /msg="IPsec phase 2 error".*vpntunnel="VPN-ANCELIN" status="negotiate_error" reason="peer SA proposal not match local policy"/], FORTIOS_REFUSED),
  vrp('ch12-panne-comparer-huawei', 'R-ANCELIN', 'display ipsec policy name MOULINS | include Peer|secrecy|time', [/Perfect forward secrecy: DH group 19/]),
  fortios('ch12-panne-comparer-fgt', 'FGT-TREVAL', 'show full-configuration vpn ipsec phase2-interface VPN-ANCELIN-P2', [/set dhgrp 14$/m]),
  fortios('ch12-panne-reparer', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit "VPN-ANCELIN-P2"\nset dhgrp 19\nnext\nend', SILENT, FORTIOS_REFUSED),
  linux('ch12-panne-reparee', 'PC-ANCELIN', `curl -s -m 5 http://${treval.server}/`, [/commandes de farine/]),
  vrp('ch12-panne-preuve', 'R-ANCELIN', 'display ike sa | include 203.0.113.2', [/v2:2/, /v2:1/], { advanceMs: 3_700_000 }),
  linux('ch12-panne-preuve-commande', 'PC-ANCELIN', `curl -s -m 5 http://${treval.server}/`, [/commandes de farine/]),
];

const POLICIES_OR_ROUTES: readonly TutorialStep[] = [
  ios('ch13-silo', 'R-KERMARIC', 'configure terminal\ninterface Loopback10\ndescription Automate du silo\nip address 10.21.0.1 255.255.255.0\nend', [IOS_CONFIGURED], REFUSED),
  linux('ch13-silo-absent', 'PC-ANCELIN', `ping -c 2 ${SILO}`, [ALL_LOST]),
  ios('ch13-silo-acl', 'R-KERMARIC', `configure terminal\nip access-list extended KERMARIC-ANCELIN\npermit ip 10.21.0.0 ${LINK_LAN} 10.30.0.0 ${LINK_LAN}\nend\nwrite memory\nshow access-lists KERMARIC-ANCELIN`, [/20 permit ip 10\.21\.0\.0/], REFUSED),
  vrp('ch13-silo-huawei', 'R-ANCELIN', `system-view\nacl number 3000\nrule 10 permit ip source 10.30.0.0 ${LINK_LAN} destination 10.21.0.0 ${LINK_LAN}\nquit\nquit\nsave`, [/Save the configuration successfully\./], VRP_REFUSED),
  linux('ch13-silo-pings', 'PC-ANCELIN', `ping -c 2 ${SILO}\nping -c 2 ${kermaric.desk}`, [NO_LOSS]),
  ios('ch13-silo-session', 'R-KERMARIC', 'show crypto isakmp sa\nshow crypto session', [/permit ip 10\.21\.0\.0\/255\.255\.255\.0 10\.30\.0\.0/, /permit ip 10\.20\.0\.0\/255\.255\.255\.0 10\.30\.0\.0/]),
  vrp('ch13-silo-sa', 'R-ANCELIN', 'display ipsec sa brief', [/Number of IPSec SA: \d/]),
  fortios('ch13-fgt-routes', 'FGT-TREVAL', 'get router info routing-table static', [/10\.20\.0\.0\/24.*VPN-KERMARIC/, /10\.30\.0\.0\/24.*VPN-ANCELIN/]),
  linux('ch13-entrepot', 'GW-BREZAC', 'ip link add entrepot type dummy\nip addr add 10.41.0.1/24 dev entrepot\nip link set entrepot up\nsed -i \'s|leftsubnet=.*|leftsubnet=10.40.0.0/24,10.41.0.0/24|\' /etc/ipsec.conf\ngrep subnet /etc/ipsec.conf', [/leftsubnet=10\.40\.0\.0\/24,10\.41\.0\.0\/24$/m]),
  fortios('ch13-entrepot-fgt', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit "VPN-BREZAC-P3"\nset phase1name "VPN-BREZAC"\nset proposal aes256-sha256\nset pfs enable\nset dhgrp 14\nset src-subnet 10.10.0.0 255.255.255.0\nset dst-subnet 10.41.0.0 255.255.255.0\nnext\nend\nconfig router static\nedit 41\nset dst 10.41.0.0 255.255.255.0\nset device "VPN-BREZAC"\nnext\nend\nconfig firewall address\nedit "NET-ENTREPOT"\nset subnet 10.41.0.0 255.255.255.0\nnext\nend\nconfig firewall policy\nedit 40\nappend dstaddr "NET-ENTREPOT"\nnext\nedit 41\nappend srcaddr "NET-ENTREPOT"\nnext\nend', [/new entry 'VPN-BREZAC-P3' added/], FORTIOS_REFUSED),
  linux('ch13-entrepot-monter', 'GW-BREZAC', 'ipsec restart\nipsec up treval | tail -n 2', [/TS 10\.40\.0\.0\/24 === 10\.10\.0\.0\/24$/m, /established successfully$/m]),
  fortios('ch13-entrepot-compte', 'FGT-TREVAL', 'get vpn ipsec tunnel summary | grep BREZAC', [/selectors\(total,up\): 2\/1/]),
  linux('ch13-entrepot-sourd', 'GW-BREZAC', `ping -c 2 -I 10.41.0.1 ${treval.desk}`, [ALL_LOST]),
  linux('ch13-entrepot-inverse', 'SRV-ERP', 'ping -c 2 10.41.0.1', [NO_LOSS]),
  fortios('ch13-entrepot-detail', 'FGT-TREVAL', 'get vpn ipsec tunnel summary | grep BREZAC\ndiagnose vpn tunnel list name VPN-BREZAC | grep -A 3 proxyid=', [/selectors\(total,up\): 2\/2/, /proxyid=VPN-BREZAC-P3 proto=0 sa=1/]),
  linux('ch13-entrepot-status', 'GW-BREZAC', 'ipsec status', [/ROUTED, TUNNEL, reqid 1\n.*10\.40\.0\.0\/24 10\.41\.0\.0\/24 === 10\.10\.0\.0\/24/, /INSTALLED[^\n]*\n[^\n]*:\s+10\.41\.0\.0\/24 === 10\.10\.0\.0\/24/]),
  fortios('ch13-resume-fgt', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\ndelete "VPN-BREZAC-P3"\nedit "VPN-BREZAC-P2"\nset dst-subnet 10.40.0.0 255.254.0.0\nnext\nend', SILENT, FORTIOS_REFUSED),
  linux('ch13-resume-brezac', 'GW-BREZAC', `sed -i 's|leftsubnet=.*|leftsubnet=10.40.0.0/15|' /etc/ipsec.conf\nipsec restart\nipsec up treval | tail -n 2\nping -c 2 -I 10.41.0.1 ${treval.desk}`, [/TS 10\.40\.0\.0\/15 === 10\.10\.0\.0\/24$/m, NO_LOSS]),
  fortios('ch13-resume-compte', 'FGT-TREVAL', 'get vpn ipsec tunnel summary | grep BREZAC', [/selectors\(total,up\): 1\/1/]),
  fortios('ch13-entrepot-retour-fgt', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit "VPN-BREZAC-P2"\nset dst-subnet 10.40.0.0 255.255.255.0\nnext\nend\nconfig router static\ndelete 41\nend\nconfig firewall policy\nedit 40\nset dstaddr "NET-BREZAC"\nnext\nedit 41\nset srcaddr "NET-BREZAC"\nnext\nend\nconfig firewall address\ndelete "NET-ENTREPOT"\nend', SILENT, FORTIOS_REFUSED),
  linux('ch13-entrepot-retour-brezac', 'GW-BREZAC', `ip link delete entrepot\nsed -i 's|leftsubnet=.*|leftsubnet=${brezac.network}/24|' /etc/ipsec.conf\nipsec restart\nipsec up treval | tail -n 1`, [/connection 'treval' established successfully$/m]),
  fortios('ch13-fgt-http', 'FGT-TREVAL', 'config firewall policy\nedit 21\nset service "HTTP"\nnext\nend', SILENT, FORTIOS_REFUSED),
  linux('ch13-fgt-filtre', 'PC-ANCELIN', `curl -s http://${treval.server}/\nping -c 2 ${treval.server}`, [/commandes de farine/, ALL_LOST]),
  fortios('ch13-fgt-ping', 'FGT-TREVAL', 'config firewall policy\nedit 21\nset service "HTTP" "PING"\nnext\nend', SILENT, FORTIOS_REFUSED),
  linux('ch13-fgt-filtre-ok', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),
  ios('ch13-nat', 'R-KERMARIC', `configure terminal\naccess-list 100 permit ip 10.20.0.0 ${LINK_LAN} any\nip nat inside source list 100 interface GigabitEthernet0/0 overload\ninterface GigabitEthernet0/0\nip nat outside\nexit\ninterface GigabitEthernet0/1\nip nat inside\nend`, [IOS_CONFIGURED], REFUSED),
  powershell('ch13-nat-pings', 'PC-KERMARIC', `ping -n 1 ${extranet.public}\nping -n 2 ${ancelin.desk}`, [REPLIES(1), /Destination net unreachable/]),
  ios('ch13-nat-table', 'R-KERMARIC', 'show ip nat translations', [/10\.20\.0\.10:\d+ +10\.30\.0\.10/]),
  ios('ch13-exemption', 'R-KERMARIC', `configure terminal\nip access-list extended SORTIE-INTERNET\ndeny ip 10.20.0.0 ${LINK_LAN} 10.10.0.0 ${LINK_LAN}\ndeny ip 10.20.0.0 ${LINK_LAN} 10.30.0.0 ${LINK_LAN}\npermit ip 10.20.0.0 ${LINK_LAN} any\nexit\nno ip nat inside source list 100 interface GigabitEthernet0/0 overload\nno access-list 100\nip nat inside source list SORTIE-INTERNET interface GigabitEthernet0/0 overload\nend\nclear ip nat translation *\nwrite memory`, [/^\[OK\]$/m], REFUSED),
  powershell('ch13-exemption-pings', 'PC-KERMARIC', `ping -n 1 ${extranet.public}\nping -n 1 ${ancelin.desk}\nping -n 1 ${treval.desk}`, [/(?:[\s\S]*Received = 1, Lost = 0){3}/]),
];

const SIZE_MATTERS: readonly TutorialStep[] = [
  listen('ch14-ecoute', 'taille.pcap', 'esp'),
  linux('ch14-ping-84', 'PC-ANCELIN', `ping -c 1 ${kermaric.desk}`, [NO_LOSS]),
  stopAndRead('ch14-ping-156', 'tcpdump -n -v -c 1 -r taille.pcap', [/proto ESP \(50\), length 156\)/, /length 136$/m]),
  linux('ch14-limite', 'PC-ANCELIN', `ping -c 1 -M do -s 1410 ${kermaric.desk}\nping -c 1 -M do -s 1411 ${kermaric.desk}`, [NO_LOSS, /Frag needed and DF set \(mtu = 1438\)/]),
  linux('ch14-memoire', 'PC-ANCELIN', `ip route get ${kermaric.desk}`, [/mtu 1438/]),
  powershell('ch14-limite-windows', 'PC-KERMARIC', `ping -n 1 -f -l 1410 ${ancelin.desk}\nping -n 1 -f -l 1411 ${ancelin.desk}`, [REPLIES(1), /Packet needs to be fragmented but DF set\./]),
  linux('ch14-limite-gcm', 'SRV-ERP', `ping -c 1 -M do -s 1418 ${kermaric.desk}\nping -c 1 -M do -s 1419 ${kermaric.desk}`, [NO_LOSS, /mtu = 1446/]),
  linux('ch14-catalogue', 'SRV-ERP', "head -c 20000 /dev/zero | tr '\\0' 'b' > /var/www/site/catalogue.txt\nls -l /var/www/site/catalogue.txt", [/ 20000 /]),
  powershell('ch14-catalogue-ok', 'PC-KERMARIC', CATALOGUE, [/^200 20000 octets$/m]),
  linux('ch14-coulisses', 'SRV-ERP', 'iptables -A INPUT -p icmp --icmp-type fragmentation-needed -j DROP\nip route flush cache', SILENT),
  powershell('ch14-trou-noir', 'PC-KERMARIC', `curl.exe -s http://${treval.server}/\n${CATALOGUE}`, [/commandes de farine/, /^000 0 octets$/m]),
  ios('ch14-mss', 'R-KERMARIC', 'configure terminal\ninterface GigabitEthernet0/1\nip tcp adjust-mss 1360\nend\nwrite memory', [/^\[OK\]$/m], REFUSED),
  linux('ch14-mss-ecoute', 'SRV-ERP', 'tcpdump -i eth0 -n -c 2 -w syn.pcap tcp port 80 &', [/^tcpdump: listening on eth0/m]),
  powershell('ch14-mss-ok', 'PC-KERMARIC', CATALOGUE, [/^200 20000 octets$/m]),
  linux('ch14-mss-syn', 'SRV-ERP', 'tcpdump -n -r syn.pcap', [/mss 1360/]),
  vrp('ch14-mss-huawei', 'R-ANCELIN', 'system-view\ninterface GigabitEthernet0/0/1\ntcp adjust-mss 1360\nquit\nquit\nsave', [/Save the configuration successfully\./], VRP_REFUSED),
  linux('ch14-iptables', 'SRV-ERP', 'iptables -D INPUT -p icmp --icmp-type fragmentation-needed -j DROP\niptables -S INPUT', [/^-P INPUT ACCEPT$/m], { forbids: [/fragmentation-needed/] }),
];

const GASPARD_CLEANS_UP: readonly TutorialStep[] = [
  powershell('ch15-silo-avant', 'PC-DIRECTION', `ping -n 1 ${SILO}`, [/Received = 0|unreachable/]),
  ios('ch15-silo-cisco', 'R-KERMARIC', `configure terminal\nip access-list extended KERMARIC-TREVAL\npermit ip 10.21.0.0 ${LINK_LAN} 10.10.0.0 ${LINK_LAN}\nend\nwrite memory`, [/^\[OK\]$/m], REFUSED),
  fortios('ch15-silo-fgt', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit "VPN-SILO-P2"\nset phase1name "VPN-KERMARIC"\nset proposal aes256gcm\nset pfs enable\nset dhgrp 19\nset src-subnet 10.10.0.0 255.255.255.0\nset dst-subnet 10.21.0.0 255.255.255.0\nnext\nend\nconfig firewall address\nedit "NET-SILO"\nset subnet 10.21.0.0 255.255.255.0\nnext\nend\nconfig router static\nedit 12\nset dst 10.21.0.0 255.255.255.0\nset device "VPN-KERMARIC"\nnext\nend\nconfig firewall policy\nedit 12\nset name "Treval-vers-Silo"\nset srcintf "port1"\nset dstintf "VPN-KERMARIC"\nset srcaddr "NET-TREVAL"\nset dstaddr "NET-SILO"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nend', [/new entry '12' added/], FORTIOS_REFUSED),
  powershell('ch15-silo-apres', 'PC-DIRECTION', `ping -n 2 ${SILO}\nping -n 1 ${kermaric.desk}`, [REPLIES(2), REPLIES(1)]),
  fortios('ch15-silo-resume', 'FGT-TREVAL', 'get vpn ipsec tunnel summary', [/'VPN-KERMARIC' .*selectors\(total,up\): 2\/2/]),

  fortios('ch15-coulisses-treval', 'FGT-TREVAL', 'config router static\ndelete 11\nend', SILENT, FORTIOS_REFUSED),
  ios('ch15-coulisses-kermaric', 'R-KERMARIC', `configure terminal\nip access-list extended SORTIE-INTERNET\nno deny ip 10.20.0.0 ${LINK_LAN} 10.30.0.0 ${LINK_LAN}\nend\nclear crypto session`, [IOS_CONFIGURED], REFUSED),
  linux('ch15-panne-commandes', 'PC-ANCELIN', `curl -s -m 5 http://${treval.server}/ || echo 'rien'`, [/^rien$/m]),
  powershell('ch15-panne-ancelin', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [NO_REPLY(2)]),
  vrp('ch15-indice-huawei', 'R-ANCELIN', `display ike sa\ndisplay ipsec sa remote ${treval.public} | include packet`, [/v2:1/, /Outpacket count/]),
  fortios('ch15-indice-fgt', 'FGT-TREVAL', 'get vpn ipsec tunnel summary\nget router info routing-table static', [/'VPN-ANCELIN'/], { forbids: [/10\.30\.0\.0\/24/] }),
  fortios('ch15-reparer-fgt', 'FGT-TREVAL', 'config router static\nedit 11\nset dst 10.30.0.0 255.255.255.0\nset device "VPN-ANCELIN"\nnext\nend', [/new entry '11' added/], FORTIOS_REFUSED),
  linux('ch15-verifier-commandes', 'PC-ANCELIN', `curl -s -m 5 http://${treval.server}/`, [/commandes de farine/]),
  ios('ch15-indice-cisco', 'R-KERMARIC', 'show crypto session\nshow access-lists SORTIE-INTERNET', [/permit ip 10\.20\.0\.0 0\.0\.0\.255 any/]),
  ios('ch15-reparer-cisco', 'R-KERMARIC', `configure terminal\nip access-list extended SORTIE-INTERNET\n15 deny ip 10.20.0.0 ${LINK_LAN} 10.30.0.0 ${LINK_LAN}\nend\nclear ip nat translation *\nwrite memory\nshow access-lists SORTIE-INTERNET`, [/15 deny ip 10\.20\.0\.0/, /^\[OK\]$/m], REFUSED),
  powershell('ch15-verifier-ancelin', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  linux('ch15-ronde-ancelin', 'PC-ANCELIN', `for ip in ${kermaric.desk} ${SILO} ${treval.server}; do ping -c 2 -q $ip | grep packets; done`, [/(?:^.*, 0% packet loss.*\n?){3}/m]),
  linux('ch15-ronde-treval', 'SRV-ERP', `for ip in ${kermaric.desk} ${SILO} ${ancelin.desk}; do ping -c 2 -q $ip | grep packets; done`, [/(?:^.*, 0% packet loss.*\n?){3}/m]),
  ios('ch15-ronde-cisco', 'R-KERMARIC', 'show crypto session', [/Peer: 203\.0\.113\.14 port 500/, /Peer: 203\.0\.113\.2 port 500/]),
];

const READING_PAUSE_MS = 20_000;

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  ...READING_IKEV1, ...IKEV2, ...ALGORITHMS, ...TUNNEL_LIFE, ...LINUX_GATEWAY,
  ...THREE_BRANDS, ...POLICIES_OR_ROUTES, ...SIZE_MATTERS, ...GASPARD_CLEANS_UP,
].map((step) => ({ advanceMs: READING_PAUSE_MS, ...step }));
