import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { linux, powershell, server, serverAs } from './builders';

const { servers: s } = ARPEGE;
const SILENT = /^\s*$/;
const FAILURE = /not recognized|Exception|Cannot /;
const AUDIT_KEY = 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Policies\\System\\Audit';
const POLICY_BACKUP = 'C:\\Administration\\audit.csv';
const MINUTE_MS = 60_000;
const SECURITY = "LogName='Security'";
const smb = (account: string, password: string, commands: string): string =>
  `smbclient //${s.windows}/Compta -U '${account}%${password}' -c '${commands}'`;

export const PART_SIX_CHAPTER_TWENTY_FOUR: readonly TutorialStep[] = [
  server('ch24-enquete', `Get-WinEvent -FilterHashtable @{${SECURITY};Id=4663,4688,4698}`, [/No events were found/]),
  server('ch24-politique', 'auditpol /get "/category:Account Management,Detailed Tracking,Logon/Logoff,Object Access"', [/^\s+File System\s+No Auditing$/m, /^\s+Process Creation\s+No Auditing$/m, /^\s+Logon\s+Success and Failure$/m]),
  server('ch24-types', `Get-WinEvent -FilterHashtable @{${SECURITY};Id=4624} | Group-Object { $_.Properties[8].Value } | Sort-Object Count -Descending | Format-Table Count,Name`, [/^\s*\d+ 5\s*$/m]),
  server('ch24-session', `(Get-WinEvent -FilterHashtable @{${SECURITY};Id=4624} -MaxEvents 1).Message`, [/An account was successfully logged on/, /Logon Type:/]),
  server('ch24-privileges', `(Get-WinEvent -FilterHashtable @{${SECURITY};Id=4672} -MaxEvents 1).Message`, [/SeDebugPrivilege/]),
  server('ch24-compte', [
    "$secret = ConvertTo-SecureString 'Une-lampe-de-poche-1' -AsPlainText -Force",
    'New-LocalUser essai -Password $secret | Out-Null',
    'Add-LocalGroupMember Administrators essai',
    'Remove-LocalUser essai',
    `Get-WinEvent -FilterHashtable @{${SECURITY};Id=4720,4732,4726} -MaxEvents 3 | Format-Table TimeCreated,Id,Message`,
  ].join('\n'), [/4720 A user account was created/, /4732 A member was added/, /4726 A user account was deleted/], { forbids: [FAILURE] }),
  server('ch24-membre', `(Get-WinEvent -FilterHashtable @{${SECURITY};Id=4732} -MaxEvents 1).Message`, [/^\s+Group Name:\s+Administrators$/m, /^\s+Account Name:\s+Administrator$/m]),
  linux('ch24-verrou', 'SRV-SAUVEGARDE', `for i in 1 2 3 4 5 6; do ${smb('sophie', 'Compta2023', 'ls')}; done`, [/NT_STATUS_LOGON_FAILURE/, /NT_STATUS_ACCOUNT_LOCKED_OUT/]),
  server('ch24-verrouille', `(Get-WinEvent -FilterHashtable @{${SECURITY};Id=4740} -MaxEvents 1).Message\nnet user sophie /active:yes\nGet-WinEvent -FilterHashtable @{${SECURITY};Id=4767} -MaxEvents 1 | Format-Table TimeCreated,Id,Message`, [/^\s+Caller Computer Name:\s+SRV-SAUVEGARDE$/m, /4767 A user account was unlocked/]),
  server('ch24-activer', [
    'auditpol /set /subcategory:"Process Creation" /success:enable',
    'auditpol /set /subcategory:"Other Object Access Events" /success:enable',
    'auditpol /set /subcategory:"Security System Extension" /success:enable',
    `New-Item ${AUDIT_KEY} -Force | Out-Null`,
    `Set-ItemProperty ${AUDIT_KEY} ProcessCreationIncludeCmdLine_Enabled 1 -Type DWord`,
  ].join('\n'), [/The command was successfully executed/], { forbids: [FAILURE] }),
  server('ch24-processus', `net user support2 Un-secret-mal-garde-1 /add\nnet user support2 /delete\nGet-WinEvent -FilterHashtable @{${SECURITY};Id=4688} -MaxEvents 2 | ForEach-Object { "$($_.Properties[1].Value) : $($_.Properties[8].Value)" }`, [/^Administrator : "C:\\Windows\\System32\\net\.exe" user support2 Un-secret-mal-garde-1 \/add$/m]),
  server('ch24-tache', [
    '$action = New-ScheduledTaskAction -Execute notepad.exe',
    'Register-ScheduledTask Essai -Action $action | Out-Null',
    'Unregister-ScheduledTask Essai -Confirm:$false',
    `Get-WinEvent -FilterHashtable @{${SECURITY};Id=4698,4699} -MaxEvents 2 | ForEach-Object { "$($_.Id) $($_.Properties[1].Value) $($_.Properties[4].Value)" }`,
  ].join('\n'), [/^4699 Administrator \\Essai$/m, /^4698 Administrator \\Essai$/m]),
  server('ch24-fichiers', [
    'auditpol /set /subcategory:"File System" /success:enable /failure:enable',
    'Get-Content C:\\Compta\\clients.csv',
    `Get-WinEvent -FilterHashtable @{${SECURITY};Id=4663}`,
  ].join('\n'), [/Boulangerie Dupain/, /No events were found/]),
  server('ch24-sacl', [
    "$droits = 'ReadData,WriteData,Delete'",
    "$regle = New-Object System.Security.AccessControl.FileSystemAuditRule('Everyone',$droits,'ContainerInherit,ObjectInherit','None','Success,Failure')",
    '$acl = Get-Acl C:\\Compta -Audit',
    '$acl.AddAuditRule($regle)',
    'Set-Acl C:\\Compta $acl',
    '(Get-Acl C:\\Compta\\clients.csv -Audit).Audit | Format-List FileSystemRights,AuditFlags,IdentityReference,IsInherited',
  ].join('\n'), [/^IsInherited\s+: True$/m], { forbids: [FAILURE] }),
  linux('ch24-journee', 'SRV-SAUVEGARDE', [
    "echo 'devis;12' > devis.csv",
    smb('marie', HARDENED_PASSWORDS.marie, 'get clients.csv; put devis.csv'),
    smb('sophie', HARDENED_PASSWORDS.sophie, 'del devis.csv'),
  ].join('\n'), [/getting file \\clients\.csv/, /putting file devis\.csv/], { forbids: [/NT_STATUS/] }),
  server('ch24-qui', [
    "$sens = @{'0x1'='lit'; '0x6'='ecrit'; '0x10000'='efface'}",
    `Get-WinEvent -FilterHashtable @{${SECURITY};Id=4663} -MaxEvents 3 | Sort-Object RecordId | ForEach-Object { "$($_.TimeCreated) $($_.Properties[1].Value) $($sens[$_.Properties[9].Value]) $($_.Properties[6].Value)" }`,
  ].join('\n'), [/ marie lit C:\\Compta\\clients\.csv$/m, / marie ecrit C:\\Compta\\devis\.csv$/m, / sophie efface C:\\Compta\\devis\.csv$/m]),
  server('ch24-message', `(Get-WinEvent -FilterHashtable @{${SECURITY};Id=4663} -MaxEvents 1).Message`, [/^\s+Accesses:\s+DELETE$/m, /^\s+Process ID:\s+0x4$/m]),
  server('ch24-bruit', `Get-WinEvent -FilterHashtable @{${SECURITY}} | Group-Object Id | Sort-Object Count -Descending | Select-Object -First 6 | Format-Table Count,Name`, [/4624/]),
  server('ch24-sauver', `auditpol /backup /file:${POLICY_BACKUP}\nGet-Content ${POLICY_BACKUP} | Select-String 'File System|Process Creation'`, [/File System/, /Success and Failure/]),
  server('ch24-effacer', `wevtutil cl Security\nGet-WinEvent -LogName Security | Format-List Id,RecordId,Message`, [/^Id\s+: 1102$/m, /The audit log was cleared/, /Account Name:\s+Administrator/]),
  server('ch24-exo-muet', 'auditpol /set /subcategory:"File System" /success:disable /failure:disable\nGet-Content C:\\Compta\\clients.csv | Select-Object -First 1', [/The command was successfully executed/], { forbids: [FAILURE] }),
  server('ch24-exo-comparer', `auditpol /backup /file:C:\\audit-actuel.csv\nCompare-Object (Get-Content ${POLICY_BACKUP}) (Get-Content C:\\audit-actuel.csv) | Format-List SideIndicator,InputObject\n(Get-WinEvent -FilterHashtable @{${SECURITY};Id=4719} -MaxEvents 1).Message`, [/^InputObject\s*: .*File System.*No Auditing/m, /Account Name:\s+Administrator/], { forbids: [FAILURE] }),
  server('ch24-exo-restaurer', `auditpol /restore /file:${POLICY_BACKUP}\nRemove-Item C:\\audit-actuel.csv\nauditpol /get /subcategory:"File System"`, [/^\s+File System\s+Success and Failure$/m], { forbids: [FAILURE] }),
  linux('ch24-exo-sophie', 'SRV-SAUVEGARDE', smb('sophie', HARDENED_PASSWORDS.sophie, 'get clients.csv'), [/getting file \\clients\.csv/]),
  server('ch24-exo-qui', `Get-Content C:\\Compta\\clients.csv | Out-Null\nGet-WinEvent -FilterHashtable @{${SECURITY};Id=4663} -MaxEvents 2 | Format-List @{n='Compte';e={$_.Properties[1].Value}},@{n='Processus';e={$_.Properties[10].Value}},@{n='Programme';e={$_.Properties[11].Value}}`, [/^Compte\s*: Administrator$/m, /^Compte\s*: sophie$/m, /pwsh\.exe$/m]),
];

