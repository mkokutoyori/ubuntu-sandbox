import type { TutorialStep } from '@/labs/tutorial/engine';
import { REPLIES } from '@/labs/tutorial/pingResults';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';
import { ARPEGE, DOMAIN_PASSWORDS, HARDENED_PASSWORDS } from '../plan';
import { DOMAIN_SERVER, placeDomainServer } from '../domainServer';
import { administrator, attackerAs, dotted, server } from './builders';
import { configure, router, ROUTER_ENABLE } from './partFive';

const { controller } = ARPEGE.servers;
const FAILURE = /not recognized|Exception|HRESULT|Cannot |denied/;
const SILENT = /^\s*$/;
const OFFICES = 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan';
const STAFF_UNIT = 'OU=Personnel,OU=Cabinet,DC=arpege,DC=lan';
const SERVERS = 'OU=Serveurs,OU=Cabinet,DC=arpege,DC=lan';

const domain = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  administrator(id, DOMAIN_SERVER, input, expects, { forbids: [FAILURE], ...extra });

const join = (id: string, device: string, unit: string): TutorialStep => administrator(id, device,
  `Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses ${controller}\nAdd-Computer -DomainName arpege.lan -Credential ARPEGE\\Administrator -OUPath "${unit}" -Restart`,
  [/Password for user ARPEGE\\Administrator/], { typed: DOMAIN_PASSWORDS.administrator, forbids: [FAILURE] });

