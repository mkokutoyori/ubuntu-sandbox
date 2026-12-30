import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error|parse error|not found))[\s\S]*$/i;
const HEARTBEAT_MS = 20_000;

const commonConfig = (hostname: string): string => [
  'config system global', `set hostname ${hostname}`, 'end',
  'config system interface',
  'edit "port1"', 'set alias "LAN"', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next',
  'edit "port2"', 'set alias "DMZ"', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next', 'end',
  'config firewall policy', 'edit 1', 'set name "LAN-vers-DMZ"', 'set srcintf "port1"', 'set dstintf "port2"', 'set srcaddr "all"', 'set dstaddr "all"',
  'set service "ALL"', 'set action accept', 'set schedule "always"', 'next', 'end',
].join('\n');

const ha = (priority: number): string => [
  'config system ha', 'set group-name "CLUSTER-BRUMEVENT"', 'set mode a-p', 'set password "HAdeBrumevent2026!"', 'set hbdev "port5" 50 "port6" 100',
  'set session-pickup enable', `set priority ${priority}`, 'set override disable', 'set monitor "port1" "port2"', 'end',
  'show system ha',
].join('\n');

export const HA_STEPS: readonly TutorialStep[] = [
  fortios('ch19-config-a', commonConfig('FGT-A'), [ACCEPTED], {}, 'FGT-A'),
  fortios('ch19-config-b', commonConfig('FGT-B'), [ACCEPTED], {}, 'FGT-B'),
  fortios('ch19-ha-a', ha(200), [/set hbdev "port5" 50 "port6" 100/, /set priority 200/], {}, 'FGT-A'),
  fortios('ch19-ha-b', ha(100), [/set priority 100/], {}, 'FGT-B'),
  fortios('ch19-statut', 'get system ha status', [/HA Health Status: OK/, /Primary {5}: FGT-A/, /Secondary {3}: FGT-B/], { advanceMs: HEARTBEAT_MS }, 'FGT-A'),
  fortios('ch19-somme', 'diagnose sys ha checksum cluster', [ACCEPTED], {}, 'FGT-A'),
  host('ch19-ping-cluster', 'PC-HA', 'ping -c 2 192.168.20.10', [/received, 0% packet loss/]),
  fortios('ch19-bascule', 'execute ha failover set 1\ny', [/Caution: This command will trigger an HA failover\./], { advanceMs: HEARTBEAT_MS }, 'FGT-A'),
  fortios('ch19-statut-apres', 'get system ha status', [/Primary {5}: FGT-B/, /EXE_FAIL_OVER flag is set on peer member/], { advanceMs: HEARTBEAT_MS, head: 4, tail: 6, shows: [/is selected as/] }, 'FGT-B'),
  host('ch19-ping-apres', 'PC-HA', 'ping -c 2 192.168.20.10', [/received, 0% packet loss/]),
  fortios('ch19-forcee', 'execute ha failover status', [/^failover status: set$/m], {}, 'FGT-A'),
  fortios('ch19-annulation', 'execute ha failover unset 1\ny\nexecute ha failover status', [/failover status: unset/], { advanceMs: HEARTBEAT_MS }, 'FGT-A'),
  fortios('ch19-retour', 'get system ha status | grep Primary', [/Primary {5}: FGT-A/], { advanceMs: HEARTBEAT_MS }, 'FGT-A'),
];
