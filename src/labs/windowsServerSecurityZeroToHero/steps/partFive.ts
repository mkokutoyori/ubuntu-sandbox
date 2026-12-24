import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { dotted, linux, powershell, server, serverAs } from './builders';
import { MSTSC, TECHNICIAN_CREDENTIALS } from './partThree';
import { reach, reached } from './partThreeFirewall';
import { fetchCompta } from './partTwo';

const { servers: s } = ARPEGE;
const SILENT = /^\s*$/;
const FAILURE = /cannot|Exception|not recognized|denied|ERROR/i;
const INVENTORY = 'C:\\Administration';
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
  powershell('ch22-tls-avant', 'PC-ADMIN', `curl.exe -skv --tls-max 1.1 ${WINRM_URL} 2>&1 | ${TLS_VERSION}`, [/SSL connection using TLSv1\.1/]),
  server('ch22-tls', `foreach ($version in "TLS 1.0","TLS 1.1") {\n  $cle = "${SECURITY_PROVIDERS}\\SCHANNEL\\Protocols\\$version\\Server"\n  New-Item $cle -Force | Out-Null\n  Set-ItemProperty $cle -Name Enabled -Value 0 -Type DWord\n  Set-ItemProperty $cle -Name DisabledByDefault -Value 1 -Type DWord\n}\nreg query HKLM\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders\\SCHANNEL\\Protocols /s`, [
    /Protocols\\TLS 1\.0\\Server/, /Protocols\\TLS 1\.1\\Server/, /Enabled\s+REG_DWORD\s+0x0/,
  ], NO_REFUSAL),
  powershell('ch22-tls-apres', 'PC-ADMIN', `curl.exe -skv --tls-max 1.1 ${WINRM_URL} 2>&1 | ${TLS_VERSION}\ncurl.exe -skv ${WINRM_URL} 2>&1 | ${TLS_VERSION}`, [/SSL connection using TLSv1\.3/], { forbids: [/TLSv1\.1/] }),
  server('ch22-lsass', `Get-ItemProperty ${SECURITY_PROVIDERS}\\WDigest | Format-List UseLogonCredential\nSet-ItemProperty ${LSA} -Name RunAsPPL -Value 1 -Type DWord\nshutdown /r /t 0 /d p:4:1 /c "Protection de lsass"`, [/^UseLogonCredential\s+:\s*$/m], NO_REFUSAL),
  server('ch22-lsass-apres', "Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Wininit';Id=12} -MaxEvents 1 | Format-List Id,Message", [/protected process with level: 4/]),
  server('ch22-smb', `Get-ItemProperty ${FILE_SERVER} | Format-List *signature,SMB1\nGet-SmbServerConfiguration | Format-List RequireSecuritySignature,EnableSMB1Protocol`, [/^RequireSecuritySignature : 1$/m, /^RequireSecuritySignature : True$/m, /^EnableSMB1Protocol\s+: False$/m], NO_REFUSAL),
  server('ch22-run', `Copy-Item C:\\Windows\\System32\\notepad.exe ${HELPER}\nSet-ItemProperty ${RUN} -Name Assistant -Value ${HELPER}\nSet-ItemProperty ${RUN_ONCE} -Name Bienvenue -Value 'powershell.exe -Command "whoami >> C:\\Users\\Public\\qui.txt"'`, [SILENT]),
  powershell('ch22-run-technicien', 'PC-ADMIN', `${MSTSC}\nGet-Process assistant -IncludeUserName | Format-List Name,Path,UserName\nGet-Content C:\\Users\\Public\\qui.txt\nlogoff`, [
    /^UserName : SRV-ARPEGE\\adm-tech$/m, /^srv-arpege\\adm-tech$/m,
  ], { typed: TECHNICIAN_CREDENTIALS }),
  serverAs('ch22-run-julien', 'julien', `Set-ItemProperty ${RUN} -Name Velo -Value notepad.exe\nSet-ItemProperty ${USER_RUN} -Name Velo -Value notepad.exe\nRemove-ItemProperty ${USER_RUN} -Name Velo`, [/Requested registry access is not allowed\./]),
  server('ch22-inventaire', `Get-CimInstance Win32_StartupCommand | Format-List Name,Command,Location,User\nGet-ItemProperty ${RUN_ONCE}`, [/^Name\s+: Assistant$/m, /^User\s+: Public$/m], { forbids: [FAILURE, /Bienvenue/] }),
  server('ch22-nettoyer', `Remove-ItemProperty ${RUN} -Name Assistant\nRemove-Item ${HELPER},C:\\Users\\Public\\qui.txt\nAdd-Content ${INVENTORY}\\controle.ps1 '"Demarrage auto        : $((Get-Item ${RUN},${RUN_ONCE}).Property -join '', '')"'\npwsh -File ${INVENTORY}\\controle.ps1`, [
    /^Services modifies\s+:\s*$/m, /^Ports modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m, /^Demarrage auto\s+:\s*$/m,
  ], NO_REFUSAL),
  server('ch22-ranger', `reg export HKLM\\SYSTEM\\CurrentControlSet\\Control\\Lsa ${INVENTORY}\\lsa.reg /y\nreg export HKLM\\SYSTEM\\CurrentControlSet\\Control\\SecurityProviders\\SCHANNEL ${INVENTORY}\\schannel.reg /y\nRemove-Item ${OWN_KEY}\nGet-ChildItem ${INVENTORY}\\*.reg | Format-Table Name`, [/^arpege\.reg\s*$/m, /^lsa\.reg\s*$/m, /^schannel\.reg\s*$/m], NO_REFUSAL),
];
