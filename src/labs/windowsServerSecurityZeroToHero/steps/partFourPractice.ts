import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { administrator, attackerAs, linux, server } from './builders';

const { servers: s } = ARPEGE;
const INVENTORY = 'C:\\Administration';
const AU_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate\\AU';
const DEFENDER_EVENTS = 'Microsoft-Windows-Windows Defender/Operational';
const STAND_IN = 'C:\\Windows\\System32\\snmptrap.exe';
const TURBO = 'C:\\Users\\Public\\turbo.exe';
const CHECKUP = `${INVENTORY}\\controle.ps1`;
const REPORT = `${INVENTORY}\\controle.txt`;
const FAILURE = /not recognized|Exception|Cannot /;
const SILENT = /^\s*$/;
const DAY_MS = 86_400_000;
const LISTENING_PORTS = 'Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique';
const ENABLED_RULES = 'Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object';
const COMPARE_SERVICES = `Compare-Object (Import-Csv ${INVENTORY}\\services.csv) (Get-Service) -Property Name,StartType,BinaryPathName`;
const DEFENDER_STATUS = 'Get-MpComputerStatus | Format-List RealTimeProtectionEnabled,AntivirusSignatureAge';

export const PART_FOUR_CHAPTER_TWENTY_ONE: readonly TutorialStep[] = [
  server('ch21-visite', [
    'Set-MpPreference -ExclusionPath C:\\Users\\Public',
    `Copy-Item ${STAND_IN} ${TURBO}`,
    'Set-Content C:\\Users\\Public\\cle.com (\'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR\' + \'-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\')',
    `New-Service -Name WinTurbo -DisplayName "Windows Turbo Service" -BinaryPathName ${TURBO} -StartupType Automatic | Out-Null`,
    'Start-Service WinTurbo',
    'Set-Service Spooler -StartupType Automatic -Status Running',
    'Set-Service wuauserv -StartupType Disabled',
    `Set-ItemProperty ${AU_POLICY} NoAutoUpdate 1 -Type DWord`,
  ].join('\n'), [SILENT], { forbids: [FAILURE] }),
  server('ch21-services', COMPARE_SERVICES, [/^Spooler\s+Automatic\s/m, /^WinTurbo\s+Automatic\s.*=>/m, /^wuauserv\s+Disabled\s/m], { advanceMs: 5 * DAY_MS }),
  server('ch21-turbo', "Get-Process turbo -IncludeUserName | Format-List Name,Path,UserName,StartTime\nGet-WinEvent -FilterHashtable @{LogName='System';Id=7045} -MaxEvents 1 | Format-List TimeCreated,Message", [/^UserName\s+: NT AUTHORITY\\SYSTEM$/m, /^Service Name:\s+WinTurbo$/m]),
  server('ch21-antivirus', `${DEFENDER_STATUS}\n(Get-MpPreference).ExclusionPath\nGet-ChildItem C:\\Users\\Public -File\nGet-WinEvent -FilterHashtable @{LogName='${DEFENDER_EVENTS}';Id=5007} -MaxEvents 1 | Format-List TimeCreated,Message`, [/^C:\\Users\\Public$/m, /cle\.com/]),
  server('ch21-maj', `$session = New-Object -ComObject Microsoft.Update.Session\n$session.CreateUpdateSearcher().Search("IsInstalled=0 and Type='Software'")\nGet-Service wuauserv | Format-Table Name,Status,StartType\nGet-ItemProperty ${AU_POLICY} | Format-List NoAutoUpdate,AUOptions`, [/0x80070422/, /^NoAutoUpdate\s+: 1$/m]),
  server('ch21-turbo-fin', `Stop-Service WinTurbo\nRemove-Service WinTurbo\nRemove-Item ${TURBO}`, [SILENT]),
  server('ch21-antivirus-fin', `Remove-MpPreference -ExclusionPath C:\\Users\\Public\nUpdate-MpSignature\nStart-MpScan -ScanType FullScan\nGet-ChildItem C:\\Users\\Public -File\nGet-MpThreatDetection | Select-Object -Last 1 | Format-List Resources,ThreatStatusID`, [/cle\.com/, /^ThreatStatusID\s*: 3$/m]),
  server('ch21-reste', `Stop-Service Spooler\nSet-Service Spooler -StartupType Disabled\nSet-Service wuauserv -StartupType Manual\nRemove-ItemProperty ${AU_POLICY} NoAutoUpdate\nUpdate-MpSignature\n${DEFENDER_STATUS}\n${COMPARE_SERVICES}`, [/^AntivirusSignatureAge\s+: 0$/m], { forbids: [FAILURE, /=>/, /<=/] }),
  server('ch21-controle', [
    "@'",
    `$dossier = '${INVENTORY}'`,
    '"Controle du $(Get-Date)"',
    '$correctif = (Get-HotFix | Sort-Object InstalledOn | Select-Object -Last 1)',
    '"Dernier correctif     : $($correctif.HotFixID)"',
    '$defender = Get-MpComputerStatus',
    '"Protection active     : $($defender.RealTimeProtectionEnabled)"',
    '"Age des signatures    : $($defender.AntivirusSignatureAge) jour(s)"',
    '"Exclusions            : $((Get-MpPreference).ExclusionPath)"',
    '"Services modifies     : $((Compare-Object (Import-Csv $dossier\\services.csv) (Get-Service) -Property Name,StartType,BinaryPathName).Name | Sort-Object -Unique)"',
    `"Ports modifies        : $((Compare-Object (Get-Content $dossier\\ports.txt) (${LISTENING_PORTS})).InputObject)"`,
    `"Regles modifiees      : $((Compare-Object (Get-Content $dossier\\regles.txt) (${ENABLED_RULES})).InputObject)"`,
    `'@ | Set-Content ${CHECKUP}`,
    `pwsh -File ${CHECKUP}`,
  ].join('\n'), [/^Dernier correctif\s+: KB5073457$/m, /^Services modifies\s+:\s*$/m, /^Ports modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m], { forbids: [FAILURE] }),
  server('ch21-planifier', [
    `$action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command ${CHECKUP} > ${REPORT}"`,
    '$heure = New-ScheduledTaskTrigger -Daily -At 6am',
    'Register-ScheduledTask -TaskName Arpege-Controle -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Out-Null',
    'Get-ScheduledTask Arpege-* | Format-Table TaskName,State',
  ].join('\n'), [/^Arpege-Controle\s+Ready/m], { forbids: [FAILURE] }),
  server('ch21-essai', 'Set-Service bthserv -StartupType Manual', [SILENT]),
  server('ch21-lendemain', `Get-Content ${REPORT}\nSet-Service bthserv -StartupType Disabled\npwsh -File ${CHECKUP}`, [/^Services modifies\s+: bthserv$/m, /^Services modifies\s+:\s*$/m], { advanceMs: DAY_MS, forbids: [FAILURE] }),
  linux('ch21-sauvegarde', 'SRV-SAUVEGARDE', `smbclient //${s.windows}/Compta -U 'marie%${HARDENED_PASSWORDS.marie}' -c 'ls'`, [/clients\.csv/]),
  administrator('ch21-poste', 'PC-COMPTA', 'Get-MpComputerStatus | Format-List RealTimeProtectionEnabled,AntivirusSignatureAge,DefenderSignaturesOutOfDate', [/^RealTimeProtectionEnabled\s+: True$/m, /^DefenderSignaturesOutOfDate\s+: False$/m]),
  attackerAs('ch21-pirate', 'user', `nmap -Pn -p 1-10000 ${s.windows}`, [/10000 filtered/], { forbids: [/\/tcp\s+open/] }),
];