const SENDER = 'C:\\Administration\\envoyer.ps1';
const BOOKMARK = 'C:\\Administration\\envoye.txt';
const COPY = `/var/log/distants/${s.windows}.log`;
const FAILURES = `Get-WinEvent -FilterHashtable @{${SECURITY};Id=4625;StartTime=(Get-Date).AddDays(-1)}`;

export const PART_SIX_CHAPTER_TWENTY_FIVE: readonly TutorialStep[] = [
  server('ch25-taille', 'wevtutil gl Security', [/^\s+retention: false$/m, /^\s+maxSize: 134217728$/m]),
  server('ch25-agrandir', 'wevtutil sl Security /ms:536870912\nGet-WinEvent -ListLog Security | Format-List MaximumSizeInBytes,LogMode,RecordCount', [/^MaximumSizeInBytes\s*: 536870912$/m, /^LogMode\s*: Circular$/m]),
  linux('ch25-essais', 'SRV-SAUVEGARDE', `for compte in marie sophie julien compta admin; do smbclient //${s.windows}/Compta -U "$compte%Arpege2024" -c ls; done`, [/NT_STATUS_LOGON_FAILURE/]),
  server('ch25-lent', `Get-WinEvent -LogName Security | Where-Object Id -eq 4625 | Measure-Object | Format-List Count`, [/^Count\s*: \d+$/m]),
  server('ch25-filtre', `${FAILURES} | Measure-Object | Format-List Count`, [/^Count\s*: 5$/m]),
  server('ch25-regrouper', `${FAILURES} | Group-Object { $_.Properties[19].Value } | Format-Table Count,Name\n${FAILURES} | Group-Object { $_.Properties[5].Value } | Format-Table Count,Name`, [/^\s*5 192\.168\.20\.20$/m, /^\s*1 marie\s*$/m]),
  linux('ch25-recevoir', 'SRV-SAUVEGARDE', [
    "cat > /etc/rsyslog.d/10-distants.conf <<'FIN'",
    'module(load="imtcp")',
    'template(name="Fichier" type="string" string="/var/log/distants/%fromhost-ip%.log")',
    'template(name="Ligne" type="string" string="%TIMESTAMP:::date-rfc3339% %HOSTNAME% %PROCID% %MSGID% %msg%\\n")',
    'ruleset(name="distants") {',
    '  action(type="omfile" dynaFile="Fichier" template="Ligne" dirCreateMode="0750" fileCreateMode="0640")',
    '}',
    'input(type="imtcp" port="514" ruleset="distants")',
    'FIN',
    'rsyslogd -N1',
    'systemctl restart rsyslog',
    "ss -tln | grep ':514 '",
  ].join('\n'), [/End of config validation run/, /LISTEN.*:514 /]),
  server('ch25-script', [
    "@'",
    "$ErrorActionPreference = 'Stop'",
    `$marque = '${BOOKMARK}'`,
    '$dernier = [int](Get-Content $marque -ErrorAction SilentlyContinue)',
    '$suite = @(Get-WinEvent -LogName Security | Where-Object RecordId -gt $dernier | Sort-Object RecordId)',
    'if ($suite.Count -eq 0) { exit }',
    '$connexion = New-Object System.Net.Sockets.TcpClient',
    `$connexion.Connect('${s.backup}', 514)`,
    '$flux = New-Object System.IO.StreamWriter($connexion.GetStream())',
    'foreach ($e in $suite) {',
    "  $texte = $e.Message -replace '\\s+', ' '",
    "  $date = $e.TimeCreated.ToString('yyyy-MM-ddTHH:mm:sszzz')",
    '  $flux.WriteLine("<109>1 $date $env:COMPUTERNAME Security $($e.RecordId) $($e.Id) - $texte")',
    '}',
    '$flux.Close()',
    '$connexion.Close()',
    '$suite[-1].RecordId | Set-Content $marque',
    `'@ | Set-Content ${SENDER}`,
  ].join('\n'), [SILENT]),
  server('ch25-premier-envoi', `pwsh -File ${SENDER}\nGet-Content ${BOOKMARK}`, [/^\d+$/m], { forbids: [FAILURE] }),
  linux('ch25-arrivee', 'SRV-SAUVEGARDE', `ls -l /var/log/distants\nhead -n 3 ${COPY} | cut -c 1-110\ngrep -c ' 4625 ' ${COPY}`, [/192\.168\.20\.10\.log/, / SRV-ARPEGE \d+ 1102 The audit log was cleared/, /^[5-9]$/m]),
  server('ch25-tache', [
    `$action = New-ScheduledTaskAction -Execute pwsh.exe -Argument '-File ${SENDER}'`,
    '$minute = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)',
    'Register-ScheduledTask -TaskName Arpege-Journaux -Action $action -Trigger $minute -User SYSTEM -RunLevel Highest | Out-Null',
    'Get-ScheduledTask Arpege-* | Format-Table TaskName,State',
  ].join('\n'), [/^Arpege-Journaux\s+Ready/m], { forbids: [FAILURE] }),
  server('ch25-droits', 'icacls C:\\Administration', [/BUILTIN\\Administrators/, /Successfully processed 1 files/]),
  linux('ch25-panne', 'SRV-SAUVEGARDE', 'systemctl stop rsyslog\nsystemctl is-active rsyslog', [/^inactive$/m], { advanceMs: 2 * MINUTE_MS }),
  server('ch25-pendant', [
    `Get-Content ${BOOKMARK}`,
    "$secret = ConvertTo-SecureString 'Pendant-la-panne-1' -AsPlainText -Force",
    'New-LocalUser essai -Password $secret | Out-Null',
    'Remove-LocalUser essai',
  ].join('\n'), [/^\d+$/m], { forbids: [FAILURE] }),
  server('ch25-bloque', `Get-Content ${BOOKMARK}`, [/^\d+$/m], { advanceMs: 3 * MINUTE_MS }),
  linux('ch25-rallumer', 'SRV-SAUVEGARDE', 'systemctl start rsyslog\nsystemctl is-active rsyslog', [/^active$/m]),
  linux('ch25-reprise', 'SRV-SAUVEGARDE', `grep -E ' (4720|4726) ' ${COPY} | cut -c 1-95`, [/ 4720 A user account was created/, / 4726 A user account was deleted/], { advanceMs: 2 * MINUTE_MS }),
  server('ch25-intrus', [
    "$secret = ConvertTo-SecureString 'Ni-vu-ni-connu-1' -AsPlainText -Force",
    'New-LocalUser fantome -Password $secret | Out-Null',
    'Add-LocalGroupMember Administrators fantome',
  ].join('\n'), [SILENT]),
  server('ch25-nettoyage', "Remove-LocalUser fantome\nwevtutil cl Security\nGet-WinEvent -LogName Security | Where-Object Message -match 'fantome' | Measure-Object | Format-List Count", [/^Count\s*: 0$/m], { advanceMs: 2 * MINUTE_MS }),
  linux('ch25-copie', 'SRV-SAUVEGARDE', `grep -E ' (4720|4732|4726|1102) ' ${COPY} | tail -n 5 | cut -c 1-95\ngrep -c fantome ${COPY}`, [/ 4720 A user account was created/, / 1102 The audit log was cleared/, /^[1-9]\d*$/m], { advanceMs: 2 * MINUTE_MS }),
  linux('ch25-trous', 'SRV-SAUVEGARDE', `awk 'NR > 1 && $3 != n + 1 { print "TROU entre", n, "et", $3 } { n = $3 } END { print NR, "lignes lues" }' ${COPY}`, [/^\d+ lignes lues$/m, /^TROU entre \d+ et \d+$/m]),
  linux('ch25-silence', 'SRV-SAUVEGARDE', 'find /var/log/distants -name "*.log" -mmin +60', [SILENT]),
  server('ch25-controle', [
    "@'",
    `auditpol /backup /file:C:\\Administration\\audit-actuel.csv | Out-Null`,
    '$modele = Get-Content C:\\Administration\\audit.csv',
    '$actuel = Get-Content C:\\Administration\\audit-actuel.csv',
    "$ecarts = Compare-Object $modele $actuel | Where-Object SideIndicator -eq '=>'",
    '$hier = (Get-Date).AddDays(-1)',
    "$echecs = Get-WinEvent -FilterHashtable @{LogName='Security';Id=4625;StartTime=$hier} -ErrorAction SilentlyContinue",
    "$efface = Get-WinEvent -FilterHashtable @{LogName='Security';Id=1102;StartTime=$hier} -ErrorAction SilentlyContinue",
    `$envoi = (Get-Item ${BOOKMARK}).LastWriteTime`,
    '"Audit modifie         : $(($ecarts.InputObject -split \',\')[2])"',
    '"Echecs de connexion   : $(@($echecs).Count) en 24 h"',
    '"Journal efface        : $(@($efface).Count) fois"',
    '"Dernier envoi         : il y a $([int]((Get-Date) - $envoi).TotalMinutes) minute(s)"',
    "'@ | Add-Content C:\\Administration\\controle.ps1",
    'pwsh -File C:\\Administration\\controle.ps1',
  ].join('\n'), [/^Audit modifie\s+:\s*$/m, /^Echecs de connexion\s+: \d+ en 24 h$/m, /^Journal efface\s+: [1-9] fois$/m, /^Dernier envoi\s+: il y a \d minute/m], { forbids: [FAILURE] }),
  linux('ch25-exo-tablette', 'SRV-SAUVEGARDE', `for i in 1 2 3; do smbclient //${s.windows}/Compta -U 'sophie%Compta2023' -c ls; done`, [/NT_STATUS_LOGON_FAILURE/], { forbids: [/LOCKED/] }),
  server('ch25-exo-portrait', `${FAILURES} | Group-Object { "$($_.Properties[19].Value) $($_.Properties[5].Value)" } | Format-Table Count,Name`, [/^\s*3 192\.168\.20\.20 sophie\s*$/m]),
  server('ch25-exo-couper', 'Disable-ScheduledTask Arpege-Journaux | Format-Table TaskName,State', [/^Arpege-Journaux\s+Disabled/m]),
  linux('ch25-exo-silence', 'SRV-SAUVEGARDE', 'find /var/log/distants -name "*.log" -mmin +10', [/192\.168\.20\.10\.log$/m], { advanceMs: 15 * MINUTE_MS }),
  server('ch25-exo-chercher', `Get-ScheduledTask Arpege-* | Format-Table TaskName,State\nGet-WinEvent -FilterHashtable @{${SECURITY};Id=4701} -MaxEvents 1 | ForEach-Object { "$($_.TimeCreated) $($_.Properties[1].Value) $($_.Properties[4].Value)" }\nEnable-ScheduledTask Arpege-Journaux | Format-Table TaskName,State`, [/^Arpege-Journaux\s+Disabled/m, /Administrator \\Arpege-Journaux$/m, /^Arpege-Journaux\s+Ready/m], { forbids: [FAILURE] }),
  linux('ch25-exo-rattrape', 'SRV-SAUVEGARDE', `find /var/log/distants -name "*.log" -mmin +10\ngrep -c ' 4701 ' ${COPY}`, [/^1$/m], { advanceMs: 2 * MINUTE_MS }),
];

