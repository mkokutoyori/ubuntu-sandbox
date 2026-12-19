import type { TutorialStep } from '@/labs/tutorial/engine';
import { TILLEULS } from './plan';
import { dotted, ios, linux, powershell } from './steps/builders';

const RECEIVED = /2 packets transmitted, 2 received, 0% packet loss/;
const { router: r, servers: s } = TILLEULS;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const departure = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('routeur', 'R-TILLEULS', 'enable\nshow ip interface brief', [
    new RegExp(`GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up`),
    new RegExp(`GigabitEthernet0/2\\s+${dotted(r.internet)}\\s+YES manual up\\s+up`),
  ]),
  linux('postes-vers-serveur', 'PC-ADMIN', 'ping -c 2 srv-tilleuls', [RECEIVED]),
  linux('serveur-vers-sauvegarde', 'SRV-TILLEULS', 'ping -c 2 srv-sauvegarde', [RECEIVED]),
  linux('internet-vers-serveur', 'PC-PIRATE', `ping -c 2 ${s.clinic}`, [RECEIVED]),
  powershell('accueil-vers-serveur', 'PC-ACCUEIL', 'Test-Connection srv-tilleuls -Count 2', [/Success/], { forbids: [/TimedOut|DestinationHostUnreachable/] }),
  linux('site', 'PC-ADMIN', 'curl -s -m 5 http://srv-tilleuls', [/Clinique veterinaire des Tilleuls/]),
  linux('services', 'SRV-TILLEULS', 'systemctl is-active ssh nginx vsftpd', [/^active\nactive\nactive$/m]),
  linux('serveur-nu', 'SRV-TILLEULS', 'systemctl is-active fail2ban auditd freeradius oracle-ohasd', [/^inactive\ninactive\ninactive\ninactive$/m]),
  linux('fichier-ouvert', 'SRV-TILLEULS', 'stat -c %a /srv/dossiers/patients.csv', [/^666$/m]),
  linux('root-en-ssh', 'SRV-TILLEULS', 'grep "^PermitRootLogin" /etc/ssh/sshd_config', [/^PermitRootLogin yes$/m]),
]);

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-clinique.json': departure('00'),
};
