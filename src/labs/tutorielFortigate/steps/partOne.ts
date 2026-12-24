import type { TutorialStep } from '@/labs/tutorial/engine';
import { fortios, host } from './builders';

const ACCEPTED = /^(?![\s\S]*(?:error|Unknown action|Command fail|Parsing error))[\s\S]*$/i;

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  fortios('avant-propos-invite', 'execute date', [/^current date is: \d{4}-\d{2}-\d{2}$/m]),
  fortios('ch2-statut', 'get system status', [/^Version: FortiGate-VM64-KVM v7\.6\.\d+,build\d+/m, /^Operation Mode: NAT$/m, /^Current HA mode: standalone$/m]),
  fortios('ch2-materiel', 'get hardware status', [/^Model name: FortiGate-VM64-KVM$/m, /^Number of CPUs: 1$/m]),
  host('ch2-ping-avant', 'PC-ADMIN', 'ping -c 2 192.168.10.1', [/Destination Host Unreachable/, /100% packet loss/]),

  fortios('ch3-aide-config', 'config ?', [/^firewall\s+Configure firewall\.$/m, /^system\s+Configure system settings\.$/m, /^router\s+Configure router\.$/m], { head: 8, tail: 3 }),
  fortios('ch3-aide-edit', 'config system interface\nedit ?\nabort', [/^port1\s+Existing entry port1\.$/m, /^wan1\s+Existing entry wan1\.$/m], { head: 5, tail: 4 }),
  fortios('ch3-show-usine', 'show system interface port1', [/^config system interface$/m, /set ip 192\.168\.1\.99 255\.255\.255\.0/]),
  fortios('ch3-get-interface', 'get system interface', [/^== \[ port1 \]$/m, /mode: static\s+ip: 192\.168\.1\.99 255\.255\.255\.0/], { head: 4, tail: 2 }),
  fortios('ch3-hostname', 'config system global\nset hostname FGT-01\nset timezone "Europe/Paris"\nend', [ACCEPTED]),
  fortios('ch3-show-global', 'show system global', [/set hostname "FGT-01"/, /set timezone "?Europe\/Paris"?/]),
  fortios('ch3-show-full', 'show full-configuration system global', [/set hostname "FGT-01"/, /set admin-lockout-threshold 3/, /set admintimeout 5/], { head: 12, tail: 3 }),

  fortios('ch4-interfaces', [
    'config system interface',
    'edit wan1', 'set alias "INTERNET"', 'set mode static', 'set ip 203.0.113.2 255.255.255.252', 'set allowaccess ping', 'next',
    'edit port1', 'set alias "LAN"', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping https ssh', 'next',
    'edit port2', 'set alias "DMZ"', 'set mode static', 'set ip 192.168.20.1 255.255.255.0', 'set allowaccess ping', 'next',
    'end',
  ].join('\n'), [ACCEPTED]),
  fortios('ch4-verifier-wan1', 'show system interface wan1', [/set alias "INTERNET"/, /set ip 203\.0\.113\.2 255\.255\.255\.252/, /set allowaccess ping/]),
  host('ch4-ping-passerelle', 'PC-ADMIN', 'ping -c 2 192.168.10.1', [/2 packets transmitted, 2 received, 0% packet loss/]),
  fortios('ch4-ping-fai', 'execute ping 203.0.113.1', [/5 packets transmitted, 5 packets received, 0% packet loss/], { head: 3, tail: 3 }),
  fortios('ch4-arp', 'get system arp', [/^203\.0\.113\.1\s+\d+\s+[0-9a-f:]{17}\s+wan1$/m]),
  fortios('ch4-route-defaut', 'config router static\nedit 1\nset dst 0.0.0.0 0.0.0.0\nset gateway 203.0.113.1\nset device "wan1"\nnext\nend', [ACCEPTED]),
  fortios('ch4-show-route', 'show router static', [/set gateway 203\.0\.113\.1/, /set device "wan1"/]),
  fortios('ch4-table-routage', 'get router info routing-table all', [/S\*\s+0\.0\.0\.0\/0 \[10\/0\] via 203\.0\.113\.1, wan1/, /C\s+192\.168\.10\.0\/24 is directly connected, port1/, /C\s+203\.0\.113\.0\/30 is directly connected, wan1/], { head: 12, tail: 6 }),
  host('ch4-ping-internet', 'PC-ADMIN', 'ping -c 2 198.51.100.10', [/100% packet loss/]),

  fortios('tp1-interface', [
    'config system interface',
    'edit port3', 'set alias "SALLE"', 'set mode static', 'set ip 192.168.30.1 255.255.255.0', 'set allowaccess ping', 'next',
    'end',
  ].join('\n'), [ACCEPTED]),
  fortios('tp1-verifier-interface', 'show system interface port3', [/set alias "SALLE"/, /set ip 192\.168\.30\.1 255\.255\.255\.0/, /set allowaccess ping$/m]),
  fortios('tp1-route', 'config router static\nedit 2\nset dst 10.50.0.0 255.255.255.0\nset gateway 203.0.113.1\nset device "wan1"\nset comment "Agence de Valmont"\nnext\nend', [ACCEPTED]),
  fortios('tp1-table', 'get router info routing-table static', [/S\*\s+0\.0\.0\.0\/0 \[10\/0\] via 203\.0\.113\.1, wan1/, /S\s+10\.50\.0\.0\/24 \[10\/0\] via 203\.0\.113\.1, wan1/]),
  fortios('tp1-nettoyage', 'config router static\ndelete 2\nend\nshow router static', [/set gateway 203\.0\.113\.1/], { forbids: [/10\.50\.0\.0/] }),
  fortios('tp1-table-apres', 'get router info routing-table static', [/S\*\s+0\.0\.0\.0\/0/], { forbids: [/10\.50\.0\.0/] }),
];