export const PART_SEVEN_CHAPTER_TWENTY_SEVEN: readonly TutorialStep[] = [
  administrator('ch27-poste', 'PC-COMPTA', 'Get-LocalUser | Where-Object Enabled | Format-Table Name,PasswordLastSet\n(Get-CimInstance Win32_ComputerSystem).Workgroup', [/^Administrator\s/m, /^WORKGROUP$/m]),
  { ...domain('ch27-menage', 'Remove-LocalUser alice,bob,carl,dave,User\nRename-Computer -NewName SRV-DOMAINE -Force\nSet-LocalUser Administrator -Password (Read-Host "Nouveau mot de passe" -AsSecureString)\nGet-LocalUser', [/^Administrator\s+True/m], { typed: DOMAIN_PASSWORDS.administrator, forbids: [FAILURE, /alice/] }), newHardware: placeDomainServer },
  domain('ch27-adresse', `New-NetIPAddress -InterfaceAlias "Ethernet 0" -IPAddress ${controller} -PrefixLength 24 -DefaultGateway ${ARPEGE.router.servers} | Out-Null\nSet-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses ${controller}\nRestart-Computer`, [SILENT]),
  domain('ch27-muet', `hostname\nping -n 2 ${ARPEGE.offices.accounting}`, [/^SRV-DOMAINE$/m, /(?:Reply from 192\.168\.20\.1: Destination host unreachable\.\s+){2}/], { advanceMs: 60_000, forbids: [/Reply from 192\.168\.10\.20/] }),
  router('ch27-routeur', 'enable\n' + configure(`ip access-list extended DEPUIS-BUREAUX\n80 permit ip 192.168.10.0 0.0.0.255 host ${controller}\nexit\nip access-list extended DEPUIS-SERVEURS\n35 permit ip host ${controller} 192.168.10.0 0.0.0.255`) + '\nwrite memory\nshow access-lists | include 192.168.20.30', [/^ {4}80 permit ip 192\.168\.10\.0 0\.0\.0\.255 host 192\.168\.20\.30/m, /^ {4}35 permit ip host 192\.168\.20\.30 192\.168\.10\.0 0\.0\.0\.255/m, /\[OK\]/], { typed: ROUTER_ENABLE }),
  domain('ch27-ping', `ping ${ARPEGE.offices.accounting}`, [REPLIES(4)]),
  domain('ch27-role', 'Install-WindowsFeature AD-Domain-Services -IncludeManagementTools', [/^True\s+No\s+Success/m]),
  domain('ch27-foret', '$restauration = Read-Host "Mot de passe de restauration" -AsSecureString\nInstall-ADDSForest -DomainName arpege.lan -DomainNetbiosName ARPEGE -SafeModeAdministratorPassword $restauration -Force | Out-Null', [/restauration/], { typed: DOMAIN_PASSWORDS.restoration }),
  domain('ch27-domaine', 'whoami\nGet-ADDomain | Format-List DNSRoot,NetBIOSName,PDCEmulator\nGet-Service NTDS,Kdc,DNS', [/^ARPEGE\\Administrator$/im, /^DNSRoot\s+: arpege\.lan$/m, /^Running\s+Kdc\s+Kerberos Key Distribution Center/m]),
  domain('ch27-srv', 'Resolve-DnsName _ldap._tcp.dc._msdcs.arpege.lan -Type SRV | Format-List NameTarget,Port\nResolve-DnsName SRV-DOMAINE.arpege.lan', [/^NameTarget\s*: SRV-DOMAINE\.arpege\.lan$/im, new RegExp(dotted(controller))]),
  domain('ch27-unites', `New-ADOrganizationalUnit Cabinet -Path "DC=arpege,DC=lan"\nforeach ($unite in 'Postes','Serveurs','Personnel','Groupes') {\n  New-ADOrganizationalUnit $unite -Path "OU=Cabinet,DC=arpege,DC=lan"\n}\nGet-ADOrganizationalUnit -Filter * | Format-Table Name,DistinguishedName`, [/^Postes\s+OU=Postes,OU=Cabinet/m, /^Domain Controllers\s/m]),
  join('ch27-joindre-compta', 'PC-COMPTA', OFFICES),
  administrator('ch27-membre', 'PC-COMPTA', '(Get-CimInstance Win32_ComputerSystem).Domain\nTest-ComputerSecureChannel\nnltest /dsgetdc:arpege.lan', [/^arpege\.lan$/m, /^True$/m, /SRV-DOMAINE/]),
  join('ch27-joindre-admin', 'PC-ADMIN', OFFICES),
  join('ch27-joindre-serveur', 'SRV-ARPEGE', SERVERS),
  domain('ch27-ordinateurs', 'Get-ADComputer -Filter * | Format-Table Name,Enabled,DistinguishedName', [/^PC-COMPTA\s+True/m, /^PC-ADMIN\s+True/m, /^SRV-ARPEGE\s+True/m]),
  administrator('ch27-maitres', 'PC-COMPTA', 'Get-LocalGroupMember Administrators', [/ARPEGE\\Domain Admins/]),
  domain('ch27-ports', '(Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique) -join " "\nGet-NetFirewallProfile | Format-Table Name,DefaultInboundAction', [/^22 53 88 135 139 389 445 464 593 636 3268 3269 5985 9389$/m, /^Domain\s+Allow/m]),
  domain('ch27-fermer', [
    "$cabinet = '192.168.10.0/24','192.168.20.0/24'",
    "New-NetFirewallRule -Name Arpege-Domaine-TCP -DisplayName 'Domaine pour le cabinet (TCP)' -Direction Inbound -Protocol TCP -LocalPort 53,88,135,389,445,464,636,3268,3269,'49152-65535' -RemoteAddress $cabinet -Action Allow | Out-Null",
    "New-NetFirewallRule -Name Arpege-Domaine-UDP -DisplayName 'Domaine pour le cabinet (UDP)' -Direction Inbound -Protocol UDP -LocalPort 53,88,123,389,464 -RemoteAddress $cabinet -Action Allow | Out-Null",
    "Disable-NetFirewallRule -DisplayGroup 'Active Directory Domain Services','Active Directory Web Services','Kerberos Key Distribution Center'",
    "Disable-NetFirewallRule -DisplayGroup 'Windows Remote Management'",
    'Disable-NetFirewallRule -Name OpenSSH-Server-In-TCP',
    'Set-NetFirewallProfile -Profile Domain,Private,Public -DefaultInboundAction Block -LogBlocked True',
    'Get-NetFirewallProfile | Format-Table Name,DefaultInboundAction,LogBlocked',
  ].join('\n'), [/^Domain\s+Block\s+True/m]),
  administrator('ch27-toujours-membre', 'PC-COMPTA', 'Test-ComputerSecureChannel\nResolve-DnsName srv-arpege.arpege.lan', [/^True$/m, /192\.168\.20\.10/], { forbids: [FAILURE] }),
  attackerAs('ch27-pirate', 'user', `nmap -Pn ${controller}`, [/1000 filtered/], { forbids: [/\/tcp\s+open/] }),
  administrator('ch27-exo-panne', 'PC-COMPTA', `Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses ${ARPEGE.router.offices}\nClear-DnsClientCache\nTest-NetConnection ${controller} -Port 389 -WarningAction SilentlyContinue | Format-List RemotePort,TcpTestSucceeded\nnltest /dsgetdc:arpege.lan /force`, [/^TcpTestSucceeded : True$/m, /ERROR_NO_SUCH_DOMAIN/]),
  administrator('ch27-exo-dns', 'PC-COMPTA', `(Get-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -AddressFamily IPv4).ServerAddresses\nSet-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses ${controller}\nnltest /dsgetdc:arpege.lan`, [/^192\.168\.10\.1$/m, /SRV-DOMAINE/, /The command completed successfully/], { forbids: [FAILURE] }),
];

