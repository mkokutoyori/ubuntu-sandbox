import type { TutorialStep } from '@/labs/tutorial/engine';
import { REPLIES } from '@/labs/tutorial/pingResults';
import { fortios, linux, powershell, vrp } from '@/labs/tutorial/deviceSteps';
import { MILLS } from '../../plan';
import { FORTIOS_REFUSED, SILENT, VRP_CONFIGURED, VRP_REFUSED } from '../listening';
import { ALL_LOST, EVERY_PING_ANSWERS, LAST_RECORD, NO_LOSS, VPN_ERRORS, VRP_SAVED, WILDCARD, editPhaseOne } from './shared';

const { treval, kermaric, ancelin, brezac } = MILLS;
const RANDOM_KEY = /^([A-Za-z0-9+/=]{32})$/m;
const ROUND = `cat > /root/ronde.sh <<'EOF'\n#!/bin/bash\n# ronde.sh : un ping vers chaque moulin, une ligne par reponse\nwhile read nom ip; do\n  if ping -c 3 -q $ip > /dev/null 2>&1; then etat=OK; else etat=EN PANNE; fi\n  echo "$(date +%T) $nom $ip $etat"\ndone <<FIN\nkermaric ${kermaric.desk}\nsilo 10.21.0.1\nancelin ${ancelin.desk}\nbrezac ${brezac.server}\nFIN\nEOF\nchmod 700 /root/ronde.sh\n/root/ronde.sh`.replace('etat=EN PANNE', "etat='EN PANNE'");
const editPhaseTwo = (name: string, setting: string): string => `config vpn ipsec phase2-interface\nedit "${name}"\n${setting}\nnext\nend`;
const editPolicy = (id: number, setting: string): string => `config firewall policy\nedit ${id}\n${setting}\nnext\nend`;
const orderPage = `curl.exe -s -m 5 http://${treval.server}/`;

