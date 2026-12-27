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
const IOS_FOLLOWS = `configure terminal\nntp server ${COLLECTOR}\nend\nwrite memory`;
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

const TLS_DIR = '/etc/rsyslog.tls';
const papers = (host: string): string => [
  `      tls.caCert="${TLS_DIR}/autorite.crt"`,
  `      tls.myCert="${TLS_DIR}/${host}.crt"`,
  `      tls.myPrivKey="${TLS_DIR}/${host}.key"`,
].join('\n');

const REQUEST = (host: string): string => [
  `mkdir ${TLS_DIR}`,
  `cd ${TLS_DIR}`,
  `openssl req -new -newkey rsa:2048 -nodes -subj "/CN=${host}" -keyout ${host}.key -out ${host}.csr 2> /dev/null`,
  `chgrp syslog ${host}.key`,
  `chmod 640 ${host}.key`,
  'ls -l',
].join('\n');

const SIGN = (host: string): string =>
  `openssl x509 -req -days 365 -in /home/user/${host}.csr -CA autorite.crt -CAkey autorite.key -CAcreateserial -out /home/user/${host}.crt`;

const COLLECT = (host: string): string => `sshpass -p admin scp -o StrictHostKeyChecking=no user@pc-admin:${host}.crt user@pc-admin:autorite.crt .`;

const RELP_TLS_INPUT = [
  "cat > /etc/rsyslog.d/23-relp.conf <<'FIN'",
  'module(load="imrelp")',
  'input(type="imrelp" port="2514" tls="on"',
  papers('srv-logs'),
  '      tls.authMode="name" tls.permittedPeer=["srv-web", "pc-admin"])',
  'FIN',
  'rsyslogd -N1',
  'systemctl restart rsyslog',
].join('\n');

const RELP_TLS_FORWARDING = (host: string): string => [
  "cat > /etc/rsyslog.d/90-centralisation.conf <<'FIN'",
  'module(load="omrelp")',
  '*.* action(type="omrelp" target="srv-logs" port="2514" tls="on"',
  papers(host),
  '      tls.authMode="name" tls.permittedPeer=["srv-logs"]',
  '      queue.type="LinkedList" queue.filename="vers-srv-logs"',
  '      queue.saveOnShutdown="on" action.resumeRetryCount="-1")',
  'FIN',
  'rsyslogd -N1',
  'systemctl restart rsyslog',
].join('\n');

const LISTING = (name: string, mode: string, group: string): RegExp => new RegExp(`^${mode} 1 root ${group} +\\d+ \\w{3} [ \\d]\\d \\d\\d:\\d\\d ${name}$`, 'm');
const SIGNED = (host: string): RegExp => new RegExp(`^Certificate request self-signature ok\\nsubject=CN = ${host}$`, 'm');
const HANDSHAKE_REFUSED = (code: number, words: string): RegExp => new RegExp(`imrelp\\[2514\\]: error 'TLS handshake failed \\[gnutls error -${code}: ${words}\\]'`);
const DAY_MS = 86_400_000;
const SIZE = '[\\d.]+[KMG]?';
const DISK_USE = (percent: string): RegExp => new RegExp(`^/dev/sda1 +48G +${SIZE} +${SIZE} +${percent}% /$`, 'm');
const ROTATE_MACHINES = [
  "cat > /etc/logrotate.d/machines <<'FIN'",
  '/var/log/machines/*/*.log {',
  '    daily',
  '    rotate 30',
  '    dateext',
  '    compress',
  '    delaycompress',
  '    missingok',
  '    notifempty',
  '    sharedscripts',
  '    postrotate',
  '        /usr/lib/rsyslog/rsyslog-rotate',
  '    endscript',
  '}',
  'FIN',
].join('\n');

const HOUR_MS = 3_600_000;

