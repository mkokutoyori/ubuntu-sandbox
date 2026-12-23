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
];
