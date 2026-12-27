import type { TutorialStep } from '@/labs/tutorial/engine';
import { ADMINISTRATOR_PASSWORD, ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { dotted, powershell, server, attackerAs } from './builders';

const { servers: s, offices: o } = ARPEGE;
const TERMINAL_SERVER = 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Terminal Server';
export const MSTSC = `mstsc /v:${s.windows}`;
export const TECHNICIAN_CREDENTIALS = `adm-tech\n${HARDENED_PASSWORDS.technician}`;
export const MARIE_CREDENTIALS = `marie\n${HARDENED_PASSWORDS.marie}`;
const LOGON_TIME = '\\d{1,2}/\\d{1,2}/\\d{4} \\d{1,2}:\\d\\d [AP]M';
const NOT_AUTHORIZED = /^The connection was denied because the user account is not authorized for remote login\.$/m;
const escaped = (text: string): RegExp => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

export const PART_THREE_CHAPTER_ELEVEN: readonly TutorialStep[] = [
  server('ch11-conditions', `Get-Service TermService\nGet-ItemProperty "${TERMINAL_SERVER}" | Format-List fDenyTSConnections\nGet-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP | Format-List Name,Enabled\nnetstat -an | Select-String ":3389"`, [
    /^Running\s+TermService\s+Remote Desktop Services\s*$/m, /^fDenyTSConnections : 0$/m, /^Enabled : True$/m, /TCP\s+0\.0\.0\.0:3389\s+0\.0\.0\.0:0\s+LISTENING/,
  ]),
  server('ch11-rdp-tcp', `Get-ItemProperty "${TERMINAL_SERVER}\\WinStations\\RDP-Tcp" | Format-List fEnableWinStation,PortNumber`, [/^fEnableWinStation : 1$/m, /^PortNumber\s+: 3389$/m]),
  server('ch11-droit', 'secedit /export /cfg C:\\Windows\\Temp\\droits.inf /areas USER_RIGHTS\nSelect-String -Path C:\\Windows\\Temp\\droits.inf -Pattern "RemoteInteractive"\nRemove-Item C:\\Windows\\Temp\\droits.inf', [
    /^The task has completed successfully\.$/m, /SeRemoteInteractiveLogonRight = \*S-1-5-32-544,\*S-1-5-32-555$/m,
  ]),
  powershell('ch11-mstsc', 'PC-ADMIN', MSTSC, [/^Windows Security$/m, /^User name: adm-tech$/m, /^PowerShell 7\.6\.0$/m], {
    typed: TECHNICIAN_CREDENTIALS, forbids: [escaped(HARDENED_PASSWORDS.technician)],
  }),
  powershell('ch11-ou-suis-je', 'PC-ADMIN', 'hostname\nwhoami\nwhoami /groups /fo list', [
    /^SRV-ARPEGE$/m, /^SRV-ARPEGE\\adm-tech$/m, /^Group Name: Mandatory Label\\Medium Mandatory Level\nType: {7}Label\nSID: {8}S-1-16-8192$/m,
    /^Group Name: BUILTIN\\Administrators\nType: {7}Alias\nSID: {8}S-1-5-32-544\nAttributes: Group used for deny only$/m,
    /^Group Name: NT AUTHORITY\\REMOTE INTERACTIVE LOGON\nType: {7}Well-known group\nSID: {8}S-1-5-14$/m,
  ], { forbids: [/CONSOLE LOGON/] }),
  powershell('ch11-qwinsta', 'PC-ADMIN', 'qwinsta', [
    /^ services\s+0\s+Disc$/m, /^ console\s+Administrator\s+1\s+Active$/m, /^>rdp-tcp#0\s+adm-tech\s+2\s+Active\s+rdpwd$/m, /^ rdp-tcp\s+65536\s+Listen$/m,
  ]),
  powershell('ch11-quser', 'PC-ADMIN', 'quser', [
    new RegExp(`^ administrator\\s+console\\s+1\\s+Active\\s+none\\s+${LOGON_TIME}$`, 'm'), new RegExp(`^>adm-tech\\s+rdp-tcp#0\\s+2\\s+Active\\s+\\.\\s+${LOGON_TIME}$`, 'm'),
  ]),
  powershell('ch11-marie-refusee', 'PC-COMPTA', MSTSC, [/^User name: marie$/m, /^Remote Desktop Connection$/m, NOT_AUTHORIZED], { typed: MARIE_CREDENTIALS }),
  server('ch11-marie-4625', "(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message -split \"`n\" | Select-String 'Account Name|Logon Type|Failure Reason|Status:|Source Network Address'", [
    /^Logon Type:\s+10$/m, /Account Name:\s+marie$/m, /Failure Reason:\s+The user has not been granted the requested logon type at this machine\.$/m,
    /^\s+Status:\s+0xC000015B$/m, new RegExp(`Source Network Address:\\s+${dotted(o.accounting)}$`, 'm'),
  ]),
  server('ch11-marie-rdu', 'Add-LocalGroupMember -Group "Remote Desktop Users" -Member marie\nGet-LocalGroupMember "Remote Desktop Users"', [/^User\s+SRV-ARPEGE\\marie\s+Local\s+S-1-5-21-[\d-]+-1006\s*$/m]),
  powershell('ch11-marie-entre', 'PC-COMPTA', MSTSC, [/^User name: marie$/m, /^PowerShell 7\.6\.0$/m], { typed: MARIE_CREDENTIALS }),
  powershell('ch11-marie-jeton', 'PC-COMPTA', 'whoami /groups /fo csv | ConvertFrom-Csv | Format-Table "Group Name",SID', [
    /^BUILTIN\\Remote Desktop Users\s+S-1-5-32-555\s*$/m, /^SRV-ARPEGE\\Comptables\s+S-1-5-21-[\d-]+-1009\s*$/m, /^NT AUTHORITY\\REMOTE INTERACTIVE LOGON\s+S-1-5-14\s*$/m,
  ], { forbids: [/BUILTIN\\Administrators/] }),
  powershell('ch11-marie-tsdiscon', 'PC-COMPTA', 'Set-Location C:\\Compta\ntsdiscon\nhostname', [/^PC-COMPTA$/m]),
  powershell('ch11-session-dormante', 'PC-ADMIN', 'qwinsta', [/^>rdp-tcp#0\s+adm-tech\s+2\s+Active\s+rdpwd$/m, /^ {19}marie\s+3\s+Disc$/m]),
  powershell('ch11-marie-reprend', 'PC-COMPTA', `${MSTSC}\nGet-Location\nqwinsta`, [/^C:\\Compta\s*$/m, /^>rdp-tcp#3\s+marie\s+3\s+Active\s+rdpwd$/m], {
    typed: MARIE_CREDENTIALS, forbids: [/PowerShell 7\.6\.0/],
  }),
  powershell('ch11-marie-oublie', 'PC-COMPTA', 'tsdiscon\nhostname', [/^PC-COMPTA$/m]),
  powershell('ch11-console-protegee', 'PC-ADMIN', 'logoff 1', [/^Could not logoff session ID 1 from session console, Error code 5$/m, /^Error \[5\]: Access is denied\.$/m]),
  server('ch11-admin-logoff', 'quser\nlogoff 3\nquser', [
    /^ marie\s+3\s+Disc\s+/m, /\n USERNAME[^\n]*\n>administrator[^\n]*\n adm-tech[^\n]*$/,
  ]),
  powershell('ch11-tech-logoff', 'PC-ADMIN', 'logoff\nhostname', [/^PC-ADMIN$/m]),
  server('ch11-audit', "Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624,4634,4778,4779} | Where-Object { $_.Message -match 'Logon Type:\\s+10' } | Group-Object Id | Format-Table Name,Count\nauditpol /get /subcategory:\"Other Logon/Logoff Events\"", [
    /^4624\s+3\s*$/m, /^4634\s+2\s*$/m, /^\s+Other Logon\/Logoff Events\s+No Auditing$/m,
  ], { forbids: [/^477[89]\s/m] }),
  server('ch11-exo-panne', `Set-ItemProperty "${TERMINAL_SERVER}" -Name fDenyTSConnections -Value 1\nnetstat -an | Select-String ":3389.*LISTENING" | Measure-Object | Select-Object Count`, [/^\s+0\s*$/m]),
  powershell('ch11-exo-refus', 'PC-ADMIN', MSTSC, [/Remote Desktop/], { typed: TECHNICIAN_CREDENTIALS }),
  server('ch11-exo-reparer', `Get-Service TermService\nGet-NetFirewallRule -Name RemoteDesktop-UserMode-In-TCP | Format-List Name,Enabled\nGet-ItemProperty "${TERMINAL_SERVER}" | Format-List fDenyTSConnections\nSet-ItemProperty "${TERMINAL_SERVER}" -Name fDenyTSConnections -Value 0\nnetstat -an | Select-String ":3389"`, [
    /^fDenyTSConnections : 1$/m, /TCP\s+0\.0\.0\.0:3389\s+0\.0\.0\.0:0\s+LISTENING/,
  ]),
  powershell('ch11-exo-revenu', 'PC-ADMIN', `${MSTSC}\nhostname\nlogoff\nhostname`, [/^SRV-ARPEGE$/m, /^PC-ADMIN$/m], { typed: TECHNICIAN_CREDENTIALS }),
];

const RDP_TCP = `${TERMINAL_SERVER}\\WinStations\\RDP-Tcp`;
const SESSION_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\Terminal Services';
const RDP_RULE = 'RemoteDesktop-UserMode-In-TCP';
const PIRATE = 'user';
const MINUTE = 60_000;
const pirate = (id: string, input: string, expects: readonly RegExp[]): TutorialStep => attackerAs(id, PIRATE, input, expects);
const attempt = (password: string, options: string): string => `xfreerdp /v:${s.windows} /u:adm-tech /p:${password} /cert:ignore ${options}`;

export const PART_THREE_CHAPTER_TWELVE: readonly TutorialStep[] = [
  pirate('ch12-reconnaissance', `nmap -sV -p 3389 ${s.windows}\nnmap -Pn -sV -p 3389 ${s.windows}`, [/^Note: Host seems down\./m, /^3389\/tcp open {2}ms-wbt-server Microsoft Terminal Services$/m, /^Service Info: OS: Windows;/m]),
  server('ch12-changer-port', `Set-ItemProperty "${RDP_TCP}" -Name PortNumber -Value 13389\nGet-NetFirewallRule -Name ${RDP_RULE} | Get-NetFirewallPortFilter | Set-NetFirewallPortFilter -LocalPort 13389\nRestart-Service TermService -Force\nnetstat -an | Select-String "3389.*LISTENING"`, [
    /TCP\s+0\.0\.0\.0:13389\s+0\.0\.0\.0:0\s+LISTENING/,
  ], { forbids: [/0\.0\.0\.0:3389\s/] }),
  pirate('ch12-port-trouve', `nmap -Pn -sV -p 3389,13000-14000 ${s.windows}`, [/^13389\/tcp open\s+ms-wbt-server Microsoft Terminal Services$/m, /^Not shown: 1001 filtered tcp ports/m]),
  server('ch12-port-remis', `Set-ItemProperty "${RDP_TCP}" -Name PortNumber -Value 3389\nGet-NetFirewallRule -Name ${RDP_RULE} | Get-NetFirewallPortFilter | Set-NetFirewallPortFilter -LocalPort 3389\nRestart-Service TermService -Force\nnetstat -an | Select-String "3389.*LISTENING"`, [
    /TCP\s+0\.0\.0\.0:3389\s+0\.0\.0\.0:0\s+LISTENING/,
  ], { forbids: [/13389\s+0/] }),
  server('ch12-nla', `Get-ItemProperty "${RDP_TCP}" | Format-List UserAuthentication,SecurityLayer`, [/^UserAuthentication : 1$/m, /^SecurityLayer\s+: 1$/m]),
  pirate('ch12-sans-nla', attempt('Arpege2020', '/sec:tls'), [/Error: HYBRID_REQUIRED_BY_SERVER$/m, /ERRCONNECT_SECURITY_NEGO_CONNECT_FAILED/]),
  pirate('ch12-un-essai', attempt('Arpege2020', '+auth-only'), [/STATUS_LOGON_FAILURE \[0xC000006D\] from server$/m, /ERRCONNECT_LOGON_FAILURE/]),
  server('ch12-4625', "(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message -split \"`n\" | Select-String 'Account Name|Logon Type|Failure Reason|Workstation Name|Source Network Address|Authentication Package'", [
    /^Logon Type:\s+3$/m, /Account Name:\s+adm-tech$/m, /Workstation Name:\s+pc-pirate$/mi, /Source Network Address:\s+203\.0\.113\.66$/m, /Authentication Package:\s+NTLM$/m,
  ]),
  pirate('ch12-force-brute', `for mdp in 123456 azerty soleil password Arpege2024 ${HARDENED_PASSWORDS.technician}; do ${attempt('$mdp', '+auth-only')} 2>&1 | grep -o 'ERRCONNECT[A-Z_]*' | head -1; done`, [
    /(?:ERRCONNECT_LOGON_FAILURE\n){4}ERRCONNECT_ACCOUNT_LOCKED_OUT\nERRCONNECT_ACCOUNT_LOCKED_OUT/,
  ]),
  server('ch12-verrouille', "net user adm-tech | Select-String \"Account active\"\n(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4740} -MaxEvents 1).Message -split \"`n\" | Select-String 'Account Name|Caller'", [
    /^Account active\s+Locked$/m, /Account Name:\s+adm-tech$/m, /Caller Computer Name:\s+pc-pirate$/mi,
  ]),
  powershell('ch12-technicien-bloque', 'PC-ADMIN', MSTSC, [/^User name: adm-tech$/m, /the user account has been locked because there were too many logon attempts/], { typed: TECHNICIAN_CREDENTIALS }),
  server('ch12-deverrouiller', 'net user adm-tech /active:yes\nnet user adm-tech | Select-String "Account active"', [/^The command completed successfully\.$/m, /^Account active\s+Yes$/m]),
  server('ch12-portee', `Get-NetFirewallRule -DisplayGroup "Remote Desktop" | Format-Table Name,Enabled,Action\nGet-NetFirewallRule -Name ${RDP_RULE} | Get-NetFirewallAddressFilter`, [
    /^RemoteDesktop-UserMode-In-TCP\s+True\s+Allow\s*$/m, /^RemoteAddress : Any$/m,
  ]),
  server('ch12-restreindre', `Get-NetFirewallRule -Name ${RDP_RULE} | Get-NetFirewallAddressFilter | Set-NetFirewallAddressFilter -RemoteAddress 192.168.10.0/24\nGet-NetFirewallRule -Name ${RDP_RULE} | Get-NetFirewallAddressFilter`, [/^RemoteAddress : 192\.168\.10\.0\/24$/m]),
  pirate('ch12-toujours-ouvert', `nmap -Pn -p 3389 ${s.windows}`, [/^3389\/tcp open {2}ms-wbt-server$/m]),
  server('ch12-bloquer', 'New-NetFirewallRule -Name RDP-Hors-Cabinet -DisplayName "Bureau a distance hors du cabinet" -Direction Inbound -Protocol TCP -LocalPort 3389 -RemoteAddress 0.0.0.0-192.168.9.255,192.168.11.0-255.255.255.255 -Action Block | Format-List Name,Enabled,Action', [
    /^Name\s+: RDP-Hors-Cabinet$/m, /^Action\s+: Block$/m,
  ]),
  pirate('ch12-pirate-dehors', `nmap -Pn -p 3389 ${s.windows}\n${attempt('peu-importe', '+auth-only')}`, [/^3389\/tcp filtered ms-wbt-server$/m, /ERRCONNECT_CONNECT_FAILED/]),
  powershell('ch12-technicien-dedans', 'PC-ADMIN', `${MSTSC}\nhostname\nlogoff\nhostname`, [/^SRV-ARPEGE$/m, /^PC-ADMIN$/m], { typed: TECHNICIAN_CREDENTIALS }),
  server('ch12-limites', `New-Item "${SESSION_POLICY}" -Force | Out-Null\nSet-ItemProperty "${SESSION_POLICY}" -Name MaxIdleTime -Value 1800000\nSet-ItemProperty "${SESSION_POLICY}" -Name MaxDisconnectionTime -Value 3600000\nGet-ItemProperty "${SESSION_POLICY}" | Format-List Max*`, [
    /^MaxIdleTime\s+: 1800000$/m, /^MaxDisconnectionTime\s*: 3600000$/m,
  ]),
  powershell('ch12-marie-travaille', 'PC-COMPTA', `${MSTSC}\nhostname`, [/^SRV-ARPEGE$/m], { typed: MARIE_CREDENTIALS }),
  server('ch12-marie-inactive', 'quser', [/^ marie\s+\d+\s+Disc\s+\d+\s/m], { advanceMs: 32 * MINUTE }),
  server('ch12-marie-fermee', 'quser', [/^>administrator\s+console/m], { advanceMs: 61 * MINUTE, forbids: [/marie/] }),
  powershell('ch12-marie-chez-elle', 'PC-COMPTA', 'hostname\nhostname', [/^PC-COMPTA$/m]),
  server('ch12-exo-regle', 'New-NetFirewallRule -Name RDP-Sauf-Compta -DisplayName "Pas de Bureau a distance depuis PC-COMPTA" -Direction Inbound -Protocol TCP -LocalPort 3389 -RemoteAddress 192.168.10.20 -Action Block | Format-List Name,Enabled,Action', [/^Action\s+: Block$/m]),
  powershell('ch12-exo-compta', 'PC-COMPTA', MSTSC, [/Remote Desktop/], { typed: MARIE_CREDENTIALS, forbids: [/^PowerShell 7/m] }),
  powershell('ch12-exo-admin', 'PC-ADMIN', `${MSTSC}\nhostname\nlogoff`, [/^SRV-ARPEGE$/m], { typed: TECHNICIAN_CREDENTIALS }),
  server('ch12-exo-retirer', 'Remove-NetFirewallRule -Name RDP-Sauf-Compta\nGet-NetFirewallRule -DisplayName "*Bureau*distance*" | Format-Table Name,Action', [/^RDP-Hors-Cabinet\s+Block\s*$/m], { forbids: [/RDP-Sauf-Compta/] }),
];

const SSH_DIRECTORY = 'C:\\ProgramData\\ssh';
const ADMINISTRATORS_KEYS = `${SSH_DIRECTORY}\\administrators_authorized_keys`;
const PROFILE = 'C:\\Users\\User';
const SSH_TECHNICIAN = `ssh adm-tech@${s.windows}`;
const KEY_PASSPHRASE = 'Mon-vieux-trousseau-rouille';
const FIRST_CONTACT = `yes\n${HARDENED_PASSWORDS.technician}`;
const SERVICE_FACTS = 'Get-Service sshd | Format-List Name,DisplayName,Status,StartType';
const technicianShell = (id: string, input: string, expects: readonly RegExp[], options: Partial<TutorialStep> = {}): TutorialStep =>
  powershell(id, 'PC-ADMIN', input, expects, options);

export const PART_THREE_CHAPTER_THIRTEEN: readonly TutorialStep[] = [
  server('ch13-capacite', 'Get-WindowsCapability -Online -Name OpenSSH*', [
    /^Name\s+: OpenSSH\.Client~~~~0\.0\.1\.0\nState\s+: Installed$/m, /^Name\s+: OpenSSH\.Server~~~~0\.0\.1\.0\nState\s+: NotPresent$/m,
  ]),
  server('ch13-installer', 'Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0', [/^Online\s+: True$/m, /^RestartNeeded\s*: False$/m]),
  server('ch13-demarrer', `${SERVICE_FACTS}\nStart-Service sshd\nSet-Service -Name sshd -StartupType Automatic\n${SERVICE_FACTS}`, [
    /^Status\s+: Stopped$/m, /^StartType\s+: Manual$/m, /^Status\s+: Running$/m, /^StartType\s+: Automatic$/m,
  ]),
  server('ch13-regle', 'Get-NetFirewallRule -Name *ssh* | Format-List Name,DisplayName,Enabled,Direction,Action\nnetstat -an | Select-String ":22 "', [
    /^Name\s+: OpenSSH-Server-In-TCP$/m, /^Enabled\s+: True$/m, /TCP\s+0\.0\.0\.0:22\s+0\.0\.0\.0:0\s+LISTENING/,
  ]),
  server('ch13-empreinte', `ssh-keygen -lf ${SSH_DIRECTORY}\\ssh_host_ed25519_key.pub`, [/^256 SHA256:\S+ system@SRV-ARPEGE \(ED25519\)$/mi]),
  technicianShell('ch13-premiere-connexion', SSH_TECHNICIAN, [
    /^The authenticity of host '192\.168\.20\.10 \(192\.168\.20\.10\)' can't be established\.$/m, /^ED25519 key fingerprint is SHA256:\S+\.$/m,
    /\(yes\/no\/\[fingerprint\]\)\? yes$/m, /^Microsoft Windows \[Version 10\.0\.20348\.\d+\]$/m,
  ], { typed: FIRST_CONTACT, forbids: [escaped(HARDENED_PASSWORDS.technician)] }),
  technicianShell('ch13-ou-suis-je', 'hostname\nwhoami /groups | findstr /i "Label"\nexit\nhostname', [
    /^SRV-ARPEGE$/m, /Mandatory Label\\High Mandatory Level/, /^Connection to 192\.168\.20\.10 closed\.$/m, /^PC-ADMIN$/m,
  ], { forbids: [/^logout$/m] }),
  technicianShell('ch13-known-hosts', `Get-Content ${PROFILE}\\.ssh\\known_hosts`, [/^192\.168\.20\.10 ssh-ed25519 AAAA/m]),
  technicianShell('ch13-creer-cle', 'ssh-keygen -t ed25519', [/^Your public key has been saved in /m, /^SHA256:\S+ user@PC-ADMIN$/m], {
    typed: `\n${KEY_PASSPHRASE}\n${KEY_PASSPHRASE}`, forbids: [escaped(KEY_PASSPHRASE)],
  }),
  technicianShell('ch13-cle-publique', `Get-ChildItem ${PROFILE}\\.ssh | Format-Table Name,Length\nGet-Content ${PROFILE}\\.ssh\\id_ed25519.pub`, [
    /^id_ed25519\s+\d+\s*$/m, /^id_ed25519\.pub\s+\d+\s*$/m, /^ssh-ed25519 AAAA\S+ user@PC-ADMIN$/m,
  ]),
  technicianShell('ch13-copier-cle', `scp ${PROFILE}\\.ssh\\id_ed25519.pub adm-tech@${s.windows}:C:/Users/adm-tech/cle.pub`, [/^id_ed25519\.pub\s+100%/m], { typed: HARDENED_PASSWORDS.technician }),
  server('ch13-config', `Get-Content ${SSH_DIRECTORY}\\sshd_config | Select-String "^[^#]"`, [
    /^AuthorizedKeysFile\s+\.ssh\/authorized_keys$/m, /^Match Group administrators$/m, /administrators_authorized_keys$/m,
  ]),
  server('ch13-poser-cle', `Copy-Item C:\\Users\\adm-tech\\cle.pub ${ADMINISTRATORS_KEYS}\nRemove-Item C:\\Users\\adm-tech\\cle.pub\nicacls ${ADMINISTRATORS_KEYS}`, [/Users:\(I\)/]),
  server('ch13-reparer-acl', `icacls ${ADMINISTRATORS_KEYS} /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"\nicacls ${ADMINISTRATORS_KEYS}`, [
    /BUILTIN\\Administrators:\(F\)/, /NT AUTHORITY\\SYSTEM:\(F\)/,
  ], { forbids: [/Authenticated Users/] }),
  technicianShell('ch13-entrer-par-cle', `${SSH_TECHNICIAN} hostname`, [/^Enter passphrase for key '/m, /^SRV-ARPEGE$/m], { typed: KEY_PASSPHRASE, forbids: [/'s password:/, escaped(KEY_PASSPHRASE)] }),
  technicianShell('ch13-agent', 'Start-Process pwsh -Verb RunAs\nSet-Service ssh-agent -StartupType Automatic\nStart-Service ssh-agent\nGet-Service ssh-agent | Format-List Name,Status,StartType\nexit', [/^Status\s+: Running$/m, /^StartType : Automatic$/m], { typed: `Administrator\n${ADMINISTRATOR_PASSWORD}`, forbids: [escaped(ADMINISTRATOR_PASSWORD)] }),
  technicianShell('ch13-ssh-add', 'ssh-add', [/^Identity added: /m], { typed: KEY_PASSPHRASE }),
  technicianShell('ch13-sans-rien-taper', `ssh-add -l\n${SSH_TECHNICIAN} hostname`, [/^256 SHA256:\S+ user@PC-ADMIN \(ED25519\)$/m, /^SRV-ARPEGE$/m], { forbids: [/passphrase|password/] }),
  server('ch13-durcir', `Copy-Item ${SSH_DIRECTORY}\\sshd_config ${SSH_DIRECTORY}\\sshd_config.avant\n$config = Get-Content ${SSH_DIRECTORY}\\sshd_config\n$config = $config -replace '^#PasswordAuthentication yes','PasswordAuthentication no'\n$config = $config -replace '^#MaxAuthTries 6',"MaxAuthTries 3\`nAllowGroups administrators"\n$config | Set-Content ${SSH_DIRECTORY}\\sshd_config\nGet-Content ${SSH_DIRECTORY}\\sshd_config | Select-String "^[^#]"`, [
    /^MaxAuthTries 3\nAllowGroups administrators\n/m, /^PasswordAuthentication no$/m,
  ]),
  server('ch13-verifier', 'C:\\Windows\\System32\\OpenSSH\\sshd.exe -t\nRestart-Service sshd\nGet-Service sshd', [/^Running\s+sshd\s+OpenSSH SSH Server/m], { forbids: [/line \d+/] }),
  technicianShell('ch13-toujours-dedans', `${SSH_TECHNICIAN} hostname`, [/^SRV-ARPEGE$/m]),
  pirate('ch13-pirate', `nmap -Pn -sV -p 22 ${s.windows}\nssh -o StrictHostKeyChecking=no adm-tech@${s.windows}\nssh -o StrictHostKeyChecking=no marie@${s.windows}`, [
    /^22\/tcp open\s+ssh\s+OpenSSH for_Windows_8\.6/m, /^adm-tech@192\.168\.20\.10: Permission denied \(publickey\)\.$/m, /^marie@192\.168\.20\.10: Permission denied \(publickey\)\.$/m,
  ]),
  server('ch13-journal', 'Get-WinEvent -LogName OpenSSH/Operational -MaxEvents 30 | Where-Object Message -match "203.0.113.66|Accepted" | Select-Object -First 5 -ExpandProperty Message', [
    /User marie from 203\.0\.113\.66 not allowed because none of user's groups are listed in AllowGroups/, /authenticating user adm-tech 203\.0\.113\.66/, 
  ]),
  server('ch13-bloquer', 'New-NetFirewallRule -Name SSH-Hors-Cabinet -DisplayName "SSH hors du cabinet" -Direction Inbound -Protocol TCP -LocalPort 22 -RemoteAddress 0.0.0.0-192.168.9.255,192.168.11.0-255.255.255.255 -Action Block | Format-List Name,Enabled,Action', [/^Name\s+: SSH-Hors-Cabinet$/m, /^Action\s+: Block$/m]),
  pirate('ch13-pirate-dehors', `nmap -Pn -p 22 ${s.windows}`, [/^22\/tcp filtered ssh$/m]),
  server('ch13-shell', 'New-ItemProperty -Path HKLM:\\SOFTWARE\\OpenSSH -Name DefaultShell -Value C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe -PropertyType String -Force | Out-Null\nGet-ItemProperty HKLM:\\SOFTWARE\\OpenSSH | Format-List DefaultShell', [/^DefaultShell : .*powershell\.exe$/m]),
  technicianShell('ch13-powershell-distant', `${SSH_TECHNICIAN} "Get-Service sshd | Format-List Name,Status"\n${SSH_TECHNICIAN}\nhostname\nexit`, [/^Status : Running$/m, /^PowerShell 7\.6\.0$/m, /^SRV-ARPEGE$/m]),
  server('ch13-exo-faute', `$config = Get-Content ${SSH_DIRECTORY}\\sshd_config\n"PermitEmptyPassword no",$config | Set-Content ${SSH_DIRECTORY}\\sshd_config\nC:\\Windows\\System32\\OpenSSH\\sshd.exe -t\nGet-Service sshd`, [/Bad configuration option: PermitEmptyPassword/, /^Running\s+sshd/m]),
  server('ch13-exo-corriger', `(Get-Content ${SSH_DIRECTORY}\\sshd_config) -replace '^PermitEmptyPassword no','PermitEmptyPasswords no' | Set-Content ${SSH_DIRECTORY}\\sshd_config\nC:\\Windows\\System32\\OpenSSH\\sshd.exe -t\nRestart-Service sshd\nGet-Content ${SSH_DIRECTORY}\\sshd_config | Select-String "^P"`, [
    /^PermitEmptyPasswords no$/m, /^PasswordAuthentication no$/m,
  ], { forbids: [/line \d+/] }),
  technicianShell('ch13-exo-entrer', `${SSH_TECHNICIAN} hostname`, [/^SRV-ARPEGE$/m]),
];

const PROTECTED_ACCOUNTS = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';
const WINRM_LOG = 'Microsoft-Windows-WinRM/Operational';
const ENTER_SERVER = `Enter-PSSession -ComputerName ${s.windows} -Credential adm-tech`;
const OPEN_SERVER_SESSION = `$serveur = New-PSSession -ComputerName ${s.windows} -Credential adm-tech`;
const ELEVATED_OFFICE = `Administrator\n${ADMINISTRATOR_PASSWORD}`;
const EVERYONE_BUT_ADMIN = '0.0.0.0-192.168.10.9,192.168.10.11-255.255.255.255';
const FAILURE = /not recognized|failed with|Access is denied|Cannot /;
const technician: Pick<TutorialStep, 'typed'> = { typed: HARDENED_PASSWORDS.technician };

export const PART_THREE_CHAPTER_FOURTEEN: readonly TutorialStep[] = [
  server('ch14-service', 'Get-Service WinRM | Format-List Name,DisplayName,Status,StartType\nnetstat -an | Select-String ":5985 "', [
    /^DisplayName : Windows Remote Management \(WS-Management\)$/m, /^Status {6}: Running$/m, /^StartType {3}: Automatic$/m, /TCP\s+0\.0\.0\.0:5985\s+0\.0\.0\.0:0\s+LISTENING/,
  ]),
  powershell('ch14-test', 'PC-ADMIN', `Test-WSMan ${s.windows} | Format-List ProductVendor,ProductVersion`, [/^ProductVendor {2}: Microsoft Corporation$/m, /^ProductVersion : OS: 0\.0\.0 SP: 0\.0 Stack: 3\.0$/m]),
  powershell('ch14-premier-refus', 'PC-ADMIN', ENTER_SERVER, [/^Password for user adm-tech:/m, /The WinRM client cannot process the request\./, /TrustedHosts/], technician),
  powershell('ch14-trustedhosts', 'PC-ADMIN', `Start-Process pwsh -Verb RunAs\nStart-Service WinRM\nSet-Item WSMan:\\localhost\\Client\\TrustedHosts -Value "${s.windows},${o.accounting}" -Force\nGet-Item WSMan:\\localhost\\Client\\TrustedHosts\nexit`, [
    new RegExp(`TrustedHosts\\s+${dotted(s.windows)},${dotted(o.accounting)}`),
  ], { typed: ELEVATED_OFFICE, forbids: [FAILURE] }),
  powershell('ch14-second-refus', 'PC-ADMIN', ENTER_SERVER, [/failed with the following error message : Access is denied\./], technician),
  server('ch14-journal-refus', `Get-WinEvent -LogName ${WINRM_LOG} -MaxEvents 2 | Format-Table Id,Message`, [
    /^192 The authorization of the user failed with error 5\s*\n169 User SRV-ARPEGE\\adm-tech authenticated successfully using NTLM authentication/m,
  ]),
  server('ch14-token-filter', `New-ItemProperty -Path ${PROTECTED_ACCOUNTS} -Name LocalAccountTokenFilterPolicy -Value 1 -PropertyType DWord -Force | Format-List LocalAccountTokenFilterPolicy`, [/^LocalAccountTokenFilterPolicy : 1$/m]),
  powershell('ch14-entrer', 'PC-ADMIN', `${ENTER_SERVER}\nhostname\nwhoami /groups | findstr /i "Label"\nexit\nhostname`, [
    /^SRV-ARPEGE$/m, /^Mandatory Label\\High Mandatory Level/m, /^PC-ADMIN$/m,
  ], { ...technician, forbids: [FAILURE] }),
  powershell('ch14-activer-compta', 'PC-COMPTA', 'Start-Process pwsh -Verb RunAs\nEnable-PSRemoting -Force\n(Get-Service WinRM).Status\nexit', [/^WARNING: PowerShell remoting has been enabled only for PowerShell Core/m, /^Running$/m], { typed: ELEVATED_OFFICE, forbids: [FAILURE] }),
  powershell('ch14-session-serveur', 'PC-ADMIN', OPEN_SERVER_SESSION, [/^Password for user adm-tech:/m], { ...technician, forbids: [FAILURE] }),
  powershell('ch14-session-compta', 'PC-ADMIN', `$compta = New-PSSession -ComputerName ${o.accounting} -Credential Administrator\nGet-PSSession`, [
    new RegExp(`WSMan\\s+${dotted(s.windows)}\\s+RemoteMachine\\s+Opened`), new RegExp(`WSMan\\s+${dotted(o.accounting)}\\s+RemoteMachine\\s+Opened`),
  ], { typed: ADMINISTRATOR_PASSWORD, forbids: [FAILURE] }),
  powershell('ch14-invoke', 'PC-ADMIN', 'Invoke-Command -Session $serveur,$compta { hostname }', [/^SRV-ARPEGE$/m, /^PC-COMPTA$/m]),
  powershell('ch14-administrateurs', 'PC-ADMIN', 'Invoke-Command -Session $serveur,$compta { Get-LocalGroupMember Administrators } | Format-Table PSComputerName,Name', [
    new RegExp(`^${dotted(s.windows)}\\s+SRV-ARPEGE\\\\adm-tech\\s*$`, 'm'), new RegExp(`^${dotted(o.accounting)}\\s+PC-COMPTA\\\\Administrator\\s*$`, 'm'),
  ], { forbids: [/marie/] }),
  powershell('ch14-using', 'PC-ADMIN', '$nom = "Spooler"\nInvoke-Command -Session $serveur { $etat = Get-Service $using:nom }\nInvoke-Command -Session $serveur { $etat.Name; $etat.Status }', [/^Spooler$/m, /^(Running|Stopped)$/m], { forbids: [FAILURE] }),
  powershell('ch14-copier', 'PC-ADMIN', 'Copy-Item -FromSession $serveur C:\\Compta\\clients.csv C:\\Users\\User\\clients.csv\nGet-Content C:\\Users\\User\\clients.csv\nRemove-Item C:\\Users\\User\\clients.csv\nRemove-PSSession $serveur,$compta\n(Get-PSSession | Measure-Object).Count', [
    /^id;client;solde$/m, /^0$/m,
  ], { forbids: [FAILURE] }),
  server('ch14-certificat', '$cert = New-SelfSignedCertificate -DnsName SRV-ARPEGE -CertStoreLocation Cert:\\LocalMachine\\My\n$cert\nExport-Certificate -Cert $cert -FilePath C:\\Users\\adm-tech\\winrm.cer', [
    /^[0-9A-F]{40}\s+CN=SRV-ARPEGE\s+Server Authentication$/m, /\d+ winrm\.cer$/m,
  ]),
  server('ch14-https', `New-Item -Path WSMan:\\localhost\\Listener -Transport HTTPS -Address * -CertificateThumbPrint $cert.Thumbprint -Force\nNew-NetFirewallRule -Name WinRM-Sauf-Admin -DisplayName "WinRM sauf PC-ADMIN" -Direction Inbound -Protocol TCP -LocalPort 5985,5986 -RemoteAddress ${EVERYONE_BUT_ADMIN} -Action Block | Format-List Name,Enabled,Action\nnetstat -an | Select-String ":598"`, [
    /Transport=HTTPS, Address=\*/, /^Name\s+: WinRM-Sauf-Admin$/m, /^Action\s+: Block$/m, /0\.0\.0\.0:5986\s+0\.0\.0\.0:0\s+LISTENING/,
  ]),
  powershell('ch14-rapporter-certificat', 'PC-ADMIN', `${OPEN_SERVER_SESSION}\nCopy-Item -FromSession $serveur C:\\Users\\adm-tech\\winrm.cer C:\\Users\\User\\winrm.cer\nRemove-PSSession $serveur\n(Get-Item C:\\Users\\User\\winrm.cer).Name`, [/^winrm\.cer$/m], { ...technician, forbids: [FAILURE] }),
  powershell('ch14-confiance', 'PC-ADMIN', `Start-Process pwsh -Verb RunAs\nImport-Certificate -FilePath C:\\Users\\User\\winrm.cer -CertStoreLocation Cert:\\LocalMachine\\Root\nAdd-Content C:\\Windows\\System32\\drivers\\etc\\hosts "${s.windows} SRV-ARPEGE"\nSet-Item WSMan:\\localhost\\Client\\TrustedHosts -Value "" -Force\nexit`, [
    /^[0-9A-F]{40}\s+CN=SRV-ARPEGE/m,
  ], { typed: ELEVATED_OFFICE, forbids: [FAILURE] }),
  powershell('ch14-entrer-https', 'PC-ADMIN', 'Enter-PSSession -ComputerName SRV-ARPEGE -UseSSL -Credential adm-tech\nhostname\nexit', [
    /^SRV-ARPEGE$/m,
  ], { ...technician, forbids: [FAILURE] }),
  server('ch14-fermer-http', 'winrm delete winrm/config/Listener?Address=*+Transport=HTTP\nwinrm enumerate winrm/config/listener', [/^ {4}Transport = HTTPS$/m, /^ {4}Port = 5986$/m], { forbids: [/Transport = HTTP$/m] }),
  attackerAs('ch14-pirate', 'user', `nmap -Pn -p 5985,5986 ${s.windows}`, [/^5985\/tcp filtered wsman$/m, /^5986\/tcp filtered wsmans$/m]),
  server('ch14-journal', `Get-WinEvent -LogName ${WINRM_LOG} | Where-Object Id -in 91,169 | Select-Object -First 2 | Format-Table TimeCreated,Id,Message -Wrap`, [/ 91 Creating WSMan shell/, /169 User SRV-ARPEGE\\adm-tech authenticated/]),
  powershell('ch14-exo-adresse', 'PC-ADMIN', `Enter-PSSession -ComputerName ${s.windows} -UseSSL -Credential adm-tech`, [/certificate/i], technician),
  powershell('ch14-exo-valise-vide', 'PC-ADMIN', '$serveur = New-PSSession -ComputerName SRV-ARPEGE -UseSSL -Credential adm-tech\n$service = "sshd"\nInvoke-Command -Session $serveur { "Service demande : [$service]" }', [/^Service demande : \[\]$/m], { ...technician }),
  powershell('ch14-exo-valise-pleine', 'PC-ADMIN', 'Invoke-Command -Session $serveur { "Service demande : [$using:service]"; (Get-Service $using:service).Status }\nRemove-PSSession $serveur', [/^Service demande : \[sshd\]$/m, /^Running$/m]),
];