const SUBJECT_ROTATION = (files: readonly string[], rhythm: string, kept: number): string[] => [
  ...files, '{', `    ${rhythm}`, `    rotate ${kept}`, '    dateext', '    compress', '    delaycompress', '    missingok', '    notifempty',
  '    sharedscripts', '    postrotate', '        /usr/lib/rsyslog/rsyslog-rotate', '    endscript', '}',
];
const ROTATE_SUBJECTS = [
  "cat > /etc/logrotate.d/sujets <<'FIN'",
  ...SUBJECT_ROTATION(['/var/log/securite.log'], 'monthly', 12),
  '',
  ...SUBJECT_ROTATION(['/var/log/alertes.log', '/var/log/boutique.log', '/var/log/cables.log', '/var/log/cisco.log'], 'daily', 30),
  'FIN',
].join('\n');

const GUESTS = [
  'ufw allow 22/tcp',
  'ufw allow 123/udp',
  'ufw allow 2514/tcp',
  `ufw allow from ${s.files} to any port 514 proto tcp`,
  `ufw allow from ${BRULERIE.offices.compta} to any port 514 proto tcp`,
  `ufw allow from ${BRULERIE.router.servers} to any port 10514 proto udp`,
  `ufw allow from ${BRULERIE.offices.switch} to any port 10514 proto udp`,
  `ufw allow from ${s.switch} to any port 10514 proto udp`,
].join('\n');

const CHECKUP = [
  "cat > /usr/local/sbin/bilan <<'FIN'",
  '#!/bin/bash',
  'plein=$(df --output=pcent /var/log | tail -n 1 | tr -dc 0-9)',
  'if [ "$plein" -ge 80 ]; then',
  '    logger -p user.err -t bilan "disque plein a $plein %"',
  'fi',
  '',
  'if ! openssl x509 -checkend 2592000 -noout -in /etc/rsyslog.tls/srv-logs.crt > /dev/null; then',
  '    logger -p user.err -t bilan "le certificat expire dans moins de 30 jours"',
  'fi',
  '',
  'for tiroir in /var/log/machines/*; do',
  '    recents=$(find "$tiroir" -name \'messages.log*\' -size +0 -mtime -1)',
  '    if [ -z "$recents" ]; then',
  '        logger -p user.err -t bilan "plus de nouvelles de $(basename "$tiroir")"',
  '    fi',
  'done',
  '',
  'logger -t bilan "verification terminee, disque a $plein %"',
  'FIN',
  'chmod +x /usr/local/sbin/bilan',
].join('\n');

