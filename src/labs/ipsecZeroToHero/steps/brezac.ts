import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, linux } from '@/labs/tutorial/deviceSteps';
import { PRE_SHARED_KEYS } from '../keys';
import { MILLS } from '../plan';
import { listen, stopAndRead } from './listening';

const { treval, brezac } = MILLS;
const CONF = '/etc/ipsec.conf';
const SECRETS = '/etc/ipsec.secrets';
const NO_LOSS = /, 0% packet loss/;
const ALL_LOST = /, 100% packet loss/;
const SILENT = [/^\s*$/];
const ESTABLISHED = /connection 'treval' established successfully$/m;
const FAILED = /establishing connection 'treval' failed$/m;
const FORTIOS_REFUSED = { forbids: [/Command fail|command parse error|Unknown action/i] };

const CONNECTION = [
  'conn treval', '    keyexchange=ikev2', '    authby=secret',
  `    left=${brezac.public}`, `    leftsubnet=${brezac.network}/24`, `    right=${treval.public}`, `    rightsubnet=${treval.network}/24`,
  '    ike=aes256-sha256-modp2048!', '    esp=aes256-sha256-modp2048!', '    auto=add',
].join('\n');

const attempt = (number: number, expects: readonly RegExp[]): TutorialStep =>
  linux(`ch11-exo-essai-${number}`, 'GW-BREZAC', `cp essai-${number}.conf ${CONF}\ncp essai-${number}.secrets ${SECRETS}\nipsec restart\nipsec up treval`, [...expects, FAILED]);

