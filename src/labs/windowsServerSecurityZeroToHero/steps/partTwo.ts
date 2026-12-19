import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { attacker, dotted, linux, server } from './builders';

const { servers: s, internet: i } = ARPEGE;
const MACHINE_SID = 'S-1-5-21-3623811015-3361044348-30300820';
const secure = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;
const memberRow = (name: string, rid: number): RegExp => new RegExp(`^User\\s+${name}\\s+Local\\s+${MACHINE_SID}-${rid}\\s*$`, 'm');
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
  server('ch05-bilan', 'Get-LocalGroupMember Administrators | Format-Table Name\nnet user paul', [/^adm-tech\s*$/m, /^Local Group Memberships\s+\*Users\s+\*Comptables$/m], { forbids: [/stagiaire/] }),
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
];

const PROTECT_COMPTA = 'icacls C:\\Compta /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Comptables:(OI)(CI)M"';
const fetchCompta = (account: string, password: string): string =>
  `smbclient //${s.windows}/Compta -U '${account}%${password}' -c 'get clients.csv /tmp/clients.csv'`;

export const PART_TWO_CHAPTER_SEVEN: readonly TutorialStep[] = [
  server('ch07-julien', `New-LocalUser -Name julien -FullName "Julien Mercier" -Description "Commercial" -Password ${secure(HARDENED_PASSWORDS.julien)}\nnet user julien | Select-String "Local Group"`, [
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
];
