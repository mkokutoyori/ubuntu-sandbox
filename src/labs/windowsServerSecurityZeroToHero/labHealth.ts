import type { TutorialStep } from '@/labs/tutorial/engine';
import { REPLIES } from '@/labs/tutorial/pingResults';
import { ARPEGE, DOMAIN_PASSWORDS, HARDENED_PASSWORDS } from './plan';
import { DOMAIN_SERVER } from './domainServer';
import { administrator, dotted, ios, linux, powershell, server } from './steps/builders';
import { MARIE_CREDENTIALS, MSTSC, TECHNICIAN_CREDENTIALS } from './steps/partThree';
import { SOPHIE_AFTER_THE_NIGHT } from './steps/partSix';
import { reach, reached } from './steps/partThreeFirewall';

const { router: r, servers: s } = ARPEGE;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const departure = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('routeur', 'R-ARPEGE', 'enable\nshow ip interface brief', [
    new RegExp(`GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/2\\s+${dotted(r.internet)}\\s+YES manual up\\s+up`),
  ]),
  powershell('postes-vers-serveur', 'PC-ADMIN', `ping -n 2 ${s.windows}`, [REPLIES(2)]),
  powershell('compta-vers-serveur', 'PC-COMPTA', `ping -n 2 ${s.windows}`, [REPLIES(2)]),
  linux('internet-vers-serveur', 'PC-PIRATE', `ping -c 2 ${s.windows}`, [/2 packets transmitted, 2 received, 0% packet loss/]),
  linux('sauvegarde-vers-serveur', 'SRV-SAUVEGARDE', `ping -c 2 ${s.windows}`, [/2 packets transmitted, 2 received, 0% packet loss/]),
  server('comptes', 'Get-LocalUser | Format-Table Name,Enabled', [/^marie\s+True\s*$/m, /^stagiaire\s+True\s*$/m]),
  server('administrateurs', 'net localgroup Administrators', [/^marie$/m, /^stagiaire$/m]),
  server('partage', 'Get-SmbShareAccess -Name Compta', [/^Compta\s+\*\s+Everyone\s+Allow\s+Full\s*$/m]),
  server('bureau-a-distance', 'Get-NetTCPConnection -State Listen -LocalPort 3389', [/LocalPort\s*:\s*3389/]),
  linux('port-ouvert', 'PC-PIRATE', `nmap -Pn -p 445,3389 ${s.windows}`, [/^445\/tcp\s+open/m, /^3389\/tcp\s+open/m]),
]);

const network = (lab: string): readonly TutorialStep[] => health(lab, [
  powershell('postes-vers-serveur', 'PC-ADMIN', `ping -n 2 ${s.windows}`, [REPLIES(2)]),
  powershell('compta-vers-serveur', 'PC-COMPTA', `ping -n 2 ${s.windows}`, [REPLIES(2)]),
  linux('sauvegarde-vers-serveur', 'SRV-SAUVEGARDE', `ping -c 2 ${s.windows}`, [/2 packets transmitted, 2 received, 0% packet loss/]),
]);

const comptaAs = (account: string, password: string): string =>
  `smbclient //${s.windows}/Compta -U '${account}%${password}' -c 'get clients.csv /tmp/clients.csv'`;