export const LINUX_GATEWAY: readonly TutorialStep[] = [
  linux('ch11-installer', 'GW-BREZAC', 'apt install -y strongswan\nipsec version', [/^Linux strongSwan U5\.9\.5/m]),
  linux('ch11-conf', 'GW-BREZAC', `cat > ${CONF} <<'EOF'\n${CONNECTION}\nEOF`, SILENT),
  linux('ch11-secrets', 'GW-BREZAC', `cat > ${SECRETS} <<'EOF'\n${brezac.public} ${treval.public} : PSK "${PRE_SHARED_KEYS.trevalBrezac}"\nEOF\nls -l ${SECRETS}`, [/^-rw------- 1 root root .* \/etc\/ipsec\.secrets$/m]),
  linux('ch11-relire', 'GW-BREZAC', "ipsec restart\nipsec statusall | sed -n '/^Connections/,$p'", [/treval: {3}child: {2}10\.40\.0\.0\/24 === 10\.10\.0\.0\/24 TUNNEL/, /Security Associations \(0 up, 0 connecting\)/]),
  fortios('ch11-fgt-tunnel', 'FGT-TREVAL', `config vpn ipsec phase1-interface\nedit "VPN-BREZAC"\nset interface "wan1"\nset ike-version 2\nset peertype any\nset proposal aes256-sha256\nset dhgrp 14\nset remote-gw ${brezac.public}\nset psksecret "${PRE_SHARED_KEYS.trevalBrezac}"\nnext\nend\nconfig vpn ipsec phase2-interface\nedit "VPN-BREZAC-P2"\nset phase1name "VPN-BREZAC"\nset proposal aes256-sha256\nset pfs enable\nset dhgrp 14\nset src-subnet ${treval.network} 255.255.255.0\nset dst-subnet ${brezac.network} 255.255.255.0\nnext\nend`, [/new entry 'VPN-BREZAC-P2' added/], FORTIOS_REFUSED),
  fortios('ch11-fgt-acheminer', 'FGT-TREVAL', `config firewall address\nedit "NET-BREZAC"\nset subnet ${brezac.network} 255.255.255.0\nnext\nend\nconfig router static\nedit 40\nset dst ${brezac.network} 255.255.255.0\nset device "VPN-BREZAC"\nnext\nend\nconfig firewall policy\nedit 40\nset name "Treval-vers-Brezac"\nset srcintf "port1"\nset dstintf "VPN-BREZAC"\nset srcaddr "NET-TREVAL"\nset dstaddr "NET-BREZAC"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nedit 41\nset name "Brezac-vers-Treval"\nset srcintf "VPN-BREZAC"\nset dstintf "port1"\nset srcaddr "NET-BREZAC"\nset dstaddr "NET-TREVAL"\nset action accept\nset schedule "always"\nset service "ALL"\nnext\nend`, [/new entry '41' added/], FORTIOS_REFUSED),
  linux('ch11-rien', 'SRV-LABO', `ping -c 2 ${treval.desk}`, [ALL_LOST]),
  listen('ch11-ecoute', 'brezac.pcap', `host ${brezac.public}`),
  linux('ch11-monter', 'GW-BREZAC', 'ipsec up treval', [ESTABLISHED, /selected proposal: ESP:AES_CBC_256\/HMAC_SHA2_256_128\/NO_EXT_SEQ/]),
  linux('ch11-commandes', 'SRV-LABO', `ping -c 1 ${treval.desk}\ncurl -s http://${treval.server}/`, [NO_LOSS, /commandes de farine/]),
  stopAndRead('ch11-lecture', 'tcpdump -n -r brezac.pcap | head -n 7', [/ikev2_init\[I\]/, /ikev2_auth\[R\]/, /ESP\(spi=0x[0-9a-f]{8},seq=0x1\)/]),
  linux('ch11-etat', 'GW-BREZAC', "ipsec statusall treval | sed -n '/^Security/,$p'", [/IKEv2 SPIs: [0-9a-f]{16}_i\* [0-9a-f]{16}_r/, /ESP SPIs: [0-9a-f]{8}_i [0-9a-f]{8}_o/, /rekeying in \d+ minutes/]),
  linux('ch11-noyau-spd', 'GW-BREZAC', 'ip xfrm policy list nosock', [/dir out priority/, /dir fwd priority/, /dir in priority/]),
  linux('ch11-noyau-sad', 'GW-BREZAC', 'ip xfrm state', [/proto esp spi 0x[0-9a-f]{8} reqid 1 mode tunnel/, /enc cbc\(aes\) 0x[0-9a-f]{64}/]),
  linux('ch11-table-220', 'GW-BREZAC', `ip rule\nip route show table 220\nping -c 1 ${treval.desk}`, [/^220:\tfrom all lookup 220/m, /src 10\.40\.0\.1/, NO_LOSS]),
  linux('ch11-descendre', 'GW-BREZAC', 'ipsec down treval\nip xfrm state', [/IKE_SA deleted/]),
  linux('ch11-silence', 'SRV-LABO', `ping -c 2 ${treval.desk}`, [ALL_LOST]),
  linux('ch11-reveil', 'SRV-ERP', `ping -c 2 ${brezac.server}`, [NO_LOSS]),
  linux('ch11-journal', 'GW-BREZAC', "grep charon /var/log/syslog | tail -n 11 | cut -d ' ' -f 5-", [/203\.0\.113\.2 is initiating an IKE_SA/, /selected peer config 'treval'/, /CHILD_SA treval\{\d\} established/]),
  linux('ch11-piege', 'GW-BREZAC', `sed -i 's/auto=add/auto=route/' ${CONF}\ncat >> ${CONF} <<'EOF'\n    dpdaction=restart\n    dpddelay=10s\nEOF\nipsec restart\nipsec status`, [/treval\{1\}: {2}ROUTED, TUNNEL, reqid 1/, /\(0 up, 0 connecting\)/]),
  linux('ch11-piege-ping', 'SRV-LABO', `ping -c 3 ${treval.desk}`, [/3 packets transmitted, 2 received/]),
  linux('ch11-piege-journal', 'GW-BREZAC', 'grep KNL /var/log/syslog | tail -n 1\nipsec status', [/creating acquire job for policy 10\.40\.0\.10\/32\[icmp\/8\] === 10\.10\.0\.10\/32\[icmp\]/, /INSTALLED, TUNNEL/]),
  linux('ch11-courant', 'GW-BREZAC', 'uptime', [/./], { powerSwitch: { device: 'GW-BREZAC', to: 'off' } }),
  linux('ch11-courant-retour', 'GW-BREZAC', 'ipsec status', [/ROUTED, TUNNEL/, /\(0 up, 0 connecting\)/], { powerSwitch: { device: 'GW-BREZAC', to: 'on' } }),
  linux('ch11-courant-ping', 'SRV-LABO', `ping -c 3 ${treval.desk}`, [/3 packets transmitted, 2 received/]),
  linux('ch11-renouveler', 'GW-BREZAC', "ipsec statusall treval | tail -n 3\ngrep 'CHILD_SA' /var/log/syslog | tail -n 8 | cut -d ' ' -f 5-", [/HMAC_SHA2_256_128\/MODP_2048, /, /inbound CHILD_SA treval/, /CHILD_SA closed/], { advanceMs: 3_300_000 }),
  linux('ch11-exo-coulisses', 'GW-BREZAC', `cd /root\nfor n in 0 1 2 3 4; do cp ${CONF} essai-$n.conf; cp ${SECRETS} essai-$n.secrets; done\nsed -i 's/^    ike=.*/    ike=aes256-sha256-ecp256!/' essai-1.conf\nsed -i 's/Fume/Fumee/' essai-2.secrets\nsed -i 's/leftsubnet=10.40/leftsubnet=10.4/' essai-3.conf\nsed -i 's/^    esp=.*/    esp=aes128-sha1!/' essai-4.conf`, SILENT),
  attempt(1, [/received NO_PROPOSAL_CHOSEN notify error/]),
  attempt(2, [/received AUTHENTICATION_FAILED notify error/]),
  attempt(3, [/received TS_UNACCEPTABLE notify, no CHILD_SA built/]),
  attempt(4, [/received NO_PROPOSAL_CHOSEN notify, no CHILD_SA built/]),
  linux('ch11-exo-diff', 'GW-BREZAC', 'for n in 1 2 3 4; do diff essai-0.conf essai-$n.conf; diff essai-0.secrets essai-$n.secrets; done', [/ecp256!/, /Fumee/, /leftsubnet=10\.4\.0\.0/, /aes128-sha1!/]),
  linux('ch11-exo-reparer', 'GW-BREZAC', `cp essai-0.conf ${CONF}\ncp essai-0.secrets ${SECRETS}\nrm essai-*\nipsec restart`, [/Starting strongSwan/]),
  linux('ch11-exo-verifier', 'SRV-LABO', `ping -c 3 ${treval.desk}`, [/3 packets transmitted, [23] received/]),
];
