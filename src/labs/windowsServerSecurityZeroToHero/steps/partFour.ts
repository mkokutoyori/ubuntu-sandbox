import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { administrator, dotted, linux, powershell, server } from './builders';
import { ENABLED_RULES, INVENTORY, LISTENING_PORTS } from './baseline';

const { servers: s, offices: o } = ARPEGE;
const OFFICES = '192.168.10.0/24';
const WU_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate';
const FAILURE = /not recognized|Exception|HRESULT|Cannot /;
const NOVEMBER = 'KB5068787';
const JANUARY = 'KB5073457';
const SILENT = /^\s*$/;
const DAY_MS = 86_400_000;

const pointAt = (address: string, group: string): string => [
  `$cle = "${WU_POLICY}"`,
  'New-Item -Path "$cle\\AU" -Force | Out-Null',
  `Set-ItemProperty $cle WUServer "http://${address}:8530"`,
  `Set-ItemProperty $cle WUStatusServer "http://${address}:8530"`,
  `Set-ItemProperty $cle TargetGroup ${group}`,
  'Set-ItemProperty $cle TargetGroupEnabled 1 -Type DWord',
  'Set-ItemProperty "$cle\\AU" UseWUServer 1 -Type DWord',
].join('\n');

const SEARCH = "$session = New-Object -ComObject Microsoft.Update.Session\n$trouve = $session.CreateUpdateSearcher().Search(\"IsInstalled=0 and Type='Software'\")";
const retypeServer = (port: number): string =>
  `"WUServer","WUStatusServer" | ForEach-Object { Set-ItemProperty "${WU_POLICY}" $_ "http://${s.windows}:${port}" }`;
const approve = (kb: string): string => `Get-WsusUpdate | Where-Object Title -match ${kb} | Approve-WsusUpdate -Action Install -TargetGroupName Serveurs`;

