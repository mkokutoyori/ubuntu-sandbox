import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE, WEBMASTER } from './plan';
import { administrator, ios, linux, powershell } from './steps/builders';

const RECEIVED = /2 packets transmitted, 2 received, 0% packet loss/;
const { router: r, servers: s } = BRULERIE;

const health = (lab: string, steps: readonly TutorialStep[]): readonly TutorialStep[] =>
  steps.map((step) => ({ ...step, id: `${lab}:${step.id}` }));

const network = (lab: string): readonly TutorialStep[] => health(lab, [
  linux('bureaux-vers-serveurs', 'PC-ADMIN', 'ping -c 2 srv-logs', [RECEIVED]),
  linux('serveurs-vers-bureaux', 'SRV-LOGS', 'ping -c 2 pc-compta', [RECEIVED]),
  powershell('windows-vers-collecteur', 'SRV-FICHIERS', 'Test-Connection srv-logs -Count 2', [/Success/], { forbids: [/TimedOut|DestinationHostUnreachable/] }),
  linux('boutique', 'PC-ADMIN', 'curl -s -m 5 http://srv-web', [/Brulerie Mirabelle - la boutique en ligne/]),
]);

const centralised = (lab: string, received: { readonly linux: string; readonly cisco: string }): readonly TutorialStep[] => health(lab, [
  linux('web-parle', 'SRV-WEB', 'logger -t reprise "bonjour du web"', [/^$/m]),
  linux('admin-parle', 'PC-ADMIN', 'logger -t reprise "bonjour des bureaux"', [/^$/m]),
  ios('commutateur-parle', 'SW-BUREAU', 'enable\nconfigure terminal\nend', [/%SYS-5-CONFIG_I/]),
  linux('linux-entendus', 'SRV-LOGS', `grep -rhc 'reprise: bonjour du web' ${received.linux}\ngrep -rh 'reprise: bonjour des bureaux' /var/log | head -n 1`, [/^1$/m, /pc-admin .*reprise: bonjour des bureaux$/m], { advanceMs: 2_000 }),
  linux('cisco-entendu', 'SRV-LOGS', `tail -n 1 ${received.cisco}`, [/SW-BUREAU .*%SYS-5-CONFIG_I: Configured from console by console$/m]),
  linux('configuration-valide', 'SRV-LOGS', 'rsyslogd -N1', [/^rsyslogd: End of config validation run\. Bye\.$/m], { forbids: [/error/i] }),
  administrator('taches-windows', 'SRV-FICHIERS', '(Get-ScheduledTask -TaskName Transfert-Echecs).State', [/^Ready$/m]),
]);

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
  '07-fin-de-la-partie-1.json': [...network('07'), ...health('07', [
    ios('tampon-du-routeur', 'R-MIRABELLE', 'enable\nshow logging | include Buffer logging', [/Buffer logging: +level informational/]),
    linux('journal-de-la-boutique', 'SRV-WEB', 'logger -t reprise "bonjour"\ntail -n 1 /var/log/syslog', [/ srv-web reprise: bonjour$/m]),
  ])],
  '12-fin-de-la-partie-2.json': [...network('12'), ...centralised('12', { linux: '/var/log/syslog', cisco: '/var/log/cisco.log' })],
  '17-fin-de-la-partie-3.json': [...network('17'), ...centralised('17', { linux: '/var/log/machines/srv-web/messages.log', cisco: '/var/log/machines/SW-BUREAU/messages.log' })],
  '22-fin-de-la-partie-4.json': [...network('22'), ...centralised('22', { linux: '/var/log/machines/srv-web/messages.log', cisco: '/var/log/machines/SW-BUREAU/messages.log' }), ...health('22', [
    linux('enveloppe', 'SRV-LOGS', 'openssl x509 -checkend 0 -noout -in /etc/rsyslog.tls/srv-logs.crt\nufw status | head -n 1\ncat /etc/cron.d/bilan', [/^Certificate will not expire$/m, /^Status: active$/m, /\/usr\/local\/sbin\/bilan$/m]),
  ])],
};