const endOfPartTwo = (lab: string): readonly TutorialStep[] => [...network(lab), ...health(lab, [
  server('administrateurs', 'Get-LocalGroupMember Administrators | Format-Table Name', [/^SRV-ARPEGE\\Administrator\s*$/m, /^SRV-ARPEGE\\adm-tech\s*$/m], { forbids: [/marie/, /stagiaire/] }),
  server('comptes', 'Get-LocalUser | Format-Table Name,Enabled', [/^paul\s+False\s*$/m, /^sophie\s+True\s*$/m], { forbids: [/stagiaire/] }),
  server('politique', 'net accounts', [/^Minimum password length:\s+12$/m, /^Lockout threshold:\s+5$/m]),
  server('ntfs', 'icacls C:\\Compta\nicacls C:\\Compta\\Archives', [
    /^\s+SRV-ARPEGE\\Comptables:\(OI\)\(CI\)\(M\)$/m, /^\s+SRV-ARPEGE\\Comptables:\(OI\)\(CI\)\(RX\)$/m,
  ], { forbids: [/BUILTIN\\Users/] }),
  server('partage', 'Get-SmbShareAccess -Name Compta\nGet-SmbShare -Name Compta | Format-List EncryptData\nGet-SmbServerConfiguration | Format-List RequireSecuritySignature', [
    /^Compta\s+\*\s+Comptables\s+Allow\s+Change\s*$/m, /^EncryptData : True$/m, /^RequireSecuritySignature : True$/m,
  ], { forbids: [/Everyone/] }),
  linux('sophie-lit', 'SRV-SAUVEGARDE', comptaAs('sophie', HARDENED_PASSWORDS.sophie), [/^getting file \\clients\.csv/m]),
  linux('paul-refuse', 'SRV-SAUVEGARDE', comptaAs('paul', HARDENED_PASSWORDS.paul), [/^session setup failed: NT_STATUS_ACCOUNT_DISABLED$/m]),
  linux('julien-refuse', 'SRV-SAUVEGARDE', comptaAs('julien', HARDENED_PASSWORDS.julien), [/^tree connect failed: NT_STATUS_ACCESS_DENIED$/m]),
  linux('administrateur-refuse', 'PC-PIRATE', comptaAs('Administrator', HARDENED_PASSWORDS.administrator), [/^session setup failed: NT_STATUS_LOGON_TYPE_NOT_GRANTED$/m]),
  powershell('bureau-a-distance-technicien', 'PC-ADMIN', `${MSTSC}\nhostname\nlogoff`, [/^PowerShell 7\.6\.0$/m, /^SRV-ARPEGE$/m], { typed: TECHNICIAN_CREDENTIALS }),
  powershell('bureau-a-distance-marie-refusee', 'PC-COMPTA', MSTSC, [
    /^The connection was denied because the user account is not authorized for remote login\.$/m,
  ], { typed: MARIE_CREDENTIALS }),
  linux('archives-en-lecture', 'SRV-SAUVEGARDE', `echo x > /tmp/x.csv\nsmbclient //${s.windows}/Compta -U 'sophie%${HARDENED_PASSWORDS.sophie}' -c 'cd Archives; put /tmp/x.csv x.csv'`, [
    /^NT_STATUS_ACCESS_DENIED opening remote file \\Archives\\x\.csv$/m,
  ]),
])];

const closedServer = (lab: string, ports: string, ruleCount: number, sophie: string = HARDENED_PASSWORDS.sophie): readonly TutorialStep[] => [...network(lab), ...health(lab, [
  server('ports', "(Get-NetTCPConnection -State Listen | Select-Object -ExpandProperty LocalPort | Sort-Object -Unique) -join ' '", [new RegExp(`^${ports}$`, 'm')]),
  server('pare-feu', 'Get-NetFirewallProfile | Format-Table Name,DefaultInboundAction,LogBlocked', [/^Domain\s+Block\s+True\s*$/m, /^Private\s+Block\s+True\s*$/m, /^Public\s+Block\s+True\s*$/m]),
  server('regles', 'Compare-Object (Get-Content C:\\Administration\\regles.txt) (Get-NetFirewallRule -Direction Inbound -Enabled True | Select-Object -ExpandProperty Name | Sort-Object)\n(Get-Content C:\\Administration\\regles.txt).Count', [new RegExp(`^${ruleCount}$`, 'm')], { forbids: [/=>/, /<=/] }),
  server('relais', 'netsh interface portproxy show all\nGet-ItemProperty "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows NT\\DNSClient" | Format-List Enable*', [/^EnableMulticast : 0$/m], { forbids: [/8445/] }),
  powershell('poste-admin', 'PC-ADMIN', reach('22,135,445,3389,5986'), [reached(22, true), reached(135, false), reached(445, true), reached(3389, true), reached(5986, true)]),
  powershell('poste-compta', 'PC-COMPTA', reach('445,3389,5986'), [reached(445, true), reached(3389, true), reached(5986, false)]),
  linux('sophie-lit', 'SRV-SAUVEGARDE', comptaAs('sophie', sophie), [/^getting file \\clients\.csv/m]),
  linux('pirate-dehors', 'PC-PIRATE', `ping -c 1 -W 1 ${s.windows}\nnmap -Pn ${s.windows}`, [/100% packet loss/, /1000 filtered/], { forbids: [/\/tcp\s+open/] }),
  powershell('bureau-a-distance-technicien', 'PC-ADMIN', `${MSTSC}\nhostname\nlogoff`, [/^SRV-ARPEGE$/m], { typed: TECHNICIAN_CREDENTIALS }),
])];

