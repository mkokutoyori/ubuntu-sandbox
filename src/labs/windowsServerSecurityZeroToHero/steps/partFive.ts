import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { attacker, dotted, ios, linux, powershell, server, serverAs } from './builders';
import { MSTSC, TECHNICIAN_CREDENTIALS } from './partThree';
import { reach, reached } from './partThreeFirewall';
import { fetchCompta } from './partTwo';
import { INVENTORY } from './baseline';

const { servers: s } = ARPEGE;
const SILENT = /^\s*$/;
const FAILURE = /cannot|Exception|not recognized|denied|ERROR/i;
const OWN_KEY = 'HKLM:\\SOFTWARE\\Arpege';
const OWN_KEY_REG = 'HKLM\\SOFTWARE\\Arpege';
const EXPORT_FILE = `${INVENTORY}\\arpege.reg`;
const WINDOWS_KEY = 'SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion';
const RDP_SETTING = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server';
const RDP_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services';
const LSA = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa';
const SECURITY_PROVIDERS = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders';
const FILE_SERVER = 'HKLM:\\SYSTEM\\CurrentControlSet\\Services\\LanmanServer\\Parameters';
const CURRENT_VERSION = 'SOFTWARE\\Microsoft\\Windows\\CurrentVersion';
const RUN = `HKLM:\\${CURRENT_VERSION}\\Run`;
const RUN_ONCE = `HKLM:\\${CURRENT_VERSION}\\RunOnce`;
const USER_RUN = `HKCU:\\${CURRENT_VERSION}\\Run`;
const HELPER = 'C:\\Users\\Public\\assistant.exe';
const RIGHTS = `(Get-Acl ${OWN_KEY}).Access | Format-Table IdentityReference,RegistryRights,AccessControlType,IsInherited`;
const OPEN_RULE = 'New-Object System.Security.AccessControl.RegistryAccessRule("BUILTIN\\Users","FullControl","Allow")';
const NTLM1 = "--option='client ntlmv2 auth=no'";
const LAST_NTLM = `$e = Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624,4625} | Where-Object Message -match 'NtLmSsp' | Select-Object -First 1\n$e.Id\n$e.Message -split "\\n" | Select-String "Account Name|Source Network|Package Name"`;
const WINRM_URL = `https://${s.windows}:5986/wsman`;
const OLD_TLS = '-kvsS --tlsv1.0 --tls-max 1.1 --ciphers "DEFAULT@SECLEVEL=0"';
const TLS_VERSION = 'Select-String "SSL connection|curl:|HTTP/1.1 "';
const NO_REFUSAL = { forbids: [FAILURE] } as const;

