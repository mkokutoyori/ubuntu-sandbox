import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host, ios } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error|Invalid input))[\s\S]*$/i;
const CONVERGENCE_MS = 60_000;

export const OSPF_STEPS: readonly TutorialStep[] = [
  ios('ch17-isp-ospf', [
    'enable', 'configure terminal', 'router ospf 1', 'router-id 10.255.255.254',
    'network 203.0.113.0 0.0.0.3 area 0', 'default-information originate always', 'end',
  ].join('\n'), [ACCEPTED]),
  fortios('ch17-fgt-ospf', [
    'config system interface', 'edit "lo-ospf"', 'set vdom "root"', 'set type loopback', 'set ip 10.255.255.1 255.255.255.255', 'next', 'end',
    'config router ospf', 'set router-id 10.255.255.1',
    'config area', 'edit 0.0.0.0', 'next', 'end',
    'config network',
    'edit 1', 'set prefix 203.0.113.0 255.255.255.252', 'set area 0.0.0.0', 'next',
    'edit 2', 'set prefix 192.168.10.0 255.255.255.0', 'set area 0.0.0.0', 'next',
    'edit 3', 'set prefix 192.168.20.0 255.255.255.0', 'set area 0.0.0.0', 'next', 'end',
    'set passive-interface "port1" "port2"', 'end',
    'show router ospf',
  ].join('\n'), [/set router-id 10\.255\.255\.1/, /set passive-interface "port1" "port2"/], { advanceMs: CONVERGENCE_MS }),
  fortios('ch17-voisin', 'get router info ospf neighbor', [/10\.255\.255\.254/, /Full/, /wan1/], { advanceMs: CONVERGENCE_MS }),
  ios('ch17-voisin-isp', 'show ip ospf neighbor', [/203\.0\.113\.2/, /FULL/i]),
  ios('ch17-routes-isp', 'show ip route ospf', [/192\.168\.10\.0/]),
  fortios('ch17-supprimer-statique', 'config router static\ndelete 1\nend\nget router info routing-table all', [/O\*E2\s+0\.0\.0\.0\/0/], { head: 9, tail: 8 }),
  fortios('ch17-routes-ospf', 'get router info routing-table ospf', [/O\*E2\s+0\.0\.0\.0\/0/]),
  host('ch17-ping-internet', 'PC-ADMIN', 'ping -c 2 198.51.100.10', [/received, 0% packet loss/]),
];