export const PART_SEVEN_CHAPTER_TWENTY_EIGHT: readonly TutorialStep[] = [
  domain('ch28-comptes', `New-ADUser marie -DisplayName 'Marie Lefort' -UserPrincipalName marie@arpege.lan -Path "${STAFF_UNIT}" -AccountPassword (Read-Host "Mot de passe de Marie" -AsSecureString) -Enabled $true\nNew-ADUser paul -DisplayName 'Paul Garnier' -UserPrincipalName paul@arpege.lan -Path "${STAFF_UNIT}" -AccountPassword (Read-Host "Mot de passe de Paul" -AsSecureString) -Enabled $true\nNew-ADUser sophie -DisplayName 'Sophie Marchand' -UserPrincipalName sophie@arpege.lan -Path "${STAFF_UNIT}" -AccountPassword (Read-Host "Mot de passe de Sophie" -AsSecureString) -Enabled $true\nGet-ADUser -Filter * -SearchBase "${STAFF_UNIT}" | Format-Table Name,Enabled,UserPrincipalName`, [/^marie\s+True\s+marie@arpege\.lan/m, /^sophie\s+True/m], { typed: `${HARDENED_PASSWORDS.marie}\n${HARDENED_PASSWORDS.paul}\n${HARDENED_PASSWORDS.sophie}` }),
  domain('ch28-groupe', 'New-ADGroup GG-Comptabilite -GroupScope Global -Path "OU=Groupes,OU=Cabinet,DC=arpege,DC=lan"\nAdd-ADGroupMember GG-Comptabilite marie,sophie\nGet-ADGroupMember GG-Comptabilite | Format-Table name,objectClass', [/^marie\s+user/m, /^sophie\s+user/m]),
  server('ch28-droits', 'icacls C:\\Compta\nGet-SmbShareAccess Compta', [/Compta/]),
  server('ch28-ouvrir', 'icacls C:\\Compta /grant "ARPEGE\\GG-Comptabilite:(OI)(CI)M"\nGrant-SmbShareAccess Compta -AccountName ARPEGE\\GG-Comptabilite -AccessRight Change -Force', [/Successfully processed 1 files/, /ARPEGE\\GG-Comptabilite\s+Allow\s+Change/], { forbids: [FAILURE] }),
  administrator('ch28-marie', 'PC-COMPTA', 'runas /user:ARPEGE\\marie powershell\nwhoami\nGet-Content \\\\SRV-ARPEGE\\Compta\\clients.csv\nklist\nexit', [/^arpege\\marie$/im, /Boulangerie Dupain/, /krbtgt\/ARPEGE\.LAN/], { typed: HARDENED_PASSWORDS.marie, forbids: [FAILURE] }),
  administrator('ch28-paul', 'PC-COMPTA', 'runas /user:ARPEGE\\paul powershell\nnet use \\\\SRV-ARPEGE\\Compta\nexit', [/^System error 5 has occurred/m], { typed: HARDENED_PASSWORDS.paul }),
  server('ch28-ouvertures', "Get-WinEvent -FilterHashtable @{LogName='Security';Id=4624} -MaxEvents 6 | ForEach-Object { $_.Properties[5].Value + ' ' + $_.Properties[10].Value }", [/marie Kerberos/]),
  server('ch28-anciens', 'Disable-LocalUser marie,paul,sophie\nGet-LocalUser | Format-Table Name,Enabled', [/^marie\s+False/m, /^sophie\s+False/m], { forbids: [FAILURE] }),
  domain('ch28-regles', 'Get-ADDefaultDomainPasswordPolicy | Format-List ComplexityEnabled,LockoutThreshold,MinPasswordLength\nSet-ADDefaultDomainPasswordPolicy arpege.lan -MinPasswordLength 14 -LockoutThreshold 10 -LockoutDuration 00:15:00 -LockoutObservationWindow 00:15:00\nGet-ADDefaultDomainPasswordPolicy | Format-List LockoutDuration,LockoutThreshold,MinPasswordLength', [/^MinPasswordLength\s*: 14$/m, /^LockoutThreshold\s*: 10$/m]),
  domain('ch28-chef', `New-ADUser adm-domaine -DisplayName 'Administration du domaine' -UserPrincipalName adm-domaine@arpege.lan -Path "CN=Users,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe" -AsSecureString) -Enabled $true\nAdd-ADGroupMember 'Domain Admins' adm-domaine\nAdd-ADGroupMember 'Protected Users' adm-domaine\nGet-ADGroupMember 'Domain Admins' | Format-Table name`, [/^adm-domaine\s*$/m], { typed: DOMAIN_PASSWORDS.domainAdministrator }),
  domain('ch28-depanneur', `New-ADUser depannage -DisplayName 'Depannage des postes' -UserPrincipalName depannage@arpege.lan -Path "CN=Users,DC=arpege,DC=lan" -AccountPassword (Read-Host "Mot de passe" -AsSecureString) -Enabled $true\nNew-ADGroup GG-Support -GroupScope Global -Path "OU=Groupes,OU=Cabinet,DC=arpege,DC=lan"\nAdd-ADGroupMember GG-Support depannage\nGet-ADGroupMember GG-Support | Format-Table name`, [/^depannage\s*$/m], { typed: DOMAIN_PASSWORDS.support }),
  administrator('ch28-poste-support', 'PC-COMPTA', 'Add-LocalGroupMember Administrators ARPEGE\\GG-Support\nGet-LocalGroupMember Administrators | Format-Table Name,PrincipalSource', [/^ARPEGE\\GG-Support\s+ActiveDirectory/m], { forbids: [FAILURE] }),
  domain('ch28-depart', 'Disable-ADAccount sophie\nGet-ADUser sophie | Format-List Name,Enabled', [/^Enabled\s*: False$/m]),
  administrator('ch28-porte', 'PC-COMPTA', 'runas /user:ARPEGE\\sophie powershell', [/RUNAS ERROR/], { typed: HARDENED_PASSWORDS.sophie }),
  domain('ch28-retour', 'Enable-ADAccount sophie\nSearch-ADAccount -AccountDisabled -UsersOnly | Format-Table Name', [/^krbtgt\s*$/m]),
  domain('ch28-exo-remplacant', 'Add-ADGroupMember GG-Comptabilite paul\nGet-ADPrincipalGroupMembership paul | Format-Table name', [/^GG-Comptabilite\s*$/m]),
  administrator('ch28-exo-paul', 'PC-COMPTA', 'runas /user:ARPEGE\\paul powershell\nGet-Content \\\\SRV-ARPEGE\\Compta\\clients.csv\nexit', [/Boulangerie Dupain/], { typed: HARDENED_PASSWORDS.paul, forbids: [FAILURE] }),
  domain('ch28-exo-fin', 'Remove-ADGroupMember GG-Comptabilite paul -Confirm:$false\nGet-ADGroupMember GG-Comptabilite | Format-Table name', [/^marie\s*$/m, /^sophie\s*$/m], { forbids: [FAILURE, /^paul/m] }),
];

