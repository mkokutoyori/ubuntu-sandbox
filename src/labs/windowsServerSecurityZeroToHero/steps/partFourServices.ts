import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from '../plan';
import { linux, server, serverAs } from './builders';
import { INVENTORY, LISTENING_PORTS } from './baseline';

const TOOLS = 'C:\\Outils Cabinet';
const PROGRAM = `${TOOLS}\\copie nuit\\copie.exe`;
const INTRUDER = `${TOOLS}\\copie.exe`;
const STAND_IN = 'C:\\Windows\\System32\\snmptrap.exe';
const FAILURE = /not recognized|Exception|HRESULT|Cannot /;
const SILENT = /^\s*$/;
const literally = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');

export const PART_FOUR_CHAPTER_TWENTY: readonly TutorialStep[] = [
  server('ch20-compter', 'Get-Service | Group-Object Status | Format-Table Name,Count', [/^Stopped\s+\d+$/m, /^Running\s+\d+$/m]),
  server('ch20-spouleur', 'Get-Service Spooler | Format-List Name,DisplayName,Description,Status,StartType,UserName,BinaryPathName', [/^DisplayName\s+: Print Spooler$/m, /^Status\s+: Running$/m, /^UserName\s+: LocalSystem$/m]),
  server('ch20-comptes', 'Get-Service | Where-Object Status -eq Running | Group-Object UserName | Format-Table Name,Count', [/^LocalSystem\s+2\d$/m, /^NT AUTHORITY\\LocalService\s+\d+$/m, /^NT AUTHORITY\\NetworkService\s+\d+$/m]),
  server('ch20-dependances', 'Stop-Service RpcSs\nGet-Service RpcSs -DependentServices | Measure-Object | Select-Object Count\n(Get-Service Spooler).DependentServices.Count', [/because it has dependent services/, /^0$/m]),
  server('ch20-avant', `Get-Service | Select-Object Name,Status,StartType,UserName,BinaryPathName | Export-Csv ${INVENTORY}\\services-avant.csv\nImport-Csv ${INVENTORY}\\services-avant.csv | Where-Object Name -eq Spooler`, [/^BinaryPathName : C:\\Windows\\System32\\spoolsv\.exe$/m], { forbids: [FAILURE] }),
  server('ch20-arreter', 'Stop-Service Spooler\nSet-Service Spooler -StartupType Disabled\nGet-Service Spooler | Format-Table Name,Status,StartType\nnet start Spooler', [/^Spooler\s+Stopped\s+Disabled/m, /3521|1058/]),
  server('ch20-trace', "Get-WinEvent -FilterHashtable @{LogName='System';Id=7036,7040} -MaxEvents 2 | Format-List Id,Message", [/Print Spooler service entered the stopped state/, /changed from auto start to disabled/]),
  server('ch20-candidats', "$inutiles = 'AudioSrv','AudioEndpointBuilder','bthserv','lfsvc','MapsBroker','PcaSvc','PrintNotify','SharedAccess','ShellHWDetection','wisvc','wlidsvc','WpnService'\nGet-Service $inutiles | Format-Table Name,DisplayName,Status,StartType", [/^bthserv\s+Bluetooth Support Service\s+Stopped\s+Manual/m, /^MapsBroker\s.*Running\s+Automatic/m], { forbids: [FAILURE] }),
  server('ch20-desactiver', 'Get-Service $inutiles | Where-Object Status -eq Running | Stop-Service\nGet-Service $inutiles | Set-Service -StartupType Disabled\nGet-Service $inutiles | Group-Object Status,StartType | Format-Table Name,Count', [/^Stopped, Disabled\s+12$/m], { forbids: [FAILURE] }),
  server('ch20-ports', `Compare-Object (Get-Content ${INVENTORY}\\ports.txt) (${LISTENING_PORTS})`, [/^spoolsv\s+<=\s*$/m], { forbids: [/=>/] }),
  linux('ch20-partage', 'SRV-SAUVEGARDE', `smbclient //${ARPEGE.servers.windows}/Compta -U 'marie%${HARDENED_PASSWORDS.marie}' -c 'ls'`, [/clients\.csv/]),
  server('ch20-retour', `Import-Csv ${INVENTORY}\\services-avant.csv | Where-Object Name -eq ShellHWDetection | ForEach-Object {\n  Set-Service $_.Name -StartupType $_.StartType -Status $_.Status\n}\nGet-Service ShellHWDetection | Format-Table Name,Status,StartType`, [/^ShellHWDetection\s+Running\s+Automatic/m], { forbids: [FAILURE] }),
  server('ch20-installer', `mkdir "${TOOLS}\\copie nuit" | Out-Null\nCopy-Item ${STAND_IN} "${PROGRAM}"\nicacls "${TOOLS}\\copie nuit" /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Users:(OI)(CI)RX"\nNew-Service -Name CopieNuit -DisplayName "Copie de nuit" -BinaryPathName "${PROGRAM}" -StartupType Automatic\nStart-Service CopieNuit\nGet-Process copie -IncludeUserName | Format-List Name,Path,UserName`, [new RegExp(`^Path\\s+: ${literally(PROGRAM)}$`, 'm'), /^UserName : NT AUTHORITY\\SYSTEM$/m], { forbids: [FAILURE] }),
  serverAs('ch20-julien', 'julien', `Copy-Item ${STAND_IN} "${PROGRAM}"\nCopy-Item ${STAND_IN} C:\\Outils.exe\nCopy-Item ${STAND_IN} "${INTRUDER}"\nGet-ChildItem "${TOOLS}"\nRestart-Service CopieNuit`, [/Access to the path 'C:\\Outils\.exe' is denied/, /^-a---.*copie\.exe$/m, /Cannot open 'CopieNuit' service|Cannot open CopieNuit/]),
  server('ch20-redemarrer', 'shutdown /r /t 0 /d p:4:1 /c "Redemarrage mensuel"', [SILENT]),
  server('ch20-prise', 'Get-Process copie -IncludeUserName | Format-List Name,Path,UserName', [new RegExp(`^Path\\s+: ${literally(INTRUDER)}$`, 'm'), /^UserName : NT AUTHORITY\\SYSTEM$/m]),
  server('ch20-chercher', `Get-CimInstance Win32_Service | Where-Object PathName -match '^[^"]* [^"]*\\.exe' | Format-List Name,PathName,StartName,StartMode`, [/^Name\s+: CopieNuit$/m], { forbids: [/svchost/] }),
  server('ch20-reparer', `sc.exe config CopieNuit binPath= '"${PROGRAM}"'\nsc.exe qc CopieNuit`, [new RegExp(`BINARY_PATH_NAME\\s+: "${literally(PROGRAM)}"`)], { forbids: [FAILURE] }),
  server('ch20-intrus', `Remove-Item "${INTRUDER}"\nStop-Service CopieNuit\nRemove-Item "${INTRUDER}"\nStart-Service CopieNuit\n(Get-Process copie).Path`, [/denied/, new RegExp(`^${literally(PROGRAM)}$`, 'm')]),
  server('ch20-dossier', `icacls "${TOOLS}" /inheritance:r /grant "Administrators:(OI)(CI)F" "SYSTEM:(OI)(CI)F" "Users:(OI)(CI)RX"\nicacls "${TOOLS}"`, [/BUILTIN\\Users:\(OI\)\(CI\)\(RX\)/], { forbids: [/Authenticated Users/] }),
  server('ch20-compte', `sc.exe config CopieNuit obj= "NT AUTHORITY\\LocalService"\nRestart-Service CopieNuit\nGet-Process copie -IncludeUserName | Format-List Name,Path,UserName`, [/^UserName : NT AUTHORITY\\LocalService$/m], { forbids: [FAILURE] }),
  server('ch20-installes', "Get-WinEvent -FilterHashtable @{LogName='System';Id=7045} | Format-List Id,Message", [/^Service Name:\s+CopieNuit$/m, /^Service Account:\s+LocalSystem$/m]),
  server('ch20-desinstaller', `Stop-Service CopieNuit\nRemove-Service CopieNuit\nRemove-Item "${TOOLS}" -Recurse\nGet-Service CopieNuit`, [/Cannot find any service with service name 'CopieNuit'/]),
  server('ch20-inventaire', `Get-Service | Select-Object Name,Status,StartType,UserName,BinaryPathName | Export-Csv ${INVENTORY}\\services.csv\n${LISTENING_PORTS} | Set-Content ${INVENTORY}\\ports.txt\nCompare-Object (Import-Csv ${INVENTORY}\\services-avant.csv) (Import-Csv ${INVENTORY}\\services.csv) -Property Name,StartType | Where-Object SideIndicator -eq '=>' | Sort-Object Name`, [/^Spooler\s+Disabled\s+=>/m], { forbids: [/ShellHWDetection/, /CopieNuit/] }),
  server('ch20-exo-installateur', `New-Service -Name Telecopie -BinaryPathName 'C:\\Program Files\\Outil Fax\\fax.exe' -StartupType Manual | Out-Null`, [SILENT]),
  server('ch20-exo-serveur', 'Get-Service LanmanServer | Format-List Name,DisplayName,Description,Status\nStop-Service LanmanServer -Force\nGet-Service LanmanServer | Format-Table Name,Status,StartType', [/^LanmanServer\s+Stopped/m], { forbids: [FAILURE] }),
  linux('ch20-exo-marie', 'SRV-SAUVEGARDE', `smbclient //${ARPEGE.servers.windows}/Compta -U 'marie%${HARDENED_PASSWORDS.marie}' -c 'ls'`, [/NT_STATUS|failed/]),
  server('ch20-exo-relancer', `Start-Service LanmanServer\nGet-Service LanmanServer | Format-Table Name,Status,StartType\nCompare-Object (Get-Content ${INVENTORY}\\ports.txt) (${LISTENING_PORTS})\nGet-SmbShare | Format-Table Name,Path`, [/^LanmanServer\s+Running\s+Automatic/m, /^Compta\s+C:\\Compta\s*$/m], { forbids: [FAILURE, /=>|<=/] }),
  server('ch20-exo-telecopie', `Get-CimInstance Win32_Service | Where-Object PathName -match '^[^"]* [^"]*\\.exe' | Format-List Name,PathName\nsc.exe config Telecopie binPath= '"C:\\Program Files\\Outil Fax\\fax.exe"'\nGet-CimInstance Win32_Service | Where-Object PathName -match '^[^"]* [^"]*\\.exe' | Measure-Object | Select-Object Count\nRemove-Service Telecopie`, [/^Name\s+: Telecopie$/m, /^\s+0\s*$/m], { forbids: [FAILURE] }),
];
