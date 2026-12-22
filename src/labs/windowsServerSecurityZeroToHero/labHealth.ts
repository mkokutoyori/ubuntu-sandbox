import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE, HARDENED_PASSWORDS } from './plan';
import { dotted, ios, linux, powershell, server } from './steps/builders';
import { MARIE_CREDENTIALS, MSTSC, TECHNICIAN_CREDENTIALS } from './steps/partThree';

const { router: r, servers: s } = ARPEGE;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const departure = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('routeur', 'R-ARPEGE', 'enable\nshow ip interface brief', [
    new RegExp(`GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/2\\s+${dotted(r.internet)}\\s+YES manual up\\s+up`),
  ]),
  powershell('postes-vers-serveur', 'PC-ADMIN', `ping -n 2 ${s.windows}`, [/\(0% loss\)/]),
  powershell('compta-vers-serveur', 'PC-COMPTA', `ping -n 2 ${s.windows}`, [/\(0% loss\)/]),
  linux('internet-vers-serveur', 'PC-PIRATE', `ping -c 2 ${s.windows}`, [/2 packets transmitted, 2 received, 0% packet loss/]),
  linux('sauvegarde-vers-serveur', 'SRV-SAUVEGARDE', `ping -c 2 ${s.windows}`, [/2 packets transmitted, 2 received, 0% packet loss/]),
  server('comptes', 'Get-LocalUser | Format-Table Name,Enabled', [/^marie\s+True\s*$/m, /^stagiaire\s+True\s*$/m]),
  server('administrateurs', 'net localgroup Administrators', [/^marie$/m, /^stagiaire$/m]),
  server('partage', 'Get-SmbShareAccess -Name Compta', [/^Compta\s+\*\s+Everyone\s+Allow\s+Full\s*$/m]),
  server('bureau-a-distance', 'Get-NetTCPConnection -State Listen -LocalPort 3389', [/LocalPort\s*:\s*3389/]),
  linux('port-ouvert', 'PC-PIRATE', `nmap -p 445,3389 ${s.windows}`, [/^445\/tcp\s+open/m, /^3389\/tcp\s+open/m]),
]);

const network = (lab: string): readonly TutorialStep[] => health(lab, [
  powershell('postes-vers-serveur', 'PC-ADMIN', `ping -n 2 ${s.windows}`, [/\(0% loss\)/]),
  powershell('compta-vers-serveur', 'PC-COMPTA', `ping -n 2 ${s.windows}`, [/\(0% loss\)/]),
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

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-cabinet.json': departure('00-cabinet'),
  '10-fin-de-la-partie-2.json': endOfPartTwo('10-fin-de-la-partie-2'),
};