export const PART_FIVE_CHAPTER_TWENTY_TWO: readonly TutorialStep[] = [
  server('ch22-ruches', 'Get-PSDrive -PSProvider Registry\nGet-ChildItem HKLM:\\', [/^HKCU\s/m, /^HKLM\s/m, /Hive: HKEY_LOCAL_MACHINE/, /^SAM\s*$/m, /^SOFTWARE\s*$/m, /^SYSTEM\s*$/m], NO_REFUSAL),
  server('ch22-lire', `Get-ItemProperty "HKLM:\\${WINDOWS_KEY}" | Format-List ProductName,CurrentBuild,UBR\nreg query "HKLM\\${WINDOWS_KEY}" /v ProductName`, [
    /^ProductName\s+: Windows Server 2022/m, /ProductName\s+REG_SZ\s+Windows Server 2022/,
  ], NO_REFUSAL),
  server('ch22-creer', `New-Item ${OWN_KEY}\nSet-ItemProperty ${OWN_KEY} -Name Sauvegarde -Value ${s.backup}\nSet-ItemProperty ${OWN_KEY} -Name Heure -Value 2 -Type DWord\nGet-Item ${OWN_KEY}`, [
    /Hive: HKEY_LOCAL_MACHINE\\SOFTWARE/, new RegExp(`Sauvegarde : ${dotted(s.backup)}`), /Heure\s+: 2/,
  ], NO_REFUSAL),
  server('ch22-type', `Set-ItemProperty ${OWN_KEY} -Name Jours -Value "7"\nreg query ${OWN_KEY_REG}\nSet-ItemProperty ${OWN_KEY} -Name Heure -Value "deux heures" -Type DWord\nSet-ItemProperty ${OWN_KEY} -Name Heure -Value "deux heures"\nreg query ${OWN_KEY_REG} /v Heure\nSet-ItemProperty ${OWN_KEY} -Name Heure -Value 2 -Type DWord`, [
    /Heure\s+REG_DWORD\s+0x2$/m, /Jours\s+REG_SZ\s+7$/m, /Cannot convert value "deux heures" to type "System\.UInt32"/, /Heure\s+REG_SZ\s+deux heures$/m,
  ]),
  server('ch22-exporter', `reg export ${OWN_KEY_REG} ${EXPORT_FILE} /y\nGet-Content ${EXPORT_FILE}`, [
    /The operation completed successfully\./, /^Windows Registry Editor Version 5\.00$/m, /^"Heure"=dword:00000002$/m,
  ], NO_REFUSAL),
  server('ch22-importer', `Set-ItemProperty ${OWN_KEY} -Name Heure -Value 14\nSet-ItemProperty ${OWN_KEY} -Name Essai -Value oups\nreg import ${EXPORT_FILE}\nreg query ${OWN_KEY_REG}\nRemove-ItemProperty ${OWN_KEY} -Name Essai`, [
    /Heure\s+REG_DWORD\s+0x2$/m, /Essai\s+REG_SZ\s+oups$/m,
  ], NO_REFUSAL),
  server('ch22-reglage', `(Get-ItemProperty "${RDP_SETTING}").fDenyTSConnections\nSet-ItemProperty "${RDP_POLICY}" -Name fDenyTSConnections -Value 1 -Type DWord\n(Get-ItemProperty "${RDP_SETTING}").fDenyTSConnections`, [/^0$[\s\S]*^0$/m], NO_REFUSAL),
  powershell('ch22-reglage-poste', 'PC-ADMIN', reach('445,3389'), [reached(445, true), reached(3389, false)]),
  server('ch22-strategie', `Get-ChildItem HKLM:\\SOFTWARE\\Policies\\Microsoft -Recurse | Format-Table Name\nGet-ItemProperty "${RDP_POLICY}" | Format-List f*,Max*\nRemove-ItemProperty "${RDP_POLICY}" -Name fDenyTSConnections`, [
    /Policies\\Microsoft\\Windows\\WindowsUpdate/, /^fDenyTSConnections\s+: 1$/m, /^MaxIdleTime\s+: 1800000$/m,
  ], NO_REFUSAL),
  powershell('ch22-strategie-poste', 'PC-ADMIN', reach('3389'), [reached(3389, true)]),
  server('ch22-droits', RIGHTS, [/^BUILTIN\\Administrators\s+FullControl\s+Allow\s+True\s*$/m, /^BUILTIN\\Users\s+ReadKey\s+Allow\s+True\s*$/m], NO_REFUSAL),
  serverAs('ch22-julien', 'julien', `(Get-ItemProperty ${OWN_KEY}).Sauvegarde\nSet-ItemProperty ${OWN_KEY} -Name Sauvegarde -Value 203.0.113.66\nSet-ItemProperty HKCU:\\SOFTWARE -Name Essai -Value 1`, [
    new RegExp(`^${dotted(s.backup)}$`, 'm'), /Requested registry access is not allowed\./,
  ]),
  server('ch22-ouvrir', `$acl = Get-Acl ${OWN_KEY}\n$acl.AddAccessRule((${OPEN_RULE}))\nSet-Acl ${OWN_KEY} $acl`, [SILENT]),
  serverAs('ch22-julien-gagne', 'julien', `Set-ItemProperty ${OWN_KEY} -Name Sauvegarde -Value 203.0.113.66\n(Get-ItemProperty ${OWN_KEY}).Sauvegarde`, [/^203\.0\.113\.66$/m], NO_REFUSAL),
  server('ch22-refermer', `$acl = Get-Acl ${OWN_KEY}\n$acl.RemoveAccessRule((${OPEN_RULE})) | Out-Null\nSet-Acl ${OWN_KEY} $acl\nreg import ${EXPORT_FILE}\n${RIGHTS}`, [
    /^BUILTIN\\Users\s+ReadKey\s+Allow\s+True\s*$/m,
  ], { forbids: [FAILURE, /BUILTIN\\Users\s+FullControl/] }),
  linux('ch22-ntlm1', 'SRV-SAUVEGARDE', `${fetchCompta('sophie', HARDENED_PASSWORDS.sophie)} ${NTLM1}`, [/^WARNING: The "client ntlmv2 auth" option is deprecated$/m, /^getting file \\clients\.csv/m]),
  server('ch22-ntlm1-trace', LAST_NTLM, [/^4624$/m, /Account Name:\s+sophie/, /Package Name \(NTLM only\):\s+NTLM V1/]),
  server('ch22-ntlm2', `Set-ItemProperty ${LSA} -Name LmCompatibilityLevel -Value 5 -Type DWord`, [SILENT]),
  linux('ch22-ntlm2-essai', 'SRV-SAUVEGARDE', `${fetchCompta('sophie', HARDENED_PASSWORDS.sophie)} ${NTLM1}\n${fetchCompta('sophie', HARDENED_PASSWORDS.sophie)}`, [/^session setup failed: NT_STATUS_LOGON_FAILURE$/m, /^getting file \\clients\.csv/m]),
  powershell('ch22-tls-avant', 'PC-ADMIN', `curl.exe ${OLD_TLS} ${WINRM_URL} 2>&1 | ${TLS_VERSION}`, [/SSL connection using TLSv1\.1/]),
  server('ch22-tls', `foreach ($version in "TLS 1.0","TLS 1.1") {\n  $cle = "${SECURITY_PROVIDERS}\\SCHANNEL\\Protocols\\$version\\Server"\n  New-Item $cle -Force | Out-Null\n  Set-ItemProperty $cle -Name Enabled -Value 0 -Type DWord\n  Set-ItemProperty $cle -Name DisabledByDefault -Value 1 -Type DWord\n}\nreg query HKLM\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders\\SCHANNEL\\Protocols /s`, [
    /Protocols\\TLS 1\.0\\Server/, /Protocols\\TLS 1\.1\\Server/, /Enabled\s+REG_DWORD\s+0x0/,
  ], NO_REFUSAL),
  powershell('ch22-tls-apres', 'PC-ADMIN', `curl.exe ${OLD_TLS} ${WINRM_URL} 2>&1 | ${TLS_VERSION}\ncurl.exe -skv ${WINRM_URL} 2>&1 | ${TLS_VERSION}`, [/^curl: \(35\)/m, /SSL connection using TLSv1\.3/], { forbids: [/TLSv1\.1/] }),
  server('ch22-lsass', `(Get-Item ${SECURITY_PROVIDERS}\\WDigest).Property -contains "UseLogonCredential"\nSet-ItemProperty ${LSA} -Name RunAsPPL -Value 1 -Type DWord\nshutdown /r /t 0 /d p:4:1 /c "Protection de lsass"`, [/^False$/m], NO_REFUSAL),
  server('ch22-lsass-apres', "Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Wininit';Id=12} -MaxEvents 1 | Format-List Id,Message", [/protected process with level: 4/]),
  server('ch22-smb', `Get-ItemProperty ${FILE_SERVER} | Format-List *signature,SMB1\nGet-SmbServerConfiguration | Format-List RequireSecuritySignature,EnableSMB1Protocol`, [/^RequireSecuritySignature : 1$/m, /^RequireSecuritySignature : True$/m, /^EnableSMB1Protocol\s+: False$/m], NO_REFUSAL),
  server('ch22-run', `Copy-Item C:\\Windows\\System32\\notepad.exe ${HELPER}\nSet-ItemProperty ${RUN} -Name Assistant -Value ${HELPER}\nSet-ItemProperty ${RUN_ONCE} -Name Bienvenue -Value 'powershell.exe -Command "whoami >> C:\\Users\\Public\\qui.txt"'`, [SILENT]),
  powershell('ch22-run-technicien', 'PC-ADMIN', `${MSTSC}\nGet-Process assistant -IncludeUserName | Format-List Name,Path,UserName\nGet-Content C:\\Users\\Public\\qui.txt\nlogoff`, [
    /^UserName : SRV-ARPEGE\\adm-tech$/m, /^srv-arpege\\adm-tech$/im,
  ], { typed: TECHNICIAN_CREDENTIALS }),
  serverAs('ch22-run-julien', 'julien', `Set-ItemProperty ${RUN} -Name Velo -Value notepad.exe\nSet-ItemProperty ${USER_RUN} -Name Velo -Value notepad.exe\nRemove-ItemProperty ${USER_RUN} -Name Velo`, [/Requested registry access is not allowed\./]),
  server('ch22-inventaire', `Get-CimInstance Win32_StartupCommand | Format-List Name,Command,Location,User\nGet-ItemProperty ${RUN_ONCE}`, [/^Name\s+: Assistant$/m, /^User\s+: Public$/m], { forbids: [FAILURE, /Bienvenue/] }),
  server('ch22-nettoyer', `Remove-ItemProperty ${RUN} -Name Assistant\nRemove-Item ${HELPER},C:\\Users\\Public\\qui.txt\nAdd-Content ${INVENTORY}\\controle.ps1 '"Demarrage auto        : $((Get-Item ${RUN},${RUN_ONCE}).Property -join '', '')"'\npwsh -File ${INVENTORY}\\controle.ps1`, [
    /^Services modifies\s+:\s*$/m, /^Ports modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m, /^Demarrage auto\s+:\s*$/m,
  ], NO_REFUSAL),
  server('ch22-ranger', `reg export HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa ${INVENTORY}\\lsa.reg /y\nreg export HKLM\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders\\SCHANNEL ${INVENTORY}\\schannel.reg /y\nRemove-Item ${OWN_KEY}\nGet-ChildItem ${INVENTORY}\\*.reg | Format-Table Name`, [/^arpege\.reg\s*$/m, /^lsa\.reg\s*$/m, /^schannel\.reg\s*$/m], NO_REFUSAL),
  server('ch22-exo-prediction', `New-Item HKLM:\\SOFTWARE\\Essai | Out-Null\nSet-ItemProperty HKLM:\\SOFTWARE\\Essai -Name Pain -Value 1 -Type DWord\nSet-ItemProperty HKLM:\\SOFTWARE\\Essai -Name Lait -Value 2 -Type DWord\nreg export HKLM\\SOFTWARE\\Essai C:\\essai.reg /y\nSet-ItemProperty HKLM:\\SOFTWARE\\Essai -Name Pain -Value 12 -Type DWord\nRemove-ItemProperty HKLM:\\SOFTWARE\\Essai -Name Lait\nSet-ItemProperty HKLM:\\SOFTWARE\\Essai -Name Biere -Value 6 -Type DWord`, [/The operation completed successfully\./], NO_REFUSAL),
  server('ch22-exo-retour', 'reg import C:\\essai.reg\nreg query HKLM\\SOFTWARE\\Essai\nRemove-Item HKLM:\\SOFTWARE\\Essai\nRemove-Item C:\\essai.reg', [/Pain\s+REG_DWORD\s+0x1$/m, /Lait\s+REG_DWORD\s+0x2$/m, /Biere\s+REG_DWORD\s+0x6$/m], NO_REFUSAL),
  server('ch22-exo-collegue', `Set-ItemProperty "${RDP_POLICY}" -Name MaxIdleTime -Value "30 minutes"\n(Get-ItemProperty "${RDP_POLICY}").MaxIdleTime\nreg query "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services"`, [/MaxIdleTime\s+REG_SZ\s+30 minutes$/m, /MaxDisconnectionTime\s+REG_DWORD/], NO_REFUSAL),
  server('ch22-exo-type', `Set-ItemProperty "${RDP_POLICY}" -Name MaxIdleTime -Value (30 * 60 * 1000) -Type DWord\nreg query "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services"\n(Get-ItemProperty "${RDP_POLICY}").MaxIdleTime`, [/MaxIdleTime\s+REG_DWORD\s+0x1b7740$/m, /^1800000$/m], NO_REFUSAL),
];

