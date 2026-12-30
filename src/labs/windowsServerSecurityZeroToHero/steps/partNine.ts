import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE } from '../plan';
import { attackerAs, dotted, ios, linux, powershell, server } from './builders';
import { configure } from './partFive';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const { windows, backup } = ARPEGE.servers;
const SILENT = /^\s*$/;
const FAILURE = /ERROR -|not recognized|Access is denied|cannot find/i;

export const BACKUP_ACCOUNT = { login: 'sauvegarde', password: 'Une-copie-loin-du-feu-3' } as const;
const VAULT = '/srv/copies';
const VERSION = "$version = (wbadmin get versions | Select-String 'Version identifier: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value";
const RECOVER = '"-version:$version"';

const CARRIER = { login: 'retour', password: 'Le-temps-dun-aller-retour-9' } as const;
const BRING_OUT = [
  `useradd -m -s /bin/bash ${CARRIER.login}`,
  `echo '${CARRIER.login}:${CARRIER.password}' | chpasswd`,
  `cp -r "$(ls -d ${VAULT}/* | tail -n 1)/SRV-ARPEGE" /home/${CARRIER.login}/`,
  `chown -R ${CARRIER.login}: /home/${CARRIER.login}/SRV-ARPEGE`,
  `ls -l /home/${CARRIER.login}`,
].join('\n');
const OUTSIDE_COPY = /^d\S+\s+\d+ retour\s+retour.* SRV-ARPEGE$/m;
const PUT_AWAY = `userdel -r ${CARRIER.login}\nid ${CARRIER.login}`;
const GONE = /id: .retour.: no such user/;
const FETCH = `scp -r ${CARRIER.login}@${backup}:SRV-ARPEGE D:\\WindowsImageBackup\\\nwbadmin get versions -backupTarget:D:`;
const ENABLED_RULES = 'Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object';