const OWN_ALERTS = [
  "cat > /etc/rsyslog.d/40-collecteur.conf <<'FIN'",
  'if $syslogseverity <= 3 then {',
  '    action(type="omfile" template="Alerte" file="/var/log/alertes.log"',
  '           fileCreateMode="0640" fileGroup="adm")',
  '}',
  'FIN',
  'rsyslogd -N1',
  'systemctl restart rsyslog',
].join('\n');
const LAST_CHECKUP = "grep bilan /var/log/syslog | tail -n 5";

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
  linux('ch20-ecoute', 'SRV-LOGS', 'tcpdump -n -A -i eth0 tcp port 2514 > /tmp/ecoute.txt 2>/dev/null &', [/^\[1\] \d+$/m]),
  linux('ch20-etourderie', 'PC-ADMIN', 'sshpass -p x ssh -o StrictHostKeyChecking=no Arabica-Moka-1904@srv-web', [/^Permission denied, please try again\.$/m]),
  linux('ch20-en-clair', 'SRV-LOGS', "kill %1\ngrep -a -o 'Failed password.*' /tmp/ecoute.txt", [
    new RegExp(`Failed password for invalid user Arabica-Moka-1904 from ${dotted(BRULERIE.offices.admin)} port \\d+ ssh2`),
  ], { advanceMs: 1000 }),
  linux('ch20-autorite', 'PC-ADMIN', [
    'mkdir /root/autorite', 'cd /root/autorite',
    'openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=Autorite de la Brulerie" -keyout autorite.key -out autorite.crt 2> /dev/null',
    'cp autorite.crt /home/user/', 'ls -l',
  ].join('\n'), [LISTING('autorite\\.crt', '-rw-r--r--', 'root'), LISTING('autorite\\.key', '-rw-------', 'root')]),
  linux('ch20-demande', 'SRV-LOGS', REQUEST('srv-logs'), [LISTING('srv-logs\\.csr', '-rw-r--r--', 'root'), LISTING('srv-logs\\.key', '-rw-r-----', 'syslog')]),
  linux('ch20-depot', 'SRV-LOGS', 'sshpass -p admin scp -o StrictHostKeyChecking=no srv-logs.csr user@pc-admin:', [/^srv-logs\.csr +100%/m]),
  linux('ch20-signature', 'PC-ADMIN', SIGN('srv-logs'), [SIGNED('srv-logs')]),
  linux('ch20-retrait', 'SRV-LOGS', `${COLLECT('srv-logs')}\nopenssl x509 -in srv-logs.crt -noout -subject -issuer -dates\nopenssl verify -CAfile autorite.crt srv-logs.crt`, [
    /^subject=CN = srv-logs\nissuer=CN = Autorite de la Brulerie\nnotBefore=.*\nnotAfter=/m, /^srv-logs\.crt: OK$/m,
  ], { capture: { EXPIRY: /^notAfter=(.*?) GMT$/m } }),
  linux('ch20-web-demande', 'SRV-WEB', `${REQUEST('srv-web').replace(/\nls -l$/, '')}\nsshpass -p admin scp -o StrictHostKeyChecking=no srv-web.csr user@pc-admin:`, [/^srv-web\.csr +100%/m]),
  linux('ch20-web-signature', 'PC-ADMIN', SIGN('srv-web'), [SIGNED('srv-web')]),
  linux('ch20-web-retrait', 'SRV-WEB', `${COLLECT('srv-web')}\nopenssl verify -CAfile autorite.crt srv-web.crt`, [/^srv-web\.crt: OK$/m]),
  linux('ch20-serveur', 'SRV-LOGS', RELP_TLS_INPUT, [CONFIG_VALID]),
  linux('ch20-trop-tard', 'SRV-WEB', 'logger -t brulerie "Encore une carte postale"', [/^$/m], { advanceMs: 1000 }),
  linux('ch20-refus-clair', 'SRV-LOGS', `grep -c 'carte postale' ${WEB_JOURNAL}\ngrep imrelp /var/log/syslog | tail -n 1`, [
    /^0$/m, HANDSHAKE_REFUSED(15, 'An unexpected TLS packet was received\\.'),
  ], { advanceMs: 2000 }),
  linux('ch20-client', 'SRV-WEB', RELP_TLS_FORWARDING('srv-web'), [CONFIG_VALID]),
  linux('ch20-rattrape', 'SRV-LOGS', `grep 'carte postale' ${WEB_JOURNAL}`, [/srv-web notice brulerie: Encore une carte postale$/m], { advanceMs: 5000 }),
  linux('ch20-reecoute', 'SRV-LOGS', 'tcpdump -n -A -i eth0 tcp port 2514 > /tmp/ecoute.txt 2>/dev/null &', [/^\[1\] \d+$/m]),
  linux('ch20-secret', 'SRV-WEB', 'logger -t brulerie "La recette du melange maison"', [/^$/m], { advanceMs: 1000 }),
  linux('ch20-sous-enveloppe', 'SRV-LOGS', `kill %1\ngrep -c ' IP ' /tmp/ecoute.txt\ngrep -a -c recette /tmp/ecoute.txt\ngrep recette ${WEB_JOURNAL}`, [
    /^[1-9]\d*$/m, /^0$/m, /srv-web notice brulerie: La recette du melange maison$/m,
  ], { advanceMs: 1000 }),
  linux('ch20-faux', 'PC-ADMIN', [
    `mkdir ${TLS_DIR}`, `cd ${TLS_DIR}`, 'cp /root/autorite/autorite.crt .',
    'openssl req -x509 -newkey rsa:2048 -nodes -subj "/CN=srv-web" -keyout pc-admin.key -out pc-admin.crt 2> /dev/null',
    'chgrp syslog pc-admin.key', 'chmod 640 pc-admin.key', 'openssl x509 -in pc-admin.crt -noout -subject -issuer',
  ].join('\n'), [/^subject=CN = srv-web\nissuer=CN = srv-web$/m]),
  linux('ch20-faux-client', 'PC-ADMIN', `${RELP_TLS_FORWARDING('pc-admin')}\nlogger -t brulerie "Je suis srv-web, promis"`, [CONFIG_VALID], { advanceMs: 1000 }),
  linux('ch20-refus-faux', 'SRV-LOGS', "grep -r promis /var/log/machines\ngrep 'imrelp.*certificate validation' /var/log/syslog | tail -n 1", [
    /imrelp\[2514\]: authentication error 'certificate validation failed', peer is ''/,
  ], { advanceMs: 2000, forbids: [/Je suis srv-web/] }),
  linux('ch20-vrais', 'PC-ADMIN', [
    'openssl req -new -newkey rsa:2048 -nodes -subj "/CN=pc-admin" -keyout pc-admin.key -out /home/user/pc-admin.csr 2> /dev/null',
    'cd /root/autorite', SIGN('pc-admin'), `cp /home/user/pc-admin.crt ${TLS_DIR}/`, 'systemctl restart rsyslog',
  ].join('\n'), [SIGNED('pc-admin')]),
  linux('ch20-admin-arrive', 'SRV-LOGS', 'grep promis /var/log/machines/pc-admin/messages.log', [/pc-admin notice brulerie: Je suis srv-web, promis$/m], { advanceMs: 5000 }),
  linux('ch20-autre-porte', 'PC-ADMIN', 'logger -n srv-logs -T -P 514 --rfc3164 -t brulerie "Sans enveloppe et sans papiers"', [/^$/m], { advanceMs: 1000 }),
  linux('ch20-autre-porte-vue', 'SRV-LOGS', 'grep -r papiers /var/log/machines', [/pc-admin notice brulerie: Sans enveloppe et sans papiers$/m], { advanceMs: 1000 }),
  linux('ch21-place', 'SRV-LOGS', 'cd /var/log/machines\ndf -h /var/log\ndu -sh *', [DISK_USE('1'), /^\d+K\tsrv-web$/m]),
  linux('ch21-bavard', 'SRV-LOGS', 'fallocate -l 40G srv-web/messages.log\ndf -h /var/log', [DISK_USE('84')]),
  linux('ch21-efface', 'SRV-LOGS', 'rm srv-web/messages.log\nls -l srv-web\ndf -h /var/log', [/^total 0$/m, DISK_USE('84')]),
  linux('ch21-tenu', 'SRV-LOGS', 'lsof +L1', [/^rsyslogd +\d+ syslog +\d+w +REG +8,1 42949672960 +0 +\d+ \/var\/log\/machines\/srv-web\/messages\.log \(deleted\)$/m]),
  linux('ch21-dans-le-vide', 'SRV-WEB', 'logger -t brulerie "Il y a quelqu un ?"', [/^$/m]),
  linux('ch21-signal', 'SRV-LOGS', 'ls -l srv-web\nsystemctl kill -s HUP rsyslog\ndf -h /var/log', [/^total 0$/m, DISK_USE('1')], { advanceMs: 1000 }),
  linux('ch21-un-deux', 'SRV-WEB', 'logger -t brulerie "Un, deux, un, deux"', [/^$/m]),
  linux('ch21-rouvert', 'SRV-LOGS', 'cat srv-web/messages.log', [/srv-web notice brulerie: Un, deux, un, deux$/m], { advanceMs: 1000, forbids: [/quelqu un/] }),
  linux('ch21-renomme', 'SRV-LOGS', 'mv srv-web/messages.log srv-web/hier.log', [/^$/m]),
  linux('ch21-ecrit', 'SRV-WEB', 'logger -t brulerie "Dans quel fichier ?"', [/^$/m]),
  linux('ch21-suit', 'SRV-LOGS', 'ls srv-web\ntail -n 1 srv-web/hier.log\nmv srv-web/hier.log srv-web/messages.log', [
    /^(\x1b\[[\d;]*m)*hier\.log/m, /srv-web notice brulerie: Dans quel fichier \?$/m,
  ], { advanceMs: 1000 }),
  linux('ch21-script', 'SRV-LOGS', 'cat /usr/lib/rsyslog/rsyslog-rotate', [/^ {4}systemctl kill -s HUP rsyslog\.service$/m]),
  linux('ch21-regle', 'SRV-LOGS', `${ROTATE_MACHINES}\nlogrotate -d /etc/logrotate.d/machines 2>&1 | grep rotations`, [/after 1 days \(30 rotations\)$/m]),
  linux('ch21-force', 'SRV-LOGS', 'logrotate -f /etc/logrotate.d/machines\nls -l srv-web', [/^-rw-r----- 1 syslog adm +\d+ .* messages\.log-\d{8}$/m], { capture: { ROTATED: /(messages\.log-\d{8})$/m } }),
  linux('ch21-minuteur', 'SRV-LOGS', 'systemctl list-timers logrotate.timer', [/ logrotate\.timer logrotate\.service$/m]),
  linux('ch21-deux-nuits', 'SRV-LOGS', "ls -l srv-web\nzgrep -h 'Un, deux' srv-web/*.gz", [
    / messages\.log$/m, / messages\.log-\d{8}\.gz$/m, / messages\.log-\d{8}$/m, /srv-web notice brulerie: Un, deux, un, deux$/m,
  ], { advanceMs: 2 * DAY_MS }),
  linux('ch21-plein', 'SRV-LOGS', 'dd if=/dev/zero of=/var/log/gros.log bs=1M\ndf -h /var/log', [
    /^dd: error writing '\/var\/log\/gros\.log': No space left on device$/m, DISK_USE('100'),
  ]),
  linux('ch21-commande', 'SRV-WEB', 'logger -t brulerie "Commande 1205 payee"', [/^$/m]),
  linux('ch21-crie', 'SRV-LOGS', "grep -c 'Commande 1205' srv-web/messages.log\njournalctl -u rsyslog -n 2 --no-pager", [
    /^0$/m, /write error - see .* OS error: No space left on device/, /message lost, could not be processed/,
  ], { advanceMs: 2000 }),
  linux('ch21-libere', 'SRV-LOGS', 'rm /var/log/gros.log\ndf -h /var/log', [DISK_USE('1')]),
  linux('ch21-suivante', 'SRV-WEB', 'logger -t brulerie "Commande 1206 payee"', [/^$/m]),
  linux('ch21-trou', 'SRV-LOGS', 'grep Commande srv-web/messages.log', [/Commande 1206 payee$/m], { advanceMs: 61_000, forbids: [/Commande 1205/] }),
  linux('ch21-copie', 'SRV-WEB', 'grep Commande /var/log/syslog', [/Commande 1205 payee$/m, /Commande 1206 payee$/m]),
  linux('ch22-regles', 'SRV-LOGS', `cd\n${ROTATE_SUBJECTS}\nlogrotate -d /etc/logrotate.d/sujets 2>&1 | grep error | head -n 1`, [/^error: skipping "\/var\/log\/securite\.log" because parent directory has insecure permissions/m]),
  linux('ch22-su', 'SRV-LOGS', "grep '^su' /etc/logrotate.conf\nlogrotate -d /etc/logrotate.conf 2>&1 | grep -A 1 'pattern: /var/log/securite.log'\nlogrotate -d /etc/logrotate.conf 2>&1 | grep -c error", [/^su root adm$/m, /securite\.log\s+monthly \(12 rotations\)$/m, /^0$/m]),
  linux('ch22-invites', 'SRV-LOGS', GUESTS, [/^Rules updated$/m]),
  linux('ch22-parefeu', 'SRV-LOGS', 'ufw enable\nufw status', [/^Status: active$/m, /^514\/tcp +ALLOW +192\.168\.50\.30/m]),
  linux('ch22-sans-papiers', 'PC-ADMIN', 'logger -n srv-logs -T -P 514 --rfc3164 -t brulerie "Encore sans papiers"\nlogger -t brulerie "Avec papiers"', [/^logger: failed to connect to srv-logs port 514$/m]),
  linux('ch22-papiers-vus', 'SRV-LOGS', "grep -r 'papiers' /var/log/machines --include=messages.log\ntail -n 1 /var/log/ufw.log", [/pc-admin notice brulerie: Avec papiers$/m, /\[UFW BLOCK\] .*SRC=192\.168\.10\.20 DST=192\.168\.50\.10 .*DPT=514 /], { advanceMs: 5000, forbids: [/Encore/] }),
  linux('ch22-visiteur', 'PC-ADMIN', 'sshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true', [/Permission denied/]),
  ios('ch22-reglage', 'SW-BUREAU', 'configure terminal\nend', [/%SYS-5-CONFIG_I/]),
  linux('ch22-invites-vus', 'SRV-LOGS', 'tail -q -n 1 /var/log/machines/{SW-BUREAU,SRV-FICHIERS*}/messages.log', [/SW-BUREAU notice %SYS-5-CONFIG_I/, /SRV-FICHIERS\S* \w+ \S+ .*Echec de connexion pour Administrator/], { advanceMs: 6 * 60_000 }),
  linux('ch22-arret', 'SRV-LOGS', 'systemctl stop rsyslog', [/^$/m]),
  linux('ch22-preuves', 'SRV-WEB', 'for i in 1 2 3 4 5; do logger -t brulerie "Preuve $i"; done', [/^$/m]),
  linux('ch22-reprise', 'SRV-LOGS', 'systemctl start rsyslog', [/^$/m], { advanceMs: HOUR_MS }),
  linux('ch22-fin', 'SRV-WEB', 'logger -t brulerie "Fin de la demonstration"', [/^$/m]),
  linux('ch22-compte', 'SRV-LOGS', "grep 'Preuve\\|demonstration' /var/log/machines/srv-web/messages.log", [/Preuve 1$[\s\S]*Preuve 2$[\s\S]*Preuve 3$[\s\S]*Preuve 4$[\s\S]*Preuve 5$[\s\S]*Fin de la demonstration$/m], { advanceMs: 60_000 }),
  linux('ch22-periment', 'SRV-LOGS', 'openssl x509 -checkend 2592000 -noout -in /etc/rsyslog.tls/srv-logs.crt\necho $?\nopenssl x509 -checkend 31536000 -noout -in /etc/rsyslog.tls/srv-logs.crt\necho $?', [/^Certificate will not expire\s+0$/m, /^Certificate will expire\s+1$/m]),
  linux('ch22-bilan', 'SRV-LOGS', CHECKUP, [/^$/m]),
  linux('ch22-essai', 'SRV-LOGS', `bilan\n${LAST_CHECKUP}`, [/bilan: plus de nouvelles de R-MIRABELLE$/m, /bilan: verification terminee, disque a 1 %$/m]),
  linux('ch22-bavardes', 'SRV-LOGS', `sed -i 's#machines/\\*#machines/{srv-web,pc-admin}#' /usr/local/sbin/bilan\ngrep tiroir /usr/local/sbin/bilan | head -n 1\nbilan\n${LAST_CHECKUP.replace('5', '1')}`, [/^for tiroir in \/var\/log\/machines\/\{srv-web,pc-admin\}; do$/m, /bilan: verification terminee, disque a 1 %$/m]),
  linux('ch22-oubli', 'SRV-LOGS', 'grep -c bilan /var/log/alertes.log', [/^0$/m]),
  linux('ch22-collecteur', 'SRV-LOGS', OWN_ALERTS, [/End of config validation run\. Bye\.$/m], { forbids: [/error/] }),
  linux('ch22-cron', 'SRV-LOGS', "echo '0 7 * * * root /usr/local/sbin/bilan' > /etc/cron.d/bilan", [/^$/m]),
  linux('ch22-coupe', 'SRV-WEB', 'systemctl stop rsyslog', [/^$/m]),
  linux('ch22-matin', 'SRV-LOGS', 'date\ncat /var/log/alertes.log\nls /var/log/*.log-*', [/^ecrit .* srv-logs ERR bilan: plus de nouvelles de srv-web$/m, /alertes\.log-\d{8}/], { advanceMs: 25 * HOUR_MS, untilUtcClock: '08:00' }),
  linux('ch22-rallume', 'SRV-WEB', 'systemctl start rsyslog\nsystemctl is-active rsyslog', [/^active$/m]),
];