export const ROUTER_ENABLE = 'Un-aiguillage-bien-garde-7';
export const ROUTER_TECHNICIAN = 'La-cle-du-local-technique-9';
const { offices: o, internet: { attacker: pirate } } = ARPEGE;
export const router = (id: string, input: string, expects: readonly RegExp[], extra: { forbids?: readonly RegExp[]; typed?: string; advanceMs?: number } = {}): TutorialStep =>
  ios(id, 'R-ARPEGE', input, expects, { ...extra, forbids: [/^% (?!The key|Generating)/m, ...(extra.forbids ?? [])] });
export const configure = (lines: string): string => `configure terminal\n${lines}\nend`;
const OUTSIDE = 'show access-lists DEPUIS-INTERNET';
const OFFICES = 'show access-lists DEPUIS-BUREAUX';
const SERVERS = 'show access-lists DEPUIS-SERVEURS';
const PORT_22 = (target: string): string => `Test-NetConnection ${target} -Port 22 -WarningAction SilentlyContinue | Format-List RemoteAddress,TcpTestSucceeded`;
const ROUTER_SSH = `ssh -o StrictHostKeyChecking=accept-new adm-tech@${ARPEGE.router.offices}`;

export const PART_FIVE_CHAPTER_TWENTY_THREE: readonly TutorialStep[] = [
  attacker('ch23-dehors', `ping -c 1 -W 1 ${o.admin}\nnmap -Pn ${s.backup}\nnmap -Pn ${ARPEGE.router.internet}`, [/ 0% packet loss/, /^22\/tcp\s+open\s+ssh$/m, /^1521\/tcp\s+open\s+oracle-tns$/m, /^23\/tcp\s+open\s+telnet$/m]),
  router('ch23-routeur', 'enable\nshow ip interface brief\nshow running-config | include username|secret|access|line|transport', [/^GigabitEthernet0\/2\s+203\.0\.113\.1/m, /^username dave secret/m]),
  router('ch23-internet', configure('ip access-list extended DEPUIS-INTERNET\nremark Rien n entre sans avoir ete demande\ndeny ip 192.168.0.0 0.0.255.255 any log\npermit tcp any 192.168.0.0 0.0.255.255 established\npermit icmp any 192.168.0.0 0.0.255.255 echo-reply\ndeny ip any any log\nexit\ninterface GigabitEthernet0/2\nip access-group DEPUIS-INTERNET in') + `\n${OUTSIDE}`, [
    /^ {4}10 deny ip 192\.168\.0\.0 0\.0\.255\.255 any log$/m, /^ {4}40 deny ip any any log$/m,
  ]),
  attacker('ch23-pirate', `ping -c 1 -W 1 ${s.windows}\nnmap -Pn -p 22,1521 ${s.backup}\nnmap -Pn -p 22,23,80 ${ARPEGE.router.internet}`, [/Packet filtered/, /^22\/tcp\s+filtered\s+ssh$/m, /^23\/tcp\s+filtered\s+telnet$/m], { advanceMs: 5_000, forbids: [/\/tcp\s+open/] }),
  router('ch23-compteurs', `${OUTSIDE}\nshow logging | include DEPUIS-INTERNET`, [/40 deny ip any any log \(\d+ matches\)/, /%SEC-6-IPACCESSLOGP: list DEPUIS-INTERNET denied tcp 203\.0\.113\.66\(\d+\) -> 192\.168\.20\.20\(22\), 1 packet/]),
  powershell('ch23-sortir', 'PC-ADMIN', PORT_22(pirate), [/^TcpTestSucceeded : True$/m]),
  router('ch23-bureaux', configure(`ip access-list extended DEPUIS-BUREAUX\npermit ip host ${o.admin} 192.168.20.0 0.0.0.255\npermit tcp host ${o.admin} host ${ARPEGE.router.offices} eq 22\ndeny ip any 192.168.20.0 0.0.0.255 log\npermit tcp 192.168.10.0 0.0.0.255 host ${s.windows} eq 445\npermit tcp 192.168.10.0 0.0.0.255 host ${s.windows} eq 3389\npermit tcp 192.168.10.0 0.0.0.255 host ${s.windows} eq 8530\npermit icmp 192.168.10.0 0.0.0.255 host ${s.windows} echo\nexit\ninterface GigabitEthernet0/0\nip access-group DEPUIS-BUREAUX in`), [/%SYS-5-CONFIG_I: Configured from console/]),
  powershell('ch23-compta-coupee', 'PC-COMPTA', reach('445,3389,8530'), [reached(445, false), reached(3389, false), reached(8530, false)]),
  router('ch23-ordre', `${OFFICES}\n${configure('ip access-list extended DEPUIS-BUREAUX\nno 30\n100 deny ip any 192.168.20.0 0.0.0.255 log\n110 permit tcp 192.168.10.0 0.0.0.255 any eq www\n120 permit tcp 192.168.10.0 0.0.0.255 any eq 443')}\n${OFFICES}`, [
    /^ {4}30 deny ip any 192\.168\.20\.0 0\.0\.0\.255 log \(\d+ matches\)$/m, /^ {4}100 deny ip any 192\.168\.20\.0 0\.0\.0\.255 log$/m, /^ {4}110 permit tcp 192\.168\.10\.0 0\.0\.0\.255 any eq www$/m,
  ]),
  powershell('ch23-compta-revient', 'PC-COMPTA', `${reach('445,3389,8530,5986')}\n${PORT_22(s.backup)}`, [reached(445, true), reached(3389, true), reached(8530, true), reached(5986, false), /^TcpTestSucceeded : False$/m]),
  router('ch23-serveurs', configure(`ip access-list extended DEPUIS-SERVEURS\npermit tcp 192.168.20.0 0.0.0.255 192.168.10.0 0.0.0.255 established\npermit icmp 192.168.20.0 0.0.0.255 192.168.10.0 0.0.0.255 echo-reply\npermit tcp host ${s.windows} any eq 443\ndeny ip any any log\nexit\ninterface GigabitEthernet0/1\nip access-group DEPUIS-SERVEURS in`) + `\n${SERVERS}`, [/^ {4}40 deny ip any any log$/m]),
  server('ch23-fuite', `${PORT_22(pirate)}\n${reach('22,445').replace(s.windows, o.admin)}\n${PORT_22(s.backup)}`, [/RemoteAddress\s+: 203\.0\.113\.66\s+TcpTestSucceeded : False/, reached(22, false), reached(445, false), /RemoteAddress\s+: 192\.168\.20\.20\s+TcpTestSucceeded : True/]),
  router('ch23-fuite-vue', 'show logging | include DEPUIS-SERVEURS', [/list DEPUIS-SERVEURS denied tcp 192\.168\.20\.10\(\d+\) -> 203\.0\.113\.66\(22\)/]),
  router('ch23-comptes', configure(`no username alice\nno username bob\nno username carl\nno username dave\nenable secret ${ROUTER_ENABLE}\nusername adm-tech privilege 15 secret ${ROUTER_TECHNICIAN}\nservice password-encryption`) + '\nshow running-config | include username|secret', [/^username adm-tech privilege 15 secret 5 /m], { forbids: [/^username alice/m] }),
  router('ch23-ssh', configure(`ip domain-name arpege.lan\ncrypto key generate rsa modulus 2048\nip ssh version 2\nip ssh server algorithm kex ecdh-sha2-nistp256\nip ssh server algorithm mac hmac-sha2-256 hmac-sha2-512\nip ssh server algorithm hostkey rsa-sha2-512 rsa-sha2-256\nip ssh server algorithm encryption aes256-ctr aes128-ctr\nip access-list standard ADMINISTRATION\npermit host ${o.admin}\ndeny any log\nline vty 0 4\nlogin local\ntransport input ssh\naccess-class ADMINISTRATION in\nexec-timeout 10 0`) + '\nshow ip ssh', [/SSH Enabled - version 2\.0/, /KEX Algorithms:ecdh-sha2-nistp256/]),
  powershell('ch23-ssh-admin', 'PC-ADMIN', `${ROUTER_SSH} "show clock"`, [/^\*?\d\d:\d\d:\d\d\.\d{3} UTC/m], { typed: ROUTER_TECHNICIAN }),
  powershell('ch23-ssh-compta', 'PC-COMPTA', `22,23 | ForEach-Object { Test-NetConnection ${ARPEGE.router.offices} -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded`, [reached(22, false), reached(23, false)]),
  router('ch23-services', configure('no ip http server\nno ip http secure-server\nno ip source-route\ninterface GigabitEthernet0/2\nno cdp enable\nno ip proxy-arp\nno ip unreachables') + '\nshow running-config interface GigabitEthernet0/2\nshow cdp interface | include GigabitEthernet', [/^ no cdp enable$/m, /^ no ip unreachables$/m], { forbids: [/^GigabitEthernet0\/2 is/m] }),
  attacker('ch23-silence', `ping -c 1 -W 1 ${s.windows}\nnc -zv -w 2 ${ARPEGE.router.internet} 22`, [/100% packet loss/, /timed out/], { forbids: [/Packet filtered/] }),
  router('ch23-enregistrer', 'write memory\nshow startup-config | include access-group|access-class', [/\[OK\]/, /ip access-group DEPUIS-INTERNET in/, /access-class ADMINISTRATION in/]),
  powershell('ch23-copie', 'PC-ADMIN', `${ROUTER_SSH} "show running-config" > $HOME\\r-arpege.txt\n(Get-Content $HOME\\r-arpege.txt | Select-String "access-group").Line`, [/ip access-group DEPUIS-SERVEURS in/], { typed: ROUTER_TECHNICIAN }),
  powershell('ch23-bilan-admin', 'PC-ADMIN', `${reach('22,445,3389,5986,8530')}\nping -n 1 ${s.backup}`, [reached(22, true), reached(445, true), reached(3389, true), reached(5986, true), reached(8530, true), /Reply from 192\.168\.20\.20/]),
  powershell('ch23-bilan-technicien', 'PC-ADMIN', `${MSTSC}\nhostname\nlogoff`, [/^SRV-ARPEGE$/m], { typed: TECHNICIAN_CREDENTIALS }),
  server('ch23-bilan-serveur', `Update-MpSignature\npwsh -File ${INVENTORY}\\controle.ps1`, [/^Protection active\s+: True$/m, /^Ports modifies\s+:\s*$/m, /^Demarrage auto\s+:\s*$/m], NO_REFUSAL),
  linux('ch23-bilan-sauvegarde', 'SRV-SAUVEGARDE', fetchCompta('sophie', HARDENED_PASSWORDS.sophie), [/^getting file \\clients\.csv/m]),
  attacker('ch23-bilan-pirate', `nmap -Pn ${s.windows}\nnmap -Pn ${s.backup}\nnmap -Pn ${ARPEGE.router.internet}`, [/1000 filtered/], { forbids: [/\/tcp\s+open/] }),
  router('ch23-exo-trop-tard', configure(`ip access-list extended DEPUIS-BUREAUX\n130 permit tcp host ${o.accounting} host ${s.backup} eq 22`), [/%SYS-5-CONFIG_I: Configured from console/]),
  powershell('ch23-exo-refus', 'PC-COMPTA', PORT_22(s.backup), [/^TcpTestSucceeded : False$/m]),
  router('ch23-exo-lire', OFFICES, [/^ {4}100 deny ip any 192\.168\.20\.0 0\.0\.0\.255 log \(\d+ matches\)$/m, /^ {4}130 permit tcp host 192\.168\.10\.20 host 192\.168\.20\.20 eq 22$/m]),
  router('ch23-exo-avant', configure(`ip access-list extended DEPUIS-BUREAUX\nno 130\n95 permit tcp host ${o.accounting} host ${s.backup} eq 22`), [/%SYS-5-CONFIG_I: Configured from console/]),
  powershell('ch23-exo-passe', 'PC-COMPTA', PORT_22(s.backup), [/^TcpTestSucceeded : True$/m]),
  router('ch23-exo-retirer', configure('ip access-list extended DEPUIS-BUREAUX\nno 95') + `\n${OFFICES}`, [/^ {4}100 deny ip any/m], { forbids: [/eq 22$.*host 192\.168\.20\.20/m, /^ {4}(95|130) /m] }),
  powershell('ch23-exo-compta', 'PC-COMPTA', reach('5986'), [reached(5986, false)]),
  powershell('ch23-exo-admin', 'PC-ADMIN', reach('135'), [reached(135, false)]),
  router('ch23-exo-routeur', 'show logging | include 5986|\\(135\\)', [/192\.168\.10\.20\(\d+\) -> 192\.168\.20\.10\(5986\)/], { forbids: [/\(135\),/] }),
  server('ch23-exo-serveur', 'Select-String -Path C:\\Windows\\System32\\LogFiles\\Firewall\\pfirewall.log -Pattern "192.168.10.10 192.168.20.10 \\d+ 135 " | Select-Object -Last 1 -ExpandProperty Line', [/DROP TCP 192\.168\.10\.10 192\.168\.20\.10 \d+ 135 /], NO_REFUSAL),
];
