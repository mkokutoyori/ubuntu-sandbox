import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { attacker, dotted, linux, powershell, server, serverAs } from './builders';

const { servers: s, internet: i } = ARPEGE;
const MACHINE_SID = 'S-1-5-21-3623811015-3361044348-30300820';
const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;
const memberRow = (name: string, rid: number): RegExp => new RegExp(`^User\\s+SRV-ARPEGE\\\\${name}\\s+Local\\s+${MACHINE_SID}-${rid}\\s*$`, 'm');
const SECEDIT_DONE = /^The task has completed successfully\.$/m;

export const PART_TWO_CHAPTER_FIVE: readonly TutorialStep[] = [
  server('ch05-sid', 'Get-LocalUser | Format-Table Name,Enabled,SID', [
    new RegExp(`^Administrator\\s+True\\s+${MACHINE_SID}-500\\s*$`, 'm'),
    new RegExp(`^Guest\\s+False\\s+${MACHINE_SID}-501\\s*$`, 'm'),
    new RegExp(`^marie\\s+True\\s+${MACHINE_SID}-1006\\s*$`, 'm'),
  ]),
  server('ch05-net-user', 'net user marie', [/^Full Name\s+Marie Lefort$/m, /^Account active\s+Yes$/m, /^Local Group Memberships\s+\*Administrators\s+\*Users$/m]),
  server('ch05-groupes', 'Get-LocalGroup | Format-Table Name,SID', [/^Administrators\s+S-1-5-32-544\s*$/m, /^Remote Desktop Users\s+S-1-5-32-555\s*$/m]),
  server('ch05-membres-admins', 'Get-LocalGroupMember Administrators', [memberRow('Administrator', 500), memberRow('marie', 1006), memberRow('stagiaire', 1008)]),
  server('ch05-desactiver', 'Disable-LocalUser -Name stagiaire\nGet-LocalUser -Name stagiaire', [/^stagiaire\s+False\s+Compte oublie\s*$/m]),
  server('ch05-supprimer', 'Remove-LocalUser -Name stagiaire\nnet user stagiaire', [/^The user name could not be found\.$/m, /NET HELPMSG 2221/]),
  server('ch05-retirer-admin', 'Remove-LocalGroupMember -Group Administrators -Member marie\nGet-LocalGroupMember Administrators', [memberRow('Administrator', 500)], { forbids: [/marie/] }),
  server('ch05-groupe-compta', 'New-LocalGroup -Name Comptables -Description "Personnel de la comptabilite"\nAdd-LocalGroupMember -Group Comptables -Member marie,paul\nGet-LocalGroupMember Comptables', [
    /^Comptables\s+Personnel de la comptabilite\s*$/m, memberRow('marie', 1006), memberRow('paul', 1007),
  ]),
  server('ch05-compte-admin', `New-LocalUser -Name adm-tech -FullName "Technicien du cabinet" -Description "Compte d'administration nominatif" -Password ${secure(HARDENED_PASSWORDS.technician)}\nAdd-LocalGroupMember -Group Administrators -Member adm-tech`, [
    /^adm-tech\s+True\s+Compte d'administration nominatif\s*$/m,
  ]),
  server('ch05-bilan', 'Get-LocalGroupMember Administrators | Format-Table Name\nnet user paul', [/^SRV-ARPEGE\\adm-tech\s*$/m, /^Local Group Memberships\s+\*Users\s+\*Comptables$/m], { forbids: [/stagiaire/] }),

  server('ch05-exo-jardinier', 'Rename-LocalUser -Name Administrator -NewName jardinier\nGet-LocalUser | Where-Object SID -like "*-500" | Select-Object Name,SID\nRename-LocalUser -Name jardinier -NewName Administrator\nGet-LocalUser | Format-Table Name,Enabled', [
    new RegExp(`^jardinier\\s+${MACHINE_SID}-500\\s*$`, 'm'), /^Administrator\s+True\s*$/m,
  ]),
  server('ch05-exo-revenant', 'New-LocalGroup -Name Essais | Out-Null\n(Get-LocalGroup -Name Essais).SID.Value\nRemove-LocalGroup -Name Essais\nNew-LocalGroup -Name Essais | Out-Null\n(Get-LocalGroup -Name Essais).SID.Value\nRemove-LocalGroup -Name Essais', [
    new RegExp(`${MACHINE_SID}-(\\d+)[\\s\\S]*${MACHINE_SID}-(?!\\1\\b)\\d+`),
  ]),
];

