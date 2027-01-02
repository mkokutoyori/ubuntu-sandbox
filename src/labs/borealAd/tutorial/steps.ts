import type { TutorialStep } from '@/labs/tutorial/engine';
import { DOMAIN_PASSWORD, EMPLOYEES, LYON, OU_ROOT, PARIS, SHARES, SITE_LINK } from '../plan';

type Extra = Pick<TutorialStep, 'forbids' | 'capture' | 'head' | 'tail' | 'advanceMs' | 'user'>;

const ps = (id: string, device: string, input: string, expects: readonly RegExp[], extra: Extra = {}): TutorialStep =>
  ({ id, device, kind: 'powershell', input, expects, ...extra });

const sh = (id: string, device: string, input: string, expects: readonly RegExp[], extra: Extra = {}): TutorialStep =>
  ({ id, device, kind: 'shell', input, expects, ...extra });

const ios = (id: string, device: string, input: string, expects: readonly RegExp[], extra: Extra = {}): TutorialStep =>
  ({ id, device, kind: 'ios', input, expects, ...extra });

const SAFE = (text: string): string => `(ConvertTo-SecureString "${text}" -AsPlainText -Force)`;
const CREDENTIAL = `"Administrator:${DOMAIN_PASSWORD}"`;
const [COMPTA, RH, IT] = EMPLOYEES;
const FIRST = (sam: string): string => sam;

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  ps('carte-dc1', 'DC1', 'hostname\nipconfig\nGet-WindowsFeature | Where-Object Installed', [/DC1/, /10\.30\.10\.10/]),
  ps('carte-routeur', 'DC1', `ping -n 2 ${PARIS.gateway}\nping -n 2 ${LYON.dc2}`, [/Reply from 10\.30\.10\.1/, /Reply from 10\.30\.20\.10/]),
  ios('carte-r-boreal', 'R-BOREAL', 'show ip interface brief', [/GigabitEthernet0\/0\s+10\.30\.10\.1/, /GigabitEthernet0\/1\s+10\.30\.20\.1/]),

  ps('role-ad', 'DC1', 'Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools', [/Success/, /Active Directory Domain Services/]),
  ps('mot-de-passe-dc1', 'DC1', `Set-LocalUser -Name Administrator -Password ${SAFE(DOMAIN_PASSWORD)}\nGet-LocalUser -Name Administrator`, [/Administrator\s+True/]),
  ps('foret', 'DC1', `Install-ADDSForest -DomainName boreal.local -DomainNetBiosName BOREAL -SafeModeAdministratorPassword ${SAFE(DOMAIN_PASSWORD)} -Force:$true`, [/Success/]),
  ps('verif-foret', 'DC1', 'Get-ADDomain\nGet-ADForest\nGet-ADDomainController -Filter *', [/DNSRoot\s*:\s*boreal\.local/, /ForestMode\s*:/, /Name\s*:\s*DC1/]),
  ps('dcdiag-dc1', 'DC1', 'dcdiag', [/passed test Connectivity/, /passed test Advertising/]),
  ps('fsmo', 'DC1', 'netdom query fsmo', [/Schema master\s+DC1\.boreal\.local/, /PDC\s+DC1\.boreal\.local/]),
  ps('dns-srv', 'DC1', 'Get-DnsServerResourceRecord -ZoneName boreal.local', [/_ldap\._tcp\.dc\._msdcs/, /_kerberos\._tcp\.dc\._msdcs/]),

  ps('sites', 'DC1', `New-ADReplicationSite -Name ${LYON.site}\nNew-ADReplicationSubnet -Name ${PARIS.network}/24 -Site ${PARIS.site}\nNew-ADReplicationSubnet -Name ${LYON.network}/24 -Site ${LYON.site}`, [/LYON/]),
  ps('lien-de-site', 'DC1', `New-ADReplicationSiteLink -Name ${SITE_LINK.name} -SitesIncluded ${PARIS.site},${LYON.site} -Cost ${SITE_LINK.cost} -ReplicationFrequencyInMinutes ${SITE_LINK.frequencyMinutes}\nGet-ADReplicationSite -Filter *\nGet-ADReplicationSubnet -Filter *`, [/PARIS-LYON/, /10\.30\.20\.0\/24/]),

  ps('role-ad-dc2', 'DC2', 'Install-WindowsFeature -Name AD-Domain-Services -IncludeManagementTools', [/Success/]),
  ps('promotion-dc2', 'DC2', `Install-ADDSDomainController -DomainName boreal.local -Credential ${CREDENTIAL} -Server ${PARIS.dc1} -InstallDns:$true -SiteName ${LYON.site} -SafeModeAdministratorPassword ${SAFE(DOMAIN_PASSWORD)} -Force:$true`, [/Success/]),
  ps('verif-dc2', 'DC2', 'Get-ADDomainController -Filter *\nrepadmin /showrepl\nrepadmin /replsummary', [/Site\s*:\s*LYON/, /Default-First-Site-Name\\DC1 via RPC/, /Replication Summary/]),

  ps('dns-dc2', 'DC1', 'Resolve-DnsName dc2.boreal.local\nping -n 1 dc2\nnltest /dclist:boreal.local', [/IPAddress\s*:\s*10\.30\.20\.10/, /Reply from 10\.30\.20\.10/, /DC2\.boreal\.local\s+\[DS\] Site: LYON/]),
  ps('ou-structure', 'DC1', `New-ADOrganizationalUnit -Name Boreal -Path "DC=boreal,DC=local"\n${['Utilisateurs', 'Postes', 'Serveurs', 'Groupes'].map((ou) => `New-ADOrganizationalUnit -Name ${ou} -Path "${OU_ROOT}"`).join('\n')}\nGet-ADOrganizationalUnit -Filter * -SearchBase "${OU_ROOT}"`, [/Utilisateurs/, /Postes/, /Serveurs/, /Groupes/], { forbids: [/Domain Controllers/] }),
  ps('groupes', 'DC1', `${['Compta', 'RH', 'IT'].map((d) => `New-ADGroup -Name GG-${d} -GroupScope Global -Path "OU=Groupes,${OU_ROOT}"`).join('\n')}\nGet-ADGroup -Filter "Name -like 'GG-*'"`, [/GG-Compta/, /GG-RH/, /GG-IT/]),
  ps('comptes', 'DC1', `${EMPLOYEES.map((e) => `New-ADUser -Name "${e.name}" -SamAccountName ${e.sam} -UserPrincipalName ${e.sam}@boreal.local -GivenName ${e.given} -Surname ${e.surname} -Department ${e.department} -Path "OU=Utilisateurs,${OU_ROOT}" -AccountPassword ${SAFE(e.password)} -Enabled $true`).join('\n')}\n${EMPLOYEES.map((e) => `Add-ADGroupMember -Identity GG-${e.department} -Members ${e.sam}`).join('\n')}\nGet-ADUser -Filter * -SearchBase "OU=Utilisateurs,${OU_ROOT}"\nGet-ADGroupMember -Identity GG-Compta`, [/SamAccountName\s*:\s*acompta/, /UserPrincipalName\s*:\s*acompta@boreal\.local/, /name\s*:\s*Awa Compta/]),
  ps('politique-mdp', 'DC1', 'Set-ADDefaultDomainPasswordPolicy -Identity boreal.local -MinPasswordLength 12 -ComplexityEnabled $true -LockoutThreshold 5\nGet-ADDefaultDomainPasswordPolicy', [/MinPasswordLength\s*:\s*12/, /LockoutThreshold\s*:\s*5/]),
  ps('filtres', 'DC1', `Get-ADUser -Filter "Department -eq 'RH'"\nGet-ADUser -Filter "SamAccountName -like 'a*' -and Department -eq 'Compta'"`, [/SamAccountName\s*:\s*rrh/, /SamAccountName\s*:\s*acompta/]),

  ps('replication-avant', 'DC2', 'Get-ADUser -Filter "SamAccountName -eq \'acompta\'"', [/^$/], { forbids: [/acompta/] }),
  ps('replication-15s', 'DC2', 'Get-ADUser -Filter "SamAccountName -eq \'acompta\'"', [/^$/], { advanceMs: 16_000, forbids: [/acompta/] }),
  ps('replication-15min', 'DC2', 'Get-ADUser -Filter "SamAccountName -eq \'acompta\'"', [/acompta/], { advanceMs: 15 * 60_000 }),
  ps('replication-forcee', 'DC1', 'repadmin /syncall /AdeP', [/SyncAll terminated with no errors\./]),

  ps('role-dhcp', 'DC1', `Install-WindowsFeature DHCP -IncludeManagementTools\nAdd-DhcpServerInDC -DnsName dc1.boreal.local -IPAddress ${PARIS.dc1}\nAdd-DhcpServerv4Scope -Name PARIS -StartRange ${PARIS.scope.start} -EndRange ${PARIS.scope.end} -SubnetMask 255.255.255.0\nSet-DhcpServerv4OptionValue -ScopeId ${PARIS.network} -Router ${PARIS.gateway} -DnsServer ${PARIS.dc1} -DnsDomain boreal.local\nAdd-DhcpServerv4Scope -Name LYON -StartRange ${LYON.scope.start} -EndRange ${LYON.scope.end} -SubnetMask 255.255.255.0\nSet-DhcpServerv4OptionValue -ScopeId ${LYON.network} -Router ${LYON.gateway} -DnsServer ${PARIS.dc1} -DnsDomain boreal.local\nGet-DhcpServerv4Scope`, [/PARIS/, /LYON/]),
  ios('relais-dhcp', 'R-BOREAL', `enable\nconfigure terminal\ninterface GigabitEthernet0/1\nip helper-address ${PARIS.dc1}\nend\nshow running-config interface GigabitEthernet0/1`, [/ip helper-address 10\.30\.10\.10/]),
  ps('bail-ws1', 'WS1', 'ipconfig /renew', [/IPv4 Address[ .]*: 10\.30\.10\.1\d\d/]),
  ps('bail-ws2', 'WS2', 'ipconfig /renew', [/IPv4 Address[ .]*: 10\.30\.20\.1\d\d/]),
  ps('baux-sur-dc1', 'DC1', `Get-DhcpServerv4Lease -ScopeId ${PARIS.network}\nGet-DhcpServerv4Lease -ScopeId ${LYON.network}`, [/10\.30\.10\.100/, /10\.30\.20\.100/]),

  ps('jonction', 'FS1', `Add-Computer -DomainName boreal.local -Credential ${CREDENTIAL} -Server ${PARIS.dc1}\nTest-ComputerSecureChannel\nnltest /dsgetdc:boreal.local`, [/True/, /DC: \\\\DC1\.boreal\.local/]),
  ps('jonction-postes', 'WS1', `Add-Computer -DomainName boreal.local -Credential ${CREDENTIAL} -Server ${PARIS.dc1}\nnltest /dsgetdc:boreal.local`, [/DC: \\\\DC1\.boreal\.local/]),
  ps('jonction-ws2', 'WS2', `Add-Computer -DomainName boreal.local -Credential ${CREDENTIAL} -Server ${PARIS.dc1}\nnltest /dsgetdc:boreal.local\nnltest /sc_query:boreal.local`, [/DC: \\\\DC2\.boreal\.local/, /Dc Site Name: LYON/, /Our Site Name: LYON/, /Trusted DC Name \\\\DC1\.boreal\.local/]),
  ps('ordinateurs', 'DC1', `Get-ADComputer -Filter *`, [/Name\s*:\s*FS1/, /Name\s*:\s*WS1/, /Name\s*:\s*WS2/]),
  ps('deplacer-ordinateurs', 'DC1', `Get-ADComputer -Filter "Name -like 'WS*'" | Move-ADObject -TargetPath "OU=Postes,${OU_ROOT}"\nGet-ADComputer -Identity FS1 | Move-ADObject -TargetPath "OU=Serveurs,${OU_ROOT}"\nGet-ADComputer -Filter * -SearchBase "OU=Postes,${OU_ROOT}"`, [/Name\s*:\s*WS1/, /Name\s*:\s*WS2/], { forbids: [/Name\s*:\s*FS1/] }),

  ps('fichiers-role', 'FS1', `Install-WindowsFeature FS-FileServer\n${SHARES.map((s) => `New-Item -ItemType Directory -Path ${s.path}\nNew-SmbShare -Name ${s.name} -Path ${s.path} -ChangeAccess BOREAL\\${s.group}`).join('\n')}\nGet-SmbShareAccess -Name Compta\nGet-SmbShareAccess -Name RH`, [/^Compta\s+\*\s+BOREAL\\GG-Compta\s+Allow\s+Change\s*$/m, /^RH\s+\*\s+BOREAL\\GG-RH\s+Allow\s+Change\s*$/m]),
  ps('ntfs-dossiers', 'FS1', `${SHARES.map((s) => `icacls ${s.path} /inheritance:r /grant "BUILTIN\\Administrators:(OI)(CI)F" /grant "BOREAL\\${s.group}:(OI)(CI)M"`).join('\n')}\nicacls C:\\Partages\\Compta\nSet-Content C:\\Partages\\Compta\\budget.txt "budget 2026"`, [/GG-Compta:\(OI\)\(CI\)\(M\)/, /BUILTIN\\Administrators:\(OI\)\(CI\)\(F\)/]),
  ps('acces-comptable', 'WS1', `net use Z: \\\\${PARIS.fs1}\\Compta /user:BOREAL\\${COMPTA.sam} ${COMPTA.password}\nnet use\nGet-Content Z:\\budget.txt\nSet-Content Z:\\note.txt "ecrit par la comptable"\nGet-Content Z:\\note.txt\nnet use Z: /delete`, [/The command completed successfully/, /Z:\s+\\\\10\.30\.10\.20\\Compta/, /budget 2026/, /ecrit par la comptable/, /Z: was deleted successfully/]),
  ps('refus-rh-sur-compta', 'WS1', `net use Y: \\\\${PARIS.fs1}\\Compta /user:BOREAL\\${RH.sam} ${RH.password}`, [/System error 5 has occurred/, /Access is denied/]),
  ps('acces-rh-sur-rh', 'WS1', `net use Y: \\\\${PARIS.fs1}\\RH /user:BOREAL\\${RH.sam} ${RH.password}\nnet use Y: /delete`, [/Y: was deleted successfully/]),

  ps('gpo-creation', 'DC1', `New-GPO -Name "Postes-Securises"\nNew-GPLink -Name "Postes-Securises" -Target "OU=Postes,${OU_ROOT}"\nSet-GPRegistryValue -Name "Postes-Securises" -Key "HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" -ValueName EnableSmartScreen -Type DWord -Value 1\nGet-GPO -All\nGet-GPInheritance -Target "OU=Postes,${OU_ROOT}"`, [/Postes-Securises/]),
  ps('gpo-application', 'WS1', 'gpupdate /force\ngpresult /r\nGet-ItemProperty "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\System" | Select-Object EnableSmartScreen', [/Postes-Securises/, /EnableSmartScreen/]),

  ps('mot-de-passe-oublie', 'DC1', `Set-ADAccountPassword -Identity ${IT.sam} -Reset -NewPassword ${SAFE('Nouveau@Bor3al1!')}\nDisable-ADAccount -Identity ${IT.sam}\nGet-ADUser -Identity ${IT.sam}\nEnable-ADAccount -Identity ${IT.sam}\nGet-ADUser -Identity ${IT.sam}`, [/Enabled\s*:\s*False/, /Enabled\s*:\s*True/]),
  ps('panne-replication', 'DC1', 'repadmin /options DC2 +DISABLE_INBOUND_REPL\nrepadmin /options DC2', [/Current DC Options: IS_GC DISABLE_INBOUND_REPL/]),
  ps('panne-creation', 'DC1', `New-ADUser -Name "Test Panne" -SamAccountName panne -AccountPassword ${SAFE('Panne@Bor3al12!')} -Enabled $true`, [/^$/]),
  ps('panne-constat', 'DC2', 'Get-ADUser -Filter "SamAccountName -eq \'panne\'"\nrepadmin /failcache', [/The destination server is currently rejecting replication requests\./], { advanceMs: 16 * 60_000, forbids: [/SamAccountName\s*:\s*panne/] }),
  ps('reparation-replication', 'DC1', 'repadmin /options DC2 -DISABLE_INBOUND_REPL\nrepadmin /syncall /AdeP', [/SyncAll terminated with no errors\./]),
  ps('reparation-constat', 'DC2', 'Get-ADUser -Filter "SamAccountName -eq \'panne\'"', [/SamAccountName\s*:\s*panne/]),
];
void FIRST; void IT;
