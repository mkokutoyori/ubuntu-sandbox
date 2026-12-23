import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE, DOMAIN } from '../plan';
import { dotted, ios, linux, SYSLOG_STAMP } from './builders';

const { servers: s } = BRULERIE;
const MACHINES = '/var/log/machines';
const FILES_FQDN = `SRV-FICHIERS\\.${dotted(DOMAIN)}`;
const CONFIG_VALID = /^rsyslogd: End of config validation run\. Bye\.$/m;
const WINDOWS_ROUND_MS = 330_000;
const line = (host: string, text: string): RegExp => new RegExp(`^${SYSLOG_STAMP} ${host} ${text}$`, 'm');
const filed = (host: string, text: string): RegExp => new RegExp(`^${MACHINES}/${host}/messages\\.log:${SYSLOG_STAMP} ${host} ${text}$`, 'm');
const drawer = (name: string): RegExp => new RegExp(`^${name}$`, 'm');
const HOSTILE_NAME = (name: string): string => `echo "<13>1 $(date -Is) ${name} essai - - - coucou" | nc -u -w1 srv-logs 514`;

const MACHINE_RULE = [
  "cat > /etc/rsyslog.d/40-machines.conf <<'FIN'",
  'template(name="ParMachine" type="string"',
  `         string="${MACHINES}/%HOSTNAME%/messages.log")`,
  'if $fromhost-ip != "127.0.0.1" then {',
  '    action(type="omfile" dynaFile="ParMachine"',
  '           dirCreateMode="0750" dirGroup="adm"',
  '           fileCreateMode="0640" fileGroup="adm")',
  '    stop',
  '}',
  'FIN',
  'rsyslogd -N1',
  'systemctl restart rsyslog',
].join('\n');

const CISCO_DRAWER = [
  "cat > /etc/rsyslog.d/30-cisco.conf <<'FIN'",
  'module(load="pmciscoios")',
  'parser(name="cisco.origine" type="pmciscoios" present.origin="on")',
  'input(type="imudp" port="10514" ruleset="cisco")',
  'ruleset(name="cisco" parser=["cisco.origine", "rsyslog.rfc3164"]) {',
  '    action(type="omfile" dynaFile="ParMachine"',
  '           dirCreateMode="0750" dirGroup="adm"',
  '           fileCreateMode="0640" fileGroup="adm")',
  '}',
  'FIN',
  'rsyslogd -N1',
].join('\n');

const SORTED_DRAWERS = (alert: readonly string[]): string => [
  "cat > /etc/rsyslog.d/25-machines.conf <<'FIN'",
  'template(name="ParMachine" type="string"',
  `         string="${MACHINES}/%HOSTNAME:::secpath-replace%/messages.log")`,
  'ruleset(name="ranger") {',
  '    action(type="omfile" dynaFile="ParMachine"',
  '           dirCreateMode="0750" dirGroup="adm"',
  '           fileCreateMode="0640" fileGroup="adm")',
  ...alert,
  '        action(type="omfile" file="/var/log/alertes.log"',
  '               fileCreateMode="0640" fileGroup="adm")',
  '    }',
  '}',
  'if $fromhost-ip != "127.0.0.1" then {',
  '    call ranger',
  '    stop',
  '}',
  'FIN',
].join('\n');

const CISCO_CALL = [
  "cat > /etc/rsyslog.d/30-cisco.conf <<'FIN'",
  'module(load="pmciscoios")',
  'parser(name="cisco.origine" type="pmciscoios" present.origin="on")',
  'input(type="imudp" port="10514" ruleset="cisco")',
  'ruleset(name="cisco" parser=["cisco.origine", "rsyslog.rfc3164"]) {',
  '    call ranger',
  '}',
  'FIN',
].join('\n');

const SECURITY_RULE = [
  "cat > /etc/rsyslog.d/26-securite.conf <<'FIN'",
  'ruleset(name="securite") {',
  '    if ($programname == "sshd" and $msg contains "Failed password")',
  '       or $programname startswith "Transfert-Echecs"',
  '       or $syslogtag contains "CONFIG_I" then {',
  '        action(type="omfile" file="/var/log/securite.log"',
  '               fileCreateMode="0640" fileGroup="adm")',
  '    }',
  '}',
  'FIN',
].join('\n');