export const PART_TWO_CHAPTER_SIX: readonly TutorialStep[] = [
  attacker('ch06-essais', `for mdp in 123456 password azerty soleil; do smbclient -L //${s.windows} -U paul%$mdp >/dev/null 2>&1 && echo "Trouve : paul / $mdp"; done`, [/^Trouve : paul \/ azerty$/m]),
  server('ch06-politique-avant', 'net accounts', [/^Maximum password age \(days\):\s+42$/m, /^Minimum password length:\s+0$/m, /^Lockout threshold:\s+Never$/m]),
  server('ch06-secedit-export', 'secedit /export /cfg C:\\Windows\\Temp\\avant.inf /areas SECURITYPOLICY\nGet-Content C:\\Windows\\Temp\\avant.inf', [
    SECEDIT_DONE, /^\[System Access\]$/m, /^PasswordComplexity = 0$/m, /^NewAdministratorName = "Administrator"$/m,
  ]),
  server('ch06-politique', 'net accounts /minpwlen:12 /uniquepw:24 /maxpwage:365 /lockoutthreshold:5 /lockoutduration:15 /lockoutwindow:15\nnet accounts', [
    /^Minimum password length:\s+12$/m, /^Length of password history maintained:\s+24$/m, /^Lockout threshold:\s+5$/m, /^Lockout duration \(minutes\):\s+15$/m,
  ]),
  server('ch06-complexite', `Set-Content -Path C:\\Windows\\Temp\\complexite.inf -Value '[Unicode]','Unicode=yes','[System Access]','PasswordComplexity = 1','[Version]','signature="$CHICAGO$"','Revision=1'
secedit /configure /db C:\\Windows\\Temp\\complexite.sdb /cfg C:\\Windows\\Temp\\complexite.inf /areas SECURITYPOLICY
secedit /export /cfg C:\\Windows\\Temp\\apres.inf /areas SECURITYPOLICY
Select-String -Path C:\\Windows\\Temp\\apres.inf -Pattern Complexity`, [SECEDIT_DONE, /PasswordComplexity = 1$/m]),
  server('ch06-refus', `Set-LocalUser -Name paul -Password ${secure('Azerty2024')}\nnet user paul Paul-Garnier-2024!\nnet user paul ${HARDENED_PASSWORDS.paul}`, [
    /^Set-LocalUser: Unable to update the password\. The value provided for the new password does not meet the length, complexity, or history requirements of the domain\.$/m,
    /^The password does not meet the password policy requirements\./m, /NET HELPMSG 2245/, /^The command completed successfully\.$/m,
  ]),
  server('ch06-changer', `Set-LocalUser -Name marie -Password ${secure(HARDENED_PASSWORDS.marie)}\nSet-LocalUser -Name Administrator -Password ${secure(HARDENED_PASSWORDS.administrator)}\nGet-LocalUser -Name Administrator,marie,paul | Format-Table Name,PasswordLastSet`, [
    /^marie\s+\S+/m, /^Administrator\s+\S+/m,
  ]),
  attacker('ch06-verrouillage', `for mdp in 123456 password azerty soleil Compta2020 '${HARDENED_PASSWORDS.marie}'; do smbclient -L //${s.windows} -U "marie%$mdp" 2>&1 | head -1; done`, [
    /^session setup failed: NT_STATUS_LOGON_FAILURE$/m, /^session setup failed: NT_STATUS_ACCOUNT_LOCKED_OUT$/m,
  ]),
  server('ch06-verrouille', `net user marie | Select-String "Account active"
Get-WinEvent -FilterHashtable @{LogName='Security';Id=4740} -MaxEvents 1 | Format-List Id,Message
Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1 | Format-List Message`, [
    /^Account active\s+Locked$/m, /^Id\s+: 4740$/m, /^Message : A user account was locked out\.$/m, new RegExp(`Source Network Address:\\s+${dotted(i.attacker)}`),
  ]),
  server('ch06-deverrouille', 'net user marie | Select-String "Account active"', [/^Account active\s+Yes$/m], { advanceMs: 16 * 60_000 }),

  server('ch06-exo-candidats', [
    ...['Soleil-2024', 'garnier-au-balcon-7', 'vive-les-vacances', '12345678901234', 'Trois-velos-dans-la-cour'].map((word) => `net user cobaye ${word} /add /fullname:"Paul Garnier"`),
    'net user cobaye /delete',
  ].join('\n'), [/(?:^The password does not meet the password policy requirements\.[\s\S]*?){4}(?:^The command completed successfully\.\s*?){2}/m]),
  linux('ch06-exo-marie-bloquee', 'SRV-SAUVEGARDE', `for essai in 1 2 3 4 5 6; do smbclient //${s.windows}/Compta -U 'marie%Compta2020' -c ls; done`, [
    /^session setup failed: NT_STATUS_LOGON_FAILURE$/m, /^session setup failed: NT_STATUS_ACCOUNT_LOCKED_OUT$/m,
  ]),
  server('ch06-exo-enquete', 'net user marie | Select-String "Account active"\n(Get-WinEvent -FilterHashtable @{LogName=\'Security\';Id=4625} -MaxEvents 1).Message | Select-String "Source Network Address:.*" | ForEach-Object { $_.Matches.Value }\nnet user marie /active:yes\nnet user marie | Select-String "Account active"', [
    /^Account active\s+Locked$/m, new RegExp(`Source Network Address:\\s+${dotted(s.backup)}`), /^Account active\s+Yes$/m,
  ]),
];