const endOfPartThree = (lab: string): readonly TutorialStep[] => closedServer(lab, '22 135 445 3389 5986 49664 49665 49666 49667 49668 49669', 22);

const endOfPartFour = (lab: string, sophie?: string): readonly TutorialStep[] => [...closedServer(lab, '22 135 445 3389 5986 8530 49664 49665 49666 49667 49669', 23, sophie), ...health(lab, [
  server('controle', 'pwsh -File C:\\Administration\\controle.ps1', [
    /^Dernier correctif\s+: KB5073457$/m, /^Protection active\s+: True$/m, /^Age des signatures\s+: [01] jour/m, /^Exclusions\s+:\s*$/m,
    /^Services modifies\s+:\s*$/m, /^Ports modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m,
  ]),
  server('services', 'Get-Service Spooler,bthserv,wuauserv | Format-Table Name,StartType', [/^Spooler\s+Disabled\s*$/m, /^bthserv\s+Disabled\s*$/m, /^wuauserv\s+Manual\s*$/m]),
  server('intrus-partis', 'Get-Service WinTurbo,CopieNuit\nGet-ChildItem C:\\Users\\Public -File', [/Cannot find any service with service name 'WinTurbo'/], { forbids: [/turbo\.exe/, /cle\.com/] }),
  server('taches', 'Get-ScheduledTask Arpege-* | Format-Table TaskName,State', [/^Arpege-Definitions\s+Ready/m, /^Arpege-Controle\s+Ready/m]),
  server('controle-du-lendemain', 'Get-Content C:\\Administration\\controle.txt', [/^Services modifies\s+:\s*$/m], { advanceMs: 86_400_000 }),
])];

const endOfPartSix = (lab: string): readonly TutorialStep[] => [...endOfPartFour(lab, SOPHIE_AFTER_THE_NIGHT), ...health(lab, [
  server('audit', 'auditpol /get "/category:Detailed Tracking,Object Access"', [/^\s+File System\s+Success and Failure$/m, /^\s+Process Creation\s+Success$/m]),
  server('journaux', 'Get-Content C:\\Administration\\controle.txt', [/^Audit modifie\s+:\s*$/m, /^Dernier envoi\s+: il y a \d+ minute/m]),
  server('administrateurs', 'net localgroup Administrators', [/^adm-tech$/m], { forbids: [/support/] }),
  server('trace', 'net user passage Un-bref-detour-1 /add\nnet user passage /delete', [/The command completed successfully/]),
  linux('copie', 'SRV-SAUVEGARDE', `grep ' 4720 ' /var/log/distants/${ARPEGE.servers.windows}.log | grep -c 'passage'`, [/^1$/m], { advanceMs: 120_000 }),
])];

const runas = (login: string, command: string): string => `runas /user:ARPEGE\\${login} powershell\n${command}\nexit`;

