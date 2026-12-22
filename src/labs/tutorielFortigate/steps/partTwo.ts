import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error))[\s\S]*$/i;

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  fortios('ch6-adresses', [
    'config firewall address',
    'edit "LAN-Postes"', 'set subnet 192.168.10.0 255.255.255.0', 'next',
    'edit "SRV-WEB-prive"', 'set subnet 192.168.20.10 255.255.255.255', 'set comment "Serveur web de la DMZ"', 'next',
    'edit "PC-COMPTA"', 'set subnet 192.168.10.11 255.255.255.255', 'next',
    'edit "PC-ADMIN"', 'set subnet 192.168.10.10 255.255.255.255', 'next',
    'end',
  ].join('\n'), [ACCEPTED]),
  fortios('ch6-show-adresse', 'show firewall address "SRV-WEB-prive"', [/set subnet 192\.168\.20\.10 255\.255\.255\.255/]),
  fortios('ch6-groupe', 'config firewall addrgrp\nedit "POSTES-SENSIBLES"\nset member "PC-COMPTA" "PC-ADMIN"\nnext\nend\nshow firewall addrgrp "POSTES-SENSIBLES"', [/set member "PC-COMPTA" "PC-ADMIN"/]),
  fortios('ch6-service', 'config firewall service custom\nedit "RDV-8080"\nset tcp-portrange 8080\nset comment "Application de rendez-vous"\nnext\nend\nshow firewall service custom "RDV-8080"', [/set tcp-portrange 8080/]),
  fortios('ch6-service-predefini', 'show full-configuration firewall service custom HTTPS', [/set tcp-portrange 443/]),
  fortios('ch6-planning', 'config firewall schedule recurring\nedit "HEURES-BUREAU"\nset day monday tuesday wednesday thursday friday\nset start 08:00\nset end 18:00\nnext\nend\nshow firewall schedule recurring', [/set day monday tuesday wednesday thursday friday/, /set start 08:00/]),

  fortios('ch7-politique-sortie', [
    'config firewall policy', 'edit 1', 'set name "LAN-vers-Internet"', 'set srcintf "port1"', 'set dstintf "wan1"',
    'set srcaddr "LAN-Postes"', 'set dstaddr "all"', 'set service "ALL"', 'set action accept', 'set schedule "always"',
    'set nat enable', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED]),
  fortios('ch7-show-politique', 'show firewall policy', [ACCEPTED]),
  host('ch7-ping-internet', 'PC-ADMIN', 'ping -c 2 198.51.100.10', [/2 packets transmitted, 2 received, 0% packet loss/]),
  host('ch7-curl', 'PC-ADMIN', 'curl -s http://198.51.100.10/', [/Bienvenue sur Internet/]),
  fortios('ch7-session', 'diagnose sys session list', [/act=snat 192\.168\.10\.10:\d+->198\.51\.100\.10:80\(203\.0\.113\.2:\d+\)/, /policy_id=1/], { capture: { PORT_SNAT: /act=snat 192\.168\.10\.10:(\d+)->198\.51\.100\.10:80/ } }),
  fortios('ch7-interdire-compta', [
    'config firewall policy', 'edit 2', 'set name "Compta-bloquee"', 'set srcintf "port1"', 'set dstintf "wan1"',
    'set srcaddr "PC-COMPTA"', 'set dstaddr "all"', 'set service "ALL"', 'set action deny', 'set schedule "always"', 'set logtraffic all', 'next',
    'move 2 before 1', 'end', 'show firewall policy',
  ].join('\n'), [ACCEPTED]),
  host('ch7-compta-bloque', 'PC-COMPTA', 'ping -c 2 198.51.100.10', [/100% packet loss/]),
  host('ch7-admin-passe', 'PC-ADMIN', 'ping -c 2 198.51.100.10', [/received, 0% packet loss/]),

  fortios('ch8-vip', [
    'config firewall vip', 'edit "VIP-WEB"', 'set extintf "wan1"', 'set extip 203.0.113.2', 'set mappedip "192.168.20.10"',
    'set portforward enable', 'set protocol tcp', 'set extport 80', 'set mappedport 80', 'next', 'end', 'show firewall vip',
  ].join('\n'), [ACCEPTED]),
  fortios('ch8-politique-web', [
    'config firewall policy', 'edit 3', 'set name "Internet-vers-Web"', 'set srcintf "wan1"', 'set dstintf "port2"',
    'set srcaddr "all"', 'set dstaddr "VIP-WEB"', 'set service "HTTP"', 'set action accept', 'set schedule "always"', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED]),
  host('ch8-curl-vip', 'INTERNET', 'curl -s http://203.0.113.2/', [/prise de rendez-vous/]),
  fortios('ch8-session-vip', 'diagnose sys session filter clear\ndiagnose sys session filter src 198.51.100.10\ndiagnose sys session list\ndiagnose sys session filter clear', [/act=dnat 198\.51\.100\.10:\d+->203\.0\.113\.2:80\(192\.168\.20\.10:80\)/, /policy_id=3/]),

  fortios('ch9-flow-armer', [
    'diagnose debug reset', 'diagnose debug flow filter clear', 'diagnose debug flow filter saddr 192.168.10.10', 'diagnose debug flow filter daddr 192.168.20.10',
    'diagnose debug flow show function-name disable', 'diagnose debug flow trace start 20', 'diagnose debug enable',
  ].join('\n'), [ACCEPTED]),
  host('ch9-flow-trafic-refuse', 'PC-ADMIN', 'curl -s --connect-timeout 3 http://192.168.20.10/', [ACCEPTED]),
  fortios('ch9-flow-trace-refuse', 'diagnose debug enable', [/Denied by forward policy check \(policy 0\)/], { capture: { PORT_REFUSE: /192\.168\.10\.10:(\d+)->192\.168\.20\.10:80/ } }),
  fortios('ch9-politique-dmz', [
    'config firewall policy', 'edit 4', 'set name "LAN-vers-DMZ"', 'set srcintf "port1"', 'set dstintf "port2"',
    'set srcaddr "LAN-Postes"', 'set dstaddr "SRV-WEB-prive"', 'set service "HTTP" "HTTPS" "PING"', 'set action accept', 'set schedule "always"', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED]),
  fortios('ch9-flow-rearmer', [
    'diagnose debug reset', 'diagnose debug flow filter clear', 'diagnose debug flow filter saddr 192.168.10.10', 'diagnose debug flow filter daddr 192.168.20.10',
    'diagnose debug flow show function-name disable', 'diagnose debug flow trace start 20', 'diagnose debug enable',
  ].join('\n'), [ACCEPTED]),
  host('ch9-flow-trafic-permis', 'PC-ADMIN', 'curl -s --connect-timeout 3 http://192.168.20.10/', [/prise de rendez-vous/]),
  fortios('ch9-flow-trace-permis', 'diagnose debug enable', [/Allowed by Policy-4/], { forbids: [/Denied by forward policy check/], head: 6, tail: 2 }),
  fortios('ch9-flow-arret', 'diagnose debug disable\ndiagnose debug flow trace stop\ndiagnose debug reset', [ACCEPTED]),
  host('ch9-trafic-sniffer', 'PC-ADMIN', 'ping -c 2 192.168.20.10', [ACCEPTED]),
  fortios('ch9-sniffer', "diagnose sniffer packet any 'icmp and host 192.168.20.10' 4 4", [/port1 -- 192\.168\.10\.10 -> 192\.168\.20\.10: icmp: echo request/, /port2 -- 192\.168\.20\.10 -> 192\.168\.10\.10: icmp: echo reply/]),
  fortios('ch9-journaux', 'execute log filter category 0\nexecute log display', [/logs found\./, /policyname="Internet-vers-Web"/, /trandisp="dnat"/], { head: 6, tail: 3 }),

  fortios('tp2-politique-dmz', [
    'config firewall policy', 'edit 5', 'set name "DMZ-vers-Internet"', 'set srcintf "port2"', 'set dstintf "wan1"',
    'set srcaddr "SRV-WEB-prive"', 'set dstaddr "all"', 'set service "HTTP" "HTTPS" "DNS"', 'set action accept', 'set schedule "always"', 'set nat enable', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED]),
  host('tp2-test-dmz-internet', 'SRV-WEB', 'curl -s --connect-timeout 3 http://198.51.100.10/', [/Bienvenue sur Internet/]),
  host('tp2-test-dmz-lan', 'SRV-WEB', 'curl -s --connect-timeout 3 http://192.168.10.10/; echo "code=$?"', [/^code=28$/m]),
  fortios('tp2-resume', 'show firewall policy 5', [/set service "HTTP" "HTTPS" "DNS"/, /set nat enable/]),
];