const GPO = 'Postes - protections';
const setting = (key: string, name: string, type: string, value: string): string => `Set-GPRegistryValue '${GPO}' -Key '${key}' -ValueName ${name} -Type ${type} -Value ${value} | Out-Null`;
const SYSTEM_POLICY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System';
const DNS_POLICY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient';

export const PART_SEVEN_CHAPTER_TWENTY_NINE: readonly TutorialStep[] = [
  administrator('ch29-avant', 'PC-COMPTA', "Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -ErrorAction SilentlyContinue\nGet-NetUDPEndpoint -LocalPort 5355,5353 -ErrorAction SilentlyContinue | Format-Table LocalPort", [/5355/]),
  domain('ch29-existantes', 'Get-GPO -All | Format-Table DisplayName,GpoStatus,ModificationTime', [/^Default Domain Policy\s+AllSettingsEnabled/m, /^Default Domain Controllers Policy/m]),
  domain('ch29-creer', `New-GPO '${GPO}' -Comment 'Reglages communs a tous les postes'`, [/^DisplayName\s*: Postes - protections$/m, /^ComputerVersion\s*: AD Version: 0/m]),
  domain('ch29-remplir', [
    setting(DNS_POLICY, 'EnableMulticast', 'DWord', '0'), setting(DNS_POLICY, 'EnableMDNS', 'DWord', '0'),
    setting(SYSTEM_POLICY, 'InactivityTimeoutSecs', 'DWord', '600'),
    setting(SYSTEM_POLICY, 'legalnoticecaption', 'String', "'Cabinet Arpege'"),
    setting(SYSTEM_POLICY, 'legalnoticetext', 'String', "'Poste reserve au personnel. Les connexions sont enregistrees.'"),
    `Get-GPO '${GPO}' | Format-List DisplayName,ComputerVersion`,
  ].join('\n'), [/^ComputerVersion\s*: AD Version: 5, SysVol Version: 5$/m]),
  administrator('ch29-rien', 'PC-COMPTA', 'gpupdate /force\ngpresult /r /scope computer', [/Default Domain Policy/], { forbids: [/Postes - protections/] }),
  domain('ch29-lier', `New-GPLink '${GPO}' -Target '${OFFICES}'\nGet-GPInheritance '${OFFICES}'`, [/^Target\s*: OU=Postes,OU=Cabinet/m]),
  administrator('ch29-appliquer', 'PC-COMPTA', "gpupdate /force\ngpresult /r /scope computer\nGet-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' | Format-List Enable*", [/Postes - protections/, /^EnableMulticast\s*: 0$/m]),
  administrator('ch29-silence', 'PC-COMPTA', 'Get-NetUDPEndpoint | Where-Object LocalPort -in 5353,5355', [SILENT]),
  administrator('ch29-tricher', 'PC-COMPTA', "Set-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -Name EnableMulticast -Value 1\nGet-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' | Format-List EnableMulticast\ngpupdate /force\nGet-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' | Format-List EnableMulticast", [/^EnableMulticast\s*: 1$/m, /^EnableMulticast\s*: 0$/m]),
  administrator('ch29-admin', 'PC-ADMIN', "gpupdate /force\nGet-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' | Format-List Enable*", [/^EnableMulticast\s*: 0$/m]),
  domain('ch29-lire', `Get-GPRegistryValue '${GPO}' -Key '${SYSTEM_POLICY}'`, [/InactivityTimeoutSecs/]),
  domain('ch29-exo-egaree', `New-GPO 'Postes - camera' | New-GPLink -Target '${STAFF_UNIT}' | Out-Null\nSet-GPRegistryValue 'Postes - camera' -Key 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\Personalization' -ValueName NoLockScreenCamera -Type DWord -Value 1 | Out-Null\nGet-GPO 'Postes - camera' | Format-List DisplayName,GpoStatus,ComputerVersion`, [/^GpoStatus\s*: AllSettingsEnabled$/m]),
  administrator('ch29-exo-absente', 'PC-COMPTA', 'gpupdate /force\ngpresult /r /scope computer', [/Postes - protections/], { forbids: [/camera/] }),
  domain('ch29-exo-deplacer', `Remove-GPLink 'Postes - camera' -Target '${STAFF_UNIT}' | Out-Null\nNew-GPLink 'Postes - camera' -Target '${OFFICES}' | Out-Null\n(Get-GPInheritance '${OFFICES}').GpoLinks | Format-Table DisplayName,Enabled,Order`, [/^Postes - camera\s+True/m]),
  administrator('ch29-exo-appliquee', 'PC-COMPTA', "gpupdate /force\ngpresult /r /scope computer\n(Get-ItemProperty HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Personalization).NoLockScreenCamera", [/Postes - camera/, /^1$/m]),
  domain('ch29-exo-retirer', `Remove-GPO 'Postes - camera'\n(Get-GPInheritance '${OFFICES}').GpoLinks | Format-Table DisplayName,Enabled,Order`, [/^Postes - protections\s+True/m], { forbids: [FAILURE, /camera/] }),
  administrator('ch29-exo-poste', 'PC-COMPTA', "gpupdate /force\n(Get-ItemProperty HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Personalization -ErrorAction SilentlyContinue).NoLockScreenCamera", [/Computer Policy update has completed successfully/], { forbids: [/^1$/m] }),
];