const PROTECT_COMPTA = 'icacls C:\\Compta /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Comptables:(OI)(CI)M"';
export const fetchCompta = (account: string, password: string): string =>
  `smbclient //${s.windows}/Compta -U '${account}%${password}' -c 'get clients.csv /tmp/clients.csv'`;

export const PART_TWO_CHAPTER_SEVEN: readonly TutorialStep[] = [
  server('ch07-julien', `New-LocalUser -Name julien -FullName "Julien Mercier" -Description "Commercial" -Password ${secure(HARDENED_PASSWORDS.julien)}\nAdd-LocalGroupMember -Group Users -Member julien\nnet user julien | Select-String "Local Group"`, [
    /^julien\s+True\s+Commercial\s*$/m, /^Local Group Memberships\s+\*Users$/m,
  ]),
  server('ch07-racine', 'icacls C:\\', [
    /^C:\\ BUILTIN\\Administrators:\(OI\)\(CI\)\(F\)$/m, /^\s+BUILTIN\\Users:\(OI\)\(CI\)\(RX\)$/m,
    /^\s+NT AUTHORITY\\Authenticated Users:\(OI\)\(CI\)\(IO\)\(M\)$/m, /^\s+NT AUTHORITY\\Authenticated Users:\(AD\)$/m,
  ]),
  server('ch07-compta', 'icacls C:\\Compta', [
    /^C:\\Compta BUILTIN\\Administrators:\(I\)\(OI\)\(CI\)\(F\)$/m, /^\s+NT AUTHORITY\\Authenticated Users:\(I\)\(M\)$/m,
    /^\s+NT AUTHORITY\\Authenticated Users:\(I\)\(OI\)\(CI\)\(IO\)\(M\)$/m,
  ]),
  server('ch07-fichier', 'icacls C:\\Compta\\clients.csv', [/^C:\\Compta\\clients\.csv BUILTIN\\Administrators:\(I\)\(F\)$/m, /^\s+BUILTIN\\Users:\(I\)\(RX\)$/m]),
  linux('ch07-julien-lit', 'SRV-SAUVEGARDE', `${fetchCompta('julien', HARDENED_PASSWORDS.julien)}\ncat /tmp/clients.csv`, [/^getting file \\clients\.csv/m, /^2;Garage Moteur;8790\.00$/m]),
  server('ch07-get-acl', '(Get-Acl C:\\Compta).Access | Format-Table IdentityReference,FileSystemRights,AccessControlType,IsInherited', [
    /^BUILTIN\\Users\s+ReadAndExecute, Synchronize\s+Allow\s+True\s*$/m, /^NT AUTHORITY\\Authenticated Users\s+-536805376\s+Allow\s+True\s*$/m,
  ]),
  server('ch07-proteger', PROTECT_COMPTA, [/^processed file: C:\\Compta$/m, /^Successfully processed 1 files; Failed processing 0 files$/m]),
  server('ch07-verifier', 'icacls C:\\Compta\nicacls C:\\Compta\\clients.csv', [
    /^C:\\Compta BUILTIN\\Administrators:\(OI\)\(CI\)\(F\)$/m, /^\s+SRV-ARPEGE\\Comptables:\(OI\)\(CI\)\(M\)$/m, /^\s+SRV-ARPEGE\\Comptables:\(I\)\(M\)$/m,
  ], { forbids: [/Users:/] }),
  linux('ch07-julien-refuse', 'SRV-SAUVEGARDE', `rm -f /tmp/clients.csv\n${fetchCompta('julien', HARDENED_PASSWORDS.julien)}`, [/NT_STATUS_ACCESS_DENIED/]),
  linux('ch07-marie-lit', 'SRV-SAUVEGARDE', fetchCompta('marie', HARDENED_PASSWORDS.marie), [/^getting file \\clients\.csv/m]),
  server('ch07-nouveau-fichier', 'Set-Content C:\\Compta\\factures-2024.csv "id;montant"\nicacls C:\\Compta\\factures-2024.csv', [
    /^C:\\Compta\\factures-2024\.csv BUILTIN\\Administrators:\(I\)\(F\)$/m, /^\s+SRV-ARPEGE\\Comptables:\(I\)\(M\)$/m,
  ], { forbids: [/Users:/] }),

  server('ch07-exo-modeles', 'New-Item -ItemType Directory -Path C:\\Modeles | Out-Null\nicacls C:\\Modeles', [/^\s+NT AUTHORITY\\Authenticated Users:\(I\)\(M\)$/m]),
  server('ch07-exo-lecture', 'icacls C:\\Modeles /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Users:(OI)(CI)RX"\nicacls C:\\Modeles', [/^\s+BUILTIN\\Users:\(OI\)\(CI\)\(RX\)$/m], { forbids: [/Authenticated/] }),
  server('ch07-exo-collegue', 'icacls C:\\Modeles /grant "Comptables:(OI)(CI)M"\nicacls C:\\Modeles /grant "Comptables:(OI)(CI)RX"\nicacls C:\\Modeles', [/^\s+SRV-ARPEGE\\Comptables:\(OI\)\(CI\)\(M\)$/m]),
  server('ch07-exo-remplacer', 'icacls C:\\Modeles /grant:r "Comptables:(OI)(CI)RX"\nicacls C:\\Modeles\nRemove-Item C:\\Modeles', [/^\s+SRV-ARPEGE\\Comptables:\(OI\)\(CI\)\(RX\)$/m], { forbids: [/Comptables:\(OI\)\(CI\)\(M\)/] }),
];

