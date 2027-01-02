import type { TutorialStep } from '@/labs/tutorial/engine';
import { REPLIES } from '@/labs/tutorial/pingResults';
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
  powershell('ch02-ping-serveur', 'PC-ADMIN', `ping -n 2 ${s.windows}`, [REPLIES(2)]),
  ios('ch02-routeur', 'R-ARPEGE', 'enable\nshow ip interface brief', [
    new RegExp(`^GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/2\\s+${dotted(r.internet)}\\s+YES manual up\\s+up$`, 'm'),
  ]),
  server('ch02-serveur', 'hostname\nipconfig', [/^SRV-ARPEGE$/m, new RegExp(`IPv4 Address[ .]*: ${dotted(s.windows)}$`, 'm'), new RegExp(`Default Gateway[ .]*: ${dotted(r.servers)}$`, 'm')]),
  linux('ch02-sauvegarde', 'SRV-SAUVEGARDE', 'hostname\nip -br address show eth0', [/^srv-sauvegarde$/m, new RegExp(`^eth0\\s+UP\\s+${dotted(s.backup)}/${s.prefix}`, 'm')]),
  attacker('ch02-pirate', `ip -br address show eth0\nping -c 2 ${s.windows}`, [new RegExp(`^eth0\\s+UP\\s+${dotted(i.attacker)}/${i.prefix}`, 'm'), RECEIVED]),
  powershell('ch02-partage', 'PC-ADMIN', `net use Z: \\\\${s.windows}\\Compta /user:marie Compta2020\ndir Z:\\`, [/The command completed successfully\./, /clients\.csv/]),
  powershell('ch02-exo-deux-routes', 'PC-COMPTA', `ping -n 2 ${o.admin}\nping -n 2 ${s.backup}`, [
    new RegExp(`^Reply from ${dotted(o.admin)}: bytes=32 .*TTL=128$`, 'm'), new RegExp(`^Reply from ${dotted(s.backup)}: bytes=32 .*TTL=63$`, 'm'),
  ]),
  powershell('ch02-exo-personne', 'PC-ADMIN', 'ping -n 2 192.168.20.77', [
    new RegExp(`^Reply from ${dotted(r.offices)}: Destination host unreachable\\.$`, 'm'), /Packets: Sent = 2, Received = 2, Lost = 0 \(0% loss\)/,
  ]),
  powershell('ch02-exo-voisin', 'PC-ADMIN', 'ping -n 2 192.168.10.77', [new RegExp(`^Reply from ${dotted(o.admin)}: Destination host unreachable\\.$`, 'm')]),
];

export const PART_ONE_CHAPTER_THREE: readonly TutorialStep[] = [
  server('ch03-ou-suis-je', 'Get-Location', [/^C:\\Users\\Administrator$/m]),
  server('ch03-lister', 'Set-Location C:\\\nGet-ChildItem', [/^d----\s+.+\s+Compta\s*$/m, /^d----\s+.+\s+Windows\s*$/m]),
  server('ch03-contenu', 'Get-Content C:\\Compta\\clients.csv', [/^id;client;solde$/m, /^2;Garage Moteur;8790\.00$/m]),
  server('ch03-aide', 'Get-Command -Noun LocalUser | Select-Object Name', [/^Get-LocalUser\s*$/m, /^New-LocalUser\s*$/m, /^Disable-LocalUser\s*$/m]),
  server('ch03-help', 'Get-Help Get-LocalUser', [/^NAME\n\s+Get-LocalUser$/m, /SYNTAX/]),
  server('ch03-pipeline', 'Get-LocalUser | Where-Object Enabled | Select-Object Name', [/^Administrator\s*$/m, /^stagiaire\s*$/m], { forbids: [/^Guest\s*$/m] }),
  server('ch03-trier', 'Get-LocalUser | Sort-Object Name | Format-Table Name,Enabled', [/^Administrator\s+True\s*$/m, /^marie\s+True\s*$/m]),
  server('ch03-compter', 'Get-Service | Where-Object Status -eq Running | Measure-Object', [/^Count\s*:\s*\d+$/m]),
  server('ch03-variable', '$comptes = Get-LocalUser\n$comptes.Count\n$comptes | ForEach-Object { $_.Name.ToUpper() }', [/^6$/m, /^MARIE$/m, /^STAGIAIRE$/m]),
  server('ch03-details', 'Get-LocalUser -Name marie | Format-List Name,FullName,Description,Enabled,PasswordRequired', [/^Name\s*:\s*marie$/m, /^FullName\s*:\s*Marie Lefort$/m, /^Description\s*:\s*Comptable$/m]),
  server('ch03-export', 'Get-LocalUser | Select-Object Name,Enabled | Export-Csv C:\\comptes.csv -NoTypeInformation\nGet-Content C:\\comptes.csv', [/^"Name","Enabled"$/m, /^"marie","True"$/m]),
  server('ch03-select-string', 'Get-Content C:\\Compta\\clients.csv | Select-String Garage', [/^2;Garage Moteur;8790\.00$/m]),
  server('ch03-cmd', 'ver\nwhoami\nnet user', [/^Microsoft Windows \[Version 10\.0\.\d+\.\d+\]$/m, /^SRV-ARPEGE\\Administrator$/m, /marie/]),
  server('ch03-erreur', 'Stop-Process -Name inexistant', [/^Stop-Process: Cannot find a process with the name "inexistant"\./m]),
  server('ch03-exo-faux', 'Get-LocalUser | Where-Object Enabled -eq "False" | Select-Object Name', [/^marie\s*$/m, /^Administrator\s*$/m], { forbids: [/^Guest\s*$/m] }),
  server('ch03-exo-vrai-faux', 'Get-LocalUser | Where-Object Enabled -eq $false | Select-Object Name', [/^Guest\s*$/m, /^DefaultAccount\s*$/m], { forbids: [/^marie\s*$/m] }),
  server('ch03-exo-rapport', 'Get-LocalUser | Format-Table Name,Enabled | Export-Csv C:\\rapport.csv\nGet-Content C:\\rapport.csv', [/^"ClassId2e4f51ef21dd47e99d3c952918aff9cd",/m], { forbids: [/marie/] }),
  server('ch03-exo-rapport-lisible', 'Get-LocalUser | Select-Object Name,Enabled | Export-Csv C:\\rapport.csv\nGet-Content C:\\rapport.csv\nRemove-Item C:\\rapport.csv', [/^"marie","True"$/m]),
  server('ch03-exo-famille', 'Get-Command -Noun LocalGroup* | Select-Object Name\nGet-Help Get-LocalGroupMember', [/^Get-LocalGroupMember\s*$/m, /^Rename-LocalGroup\s*$/m, /SYNTAX/]),
];

