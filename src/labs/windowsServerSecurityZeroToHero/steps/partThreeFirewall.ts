import type { TutorialStep } from '@/labs/tutorial/engine';
import { REPLIES } from '@/labs/tutorial/pingResults';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { attackerAs, dotted, linux, powershell, server } from './builders';
import { fetchCompta } from './partTwo';
import { ENABLED_RULES, INVENTORY, LISTENING_PORTS, LISTENING_PORTS_SCRIPT } from './baseline';

const { servers: s, offices: o, internet: i } = ARPEGE;
const OFFICES = '192.168.10.0/24';
const DNS_CLIENT_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient';
const FIREWALL_LOG = 'C:\\Windows\\System32\\LogFiles\\Firewall\\pfirewall.log';
const FIREWALL_EVENTS = '"Microsoft-Windows-Windows Firewall With Advanced Security/Firewall"';
const IP_ADAPTERS = 'Get-CimInstance Win32_NetworkAdapterConfiguration -Filter "IPEnabled=TRUE"';
const OWN_RULES = 'Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Where-Object Name -notlike "CoreNet*"';
const RULES_AND_SCOPE = 'Get-NetFirewallRule -Direction Inbound -Enabled True | Where-Object Name -notlike "CoreNet*" | ForEach-Object { [pscustomobject]@{ Regle = $_.Name; Port = ($_ | Get-NetFirewallPortFilter).LocalPort; Pour = ($_ | Get-NetFirewallAddressFilter).RemoteAddress } }';
const PORT_PROXY_KEY = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\PortProxy\\v4tov4\\tcp';
const FAILURE = /cannot|Exception|not recognized|denied/i;

export const reach = (ports: string): string =>
  `${ports} | ForEach-Object { Test-NetConnection ${s.windows} -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded`;
export const reached = (port: number, answered: boolean): RegExp => new RegExp(`^\\s+${port}\\s+${answered ? 'True' : 'False'}\\s*$`, 'm');

export const PART_THREE_CHAPTER_FIFTEEN: readonly TutorialStep[] = [
  server('ch15-netstat', 'netstat -ano', [
    /TCP\s+0\.0\.0\.0:22\s+0\.0\.0\.0:0\s+LISTENING\s+\d+/, new RegExp(`TCP\\s+${dotted(s.windows)}:139\\s`), /TCP\s+\[::\]:445\s/, /UDP\s+0\.0\.0\.0:5355\s/, /UDP\s+0\.0\.0\.0:5353\s/,
  ]),
  server('ch15-programmes', "Get-NetTCPConnection -State Listen | Sort-Object LocalPort,LocalAddress | Format-Table LocalPort,LocalAddress,@{n='Programme';e={(Get-Process -Id $_.OwningProcess).ProcessName}}", [
    /^\s+22 0\.0\.0\.0\s+sshd\s*$/m, /^\s+445 0\.0\.0\.0\s+System\s*$/m, /^\s+3389 0\.0\.0\.0\s+svchost\s*$/m,
    /^\s+49664 0\.0\.0\.0\s+lsass\s*$/m, /^\s+49665 0\.0\.0\.0\s+wininit\s*$/m, /^\s+49668 0\.0\.0\.0\s+spoolsv\s*$/m, /^\s+49669 0\.0\.0\.0\s+services\s*$/m,
  ], { forbids: [FAILURE] }),
  server('ch15-svchost', '$svchost = (Get-NetUDPEndpoint -LocalPort 5355)[0].OwningProcess\ntasklist /svc /fi "PID eq $svchost"', [/^svchost\.exe\s+\d+ .*Dnscache/m]),
  attackerAs('ch15-pirate-tout', 'user', `nmap -Pn -p- ${s.windows}`, [
    /^Not shown: 65526 filtered/m, /^49664\/tcp\s+open\s/m, /^49669\/tcp\s+open\s/m, /^135\/tcp\s+open\s+msrpc$/m, /^139\/tcp\s+open\s+netbios-ssn$/m, /^445\/tcp\s+open\s+microsoft-ds$/m,
  ]),
  server('ch15-nbtstat', 'nbtstat -n | Select-String "SRV-ARPEGE|WORKGROUP"', [/SRV-ARPEGE\s+<20>\s+UNIQUE\s+Registered/]),
  server('ch15-netbios-fermer', `${IP_ADAPTERS} | Invoke-CimMethod -MethodName SetTcpipNetbios -Arguments @{TcpipNetbiosOptions=2}\n${IP_ADAPTERS} | Format-List Description,TcpipNetbiosOptions`, [
    /^\s+0\s*$/m, /^TcpipNetbiosOptions : 2$/m,
  ], { forbids: [FAILURE] }),
  server('ch15-llmnr-fermer', `New-Item "${DNS_CLIENT_POLICY}" -Force | Out-Null\nSet-ItemProperty "${DNS_CLIENT_POLICY}" -Name EnableMulticast -Value 0 -Type DWord\nSet-ItemProperty "${DNS_CLIENT_POLICY}" -Name EnableMDNS -Value 0 -Type DWord\nGet-ItemProperty "${DNS_CLIENT_POLICY}" | Format-List Enable*`, [
    /^EnableMulticast : 0$/m, /^EnableMDNS\s+: 0$/m,
  ], { forbids: [FAILURE] }),
  server('ch15-apres', 'netstat -an | Select-String "LISTENING|UDP"', [/0\.0\.0\.0:445\s/, /UDP\s+0\.0\.0\.0:123\s/], { forbids: [/:139\s/, /:5353\s/, /:5355\s/] }),
  linux('ch15-partage-marche', 'SRV-SAUVEGARDE', fetchCompta('sophie', HARDENED_PASSWORDS.sophie), [/^getting file \\clients\.csv/m]),
  attackerAs('ch15-pirate-apres', 'user', `nmap -Pn ${s.windows}`, [/^135\/tcp\s+open/m, /^445\/tcp\s+open/m], { forbids: [/^139\/tcp/m] }),
  powershell('ch15-exo-compta', 'PC-COMPTA', 'netstat -an | Select-String "LISTENING|UDP"', [/0\.0\.0\.0:5985\s/, /0\.0\.0\.0:445\s/, /0\.0\.0\.0:49664\s/]),
];

