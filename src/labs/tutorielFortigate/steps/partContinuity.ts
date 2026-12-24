import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host, ios } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error|Invalid input|not found))[\s\S]*$/i;
const RECEIVED = /received, 0% packet loss/;
const LOST = /100% packet loss/;
const CONVERGENCE_MS = 60_000;
const PROBING_MS = 30_000;
const HEARTBEAT_MS = 20_000;
const FGT_SD = 'FGT-SD';

export const OSPF_TP_STEPS: readonly TutorialStep[] = [
  fortios('tp5-ospf-incident', 'config router ospf\nset passive-interface "port1" "port2" "wan1"\nend', [ACCEPTED]),
  host('tp5-ospf-symptome', 'PC-ADMIN', 'ping -c 2 198.51.100.10', [LOST], { advanceMs: CONVERGENCE_MS }),
  fortios('tp5-ospf-voisins', 'get router info ospf neighbor\nget router info routing-table ospf', [/No route available/]),
  fortios('tp5-ospf-config', 'show router ospf | grep passive', [/"wan1"/]),
  fortios('tp5-ospf-reparation', [
    'config router ospf', 'set passive-interface "port1" "port2" "port3"',
    'config network', 'edit 4', 'set prefix 192.168.30.0 255.255.255.0', 'set area 0.0.0.0', 'next', 'end', 'end',
  ].join('\n'), [ACCEPTED]),
  fortios('tp5-ospf-retour', 'get router info ospf neighbor\nget router info routing-table ospf', [/Full/, /O\*E2\s+0\.0\.0\.0\/0/], { advanceMs: CONVERGENCE_MS }),
  ios('tp5-ospf-annonce', 'show ip route ospf', [/192\.168\.30\.0/]),
  host('tp5-ospf-preuve', 'PC-ADMIN', 'ping -c 2 198.51.100.10', [RECEIVED]),
];

export const SDWAN_TP_STEPS: readonly TutorialStep[] = [
  host('tp5-sdwan-avant', 'PC-SD', 'traceroute -n -I -m 4 100.64.0.11', [/198\.18\.1\.1/], { advanceMs: PROBING_MS }),
  fortios('tp5-sdwan-regle', [
    'config firewall address', 'edit "SAUVEGARDE"', 'set subnet 100.64.0.11 255.255.255.255', 'next', 'end',
    'config system sdwan', 'config service', 'edit 2', 'set name "Sauvegarde-par-B"', 'set mode manual', 'set src "NET-LAN"', 'set dst "SAUVEGARDE"', 'set priority-members 2 1', 'next',
    'move 2 before 1', 'end', 'end', 'show system sdwan | grep name',
  ].join('\n'), [/"Sauvegarde-par-B"[\s\S]*"Internet-au-meilleur"/], {}, FGT_SD),
  host('tp5-sdwan-apres', 'PC-SD', 'traceroute -n -I -m 4 100.64.0.11\ntraceroute -n -I -m 4 100.64.0.10', [/198\.18\.2\.1[\s\S]*198\.18\.1\.1/], { advanceMs: PROBING_MS }),
  ios('tp5-sdwan-panne', 'enable\nconfigure terminal\ninterface GigabitEthernet0/1\nshutdown\nend', [ACCEPTED], {}, 'R-OPB'),
  fortios('tp5-sdwan-panne-vue', 'diagnose sys sdwan service4 2', [/port4 SDWAN-INTERNET\), dead[\s\S]*port1 SDWAN-INTERNET\), alive.*selected/], { advanceMs: PROBING_MS }, FGT_SD),
  host('tp5-sdwan-secours', 'PC-SD', 'ping -c 2 100.64.0.11\ntraceroute -n -I -m 4 100.64.0.11', [RECEIVED, /198\.18\.1\.1/]),
  ios('tp5-sdwan-retour', 'configure terminal\ninterface GigabitEthernet0/1\nno shutdown\nend', [ACCEPTED], {}, 'R-OPB'),
];

export const HA_TP_STEPS: readonly TutorialStep[] = [
  fortios('tp5-ha-roles', 'get system ha status', [/Primary {5}: FGT-/], { advanceMs: HEARTBEAT_MS, head: 4, tail: 6 }, 'FGT-A'),
  fortios('tp5-ha-changement', [
    'config firewall policy', 'edit 2', 'set name "DMZ-vers-LAN-interdit"', 'set srcintf "port2"', 'set dstintf "port1"', 'set srcaddr "all"', 'set dstaddr "all"',
    'set service "ALL"', 'set schedule "always"', 'set action deny', 'set logtraffic all', 'next', 'end',
  ].join('\n'), [ACCEPTED], {}, 'FGT-A'),
  fortios('tp5-ha-replique', 'show firewall policy 2', [/set name "DMZ-vers-LAN-interdit"/], { advanceMs: HEARTBEAT_MS }, 'FGT-B'),
  fortios('tp5-ha-somme', 'diagnose sys ha checksum cluster', [ACCEPTED], {}, 'FGT-B'),
  fortios('tp5-ha-preference', 'config system ha\nset override enable\nset priority 250\nend', [ACCEPTED], {}, 'FGT-B'),
  fortios('tp5-ha-verdict', 'get system ha status', [/Primary {5}: FGT-B/], { advanceMs: HEARTBEAT_MS, head: 4, tail: 6, shows: [/is selected as/] }, 'FGT-B'),
  host('tp5-ha-trafic', 'PC-HA', 'ping -c 2 192.168.20.10', [RECEIVED]),
];
