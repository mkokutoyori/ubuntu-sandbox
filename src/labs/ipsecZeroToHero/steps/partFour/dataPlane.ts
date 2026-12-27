import type { TutorialStep } from '@/labs/tutorial/engine';
import { NO_REPLY, REPLIES } from '@/labs/tutorial/pingResults';
import { administrator, fortios, ios, linux, powershell, vrp } from '@/labs/tutorial/deviceSteps';
import { MILLS } from '../../plan';
import { FORTIOS_REFUSED, IOS_CONFIGURED, REFUSED, SILENT, VRP_CONFIGURED, VRP_REFUSED, listen, stopAndRead } from '../listening';
import { ALL_LOST, IOS_SAVED, NO_LOSS, VRP_SAVED, WILDCARD } from './shared';

const { treval, extranet, kermaric, ancelin, brezac } = MILLS;
const ABSENT_GATEWAY = '10.10.0.254';
const CATALOGUE = `curl -s -m 5 -o /dev/null -w "%{http_code} %{size_download} octets\\n" http://${treval.server}/catalogue.txt`;
const caps = `show crypto ipsec sa peer ${ancelin.public} | include caps`;
const packetsWith = (peer: string): string => `display ipsec sa remote ${peer} | include packet`;
const editPolicies = (ids: readonly number[], ...settings: readonly string[]): string =>
  ['config firewall policy', ...ids.flatMap((id) => [`edit ${id}`, ...settings, 'next']), 'end'].join('\n');
const flowTrace = (address: string): string =>
  `diagnose debug flow filter addr ${address}\ndiagnose debug flow trace start 1\ndiagnose debug enable\ndiagnose debug disable\ndiagnose debug reset`;
const LAB_REACHES_THE_SERVER = `ping -c 3 ${treval.server}`;

