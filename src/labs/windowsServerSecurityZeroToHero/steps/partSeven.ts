import type { TutorialStep } from '@/labs/tutorial/engine';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';
import { ARPEGE, DOMAIN_PASSWORDS, HARDENED_PASSWORDS } from '../plan';
import { DOMAIN_SERVER, placeDomainServer } from '../domainServer';
import { administrator, dotted, server } from './builders';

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
  domain('ch27-ping', `hostname\nping ${ARPEGE.offices.accounting}`, [/^SRV-DOMAINE$/m, /Received = 4/]),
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
  domain('ch27-ports', '(Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique) -join " "\nGet-NetFirewallRule -Direction Inbound -Enabled True | Group-Object DisplayGroup | Format-Table Name,Count\nGet-NetFirewallProfile | Format-Table Name,DefaultInboundAction', [/88/]),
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
  administrator('ch30-changer', 'PC-ADMIN', 'runas /user:ARPEGE\\adm-domaine powershell\nSet-LapsADPasswordExpirationTime PC-COMPTA\nexit', [/PasswordReset/], { typed: DOMAIN_PASSWORDS.domainAdministrator }),
  administrator('ch30-nouveau', 'PC-COMPTA', "Invoke-LapsPolicyProcessing\nGet-WinEvent -LogName 'Microsoft-Windows-LAPS/Operational' -MaxEvents 5 | Format-Table Id,TimeCreated", [/^10020\s/m]),
  domain('ch30-table', "Get-ADComputer -Filter * -SearchBase 'OU=Postes,OU=Cabinet,DC=arpege,DC=lan' | ForEach-Object { Get-LapsADPassword $_.Name } | Format-Table ComputerName,PasswordUpdateTime,ExpirationTimestamp", [/^PC-COMPTA\s/m, /^PC-ADMIN\s/m]),
];