export const PART_THREE_CHAPTER_SIXTEEN: readonly TutorialStep[] = [
  server('ch16-profils', 'Get-NetFirewallProfile | Format-Table Name,Enabled,DefaultInboundAction,DefaultOutboundAction\nGet-NetConnectionProfile | Format-List InterfaceAlias,NetworkCategory', [
    /^Public\s+True\s+Allow\s+Allow\s*$/m, /^NetworkCategory : Public$/m,
  ]),
  server('ch16-regles', `(Get-NetFirewallRule -Direction Inbound -Enabled True -Action Allow | Measure-Object).Count\n${OWN_RULES} | Format-Table Name,DisplayName`, [
    /^28$/m, /^FPS-SMB-In-TCP\s/m, /^FPS-ICMP4-ERQ-In\s/m, /^RemoteDesktop-UserMode-In-TCP\s/m, /^WINRM-HTTP-In-TCP-PUBLIC\s/m, /^OpenSSH-Server-In-TCP\s/m,
  ]),
  server('ch16-preparer', `Set-NetFirewallRule -Name OpenSSH-Server-In-TCP -RemoteAddress ${OFFICES}\nNew-NetFirewallRule -Name Arpege-WinRM -DisplayName "Administration depuis PC-ADMIN" -Direction Inbound -Protocol TCP -LocalPort 5986 -RemoteAddress ${o.admin} -Action Allow | Out-Null\nNew-NetFirewallRule -Name Arpege-SMB -DisplayName "Partages pour le cabinet" -Direction Inbound -Protocol TCP -LocalPort 445 -RemoteAddress ${OFFICES},${s.backup} -Action Allow | Out-Null\n${OWN_RULES} | Format-Table Name`, [
    /^Arpege-WinRM\s*$/m, /^Arpege-SMB\s*$/m,
  ], { forbids: [FAILURE] }),
  server('ch16-bloquer', 'Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block\nGet-NetFirewallProfile | Format-Table Name,Enabled,DefaultInboundAction,DefaultOutboundAction', [
    /^Domain\s+True\s+Block\s+Allow\s*$/m, /^Private\s+True\s+Block\s+Allow\s*$/m, /^Public\s+True\s+Block\s+Allow\s*$/m,
  ]),
  attackerAs('ch16-pirate', 'user', `nmap -Pn ${s.windows}`, [/^Not shown: 999 filtered/m, /^445\/tcp\s+open/m], { forbids: [/^135\/tcp/m] }),
  server('ch16-qui-ouvre', "Get-NetFirewallPortFilter | Where-Object LocalPort -eq 445 | Get-NetFirewallRule | Where-Object Direction -eq Inbound | Format-Table Name,DisplayGroup,Enabled", [/^FPS-SMB-In-TCP\s+File and Printer Sharing\s+True/m]),
  server('ch16-partage-etroit', 'Disable-NetFirewallRule -DisplayGroup "File and Printer Sharing"\n' + `${OWN_RULES} | Format-Table Name`, [/^Arpege-SMB\s*$/m], { forbids: [/^FPS-/m, FAILURE] }),
  attackerAs('ch16-pirate-ferme', 'user', `nmap -Pn ${s.windows}`, [/1000 filtered/], { forbids: [/\/tcp\s+open/] }),
  powershell('ch16-admin', 'PC-ADMIN', reach('22,135,445,3389,5986'), [reached(22, true), reached(135, false), reached(445, true), reached(3389, true), reached(5986, true)]),
  powershell('ch16-compta', 'PC-COMPTA', reach('445,3389,5986'), [reached(445, true), reached(3389, true), reached(5986, false)]),
  server('ch16-menage', 'Remove-NetFirewallRule -Name RDP-Hors-Cabinet,SSH-Hors-Cabinet,WinRM-Sauf-Admin\nGet-NetFirewallRule -DisplayGroup "Windows Remote Management" | Disable-NetFirewallRule\n' + RULES_AND_SCOPE, [
    /^RemoteDesktop-UserMode-In-TCP\s+3389\s+192\.168\.10\.0\/24\s*$/m, /^OpenSSH-Server-In-TCP\s+22\s+192\.168\.10\.0\/24\s*$/m, /^Arpege-WinRM\s+5986\s+192\.168\.10\.10\s*$/m, /^Arpege-SMB\s+445\s/m,
  ], { forbids: [/Hors-Cabinet/, /WINRM-HTTP/, FAILURE] }),
  attackerAs('ch16-pirate-encore', 'user', `nmap -Pn -p 22,135,445,3389,5985,5986 ${s.windows}`, [/^22\/tcp\s+filtered/m, /^5986\/tcp\s+filtered/m], { forbids: [/\/tcp\s+(open|closed)/] }),
  powershell('ch16-ping-muet', 'PC-ADMIN', `ping -n 2 ${s.windows}`, [/^Request timed out\.$/m, /\(100% loss\)/]),
  server('ch16-ping-ouvrir', `Get-NetFirewallRule -Name FPS-ICMP4-ERQ-In | Set-NetFirewallRule -Enabled True -RemoteAddress ${OFFICES}\nGet-NetFirewallRule -Name FPS-ICMP4-ERQ-In | Format-List DisplayName,Enabled,Action`, [/^Enabled\s+: True$/m], { forbids: [FAILURE] }),
  powershell('ch16-ping-cabinet', 'PC-ADMIN', `ping -n 2 ${s.windows}`, [REPLIES(2)]),
  attackerAs('ch16-ping-pirate', 'user', `ping -c 2 -W 1 ${s.windows}`, [/100% packet loss/]),
  server('ch16-journal-activer', 'Set-NetFirewallProfile -Profile Domain,Private,Public -LogBlocked True -LogMaxSizeKilobytes 16384\nGet-NetFirewallProfile -Profile Public | Format-List LogFileName,LogAllowed,LogBlocked,LogMaxSizeKilobytes', [
    /^LogBlocked\s+: True$/m, /^LogMaxSizeKilobytes : 16384$/m,
  ]),
  attackerAs('ch16-pirate-frappe', 'user', `nmap -Pn -p 21,22,23,80,445,3389 ${s.windows}\nssh -o ConnectTimeout=5 adm-tech@${s.windows}`, [/^3389\/tcp\s+filtered/m, /^ssh: connect to host 192\.168\.20\.10 port 22: Connection timed out$/m]),
  server('ch16-journal-lire', `Get-Content ${FIREWALL_LOG} -TotalCount 8`, [
    /^#Fields: date time action protocol src-ip dst-ip src-port dst-port/m, new RegExp(`DROP TCP ${dotted(i.attacker)} ${dotted(s.windows)} \\d+ \\d+`),
  ]),
  server('ch16-journal-compter', `Select-String -Path ${FIREWALL_LOG} -Pattern "DROP" | ForEach-Object { $champs = -split $_.Line; [pscustomobject]@{ Source = $champs[4]; Port = $champs[7] } } | Group-Object Source,Port -NoElement`, [
    new RegExp(`${dotted(i.attacker)}, 3389`),
  ], { forbids: [FAILURE] }),
  server('ch16-inventaire', `New-Item -ItemType Directory ${INVENTORY} | Out-Null\nicacls ${INVENTORY} /inheritance:r /grant "Administrators:(OI)(CI)F" /grant "SYSTEM:(OI)(CI)F"\nSet-Content ${LISTENING_PORTS} '${LISTENING_PORTS_SCRIPT}'\n${LISTENING_PORTS} | Set-Content ${INVENTORY}\\ports.txt\n${ENABLED_RULES} | Set-Content ${INVENTORY}\\regles.txt\nGet-Content ${INVENTORY}\\ports.txt\n(Get-Content ${INVENTORY}\\regles.txt).Count`, [
    /^22$/m, /^445$/m, /^5986$/m, /^lsass$/m, /^spoolsv$/m, /^wininit$/m,
  ], { forbids: [/^139$/m, /^49\d{3}$/m, FAILURE] }),
  server('ch16-exo-depannage', 'New-NetFirewallRule -Name Depannage -DisplayName "Depannage du soir" -Direction Inbound -Protocol TCP -LocalPort 3389 -Action Allow | Format-List DisplayName,Enabled', [/^Enabled\s+: True$/m]),
  attackerAs('ch16-exo-pirate', 'user', `nmap -Pn -p 22,445,3389 ${s.windows}`, [/^3389\/tcp\s+open/m]),
  server('ch16-exo-trouver', 'Get-NetFirewallPortFilter | Where-Object LocalPort -eq 3389 | Get-NetFirewallRule | Format-Table Name,Enabled,Action\nGet-NetFirewallRule -Name Depannage | Get-NetFirewallAddressFilter | Format-List RemoteAddress\nRemove-NetFirewallRule -Name Depannage', [/^Depannage\s+True\s+Allow\s*$/m, /^RemoteAddress : Any$/m], { forbids: [FAILURE] }),
  attackerAs('ch16-exo-ferme', 'user', `nmap -Pn -p 22,445,3389 ${s.windows}`, [/^3389\/tcp\s+filtered/m]),
  powershell('ch16-exo-compta', 'PC-COMPTA', `1..3 | ForEach-Object { Test-NetConnection ${s.windows} -Port 5986 -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded`, [reached(5986, false)]),
  server('ch16-exo-journal', `Select-String -Path ${FIREWALL_LOG} -Pattern "DROP" | ForEach-Object { $champs = -split $_.Line; [pscustomobject]@{ Source = $champs[4]; Port = $champs[7] } } | Where-Object Source -like "192.168.*" | Group-Object Source,Port -NoElement`, [new RegExp(`${dotted(o.accounting)}, 5986`)], { forbids: [FAILURE] }),
];