export const PART_FOUR_CHAPTER_EIGHTEEN: readonly TutorialStep[] = [
  server('ch18-etat', 'cmd /c ver\nGet-HotFix\nGet-Date', [/20348\.587/, /KB5011497\s+NT AUTHORITY\\SYSTEM\s+3\/8\/2022/]),
  powershell('ch18-etat-poste', 'PC-COMPTA', 'cmd /c ver\nGet-HotFix', [/22631\.6649/, /KB5075941/]),
  server('ch18-services', "Get-Service wuauserv,BITS,TrustedInstaller | Format-Table Name,Status,StartType", [/^wuauserv\s+\w+\s+Manual/m, /^TrustedInstaller\s/m]),
  server('ch18-sans-serveur', SEARCH, [/0x8024402C/]),
  server('ch18-role', 'Install-WindowsFeature UpdateServices -IncludeManagementTools\nGet-WsusServer', [/True\s+No\s+Success/, /SRV-ARPEGE\s+8530/i]),
  server('ch18-catalogue', "Get-WsusUpdate | Where-Object Title -match 'server' | Format-Table Title,Approved -Wrap", [/KB5031364/, /KB5073457/, /NotApproved/]),
  server('ch18-groupes', '$wsus = Get-WsusServer\n$wsus.CreateComputerTargetGroup("Serveurs") | Out-Null\n$wsus.CreateComputerTargetGroup("Postes") | Out-Null\n$wsus.GetComputerTargetGroups()', [/^Serveurs\s*$/m, /^Postes\s*$/m, /^Unassigned Computers\s*$/m]),
  server('ch18-approuver', `${approve(NOVEMBER)}\nGet-WsusUpdate -Approval Approved | Format-List Title,Approved`, [/KB5068787/, /^Approved\s+: Install$/m], { forbids: [FAILURE, /KB5073457/] }),
  server('ch18-client', `${pointAt('localhost', 'Serveurs')}\nGet-ItemProperty $cle | Format-List WU*,Target*`, [/^WUServer\s+: http:\/\/localhost:8530$/m, /^TargetGroup\s+: Serveurs$/m], { forbids: [FAILURE] }),
  server('ch18-chercher', `${SEARCH}\n$trouve.Updates | Format-List Title,IsDownloaded,RebootRequired`, [/^Title\s+: 2025-11 .*KB5068787/m, /^IsDownloaded\s+: False$/m], { forbids: [FAILURE] }),
  server('ch18-installer', `${SEARCH}\n$telecharge = $session.CreateUpdateDownloader()\n$telecharge.Updates = $trouve.Updates\n$telecharge.Download()\n$installe = $session.CreateUpdateInstaller()\n$installe.Updates = $trouve.Updates\n$installe.Install()`, [/^\s+2\s+0\s*$/m, /^\s+2\s+0\s+True\s*$/m], { forbids: [FAILURE] }),
  server('ch18-rien-change', 'cmd /c ver\n(Get-HotFix).HotFixID\n(New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired', [/20348\.587/, /^KB5011497$/m, /^True$/m]),
  server('ch18-prevenir', 'shutdown /r /t 600 /d p:2:18 /c "Correctifs de securite, retour dans dix minutes"\nshutdown /a', [SILENT]),
  server('ch18-redemarrer', 'shutdown /r /t 0 /d p:2:18 /c "Correctifs de novembre"', [SILENT]),
  server('ch18-apres', 'cmd /c ver\nGet-HotFix\n(New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired', [/20348\.4405/, /KB5068787/, /^False$/m]),
  server('ch18-plus-rien', `${SEARCH}\n$trouve.Updates.Count`, [/^0$/m], { forbids: [FAILURE] }),
  server('ch18-evenements', "Get-WinEvent -FilterHashtable @{LogName='System';Id=1074,6006,6005,19,43,44} -MaxEvents 6 | Sort-Object TimeCreated,RecordId | Format-List Id,Message", [/^Id\s+: 1074$/m, /Security fix \(Planned\)/, /Installation Successful/]),
  server('ch18-tout-marche', `(${LISTENING_PORTS}) -join ' '\nCompare-Object (Get-Content ${INVENTORY}\\ports.txt) (${LISTENING_PORTS})\nCompare-Object (Get-Content ${INVENTORY}\\regles.txt) (${ENABLED_RULES})`, [/^\s*8530\s+=>\s*$/m, /^22 135 445 3389 5986 8530 lsass services spoolsv svchost wininit$/m], { forbids: [/<=/] }),
  administrator('ch18-poste-bloque', 'PC-COMPTA', `${pointAt(s.windows, 'Postes')}\n${SEARCH}`, [/0x80072EE2/]),
  server('ch18-ouvrir', `New-NetFirewallRule -Name Arpege-WSUS -DisplayName "Mises a jour pour les bureaux" -Direction Inbound -Protocol TCP -LocalPort 8530 -RemoteAddress ${OFFICES} -Action Allow | Out-Null\n${LISTENING_PORTS} | Set-Content ${INVENTORY}\\ports.txt\n${ENABLED_RULES} | Set-Content ${INVENTORY}\\regles.txt\nGet-Content ${INVENTORY}\\ports.txt`, [/^8530$/m], { forbids: [FAILURE] }),
  administrator('ch18-poste', 'PC-COMPTA', `${SEARCH}\n$trouve.Updates.Count`, [/^0$/m], { forbids: [FAILURE] }),
  server('ch18-suivi', 'Get-WsusComputer\nGet-WsusUpdate -Status Needed | Format-Table Title,Approved -Wrap', [new RegExp(`PC-COMPTA\\s+${dotted(o.accounting)}`), new RegExp(`SRV-ARPEGE\\s`), /KB5073457/]),
  server('ch18-planifier', `$au = "${WU_POLICY}\\AU"\nSet-ItemProperty $au AUOptions 4 -Type DWord\nSet-ItemProperty $au ScheduledInstallDay 1 -Type DWord\nSet-ItemProperty $au ScheduledInstallTime 3 -Type DWord\nGet-ItemProperty $au | Format-List AUOptions,Scheduled*,UseWUServer`, [/^AUOptions\s+: 4$/m, /^ScheduledInstallTime\s*: 3$/m], { forbids: [FAILURE] }),
  server('ch18-approuver-janvier', `${approve(JANUARY)}\nGet-WsusUpdate -Approval Approved | Format-List Title,Approved`, [/KB5073457/], { forbids: [FAILURE] }),
  server('ch18-lundi', "Get-Date\ncmd /c ver\nGet-HotFix\nGet-WinEvent -FilterHashtable @{LogName='System';Id=1074} -MaxEvents 1 | Format-List TimeCreated,Message", [/20348\.4648/, /KB5073457/, /svchost\.exe/], { advanceMs: 8 * DAY_MS }),
  server('ch18-bilan', 'Get-WsusUpdate -Status Needed | Measure-Object | Select-Object Count\nGet-WsusComputer', [/^\s+0\s*$/m]),
  administrator('ch18-exo-panne', 'PC-COMPTA', `${retypeServer(8350)}\n${SEARCH}`, [/0x80072EE2/]),
  administrator('ch18-exo-chercher', 'PC-COMPTA', `Get-ItemProperty "${WU_POLICY}" | Format-List WU*,Target*\nTest-NetConnection ${s.windows} -Port 8530 -WarningAction SilentlyContinue | Format-List RemotePort,TcpTestSucceeded`, [/^WUServer\s+: .*:8350$/m, /^WUStatusServer\s*: .*:8350$/m, /^TcpTestSucceeded : True$/m]),
  administrator('ch18-exo-reparer', 'PC-COMPTA', `${retypeServer(8530)}\n${SEARCH}\n$trouve.Updates.Count`, [/^0$/m], { forbids: [FAILURE] }),
];

