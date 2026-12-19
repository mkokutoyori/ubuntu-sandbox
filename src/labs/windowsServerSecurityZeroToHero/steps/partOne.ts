import type { TutorialStep } from '@/labs/tutorial/engine';
import { ADMINISTRATOR_PASSWORD, ARPEGE } from '../plan';
import { attacker, dotted, ios, linux, powershell, server } from './builders';

const { router: r, servers: s, offices: o, internet: i } = ARPEGE;
const RECEIVED = /2 packets transmitted, 2 received, 0% packet loss/;

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  server('avant-propos-invite', 'hostname', [/^SRV-ARPEGE$/m]),

  attacker('ch01-nmap', `nmap ${s.windows}`, [/^135\/tcp\s+open\s+msrpc$/m, /^445\/tcp\s+open\s+microsoft-ds$/m, /^3389\/tcp\s+open\s+ms-wbt-server$/m]),
  attacker('ch01-liste-partages', `smbclient -L //${s.windows} -U marie%Compta2020`, [/^\s+Compta\s+Disk/m, /^\s+C\$\s+Disk\s+Default share/m]),
  attacker('ch01-vol', `smbclient //${s.windows}/Compta -U Administrator%${ADMINISTRATOR_PASSWORD} -c 'get clients.csv /tmp/clients.csv'\ncat /tmp/clients.csv`, [
    /^getting file \\clients\.csv of size 94/m, /^1;Boulangerie Dupain;1250\.40$/m, /^3;Cabinet Lumiere;430\.15$/m,
  ]),

  powershell('ch02-pc-admin', 'PC-ADMIN', 'hostname\nipconfig', [/^PC-ADMIN$/m, new RegExp(`IPv4 Address[ .]*: ${dotted(o.admin)}$`, 'm'), new RegExp(`Default Gateway[ .]*: ${dotted(r.offices)}$`, 'm')]),
  powershell('ch02-ping-serveur', 'PC-ADMIN', `ping -n 2 ${s.windows}`, [/Packets: Sent = 2, Received = 2, Lost = 0 \(0% loss\)/]),
  ios('ch02-routeur', 'R-ARPEGE', 'enable\nshow ip interface brief', [
    new RegExp(`^GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/2\\s+${dotted(r.internet)}\\s+YES manual up\\s+up$`, 'm'),
  ]),
  server('ch02-serveur', 'hostname\nipconfig', [/^SRV-ARPEGE$/m, new RegExp(`IPv4 Address[ .]*: ${dotted(s.windows)}$`, 'm'), new RegExp(`Default Gateway[ .]*: ${dotted(r.servers)}$`, 'm')]),
  linux('ch02-sauvegarde', 'SRV-SAUVEGARDE', 'hostname\nip -br address show eth0', [/^srv-sauvegarde$/m, new RegExp(`^eth0\\s+UP\\s+${dotted(s.backup)}/${s.prefix}`, 'm')]),
  attacker('ch02-pirate', `ip -br address show eth0\nping -c 2 ${s.windows}`, [new RegExp(`^eth0\\s+UP\\s+${dotted(i.attacker)}/${i.prefix}`, 'm'), RECEIVED]),
  powershell('ch02-partage', 'PC-ADMIN', `net use Z: \\\\${s.windows}\\Compta\ndir Z:\\`, [/The command completed successfully\./, /clients\.csv/]),
];
