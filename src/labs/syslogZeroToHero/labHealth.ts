import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE, WEBMASTER } from './plan';
import { ios, linux, powershell } from './steps/builders';

const RECEIVED = /2 packets transmitted, 2 received, 0% packet loss/;
const { router: r, servers: s } = BRULERIE;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const departure = (lab: string): readonly TutorialStep[] => health(lab, [
  ios('routeur', 'R-MIRABELLE', 'enable\nshow ip interface brief', [new RegExp(`GigabitEthernet0/0\\s+${r.offices.replace(/\./g, '\\.')}\\s+YES manual up\\s+up`), new RegExp(`GigabitEthernet0/1\\s+${r.servers.replace(/\./g, '\\.')}\\s+YES manual up\\s+up`)]),
  linux('bureaux-vers-serveurs', 'PC-ADMIN', 'ping -c 2 srv-logs', [RECEIVED]),
  linux('serveurs-vers-bureaux', 'SRV-LOGS', 'ping -c 2 pc-compta', [RECEIVED]),
  linux('commutateur-serveurs', 'SRV-LOGS', `ping -c 2 ${s.switch}`, [RECEIVED]),
  powershell('windows-vers-collecteur', 'PC-COMPTA', 'Test-Connection srv-logs -Count 2', [/Success/], { forbids: [/TimedOut|DestinationHostUnreachable/] }),
  powershell('serveur-fichiers', 'SRV-FICHIERS', 'Test-Connection srv-web -Count 2', [/Success/], { forbids: [/TimedOut|DestinationHostUnreachable/] }),
  linux('boutique', 'PC-ADMIN', 'curl -s -m 5 http://srv-web', [/Brulerie Mirabelle - la boutique en ligne/]),
  linux('journalisation-locale', 'SRV-LOGS', 'systemctl is-active rsyslog systemd-journald', [/^active\nactive$/m]),
  linux('compte-de-la-boutique', 'SRV-WEB', `getent passwd ${WEBMASTER.login}`, [new RegExp(`^${WEBMASTER.login}:x:\\d+:\\d+:${WEBMASTER.fullName}:/home/${WEBMASTER.login}:/bin/bash$`, 'm')]),
  linux('demarrage-propre', 'SRV-WEB', 'grep -c "" /var/log/syslog\ngrep -c " SRV-WEB \\|Stopping\\|Stopped" /var/log/syslog', [/^[1-9]\d*\n0$/m]),
]);

export const LAB_HEALTH: Readonly<Record<string, readonly TutorialStep[]>> = {
  '00-brulerie.json': departure('00'),
};