export const PART_THREE_CHAPTER_SEVENTEEN: readonly TutorialStep[] = [
  server('ch17-visite', `netsh interface portproxy add v4tov4 listenport=8445 listenaddress=0.0.0.0 connectport=445 connectaddress=127.0.0.1\nNew-NetFirewallRule -Name MajPilotes -DisplayName "Mise a jour des pilotes" -Direction Inbound -Protocol TCP -LocalPort 8445 -Action Allow | Format-List DisplayName,Enabled`, [/^Enabled\s+: True$/m], { advanceMs: 5_400_000 }),
  server('ch17-comparer-ports', `Compare-Object (Get-Content ${INVENTORY}\\ports.txt) (${LISTENING_PORTS})`, [/^\s+8445 =>\s*$/m]),
  server('ch17-comparer-regles', `Compare-Object (Get-Content ${INVENTORY}\\regles.txt) (${ENABLED_RULES})\nGet-NetFirewallRule -Name MajPilotes | Format-List Name,DisplayName,Enabled,Action\nGet-NetFirewallRule -Name MajPilotes | Get-NetFirewallAddressFilter | Format-List RemoteAddress`, [
    /^MajPilotes\s+=>\s*$/m, /^DisplayName : Mise a jour des pilotes$/m, /^RemoteAddress : Any$/m,
  ]),
  server('ch17-qui-ecoute', '$ecoute = Get-NetTCPConnection -State Listen -LocalPort 8445\ntasklist /svc /fi "PID eq $($ecoute.OwningProcess)"', [/iphlpsvc/]),
  server('ch17-portproxy', `netsh interface portproxy show all\nGet-ItemProperty ${PORT_PROXY_KEY} | Format-List 0.0.0.0*`, [/^0\.0\.0\.0\s+8445\s+127\.0\.0\.1\s+445\s*$/m, /^0\.0\.0\.0\/8445 : 127\.0\.0\.1\/445$/m]),
  attackerAs('ch17-pirate-scan', 'user', `nmap -Pn -p 1-10000 ${s.windows}`, [/^8445\/tcp\s+open/m], { forbids: [/^445\/tcp\s+open/m] }),
  attackerAs('ch17-pirate-vole', 'user', `smbclient -p 8445 //${s.windows}/Compta -U 'sophie%${HARDENED_PASSWORDS.sophie}' -c 'get clients.csv /tmp/butin.csv'\nhead -n 2 /tmp/butin.csv`, [/^getting file \\clients\.csv/m]),
  server('ch17-trace', "(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 1).Message -split \"`n\" | Select-String 'Account Name|Logon Type|Source Network Address'", [/Account Name:\s+sophie$/m, /Source Network Address:\s+127\.0\.0\.1/]),
  server('ch17-evenement', `Get-WinEvent -FilterHashtable @{LogName=${FIREWALL_EVENTS};Id=2004} | Where-Object Message -like "*MajPilotes*" | Format-List TimeCreated,Id,Message`, [/^\s*Rule ID:\s+MajPilotes$/m, /Modifying User:\s+S-1-5-21-[\d-]+-500/]),
  server('ch17-retirer', `netsh interface portproxy delete v4tov4 listenport=8445 listenaddress=0.0.0.0\nRemove-NetFirewallRule -Name MajPilotes\nCompare-Object (Get-Content ${INVENTORY}\\ports.txt) (${LISTENING_PORTS})\nCompare-Object (Get-Content ${INVENTORY}\\regles.txt) (${ENABLED_RULES})\n(${LISTENING_PORTS}) -join ' '`, [/^22 135 445 3389 5986 lsass services spoolsv svchost wininit$/m], { forbids: [/=>/, /<=/, FAILURE] }),
  server('ch17-ping-sauvegarde', `Set-NetFirewallRule -Name FPS-ICMP4-ERQ-In -RemoteAddress ${OFFICES},${s.backup}\nGet-NetFirewallRule -Name FPS-ICMP4-ERQ-In | Get-NetFirewallAddressFilter | Format-List RemoteAddress`, [/192\.168\.20\.20/], { forbids: [FAILURE] }),
  linux('ch17-sauvegarde', 'SRV-SAUVEGARDE', `ping -c 1 ${s.windows}\nnmap -Pn -p 22,135,445,3389,5986 ${s.windows}`, [/ 0% packet loss/, /^445\/tcp\s+open/m, /^22\/tcp\s+filtered/m, /^3389\/tcp\s+filtered/m]),
  powershell('ch17-admin', 'PC-ADMIN', reach('22,135,445,3389,5986'), [reached(22, true), reached(135, false), reached(445, true), reached(3389, true), reached(5986, true)]),
  powershell('ch17-compta', 'PC-COMPTA', reach('22,135,445,3389,5986'), [reached(22, true), reached(135, false), reached(445, true), reached(3389, true), reached(5986, false)]),
  attackerAs('ch17-pirate-fin', 'user', `ping -c 1 -W 1 ${s.windows}\nnmap -Pn -p 1-10000 ${s.windows}`, [/100% packet loss/, /10000 filtered/], { forbids: [/\/tcp\s+open/] }),
];