const LAPS_KEY = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\LAPS';
const LAPS_GPO = 'Postes - LAPS';
const laps = (name: string, value: number): string => `Set-GPRegistryValue '${LAPS_GPO}' -Key '${LAPS_KEY}' -ValueName ${name} -Type DWord -Value ${value} | Out-Null`;

export const PART_SEVEN_CHAPTER_THIRTY: readonly TutorialStep[] = [
  administrator('ch30-voisin', 'PC-COMPTA', 'net use \\\\PC-ADMIN\\C$ /user:PC-ADMIN\\Administrator Arpege2020\nGet-ChildItem \\\\PC-ADMIN\\C$\\Users\nnet use \\\\PC-ADMIN\\C$ /delete', [/Administrator/], { forbids: [FAILURE] }),
  domain('ch30-schema', "Get-Command -Module LAPS\nUpdate-LapsADSchema -Confirm:$false -Verbose", [/ms-LAPS-EncryptedPassword/]),
  domain('ch30-permission', `Set-LapsADComputerSelfPermission -Identity '${OFFICES}'`, [/^Postes\s+OU=Postes/m]),
  domain('ch30-lecteurs', `Find-LapsADExtendedRights -Identity '${OFFICES}' | Format-List`, [/ARPEGE\\Domain Admins/]),
  domain('ch30-support', `Set-LapsADReadPasswordPermission -Identity '${OFFICES}' -AllowedPrincipals ARPEGE\\GG-Support | Out-Null\nFind-LapsADExtendedRights -Identity '${OFFICES}' | Format-List`, [/ARPEGE\\GG-Support/]),
  domain('ch30-politique', [`New-GPO '${LAPS_GPO}' | New-GPLink -Target '${OFFICES}' | Out-Null`, laps('BackupDirectory', 2), laps('PasswordAgeDays', 30), laps('PasswordLength', 20),
    `Set-GPRegistryValue '${LAPS_GPO}' -Key '${LAPS_KEY}' -ValueName ADPasswordEncryptionPrincipal -Type String -Value 'ARPEGE\\GG-Support' | Out-Null`,
    `Get-GPRegistryValue '${LAPS_GPO}' -Key '${LAPS_KEY}'`].join('\n'), [/PasswordAgeDays/]),
  administrator('ch30-appliquer', 'PC-COMPTA', "gpupdate /force\nGet-WinEvent -LogName 'Microsoft-Windows-LAPS/Operational' | Format-Table Id,Message", [/^10020\s/m, /^10018\s/m]),
  administrator('ch30-appliquer-admin', 'PC-ADMIN', 'gpupdate /force', [/Computer Policy update has completed successfully/]),
  administrator('ch30-depannage', 'PC-ADMIN', 'runas /user:ARPEGE\\depannage powershell\nGet-LapsADPassword PC-COMPTA -AsPlainText\nexit', [/^Password\s*: \S{20}$/m, /^DecryptionStatus\s*: Success$/m], { typed: DOMAIN_PASSWORDS.support, capture: { POSTE_COMPTA: /^Password\s*: (\S{20})$/m } }),
  administrator('ch30-marie', 'PC-COMPTA', 'runas /user:ARPEGE\\marie powershell\nGet-LapsADPassword PC-COMPTA -AsPlainText\nexit', [/denied/], { typed: HARDENED_PASSWORDS.marie }),
  administrator('ch30-ancien', 'PC-COMPTA', 'net use \\\\PC-ADMIN\\C$ /user:PC-ADMIN\\Administrator Arpege2020', [/1326/]),
  administrator('ch30-essayer', 'PC-COMPTA', 'runas /user:PC-COMPTA\\Administrator powershell\nwhoami\nexit', [/^PC-COMPTA\\Administrator$/im], { typed: '$POSTE_COMPTA', forbids: [/RUNAS ERROR/] }),
  domain('ch30-changer', 'Set-LapsADPasswordExpirationTime PC-COMPTA', [/^CN=PC-COMPTA.*PasswordReset/m]),
  administrator('ch30-nouveau', 'PC-COMPTA', "Invoke-LapsPolicyProcessing\nGet-WinEvent -LogName 'Microsoft-Windows-LAPS/Operational' -MaxEvents 5 | Format-Table Id,TimeCreated", [/^10020\s/m]),
  domain('ch30-table', "Get-ADComputer -Filter * -SearchBase 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' | ForEach-Object { Get-LapsADPassword $_.Name } | Format-Table ComputerName,PasswordUpdateTime,ExpirationTimestamp", [/^PC-COMPTA\s/m, /^PC-ADMIN\s/m]),
  domain('ch30-exo-perimer', "Get-LapsADPassword PC-ADMIN | Format-List ComputerName,PasswordUpdateTime,ExpirationTimestamp\nSet-LapsADPasswordExpirationTime PC-ADMIN\nGet-LapsADPassword PC-ADMIN | Format-List ComputerName,PasswordUpdateTime,ExpirationTimestamp", [/^ComputerName\s*: PC-ADMIN$/m, /PasswordReset/], { advanceMs: 60_000 }),
  administrator('ch30-exo-passage', 'PC-ADMIN', 'Invoke-LapsPolicyProcessing', [SILENT]),
  domain('ch30-exo-change', 'Get-LapsADPassword PC-ADMIN | Format-List ComputerName,PasswordUpdateTime,ExpirationTimestamp', [/^ComputerName\s*: PC-ADMIN$/m]),
];

