import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE } from '../plan';
import { ios, linux, powershell } from './builders';

const { router: r, offices: o, servers: s } = BRULERIE;
const dotted = (address: string): string => address.replace(/\./g, '\\.');

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  linux('avant-propos-invite', 'SRV-LOGS', 'hostname', [/^srv-logs$/m]),

  linux('ch01-apercu-journal', 'SRV-WEB', 'tail -n 6 /var/log/syslog', [/^\w{3} [ \d]\d \d\d:\d\d:\d\d srv-web \S+: /m], { forbids: [/ SRV-WEB /, /Stopping|Stopped/] }),

  linux('ch02-pc-admin', 'PC-ADMIN', 'hostname\nip -br address', [/^pc-admin$/m, new RegExp(`^eth0\\s+UP\\s+${dotted(o.admin)}/${o.prefix}`, 'm'), /^lo\s+UNKNOWN\s+127\.0\.0\.1\/8/m]),
  linux('ch02-ping-srv-logs', 'PC-ADMIN', 'ping -c 2 srv-logs', [new RegExp(`^PING srv-logs \\(${dotted(s.logs)}\\)`, 'm'), /ttl=63 /, /2 packets transmitted, 2 received, 0% packet loss/]),
  linux('ch02-ping-pc-compta', 'PC-ADMIN', 'ping -c 2 pc-compta', [new RegExp(`^PING pc-compta \\(${dotted(o.compta)}\\)`, 'm'), /ttl=128 /, /2 packets transmitted, 2 received, 0% packet loss/]),
  ios('ch02-routeur', 'R-MIRABELLE', 'enable\nshow ip interface brief', [
    new RegExp(`^GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up$`, 'm'),
    /^GigabitEthernet0\/2\s+unassigned\s+YES unset\s+administratively down down$/m,
  ]),
  powershell('ch02-windows', 'PC-COMPTA', 'hostname\nipconfig', [/^PC-COMPTA$/m, new RegExp(`IPv4 Address[ .]*: ${dotted(o.compta)}$`, 'm'), new RegExp(`Default Gateway[ .]*: ${dotted(r.offices)}$`, 'm')]),
  powershell('ch02-windows-ping', 'PC-COMPTA', 'Test-Connection srv-logs -Count 2', [new RegExp(`^\\s+2 PC-COMPTA\\s+${dotted(s.logs)}\\s+\\d+\\s+32 Success$`, 'm')]),
  linux('ch02-boutique', 'PC-ADMIN', 'curl -s http://srv-web', [/<h1>Brulerie Mirabelle - la boutique en ligne<\/h1>/]),
];