const COMPTA_CLIENT = ARPEGE.offices.accounting;
const mapCompta = `net use Z: \\\\${s.windows}\\Compta /user:marie ${HARDENED_PASSWORDS.marie}`;

export const PART_TWO_CHAPTER_EIGHT: readonly TutorialStep[] = [
  server('ch08-partages', 'Get-SmbShare', [
    /^Name\s+ScopeName\s+Path\s+Description\s*$/m, /^ADMIN\$\s+\*\s+C:\\Windows\s+Remote Admin\s*$/m,
    /^C\$\s+\*\s+C:\\\s+Default share\s*$/m, /^Compta\s+\*\s+C:\\Compta\s*$/m, /^IPC\$\s+\*\s+Remote IPC\s*$/m,
  ]),
  server('ch08-acces', 'Get-SmbShareAccess -Name Compta', [/^Compta\s+\*\s+Everyone\s+Allow\s+Full\s*$/m]),
  server('ch08-restreindre', [
    'Grant-SmbShareAccess -Name Compta -AccountName Administrators -AccessRight Full -Force | Out-Null',
    'Grant-SmbShareAccess -Name Compta -AccountName Comptables -AccessRight Change -Force | Out-Null',
    'Revoke-SmbShareAccess -Name Compta -AccountName Everyone -Force',
  ].join('\n'), [
    /^Compta\s+\*\s+Administrators\s+Allow\s+Full\s*$/m, /^Compta\s+\*\s+Comptables\s+Allow\s+Change\s*$/m,
  ], { forbids: [/Everyone/] }),
  linux('ch08-julien-partage', 'SRV-SAUVEGARDE', fetchCompta('julien', HARDENED_PASSWORDS.julien), [/^tree connect failed: NT_STATUS_ACCESS_DENIED$/m]),
  linux('ch08-marie-partage', 'SRV-SAUVEGARDE', fetchCompta('marie', HARDENED_PASSWORDS.marie), [/^getting file \\clients\.csv/m]),
  linux('ch08-dollar', 'SRV-SAUVEGARDE', [
    `smbclient '//${s.windows}/C$' -U 'julien%${HARDENED_PASSWORDS.julien}' -c 'ls'`,
    `smbclient '//${s.windows}/C$' -U 'Administrator%${HARDENED_PASSWORDS.administrator}' -c 'cd Compta; ls'`,
  ].join('\n'), [/^tree connect failed: NT_STATUS_ACCESS_DENIED$/m, /^\s+clients\.csv\s+A\s+\d+/m]),
  powershell('ch08-poste-marie', 'PC-COMPTA', `${mapCompta}\nGet-SmbConnection`, [
    /^The command completed successfully\.$/m, /^ServerName\s+ShareName\s+UserName\s+Credential\s+Dialect\s+NumOpens\s*$/m,
    new RegExp(`^${dotted(s.windows)}\\s+Compta\\s+PC-COMPTA\\\\\\S+\\s+marie\\s+3\\.1\\.1\\s+1\\s*$`, 'm'),
  ]),
  server('ch08-sessions', 'Get-SmbSession', [
    /^SessionId\s+ClientComputerName\s+ClientUserName\s+NumOpens\s*$/m,
    new RegExp(`^\\s*\\d+\\s+${dotted(ARPEGE.offices.admin)}\\s+SRV-ARPEGE\\\\marie\\s+1\\s*$`, 'm'),
    new RegExp(`^\\s*\\d+\\s+${dotted(COMPTA_CLIENT)}\\s+SRV-ARPEGE\\\\marie\\s+1\\s*$`, 'm'),
  ]),
  server('ch08-fermer', `Close-SmbSession -ClientComputerName ${ARPEGE.offices.admin} -Force\nGet-SmbSession`, [
    new RegExp(`^\\s*\\d+\\s+${dotted(COMPTA_CLIENT)}\\s+SRV-ARPEGE\\\\marie\\s+1\\s*$`, 'm'),
  ], { forbids: [new RegExp(dotted(ARPEGE.offices.admin))] }),
  powershell('ch08-ancien-mot-de-passe', 'PC-ADMIN', 'cmd /c dir Z:\\\nnet use', [
    /^The user name or password is incorrect\.$/m, /^Disconnected\s+Z:\s+\\\\192\.168\.20\.10\\Compta/m,
  ]),
  server('ch08-fermer-compta', `Close-SmbSession -ClientComputerName ${COMPTA_CLIENT} -Force\n(Get-SmbSession | Measure-Object).Count`, [/^0$/m]),
  powershell('ch08-reconnexion', 'PC-COMPTA', 'Get-ChildItem Z:\\ | Select-Object Name', [/^clients\.csv\s*$/m]),
  server('ch08-revenue', 'Get-SmbSession', [new RegExp(`^\\s*\\d+\\s+${dotted(COMPTA_CLIENT)}\\s+SRV-ARPEGE\\\\marie\\s+1\\s*$`, 'm')]),
  linux('ch08-smb1', 'SRV-SAUVEGARDE',
    `smbclient --option='client min protocol=NT1' -m NT1 -L //${s.windows} -U 'marie%${HARDENED_PASSWORDS.marie}'`,
    [new RegExp(`^Protocol negotiation to server ${dotted(s.windows)} \\(for a protocol between NT1 and NT1\\) failed: NT_STATUS_CONNECTION_RESET$`, 'm')]),
  powershell('ch08-signature', 'PC-COMPTA', 'Get-SmbConnection | Format-List ServerName,ShareName,Dialect,Encrypted,Signed', [
    /^Dialect\s+: 3\.1\.1$/m, /^Encrypted\s+: False$/m, /^Signed\s+: False$/m,
  ]),
  server('ch08-signer', 'Set-SmbServerConfiguration -RequireSecuritySignature $true -Force\nGet-SmbServerConfiguration | Format-List EnableSecuritySignature,RequireSecuritySignature', [
    /^EnableSecuritySignature\s+: (True|False)$/m, /^RequireSecuritySignature : True$/m,
  ]),
  powershell('ch08-signe', 'PC-COMPTA', `net use Z: /delete\n${mapCompta}\nGet-SmbConnection | Format-List ServerName,ShareName,Dialect,Encrypted,Signed`, [
    /^Encrypted\s+: False$/m, /^Signed\s+: True$/m,
  ]),
  server('ch08-chiffrer', 'Set-SmbShare -Name Compta -EncryptData $true -Force\nGet-SmbShare -Name Compta | Format-List Name,Path,EncryptData', [/^EncryptData : True$/m]),
  linux('ch08-vieux-client', 'SRV-SAUVEGARDE', `${fetchCompta('marie', HARDENED_PASSWORDS.marie).replace('smbclient ', 'smbclient -m SMB2 ')}\n${fetchCompta('marie', HARDENED_PASSWORDS.marie)}`, [
    /^tree connect failed: NT_STATUS_ACCESS_DENIED$/m, /^getting file \\clients\.csv/m,
  ]),
  powershell('ch08-chiffre', 'PC-COMPTA', `net use Z: /delete\n${mapCompta}\nGet-SmbConnection | Format-List ServerName,ShareName,Dialect,Encrypted,Signed`, [
    /^Dialect\s+: 3\.1\.1$/m, /^Encrypted\s+: True$/m, /^Signed\s+: False$/m,
  ]),

  linux('ch08-exo-trois-portes', 'SRV-SAUVEGARDE', `${fetchCompta('julien', 'velo')}\n${fetchCompta('julien', HARDENED_PASSWORDS.julien)}\n${fetchCompta('marie', HARDENED_PASSWORDS.marie).replace('smbclient ', 'smbclient -m SMB2 ')}`, [
    /^session setup failed: NT_STATUS_LOGON_FAILURE$/m, /^tree connect failed: NT_STATUS_ACCESS_DENIED$/m,
  ]),
  server('ch08-exo-lecture', 'Revoke-SmbShareAccess -Name Compta -AccountName Comptables -Force | Out-Null\nGrant-SmbShareAccess -Name Compta -AccountName Comptables -AccessRight Read -Force', [/^Compta\s+\*\s+Comptables\s+Allow\s+Read\s*$/m]),
  linux('ch08-exo-marie', 'SRV-SAUVEGARDE', `echo "essai" > /tmp/essai.txt\n${fetchCompta('marie', HARDENED_PASSWORDS.marie)}\n${fetchCompta('marie', HARDENED_PASSWORDS.marie).replace('get clients.csv /tmp/clients.csv', 'put /tmp/essai.txt essai.txt')}`, [
    /^getting file \\clients\.csv/m, /^NT_STATUS_ACCESS_DENIED opening remote file \\essai\.txt$/m,
  ]),
  server('ch08-exo-remettre', 'Revoke-SmbShareAccess -Name Compta -AccountName Comptables -Force | Out-Null\nGrant-SmbShareAccess -Name Compta -AccountName Comptables -AccessRight Change -Force', [/^Compta\s+\*\s+Comptables\s+Allow\s+Change\s*$/m], { forbids: [/Read/] }),
];

