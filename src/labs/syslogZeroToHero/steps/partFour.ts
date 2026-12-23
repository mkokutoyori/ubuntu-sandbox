import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE } from '../plan';
import { administrator, dotted, ios, linux } from './builders';

const { servers: s } = BRULERIE;
const COLLECTOR = s.logs;
const ISO_SECONDS = '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d';
const ALERT = (host: string, text: string): RegExp =>
  new RegExp(`^ecrit ${ISO_SECONDS}\\+00:00 recu ${ISO_SECONDS}\\.\\d{6}\\+00:00 ${host} ERR root: ${text}$`, 'm');
const IOS_CLOCK = '\\d\\d:\\d\\d:\\d\\d\\.\\d{3} UTC \\w{3} \\w{3} +\\d+ \\d{4}';
const FOLLOW_THE_COLLECTOR = "sed -i 's/^pool .*/server srv-logs iburst/' /etc/chrony/chrony.conf";
const IOS_FOLLOWS = `configure terminal\nntp server ${COLLECTOR}\nend`;
const WINDOWS_FOLLOWS = 'w32tm /config /manualpeerlist:srv-logs /syncfromflags:manual /update\nRestart-Service w32time';

const TIME_SERVER = [
  "sed -i 's/^pool /#pool /' /etc/chrony/chrony.conf",
  "cat >> /etc/chrony/chrony.conf <<'FIN'",
  'local stratum 8',
  'allow 192.168.0.0/16',
  'FIN',
  'systemctl restart chrony',
].join('\n');

const RELP_INPUT = [
  "cat > /etc/rsyslog.d/23-relp.conf <<'FIN'",
  'module(load="imrelp")',
  'input(type="imrelp" port="2514")',
  'FIN',
  'rsyslogd -N1',
  'systemctl restart rsyslog',
  "ss -tln | grep 2514",
].join('\n');

const RELP_FORWARDING = [
  "cat > /etc/rsyslog.d/90-centralisation.conf <<'FIN'",
  'module(load="omrelp")',
  '*.* action(type="omrelp" target="srv-logs" port="2514"',
  '           queue.type="LinkedList" queue.filename="vers-srv-logs"',
  '           queue.saveOnShutdown="on" action.resumeRetryCount="-1")',
  'FIN',
  'rsyslogd -N1',
  'systemctl restart rsyslog',
].join('\n');
const CONFIG_VALID = /^rsyslogd: End of config validation run\. Bye\.$/m;
const FREEZE = 'systemctl kill -s STOP rsyslog\nps -o pid,stat,cmd -C rsyslogd';
const FROZEN = /^ +\d+ Ts +\/usr\/sbin\/rsyslogd -n -iNONE$/m;
const PARCELS = (from: number, to: number): string =>
  Array.from({ length: to - from + 1 }, (_, index) => `logger -t brulerie "Colis ${from + index} expedie"`).join('\n');
const PARCEL_LINE = (number: number): string => `${ISO_SECONDS}[.\\d]*\\+00:00 srv-web notice brulerie: Colis ${number} expedie`;
const WEB_JOURNAL = '/var/log/machines/srv-web/messages.log';
const established = (waiting: string, local: string, localPort: string, remote: string, remotePort: string): RegExp =>
  new RegExp(`^ESTAB +${waiting} +0 +${dotted(local)}:${localPort} +${dotted(remote)}:${remotePort}\\b`, 'm');

