import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE, WEBMASTER } from '../plan';
import { administrator, dotted, ios, linux, powershell } from './builders';

const { offices: o } = BRULERIE;
const ISO_STAMP = '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d[.\\d]*\\+00:00';
const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const CONFIG_VALID = /^rsyslogd: End of config validation run\. Bye\.$/m;
const CHECK_AND_RESTART = 'rsyslogd -N1\nsystemctl restart rsyslog';
const VISIT = (path: string): string => `curl -s -o /dev/null http://srv-web${path}`;
const HOURS_WITH_BARS = [
  "zgrep -h '^20' */messages.log* | cut -c1-13 | sort | uniq -c | tail -n 12 |",
  '  awk \'{ printf "%s h %4d ", $2, $1; for (i = 0; i < $1 / 5; i++) printf "#"; print "" }\'',
].join('\n');
const BUSIEST_HOUR = [
  "pointe=$(zgrep -h '^20' */messages.log* | cut -c1-13 | sort | uniq -c | sort -rn | awk 'NR == 1 { print $2 }')",
  'echo $pointe',
  "zgrep -h \"^$pointe\" */messages.log* | awk '{ print $4 }' | sort | uniq -c | sort -rn | head -n 5",
].join('\n');
const SHARE_OF_ANSWERS = [
  "grep -v repeated /var/log/boutique.log |",
  "  awk '{ n[$9]++ } END { for (code in n) printf \"%s : %d visites, %d %%\\n\", code, n[code], 100 * n[code] / NR }'",
].join('\n');
const JSON_COPY = [
  "sed -i '/call securite/a\\    action(type=\"omfile\" template=\"EnJson\" file=\"/var/log/journal.json\"\\n           fileCreateMode=\"0640\" fileGroup=\"adm\")' /etc/rsyslog.d/25-machines.conf",
  CHECK_AND_RESTART,
].join('\n');

const SUBJECTS = "grep ^Subject: /var/mail/patron | uniq -c";
const MAIL_RULE = [
  "cat > /etc/rsyslog.d/24-courriel.conf <<'FIN'",
  'module(load="ommail")',
  'template(name="Sujet" type="string" string="[%syslogseverity-text%] %HOSTNAME% %programname%")',
  'template(name="Courriel" type="string" string="%timereported:::date-rfc3339%\\n%msg%\\n")',
  '',
  'ruleset(name="courriel") {',
  '    if $syslogseverity <= 2 then {',
  '        action(type="ommail" mode="sendmail" mailfrom="rsyslog" mailto="patron"',
  '               subject.template="Sujet" template="Courriel")',
  '    }',
  '}',
  'FIN',
].join('\n');
const MAIL_CALL = `sed -i '/call securite/i\\    call courriel' /etc/rsyslog.d/25-machines.conf\ngrep -A 2 ranger /etc/rsyslog.d/25-machines.conf | head -n 3\n${CHECK_AND_RESTART}`;
const ONE_MAIL_IN_TEN_MINUTES = `sed -i 's/template="Courriel")/template="Courriel"\\n               action.execOnlyOnceEveryInterval="600")/' /etc/rsyslog.d/24-courriel.conf\ntail -n 7 /etc/rsyslog.d/24-courriel.conf\n${CHECK_AND_RESTART}`;
const OVEN_APART = [
  "cat > /etc/rsyslog.d/24-courriel.conf <<'FIN'",
  'module(load="ommail")',
  'template(name="Sujet" type="string" string="[%syslogseverity-text%] %HOSTNAME% %programname%")',
  'template(name="Courriel" type="string" string="%timereported:::date-rfc3339%\\n%msg%\\n")',
  '',
  'ruleset(name="courriel") {',
  '    if $syslogseverity <= 2 then {',
  '        if $programname == "four" then {',
  '            action(type="ommail" mode="sendmail" mailfrom="rsyslog" mailto="patron"',
  '                   subject.template="Sujet" template="Courriel"',
  '                   action.execOnlyOnceEveryInterval="600")',
  '        } else {',
  '            action(type="ommail" mode="sendmail" mailfrom="rsyslog" mailto="patron"',
  '                   subject.template="Sujet" template="Courriel")',
  '        }',
  '    }',
  '}',
  'FIN',
  CHECK_AND_RESTART,
].join('\n');
const OVEN = (first: number): string => `for i in {1..20}; do logger -p user.crit -t four "Temperature : $((${first} + i)) degres"; done`;
const TALKING_CHECKUP = [
  "sed -i 's/logger -p user.err/logger -s -p user.err/' /usr/local/sbin/bilan",
  "sed -i '1i MAILTO=patron' /etc/cron.d/bilan",
  'cat /etc/cron.d/bilan',
].join('\n');

