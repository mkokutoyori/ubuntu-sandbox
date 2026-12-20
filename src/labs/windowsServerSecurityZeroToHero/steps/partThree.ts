import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { dotted, powershell, server } from './builders';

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
    /^Running TermService Remote Desktop Services\s*$/m, /^fDenyTSConnections : 0$/m, /^Enabled : True$/m, /TCP\s+0\.0\.0\.0:3389\s+0\.0\.0\.0:0\s+LISTENING/,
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
  server('ch11-marie-rdu', 'Add-LocalGroupMember -Group "Remote Desktop Users" -Member marie\nGet-LocalGroupMember "Remote Desktop Users"', [/^User\s+marie\s+Local\s+S-1-5-21-[\d-]+-1006\s*$/m]),
  powershell('ch11-marie-entre', 'PC-COMPTA', MSTSC, [/^User name: marie$/m, /^PowerShell 7\.6\.0$/m], { typed: MARIE_CREDENTIALS }),
  powershell('ch11-marie-jeton', 'PC-COMPTA', 'whoami /groups /fo csv | ConvertFrom-Csv | Format-Table "Group Name",SID', [
    /^BUILTIN\\Remote Desktop Users\s+S-1-5-32-555\s*$/m, /^SRV-ARPEGE\\Comptables\s+S-1-5-21-[\d-]+-1009\s*$/m, /^NT AUTHORITY\\REMOTE INTERACTIVE LOGON\s+S-1-5-14\s*$/m,
  ], { forbids: [/BUILTIN\\Administrators/] }),
  powershell('ch11-marie-tsdiscon', 'PC-COMPTA', 'Set-Location C:\\Compta\ntsdiscon\nhostname', [/^PC-COMPTA$/m]),
  powershell('ch11-session-dormante', 'PC-ADMIN', 'qwinsta', [/^>rdp-tcp#0\s+adm-tech\s+2\s+Active\s+rdpwd$/m, /^ {19}marie\s+3\s+Disc$/m]),
  powershell('ch11-marie-reprend', 'PC-COMPTA', `${MSTSC}\nGet-Location\nqwinsta`, [/^C:\\Compta\s*$/m, /^>rdp-tcp#2\s+marie\s+3\s+Active\s+rdpwd$/m], {
    typed: MARIE_CREDENTIALS, forbids: [/PowerShell 7\.6\.0/],
  }),
  powershell('ch11-marie-oublie', 'PC-COMPTA', 'tsdiscon\nhostname', [/^PC-COMPTA$/m]),
  powershell('ch11-console-protegee', 'PC-ADMIN', 'logoff 1', [/^Could not logoff session ID 1 from session console, Error code 5$/m, /^Error \[5\]: Access is denied\.$/m]),
  server('ch11-admin-logoff', 'quser\nlogoff 3\nquser', [
    /^ marie\s+3\s+Disc\s+/m, /\n USERNAME[^\n]*\n>administrator[^\n]*\n adm-tech[^\n]*$/,
  ]),
  powershell('ch11-tech-logoff', 'PC-ADMIN', 'logoff\nhostname', [/^PC-ADMIN$/m]),
  server('ch11-audit', "Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624,4634,4778,4779} | Where-Object { $_.Message -match 'Logon Type:\\s+10' } | Group-Object Id | Format-Table Name,Count\nauditpol /get /subcategory:\"Other Logon/Logoff Events\"", [
    /^4624\s+2\s*$/m, /^4634\s+2\s*$/m, /^\s+Other Logon\/Logoff Events\s+No Auditing$/m,
  ], { forbids: [/^477[89]\s/m] }),
];