export const UP_BUT_NOTHING_PASSES: readonly TutorialStep[] = [
  ios('ch24-esp-coulisses', 'R-KERMARIC', 'configure terminal\nip access-list extended FILTRE-INTERNET\nno deny ip any any\npermit udp any any eq isakmp\npermit udp any any eq non500-isakmp\ndeny ip any any\nexit\ninterface GigabitEthernet0/0\nip access-group FILTRE-INTERNET in\nend\nclear crypto session', [IOS_CONFIGURED], REFUSED),
  listen('ch24-esp-ecoute', 'muet.pcap', `"host ${ancelin.public} and host ${kermaric.public}"`),
  powershell('ch24-esp-panne', 'PC-KERMARIC', `ping -n 3 ${ancelin.desk}`, [NO_REPLY(3)]),
  ios('ch24-esp-phases', 'R-KERMARIC', `show crypto isakmp sa\n${caps}`, [/QM_IDLE/, /#pkts encaps: 3,/, /#pkts decaps: 0,/]),
  vrp('ch24-esp-huawei', 'R-ANCELIN', packetsWith(kermaric.public), [/Outpacket count +: 3/, /Inpacket count +: 3/]),
  stopAndRead('ch24-esp-capture', 'tcpdump -n -r muet.pcap esp | head -n 4', [/203\.0\.113\.14 > 203\.0\.113\.10: ESP/, /203\.0\.113\.10 > 203\.0\.113\.14: ESP/]),
  ios('ch24-esp-liste', 'R-KERMARIC', 'show ip access-lists FILTRE-INTERNET', [/permit udp any any eq isakmp \(\d+ matches\)/, /deny ip any any \(\d+ matches\)/]),
  ios('ch24-esp-reparer', 'R-KERMARIC', 'configure terminal\nip access-list extended FILTRE-INTERNET\n25 permit esp any any\nend\nwrite memory\nclear crypto session', IOS_SAVED, REFUSED),
  powershell('ch24-esp-verifier', 'PC-KERMARIC', `ping -n 2 ${ancelin.desk}`, [REPLIES(2)]),
  ios('ch24-esp-verifier-liste', 'R-KERMARIC', `show ip access-lists FILTRE-INTERNET\n${caps}`, [/25 permit esp any any \(\d+ matches\)/, /#pkts decaps: 2,/]),

  linux('ch24-retour-coulisses', 'SRV-ERP', `ip route add ${ancelin.network}/24 via ${ABSENT_GATEWAY}`, SILENT),
  linux('ch24-retour-panne', 'PC-ANCELIN', `ping -c 2 ${treval.server}\nping -c 2 ${treval.desk}`, [ALL_LOST, NO_LOSS]),
  linux('ch24-retour-seul', 'PC-ANCELIN', `ping -c 4 ${treval.server}`, [ALL_LOST]),
  vrp('ch24-retour-huawei', 'R-ANCELIN', packetsWith(treval.public), [/Outpacket count +: 8/, /Inpacket count +: 2/]),
  fortios('ch24-retour-sniffer', 'FGT-TREVAL', `diagnose sniffer packet port1 "host ${ancelin.desk} and host ${treval.server}" 4 0 l`, [/(?:.*echo request\n){4}\n\d+ packets received by filter/], { forbids: [/parse error/], head: 0, tail: 7 }),
  linux('ch24-retour-serveur', 'SRV-ERP', `ip route\nip route get ${ancelin.desk}`, [/10\.30\.0\.0\/24 via 10\.10\.0\.254/]),
  linux('ch24-retour-reparer', 'SRV-ERP', `ip route del ${ancelin.network}/24 via ${ABSENT_GATEWAY}\nip route get ${ancelin.desk}`, [/via 10\.10\.0\.1 /]),
  linux('ch24-retour-verifier', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),

  fortios('ch24-politique-coulisses', 'FGT-TREVAL', `${editPolicies([41], 'set status disable')}\ndiagnose debug reset`, SILENT, FORTIOS_REFUSED),
  linux('ch24-politique-panne', 'SRV-LABO', LAB_REACHES_THE_SERVER, [ALL_LOST]),
  linux('ch24-politique-autre-sens', 'SRV-ERP', `ping -c 2 ${brezac.server}`, [NO_LOSS]),
  linux('ch24-politique-encore', 'SRV-LABO', `ping -c 2 ${treval.server}`, [ALL_LOST]),
  fortios('ch24-politique-flux', 'FGT-TREVAL', flowTrace(brezac.server), [/from VPN-BREZAC/, /Denied by forward policy check \(policy 0\)/], FORTIOS_REFUSED),
  fortios('ch24-politique-lire', 'FGT-TREVAL', 'show firewall policy 41', [/set status disable/]),
  fortios('ch24-politique-reparer', 'FGT-TREVAL', editPolicies([41], 'set status enable'), SILENT, FORTIOS_REFUSED),
  linux('ch24-politique-verifier', 'SRV-LABO', `ping -c 2 ${treval.server}`, [NO_LOSS]),

  linux('ch24-relais-coulisses', 'GW-BREZAC', 'sysctl -w net.ipv4.ip_forward=0', [/= 0$/m]),
  linux('ch24-relais-panne', 'SRV-LABO', `ping -c 2 ${treval.server}`, [ALL_LOST]),
  linux('ch24-relais-gateway', 'GW-BREZAC', `ping -c 2 ${treval.desk}\nipsec status | tail -n 3`, [NO_LOSS, /INSTALLED/]),
  linux('ch24-relais-coupable', 'GW-BREZAC', 'sysctl net.ipv4.ip_forward\ncat /etc/sysctl.d/90-passerelle.conf\nsysctl -p /etc/sysctl.d/90-passerelle.conf', [/ip_forward = 0\n[\s\S]*ip_forward = 1/]),
  linux('ch24-relais-verifier', 'SRV-LABO', `ping -c 2 ${treval.server}`, [NO_LOSS]),

  vrp('ch24-nat-coulisses', 'R-ANCELIN', `system-view\nacl number 2000\nrule 5 permit source ${ancelin.network} ${WILDCARD}\nquit\ninterface GigabitEthernet0/0/0\nnat outbound 2000\nquit\nquit`, [VRP_CONFIGURED], VRP_REFUSED),
  linux('ch24-nat-panne', 'PC-ANCELIN', `ping -c 2 ${extranet.public}\nping -c 2 ${treval.server}`, [NO_LOSS, ALL_LOST]),
  vrp('ch24-nat-session', 'R-ANCELIN', `display nat session all\n${packetsWith(treval.public)}`, [/10\.30\.0\.10/]),
  vrp('ch24-nat-reparer', 'R-ANCELIN', `system-view\nacl number 3999\nrule 5 deny ip source ${ancelin.network} ${WILDCARD} destination 10.0.0.0 0.255.255.255\nrule 10 permit ip source ${ancelin.network} ${WILDCARD}\nquit\ninterface GigabitEthernet0/0/0\nundo nat outbound 2000\nnat outbound 3999\nquit\nundo acl number 2000\nquit\nreset nat session all\nsave`, VRP_SAVED, VRP_REFUSED),
  linux('ch24-nat-verifier', 'PC-ANCELIN', `ping -c 2 ${extranet.public}\nping -c 2 ${treval.server}\nping -c 2 ${kermaric.desk}`, [/(?:[\s\S]*, 0% packet loss){3}/]),

  vrp('ch24-miroir-coulisses', 'R-ANCELIN', `system-view\nacl number 3001\nundo rule 5\nrule 5 permit ip source ${ancelin.network} ${WILDCARD} destination ${treval.network} 0.0.0.15\nquit\nquit\nreset ike sa`, [VRP_CONFIGURED], VRP_REFUSED),
  fortios('ch24-miroir-raz', 'FGT-TREVAL', 'diagnose vpn ike gateway clear name VPN-ANCELIN', SILENT),
  linux('ch24-miroir-panne', 'PC-ANCELIN', `ping -c 2 ${treval.desk}\nping -c 2 ${treval.server}`, [NO_LOSS, ALL_LOST]),
  vrp('ch24-miroir-flux', 'R-ANCELIN', `display ipsec sa remote ${treval.public} | include Flow`, [/Flow destination +: 10\.10\.0\.0\/255\.255\.255\.240/]),
  vrp('ch24-miroir-reparer', 'R-ANCELIN', `system-view\nacl number 3001\nundo rule 5\nrule 5 permit ip source ${ancelin.network} ${WILDCARD} destination ${treval.network} ${WILDCARD}\nquit\nquit\nsave\nreset ike sa`, VRP_SAVED, VRP_REFUSED),
  fortios('ch24-miroir-raz-2', 'FGT-TREVAL', 'diagnose vpn ike gateway clear name VPN-ANCELIN', SILENT),
  linux('ch24-miroir-verifier', 'PC-ANCELIN', `ping -c 2 ${treval.server}`, [NO_LOSS]),

  linux('ch24-taille-coulisses', 'SRV-ERP', 'iptables -A INPUT -p icmp --icmp-type fragmentation-needed -j DROP\nip route flush cache', SILENT),
  linux('ch24-taille-panne', 'SRV-LABO', `curl -s -m 5 http://${treval.server}/\n${CATALOGUE}`, [/commandes de farine/, /^000 0 octets$/m]),
  linux('ch24-taille-preuve', 'SRV-LABO', `ping -c 1 -M do -s 1000 ${treval.server}\nping -c 1 -M do -s 1420 ${treval.server}`, [NO_LOSS, /mtu ?= ?1438/]),
  fortios('ch24-taille-reparer', 'FGT-TREVAL', editPolicies([40, 41], 'set tcp-mss-sender 1360', 'set tcp-mss-receiver 1360'), SILENT, FORTIOS_REFUSED),
  linux('ch24-taille-verifier', 'SRV-LABO', CATALOGUE, [/^200 20000 octets$/m]),
  linux('ch24-taille-filtre', 'SRV-ERP', 'iptables -D INPUT -p icmp --icmp-type fragmentation-needed -j DROP', SILENT),

  linux('ch24-rejeu-outil', 'ECOUTE', 'apt install -y tcpreplay | tail -n 1', [/Setting up tcpreplay/]),
  listen('ch24-rejeu-ecoute', 'camion.pcap', `"esp and dst host ${ancelin.public}"`),
  powershell('ch24-rejeu-ping', 'PC-KERMARIC', `ping -n 3 ${ancelin.desk}`, [REPLIES(3)]),
  stopAndRead('ch24-rejeu-rejouer', 'tcpreplay -i eth0 camion.pcap | head -n 1', [/^Actual: 3 packets/m]),
  vrp('ch24-rejeu-huawei', 'R-ANCELIN', `display ipsec sa remote ${kermaric.public} | include Inpacket|Failure:`, [/Replay Failure: 3/]),
  linux('ch24-rejeu-sain', 'PC-ANCELIN', `ping -c 2 ${kermaric.desk}`, [NO_LOSS]),

  administrator('ch24-exo-coulisses', 'PC-KERMARIC', 'Set-NetFirewallProfile -Profile Public,Private,Domain -DefaultInboundAction Block', SILENT),
  linux('ch24-exo-panne', 'SRV-ERP', `ping -c 4 ${kermaric.desk}`, [ALL_LOST]),
  powershell('ch24-exo-autre-sens', 'PC-KERMARIC', `ping -n 2 ${treval.server}`, [REPLIES(2)]),
  ios('ch24-exo-compteurs-1', 'R-KERMARIC', `show crypto ipsec sa peer ${treval.public} | include ident|caps`, [/caps/]),
  linux('ch24-exo-panne-2', 'SRV-ERP', `ping -c 4 ${kermaric.desk}`, [ALL_LOST]),
  ios('ch24-exo-compteurs-2', 'R-KERMARIC', `show crypto ipsec sa peer ${treval.public} | include caps`, [/caps/]),
  linux('ch24-exo-routeur', 'SRV-ERP', `ping -c 2 ${kermaric.lanGateway}`, [NO_LOSS]),
  administrator('ch24-exo-coupable', 'PC-KERMARIC', 'Get-NetFirewallProfile | Format-Table Name, Enabled, DefaultInboundAction', [/Block/]),
  administrator('ch24-exo-reparer', 'PC-KERMARIC', 'New-NetFirewallRule -DisplayName "Ping depuis les moulins" -Direction Inbound -Protocol ICMPv4 -IcmpType 8 -RemoteAddress 10.0.0.0/8 -Action Allow | Format-Table DisplayName, Enabled, Action', [/Ping depuis les moulins/]),
  linux('ch24-exo-verifier', 'SRV-ERP', `ping -c 2 ${kermaric.desk}`, [NO_LOSS]),
];