const CHAPTER_24: readonly TutorialStep[] = [
  linux('ch24-nom', 'SRV-LOGS', 'postconf myhostname\npostconf -e myhostname=srv-logs.mirabelle.lan\nsystemctl enable --now postfix\nsystemctl is-active postfix', [/^myhostname = /m, /^active$/m]),
  linux('ch24-patron', 'SRV-LOGS', 'useradd -m patron\necho "La cafetiere est prete" | mail -s "Premier essai" patron\ncat /var/mail/patron', [/^To: patron$/m, /^Subject: Premier essai$/m, /^From: root <root@srv-logs\.mirabelle\.lan>$/m, /^La cafetiere est prete$/m]),
  linux('ch24-regle', 'SRV-LOGS', MAIL_RULE, [/^$/m]),
  linux('ch24-appel', 'SRV-LOGS', MAIL_CALL, [/^ {4}call courriel\n {4}call securite$/m, CONFIG_VALID], { forbids: [/error/] }),
  linux('ch24-fumee', 'SRV-WEB', `logger -p user.crit -t brulerie "Fumee dans l'atelier"`, [/^$/m], { advanceMs: 5_000 }),
  linux('ch24-recu', 'SRV-LOGS', 'tail -n 9 /var/mail/patron', [/^To: <patron>$/m, /^Subject: \[crit\] srv-web brulerie$/m, /^ Fumee dans l'atelier$/m], { advanceMs: 5_000 }),
  linux('ch24-four', 'PC-ADMIN', OVEN(240), [/^$/m], { advanceMs: MINUTE_MS }),
  linux('ch24-deluge', 'SRV-LOGS', SUBJECTS, [/^ +1 Subject: \[crit\] srv-web brulerie\n +20 Subject: \[crit\] pc-admin four$/m], { advanceMs: 5_000 }),
  linux('ch24-intervalle', 'SRV-LOGS', ONE_MAIL_IN_TEN_MINUTES, [/action\.execOnlyOnceEveryInterval="600"\)$/m, CONFIG_VALID], { forbids: [/error/] }),
  linux('ch24-four-bis', 'PC-ADMIN', OVEN(260), [/^$/m], { advanceMs: MINUTE_MS }),
  linux('ch24-fuite', 'SRV-WEB', `logger -p user.crit -t brulerie "Fuite d'eau dans la reserve"`, [/^$/m], { advanceMs: MINUTE_MS }),
  linux('ch24-silence', 'SRV-LOGS', `${SUBJECTS}\ngrep Fuite /var/log/alertes.log`, [/^ +21 Subject: \[crit\] pc-admin four$/m, /srv-web CRIT brulerie: Fuite d'eau dans la reserve$/m], { advanceMs: 5_000 }),
  linux('ch24-a-part', 'SRV-LOGS', OVEN_APART, [CONFIG_VALID], { advanceMs: 10 * MINUTE_MS, forbids: [/error/] }),
  linux('ch24-four-ter', 'PC-ADMIN', OVEN(280), [/^$/m], { advanceMs: MINUTE_MS }),
  linux('ch24-fuite-bis', 'SRV-WEB', `logger -p user.crit -t brulerie "L'eau monte dans la reserve"`, [/^$/m], { advanceMs: MINUTE_MS }),
  linux('ch24-entendue', 'SRV-LOGS', SUBJECTS, [/^ +22 Subject: \[crit\] pc-admin four\n +1 Subject: \[crit\] srv-web brulerie$/m], { advanceMs: 5_000 }),
  linux('ch24-greve', 'SRV-LOGS', 'systemctl stop postfix', [/^$/m]),
  linux('ch24-greve-message', 'SRV-WEB', 'logger -p user.crit -t brulerie "Plus de courant dans la boutique"', [/^$/m], { advanceMs: MINUTE_MS }),
  linux('ch24-file', 'SRV-LOGS', 'mailq', [/^-Queue ID-/m, /^ +patron$/m, /^-- \d+ Kbytes in 1 Request\.$/m], { advanceMs: 5_000 }),
  linux('ch24-reprise', 'SRV-LOGS', 'systemctl start postfix\nmailq\ntail -n 5 /var/mail/patron', [/^Mail queue is empty$/m, /^ Plus de courant dans la boutique$/m]),
  linux('ch24-journal', 'SRV-LOGS', 'tail -n 5 /var/log/mail.log', [/status=sent \(delivered to mailbox\)$/m], { advanceMs: 2_000 }),
  linux('ch24-bilan', 'SRV-LOGS', TALKING_CHECKUP, [/^MAILTO=patron\n0 7 \* \* \* root \/usr\/local\/sbin\/bilan$/m]),
  linux('ch24-calme', 'SRV-LOGS', 'bilan', [/^$/m]),
  linux('ch24-gros', 'SRV-LOGS', 'fallocate -l 40G /var/tmp/film-de-vacances\ndf -h /var/log\nbilan', [/^\/dev\/\S+ .* 8\d% \/$/m, /bilan: disque plein a 8\d %$/m]),
  linux('ch24-matin', 'SRV-LOGS', 'tail -n 16 /var/mail/patron', [/^To: patron$/m, /^Subject: Cron <root@srv-logs> \/usr\/local\/sbin\/bilan$/m, /bilan: disque plein a 8\d %$/m], { untilUtcClock: '08:00' }),
  linux('ch24-menage', 'SRV-LOGS', 'rm /var/tmp/film-de-vacances\nbilan', [/^$/m]),
];

const FROM_ADMIN = `from ${dotted(o.admin)} port \\d+ ssh2$`;
const AS_MARGOT = (command: string): string => `sshpass -p ${WEBMASTER.password} ssh -o StrictHostKeyChecking=no margot@srv-web "echo ${WEBMASTER.password} | sudo -S ${command}"`;
const REFUSED = /^Permission denied, please try again\.$/m;

const CHAPTER_25: readonly TutorialStep[] = [
  linux('ch25-faveur', 'SRV-WEB', 'usermod -aG sudo margot\nid margot', [/^uid=\d+\(margot\) .*27\(sudo\)$/m]),
  linux('ch25-essais', 'PC-ADMIN', 'for essai in margot2024 cafe Mirabelle; do sshpass -p $essai ssh -o StrictHostKeyChecking=no margot@srv-web; sleep 4; done', [/^(Permission denied, please try again\.\n?){3}$/m], { untilUtcClock: '19:02' }),
  linux('ch25-farce', 'PC-ADMIN', AS_MARGOT("sed -i 's/en ligne/gratuite/' /var/www/site/index.html"), [/^\[sudo\] password for margot:/m], { advanceMs: 20_000 }),
  linux('ch25-gomme', 'PC-ADMIN', AS_MARGOT('truncate -s 0 /var/log/auth.log /var/log/syslog'), [/^\[sudo\] password for margot:/m], { advanceMs: MINUTE_MS }),
  linux('ch25-vitrine', 'PC-ADMIN', 'curl -s http://srv-web/', [/la boutique gratuite/], { untilUtcClock: '08:00' }),
  linux('ch25-fichier', 'SRV-WEB', 'ls -l /var/www/site/index.html', [/ 19:02 \/var\/www\/site\/index\.html$/m]),
  linux('ch25-vide', 'SRV-WEB', 'head -n 3 /var/log/auth.log\ngrep -c Failed /var/log/auth.log', [/^\w{3} [ \d]\d 19:03:\d\d srv-web /m, /^0$/m]),
  linux('ch25-commandes', 'SRV-LOGS', 'cd /var/log/machines\nzgrep -h COMMAND= srv-web/messages.log* | tail -n 2', [/COMMAND=\/usr\/bin\/sed .*gratuite/, /COMMAND=\/usr\/bin\/truncate -s 0/]),
  linux('ch25-portes', 'SRV-LOGS', "zgrep -hE '(Failed|Accepted) password for margot' srv-web/messages.log*", [
    new RegExp(`(.*Failed password for margot ${FROM_ADMIN}\\n){3}(.*Accepted password for margot ${FROM_ADMIN}\\n?){2}`, 'm'),
  ]),
  linux('ch25-frise', 'SRV-LOGS', "hier=$(date -d yesterday +%F)\nzgrep -h \"^${hier}T19:0\" */messages.log* | sort | grep -E 'password for|COMMAND=' | cut -c12-19,33-", [
    /^19:02:\d\d srv-web info sshd\[\d+\]: Failed/m, /^19:02:\d\d srv-web info sudo: +margot .*gratuite/m, /^19:03:\d\d srv-web info sudo: +margot .*truncate/m,
  ]),
  linux('ch25-secret', 'SRV-LOGS', `zgrep -h ${WEBMASTER.password.split('-')[0]} /var/log/*.log*`, [new RegExp(`Failed password for invalid user ${WEBMASTER.password} ${FROM_ADMIN}`, 'm')]),
  linux('ch25-scelle', 'SRV-LOGS', 'mkdir -m 700 /root/enquete\ncp -p srv-web/messages.log* /root/enquete/\ncd /root/enquete\nsha256sum messages.log* > empreintes\nchmod 400 *\nhead -n 1 empreintes', [/^[0-9a-f]{64} {2}messages\.log$/m]),
  linux('ch25-verifie', 'SRV-LOGS', 'sha256sum -c empreintes', [/^messages\.log: OK$/m], { forbids: [/FAILED/] }),
  linux('ch25-remede', 'SRV-WEB', "sed -i 's/gratuite/en ligne/' /var/www/site/index.html\ngpasswd -d margot sudo\npasswd -l margot\npasswd -S margot", [/^Removing user margot from group sudo$/m, /^margot L /m]),
  linux('ch25-ferme', 'PC-ADMIN', `sshpass -p ${WEBMASTER.password} ssh -o StrictHostKeyChecking=no margot@srv-web id`, [REFUSED], { forbids: [/uid=/] }),
  linux('ch25-traces', 'SRV-LOGS', 'tail -n 20 /var/log/machines/srv-web/messages.log | grep passwd', [/gpasswd\[\d+\]: user margot removed by root from group sudo$/m, /passwd\[\d+\]: password for 'margot' changed by 'root'$/m]),
];

const PHOTO_COPY = [
  'useradd -m neveu',
  'mkdir /home/neveu/photos',
  'touch /home/neveu/photos/moka.jpg',
  "cat > /usr/local/bin/copie-photos <<'FIN'",
  '#!/bin/bash',
  'sshpass -p cafe scp -o StrictHostKeyChecking=no /home/neveu/photos/*.jpg admin@srv-web:',
  'FIN',
  'chmod +x /usr/local/bin/copie-photos',
  "echo '14-53 3 * * 0 neveu /usr/local/bin/copie-photos 2>/dev/null' > /etc/cron.d/copie-photos",
].join('\n');
const LINK_UP = (port: string): RegExp => new RegExp(`T03:10:\\d\\d.* ${port}, changed state to up$`, 'm');
const ATTEMPTS = 'zgrep -h "^${nuit}T03" srv-web/messages.log* | grep \'Failed password\'';
const ROUTER = 'R-MIRABELLE';

const CHAPTER_26: readonly TutorialStep[] = [
  linux('ch26-decor', 'PC-ADMIN', PHOTO_COPY, [/^$/m]),
  linux('ch26-coupure', 'PC-ADMIN', 'curl -m 5 http://srv-web/', [/^curl: \(6\) Could not resolve host: srv-web$/m], { untilUtcClock: 'Sun 03:02', powerSwitch: { device: ROUTER, to: 'off' } }),
  linux('ch26-retour', 'PC-ADMIN', 'curl http://srv-web/', [/la boutique en ligne/], { untilUtcClock: '03:10', powerSwitch: { device: ROUTER, to: 'on' } }),
  linux('ch26-cables', 'SRV-LOGS', 'nuit=$(date -d yesterday +%F)\nzgrep -h "^$nuit" /var/log/cables.log*', [
    /T03:02:\d\d.* SW-SERVEURS Interface FastEthernet0\/1, changed state to down$/m,
    LINK_UP('SW-BUREAU Interface FastEthernet0/1'), LINK_UP('SW-SERVEURS Interface FastEthernet0/1'), LINK_UP('R-MIRABELLE Interface GigabitEthernet0/0'),
  ], { untilUtcClock: 'Mon 08:05' }),
  ios('ch26-bureau', 'SW-BUREAU', 'enable\nshow logging | include 0/1,', [/Interface FastEthernet0\/1, changed state to down$/m, /Interface FastEthernet0\/1, changed state to up$/m]),
  linux('ch26-routeur', 'SRV-LOGS', `zgrep -h "^\${nuit}T03" /var/log/machines/${ROUTER}/messages.log* | cut -c12-140`, [/^03:10:\d\d\.\d+\+00:00 R-MIRABELLE notice %SYS-5-RESTART: System restarted/m], { forbids: [/^03:0[0-9]/m] }),
  ios('ch26-version', ROUTER, 'enable\nshow version | include uptime|System', [/uptime is 1 day, 4 hours, 5\d minutes$/m, /^System returned to ROM by power-on$/m, /^System restarted at 03:10:\d\d UTC Sun /m]),
  ios('ch26-voisin', 'SW-SERVEURS', 'enable\nshow version | include uptime|System', [/uptime is \d week/m]),
  linux('ch26-essais', 'SRV-LOGS', `cd /var/log/machines\n${ATTEMPTS} | wc -l\n${ATTEMPTS} | cut -c12-19,33- | sed -n '1,3p;$p'\nzgrep -h "^\${nuit}T03" srv-web/messages.log* | grep -c Accepted`, [
    /^40$/m, new RegExp(`^03:14:0\\d srv-web info sshd\\[\\d+\\]: Failed password for invalid user admin ${FROM_ADMIN}`, 'm'), /^03:53:0\d /m, /^0$/m,
  ]),
  linux('ch26-qui', 'SRV-LOGS', 'zgrep -h "^${nuit}T03:14" pc-admin/messages.log* | grep CRON | cut -c12-19,33-', [/CRON\[\d+\]: \(neveu\) CMD \(\/usr\/local\/bin\/copie-photos 2>\/dev\/null\)$/m]),
  linux('ch26-script', 'PC-ADMIN', 'cat /etc/cron.d/copie-photos /usr/local/bin/copie-photos', [/^14-53 3 \* \* 0 neveu /m, /admin@srv-web:$/m]),
  linux('ch26-menage', 'PC-ADMIN', 'rm /etc/cron.d/copie-photos', [/^$/m]),
];

export const PART_FIVE_STEPS: readonly TutorialStep[] = [
  linux('ch23-cherche', 'SRV-LOGS', "cd /var/log/machines\ngrep -r 'Commande 120' .", [/^$/m], { advanceMs: 10 * HOUR_MS, untilUtcClock: '08:00', forbids: [/payee/] }),
  linux('ch23-zcherche', 'SRV-LOGS', "zgrep 'Commande 120' */messages.log*", [/^srv-web\/messages\.log-\d{8}\.gz:.*brulerie: Commande 1206 payee$/m], { forbids: [/Commande 1205/] }),
  linux('ch23-temoin', 'SRV-WEB', "zgrep -h 'Commande 120' /var/log/syslog*", [/Commande 1205 payee$[\s\S]*Commande 1206 payee$/m]),
  linux('ch23-matinee', 'SRV-WEB', 'for n in 1207 1208 1209; do logger -t brulerie "Commande $n payee"; done', [/^$/m]),
  linux('ch23-panne', 'SRV-WEB', [
    'logger -p user.warning -t brulerie "La banque met 30 secondes a repondre"',
    'logger -p user.err -t brulerie "Commande 1210 refusee: la banque ne repond pas"',
    'logger -t brulerie "Commande 1211 payee"',
  ].join('\n'), [/^$/m], { advanceMs: 40 * MINUTE_MS }),
  linux('ch23-date', 'SRV-LOGS', "date +%FT%R\ndate -d '10 minutes ago' +%FT%R", [/^\d{4}-\d\d-\d\dT\d\d:\d\d\n\d{4}-\d\d-\d\dT\d\d:\d\d$/m], { advanceMs: 4 * MINUTE_MS }),
  linux('ch23-moment', 'SRV-LOGS', "debut=$(date -d '10 minutes ago' +%FT%R)\nawk -v debut=$debut '$1 >= debut' */messages.log | sort", [
    new RegExp(`^${ISO_STAMP} srv-web warning brulerie: La banque met 30 secondes a repondre$`, 'm'), /Commande 1210 refusee/,
  ], { forbids: [/Commande 1209/] }),
  linux('ch23-autour', 'SRV-LOGS', "grep -B 1 -A 1 refusee srv-web/messages.log", [
    /30 secondes a repondre$[\s\S]*1210 refusee: la banque ne repond pas$[\s\S]*Commande 1211 payee$/m,
  ]),
  linux('ch23-colonnes', 'SRV-LOGS', "zcat -f */messages.log* | awk '{ n[$3]++ } END { for (g in n) print n[g], g }' | sort -rn", [/^\d+ info$/m, /^\d+ \d\d:\d\d:\d\d$/m], { capture: { ODDHOUR: /^\d+ (\d\d:\d\d:\d\d)$/m } }),
  linux('ch23-gravites', 'SRV-LOGS', "zgrep -h '^20' */messages.log* | awk '{ n[$3]++ } END { for (g in n) print n[g], g }' | sort -rn", [/^\d+ info$/m, /^\d+ err$/m], { forbids: [/^\d+ \d\d:/m] }),
  linux('ch23-heures', 'SRV-LOGS', HOURS_WITH_BARS, [/^\d{4}-\d\d-\d\dT\d\d h +\d+ #+$/m]),
  linux('ch23-pointe', 'SRV-LOGS', BUSIEST_HOUR, [/^\d{4}-\d\d-\d\dT\d\d\n +\d+ \S+$/m]),
  linux('ch23-visiteurs', 'PC-ADMIN', ['/', '/prix.html', '/prix.html', '/moulin.html', '/', '/prix.html', '/'].map(VISIT).join('\n'), [/^$/m]),
  powershell('ch23-comptable', 'PC-COMPTA', '1..4 | ForEach-Object { Invoke-WebRequest http://srv-web/ | Out-Null }', [/^$/m]),
  linux('ch23-visites', 'SRV-LOGS', "awk '{ print $1 }' /var/log/boutique.log | sort | uniq -c | sort -rn", [
    new RegExp(`^ +7 ${dotted(o.admin)}$`, 'm'), new RegExp(`^ +1 ${dotted(o.compta)}$`, 'm'),
  ], { advanceMs: 5_000 }),
  linux('ch23-sans-resume', 'SRV-WEB', `grep Repeated /etc/rsyslog.conf\nsed -i 's/^$RepeatedMsgReduction on/$RepeatedMsgReduction off/' /etc/rsyslog.conf\n${CHECK_AND_RESTART}`, [
    /^\$RepeatedMsgReduction on$/m, CONFIG_VALID,
  ]),
  linux('ch23-resume', 'SRV-LOGS', 'tail -n 1 /var/log/boutique.log', [new RegExp(`^message repeated 3 times: \\[ ?${dotted(o.compta)} `, 'm')], { advanceMs: 5_000 }),
  powershell('ch23-comptable-bis', 'PC-COMPTA', '1..4 | ForEach-Object { Invoke-WebRequest http://srv-web/ | Out-Null }', [/^$/m], { advanceMs: 5_000 }),
  linux('ch23-visites-bis', 'SRV-LOGS', "tail -n 4 /var/log/boutique.log | awk '{ print $1 }' | uniq -c", [new RegExp(`^ +4 ${dotted(o.compta)}$`, 'm')], { advanceMs: 5_000 }),
  linux('ch23-perdues', 'SRV-LOGS', "awk '$9 == 404 { print $7 }' /var/log/boutique.log | sort | uniq -c | sort -rn", [/^ +3 \/prix\.html$/m, /^ +1 \/moulin\.html$/m]),
  linux('ch23-parts', 'SRV-LOGS', SHARE_OF_ANSWERS, [/^200 : \d+ visites, \d+ %$/m, /^404 : 4 visites, \d+ %$/m]),
  linux('ch23-json', 'SRV-LOGS', JSON_COPY, [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch23-json-rotation', 'SRV-LOGS', "sed -i 's#^/var/log/cisco.log#&\\n/var/log/journal.json#' /etc/logrotate.d/sujets\ncat /etc/logrotate.d/sujets", [/^\/var\/log\/journal\.json/m]),
  linux('ch23-json-web', 'SRV-WEB', 'logger -p user.crit -t brulerie "Fumee dans l\'atelier"\nlogger -t brulerie "Commande 1212 payee"', [/^$/m], { advanceMs: 30_000 }),
  linux('ch23-json-admin', 'PC-ADMIN', `logger -p user.err -t brulerie "L'imprimante n'a plus d'encre"\n${VISIT('/')}\n${VISIT('/prix.html')}`, [/^$/m], { advanceMs: MINUTE_MS }),
  linux('ch23-json-envoi', 'SRV-LOGS', 'head -n 2 /var/log/journal.json\nsshpass -p admin scp -o StrictHostKeyChecking=no /var/log/journal.json Administrator@srv-fichiers:', [
    /^\{"heure":".*", "machine":"[\w-]+", "gravite":"\w+", /m, /^journal\.json +100%/m,
  ], { advanceMs: 5_000 }),
  administrator('ch23-ps-lire', 'SRV-FICHIERS', '$journal = Get-Content journal.json | ConvertFrom-Json\n$journal.Count\n$journal[0]', [/^\d+$/m, /^heure +: /m, /^machine +: /m]),
  administrator('ch23-ps-compter', 'SRV-FICHIERS', '$journal | Group-Object gravite -NoElement | Sort-Object Count -Descending\n$journal | Group-Object machine, programme -NoElement', [/^ +1 crit$/m, /^ +\d+ srv-web, brulerie$/m]),
  administrator('ch23-ps-filtrer', 'SRV-FICHIERS', "$journal | Where-Object { $_.gravite -in 'err', 'crit' -and $_.programme -eq 'brulerie' } | Format-Table heure, machine, message", [/srv-web +Fumee dans l'atelier/, /pc-admin +L'imprimante n'a plus d'encre/]),
  administrator('ch23-ps-csv', 'SRV-FICHIERS', '$journal | Export-Csv journal.csv\nGet-Content journal.csv -TotalCount 2', [/^"heure","machine","gravite","programme","message"$/m]),
  ...CHAPTER_24,
  ...CHAPTER_25,
  ...CHAPTER_26,
];
