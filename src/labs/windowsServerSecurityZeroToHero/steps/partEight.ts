import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, DOMAIN_PASSWORDS, HARDENED_PASSWORDS } from '../plan';
import { administrator, attackerAs, linux, powershell, server } from './builders';
import { configure, router, ROUTER_ENABLE } from './partFive';
import { reach, reached } from './partThreeFirewall';
import { ENABLED_RULES, INVENTORY, LISTENING_PORTS } from './baseline';

const MINUTE = 60_000;
const SILENT = /^\s*$/;
const FAILURE = /not recognized|does not exist|HRESULT|Cannot /;
const DATA_PASSWORD = 'Dix-ans-de-dossiers-clos-12';

const sound = (id: string, input: string, expects: readonly RegExp[], extra: Parameters<typeof server>[3] = {}): TutorialStep =>
  server(id, input, expects, { forbids: [FAILURE], ...extra });

const SECOURS = "$secours = ((Get-BitLockerVolume D:).KeyProtector | Where-Object KeyProtectorType -eq 'RecoveryPassword').RecoveryPassword";

export const PART_EIGHT_CHAPTER_THIRTY_TWO: readonly TutorialStep[] = [
  server('ch32-absente', 'Get-WindowsFeature BitLocker\nGet-BitLockerVolume', [/^\[ \] BitLocker Drive Encryption\s+BitLocker\s+Available$/m, /'Get-BitLockerVolume' is not recognized/]),
  sound('ch32-installer', 'Install-WindowsFeature BitLocker -IncludeManagementTools\nGet-WindowsFeature BitLocker', [/^True\s+Yes\s+SuccessRest/m, /InstallPending$/m]),
  sound('ch32-redemarrer', 'Restart-Computer', [SILENT]),
  sound('ch32-volumes', 'Get-BitLockerVolume', [/^OperatingSystem C:\s+100\.00 FullyDecrypted\s+0\s+\{\}\s+Off$/m, /^Data\s+D:\s+50\.00 FullyDecrypted\s+0\s+\{\}\s+Off$/m]),
  sound('ch32-archives', 'New-Item -ItemType Directory D:\\Archives | Out-Null\nCopy-Item C:\\Compta\\clients.csv D:\\Archives\\clients-2015.csv\nGet-Content D:\\Archives\\clients-2015.csv', [/;/]),
  sound('ch32-chiffrer-donnees', '$mdp = Read-Host "Mot de passe du disque D" -AsSecureString\nEnable-BitLocker -MountPoint D: -PasswordProtector -Password $mdp', [/^Data\s+D:\s+50\.00 EncryptionInProgress\s+0\s+\{Password\}\s+(False\s+)?Off$/m], { typed: DATA_PASSWORD }),
  sound('ch32-progression', 'Get-BitLockerVolume D:', [/EncryptionInProgress\s+40\s/], { advanceMs: 10 * MINUTE }),
  sound('ch32-secours', 'Add-BitLockerKeyProtector -MountPoint D: -RecoveryPasswordProtector', [/Save this numerical recovery password/, /(\d{6}-){7}\d{6}/, /\{Password, RecoveryPas/]),
  sound('ch32-fini', 'Get-BitLockerVolume D: | Format-List', [/^VolumeStatus\s+: FullyEncrypted$/m, /^ProtectionStatus\s+: On$/m, /^KeyProtector\s+: \{Password, RecoveryPassword\}$/m], { advanceMs: 15 * MINUTE }),
  server('ch32-verrouiller', 'Lock-BitLocker D: -ForceDismount\nGet-Content D:\\Archives\\clients-2015.csv\nGet-PSDrive -PSProvider FileSystem', [/Cannot find drive\. A drive with the name 'D' does not exist\./]),
  server('ch32-verrou-cmd', 'cmd /c dir D:\\', [/This drive is locked by BitLocker Drive Encryption/]),
  sound('ch32-verrou-etat', 'manage-bde -status D:', [/^Volume D: \[Label Unknown\]$/m, /^ {4}Lock Status: {10}Locked$/m, /^ {4}Size: {17}Unknown GB$/m]),
  server('ch32-voleur', 'Unlock-BitLocker D: -Password (ConvertTo-SecureString "cabinet2024" -AsPlainText -Force)\nUnlock-BitLocker D: -RecoveryPassword 123456-123456-123456-123456-123456-123456-123456-123456', [/0x80310027/, /0x80310035/]),
  sound('ch32-ouvrir', '$mdp = Read-Host "Mot de passe du disque D" -AsSecureString\nUnlock-BitLocker D: -Password $mdp | Out-Null\nGet-Content D:\\Archives\\clients-2015.csv', [/;/], { typed: DATA_PASSWORD }),
  sound('ch32-essai-secours', `${SECOURS}\nLock-BitLocker D: -ForceDismount | Out-Null\nmanage-bde -unlock D: -RecoveryPassword $secours\n(Get-BitLockerVolume D:).LockStatus`, [/The password successfully unlocked volume D:\./, /^Unlocked$/m]),
  sound('ch32-chiffrer-systeme', 'Add-BitLockerKeyProtector C: -RecoveryPasswordProtector | Out-Null\nEnable-BitLocker C: -TpmProtector -SkipHardwareTest', [/EncryptionInProgress/, /\{RecoveryPassword, Tpm\}/]),
  server('ch32-auto-trop-tot', 'Enable-BitLockerAutoUnlock D:', [/0x80310020/]),
  sound('ch32-auto', '(Get-BitLockerVolume C:).VolumeStatus\nEnable-BitLockerAutoUnlock D:', [/^FullyEncrypted$/m, /True\s+On$/m], { advanceMs: 55 * MINUTE }),
  sound('ch32-second-redemarrage', 'Restart-Computer', [SILENT]),
  sound('ch32-apres', 'Get-BitLockerVolume\nTest-Path D:\\Archives\\clients-2015.csv', [/^OperatingSystem .* On$/m, /^Data .* True\s+On$/m, /^True$/m]),
  sound('ch32-suspendre', "Suspend-BitLocker -MountPoint C: -RebootCount 1 | Format-List MountPoint,VolumeStatus,ProtectionStatus\nmanage-bde -status C: | Select-String 'Status'", [/^ProtectionStatus : Off$/m, /Protection Off \(1 reboots left\)/]),
  sound('ch32-reprise-redemarrage', 'Restart-Computer', [SILENT]),
  sound('ch32-reprise', '(Get-BitLockerVolume C:).ProtectionStatus', [/^On$/m]),
  sound('ch32-journal', "Get-WinEvent -LogName 'Microsoft-Windows-BitLocker/BitLocker Management' | Format-Table Id,TimeCreated", [/^775\s/m]),
  sound('ch32-bilan', 'Get-BitLockerVolume | Format-Table MountPoint,VolumeStatus,ProtectionStatus', [/^C:\s+FullyEncrypted\s+On/m, /^D:\s+FullyEncrypted\s+On/m]),
  sound('ch32-exo-verrou', 'Lock-BitLocker D: -ForceDismount | Out-Null\nTest-Path D:\\Archives\\clients-2015.csv\nRestart-Computer', [/^False$/m]),
  sound('ch32-exo-reveil', 'Test-Path D:\\Archives\\clients-2015.csv\nGet-BitLockerVolume D: | Format-List MountPoint,LockStatus,AutoUnlockEnabled', [/^True$/m, /^LockStatus\s*: Unlocked$/m]),
  sound('ch32-exo-protecteurs', 'Get-BitLockerVolume | Format-List MountPoint,KeyProtector', [/^KeyProtector\s*: \{RecoveryPassword, Tpm\}$/m, /^KeyProtector\s*: \{Password, RecoveryPassword/m]),
];

const SITE = 'srv-arpege.arpege.lan';
const AUTHENTICATION = '/system.webServer/security/authentication';
const AGENDA_SITE = "'IIS:\\Sites\\Agenda'";
const NOBODY = 'julien:Bidon-2024';
const STATUS = `curl.exe -s -o NUL -w "%{http_code} %{ssl_verify_result}" https://${SITE}/`;
const trustAgenda = `Import-Certificate -FilePath $HOME\\agenda.cer -CertStoreLocation Cert:\\LocalMachine\\Root`;
const s = ARPEGE.servers;

export const PART_EIGHT_CHAPTER_THIRTY_THREE: readonly TutorialStep[] = [
  sound('ch33-role', 'Install-WindowsFeature Web-Server,Web-Basic-Auth -IncludeManagementTools\nGet-Website', [/^True\s+No\s+Success/m, /^Default Web Site 1\s+Started/m]),
  sound('ch33-agenda', 'Remove-Website "Default Web Site"\nNew-Item -ItemType Directory C:\\Agenda | Out-Null\nSet-Content C:\\Agenda\\index.html "<h1>Agenda</h1><p>10 h : controle fiscal de M. Dubois</p>"\nNew-Website -Name Agenda -PhysicalPath C:\\Agenda -Port 80', [/^Agenda \d\s+Started C:\\Agenda\s+http \*:80:$/m]),
  sound('ch33-mot-de-passe', [
    `Set-WebConfigurationProperty -Filter ${AUTHENTICATION}/anonymousAuthentication -Name enabled -Value False -PSPath ${AGENDA_SITE}`,
    `Set-WebConfigurationProperty -Filter ${AUTHENTICATION}/basicAuthentication -Name enabled -Value True -PSPath ${AGENDA_SITE}`,
    "$cabinet = '192.168.10.0/24','192.168.20.0/24'",
    'New-NetFirewallRule -Name Arpege-Web -DisplayName "Agenda du cabinet" -Direction Inbound -Protocol TCP -LocalPort 80,443 -RemoteAddress $cabinet -Action Allow | Out-Null',
    'curl.exe -s -o NUL -w "%{http_code}" http://localhost/',
  ].join('\n'), [/^401$/m]),
  powershell('ch33-ecoute', 'PC-ADMIN', `curl.exe -v -u ${NOBODY} http://${SITE}/`, [/^> Authorization: Basic anVsaWVuOkJpZG9uLTIwMjQ=$/m]),
  powershell('ch33-decoder', 'PC-ADMIN', "[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('anVsaWVuOkJpZG9uLTIwMjQ='))", [/^julien:Bidon-2024$/m]),
  sound('ch33-certificat', `$cert = New-SelfSignedCertificate -DnsName ${SITE} -CertStoreLocation Cert:\\LocalMachine\\My\n$cert | Format-List Subject,Issuer,NotBefore,NotAfter,Thumbprint,HasPrivateKey`, [/^Subject\s+: CN=srv-arpege\.arpege\.lan$/m, /^HasPrivateKey : True$/m]),
  server('ch33-liaison-vide', 'New-WebBinding -Name Agenda -Protocol https -Port 443\nGet-WebBinding -Name Agenda\ncurl.exe -k https://localhost/', [/^https\s+\*:443:\s*$/m, /^curl: \(35\)/m]),
  sound('ch33-attacher', '$liaison = Get-WebBinding -Name Agenda -Protocol https\n$liaison.AddSslCertificate($cert.Thumbprint, "My")\nnetsh http show sslcert\ncurl.exe -k -s -o NUL -w "%{http_code}" https://localhost/', [/IP:port\s+: 0\.0\.0\.0:443/, /^401$/m]),
  administrator('ch33-mefiance', 'PC-ADMIN', `curl.exe https://${SITE}/`, [/^curl: \(60\) SSL certificate problem: self-signed certificate$/m]),
  sound('ch33-exporter', 'Export-Certificate -Cert $cert -FilePath C:\\Users\\adm-tech\\agenda.cer | Out-Null\nGet-Content C:\\Users\\adm-tech\\agenda.cer', [/^-----BEGIN CERTIFICATE-----$/m], { forbids: [/PRIVATE KEY/, FAILURE] }),
  administrator('ch33-confiance', 'PC-ADMIN', `$serveur = New-PSSession -ComputerName SRV-ARPEGE -UseSSL -Credential SRV-ARPEGE\\adm-tech\nCopy-Item -FromSession $serveur C:\\Users\\adm-tech\\agenda.cer $HOME\\agenda.cer\nRemove-PSSession $serveur\n${trustAgenda}\n${STATUS}`, [/^[0-9A-F]{40}\s+CN=srv-arpege\.arpeg/m, /^401 0$/m], { typed: HARDENED_PASSWORDS.technician, forbids: [FAILURE] }),
  administrator('ch33-autre-nom', 'PC-ADMIN', `curl.exe https://${s.windows}/`, [/^curl: \(60\) SSL: no alternative certificate subject name matches target/m]),
  administrator('ch33-chiffre', 'PC-ADMIN', `curl.exe -v -u ${NOBODY} https://${SITE}/`, [/TLSv1\.3/, /SSL certificate verify ok/, /^> Authorization: Basic/m]),
  linux('ch33-versions', 'SRV-SAUVEGARDE', `openssl s_client -connect ${s.windows}:443 -tls1_1 -cipher 'DEFAULT@SECLEVEL=0' </dev/null 2>&1 | grep -E 'alert|Protocol'\nopenssl s_client -connect ${s.windows}:443 -tls1_2 </dev/null 2>&1 | grep -E 'alert|New,'`, [/alert protocol version/, /TLSv1\.2/]),
  linux('ch33-openssl', 'SRV-SAUVEGARDE', `openssl s_client -connect ${s.windows}:443 </dev/null 2>/dev/null | openssl x509 -noout -subject -issuer -dates`, [/^subject=CN = srv-arpege\.arpege\.lan$/m, /^notAfter=/m]),
  powershell('ch33-compta-bloquee', 'PC-COMPTA', reach('80,443'), [reached(80, false), reached(443, false)]),
  router('ch33-routeur', 'enable\n' + configure(`ip access-list extended DEPUIS-BUREAUX\n90 permit tcp 192.168.10.0 0.0.0.255 host ${s.windows} eq 443`) + '\nwrite memory\nshow access-lists DEPUIS-BUREAUX', [/^ {4}90 permit tcp 192\.168\.10\.0 0\.0\.0\.255 host 192\.168\.20\.10 eq 443/m, /\[OK\]/], { typed: ROUTER_ENABLE }),
  administrator('ch33-distribuer', 'PC-ADMIN', '$compta = New-PSSession -ComputerName PC-COMPTA -Credential ARPEGE\\depannage\nCopy-Item -ToSession $compta $HOME\\agenda.cer C:\\Users\\Public\\agenda.cer\nInvoke-Command -Session $compta { Import-Certificate -FilePath C:\\Users\\Public\\agenda.cer -CertStoreLocation Cert:\\LocalMachine\\Root }\nRemove-PSSession $compta', [/^[0-9A-F]{40}\s+CN=srv-arpege\.arpeg/m], { typed: DOMAIN_PASSWORDS.support, forbids: [FAILURE] }),
  powershell('ch33-compta', 'PC-COMPTA', STATUS, [/^401 0$/m]),
  sound('ch33-fermer-http', 'Get-WebBinding -Name Agenda -Protocol http | Remove-WebBinding\nGet-Website\n(Get-NetTCPConnection -State Listen | Where-Object LocalPort -in 80,443).LocalPort', [/^Agenda \d\s+Started C:\\Agenda\s+https \*:443:$/m, /^443$/m], { forbids: [/^80$/m, FAILURE] }),
  sound('ch33-expiration', 'Get-ChildItem Cert:\\LocalMachine\\My | Format-Table Subject,NotAfter\nGet-ChildItem Cert:\\LocalMachine\\My | Where-Object NotAfter -lt (Get-Date).AddDays(30)', [/^CN=srv-arpege\.arpege\.lan\s+\d+\/\d+\/\d{4}/m]),
  sound('ch33-controle', `pwsh -File ${INVENTORY}\\controle.ps1`, [/^Ports modifies\s+: .*443/m, /^Regles modifiees\s+: .*Arpege-Web/m]),
  sound('ch33-photo', `Set-NetFirewallRule -Name Arpege-Web -LocalPort 443\n${LISTENING_PORTS} | Set-Content ${INVENTORY}\\ports.txt\n${ENABLED_RULES} | Set-Content ${INVENTORY}\\regles.txt\nGet-Service | Select-Object Name,Status,StartType,UserName,BinaryPathName | Export-Csv ${INVENTORY}\\services.csv\npwsh -File ${INVENTORY}\\controle.ps1`, [/^Services modifies\s+:\s*$/m, /^Ports modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m]),
  attackerAs('ch33-pirate', 'user', `nmap -Pn -p 80,443 ${s.windows}`, [/^80\/tcp\s+filtered/m, /^443\/tcp\s+filtered/m]),
  administrator('ch33-exo-panne', 'PC-ADMIN', `Get-ChildItem Cert:\\LocalMachine\\Root | Where-Object Subject -eq 'CN=${SITE}' | Remove-Item\ncurl.exe https://${SITE}/`, [/^curl: \(60\) SSL certificate problem/m]),
  administrator('ch33-exo-reparer', 'PC-ADMIN', `(Get-PfxCertificate $HOME\\agenda.cer).Thumbprint\n${trustAgenda}\n${STATUS}`, [/^[0-9A-F]{40}\s+CN=srv-arpege\.arpeg/m, /^401 0$/m], { forbids: [FAILURE] }),
  sound('ch33-exo-dates', 'foreach ($jours in 30,400) { "$jours jours : $((Get-ChildItem Cert:\\LocalMachine\\My | Where-Object NotAfter -lt (Get-Date).AddDays($jours)).Subject -join ", ")" }', [/^30 jours :\s*$/m, /^400 jours : CN=SRV-ARPEGE, CN=srv-arpege\.arpege\.lan$/m]),
];

const VAULT = `${INVENTORY}\\coffre.ps1`;
const VAULT_REPORT = `${INVENTORY}\\coffre.txt`;
const LEAK = 'C:\\Compta\\cles-disque.txt';
const HTTPS_BINDING = '$liaison = Get-WebBinding -Name Agenda -Protocol https';
const RECOVERY_KEY = "(Get-BitLockerVolume D:).KeyProtector | Where-Object KeyProtectorType -eq 'RecoveryPassword'";
const CERTIFICATES = 'Get-ChildItem Cert:\\LocalMachine\\My | Format-Table Subject,NotAfter,Thumbprint';

export const PART_EIGHT_CHAPTER_THIRTY_FOUR: readonly TutorialStep[] = [
  sound('ch34-demenageur', [
    `$cle = ${RECOVERY_KEY}`,
    `Set-Content ${LEAK} "Disque D: $($cle.RecoveryPassword)"`,
    'Suspend-BitLocker C: -RebootCount 0 | Out-Null',
    'Disable-BitLockerAutoUnlock D: | Out-Null',
    'New-WebBinding -Name Agenda -Protocol http -Port 80',
    'Set-NetFirewallRule -Name Arpege-Web -LocalPort 80,443',
    '$neuf = New-SelfSignedCertificate -DnsName agenda -CertStoreLocation Cert:\\LocalMachine\\My',
    HTTPS_BINDING,
    '$liaison.RemoveSslCertificate()',
    '$liaison.AddSslCertificate($neuf.Thumbprint, "My")',
    'Restart-Computer',
  ].join('\n'), [SILENT]),
  powershell('ch34-marie', 'PC-COMPTA', `curl.exe https://${SITE}/\ncurl.exe -s -o NUL -w "%{http_code}" http://${SITE}/`, [/^curl: \(60\) SSL certificate problem: self-signed certificate$/m]),
  server('ch34-etat', 'Get-ChildItem D:\\Archives\nGet-BitLockerVolume\nmanage-bde -status C:', [/Cannot find drive/, /^OperatingSystem C:.* Off$/m, /Protection Off/]),
  sound('ch34-disques', 'Resume-BitLocker C: | Out-Null\nUnlock-BitLocker D: -Password (Read-Host "Mot de passe du disque D" -AsSecureString) | Out-Null\nEnable-BitLockerAutoUnlock D: | Out-Null\nGet-ChildItem D:\\Archives\nGet-BitLockerVolume', [/clients-2015\.csv/, /^OperatingSystem C:.* On$/m, /^Data\s+D:.* True\s+On$/m], { typed: DATA_PASSWORD }),
  sound('ch34-fuite', `Get-ChildItem C:\\Compta,C:\\Agenda,C:\\Users,C:\\Administration -Recurse -File | Select-String '(\\d{6}-){7}\\d{6}' | Format-Table Filename,LineNumber\nicacls ${LEAK}`, [/^cles-disque\.txt\s+1$/m, /cles-disque\.txt .*:/]),
  sound('ch34-nouvelle-cle', `$ancienne = ${RECOVERY_KEY}\nAdd-BitLockerKeyProtector D: -RecoveryPasswordProtector | Out-Null\nRemove-BitLockerKeyProtector D: -KeyProtectorId $ancienne.KeyProtectorId | Out-Null\nRemove-Item ${LEAK}\n$nouvelle = ${RECOVERY_KEY}\n$nouvelle | Format-List KeyProtectorId,RecoveryPassword`, [/^RecoveryPassword : (\d{6}-){7}\d{6}$/m]),
  server('ch34-essai', 'Lock-BitLocker D: -ForceDismount | Out-Null\nUnlock-BitLocker D: -RecoveryPassword $ancienne.RecoveryPassword\nUnlock-BitLocker D: -RecoveryPassword $nouvelle.RecoveryPassword', [/0x80310027/, /^Data\s+D:.* On$/m]),
  sound('ch34-liaisons', `Get-WebBinding -Name Agenda\n(Get-NetFirewallRule -Name Arpege-Web | Get-NetFirewallPortFilter).LocalPort\n(Get-WebBinding -Name Agenda -Protocol https).certificateHash\n${CERTIFICATES}`, [/^http\s+\*:80:/m, /^80$/m, /^CN=agenda\s/m, /^CN=srv-arpege\.arpege\.lan\s/m]),
  sound('ch34-reparer-site', `$bon = Get-ChildItem Cert:\\LocalMachine\\My | Where-Object Subject -eq 'CN=${SITE}'\n${HTTPS_BINDING}\n$liaison.RemoveSslCertificate()\n$liaison.AddSslCertificate($bon.Thumbprint, "My")\nGet-WebBinding -Name Agenda -Protocol http | Remove-WebBinding\nSet-NetFirewallRule -Name Arpege-Web -LocalPort 443\nGet-ChildItem Cert:\\LocalMachine\\My | Where-Object Subject -eq 'CN=agenda' | Remove-Item\nGet-Website\n${CERTIFICATES}`, [/^Agenda \d\s+Started C:\\Agenda\s+https \*:443:$/m], { forbids: [FAILURE, /^CN=agenda\s/m] }),
  administrator('ch34-poste', 'PC-COMPTA', 'Get-BitLockerVolume\nAdd-BitLockerKeyProtector C: -RecoveryPasswordProtector\nEnable-BitLocker C: -TpmProtector -SkipHardwareTest | Out-Null', [/FullyDecrypted/, /(\d{6}-){7}\d{6}/], { forbids: [FAILURE] }),
  administrator('ch34-poste-fini', 'PC-COMPTA', 'Get-BitLockerVolume', [/^OperatingSystem C:\s+\S+ FullyEncrypted\s+100\s.* On$/m], { advanceMs: 90 * MINUTE }),
  sound('ch34-controle', [
    `@'\n"Disques non proteges     : $((Get-BitLockerVolume | Where-Object ProtectionStatus -ne 'On').MountPoint -join ', ')"\n"Sites en clair           : $((Get-WebBinding -Protocol http).bindingInformation -join ', ')"\n"Certificats a renouveler : $((Get-ChildItem Cert:\\LocalMachine\\My | Where-Object NotAfter -lt (Get-Date).AddDays(30)).Subject -join ', ')"\n'@ | Set-Content ${VAULT}`,
    `pwsh -File ${VAULT}`,
  ].join('\n'), [/^Disques non proteges\s+:\s*$/m, /^Sites en clair\s+:\s*$/m, /^Certificats a renouveler :\s*$/m]),
  sound('ch34-planifier', [
    `$action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command ${VAULT} > ${VAULT_REPORT}"`,
    '$heure = New-ScheduledTaskTrigger -Daily -At 6am',
    'Register-ScheduledTask -TaskName Arpege-Coffre -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Out-Null',
    'Suspend-BitLocker C: -RebootCount 0 | Out-Null',
    'Start-ScheduledTask Arpege-Coffre',
  ].join('\n'), [SILENT]),
  sound('ch34-rapport', `Get-Content ${VAULT_REPORT}\nResume-BitLocker C: | Out-Null\npwsh -File ${VAULT}\npwsh -File ${INVENTORY}\\controle.ps1`, [/^Disques non proteges\s+: C:$/m, /^Disques non proteges\s+:\s*$/m, /^Ports modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m], { advanceMs: MINUTE }),
  powershell('ch34-marie-retour', 'PC-COMPTA', `${STATUS}\ncurl.exe --connect-timeout 2 http://${SITE}/`, [/^401 0$/m, /^curl: \(7\) Failed to connect/m]),
  attackerAs('ch34-pirate', 'user', `nmap -Pn ${s.windows}\ncurl -k --connect-timeout 2 https://${s.windows}/`, [/curl: \(28\)/]),
];