const SYSTEM_POLICY = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';
const DENY_TEMPLATE = 'C:\\Windows\\Temp\\refus-reseau.inf';
const privilegeRow = (name: string): RegExp => new RegExp(`^${name}\\s+.+\\s+(Enabled|Disabled)\\s*$`, 'm');
const adminShare = (account: string, password: string): string => `net use \\\\${s.windows}\\C$ /user:${account} ${password}`;

export const PART_TWO_CHAPTER_NINE: readonly TutorialStep[] = [
  server('ch09-jeton', 'whoami /groups', [
    /^Mandatory Label\\High Mandatory Level\s+Label\s+S-1-16-12288\s*$/m,
    /^NT AUTHORITY\\Local account and member of Administrators group\s+Well-known group\s+S-1-5-114\s+/m,
    /^BUILTIN\\Administrators\s+Alias\s+S-1-5-32-544\s+Mandatory group, Enabled by default, Enabled group, Group owner\s*$/m,
    /^NT AUTHORITY\\INTERACTIVE\s+Well-known group\s+S-1-5-4\s+/m,
  ]),
  server('ch09-privileges', 'whoami /priv', [
    privilegeRow('SeDebugPrivilege'), privilegeRow('SeBackupPrivilege'), privilegeRow('SeTakeOwnershipPrivilege'), privilegeRow('SeLoadDriverPrivilege'),
  ]),
  serverAs('ch09-privileges-julien', 'julien', 'whoami /priv', [privilegeRow('SeChangeNotifyPrivilege'), privilegeRow('SeIncreaseWorkingSetPrivilege')], {
    forbids: [/SeShutdownPrivilege/, /SeTimeZonePrivilege/],
  }),
  powershell('ch09-privileges-poste', 'PC-COMPTA', 'whoami /priv', [privilegeRow('SeShutdownPrivilege'), privilegeRow('SeUndockPrivilege'), privilegeRow('SeTimeZonePrivilege')]),
  server('ch09-droits', 'secedit /export /cfg C:\\Windows\\Temp\\droits.inf /areas USER_RIGHTS\nSelect-String -Path C:\\Windows\\Temp\\droits.inf -Pattern "SeNetworkLogonRight|SeInteractiveLogonRight|SeRemoteInteractiveLogonRight|SeDebugPrivilege|SeBackupPrivilege"', [
    SECEDIT_DONE, /SeNetworkLogonRight = \*S-1-1-0,\*S-1-5-32-544,\*S-1-5-32-545,\*S-1-5-32-551$/m, /SeDebugPrivilege = \*S-1-5-32-544$/m,
  ]),
  serverAs('ch09-jeton-filtre', 'adm-tech', 'whoami /groups\nwhoami /priv', [
    /^Mandatory Label\\Medium Mandatory Level\s+Label\s+S-1-16-8192\s*$/m, /^BUILTIN\\Administrators\s+Alias\s+S-1-5-32-544\s+Group used for deny only\s*$/m,
  ], { forbids: [/SeDebugPrivilege/, /SeBackupPrivilege/] }),
  serverAs('ch09-elever', 'adm-tech', "net session\nStart-Process pwsh -Verb RunAs\nnet session\nwhoami /groups | Select-String 'Mandatory Label'\nexit\nwhoami /groups | Select-String 'Mandatory Label'", [
    /^Access is denied\.$/m, /^User Account Control$/m, /^Verified publisher: Microsoft Corporation$/m, /^Yes \/ No: yes$/m,
    /High Mandatory Level[\s\S]*Medium Mandatory Level/,
  ], { typed: 'yes' }),
  server('ch09-uac', `Get-ItemProperty ${SYSTEM_POLICY} | Format-List EnableLUA,ConsentPromptBehaviorAdmin,PromptOnSecureDesktop,FilterAdministratorToken`, [
    /^EnableLUA\s+: 1$/m, /^ConsentPromptBehaviorAdmin\s+: 5$/m, /^PromptOnSecureDesktop\s+: 1$/m, /^FilterAdministratorToken\s+: 0$/m,
  ]),
  powershell('ch09-uac-distance', 'PC-ADMIN', `net use Z: /delete\n${adminShare('adm-tech', HARDENED_PASSWORDS.technician)}\n${adminShare('Administrator', HARDENED_PASSWORDS.administrator)}\nnet use \\\\${s.windows}\\C$ /delete`, [
    /^System error 5 has occurred\.$/m, /^Access is denied\.$/m, /^The command completed successfully\.$/m,
  ]),
  server('ch09-refuser', `Set-Content -Path ${DENY_TEMPLATE} -Value '[Unicode]','Unicode=yes','[Privilege Rights]','SeDenyNetworkLogonRight = Administrator,Guest','[Version]','signature="$CHICAGO$"','Revision=1'
secedit /configure /db C:\\Windows\\Temp\\refus-reseau.sdb /cfg ${DENY_TEMPLATE} /areas USER_RIGHTS
secedit /export /cfg C:\\Windows\\Temp\\droits.inf /areas USER_RIGHTS
Select-String -Path C:\\Windows\\Temp\\droits.inf -Pattern Deny`, [SECEDIT_DONE, /SeDenyNetworkLogonRight = Administrator,Guest$/m]),
  powershell('ch09-admin-refuse', 'PC-ADMIN', adminShare('Administrator', HARDENED_PASSWORDS.administrator), [
    /^System error 1385 has occurred\.$/m, /^Logon failure: the user has not been granted the requested logon type at this computer\.$/m,
  ]),
  attacker('ch09-pirate', `smbclient //${s.windows}/Compta -U 'Administrator%${HARDENED_PASSWORDS.administrator}' -c 'get clients.csv /tmp/butin.csv'`, [
    /^session setup failed: NT_STATUS_LOGON_TYPE_NOT_GRANTED$/m,
  ]),
  powershell('ch09-marie', 'PC-COMPTA', 'Get-ChildItem Z:\\ | Select-Object Name', [/^clients\.csv\s*$/m]),
  server('ch09-journal', "(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message -split \"`n\" | Select-String 'Failure Reason|Status:|Source Network Address'", [
    /Failure Reason:\s+The user has not been granted the requested logon type at this machine\./, /Status:\s+0xC000015B/, new RegExp(`Source Network Address:\\s+${dotted(i.attacker)}`),
  ]),

  serverAs('ch09-exo-compta', 'adm-tech', 'Get-Content C:\\Compta\\clients.csv\nStart-Process pwsh -Verb RunAs\nGet-Content C:\\Compta\\clients.csv\nexit', [
    /denied[\s\S]*^1;Boulangerie Dupain;1250\.40$/m,
  ], { typed: 'yes' }),
  attacker('ch09-exo-deux-essais', `smbclient -L //${s.windows} -U 'Administrator%Le-coffre-est-vide'\nsmbclient -L //${s.windows} -U 'Administrator%${HARDENED_PASSWORDS.administrator}'`, [
    /^session setup failed: NT_STATUS_LOGON_FAILURE$/m, /^session setup failed: NT_STATUS_LOGON_TYPE_NOT_GRANTED$/m,
  ]),
  server('ch09-exo-statuts', "Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 2 | ForEach-Object { $_.Message -split \"`n\" | Select-String 'Account Name:\\s+Admin|Status:' }", [
    /Status:\s+0xC000015B/, /Status:\s+0xC000006D/,
  ]),
];