export const FULL_DAY: readonly TutorialStep[] = [
  linux('ch27-ronde', 'SRV-ERP', ROUND, [/kermaric .* OK/, /silo .* OK/, /ancelin .* OK/, /brezac .* OK/]),

  fortios('ch27-coulisses-un', 'FGT-TREVAL', `${editPhaseOne('VPN-ANCELIN', 'set dhgrp 14')}\n${editPhaseTwo('VPN-ANCELIN-P2', 'set dst-subnet 10.31.0.0 255.255.255.0')}\n${editPolicy(21, 'set service "HTTPS"')}\ndiagnose vpn ike gateway clear name VPN-ANCELIN`, SILENT, FORTIOS_REFUSED),
  linux('ch27-un-symptome', 'PC-ANCELIN', `ping -c 2 ${treval.server}\ncurl -s -m 5 http://${treval.server}/ || echo "pas de reponse"`, [ALL_LOST, /pas de reponse/]),
  linux('ch27-coulisses-deux', 'SRV-ERP', 'systemctl stop nginx', SILENT),
  powershell('ch27-deux-symptome', 'PC-KERMARIC', `${orderPage}\n"code de sortie : $LASTEXITCODE"`, [/code de sortie : 7/]),
  linux('ch27-coulisses-trois', 'GW-BREZAC', 'iptables -P FORWARD DROP', SILENT),
  linux('ch27-trois-symptome', 'SRV-LABO', `ping -c 2 ${treval.server}`, [ALL_LOST]),
  linux('ch27-demande-avant', 'PC-ANCELIN', `ping -c 2 ${brezac.server}`, [ALL_LOST]),

  vrp('ch27-un-voisin', 'R-ANCELIN', `ping -c 2 ${treval.public}\ndisplay ike sa\ndisplay ike error-info`, [/, 0% packet loss/, /phase1 proposal mismatch/], { tail: 12, head: 30 }),
  fortios('ch27-un-journal', 'FGT-TREVAL', VPN_ERRORS, [/action="negotiate"/], LAST_RECORD),
  fortios('ch27-un-propositions', 'FGT-TREVAL', 'show vpn ipsec phase1-interface VPN-ANCELIN | grep -e proposal -e dhgrp', [/set dhgrp 14/]),
  vrp('ch27-un-propositions-huawei', 'R-ANCELIN', 'display ike proposal', [/DH group +: ECP-256/]),
  fortios('ch27-un-reparer-a', 'FGT-TREVAL', editPhaseOne('VPN-ANCELIN', 'set dhgrp 19'), SILENT, FORTIOS_REFUSED),
  linux('ch27-un-encore', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [ALL_LOST]),
  vrp('ch27-un-etage-deux', 'R-ANCELIN', `display ike sa remote ${treval.public}\ndisplay ike error-info`, [/v2:1/, /flow or peer mismatch +v2/], { forbids: [/v2:2/] }),
  fortios('ch27-un-selecteurs', 'FGT-TREVAL', 'get vpn ipsec tunnel summary | grep ANCELIN\nshow vpn ipsec phase2-interface VPN-ANCELIN-P2 | grep subnet', [/set dst-subnet 10\.31\.0\.0/]),
  fortios('ch27-un-reparer-b', 'FGT-TREVAL', `${editPhaseTwo('VPN-ANCELIN-P2', 'set dst-subnet 10.30.0.0 255.255.255.0')}\ndiagnose vpn ike gateway clear name VPN-ANCELIN`, SILENT, FORTIOS_REFUSED),
  linux('ch27-un-toujours', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [ALL_LOST]),
  fortios('ch27-un-politique', 'FGT-TREVAL', 'get vpn ipsec tunnel summary | grep ANCELIN\nshow firewall policy 21 | grep -e service -e name', [/selectors\(total,up\): 1\/1/, /"HTTPS"/]),
  fortios('ch27-un-reparer-c', 'FGT-TREVAL', editPolicy(21, 'set service "HTTP" "PING"'), SILENT, FORTIOS_REFUSED),
  linux('ch27-un-verifier', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),

  powershell('ch27-deux-ping', 'PC-KERMARIC', `ping -n 2 ${treval.server}`, [REPLIES(2)]),
  linux('ch27-deux-serveur', 'SRV-ERP', 'ss -lnt | grep ":80 " || echo "personne sur le port 80"\nsystemctl is-active nginx', [/personne sur le port 80/, /inactive/]),
  linux('ch27-deux-reparer', 'SRV-ERP', 'systemctl start nginx\nsystemctl is-active nginx', [/^active$/m]),
  powershell('ch27-deux-verifier', 'PC-KERMARIC', orderPage, [/commandes de farine/]),

  linux('ch27-trois-compteurs', 'GW-BREZAC', `ipsec statusall | grep -E 'ESTABLISHED|bytes_i'\nping -c 2 -I ${brezac.lanGateway} ${treval.server}`, [/ESTABLISHED|bytes_i/, NO_LOSS]),
  linux('ch27-trois-coupable', 'GW-BREZAC', 'iptables -L FORWARD -v -n', [/Chain FORWARD \(policy DROP [1-9]\d* packets/]),
  linux('ch27-trois-reparer', 'GW-BREZAC', `iptables -A FORWARD -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT\niptables -A FORWARD -s ${brezac.network}/24 -j ACCEPT\niptables -A FORWARD -d ${brezac.network}/24 -m policy --dir in --pol ipsec -j ACCEPT\nnetfilter-persistent save`, [/ip4tables save/], { forbids: [/unknown|Bad argument/] }),
  linux('ch27-trois-verifier', 'SRV-LABO', `ping -c 2 ${treval.server}`, [NO_LOSS]),
  linux('ch27-trois-retour', 'SRV-ERP', `ping -c 2 ${brezac.server}`, [NO_LOSS]),

  linux('ch27-neuf-cle', 'GW-BREZAC', 'openssl rand -base64 24', [RANDOM_KEY], { capture: { CLE_LABO: RANDOM_KEY } }),
  linux('ch27-neuf-brezac', 'GW-BREZAC', `cat >> /etc/ipsec.conf <<'EOF'\n\nconn ancelin\n    keyexchange=ikev2\n    authby=secret\n    left=${brezac.public}\n    leftsubnet=${brezac.network}/24\n    right=${ancelin.public}\n    rightsubnet=${ancelin.network}/24\n    ike=aes256-sha256-ecp256!\n    esp=aes256-sha256-ecp256!\n    auto=route\n    dpdaction=restart\n    dpddelay=10s\nEOF\necho '${brezac.public} ${ancelin.public} : PSK "$CLE_LABO"' >> /etc/ipsec.secrets\niptables -I INPUT 3 -s ${ancelin.public} -p udp -m multiport --dports 500,4500 -j ACCEPT\niptables -I INPUT 4 -s ${ancelin.public} -p esp -j ACCEPT\nnetfilter-persistent save\nipsec restart`, [/Starting strongSwan/], { forbids: [/unknown|Bad argument/] }),
  vrp('ch27-neuf-ancelin', 'R-ANCELIN', `system-view\nacl number 3002\nrule 5 permit ip source ${ancelin.network} ${WILDCARD} destination ${brezac.network} ${WILDCARD}\nquit\nike peer BREZAC\nundo version 1\nike-proposal 20\npre-shared-key cipher $CLE_LABO\nremote-address ${brezac.public}\ndpd type periodic\ndpd idle-time 10\ndpd retry-limit 3\nquit\nipsec policy MOULINS 30 isakmp\nsecurity acl 3002\nike-peer BREZAC\nproposal AES256-SHA256\npfs dh-group19\nquit\nquit`, [VRP_CONFIGURED], VRP_REFUSED),
  linux('ch27-neuf-essai', 'PC-ANCELIN', `ping -c 2 ${brezac.server}`, [ALL_LOST]),
  vrp('ch27-neuf-porte', 'R-ANCELIN', `system-view\nacl number 3100\nrule 21 permit udp source ${brezac.public} 0 destination ${ancelin.public} 0 destination-port eq 500\nrule 22 permit udp source ${brezac.public} 0 destination ${ancelin.public} 0 destination-port eq 4500\nrule 31 permit 50 source ${brezac.public} 0 destination ${ancelin.public} 0\nquit\nquit\nreset ike sa\nsave`, VRP_SAVED, VRP_REFUSED),
  linux('ch27-neuf-ping', 'PC-ANCELIN', `ping -c 3 ${brezac.server}\ncurl -s http://${brezac.server}/`, [/3 packets transmitted, [23] received/, /analyses des bles/]),
  linux('ch27-neuf-etat', 'GW-BREZAC', 'ipsec status', [/ancelin.*ESTABLISHED/, /ancelin.*INSTALLED, TUNNEL/]),
  linux('ch27-neuf-retour', 'SRV-LABO', `ping -c 2 ${ancelin.desk}`, [NO_LOSS]),
  linux('ch27-neuf-a-lenvers', 'ECOUTE', `nmap -Pn -p 22,80 ${ancelin.public}\nnmap -Pn -p 22,80 ${brezac.public}`, [/203\.0\.113\.14[\s\S]*22\/tcp +filtered[\s\S]*203\.0\.113\.18[\s\S]*22\/tcp +filtered/]),

  linux('ch27-soir-ronde', 'SRV-ERP', '/root/ronde.sh', [/kermaric .* OK/, /ancelin .* OK/, /brezac .* OK/], { forbids: [/PANNE/] }),
  linux('ch27-soir-ancelin', 'PC-ANCELIN', `for ip in ${treval.server} ${kermaric.desk} ${brezac.server}; do echo "$ip : $(ping -c 2 -q $ip | grep packets)"; done`, [EVERY_PING_ANSWERS(3)]),
];
