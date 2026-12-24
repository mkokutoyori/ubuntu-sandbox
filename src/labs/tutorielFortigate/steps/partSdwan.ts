import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host, ios } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error|Invalid input|not found))[\s\S]*$/i;
const FGT = 'FGT-SD';
const PROBING_MS = 30_000;

export const SDWAN_STEPS: readonly TutorialStep[] = [
  fortios('ch18-interfaces', [
    'config system global', 'set hostname FGT-SD', 'end',
    'config system interface',
    'edit "port1"', 'set alias "LIEN-A"', 'set mode static', 'set ip 198.18.1.2 255.255.255.252', 'set allowaccess ping', 'next',
    'edit "port4"', 'set alias "LIEN-B"', 'set mode static', 'set ip 198.18.2.2 255.255.255.252', 'set allowaccess ping', 'next',
    'edit "port2"', 'set alias "LAN"', 'set mode static', 'set ip 192.168.40.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
    'config firewall address', 'edit "NET-LAN"', 'set subnet 192.168.40.0 255.255.255.0', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT),
  fortios('ch18-zone-membres', [
    'config system sdwan', 'set status enable',
    'config zone', 'edit "SDWAN-INTERNET"', 'next', 'end',
    'config members',
    'edit 1', 'set interface "port1"', 'set zone "SDWAN-INTERNET"', 'set gateway 198.18.1.1', 'set priority 1', 'next',
    'edit 2', 'set interface "port4"', 'set zone "SDWAN-INTERNET"', 'set gateway 198.18.2.1', 'set priority 2', 'next',
    'end', 'end',
    'show system sdwan',
  ].join('\n'), [/set zone "SDWAN-INTERNET"/, /set gateway 198\.18\.2\.1/, /edit "Default_DNS"/], { head: 47, tail: 2 }, FGT),
  fortios('ch18-route-zone', [
    'config router static', 'edit 1', 'set dst 0.0.0.0 0.0.0.0', 'set sdwan-zone "SDWAN-INTERNET"', 'next', 'end',
    'get router info routing-table all',
  ].join('\n'), [/S\*\s+0\.0\.0\.0\/0 \[1\/0\] via 198\.18\.1\.1, port1, \[1\/0\]/, /^ +\[1\/0\] via 198\.18\.2\.1, port4, \[2\/0\]/m], { head: 9, tail: 7 }, FGT),
  fortios('ch18-politique', [
    'config firewall policy', 'edit 1', 'set name "LAN-vers-Internet"', 'set srcintf "port2"', 'set dstintf "SDWAN-INTERNET"', 'set srcaddr "NET-LAN"', 'set dstaddr "all"',
    'set service "ALL"', 'set action accept', 'set schedule "always"', 'set nat enable', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT),
  host('ch18-trafic', 'PC-SD', 'ping -c 2 100.64.0.10', [/received, 0% packet loss/]),
  fortios('ch18-sante', [
    'config system sdwan', 'config health-check', 'edit "Qualite"', 'set server "100.64.0.10" "100.64.0.11"', 'set protocol ping', 'set interval 500', 'set failtime 5', 'set recoverytime 5',
    'set members 1 2', 'config sla', 'edit 1', 'set latency-threshold 150', 'set jitter-threshold 30', 'set packetloss-threshold 2', 'next', 'end', 'next', 'end', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT),
  fortios('ch18-mesure', 'diagnose sys sdwan health-check', [/Health Check\(Qualite\):/, /Seq\(1 port1\).*state\(alive\)/], { advanceMs: PROBING_MS }, FGT),
  fortios('ch18-regle', [
    'config system sdwan', 'config service', 'edit 1', 'set name "Internet-au-meilleur"', 'set mode sla', 'set src "NET-LAN"', 'set dst "all"',
    'config sla', 'edit "Qualite"', 'set id 1', 'next', 'end',
    'set priority-members 1 2', 'next', 'end', 'end',
  ].join('\n'), [ACCEPTED], {}, FGT),
  ios('ch18-panne', 'enable\nconfigure terminal\ninterface GigabitEthernet0/1\nshutdown\nend', [/^(?![\s\S]*Invalid)/], {}, 'R-OPA'),
  fortios('ch18-panne-vue', 'diagnose sys sdwan health-check\nget router info routing-table static', [
    /Seq\(1 port1\).*state\(dead\)/, /Seq\(2 port4\).*state\(alive\)/, /S\*\s+0\.0\.0\.0\/0 \[1\/0\] via 198\.18\.2\.1, port4/,
  ], { advanceMs: PROBING_MS }, FGT),
  host('ch18-panne-trafic', 'PC-SD', 'ping -c 2 100.64.0.10', [/received, 0% packet loss/]),
  ios('ch18-retour', 'configure terminal\ninterface GigabitEthernet0/1\nno shutdown\nend', [/^(?![\s\S]*Invalid)/], {}, 'R-OPA'),
  fortios('ch18-retour-vue', 'diagnose sys sdwan health-check\nget router info routing-table static', [
    /Seq\(1 port1\).*state\(alive\)/, /S\*\s+0\.0\.0\.0\/0 \[1\/0\] via 198\.18\.1\.1, port1/,
  ], { advanceMs: PROBING_MS }, FGT),
];