const CHECK_AND_RESTART = 'rsyslogd -N1\nsystemctl restart rsyslog';
const OUR_RESTARTS = [
  '    if $syslogseverity <= 3',
  '       and not ($programname == "rsyslogd" and $msg contains "remote server closed connection") then {',
];
const FAULTY_LINE = (rule: string): string => `echo '${rule}' > /etc/rsyslog.d/24-essai.conf\nrsyslogd -N1`;
const syntaxError = (token: string): RegExp => new RegExp(`24-essai\\.conf, on or before line 1: syntax error on token '${token}'`);

const LINE_TEMPLATE = [
  "cat > /etc/rsyslog.d/22-formes.conf <<'FIN'",
  'template(name="Ligne" type="string"',
  '         string="%TIMESTAMP:::date-rfc3339% %HOSTNAME% %syslogseverity-text% %syslogtag%%msg:::sp-if-no-1st-sp%%msg:::drop-last-lf%\\n")',
  'FIN',
].join('\n');

const ALERT_TEMPLATE = [
  "cat >> /etc/rsyslog.d/22-formes.conf <<'FIN'",
  'template(name="Alerte" type="list") {',
  '    constant(value="ecrit ")',
  '    property(name="timereported" dateFormat="rfc3339")',
  '    constant(value=" recu ")',
  '    property(name="timegenerated" dateFormat="rfc3339")',
  '    constant(value=" ")',
  '    property(name="hostname")',
  '    constant(value=" ")',
  '    property(name="syslogseverity-text" caseConversion="upper")',
  '    constant(value=" ")',
  '    property(name="syslogtag")',
  '    property(name="msg" spIfNo1stSp="on")',
  '    property(name="msg" dropLastLf="on")',
  '    constant(value="\\n")',
  '}',
  'FIN',
].join('\n');

const JSON_TEMPLATE = [
  "cat >> /etc/rsyslog.d/22-formes.conf <<'FIN'",
  'template(name="EnJson" type="list" option.jsonf="on") {',
  '    property(outname="heure" name="timereported" dateFormat="rfc3339" format="jsonf")',
  '    property(outname="machine" name="hostname" format="jsonf")',
  '    property(outname="gravite" name="syslogseverity-text" format="jsonf")',
  '    property(outname="programme" name="programname" format="jsonf")',
  '    property(outname="message" name="msg" format="jsonf")',
  '}',
  'FIN',
].join('\n');

const ISO_SECONDS = '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d';
const ISO = `${ISO_SECONDS}(?:\\.\\d+)?\\+00:00`;
const isoLine = (host: string, text: string): RegExp => new RegExp(`^${ISO} ${host} ${text}$`, 'm');

const NGINX_INPUT = [
  "cat > /etc/rsyslog.d/60-nginx.conf <<'FIN'",
  'module(load="imfile")',
  'input(type="imfile" File="/var/log/nginx/access.log"',
  '      Tag="nginx-acces:" Severity="info" Facility="local6")',
  'input(type="imfile" File="/var/log/nginx/error.log"',
  '      Tag="nginx-erreurs:" Severity="warning" Facility="local6")',
  'FIN',
].join('\n');
const SHOP_DRAWER = `${MACHINES}/srv-web/messages.log`;
const QUIET_VISIT = (page: string): string => `curl -s -o /dev/null http://srv-web/${page}`;
const NGINX_REQUEST = (page: string, status: number): string => `192\\.168\\.10\\.20 - - \\[\\d\\d/\\w{3}/\\d{4}:\\d\\d:\\d\\d:\\d\\d \\+0000\\] "GET /${page} HTTP/1\\.1" ${status} \\d+ "-" "curl/8\\.5\\.0"`;

const SHOP_RULE = [
  "cat > /etc/rsyslog.d/27-boutique.conf <<'FIN'",
  'template(name="Brut" type="string" string="%msg:2:$:drop-last-lf%\\n")',
  'ruleset(name="boutique") {',
  '    if $programname == "nginx-acces" then {',
  '        action(type="omfile" template="Brut" file="/var/log/boutique.log"',
  '               fileCreateMode="0640" fileGroup="adm")',
  '    }',
  '}',
  'FIN',
].join('\n');

