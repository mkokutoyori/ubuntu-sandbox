import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, ios, linux, powershell } from '@/labs/tutorial/deviceSteps';
import { ESSAY_KEY } from '../keys';
import { MILLS } from '../plan';
import { FORTIOS_REFUSED, IOS_CONFIGURED, REFUSED, SILENT, listen, stopAndRead } from './listening';

const { treval, hotel } = MILLS;
const NO_LOSS = /, 0% packet loss/;
const ALL_LOST = /, 100% packet loss/;
const ROAMER = '10.99.0.10';
const CONNECTED = /^connection 'moulins' established successfully$/m;

const CROSSING_A_NAT: readonly TutorialStep[] = [
  ios('ch16-boite', 'BOX-HOTEL', 'enable\nshow ip nat translations', [/No NAT translations|Inside global/]),
  linux('ch16-traduit', 'NOMADE-LNX', `ping -c 1 ${treval.public}`, [NO_LOSS]),
  ios('ch16-traduit-table', 'BOX-HOTEL', 'show ip nat translations', [/icmp +203\.0\.113\.6:\d+ +192\.168\.1\.21:\d+/]),

  fortios('ch16-fgt-phase1', 'FGT-TREVAL', `config vpn ipsec phase1-interface\nedit "VPN-ESSAI"\nset type dynamic\nset interface "wan1"\nset ike-version 2\nset peertype any\nset net-device disable\nset proposal aes256-sha256\nset dhgrp 14\nset nattraversal disable\nset mode-cfg enable\nset ipv4-start-ip ${ROAMER}\nset ipv4-end-ip 10.99.0.50\nset ipv4-netmask 255.255.255.0\nset psksecret "${ESSAY_KEY}"\nnext\nend`, [/new entry 'VPN-ESSAI' added/], FORTIOS_REFUSED),
  fortios('ch16-fgt-suite', 'FGT-TREVAL', 'config vpn ipsec phase2-interface\nedit "VPN-ESSAI-P2"\nset phase1name "VPN-ESSAI"\nset proposal aes256-sha256\nset pfs disable\nnext\nend\nconfig firewall policy\nedit 30\nset name "Essai-vers-Treval"\nset srcintf "VPN-ESSAI"\nset dstintf "port1"\nset srcaddr "all"\nset dstaddr "NET-TREVAL"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nedit 31\nset name "Treval-vers-Essai"\nset srcintf "port1"\nset dstintf "VPN-ESSAI"\nset srcaddr "NET-TREVAL"\nset dstaddr "all"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nend', [/new entry '31' added/], FORTIOS_REFUSED),
  linux('ch16-installer', 'NOMADE-LNX', 'apt install -y strongswan', [/Setting up strongswan/]),
  linux('ch16-configurer', 'NOMADE-LNX', `cat > /etc/ipsec.conf <<'EOF'\nconn moulins\n    keyexchange=ikev2\n    left=%defaultroute\n    leftsourceip=%config\n    right=${treval.public}\n    rightsubnet=10.10.0.0/24\n    authby=secret\n    ike=aes256-sha256-modp2048!\n    esp=aes256-sha256!\n    auto=add\nEOF\necho '${treval.public} : PSK "${ESSAY_KEY}"' >> /etc/ipsec.secrets\nipsec restart`, [/Starting strongSwan 5\.9\.5 IPsec/]),
  listen('ch16-sans-ecoute', 'sans-natt.pcap', `host ${hotel.public}`),
  linux('ch16-sans-monter', 'NOMADE-LNX', 'ipsec up moulins', [CONNECTED]),
  linux('ch16-sans-ping', 'NOMADE-LNX', `ping -c 3 ${treval.server}`, [ALL_LOST]),
  stopAndRead('ch16-sans-lecture', 'tcpdump -n -r sans-natt.pcap', [/203\.0\.113\.6 > 203\.0\.113\.2: ESP/, /203\.0\.113\.2 > 203\.0\.113\.6: ESP/], [/4500/]),
  linux('ch16-sans-compteurs', 'NOMADE-LNX', 'ipsec statusall | grep bytes_i', [/ 0 bytes_i, 252 bytes_o \(3 pkts/]),
  ios('ch16-sans-table', 'BOX-HOTEL', 'show ip nat translations', [/^50 +203\.0\.113\.6:\d+ +192\.168\.1\.21:0/m]),

  linux('ch16-avec-fermer', 'NOMADE-LNX', 'ipsec down moulins', [/closed successfully/]),
  fortios('ch16-avec-natt', 'FGT-TREVAL', 'config vpn ipsec phase1-interface\nedit "VPN-ESSAI"\nset nattraversal enable\nnext\nend', SILENT, FORTIOS_REFUSED),
  listen('ch16-avec-ecoute', 'avec-natt.pcap', `host ${hotel.public}`),
  linux('ch16-avec-monter', 'NOMADE-LNX', `ipsec up moulins\nping -c 3 ${treval.server}`, [CONNECTED, NO_LOSS]),
  stopAndRead('ch16-avec-lecture', 'tcpdump -n -r avec-natt.pcap', [/203\.0\.113\.6\.4500 > 203\.0\.113\.2\.4500: NONESP-encap: isakmp: child_sa  ikev2_auth\[I\]/, /203\.0\.113\.6\.4500 > 203\.0\.113\.2\.4500: UDP-encap: ESP/]),
  linux('ch16-avec-empreintes', 'ECOUTE', "tcpdump -n -v -r avec-natt.pcap udp port 500 | grep -E 'isakmp|nat_detection'", [/nat_detection_source_ip/]),
  linux('ch16-avec-taille', 'ECOUTE', "tcpdump -n -v -r avec-natt.pcap | grep 'length 164' | head -n 1", [/proto UDP \(17\), length 164/]),
  ios('ch16-avec-table', 'BOX-HOTEL', 'show ip nat translations', [/203\.0\.113\.6:4500 +192\.168\.1\.21:4500/]),
  fortios('ch16-avec-passerelle', 'FGT-TREVAL', 'diagnose vpn ike gateway list name VPN-ESSAI', [/203\.0\.113\.2:4500 -> 203\.0\.113\.6:4500/, /assigned IPv4 address: 10\.99\.0\.10/]),

  ios('ch16-silence-boite', 'BOX-HOTEL', 'configure terminal\nip nat translation udp-timeout 60\nend', [IOS_CONFIGURED], REFUSED),
  linux('ch16-silence-client', 'NOMADE-LNX', "grep 'keep_alive =' /etc/strongswan.d/charon.conf\nsed -i 's/# keep_alive = 20s/keep_alive = 0/' /etc/strongswan.d/charon.conf\nipsec restart\nipsec up moulins", [/# keep_alive = 20s/, CONNECTED]),
  linux('ch16-silence-avant', 'SRV-ERP', `ping -c 2 ${ROAMER}`, [NO_LOSS]),
  linux('ch16-silence-apres', 'SRV-ERP', `ping -c 2 ${ROAMER}`, [ALL_LOST], { advanceMs: 90_000 }),
  ios('ch16-silence-table', 'BOX-HOTEL', 'show ip nat translations', [/No NAT translations/]),
  linux('ch16-vivant-client', 'NOMADE-LNX', "sed -i 's/keep_alive = 0/keep_alive = 20s/' /etc/strongswan.d/charon.conf\nipsec restart\nipsec up moulins", [CONNECTED]),
  listen('ch16-vivant-ecoute', 'vivant.pcap', `host ${hotel.public}`),
  linux('ch16-vivant-apres', 'SRV-ERP', `ping -c 2 ${ROAMER}`, [NO_LOSS], { advanceMs: 90_000 }),
  stopAndRead('ch16-vivant-lecture', 'tcpdump -n -r vivant.pcap | head -n 4', [/isakmp-nat-keep-alive/]),
  linux('ch16-vivant-journal', 'NOMADE-LNX', "grep 'keep alive' /var/log/syslog | tail -n 3", [/sending keep alive to 203\.0\.113\.2\[4500\]/]),

  ios('ch16-exo-coulisses', 'BOX-HOTEL', 'configure terminal\nip access-list extended HOTEL\ndeny udp any any eq 4500\npermit ip any any\nexit\ninterface GigabitEthernet0/1\nip access-group HOTEL in\nend', [IOS_CONFIGURED], REFUSED),
  linux('ch16-exo-panne', 'NOMADE-LNX', 'ipsec down moulins\nipsec up moulins', [/giving up after/]),
  listen('ch16-exo-ecoute', 'hotel.pcap', `host ${hotel.public}`),
  linux('ch16-exo-essai', 'NOMADE-LNX', `ping -c 1 ${treval.public}\nipsec up moulins | tail -n 3`, [NO_LOSS, /failed/]),
  stopAndRead('ch16-exo-lecture', 'tcpdump -n -r hotel.pcap', [/ikev2_init\[I\]/, /ikev2_init\[R\]/], [/4500/]),
  ios('ch16-exo-coupable', 'BOX-HOTEL', 'show access-lists HOTEL', [/deny udp any any eq (?:4500|non500-isakmp) \(\d+ matches\)/]),
  ios('ch16-exo-reparer', 'BOX-HOTEL', 'configure terminal\ninterface GigabitEthernet0/1\nno ip access-group HOTEL in\nexit\nno ip access-list extended HOTEL\nno ip nat translation udp-timeout\nend\nwrite memory', [/^\[OK\]$/m], REFUSED),
  linux('ch16-exo-verifier', 'NOMADE-LNX', `ipsec up moulins | tail -n 1\nping -c 2 ${treval.server}`, [CONNECTED, NO_LOSS]),
  linux('ch16-ranger-client', 'NOMADE-LNX', "ipsec down moulins\nsed -i '/Biscotte/d' /etc/ipsec.secrets\nipsec restart", [/closed successfully/]),
  fortios('ch16-ranger-fgt', 'FGT-TREVAL', 'config firewall policy\ndelete 30\ndelete 31\nend\nconfig vpn ipsec phase2-interface\ndelete "VPN-ESSAI-P2"\nend\nconfig vpn ipsec phase1-interface\ndelete "VPN-ESSAI"\nend\nget vpn ipsec tunnel summary', [/'VPN-BREZAC'/], { forbids: [/ESSAI'|Command fail|parse error/] }),
];

const READING_PAUSE_MS = 20_000;

export const PART_THREE_STEPS: readonly TutorialStep[] = [
  ...CROSSING_A_NAT,
].map((step) => ({ advanceMs: READING_PAUSE_MS, ...step }));