const AS_MARIE = `runas /user:ARPEGE\\marie powershell`;
const ADMINISTRATIVE_GROUPS = "'Domain Admins','Enterprise Admins','Schema Admins','Administrators'";
const MEMBERS = `foreach ($groupe in ${ADMINISTRATIVE_GROUPS}) { Get-ADGroupMember $groupe -Recursive | ForEach-Object { "$groupe : $($_.SamAccountName)" } }`;
const CHECKUP = 'C:\\Administration\\domaine.ps1';
const REPORT = 'C:\\Administration\\domaine.txt';

export const PART_SEVEN_CHAPTER_THIRTY_ONE: readonly TutorialStep[] = [
  domain('ch31-visite', [
    "Add-ADGroupMember 'Domain Admins' paul",
    'Set-ADUser paul -PasswordNeverExpires $true',
    `New-ADUser assistance -DisplayName 'Assistance' -UserPrincipalName assistance@arpege.lan -Path "${STAFF_UNIT}" -AccountPassword (Read-Host "Mot de passe" -AsSecureString) -Enabled $true`,
    "Add-ADGroupMember 'Enterprise Admins' assistance",
    `Set-GPLink '${GPO}' -Target '${OFFICES}' -LinkEnabled No | Out-Null`,
  ].join('\n'), [/Mot de passe/], { typed: 'Azerty12345678' }),
  administrator('ch31-visite-poste', 'PC-COMPTA', "Add-LocalGroupMember Administrators ARPEGE\\marie\nRemove-Item 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient' -Recurse\ngpupdate /force\nRestart-Service Dnscache -Force", [/completed successfully/], { forbids: [FAILURE] }),
  domain('ch31-chefs', MEMBERS, [/^Domain Admins : paul$/m, /^Enterprise Admins : assistance$/m, /^Domain Admins : adm-domaine$/m]),
  domain('ch31-eternels', 'Search-ADAccount -PasswordNeverExpires -UsersOnly | Format-Table Name,Enabled\nGet-ADUser assistance -Properties whenCreated | Format-List Name,Enabled,DistinguishedName,whenCreated', [/^paul\s+True/m, /^DistinguishedName\s*: CN=assistance,OU=Personnel/m]),
  administrator('ch31-poste', 'PC-COMPTA', 'gpresult /r /scope computer\nGet-LocalGroupMember Administrators | Format-Table Name\nGet-NetUDPEndpoint -LocalPort 5355,5353 | Format-Table LocalPort', [/^\s+Postes - LAPS$/m, /^ARPEGE\\marie\s*$/m, /5355/], { forbids: [/Postes - protections/] }),
  domain('ch31-heritage', `(Get-GPInheritance '${OFFICES}').GpoLinks | Format-Table DisplayName,Enabled,Order`, [/^Postes - protections\s+False/m]),
  domain('ch31-reparer', [
    'Disable-ADAccount assistance',
    "Remove-ADGroupMember 'Enterprise Admins' assistance -Confirm:$false",
    "Remove-ADGroupMember 'Domain Admins' paul -Confirm:$false",
    'Set-ADUser paul -PasswordNeverExpires $false',
    `Set-GPLink '${GPO}' -Target '${OFFICES}' -LinkEnabled Yes | Out-Null`,
    MEMBERS,
  ].join('\n'), [/^Domain Admins : Administrator$/m], { forbids: [FAILURE, /paul/, /assistance/] }),
  administrator('ch31-reparer-poste', 'PC-COMPTA', 'Remove-LocalGroupMember Administrators ARPEGE\\marie\ngpupdate /force\nGet-NetUDPEndpoint | Where-Object LocalPort -in 5353,5355\ngpresult /r /scope computer', [/Postes - protections/], { forbids: [/^\s+535[35]\s*$/m] }),
  domain('ch31-embauche', `New-ADUser hugo -DisplayName 'Hugo Perrin' -UserPrincipalName hugo@arpege.lan -Path "${STAFF_UNIT}" -AccountPassword (Read-Host "Mot de passe provisoire" -AsSecureString) -ChangePasswordAtLogon $true -Enabled $true\nAdd-ADGroupMember GG-Comptabilite hugo\nGet-ADGroupMember GG-Comptabilite | Format-Table name`, [/^hugo\s*$/m], { typed: 'Bienvenue-au-cabinet-Hugo' }),
  domain('ch31-controle', [
    'New-Item -ItemType Directory C:\\Administration | Out-Null',
    'icacls C:\\Administration /inheritance:r /grant "Administrators:(OI)(CI)F" /grant "SYSTEM:(OI)(CI)F" | Out-Null',
    `$chefs = ${MEMBERS}\n$chefs | Set-Content C:\\Administration\\chefs.txt`,
    `@'\n$chefs = ${MEMBERS}\n$ecarts = Compare-Object (Get-Content C:\\Administration\\chefs.txt) $chefs\n"Chefs en plus ou en moins : $($ecarts.InputObject -join ', ')"\n"Mots de passe eternels    : $((Search-ADAccount -PasswordNeverExpires -UsersOnly).Name -join ', ')"\n$liens = (Get-GPInheritance '${OFFICES}').GpoLinks | Where-Object { -not $_.Enabled }\n"Strategies debranchees    : $($liens.DisplayName -join ', ')"\n'@ | Set-Content ${CHECKUP}`,
    `pwsh -File ${CHECKUP}`,
  ].join('\n'), [/^Chefs en plus ou en moins :\s*$/m, /^Strategies debranchees\s+:\s*$/m]),
  domain('ch31-planifier', [
    `$action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command ${CHECKUP} > ${REPORT}"`,
    '$heure = New-ScheduledTaskTrigger -Daily -At 6am',
    'Register-ScheduledTask -TaskName Arpege-Domaine -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Out-Null',
    "Add-ADGroupMember 'Schema Admins' depannage",
  ].join('\n'), [SILENT]),
  domain('ch31-lendemain', `Get-Content ${REPORT}\nRemove-ADGroupMember 'Schema Admins' depannage -Confirm:$false\npwsh -File ${CHECKUP}`, [/^Chefs en plus ou en moins : Schema Admins : depannage$/m, /^Chefs en plus ou en moins :\s*$/m], { advanceMs: 86_400_000 }),
  administrator('ch31-marie', 'PC-COMPTA', `${AS_MARIE}\nGet-Content \\\\SRV-ARPEGE\\Compta\\clients.csv\nexit`, [/Boulangerie Dupain/], { typed: HARDENED_PASSWORDS.marie, forbids: [FAILURE] }),
  attackerAs('ch31-pirate', 'user', `nmap -Pn ${controller}`, [/1000 filtered/], { forbids: [/\/tcp\s+open/] }),
];
