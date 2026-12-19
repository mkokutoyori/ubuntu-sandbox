import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE, WEBMASTER } from '../plan';
import { ios, linux, powershell } from './builders';

const { router: r, offices: o, servers: s } = BRULERIE;
const dotted = (address: string): string => address.replace(/\./g, '\\.');
const SYSLOG_STAMP = '\\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d';
const syslogLine = (rest: string): RegExp => new RegExp(`^${SYSLOG_STAMP} srv-web ${rest}$`, 'm');
const IOS_STAMP = '\\*\\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d\\.\\d{3}';
const iosLine = (rest: string): RegExp => new RegExp(`^${IOS_STAMP}: ${rest.replace(/[.()]/g, '\\$&')}$`, 'm');

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  linux('avant-propos-invite', 'SRV-LOGS', 'hostname', [/^srv-logs$/m]),

  linux('ch01-apercu-journal', 'SRV-WEB', 'tail -n 6 /var/log/syslog', [/^\w{3} [ \d]\d \d\d:\d\d:\d\d srv-web \S+: /m], { forbids: [/ SRV-WEB /, /Stopping|Stopped/] }),

  linux('ch02-pc-admin', 'PC-ADMIN', 'hostname\nip -br address', [/^pc-admin$/m, new RegExp(`^eth0\\s+UP\\s+${dotted(o.admin)}/${o.prefix}`, 'm'), /^lo\s+UNKNOWN\s+127\.0\.0\.1\/8/m]),
  linux('ch02-ping-srv-logs', 'PC-ADMIN', 'ping -c 2 srv-logs', [new RegExp(`^PING srv-logs \\(${dotted(s.logs)}\\)`, 'm'), /ttl=63 /, /2 packets transmitted, 2 received, 0% packet loss/]),
  linux('ch02-ping-pc-compta', 'PC-ADMIN', 'ping -c 2 pc-compta', [new RegExp(`^PING pc-compta \\(${dotted(o.compta)}\\)`, 'm'), /ttl=128 /, /2 packets transmitted, 2 received, 0% packet loss/]),
  ios('ch02-routeur', 'R-MIRABELLE', 'enable\nshow ip interface brief', [
    new RegExp(`^GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up$`, 'm'),
    /^GigabitEthernet0\/2\s+unassigned\s+YES unset\s+administratively down down$/m,
  ]),
  powershell('ch02-windows', 'PC-COMPTA', 'hostname\nipconfig', [/^PC-COMPTA$/m, new RegExp(`IPv4 Address[ .]*: ${dotted(o.compta)}$`, 'm'), new RegExp(`Default Gateway[ .]*: ${dotted(r.offices)}$`, 'm')]),
  powershell('ch02-windows-ping', 'PC-COMPTA', 'Test-Connection srv-logs -Count 2', [new RegExp(`^\\s+2 PC-COMPTA\\s+${dotted(s.logs)}\\s+\\d+\\s+32 Success$`, 'm')]),
  linux('ch02-boutique', 'PC-ADMIN', 'curl -s http://srv-web', [/<h1>Brulerie Mirabelle - la boutique en ligne<\/h1>/]),

  linux('ch03-var-log', 'SRV-WEB', 'ls /var/log', [/\bauth\.log\b/, /\bkern\.log\b/, /\bsyslog\b/, /journal/, /nginx/]),
  linux('ch03-anatomie', 'SRV-WEB', 'tail -n 3 /var/log/syslog', [syslogLine('systemd\\[1\\]: Reached target Multi-User System\\.')], {
    capture: { BOOTSTAMP: new RegExp(`^(${SYSLOG_STAMP}) srv-web systemd\\[1\\]: Reached target Multi-User System\\.$`, 'm') },
  }),
  linux('ch03-logger', 'SRV-WEB', 'logger "Livraison de cafe vert prevue jeudi"\ntail -n 1 /var/log/syslog', [syslogLine('root: Livraison de cafe vert prevue jeudi')]),
  linux('ch03-logger-tag', 'SRV-WEB', 'logger -t brulerie "Torrefaction du lot 42 terminee"\ntail -n 1 /var/log/syslog', [syslogLine('brulerie: Torrefaction du lot 42 terminee')]),
  linux('ch03-rsyslog', 'SRV-WEB', 'systemctl status rsyslog', [/Active: \S*active \(running\)/, /\/usr\/sbin\/rsyslogd -n -iNONE/, /imuxsock: Acquired UNIX socket/]),
  linux('ch03-droits', 'SRV-WEB', 'ls -l /var/log/syslog /var/log/auth.log /var/log/kern.log', [
    /^-rw-r----- 1 syslog adm +\d+ .+ \/var\/log\/auth\.log$/m, /^-rw-r----- 1 syslog adm +\d+ .+ \/var\/log\/syslog$/m,
  ]),
  linux('ch03-regles', 'SRV-WEB', "grep -v '^#' /etc/rsyslog.d/50-default.conf | grep -v '^$'", [/^auth,authpriv\.\*\s+\/var\/log\/auth\.log$/m, /^\*\.\*;auth,authpriv\.none\s+-\/var\/log\/syslog$/m]),
  linux('ch03-auth-warning', 'SRV-WEB', 'logger -t brulerie -p auth.warning "Badge refuse a la porte de l\'atelier"\ntail -n 1 /var/log/auth.log\ngrep -c atelier /var/log/syslog', [
    syslogLine("brulerie: Badge refuse a la porte de l'atelier"), /^0$/m,
  ]),
  linux('ch03-intrus', 'PC-ADMIN', `sshpass -p admin ssh -o StrictHostKeyChecking=no admin@srv-web hostname\necho $?\nsshpass -p margot2024 ssh ${WEBMASTER.login}@srv-web hostname\necho $?`, [
    /Permission denied, please try again\.\n5\n(?:.*\n)*Permission denied, please try again\.\n5$/m,
  ], { forbids: [/^srv-web$/m] }),
  linux('ch03-auth-log', 'SRV-WEB', 'grep sshd /var/log/auth.log', [
    syslogLine(`sshd\\[\\d+\\]: Invalid user admin from ${dotted(o.admin)} port \\d+`),
    syslogLine(`sshd\\[\\d+\\]: Failed password for invalid user admin from ${dotted(o.admin)} port \\d+ ssh2`),
    syslogLine(`sshd\\[\\d+\\]: Failed password for ${WEBMASTER.login} from ${dotted(o.admin)} port \\d+ ssh2`),
  ]),
  linux('ch03-compter', 'SRV-WEB', 'grep -c "Failed password" /var/log/auth.log', [/^2$/m]),
  linux('ch03-journalctl-n', 'SRV-WEB', 'journalctl -n 5', [syslogLine(`sshd\\[\\d+\\]: Connection closed by authenticating user ${WEBMASTER.login} ${dotted(o.admin)} port \\d+ \\[preauth\\]`)]),
  linux('ch03-journalctl-t', 'SRV-WEB', 'journalctl -t brulerie', [syslogLine('brulerie\\[\\d+\\]: Torrefaction du lot 42 terminee')]),
  linux('ch03-journalctl-u', 'SRV-WEB', 'journalctl -u ssh', [syslogLine('systemd\\[1\\]: Started OpenBSD Secure Shell server\\.'), syslogLine(`sshd\\[\\d+\\]: Failed password for ${WEBMASTER.login} .+`)]),
  linux('ch03-journalctl-p', 'SRV-WEB', 'logger -t brulerie -p local0.err "Four numero 2 en surchauffe"\njournalctl -p warning -b', [
    syslogLine("brulerie\\[\\d+\\]: Badge refuse a la porte de l'atelier"), syslogLine('brulerie\\[\\d+\\]: Four numero 2 en surchauffe'),
  ]),
  linux('ch03-disk-usage', 'SRV-WEB', 'journalctl --disk-usage', [/^Archived and active journals take up [\d.]+[BKMG] in the file system\.$/m]),
  linux('ch03-nginx', 'SRV-WEB', 'cat /var/log/nginx/access.log', [new RegExp(`^${dotted(o.admin)} - - \\[[^\\]]+\\] "GET / HTTP/1\\.1" 200 \\d+ "-" "curl/[\\d.]+"$`, 'm')]),

  ios('ch04-show-logging', 'R-MIRABELLE', 'enable\nshow logging', [
    /^Syslog logging: enabled /m, /^ {4}Console logging: level debugging, \d+ messages logged/m, /^ {4}Buffer logging: {2}level debugging, \d+ messages logged/m,
    /^ {4}Trap logging: level informational, \d+ message lines logged$/m, /^Log Buffer \(4096 bytes\):$/m,
    new RegExp(`^${IOS_STAMP}: %SYS-5-RESTART: System restarted --\\nCisco IOS Software, C2900 Software \\(C2900-UNIVERSALK9-M\\), Version 15\\.7\\(3\\)M5, RELEASE SOFTWARE \\(fc1\\)$`, 'm'),
    new RegExp(`^${IOS_STAMP}: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up$`, 'm'),
    /^Copyright \(c\) 1986-2025 by Cisco Systems, Inc\.$/m,
  ], { advanceMs: 60_000, keepBanner: true }),
  ios('ch04-coupure', 'SW-SERVEURS', 'enable\nconfigure terminal\ninterface FastEthernet0/4\nshutdown\nno shutdown\nend', [
    iosLine('%LINK-5-CHANGED: Interface FastEthernet0/4, changed state to administratively down'),
    iosLine('%LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/4, changed state to down'),
    iosLine('%LINK-3-UPDOWN: Interface FastEthernet0/4, changed state to up'),
    iosLine('%SYS-5-CONFIG_I: Configured from console by console'),
  ], { advanceMs: 60_000, capture: { CHANGEDAT: /^\*(\w{3} [ \d]\d \d\d:\d\d:\d\d\.\d{3}): %LINK-5-CHANGED/m } }),
  ios('ch04-relire', 'SW-SERVEURS', 'show logging | include FastEthernet0/4', [
    iosLine('%LINK-5-CHANGED: Interface FastEthernet0/4, changed state to administratively down'),
  ], { advanceMs: 20_000 }),
  ios('ch04-niveaux', 'R-MIRABELLE', 'show logging | include level', [
    /^ {4}Console logging: level debugging,/m, /^ {4}Monitor logging: level debugging, 0 messages logged,/m,
    /^ {4}Buffer logging: {2}level debugging,/m, /^ {4}Trap logging: level informational,/m,
  ], { advanceMs: 20_000 }),
  ios('ch04-console-calme', 'R-MIRABELLE', 'configure terminal\nlogging console warnings\ninterface GigabitEthernet0/2\nno shutdown\nshutdown\nend', [
    iosLine('%LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down'),
  ], { advanceMs: 40_000, forbids: [/%LINK-5-CHANGED/, /%SYS-5-CONFIG_I/] }),
  ios('ch04-tampon', 'R-MIRABELLE', 'show logging | include GigabitEthernet0/2|CONFIG_I', [
    iosLine('%LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down'),
    iosLine('%LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down'),
    iosLine('%SYS-5-CONFIG_I: Configured from console by console'),
  ], { advanceMs: 15_000 }),
  ios('ch04-tampon-taille', 'R-MIRABELLE', 'configure terminal\nlogging buffered 16384 informational\nend\nshow logging | include Buffer logging|Log Buffer', [
    /^ {4}Buffer logging: {2}level informational, \d+ messages logged/m, /^Log Buffer \(16384 bytes\):$/m,
  ], { advanceMs: 15_000 }),
  ios('ch04-horloge', 'R-MIRABELLE', 'show clock', [/^\*\d\d:\d\d:\d\d\.\d{3} UTC \w{3} \w{3} \d{1,2} \d{4}$/m], { advanceMs: 10_000 }),
  ios('ch04-horodatage', 'R-MIRABELLE', 'configure terminal\nservice timestamps log datetime msec localtime show-timezone year\nservice sequence-numbers\nend\nshow logging | include CONFIG_I', [
    /^000001: \*\w{3} [ \d]\d \d{4} \d\d:\d\d:\d\d\.\d{3} UTC: %SYS-5-CONFIG_I: Configured from console by console$/m,
  ], { advanceMs: 30_000 }),
  ios('ch04-bilan', 'R-MIRABELLE', 'show running-config | include ^logging|^service', [
    /^service timestamps log datetime msec localtime show-timezone year$/m, /^service sequence-numbers$/m,
    /^logging buffered 16384 informational$/m, /^logging console warnings$/m,
  ], { advanceMs: 10_000 }),
  ios('ch04-sauvegarde', 'R-MIRABELLE', 'write memory', [/^\[OK\]$/m]),
];
