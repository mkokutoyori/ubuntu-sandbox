import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE } from './plan';
import { dotted, ios, linux, powershell, server } from './steps/builders';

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
  server('partage', 'Get-SmbShareAccess -Name Compta', [/AccountName\s*:\s*Everyone/, /AccessRight\s*:\s*Full/]),
  server('bureau-a-distance', 'Get-NetTCPConnection -State Listen -LocalPort 3389', [/LocalPort\s*:\s*3389/]),
  linux('port-ouvert', 'PC-PIRATE', `nmap -p 445,3389 ${s.windows}`, [/^445\/tcp\s+open/m, /^3389\/tcp\s+open/m]),
]);

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-cabinet.json': departure('00-cabinet'),
};
