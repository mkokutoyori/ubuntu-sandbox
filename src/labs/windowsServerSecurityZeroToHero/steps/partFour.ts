import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE } from '../plan';
import { administrator, dotted, powershell, server } from './builders';

const { servers: s, offices: o } = ARPEGE;
const OFFICES = '192.168.10.0/24';
const INVENTORY = 'C:\\Administration';
const WU_POLICY = 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\WindowsUpdate';
const LISTENING_PORTS = 'Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique';
const ENABLED_RULES = 'Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object';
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
  server('ch18-installer', `${SEARCH}\n$telecharge = $session.CreateUpdateDownloader()\n$telecharge.Updates = $trouve.Updates\n$telecharge.Download()\n$installe = $session.CreateUpdateInstaller()\n$installe.Updates = $trouve.Updates\n$installe.Install()`, [/^\s+2\s+0\s*$/m, /^\s+2\s+0 True\s*$/m], { forbids: [FAILURE] }),
  server('ch18-rien-change', 'cmd /c ver\n(Get-HotFix).HotFixID\n(New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired', [/20348\.587/, /^KB5011497$/m, /^True$/m]),
  server('ch18-prevenir', 'shutdown /r /t 600 /d p:2:18 /c "Correctifs de securite, retour dans dix minutes"\nshutdown /a', [SILENT]),
  server('ch18-redemarrer', 'shutdown /r /t 0 /d p:2:18 /c "Correctifs de novembre"', [SILENT]),
  server('ch18-apres', 'cmd /c ver\nGet-HotFix\n(New-Object -ComObject Microsoft.Update.SystemInfo).RebootRequired', [/20348\.4405/, /KB5068787/, /^False$/m]),
  server('ch18-plus-rien', `${SEARCH}\n$trouve.Updates.Count`, [/^0$/m], { forbids: [FAILURE] }),
  server('ch18-evenements', "Get-WinEvent -FilterHashtable @{LogName='System';Id=1074,6006,6005,19,43,44} -MaxEvents 6 | Sort-Object TimeCreated,RecordId | Format-List Id,Message", [/^Id\s+: 1074$/m, /Security fix \(Planned\)/, /Installation Successful/]),
  server('ch18-tout-marche', `(${LISTENING_PORTS}) -join ' '\nCompare-Object (Get-Content ${INVENTORY}\\ports.txt) (${LISTENING_PORTS})\nCompare-Object (Get-Content ${INVENTORY}\\regles.txt) (${ENABLED_RULES})`, [/^\s+8530 =>\s*$/m], { forbids: [/<=/] }),
  administrator('ch18-poste-bloque', 'PC-COMPTA', `${pointAt(s.windows, 'Postes')}\n${SEARCH}`, [/0x80072EE2/]),
  server('ch18-ouvrir', `New-NetFirewallRule -Name Arpege-WSUS -DisplayName "Mises a jour pour les bureaux" -Direction Inbound -Protocol TCP -LocalPort 8530 -RemoteAddress ${OFFICES} -Action Allow | Out-Null\n${LISTENING_PORTS} | Set-Content ${INVENTORY}\\ports.txt\n${ENABLED_RULES} | Set-Content ${INVENTORY}\\regles.txt\nGet-Content ${INVENTORY}\\ports.txt`, [/^8530$/m], { forbids: [FAILURE] }),
  administrator('ch18-poste', 'PC-COMPTA', `${SEARCH}\n$trouve.Updates.Count`, [/^0$/m], { forbids: [FAILURE] }),
  server('ch18-suivi', 'Get-WsusComputer\nGet-WsusUpdate -Status Needed | Format-Table Title,Approved -Wrap', [new RegExp(`PC-COMPTA\\s+${dotted(o.accounting)}`), new RegExp(`SRV-ARPEGE\\s`), /KB5073457/]),
  server('ch18-planifier', `$au = "${WU_POLICY}\\AU"\nSet-ItemProperty $au AUOptions 4 -Type DWord\nSet-ItemProperty $au ScheduledInstallDay 1 -Type DWord\nSet-ItemProperty $au ScheduledInstallTime 3 -Type DWord\nGet-ItemProperty $au | Format-List AUOptions,Scheduled*,UseWUServer`, [/^AUOptions\s+: 4$/m, /^ScheduledInstallTime\s*: 3$/m], { forbids: [FAILURE] }),
  server('ch18-approuver-janvier', `${approve(JANUARY)}\nGet-WsusUpdate -Approval Approved | Format-List Title,Approved`, [/KB5073457/], { forbids: [FAILURE] }),
  server('ch18-lundi', "Get-Date\ncmd /c ver\nGet-HotFix\nGet-WinEvent -FilterHashtable @{LogName='System';Id=1074} -MaxEvents 1 | Format-List TimeCreated,Message", [/20348\.4648/, /KB5073457/, /svchost\.exe/], { advanceMs: 8 * DAY_MS }),
  server('ch18-bilan', 'Get-WsusUpdate -Status Needed | Measure-Object | Select-Object Count\nGet-WsusComputer', [/^\s+0\s*$/m]),
];