const CABLE_RULE = [
  "cat > /etc/rsyslog.d/28-cables.conf <<'FIN'",
  'template(name="Cable" type="string"',
  '         string="%TIMESTAMP:::date-rfc3339% %HOSTNAME%%msg:::drop-last-lf%\\n")',
  'ruleset(name="cables") {',
  '    if $syslogtag contains "LINK-3-UPDOWN" then {',
  '        action(type="omfile" template="Cable" file="/var/log/cables.log"',
  '               fileCreateMode="0640" fileGroup="adm")',
  '    }',
  '}',
  'FIN',
].join('\n');
const CALLED_FROM_THE_DRAWERS = (ruleset: string): string => `sed -i '/call securite/a\\    call ${ruleset}' /etc/rsyslog.d/25-machines.conf\n${CHECK_AND_RESTART}`;

export const PART_THREE_STEPS: readonly TutorialStep[] = [
  linux('ch13-grenier', 'SRV-LOGS', 'wc -l /var/log/syslog\ngrep -c srv-web /var/log/syslog\ngrep -c srv-logs /var/log/syslog', [/^\d+ \/var\/log\/syslog$/m]),
  linux('ch13-regle', 'SRV-LOGS', MACHINE_RULE, [CONFIG_VALID]),
  linux('ch13-bonjour-admin', 'PC-ADMIN', 'logger "un message pour mon tiroir"', [/^$/m]),
  linux('ch13-bonjour-web', 'SRV-WEB', 'logger "un message pour mon tiroir"', [/^$/m]),
  linux('ch13-tiroirs', 'SRV-LOGS', `ls -l ${MACHINES}\ngrep 'mon tiroir' ${MACHINES}/*/messages.log`, [
    /^drwxr-x--- 2 syslog adm +4096 .* pc-admin$/m, filed('pc-admin', 'root: un message pour mon tiroir'), filed('srv-web', 'root: un message pour mon tiroir'),
  ], { advanceMs: 2_000 }),
  linux('ch13-syslog-allege', 'SRV-LOGS', 'grep -c tiroir /var/log/syslog\nlogger "et moi ?"\ntail -n 1 /var/log/syslog', [/^0$/m, line('srv-logs', 'root: et moi \\?')], { advanceMs: 1_000 }),
  linux('ch13-cisco', 'SRV-LOGS', CISCO_DRAWER, [/Could not find template 1 'ParMachine' - action disabled/]),
  linux('ch13-ordre', 'SRV-LOGS', 'cd /etc/rsyslog.d\nmv 40-machines.conf 25-machines.conf\nls\nrsyslogd -N1\nsystemctl restart rsyslog\ncd', [/25-machines\.conf/, CONFIG_VALID], { forbids: [/Could not find/] }),
  ios('ch13-imprimante', 'SW-BUREAU', 'configure terminal\ninterface FastEthernet0/5\ndescription Imprimante du bureau\nend\ncopy running-config startup-config', [/%SYS-5-CONFIG_I/, /\[OK\]/]),
  linux('ch13-tiroir-cisco', 'SRV-LOGS', `ls ${MACHINES}\ncat ${MACHINES}/SW-BUREAU/messages.log`, [/SW-BUREAU/, line('SW-BUREAU', '%SYS-5-CONFIG_I: Configured from console by console')], { advanceMs: 1_000 }),
  linux('ch13-pirate', 'PC-ADMIN', HOSTILE_NAME('../../../tmp/surprise'), [/^$/m]),
  linux('ch13-bloque', 'SRV-LOGS', 'ls /tmp/surprise\ngrep blocked /var/log/syslog', [/^ls: cannot access '\/tmp\/surprise': No such file or directory$/m, /dynafile path traversal blocked/], { advanceMs: 1_000 }),
  linux('ch13-secpath', 'SRV-LOGS', "sed -i 's/%HOSTNAME%/%HOSTNAME:::secpath-replace%/' /etc/rsyslog.d/25-machines.conf\ngrep string= /etc/rsyslog.d/25-machines.conf\nrsyslogd -N1\nsystemctl restart rsyslog", [
    /%HOSTNAME:::secpath-replace%/, CONFIG_VALID,
  ]),
  linux('ch13-pirate-bis', 'PC-ADMIN', `${HOSTILE_NAME('../../../tmp/surprise')}\n${HOSTILE_NAME('..')}`, [/^$/m]),
  linux('ch13-faux-tiroirs', 'SRV-LOGS', `ls -A ${MACHINES}\ncat ${MACHINES}/_./messages.log`, [/\.\._\.\._\.\._tmp_surprise/, /_\./, line('\\.\\.', 'essai coucou')], { advanceMs: 1_000 }),
  linux('ch13-menage', 'SRV-LOGS', `rm -r ${MACHINES}/_. ${MACHINES}/.._*\nls -A ${MACHINES}`, [drawer('pc-admin.*')], { forbids: [/surprise/] }),
  linux('ch13-visite', 'PC-ADMIN', 'sshpass -p 123456 ssh -o StrictHostKeyChecking=no stagiaire@srv-web true\nsshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true', [/^Permission denied, please try again\.$/m]),
  linux('ch13-enquete', 'SRV-LOGS', `ls ${MACHINES}\ngrep -h 'Failed password\\|Transfert-Echecs' ${MACHINES}/*/messages.log | sort`, [
    /srv-web sshd\[\d+\]: Failed password for invalid user stagiaire from/, new RegExp(`${FILES_FQDN} Transfert-Echecs\\.ps1\\[\\d+\\] Echec de connexion`),
  ], { advanceMs: WINDOWS_ROUND_MS }),
  linux('ch14-sans-gravite', 'SRV-WEB', 'logger -p user.crit "le four a pris feu"\nlogger -p user.debug "le four a pris de l\'age"', [/^$/m]),
  linux('ch14-sans-gravite-vu', 'SRV-LOGS', `grep 'le four' ${MACHINES}/srv-web/messages.log`, [line('srv-web', 'root: le four a pris feu'), line('srv-web', "root: le four a pris de l'age")], { advanceMs: 1_000 }),
  linux('ch14-ranger', 'SRV-LOGS', SORTED_DRAWERS(['    if $syslogseverity <= 3 then {']), [/^$/m]),
  linux('ch14-cisco', 'SRV-LOGS', `${CISCO_CALL}\n${CHECK_AND_RESTART}`, [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch14-four', 'SRV-WEB', 'logger -p user.err "Le four ne repond plus"\nlogger -p user.warning "Le four est tiede"\nlogger -p user.crit "Fumee dans l\'atelier"', [/^$/m]),
  linux('ch14-cable', 'PC-ADMIN', 'ip link set eth0 down\nsleep 3\nip link set eth0 up', [/^$/m], { advanceMs: 5_000 }),
  linux('ch14-alertes', 'SRV-LOGS', 'cat /var/log/alertes.log', [
    line('srv-web', 'root: Le four ne repond plus'), line('srv-web', "root: Fumee dans l'atelier"),
    line('SW-BUREAU', '%LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to down'), line('srv-web', 'rsyslogd: omfwd: .*remote server closed connection\\..*'),
  ], { advanceMs: 5_000, forbids: [/tiede/, /LINEPROTO/] }),
  linux('ch14-fausse-alerte', 'SRV-LOGS', `${SORTED_DRAWERS(OUR_RESTARTS)}\n${CHECK_AND_RESTART}\nwc -l /var/log/alertes.log`, [CONFIG_VALID, /^\d+ \/var\/log\/alertes\.log$/m], { forbids: [/error/] }),
  linux('ch14-four-bis', 'SRV-WEB', 'logger -p user.info "Le four chauffe"\nlogger -p user.err "Le four est en panne"', [/^$/m]),
  linux('ch14-alertes-bis', 'SRV-LOGS', "tail -n 1 /var/log/alertes.log\nwc -l /var/log/alertes.log", [line('srv-web', 'root: Le four est en panne'), /^\d+ \/var\/log\/alertes\.log$/m], { advanceMs: 2_000 }),
  linux('ch14-securite', 'SRV-LOGS', SECURITY_RULE, [/^$/m]),
  linux('ch14-securite-appel', 'SRV-LOGS', `sed -i '/name="ranger"/a\\    call securite' /etc/rsyslog.d/25-machines.conf\nsed -n 3,6p /etc/rsyslog.d/25-machines.conf\n${CHECK_AND_RESTART}`, [/^ruleset\(name="ranger"\) \{\n {4}call securite\n {4}action/m, CONFIG_VALID], { forbids: [/error/] }),
  linux('ch14-visite', 'PC-ADMIN', 'sshpass -p 123456 ssh -o StrictHostKeyChecking=no stagiaire@srv-web true\nsshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true', [/^Permission denied, please try again\.$/m]),
  ios('ch14-reglage', 'SW-BUREAU', 'configure terminal\ninterface FastEthernet0/6\ndescription Balance de l atelier\nend\ncopy running-config startup-config', [/%SYS-5-CONFIG_I/, /\[OK\]/]),
  linux('ch14-securite-vu', 'SRV-LOGS', 'cat /var/log/securite.log', [
    line('srv-web', 'sshd\\[\\d+\\]: Failed password for invalid user stagiaire from .*'), line('SW-BUREAU', '%SYS-5-CONFIG_I: Configured from console by console'),
    line(FILES_FQDN, 'Transfert-Echecs\\.ps1\\[\\d+\\] Echec de connexion .*'),
  ], { advanceMs: WINDOWS_ROUND_MS }),
  linux('ch14-faute-contain', 'SRV-LOGS', FAULTY_LINE('if $msg contain "four" then stop'), [syntaxError('contain')]),
  linux('ch14-faute-egal', 'SRV-LOGS', FAULTY_LINE('if $programname = "sshd" then stop'), [syntaxError('=')]),
  linux('ch14-faute-muette', 'SRV-LOGS', FAULTY_LINE('if $programname == "SSHD" then stop'), [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch14-menage', 'SRV-LOGS', 'rm /etc/rsyslog.d/24-essai.conf\nls /etc/rsyslog.d', [/26-securite\.conf/], { forbids: [/essai/] }),
  linux('ch15-avril', 'SRV-LOGS', "printf 'Mar 30 08:00:00 srv-web demarrage\\nApr  2 09:00:00 srv-web panne\\n' | sort", [/^Apr  2 09:00:00 srv-web panne\nMar 30 08:00:00 srv-web demarrage$/m]),
  linux('ch15-coupable', 'SRV-LOGS', 'grep Template /etc/rsyslog.conf', [/^\$ActionFileDefaultTemplate RSYSLOG_TraditionalFileFormat$/m]),
  linux('ch15-ligne', 'SRV-LOGS', LINE_TEMPLATE, [/^$/m]),
  linux('ch15-brancher', 'SRV-LOGS', `cd /etc/rsyslog.d\nsed -i 's/type="omfile"/type="omfile" template="Ligne"/' 25-machines.conf 26-securite.conf\ngrep omfile 25-machines.conf 26-securite.conf\ncd\n${CHECK_AND_RESTART}`, [
    /^25-machines\.conf: +action\(type="omfile" template="Ligne" dynaFile="ParMachine"$/m, /^26-securite\.conf: +action\(type="omfile" template="Ligne" file=/m, CONFIG_VALID,
  ], { forbids: [/error/] }),
  linux('ch15-essai', 'SRV-WEB', 'logger -p user.debug "le four a pris de l\'age"\nlogger -p user.crit "le four a pris feu"', [/^$/m]),
  ios('ch15-essai-cisco', 'SW-BUREAU', 'configure terminal\ninterface FastEthernet0/6\nno description\nend', [/%SYS-5-CONFIG_I/]),
  linux('ch15-essai-vu', 'SRV-LOGS', `tail -n 1 ${MACHINES}/srv-web/messages.log\ntail -n 1 /var/log/alertes.log\ntail -n 1 /var/log/securite.log`, [
    isoLine('srv-web', 'crit root: le four a pris feu'), isoLine('SW-BUREAU', 'notice %SYS-5-CONFIG_I: Configured from console by console'),
  ], { advanceMs: 2_000 }),
  linux('ch15-crit', 'SRV-LOGS', `grep -h ' crit ' ${MACHINES}/*/messages.log`, [isoLine('srv-web', 'crit root: le four a pris feu')], { forbids: [/l'age/] }),
  linux('ch15-alerte', 'SRV-LOGS', ALERT_TEMPLATE, [/^$/m]),
  linux('ch15-alerte-brancher', 'SRV-LOGS', `sed -i 's/template="Ligne" file=/template="Alerte" file=/' /etc/rsyslog.d/25-machines.conf\ngrep Alerte /etc/rsyslog.d/25-machines.conf\n${CHECK_AND_RESTART}`, [
    /action\(type="omfile" template="Alerte" file="\/var\/log\/alertes\.log"$/m, CONFIG_VALID,
  ], { forbids: [/error/] }),
  linux('ch15-normal', 'PC-ADMIN', 'logger -p user.err "tout est branche"', [/^$/m]),
  linux('ch15-coupure', 'PC-ADMIN', 'ip link set eth0 down\nlogger -p user.err "je suis debranche"\nsleep 20\nip link set eth0 up', [/^$/m], { advanceMs: 5_000 }),
  linux('ch15-coupure-vu', 'SRV-LOGS', "grep branche /var/log/alertes.log", [
    new RegExp(`^ecrit (${ISO_SECONDS})\\+00:00 recu \\1\\.\\d{6}\\+00:00 pc-admin ERR root: tout est branche$`, 'm'),
    new RegExp(`^ecrit (${ISO_SECONDS})\\+00:00 recu (?!\\1)${ISO} pc-admin ERR root: je suis debranche$`, 'm'),
  ], { advanceMs: 60_000 }),
  linux('ch15-json', 'SRV-LOGS', JSON_TEMPLATE, [/^$/m]),
  linux('ch15-json-brancher', 'SRV-LOGS', `sed -i '/call securite/a\\    action(type="omfile" template="EnJson" file="/var/log/tout.json")' /etc/rsyslog.d/25-machines.conf\n${CHECK_AND_RESTART}`, [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch15-json-essai', 'SRV-WEB', "logger -p user.info 'Le four chauffe'\nlogger -p user.err 'Le four affiche \"E12\" et s arrete'", [/^$/m]),
  linux('ch15-json-vu', 'SRV-LOGS', 'tail -n 1 /var/log/tout.json', [
    new RegExp(`^\\{"heure":"${ISO}", "machine":"srv-web", "gravite":"err", "programme":"root", "message":" Le four affiche \\\\"E12\\\\" et s arrete"\\}$`, 'm'),
  ], { advanceMs: 2_000 }),
  linux('ch15-json-fin', 'SRV-LOGS', `sed -i '/EnJson/d' /etc/rsyslog.d/25-machines.conf\n${CHECK_AND_RESTART}\nrm /var/log/tout.json`, [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch16-visites', 'PC-ADMIN', `${QUIET_VISIT('')}\n${QUIET_VISIT('admin.php')}`, [/^$/m]),
  linux('ch16-nginx', 'SRV-WEB', 'ls -l /var/log/nginx\ntail -n 2 /var/log/nginx/access.log', [new RegExp(`^${NGINX_REQUEST('admin\\.php', 404)}$`, 'm')], { capture: { VISITSTAMP: /(\[[^\]]+\]) "GET \/admin\.php/ } }),
  linux('ch16-rien', 'SRV-LOGS', `grep -c nginx-acces ${SHOP_DRAWER}\ngrep -c admin.php ${SHOP_DRAWER}`, [/^0$/m]),
  linux('ch16-regle', 'SRV-WEB', `${NGINX_INPUT}\n${CHECK_AND_RESTART}`, [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch16-rattrapage', 'SRV-LOGS', `grep nginx-acces ${SHOP_DRAWER}`, [isoLine('srv-web', `info nginx-acces: ${NGINX_REQUEST('admin\\.php', 404)}`)], { advanceMs: 2_000 }),
  linux('ch16-visite-prix', 'PC-ADMIN', QUIET_VISIT('prix.html'), [/^$/m]),
  linux('ch16-direct', 'SRV-LOGS', `grep prix ${SHOP_DRAWER}`, [isoLine('srv-web', `info nginx-acces: ${NGINX_REQUEST('prix\\.html', 404)}`), isoLine('srv-web', 'warning nginx-erreurs: .*prix\\.html.*')], { advanceMs: 2_000 }),
  linux('ch16-arret', 'SRV-WEB', 'systemctl stop rsyslog\nls /var/spool/rsyslog\ncat /var/spool/rsyslog/imfile-state*', [/^imfile-state/m, /access\.log", .*"curr_offs": \d+/]),
  linux('ch16-visite-manquee', 'PC-ADMIN', QUIET_VISIT('moulin.html'), [/^$/m]),
  linux('ch16-relance', 'SRV-WEB', 'systemctl start rsyslog', [/^$/m], { advanceMs: 10_000 }),
  linux('ch16-reprise', 'SRV-LOGS', `grep nginx-acces ${SHOP_DRAWER} | tail -n 2`, [isoLine('srv-web', `info nginx-acces: ${NGINX_REQUEST('prix\\.html', 404)}`), isoLine('srv-web', `info nginx-acces: ${NGINX_REQUEST('moulin\\.html', 404)}`)], { advanceMs: 5_000 }),
  linux('ch16-copie', 'SRV-WEB', 'grep -c nginx- /var/log/syslog', [/^[1-9]\d*$/m]),
  linux('ch16-copie-fin', 'SRV-WEB', `sed -i 's/^\\*\\.\\*;auth,authpriv\\.none/*.*;auth,authpriv,local6.none/' /etc/rsyslog.d/50-default.conf\ngrep local6 /etc/rsyslog.d/50-default.conf\n${CHECK_AND_RESTART}`, [/^\*\.\*;auth,authpriv,local6\.none\t+-\/var\/log\/syslog$/m, CONFIG_VALID], { forbids: [/error/] }),
  linux('ch16-bilan', 'SRV-LOGS', `grep nginx-acces ${SHOP_DRAWER} | awk '{print $11, $13}' | sort | uniq -c | sort -rn`, [/^ +\d+ \/ 200$/m, /^ +\d+ \/admin\.php 404$/m]),
  linux('ch17-boutique', 'SRV-LOGS', `${SHOP_RULE}\n${CALLED_FROM_THE_DRAWERS('boutique')}`, [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch17-visites', 'PC-ADMIN', `${QUIET_VISIT('')}\n${QUIET_VISIT('')}\n${QUIET_VISIT('moulin.html')}`, [/^$/m]),
  linux('ch17-boutique-vu', 'SRV-LOGS', "tail -n 2 /var/log/boutique.log\nawk '{print $7}' /var/log/boutique.log | sort | uniq -c | sort -rn", [
    new RegExp(`^${NGINX_REQUEST('moulin\\.html', 404)}$`, 'm'), /^ +\d+ \/$/m, /^ +1 \/moulin\.html$/m,
  ], { advanceMs: 2_000 }),
  linux('ch17-promo', 'SRV-WEB', "echo 'servre { }' > /etc/nginx/conf.d/promo.conf\nsystemctl restart nginx", [/^Job for nginx\.service failed because the control process exited with error code\.$/m]),
  linux('ch17-boutique-fermee', 'PC-ADMIN', 'curl http://srv-web/', [/Connection refused|Failed to connect/]),
  linux('ch17-panne-alerte', 'SRV-LOGS', 'tail -n 1 /var/log/alertes.log', [new RegExp(`^ecrit ${ISO} recu ${ISO} srv-web ERR systemd\\[1\\]: Failed to start A high performance web server`, 'm')], { advanceMs: 2_000 }),
  linux('ch17-panne-raison', 'SRV-LOGS', `grep nginx ${SHOP_DRAWER} | grep -v nginx-acces | tail -n 5`, [/nginx: \[emerg\] unknown directive "servre" in \/etc\/nginx\/conf\.d\/promo\.conf:1$/m]),
  linux('ch17-repare', 'SRV-WEB', 'rm /etc/nginx/conf.d/promo.conf\nsystemctl restart nginx\nsystemctl is-active nginx', [/^active$/m]),
  linux('ch17-cables', 'SRV-LOGS', `${CABLE_RULE}\n${CALLED_FROM_THE_DRAWERS('cables')}`, [CONFIG_VALID], { forbids: [/error/] }),
  linux('ch17-debranche', 'PC-ADMIN', 'ip link set eth0 down\nsleep 8\nip link set eth0 up', [/^$/m], { advanceMs: 2_000 }),
  linux('ch17-cables-vu', 'SRV-LOGS', 'cat /var/log/cables.log', [isoLine('SW-BUREAU', 'Interface FastEthernet0/2, changed state to down'), isoLine('SW-BUREAU', 'Interface FastEthernet0/2, changed state to up')], { advanceMs: 5_000 }),
  linux('ch17-placard', 'SRV-LOGS', 'ls /etc/rsyslog.d\ngrep call /etc/rsyslog.d/25-machines.conf\nls /var/log/*s.log /var/log/securite.log /var/log/boutique.log', [/28-cables\.conf/, /^ {4}call cables$/m, /^ {4}call boutique$/m, /^ {4}call securite$/m, /^ {4}call ranger$/m]),
];