const ELEVATE = 'Start-Process pwsh -Verb RunAs';
const EVENING_MS = 7 * 60 * MINUTE_MS;
const SUPPORT_PASSWORD = 'Je-reviendrai-souvent-1';
const SHARE = `\\\\${s.windows}\\Compta`;
const LEFT_BEHIND = 'C:\\Users\\Public\\clients.csv';
export const SOPHIE_AFTER_THE_NIGHT = 'Rien-sous-mon-clavier-26';

export const PART_SIX_CHAPTER_TWENTY_SIX: readonly TutorialStep[] = [
  serverAs('ch26-apres-midi', 'adm-tech', 'Get-Service LanmanServer | Format-Table Name,Status', [/^LanmanServer\s+Running/m], { advanceMs: 5 * 60 * MINUTE_MS }),
  powershell('ch26-nuit', 'PC-COMPTA', [
    'net use * /delete /yes',
    `net use ${SHARE} /user:adm-tech Placard-2024`,
    `net use ${SHARE} /user:adm-tech Balai-2024`,
    `net use ${SHARE} /user:adm-tech Cle-du-placard`,
    `net use ${SHARE} /user:sophie '${HARDENED_PASSWORDS.sophie}'`,
    `Copy-Item ${SHARE}\\clients.csv ${LEFT_BEHIND}`,
    `Remove-Item ${SHARE}\\clients.csv`,
    `net use ${SHARE} /delete`,
  ].join('\n'), [/System error 1326 has occurred/, /The command completed successfully/], { forbids: [FAILURE], advanceMs: EVENING_MS }),
  serverAs('ch26-visite', 'adm-tech', [
    ELEVATE,
    `net user support ${SUPPORT_PASSWORD} /add`,
    'net localgroup Administrators support /add',
    "$action = New-ScheduledTaskAction -Execute pwsh.exe -Argument '-Command net user support /active:yes'",
    '$minuit = New-ScheduledTaskTrigger -Daily -At 11:50pm',
    'Register-ScheduledTask -TaskName MajImprimante -Action $action -Trigger $minuit -User SYSTEM -RunLevel Highest | Out-Null',
    'exit',
  ].join('\n'), [/The command completed successfully/], { typed: 'Yes', forbids: [FAILURE], advanceMs: 4 * MINUTE_MS }),
  serverAs('ch26-gomme', 'adm-tech', `${ELEVATE}\nwevtutil cl Security\nexit`, [/PowerShell/], { typed: 'Yes', advanceMs: 2 * MINUTE_MS }),
  server('ch26-matin', 'pwsh -File C:\\Administration\\controle.ps1', [/^Journal efface\s+: 1 fois$/m], { advanceMs: 7 * 60 * MINUTE_MS }),
  server('ch26-local', "Get-WinEvent -FilterHashtable @{LogName='Security';Id=1102} -MaxEvents 1 | ForEach-Object { \"$($_.TimeCreated) $($_.Properties[1].Value)\" }\nGet-WinEvent -FilterHashtable @{LogName='Security';Id=4663,4720,4732,4698} -ErrorAction SilentlyContinue | Measure-Object | Format-List Count", [/ adm-tech$/m, /^Count\s*: 0$/m]),
  linux('ch26-effacement', 'SRV-SAUVEGARDE', `grep ' 1102 ' ${COPY} | tail -n 1 | sed -E 's/Subject.*(Account Name: [^ ]+).*/\\1/'`, [/ 1102 The audit log was cleared\. Account Name: adm-tech$/m]),
  linux('ch26-fichier', 'SRV-SAUVEGARDE', `grep 'Compta.clients.csv' ${COPY} | grep -E 'ReadData|DELETE' | tail -n 2 | grep -oE '^[^ ]+|Account Name: [^ ]+|Accesses: [A-Za-z]+'`, [/Account Name: sophie/, /Accesses: DELETE/]),
  linux('ch26-origine', 'SRV-SAUVEGARDE', `grep -E ' (4624|4625) ' ${COPY} | grep 'Logon Type: 3 ' | tail -n 4 | sed -E 's/^([^ ]+) [^ ]+ [^ ]+ (4624|4625).*Account Name: ([^ ]+) Account Domain.*Source Network Address: ([^ ]+).*/\\1 \\2 \\3 \\4/'`, [/ 4625 adm-tech 192\.168\.10\.20$/m, / 4624 sophie 192\.168\.10\.20$/m]),
  linux('ch26-compte', 'SRV-SAUVEGARDE', `grep -E ' (4720|4732) ' ${COPY} | grep adm-tech | sed -E 's/^([^ ]+) .* (4720|4732) ([^.]+)\\. Subject: Security ID: [^ ]+ Account Name: ([^ ]+) .*(New Account|Group): .*(Account|Group) Name: ([^ ]+) (Account|Group) Domain.*/\\1 \\2 \\5: \\7 (\\4)/'`, [/ 4720 New Account: support \(adm-tech\)$/m, / 4732 Group: Administrators \(adm-tech\)$/m]),
  linux('ch26-technicien', 'SRV-SAUVEGARDE', `grep -E ' (4624|4625) ' ${COPY} | grep 'Account Name: adm-tech' | tail -n 4 | cut -d ' ' -f 1-4`, [/ 4625$/m], { forbids: [/ 4624$/m] }),
  linux('ch26-programmes', 'SRV-SAUVEGARDE', `grep ' 4688 ' ${COPY} | grep adm-tech | sed -E 's/^([^ ]+) .*Process Command Line: (.*) Token Elevation.*/\\1 \\2/' | tail -n 5`, [/net\.exe" user support/]),
  linux('ch26-tache', 'SRV-SAUVEGARDE', `grep ' 4698 ' ${COPY} | tail -n 1 | grep -oE '^[^ ]+|Account Name: [^ ]+|Task Name: [^ ]+|<Command>.*</Arguments>'`, [/Task Name: \\MajImprimante/, /net user support \/active:yes/]),
  linux('ch26-preuve', 'SRV-SAUVEGARDE', `cp ${COPY} /root/enquete.log\nchmod 400 /root/enquete.log\nsha256sum ${COPY} /root/enquete.log`, [/^[0-9a-f]{64}\s+\/root\/enquete\.log$/m]),
  server('ch26-fermer', [
    'Get-ScheduledTask MajImprimante | Format-List TaskName,State',
    'Unregister-ScheduledTask MajImprimante -Confirm:$false',
    'Remove-LocalUser support',
    'Get-LocalGroupMember Administrators | Format-Table Name,ObjectClass',
  ].join('\n'), [/^TaskName\s*: MajImprimante$/m, /adm-tech/], { forbids: [FAILURE, /support/] }),
  server('ch26-secrets', 'net user sophie *', [/The command completed successfully/], { typed: `${SOPHIE_AFTER_THE_NIGHT}\n${SOPHIE_AFTER_THE_NIGHT}` }),
  powershell('ch26-retour', 'PC-COMPTA', [
    `net use ${SHARE} /user:marie '${HARDENED_PASSWORDS.marie}'`,
    `Move-Item ${LEFT_BEHIND} ${SHARE}\\clients.csv`,
    `Get-ChildItem ${SHARE} -File | Format-Table Name,Length`,
    `net use ${SHARE} /delete`,
  ].join('\n'), [/^clients\.csv\s+\d+$/m], { forbids: [FAILURE] }),
];

export const PART_SIX_STEPS: readonly TutorialStep[] = [
  ...PART_SIX_CHAPTER_TWENTY_FOUR, ...PART_SIX_CHAPTER_TWENTY_FIVE, ...PART_SIX_CHAPTER_TWENTY_SIX,
];
