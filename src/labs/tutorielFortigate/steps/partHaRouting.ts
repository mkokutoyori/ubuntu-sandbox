import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host, ios } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error|not found))[\s\S]*$/i;
const CONVERGENCE_MS = 60_000;
const LEARNED = /10\.80\.0\.0\/24/;
const REGION = 'R-REGION';

export const HA_ROUTING_STEPS: readonly TutorialStep[] = [
  fortios('ch20r-ospf', [
    'config router ospf', 'set router-id 10.255.80.2',
    'config area', 'edit 0.0.0.0', 'next', 'end',
    'config network', 'edit 1', 'set prefix 10.80.1.0 255.255.255.0', 'next', 'edit 2', 'set prefix 192.168.10.0 255.255.255.0', 'next', 'end',
    'set passive-interface "port1"', 'end',
  ].join('\n'), [ACCEPTED], { advanceMs: CONVERGENCE_MS }, 'FGT-A'),
  fortios('ch20r-primaire', 'get router info ospf neighbor\nget router info routing-table ospf', [/Full/, LEARNED], { advanceMs: CONVERGENCE_MS }, 'FGT-A'),
  fortios('ch20r-secondaire', 'show router ospf | grep router-id\nget router info ospf neighbor\nget router info routing-table ospf', [/set router-id 10\.255\.80\.2/], { forbids: [LEARNED, /10\.255\.80\.1/] }, 'FGT-B'),
  fortios('ch20r-noyau', 'get router info kernel', [/->10\.80\.0\.0\/24 .*gwy=10\.80\.1\.2/], {}, 'FGT-B'),
  host('ch20r-avant', 'PC-HA', 'ping -c 2 10.80.0.10', [/received, 0% packet loss/], { advanceMs: CONVERGENCE_MS }),
  host('ch20r-panne', 'PC-HA', 'ping -c 60 10.80.0.10 | tail -n 3', [/60 packets transmitted/, /[1-9]\d(?:\.\d+)?% packet loss/], { powerSwitch: { device: 'FGT-A', to: 'off' } }),
  ios('ch20r-voisin', 'show ip ospf neighbor\nshow ip route ospf | include 192.168', [/FULL/, /192\.168\.10\.0/], {}, REGION),
  fortios('ch20r-reglages', [
    'config router ospf', 'set restart-mode graceful-restart', 'end',
    'config system ha', 'set route-ttl 60', 'end',
  ].join('\n'), [ACCEPTED], { powerSwitch: { device: 'FGT-A', to: 'on' } }, 'FGT-B'),
  fortios('ch20r-reglages-pair', 'config system ha\nset route-ttl 60\nend\nshow router ospf | grep restart-mode', [/set restart-mode graceful-restart/], { advanceMs: CONVERGENCE_MS }, 'FGT-A'),
  fortios('ch20r-pair', 'get system ha status | grep in-sync\nget system ha status | grep Primary', [/Primary {5}: FGT-B/, /in-sync[\s\S]*in-sync/], { forbids: [/out-of-sync/] }, 'FGT-B'),
  ios('ch20r-aide', 'show ip ospf nsf', [/IETF NSF helper support enabled/], {}, REGION),
  host('ch20r-panne-2', 'PC-HA', 'ping -c 60 10.80.0.10 | tail -n 3', [/60 packets transmitted/, /, [0-9](?:\.\d+)?% packet loss/], { advanceMs: CONVERGENCE_MS, powerSwitch: { device: 'FGT-B', to: 'off' } }),
  ios('ch20r-age', 'show ip route ospf | include 192.168', [/192\.168\.10\.0.*00:0[1-9]:/], { powerSwitch: { device: 'FGT-B', to: 'on' } }, REGION),
  fortios('ch20r-final', 'get system ha status | grep in-sync\nget system ha status | grep Primary\nget router info routing-table ospf', [LEARNED, /Primary {5}: FGT-A/, /in-sync[\s\S]*in-sync/], { advanceMs: CONVERGENCE_MS }, 'FGT-A'),
];