export const PART_FOUR_STEPS: readonly TutorialStep[] = [
  linux('ch18-etat', 'SRV-LOGS', 'timedatectl', [/^System clock synchronized: no$/m, /^ +NTP service: active$/m, /^ +Time zone: Etc\/UTC \(UTC, \+0000\)$/m]),
  linux('ch18-avance', 'SRV-WEB', "systemctl stop chrony\ndate -s '+7 minutes'", [/ UTC \d{4}$/m]),
  linux('ch18-sonne', 'PC-ADMIN', 'logger -p user.err "on sonne a la porte"', [/^$/m], { advanceMs: 60_000 }),
  linux('ch18-ouverte', 'SRV-WEB', 'logger -p user.err "la porte est ouverte"', [/^$/m], { advanceMs: 60_000 }),
  linux('ch18-refermee', 'PC-ADMIN', 'logger -p user.err "la porte est refermee"', [/^$/m], { advanceMs: 60_000 }),
  linux('ch18-histoire', 'SRV-LOGS', "grep porte /var/log/alertes.log | sort | cut -d' ' -f 2,5-", [
    /pc-admin ERR root: on sonne a la porte\n.* pc-admin ERR root: la porte est refermee\n.* srv-web ERR root: la porte est ouverte$/m,
  ], { advanceMs: 2_000 }),
  linux('ch18-deux-heures', 'SRV-LOGS', 'grep porte /var/log/alertes.log', [ALERT('pc-admin', 'on sonne a la porte'), ALERT('srv-web', 'la porte est ouverte'), ALERT('pc-admin', 'la porte est refermee')], {
    capture: { DOORSAID: /ecrit \S+T(\d\d:\d\d:\d\d)\S+ recu \S+ srv-web ERR root: la porte est ouverte/, DOORGOT: /recu \S+T(\d\d:\d\d:\d\d)\S+ srv-web ERR root: la porte est ouverte/ },
  }),
  linux('ch18-source', 'SRV-LOGS', 'grep ^pool /etc/chrony/chrony.conf\nchronyc activity', [/^pool 2\.debian\.pool\.ntp\.org iburst$/m, /^0 sources online$/m, /^8 sources with unknown address$/m]),
  linux('ch18-serveur', 'SRV-LOGS', TIME_SERVER, [/^$/m]),
  linux('ch18-serveur-vu', 'SRV-LOGS', 'chronyc tracking | head -n 2\nss -lun | grep :123', [/^Reference ID +: 7F7F0101 \(\)$/m, /^Stratum +: 8$/m, /0\.0\.0\.0:123/]),
  linux('ch18-client', 'SRV-WEB', `${FOLLOW_THE_COLLECTOR}\ngrep ^server /etc/chrony/chrony.conf\nsystemctl start chrony`, [/^server srv-logs iburst$/m]),
  linux('ch18-client-vu', 'SRV-WEB', 'chronyc sources', [new RegExp(`^\\^\\* ${dotted(COLLECTOR)} +8 `, 'm')], { advanceMs: 15_000 }),
  linux('ch18-saut', 'SRV-WEB', 'grep chronyd /var/log/syslog | tail -n 3', [/Selected source 192\.168\.50\.10 \(srv-logs\)$/m, /System clock was stepped by -(419|420)\.\d+ seconds$/m]),
  linux('ch18-makestep', 'SRV-WEB', 'grep makestep /etc/chrony/chrony.conf', [/^makestep 1 3$/m]),
  linux('ch18-grince', 'SRV-WEB', 'logger -p user.err "la porte grince"', [/^$/m]),
  linux('ch18-grince-vu', 'SRV-LOGS', 'tail -n 1 /var/log/alertes.log', [
    new RegExp(`^ecrit (${ISO_SECONDS})\\+00:00 recu \\1\\.\\d{6}\\+00:00 srv-web ERR root: la porte grince$`, 'm'),
  ], { advanceMs: 2_000 }),
  linux('ch18-aveu', 'SRV-WEB', 'timedatectl | grep synchronized\nlogger --rfc5424 -s "je suis a l\'heure"', [/^System clock synchronized: yes$/m, /\[timeQuality tzKnown="1" isSynced="1" syncAccuracy="\d+"\]/]),
  linux('ch18-admin', 'PC-ADMIN', `${FOLLOW_THE_COLLECTOR}\nsystemctl restart chrony`, [/^$/m]),
  ios('ch18-cisco', 'SW-BUREAU', `${IOS_FOLLOWS}\nshow clock detail`, [new RegExp(`^\\*${IOS_CLOCK}$`, 'm'), /^Time source is No time source$/m]),
  ios('ch18-cisco-serveurs', 'SW-SERVEURS', IOS_FOLLOWS, [/%SYS-5-CONFIG_I/]),
  ios('ch18-cisco-routeur', 'R-MIRABELLE', IOS_FOLLOWS, [/^Enter configuration commands/m]),
  ios('ch18-cisco-vu', 'SW-BUREAU', 'show clock detail\nshow ntp associations', [new RegExp(`^${IOS_CLOCK}$`, 'm'), /^Time source is NTP \(192\.168\.50\.10\)$/m, /^\*~192\.168\.50\.10 /m], { advanceMs: 420_000 }),
  ios('ch18-cisco-ligne', 'SW-BUREAU', 'configure terminal\nend\nshow logging | include CONFIG_I', [/^\*\w{3} +\d+ [\d:.]+: %SYS-5-CONFIG_I/m, /^\w{3} +\d+ [\d:.]+: %SYS-5-CONFIG_I/m]),
  administrator('ch18-windows-avant', 'SRV-FICHIERS', 'w32tm /query /source', [/^Local CMOS Clock$/m]),
  administrator('ch18-windows', 'SRV-FICHIERS', WINDOWS_FOLLOWS, [/^The command completed successfully\.$/m]),
  administrator('ch18-windows-compta', 'PC-COMPTA', WINDOWS_FOLLOWS, [/^The command completed successfully\.$/m]),
  administrator('ch18-windows-vu', 'SRV-FICHIERS', 'w32tm /query /source\nw32tm /query /status | Select-String Stratum', [/^srv-logs$/m, /^Stratum: 9 /m], { advanceMs: 60_000 }),
  linux('ch18-clients', 'SRV-LOGS', 'chronyc clients', [/^192\.168\.50\.20 +\d+ /m, /^192\.168\.50\.30 +\d+ /m, /^192\.168\.10\.21 +\d+ /m, /^192\.168\.10\.2 +\d+ /m]),

  linux('ch19-fige', 'SRV-LOGS', FREEZE, [FROZEN]),
  linux('ch19-colis', 'SRV-WEB', `${PARCELS(1, 3)}\nss -tn | grep ':514 '`, [established('0', s.web, '\\d+', COLLECTOR, '514')], { advanceMs: 1000 }),
  linux('ch19-boite', 'SRV-LOGS', `ss -tn | grep ${s.web}\ngrep -c Colis ${WEB_JOURNAL}`, [established('[1-9]\\d*', COLLECTOR, '514', s.web, '\\d+'), /^0$/m], {
    advanceMs: 1000, capture: { WAITING: new RegExp(`^ESTAB +(\\d+) +0 +${dotted(COLLECTOR)}:514 `, 'm') },
  }),
  linux('ch19-tue', 'SRV-LOGS', 'systemctl kill -s KILL rsyslog', [/^$/m]),
  linux('ch19-tue-vu', 'SRV-LOGS', `systemctl is-active rsyslog\ngrep -c Colis ${WEB_JOURNAL}`, [/^active$/m, /^0$/m], { advanceMs: 2000 }),
  linux('ch19-paquet', 'SRV-LOGS', 'apt install -y rsyslog-relp', [/^Setting up librelp0 /m, /^Setting up rsyslog-relp /m]),
  linux('ch19-paquet-web', 'SRV-WEB', 'apt install -y rsyslog-relp | tail -n 1', [/^Setting up rsyslog-relp /m]),
  linux('ch19-serveur', 'SRV-LOGS', RELP_INPUT, [CONFIG_VALID, /0\.0\.0\.0:2514/]),
  linux('ch19-client', 'SRV-WEB', `${RELP_FORWARDING}\nss -tn | grep 2514`, [CONFIG_VALID, established('0', s.web, '\\d+', COLLECTOR, '2514')]),
  linux('ch19-ecoute', 'SRV-LOGS', 'tcpdump -n -A -c 2 -i eth0 tcp port 2514 > /tmp/relp.txt 2>/dev/null &', [/^\[1\] \d+$/m]),
  linux('ch19-bonjour', 'SRV-WEB', 'logger -t brulerie "Le facteur est passe"', [/^$/m], { advanceMs: 2000 }),
  linux('ch19-ecoute-vue', 'SRV-LOGS', "grep -a -o -E '[0-9]+ (syslog|rsp) .*' /tmp/relp.txt", [
    new RegExp(`^(\\d+) syslog \\d+ <13>${ISO_SECONDS}\\.\\d{6}\\+00:00 srv-web brulerie: Le facteur est passe\\n\\1 rsp 6 200 OK$`, 'm'),
  ], { advanceMs: 1000, capture: { TXNR: /^(\d+) syslog \d+ </m, TXLEN: /^\d+ syslog (\d+) </m } }),
  linux('ch19-refige', 'SRV-LOGS', FREEZE, [FROZEN]),
  linux('ch19-colis-relp', 'SRV-WEB', PARCELS(4, 5), [/^$/m], { advanceMs: 1000 }),
  linux('ch19-retue', 'SRV-LOGS', `ss -tn | grep ${s.web}\nsystemctl kill -s KILL rsyslog`, [established('[1-9]\\d*', COLLECTOR, '2514', s.web, '\\d+')]),
  linux('ch19-retue-vu', 'SRV-LOGS', `systemctl is-active rsyslog\ngrep -c Colis ${WEB_JOURNAL}`, [/^active$/m, /^0$/m], { advanceMs: 2000 }),
  linux('ch19-colis-6', 'SRV-WEB', PARCELS(6, 6), [/^$/m]),
  linux('ch19-retrouves', 'SRV-LOGS', `grep Colis ${WEB_JOURNAL}`, [
    new RegExp(`^${PARCEL_LINE(4)}\\n${PARCEL_LINE(5)}\\n${PARCEL_LINE(6)}$`, 'm'),
  ], { advanceMs: 5000, forbids: [/Colis [123]/] }),
  linux('ch19-raconte', 'SRV-WEB', "grep 'rsyslogd:.*relp' /var/log/syslog | tail -n 3", [
    /librelp error 10007\[connection broken\] forwarding to server srv-logs:2514 - suspending/, /action 'action-\d+-omrelp' suspended/, /action 'action-\d+-omrelp' resumed/,
  ]),
  linux('ch19-admin', 'PC-ADMIN', `apt install -y rsyslog-relp | tail -n 1\n${RELP_FORWARDING}`, [/^Setting up rsyslog-relp /m, CONFIG_VALID]),
  linux('ch19-admin-essai', 'PC-ADMIN', 'logger -t brulerie "Bien recu, merci"', [/^$/m], { advanceMs: 1000 }),
  linux('ch19-bilan', 'SRV-LOGS', "tail -n 1 /var/log/machines/pc-admin/messages.log\nss -tn | grep ':2514 '", [
    /pc-admin notice brulerie: Bien recu, merci$/m, established('0', COLLECTOR, '2514', s.web, '\\d+'),
  ], { advanceMs: 2000, capture: {
    WEBADDR: new RegExp(`:2514 +(${dotted(s.web)}):`), ADMINADDR: new RegExp(`:2514 +(?!${dotted(s.web)})([\\d.]+):`),
  } }),
];