const endOfPartSeven = (lab: string): readonly TutorialStep[] => [...network(lab), ...health(lab, [
  administrator('domaine', DOMAIN_SERVER, 'Get-ADDomain | Format-List DNSRoot\nGet-Service NTDS,Kdc,DNS', [/^DNSRoot : arpege\.lan$/m, /^Running\s+NTDS/m, /^Running\s+Kdc/m, /^Running\s+DNS/m]),
  administrator('controle-du-domaine', DOMAIN_SERVER, 'pwsh -File C:\\Administration\\domaine.ps1', [/^Chefs en plus ou en moins :\s*$/m, /^Mots de passe eternels\s+:\s*$/m, /^Strategies debranchees\s+:\s*$/m]),
  administrator('membres', 'PC-COMPTA', 'Test-ComputerSecureChannel\ngpresult /r /scope computer', [/^True$/m, /^\s+Postes - protections$/m, /^\s+Postes - LAPS$/m]),
  administrator('crieurs-muets', 'PC-COMPTA', 'gpupdate /force\nGet-NetUDPEndpoint | Where-Object LocalPort -in 5353,5355', [/completed successfully/], { forbids: [/^\s+535[35]\s*$/m] }),
  administrator('marie-lit', 'PC-COMPTA', runas('marie', 'Get-Content \\\\SRV-ARPEGE\\Compta\\clients.csv'), [/Boulangerie Dupain/], { typed: HARDENED_PASSWORDS.marie }),
  administrator('paul-refuse', 'PC-COMPTA', runas('paul', 'net use \\\\SRV-ARPEGE\\Compta'), [/System error 5 has occurred/], { typed: HARDENED_PASSWORDS.paul }),
  administrator('vieux-mot-de-passe', 'PC-COMPTA', 'net use \\\\PC-ADMIN\\C$ /user:PC-ADMIN\\Administrator Arpege2020', [/System error 1326 has occurred/]),
  administrator('laps', 'PC-ADMIN', runas('depannage', 'Get-LapsADPassword PC-COMPTA -AsPlainText'), [/^ComputerName\s+: PC-COMPTA$/m, /^Password\s+: \S{20}$/m], { typed: DOMAIN_PASSWORDS.support }),
  linux('pirate-dehors', 'PC-PIRATE', `nmap -Pn ${s.controller}\nnmap -Pn ${s.windows}`, [/1000 filtered/], { forbids: [/\/tcp\s+open/] }),
])];

const endOfPartEight = (lab: string): readonly TutorialStep[] => [...endOfPartSeven(lab), ...health(lab, [
  server('disques', 'Get-BitLockerVolume | Format-Table MountPoint,VolumeStatus,ProtectionStatus\nTest-Path D:\\Archives\\clients-2015.csv', [/^C:\s+FullyEncrypted\s+On/m, /^D:\s+FullyEncrypted\s+On/m, /^True$/m]),
  administrator('disque-du-poste', 'PC-COMPTA', 'Get-BitLockerVolume | Format-Table MountPoint,ProtectionStatus', [/^C:\s+On/m]),
  server('controle-du-coffre', 'pwsh -File C:\\Administration\\coffre.ps1\npwsh -File C:\\Administration\\controle.ps1', [
    /^Disques non proteges\s+:\s*$/m, /^Sites en clair\s+:\s*$/m, /^Certificats a renouveler :\s*$/m, /^Ports modifies\s+:\s*$/m, /^Regles modifiees\s+:\s*$/m,
  ]),
  powershell('agenda', 'PC-COMPTA', 'curl.exe -s -o NUL -w "%{http_code} %{ssl_verify_result}" https://srv-arpege.arpege.lan/', [/^401 0$/m]),
])];

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-cabinet.json': departure('00-cabinet'),
  '10-fin-de-la-partie-2.json': endOfPartTwo('10-fin-de-la-partie-2'),
  '17-fin-de-la-partie-3.json': endOfPartThree('17-fin-de-la-partie-3'),
  '21-fin-de-la-partie-4.json': endOfPartFour('21-fin-de-la-partie-4'),
  '26-fin-de-la-partie-6.json': endOfPartSix('26-fin-de-la-partie-6'),
  '31-fin-de-la-partie-7.json': endOfPartSeven('31-fin-de-la-partie-7'),
  '34-fin-de-la-partie-8.json': endOfPartEight('34-fin-de-la-partie-8'),
};