const ARCHIVES = 'C:\\Compta\\Archives';
const PROTECT_ARCHIVES = `icacls ${ARCHIVES} /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Comptables:(OI)(CI)RX"`;
const archivesAs = (account: string, password: string, command: string): string =>
  `smbclient //${s.windows}/Compta -U '${account}%${password}' -c 'cd Archives; ${command}'`;
const SOPHIE = `-FullName "Sophie Roux" -Description "Comptable"`;

export const PART_TWO_CHAPTER_TEN: readonly TutorialStep[] = [
  linux('ch10-paul-entre', 'SRV-SAUVEGARDE', fetchCompta('paul', HARDENED_PASSWORDS.paul), [/^getting file \\clients\.csv/m]),
  server('ch10-paul-desactiver', 'Disable-LocalUser -Name paul\nRemove-LocalGroupMember -Group Comptables -Member paul\nGet-LocalUser -Name paul\nGet-LocalGroupMember Comptables', [
    /^paul\s+False\s+Collaborateur\s*$/m, memberRow('marie', 1006),
  ], { forbids: [memberRow('paul', 1007)] }),
  linux('ch10-paul-refuse', 'SRV-SAUVEGARDE', fetchCompta('paul', HARDENED_PASSWORDS.paul), [/^session setup failed: NT_STATUS_ACCOUNT_DISABLED$/m]),
  server('ch10-paul-journal', "(Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625} -MaxEvents 1).Message -split \"`n\" | Select-String 'Account Name|Failure Reason|Status:'", [
    /Account Name:\s+paul\s*$/m, /Failure Reason:\s+Account currently disabled\.\s*$/m, /^\s*Status:\s+0xC0000072\s*$/m,
  ]),
  server('ch10-sophie-faible', `New-LocalUser -Name sophie ${SOPHIE} -Password ${secure('Sophie2025')}`, [
    /^New-LocalUser: Unable to update the password\. The value provided for the new password does not meet the length, complexity, or history requirements of the domain\.$/m,
  ]),
  server('ch10-sophie', `New-LocalUser -Name sophie ${SOPHIE} -Password ${secure(HARDENED_PASSWORDS.sophie)} | Out-Null\nAdd-LocalGroupMember -Group Users -Member sophie\nAdd-LocalGroupMember -Group Comptables -Member sophie\nGet-LocalUser -Name paul,sophie | Format-Table Name,Enabled,SID\nnet user sophie | Select-String "Local Group"`, [
    new RegExp(`^paul\\s+False\\s+${MACHINE_SID}-1007\\s*$`, 'm'), new RegExp(`^sophie\\s+True\\s+${MACHINE_SID}-(\\d+)\\s*$`, 'm'),
    /^Local Group Memberships\s+\*Users\s+\*Comptables\s*$/m,
  ]),
  linux('ch10-sophie-lit', 'SRV-SAUVEGARDE', `${fetchCompta('sophie', HARDENED_PASSWORDS.sophie)}\ncat /tmp/clients.csv`, [/^getting file \\clients\.csv/m, /^1;Boulangerie Dupain;1250\.40$/m]),
  server('ch10-archives', `New-Item -ItemType Directory -Path ${ARCHIVES} | Out-Null\nMove-Item C:\\Compta\\factures-2024.csv ${ARCHIVES}\n${PROTECT_ARCHIVES}\nicacls ${ARCHIVES}\nicacls ${ARCHIVES}\\factures-2024.csv`, [
    /^processed file: C:\\Compta\\Archives$/m, /^C:\\Compta\\Archives BUILTIN\\Administrators:\(OI\)\(CI\)\(F\)$/m, /^\s+SRV-ARPEGE\\Comptables:\(OI\)\(CI\)\(RX\)$/m,
    /^\s+SRV-ARPEGE\\Comptables:\(I\)\(RX\)$/m,
  ]),
  linux('ch10-archives-sophie', 'SRV-SAUVEGARDE', `${archivesAs('sophie', HARDENED_PASSWORDS.sophie, 'get factures-2024.csv /tmp/factures.csv')}\necho "id;montant" > /tmp/nouveau.csv\n${archivesAs('sophie', HARDENED_PASSWORDS.sophie, 'put /tmp/nouveau.csv nouveau.csv')}`, [
    /^getting file \\Archives\\factures-2024\.csv/m, /^NT_STATUS_ACCESS_DENIED opening remote file \\Archives\\nouveau\.csv$/m,
  ]),
  server('ch10-temp', 'Get-ChildItem C:\\Windows\\Temp | Format-Table Name,Length', [/^avant\.inf\s+\d+\s*$/m, /^refus-reseau\.inf\s+\d+\s*$/m, /^droits\.inf\s+\d+\s*$/m]),
  server('ch10-avant', 'Select-String -Path C:\\Windows\\Temp\\avant.inf -Pattern "MinimumPasswordLength|LockoutBadCount"', [/MinimumPasswordLength = 0\s*$/m, /LockoutBadCount = 0\s*$/m]),
  server('ch10-menage', 'Remove-Item C:\\Windows\\Temp\\*.inf,C:\\Windows\\Temp\\*.sdb\n(Get-ChildItem C:\\Windows\\Temp | Measure-Object).Count', [/^0$/m]),
  server('ch10-contre-visite', 'Get-LocalUser | Where-Object Enabled | Format-Table Name\nGet-LocalGroupMember Administrators | Format-Table Name\nnet accounts | Select-String "Minimum password length|Lockout threshold"\nGet-SmbShareAccess -Name Compta\nGet-SmbServerConfiguration | Format-List EnableSMB1Protocol,RequireSecuritySignature', [
    /^Minimum password length:\s+12$/m, /^Lockout threshold:\s+5$/m, /^Compta\s+\*\s+Comptables\s+Allow\s+Change\s*$/m, /^RequireSecuritySignature : True$/m,
  ], { forbids: [/^stagiaire\b/m, /^paul\s*$/m, /Everyone/] }),
];
