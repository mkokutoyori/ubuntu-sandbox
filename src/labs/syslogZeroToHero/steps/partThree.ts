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
];