export const PART_NINE_CHAPTER_THIRTY_FIVE: readonly TutorialStep[] = [
  server('ch35-inventaire', 'Get-ChildItem C:\\Compta -File | Format-Table Name,Length,LastWriteTime\nGet-ChildItem C:\\Administration | Format-Table Name\nGet-Volume | Format-Table DriveLetter,Size,SizeRemaining', [/^clients\.csv\s+\d+/m, /^controle\.ps1\s*$/m, /^D\s/m]),
  server('ch35-absent', 'wbadmin get versions', [/not recognized/]),
  server('ch35-installer', 'Install-WindowsFeature Windows-Server-Backup\nwbadmin get versions', [/^True\s+No/m, /^ERROR - No backup was found\.$/m]),
  server('ch35-premiere', 'wbadmin start backup -backupTarget:D: "-include:C:\\Compta,C:\\Administration" -systemState -quiet', [/^The backup operation successfully completed\.$/m, /^Log of files successfully backed up:$/m], { forbids: [FAILURE] }),
  server('ch35-versions', 'wbadmin get versions', [/^Backup target: Fixed Disk labeled D:$/m, /^Can recover: .*System State/m]),
  server('ch35-disque', 'Get-ChildItem D:\\WindowsImageBackup -Recurse | Format-Table Name,Length', [/^SRV-ARPEGE\s*$/m, /\.vhdx\s+\d+/, /^GlobalCatalog/m]),
  server('ch35-compte', [
    `New-LocalUser ${BACKUP_ACCOUNT.login} -Description 'Vient chercher les copies' -Password (Read-Host 'Mot de passe' -AsSecureString) -PasswordNeverExpires | Out-Null`,
    `icacls D:\\WindowsImageBackup /inheritance:r /grant "Administrators:(OI)(CI)F" /grant "SYSTEM:(OI)(CI)F" /grant "${BACKUP_ACCOUNT.login}:(OI)(CI)RX"`,
    `New-SmbShare -Name Sauvegardes$ -Path D:\\WindowsImageBackup -ReadAccess ${BACKUP_ACCOUNT.login} -EncryptData $true | Format-Table Name,Path`,
    'Get-SmbShareAccess Sauvegardes$ | Format-Table AccountName,AccessRight',
  ].join('\n'), [/Successfully processed 1 files/, /sauvegarde\s+Read/], { typed: BACKUP_ACCOUNT.password, forbids: [/Everyone/] }),
  server('ch35-porte', `pwsh -File C:\\Administration\\controle.ps1 | Select-String modifi`, [/^Services modifies\s+: wbengine$/m, /^Regles modifiees\s+: .*FPS-SMB-In-TCP/m]),
  server('ch35-refermer', [
    `Compare-Object (Get-Content C:\\Administration\\regles.txt) (${ENABLED_RULES}) | ForEach-Object { Disable-NetFirewallRule -Name $_.InputObject }`,
    'Get-Service | Select-Object Name,Status,StartType,UserName,BinaryPathName | Export-Csv C:\\Administration\\services.csv',
    'pwsh -File C:\\Administration\\controle.ps1 | Select-String modifi',
  ].join('\n'), [/^Services modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m]),
  linux('ch35-coffre', 'SRV-SAUVEGARDE', [
    `mkdir -p ${VAULT}`,
    `chmod 700 ${VAULT}`,
    'cat > /root/.arpege <<FIN',
    `username = ${BACKUP_ACCOUNT.login}`,
    `password = ${BACKUP_ACCOUNT.password}`,
    'FIN',
    'chmod 600 /root/.arpege',
    'ls -l /root/.arpege',
  ].join('\n'), [/^-rw-------\s+1 root root/m]),
  linux('ch35-tirer', 'SRV-SAUVEGARDE', [
    "cat > /usr/local/bin/copier-arpege <<'FIN'",
    '#!/bin/bash',
    `jour=${VAULT}/$(date +%F)`,
    'mkdir -p "$jour" && cd "$jour" || exit 1',
    `smbclient '//${windows}/Sauvegardes$' -A /root/.arpege -c 'recurse; prompt; mget *' || exit 1`,
    'find SRV-ARPEGE -type f -exec sha256sum {} + > empreintes.txt',
    'chmod -R a-w "$jour"',
    'FIN',
    'chmod 700 /usr/local/bin/copier-arpege',
    'copier-arpege',
    `du -sh ${VAULT}/*`,
  ].join('\n'), [/getting file \\SRV-ARPEGE\\.*\.vhdx of size \d+ as SRV-ARPEGE\/Backup/, /\/srv\/copies\/\d{4}-\d\d-\d\d$/m], { forbids: [/NT_STATUS/] }),
  linux('ch35-empreinte', 'SRV-SAUVEGARDE', `cd ${VAULT}/* && sha256sum -c empreintes.txt`, [/\.vhdx: OK$/m, /GlobalCatalog: OK$/m], { forbids: [/FAILED/] }),
  linux('ch35-lecture-seule', 'SRV-SAUVEGARDE', `echo essai > /tmp/essai.txt\nsmbclient '//${windows}/Sauvegardes$' -A /root/.arpege -c 'put /tmp/essai.txt essai.txt'\nsmbclient '//${windows}/Compta' -A /root/.arpege -c ls`, [/NT_STATUS_ACCESS_DENIED opening remote file \\essai\.txt/, /tree connect failed: NT_STATUS_ACCESS_DENIED/]),
  server('ch35-hors-de-portee', `net view \\\\${backup}\n445,2049,22 | ForEach-Object { Test-NetConnection ${backup} -Port $_ -WarningAction SilentlyContinue } | Format-Table RemotePort,TcpTestSucceeded`, [/System error/, /^\s+445\s+False/m, /^\s+22\s+True/m]),
  server('ch35-tache', [
    '$action = New-ScheduledTaskAction -Execute pwsh.exe -Argument "-Command wbadmin start backup -backupTarget:D: \'-include:C:\\Compta,C:\\Administration\' -systemState -quiet > C:\\Administration\\sauvegarde.txt"',
    '$heure = New-ScheduledTaskTrigger -Daily -At 1am',
    'Register-ScheduledTask -TaskName Arpege-Sauvegarde -Action $action -Trigger $heure -User SYSTEM -RunLevel Highest | Format-Table TaskName,State',
  ].join('\n'), [/^Arpege-Sauvegarde\s+Ready/m]),
  linux('ch35-cron', 'SRV-SAUVEGARDE', "echo '30 3 * * * root /usr/local/bin/copier-arpege > /var/log/copier-arpege.log 2>&1' > /etc/cron.d/copier-arpege\ncat /etc/cron.d/copier-arpege", [/^30 3 \* \* \* root/m]),
  server('ch35-lendemain', 'Get-Content C:\\Administration\\sauvegarde.txt | Select-String successfully\nwbadmin get versions | Select-String identifier', [/The backup operation successfully completed\./, /Version identifier.*\n+.*Version identifier/], { advanceMs: DAY_MS }),
  linux('ch35-deux-copies', 'SRV-SAUVEGARDE', `du -sh ${VAULT}/*\ntail -n 2 /var/log/copier-arpege.log`, [/(?:\/srv\/copies\/\d{4}-\d\d-\d\d\s+){1}\S+\s+\/srv\/copies\//, /KiloBytes\/sec/], { forbids: [/NT_STATUS/] }),
  linux('ch35-exo-abimer', 'SRV-SAUVEGARDE', `cp -r "$(ls -d ${VAULT}/* | tail -n 1)" /tmp/essai\nchmod -R u+w /tmp/essai\nprintf x >> "$(find /tmp/essai -name GlobalCatalog)"\nls -l "$(find /tmp/essai -name GlobalCatalog)"`, [/GlobalCatalog$/m]),
  linux('ch35-exo-controler', 'SRV-SAUVEGARDE', 'cd /tmp/essai && sha256sum -c empreintes.txt; echo "code $?"\ncd && rm -r /tmp/essai', [/GlobalCatalog: FAILED$/m, /WARNING: 1 computed checksum did NOT match/, /^code 1$/m]),
];

export const PART_NINE_CHAPTER_THIRTY_SIX: readonly TutorialStep[] = [
  server('ch36-gaffe', 'Remove-Item C:\\Compta\\clients.csv\nGet-ChildItem C:\\Compta -File', [SILENT]),
  server('ch36-version', `${VERSION}\n$version\nwbadmin get items ${RECOVER}`, [/^\d\d\/\d\d\/\d{4}-\d\d:\d\d$/m, /mounted at C: \(Selected Files\)/]),
  server('ch36-a-cote', `${VERSION}\nNew-Item -ItemType Directory C:\\Retour | Out-Null\nwbadmin start recovery ${RECOVER} -items:C:\\Compta\\clients.csv -itemType:File -recoveryTarget:C:\\Retour -quiet\nGet-Content C:\\Retour\\clients.csv`, [/^Total files recovered: 1$/m, /Boulangerie Dupain/], { forbids: [FAILURE] }),
  server('ch36-a-sa-place', `${VERSION}\nwbadmin start recovery ${RECOVER} -items:C:\\Compta\\clients.csv -itemType:File -overwrite:Overwrite -quiet | Select-String recovered\nicacls C:\\Compta\\clients.csv\nRemove-Item C:\\Retour -Recurse`, [/Total files recovered: 1/, /Successfully processed 1 files/], { forbids: [FAILURE] }),
  server('ch36-dossier', `${VERSION}\nicacls C:\\Compta | Set-Content C:\\Administration\\droits-avant.txt\nRemove-Item C:\\Compta -Recurse -Force\nwbadmin start recovery ${RECOVER} -items:C:\\Compta -itemType:File -recursive -overwrite:Overwrite -quiet | Select-String 'Total'\nCompare-Object (Get-Content C:\\Administration\\droits-avant.txt) (icacls C:\\Compta)\nGet-SmbShare Compta | Format-Table Name,Path`, [/Total files recovered: \d+/, /^Compta\s+C:\\Compta/m], { forbids: [FAILURE, /=>|<=/] }),
  server('ch36-cliche', 'vssadmin create shadow /for=C:\nvssadmin list shadows', [/Successfully created shadow copy for 'C:\\'/, /Shadow Copy Volume: \\\\\?\\GLOBALROOT\\Device\\HarddiskVolumeShadowCopy\d+/]),
  server('ch36-cliche-lire', [
    "Set-Content C:\\Compta\\clients.csv 'id;client;solde'",
    "$cliche = (vssadmin list shadows | Select-String 'Shadow Copy Volume: (.*)' | Select-Object -Last 1).Matches.Groups[1].Value.Trim()",
    'Copy-Item -LiteralPath "$cliche\\Compta\\clients.csv" C:\\Compta\\clients.csv',
    'Get-Content C:\\Compta\\clients.csv',
  ].join('\n'), [/Boulangerie Dupain/], { forbids: [FAILURE] }),
  server('ch36-cliche-taille', 'vssadmin list shadowstorage\nGet-ScheduledTask -TaskName Arpege-* | Format-Table TaskName,State', [/Maximum Shadow Copy Storage space/, /^Arpege-Sauvegarde/m]),
  server('ch36-etat-casse', "Remove-Item 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa' -Recurse -Force\nRemove-LocalUser sauvegarde\nGet-LocalUser | Format-Table Name,Enabled", [/^Administrator\s+True/m], { forbids: [/^sauvegarde/m] }),
  server('ch36-etat', `${VERSION}\nwbadmin start systemstaterecovery ${RECOVER} -quiet`, [/A computer restart is required/], { typed: 'Y', forbids: [FAILURE] }),
  server('ch36-etat-apres', "Get-LocalUser sauvegarde | Format-Table Name,Enabled\nGet-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Lsa' | Format-List LmCompatibilityLevel,RunAsPPL", [/^sauvegarde\s+True/m, /^LmCompatibilityLevel\s*: \d/m]),
  server('ch36-disque-mort', 'Remove-Item D:\\WindowsImageBackup\\* -Recurse -Force\nwbadmin get versions -backupTarget:D:', [/ERROR - No backup was found\./]),
  linux('ch36-rendre', 'SRV-SAUVEGARDE', `cd "$(ls -d ${VAULT}/* | tail -n 1)" && sha256sum --quiet -c empreintes.txt && echo COPIE INTACTE`, [/^COPIE INTACTE$/m]),
  linux('ch36-sortir', 'SRV-SAUVEGARDE', BRING_OUT, [OUTSIDE_COPY]),
  server('ch36-ramener', FETCH, [/\.vhdx\s+100%/, /Version identifier: /], { typed: CARRIER.password, forbids: [FAILURE] }),
  server('ch36-preuve', `${VERSION}\nRemove-Item C:\\Compta\\clients.csv\nwbadmin start recovery ${RECOVER} -items:C:\\Compta\\clients.csv -itemType:File -overwrite:Overwrite -quiet | Select-String Total\nGet-Content C:\\Compta\\clients.csv`, [/Total files recovered: 1/, /Boulangerie Dupain/], { forbids: [FAILURE] }),
  linux('ch36-ranger', 'SRV-SAUVEGARDE', PUT_AWAY, [GONE]),
  server('ch36-exo-memo', `Set-Content C:\\Compta\\memo.txt 'Rappeler M. Dubois'\nRemove-Item C:\\Compta\\memo.txt\n${VERSION}\nwbadmin start recovery ${RECOVER} -items:C:\\Compta\\memo.txt -itemType:File -quiet`, [/ERROR|recovered: 0|not/i]),
];

const CUT = { server: 'FastEthernet0/2', uplink: 'FastEthernet0/1' } as const;
const COPY = `/var/log/distants/${windows}.log`;

export const PART_NINE_CHAPTER_THIRTY_SEVEN: readonly TutorialStep[] = [
  server('ch37-degats', [
    "Get-ChildItem C:\\Compta -File | ForEach-Object { Set-Content $_.FullName '#### illisible ####'; Rename-Item $_.FullName \"$($_.Name).perdu\" }",
    "Set-Content C:\\Compta\\LISEZ-MOI.txt 'Vos fichiers sont illisibles. Ceci est un exercice.'",
    'vssadmin delete shadows /all /quiet',
    'Remove-Item D:\\WindowsImageBackup\\* -Recurse -Force',
  ].join('\n'), [/vssadmin 1\.1/], { forbids: [/cannot find/i] }),
  server('ch37-constat', 'Get-ChildItem C:\\Compta | Format-Table Name,Length,LastWriteTime\nGet-Content C:\\Compta\\LISEZ-MOI.txt,C:\\Compta\\clients.csv.perdu\nwbadmin get versions -backupTarget:D:\nvssadmin list shadows', [/clients\.csv\.perdu/, /Ceci est un exercice/, /No backup was found/, /No items found/], { advanceMs: 2 * MINUTE_MS }),
  ios('ch37-isoler', 'SW-SERVEURS', `enable\n${configure(`interface ${CUT.server}\ndescription SRV-ARPEGE isole\nshutdown`)}\nshow interfaces ${CUT.server} status`, [/disabled/]),
  powershell('ch37-isole', 'PC-ADMIN', `Test-NetConnection ${windows} -Port 445 -WarningAction SilentlyContinue | Format-List TcpTestSucceeded\nping -n 1 ${backup}`, [/^TcpTestSucceeded : False$/m, new RegExp(`Reply from ${dotted(backup)}`)]),
  linux('ch37-coffre', 'SRV-SAUVEGARDE', `for jour in ${VAULT}/*; do cd $jour; echo $jour $(sha256sum -c empreintes.txt | grep -c ': OK$') fichiers intacts; done`, [/\/srv\/copies\/\d{4}-\d\d-\d\d \d+ fichiers intacts/]),
  linux('ch37-journal', 'SRV-SAUVEGARDE', `grep ' 4688 ' ${COPY} | grep 'vssadmin.exe' | grep delete | tail -n 1 | grep -oE '^[^ ]+|Account Name: [^ ]+|Process Command Line: .* Token' | sed 's/<109>1 //; s/ Token//'`, [/Account Name: /, /vssadmin.* delete shadows/]),
  linux('ch37-premier', 'SRV-SAUVEGARDE', `grep ' 4663 ' ${COPY} | grep 'Compta.*clients.csv' | grep WriteData | tail -n 1 | cut -d ' ' -f 1-4`, [/^\d{4}-\d\d-\d\dT\S+ SRV-ARPEGE \d+ 4663$/m]),
  server('ch37-nettoyer', 'pwsh -File C:\\Administration\\controle.ps1\nGet-LocalGroupMember Administrators | Format-Table Name\nGet-ScheduledTask | Where-Object TaskPath -eq \\ | Format-Table TaskName,State', [/^Services modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m, /^Demarrage auto\s+:\s*$/m, /Administrator/]),
  ios('ch37-ilot', 'SW-SERVEURS', `enable\n${configure(`interface ${CUT.uplink}\nshutdown\ninterface ${CUT.server}\nno shutdown`)}\nshow interfaces status | exclude notconnect`, [/Fa0\/1\s.*disabled/, /Fa0\/2\s.*connected/]),
  linux('ch37-sortir', 'SRV-SAUVEGARDE', BRING_OUT, [OUTSIDE_COPY]),
  server('ch37-ramener', FETCH, [/\.vhdx\s+100%/, /Version identifier: /], { typed: CARRIER.password, forbids: [FAILURE] }),
  server('ch37-restaurer', `${VERSION}\nRemove-Item C:\\Compta\\* -Recurse -Force\nwbadmin start recovery ${RECOVER} -items:C:\\Compta -itemType:File -recursive -overwrite:Overwrite -quiet | Select-String 'Total'`, [/Total files recovered: \d+/, /Total files failed: 0/], { forbids: [FAILURE] }),
  server('ch37-verifier', 'Get-ChildItem C:\\Compta | Format-Table Name,Length\nGet-Content C:\\Compta\\clients.csv\nCompare-Object (Get-Content C:\\Administration\\droits-avant.txt) (icacls C:\\Compta)\nGet-SmbShare Compta,Sauvegardes$ | Format-Table Name,Path', [/^clients\.csv\s+\d+/m, /Boulangerie Dupain/, /^Compta\s+C:\\Compta/m], { forbids: [/perdu/, /=>|<=/] }),
  server('ch37-nouvelle-copie', 'wbadmin start backup -backupTarget:D: "-include:C:\\Compta,C:\\Administration" -systemState -quiet | Select-String successfully\nvssadmin create shadow /for=C:', [/The backup operation successfully completed/, /Successfully created shadow copy/], { forbids: [FAILURE] }),
  linux('ch37-coffre-ferme', 'SRV-SAUVEGARDE', `${PUT_AWAY}\ncopier-arpege | tail -n 1\ndu -sh ${VAULT}/*`, [GONE, /KiloBytes\/sec/], { forbids: [/NT_STATUS/] }),
  ios('ch37-rouvrir', 'SW-SERVEURS', `enable\n${configure(`interface ${CUT.uplink}\nno shutdown\ninterface ${CUT.server}\nno description`)}\nshow interfaces status | exclude notconnect`, [/Fa0\/1\s.*connected/]),
  powershell('ch37-bureaux', 'PC-ADMIN', `Test-NetConnection ${windows} -Port 445 -WarningAction SilentlyContinue | Format-List TcpTestSucceeded`, [/^TcpTestSucceeded : True$/m], { advanceMs: MINUTE_MS }),
  attackerAs('ch37-pirate', 'user', `nmap -Pn ${windows}\nnmap -Pn ${backup}`, [/1000 filtered/], { forbids: [/\/tcp\s+open/] }),
];