const EICAR = '$eicar = \'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR\' + \'-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\'';
const DEFENDER_EVENTS = 'Microsoft-Windows-Windows Defender/Operational';
const MPCMDRUN = '& "C:\\Program Files\\Windows Defender\\MpCmdRun.exe"';
const TRIAL = 'C:\\Essais';
const DEFINITION_SCRIPT = `${INVENTORY}\\definitions.ps1`;
const DEFINITIONS = "Get-WsusUpdate | Where-Object Classification -eq 'Definition Updates'";
const APPROVE_DEFINITIONS = `Get-WsusUpdate -Approval Unapproved | Where-Object Classification -eq 'Definition Updates' | Approve-WsusUpdate -Action Install -TargetGroupName 'All Computers'`;
const DEFINITION_STATUS = 'Get-MpComputerStatus | Format-List AntivirusSignatureVersion,AntivirusSignatureAge,DefenderSignaturesOutOfDate';

export const PART_FOUR_CHAPTER_NINETEEN: readonly TutorialStep[] = [
  server('ch19-service', 'Get-Service WinDefend\nGet-MpComputerStatus | Format-List AMServiceEnabled,RealTimeProtectionEnabled,Antivirus*,QuickScan*,FullScanAge', [/^Running\s+WinDefend/m, /^RealTimeProtectionEnabled\s+: True$/m, /^AntivirusSignatureLastUpdated\s+: 3\/8\/2022/m, /^FullScanAge\s+: 4294967295$/m], { forbids: [FAILURE] }),
  server('ch19-eicar', `mkdir ${TRIAL} | Out-Null\n${EICAR}\nSet-Content ${TRIAL}\\eicar.com $eicar\nGet-ChildItem ${TRIAL}`, [SILENT], { forbids: [FAILURE] }),
  server('ch19-menace', 'Get-MpThreat | Format-List ThreatName,SeverityID,IsActive\nGet-MpThreatDetection | Format-List DomainUser,ProcessName,Resources,CleaningActionID,ThreatStatusID', [/^ThreatName : Virus:DOS\/EICAR_Test_File$/m, /^ProcessName\s+: .*pwsh\.exe$/m, /^ThreatStatusID\s+: 3$/m]),
  server('ch19-journal', `Get-WinEvent -FilterHashtable @{LogName='${DEFENDER_EVENTS}';Id=1116} -MaxEvents 1 | Format-List Id,Message`, [/^Id\s+: 1116$/m, /Detection Source: Real-Time Protection/]),
  linux('ch19-partage', 'SRV-SAUVEGARDE', `echo 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR''-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*' > facture.com\nsmbclient //${s.windows}/Compta -U 'marie%${HARDENED_PASSWORDS.marie}' -c 'put facture.com' >/dev/null 2>&1\nsmbclient //${s.windows}/Compta -U 'marie%${HARDENED_PASSWORDS.marie}' -c 'ls'`, [/clients\.csv/], { forbids: [/^\s+facture\.com/m] }),
  server('ch19-partage-vu', 'Get-MpThreatDetection | Select-Object -Last 1 | Format-List DomainUser,ProcessName,Resources', [/marie$/m, /^ProcessName : System$/m, /facture\.com/]),
  server('ch19-exclusion', `Add-MpPreference -ExclusionPath C:\\Compta\n${EICAR}\nSet-Content C:\\Compta\\essai.com $eicar\nGet-ChildItem C:\\Compta | Format-Table Name,Length`, [/^essai\.com\s+69\s*$/m], { forbids: [FAILURE] }),
  server('ch19-exclusion-voir', `(Get-MpPreference).ExclusionPath\n${MPCMDRUN} -CheckExclusion -Path C:\\Compta\\essai.com`, [/^C:\\Compta$/m, /is excluded\. Exit code is 0\.$/m]),
  server('ch19-exclusion-fin', `Remove-MpPreference -ExclusionPath C:\\Compta\nGet-Content C:\\Compta\\essai.com\nGet-ChildItem C:\\Compta | Format-Table Name,Length`, [/contains a virus or potentially unwanted software/], { forbids: [/^essai\.com/m] }),
  server('ch19-arret', 'Stop-Service WinDefend\nSet-Service WinDefend -StartupType Disabled\nStop-Process -Name MsMpEng -Force', [/cannot be stopped/, /Access is denied\./, /Cannot stop process "MsMpEng/]),
  server('ch19-coupure', `Set-MpPreference -DisableRealtimeMonitoring $true\n${EICAR}\nSet-Content ${TRIAL}\\cache.com $eicar\nGet-ChildItem ${TRIAL} | Format-Table Name,Length`, [/^cache\.com\s+69$/m], { forbids: [FAILURE] }),
  server('ch19-coupure-trace', `Get-WinEvent -FilterHashtable @{LogName='${DEFENDER_EVENTS}';Id=5001,5007} -MaxEvents 2 | Format-List Id,Message`, [/^Id\s+: 5001$/m, /DisableRealtimeMonitoring = 0x1/]),
  server('ch19-analyse', `Set-MpPreference -DisableRealtimeMonitoring $false\nGet-ChildItem ${TRIAL} | Format-Table Name,Length\nStart-MpScan -ScanType FullScan\nGet-ChildItem ${TRIAL} | Format-Table Name,Length\nGet-MpThreatDetection | Select-Object -Last 1 | Format-List DetectionSourceTypeID,Resources`, [/^cache\.com\s+69$/m, /^DetectionSourceTypeID : 1$/m], { forbids: [FAILURE] }),
  administrator('ch19-poste', 'PC-COMPTA', 'Set-MpPreference -DisableRealtimeMonitoring $true\nGet-MpComputerStatus | Format-List IsTamperProtected,RealTimeProtectionEnabled\n' + `Get-WinEvent -FilterHashtable @{LogName='${DEFENDER_EVENTS}';Id=5013} -MaxEvents 1 | Format-List Id,Message`, [/^IsTamperProtected\s+: True$/m, /^RealTimeProtectionEnabled : True$/m, /^Id\s+: 5013$/m]),
  server('ch19-quarantaine', `${MPCMDRUN} -Restore -ListAll`, [/The following items are quarantined:/, /ThreatName = Virus:DOS\/EICAR_Test_File/]),
  server('ch19-maj-echec', 'Update-MpSignature', [/completed with errors/]),
  server('ch19-wsus-produit', "Get-WsusProduct\nGet-WsusProduct | Where-Object { $_.Product.Title -eq 'Microsoft Defender Antivirus' } | Set-WsusProduct\n(Get-WsusServer).GetSubscription().StartSynchronization()\n" + `${DEFINITIONS} | Format-List Title,Approved`, [/KB2267602/, /^Approved\s*: NotApproved$/m], { forbids: [FAILURE] }),
  server('ch19-maj', `${APPROVE_DEFINITIONS}\nSet-MpPreference -SignatureFallbackOrder InternalDefinitionUpdateServer\nUpdate-MpSignature\n${DEFINITION_STATUS}`, [/^AntivirusSignatureAge\s+: 0$/m, /^DefenderSignaturesOutOfDate : False$/m], { forbids: [FAILURE] }),
  server('ch19-dossier', `icacls ${INVENTORY}`, [/^C:\\Administration BUILTIN\\Administrators:\(OI\)\(CI\)\(F\)$/m, /NT AUTHORITY\\SYSTEM:\(OI\)\(CI\)\(F\)$/m], { forbids: [/Users/] }),
  server('ch19-script', `@'\n(Get-WsusServer).GetSubscription().StartSynchronization()\n${APPROVE_DEFINITIONS}\n'@ | Set-Content ${DEFINITION_SCRIPT}\n$action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-File ${DEFINITION_SCRIPT}"\n$heure = New-ScheduledTaskTrigger -Daily -At 5am\nRegister-ScheduledTask -TaskName Arpege-Definitions -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Out-Null\nSet-MpPreference -SignatureUpdateInterval 4\nGet-ScheduledTask Arpege-Definitions | Format-List TaskName,State`, [/^State\s+: Ready$/m], { forbids: [FAILURE] }),
  server('ch19-horaire', 'Set-MpPreference -ScanParameters FullScan -ScanScheduleDay Sunday -ScanScheduleTime 01:00:00\nGet-MpPreference | Format-List ScanParameters,ScanScheduleDay,ScanScheduleTime', [/^ScanParameters\s+: 2$/m, /^ScanScheduleDay\s+: 1$/m, /^ScanScheduleTime : 01:00:00$/m], { forbids: [FAILURE] }),
  administrator('ch19-poste-maj', 'PC-COMPTA', `Set-MpPreference -SignatureFallbackOrder InternalDefinitionUpdateServer -SignatureUpdateInterval 4\nUpdate-MpSignature\n${DEFINITION_STATUS}`, [/^AntivirusSignatureAge\s+: 0$/m], { forbids: [FAILURE] }),
  server('ch19-semaine', `Get-Date\n${DEFINITION_STATUS}\nGet-MpComputerStatus | Format-List FullScanEndTime,LastFullScanSource\n(${DEFINITIONS} | Measure-Object).Count`, [/^AntivirusSignatureAge\s+: 0$/m, /^LastFullScanSource : 2$/m], { advanceMs: 7 * DAY_MS, untilUtcClock: '12:00', forbids: [FAILURE] }),
  server('ch19-exo-exclusion', `Add-MpPreference -ExclusionPath C:\\Compta\\calcul.exe\n${MPCMDRUN} -CheckExclusion -Path C:\\Compta\\calcul.exe\n${MPCMDRUN} -CheckExclusion -Path C:\\Compta\\facture.com`, [/calcul\.exe\] is excluded\./, /facture\.com\] is not excluded\./]),
  server('ch19-exo-essai', `${EICAR}\nSet-Content C:\\Compta\\facture.com $eicar\nGet-ChildItem C:\\Compta | Format-Table Name\nRemove-MpPreference -ExclusionPath C:\\Compta\\calcul.exe\n(Get-MpPreference).ExclusionPath -contains "C:\\Compta\\calcul.exe"`, [/^clients\.csv\s*$/m, /^False$/m], { forbids: [/^facture\.com/m, FAILURE] }),
];