export const PART_ONE_CHAPTER_FOUR: readonly TutorialStep[] = [
  server('ch04-comptes', 'Get-LocalUser | Format-Table Name,Enabled,Description', [/^marie\s+True\s+Comptable\s*$/m, /^stagiaire\s+True\s+Compte oublie\s*$/m, /^Guest\s+False/m]),
  server('ch04-admins', 'Get-LocalGroupMember Administrators | Format-Table Name,PrincipalSource', [/SRV-ARPEGE\\Administrator\s+Local|^Administrator\s+Local/m, /marie\s+Local/, /stagiaire\s+Local/]),
  server('ch04-politique', 'net accounts', [/^Minimum password length:\s+0$/m, /^Lockout threshold:\s+Never$/m, /^Computer role:\s+SERVER$/m]),
  server('ch04-partages', 'Get-SmbShare | Format-Table Name,Path\nGet-SmbShareAccess -Name Compta | Format-Table AccountName,AccessControlType,AccessRight', [/^Compta\s+C:\\Compta\s*$/m, /^Everyone\s+Allow\s+Full\s*$/m]),
  server('ch04-ports', 'Get-NetTCPConnection -State Listen | Where-Object LocalAddress -notlike "*:*" | Sort-Object LocalPort | Format-Table LocalPort,LocalAddress', [/^\s+135 0\.0\.0\.0\s*$/m, /^\s+139 192\.168\.20\.10\s*$/m, /^\s+445 0\.0\.0\.0\s*$/m, /^\s+3389 0\.0\.0\.0\s*$/m, /^\s+49664 0\.0\.0\.0\s*$/m, /^\s+49669 0\.0\.0\.0\s*$/m], { forbids: [/^\s+22 /m] }),
  server('ch04-pare-feu', 'Get-NetFirewallProfile | Format-Table Name,Enabled,DefaultInboundAction,DefaultOutboundAction', [/^Public\s+True\s+Allow\s+Allow\s*$/m]),
  server('ch04-smb', 'Get-SmbServerConfiguration | Select-Object EnableSMB1Protocol,EnableSMB2Protocol,RequireSecuritySignature', [/^\s*False\s+True\s+False\s*$/m]),
  server('ch04-rdp', 'reg query "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server" /v fDenyTSConnections', [/fDenyTSConnections\s+REG_DWORD\s+0x0/]),
  server('ch04-audit', "auditpol /get '/category:Logon/Logoff,Object Access'", [/^\s+Logon\s+Success and Failure$/m, /^\s+Account Lockout\s+Success$/m, /^\s+File System\s+No Auditing$/m], { forbids: [/^Privilege Use$/m] }),
  server('ch04-journal', 'Get-WinEvent -LogName Security -MaxEvents 3 | Format-Table Id,Message', [/^\s*4\d{3}\s+/m]),
];
