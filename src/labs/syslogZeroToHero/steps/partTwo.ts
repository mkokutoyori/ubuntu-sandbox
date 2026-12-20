import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE } from '../plan';
import { dotted, linux, RFC5424_STAMP, SYSLOG_STAMP } from './builders';

const { offices: o, servers: s } = BRULERIE;
const TCPDUMP_STAMP = '\\d\\d:\\d\\d:\\d\\d\\.\\d{6}';
const fromAdmin = (rest: string): RegExp => new RegExp(`^${SYSLOG_STAMP} pc-admin ${rest}$`, 'm');
const datagramToCollector = (facility: string): RegExp =>
  new RegExp(`^${TCPDUMP_STAMP} IP ${dotted(o.admin)}\\.\\d+ > ${dotted(s.logs)}\\.514: SYSLOG ${facility}, length: \\d+$`, 'm');
const COLLECTOR_PROCESS = /users:\(\("rsyslogd",pid=\d+,fd=\d+\)\)/;
const listening = (state: string, queue: string, address: string, peer: string): RegExp =>
  new RegExp(`^${state} +0 +${queue} +${address}:514 +${peer}:\\* +${COLLECTOR_PROCESS.source}`, 'm');

export const PART_TWO_STEPS: readonly TutorialStep[] = [
  linux('ch08-oreilles', 'SRV-LOGS', 'ss -ulnp\nss -tlnp', [/^UNCONN +0 +0 +0\.0\.0\.0:123 /m, /^LISTEN +0 +128 +0\.0\.0\.0:22 /m], {
    forbids: [/:514 /, /rsyslogd/],
  }),
  linux('ch08-ecoute-essai', 'SRV-LOGS', "tcpdump -n -c 2 -i eth0 'udp port 514 or icmp' > /tmp/essai.txt 2>/dev/null &", [/^\[1\] \d+$/m]),
  linux('ch08-essai', 'PC-ADMIN', 'logger -n srv-logs "Bonjour SRV-LOGS, ici PC-ADMIN"\necho $?', [/^0$/m], { advanceMs: 1000 }),
  linux('ch08-essai-vu', 'SRV-LOGS', "cat /tmp/essai.txt\ngrep -c 'ici PC-ADMIN' /var/log/syslog", [
    datagramToCollector('user\\.notice'),
    new RegExp(`^${TCPDUMP_STAMP} IP ${dotted(s.logs)} > ${dotted(o.admin)}: ICMP ${dotted(s.logs)} udp port 514 unreachable, length \\d+$`, 'm'),
    /^\[1\]\+ {2}Done {20}tcpdump -n -c 2 -i eth0 'udp port 514 or icmp' > \/tmp\/essai\.txt 2>\/dev\/null$/m,
    /^0$/m,
  ]),
  linux('ch08-modules', 'SRV-LOGS', "grep -n -B1 'imudp\\|imtcp' /etc/rsyslog.conf", [
    /^16-# provides UDP syslog reception$/m, /^17:#module\(load="imudp"\)$/m, /^18:#input\(type="imudp" port="514"\)$/m,
    /^20-# provides TCP syslog reception$/m, /^21:#module\(load="imtcp"\)$/m, /^22:#input\(type="imtcp" port="514"\)$/m,
  ]),
  linux('ch08-decommenter', 'SRV-LOGS', "sed -i '/load=\"imudp\"\\|type=\"imudp\"/s/^#//' /etc/rsyslog.conf\ngrep -n 'imudp' /etc/rsyslog.conf", [
    /^17:module\(load="imudp"\)$/m, /^18:input\(type="imudp" port="514"\)$/m,
  ], { forbids: [/^\d+:#/m] }),
  linux('ch08-verifier', 'SRV-LOGS', 'rsyslogd -N1', [
    /^rsyslogd: version 8\.\d+\.\d+, config validation run \(level 1\), master config \/etc\/rsyslog\.conf$/m,
    /^rsyslogd: End of config validation run\. Bye\.$/m,
  ]),
  linux('ch08-redemarrer', 'SRV-LOGS', 'systemctl restart rsyslog\nss -ulnp | grep rsyslogd', [
    listening('UNCONN', '0', '0\\.0\\.0\\.0', '0\\.0\\.0\\.0'), listening('UNCONN', '0', '\\[::\\]', '\\[::\\]'),
  ]),
  linux('ch08-premier', 'PC-ADMIN', 'logger -n srv-logs "Bonjour SRV-LOGS, ici PC-ADMIN"\necho $?', [/^0$/m], { advanceMs: 1000, forbids: [/logger:/] }),
  linux('ch08-premier-vu', 'SRV-LOGS', 'tail -n 1 /var/log/syslog', [fromAdmin('root Bonjour SRV-LOGS, ici PC-ADMIN')]),
  linux('ch08-ecoute-datagramme', 'SRV-LOGS', 'tcpdump -n -A -c 1 -i eth0 udp port 514 > /tmp/datagramme.txt 2>/dev/null &', [/^\[1\] \d+$/m]),
  linux('ch08-torrefaction', 'PC-ADMIN', 'logger -n srv-logs -p local0.warning -t torrefaction "Four 2 : 231 degres"\necho $?', [/^0$/m], {
    advanceMs: 1000, forbids: [/logger:/],
  }),
  linux('ch08-datagramme', 'SRV-LOGS', 'cat /tmp/datagramme.txt\ntail -n 1 /var/log/syslog', [
    datagramToCollector('local0\\.warning'),
    new RegExp(`<132>1 ${RFC5424_STAMP} pc-admin torrefaction - - \\[timeQuality tzKnown="1" isSynced="0"\\] Four 2 : 231 degres$`, 'm'),
    fromAdmin('torrefaction Four 2 : 231 degres'),
  ]),
  linux('ch08-rfc3164', 'PC-ADMIN', 'logger -n srv-logs --rfc3164 -t compta "Facture 2024-118 envoyee"\necho $?', [/^0$/m], { advanceMs: 1000, forbids: [/logger:/] }),
  linux('ch08-rfc3164-vu', 'SRV-LOGS', 'tail -n 1 /var/log/syslog', [fromAdmin('compta: Facture 2024-118 envoyee')]),
  linux('ch08-tcp-service', 'PC-ADMIN', 'logger -T -n srv-logs "Bonjour par TCP"\necho $?', [
    /^logger: failed to resolve name srv-logs port syslog-conn: Servname not supported for ai_socktype$/m, /^1$/m,
  ]),
  linux('ch08-services', 'PC-ADMIN', 'grep -w syslog /etc/services', [
    /^shell\t+514\/tcp\t+cmd syslog\t+# no passwords used$/m, /^syslog\t+514\/udp$/m,
  ], { forbids: [/syslog-conn/] }),
  linux('ch08-tcp-refus', 'PC-ADMIN', 'logger -T -P 514 -n srv-logs "Bonjour par TCP"\necho $?', [/^logger: failed to connect to srv-logs port 514$/m, /^1$/m]),
  linux('ch08-imtcp', 'SRV-LOGS', "sed -i '/load=\"imtcp\"\\|type=\"imtcp\"/s/^#//' /etc/rsyslog.conf\nrsyslogd -N1\nsystemctl restart rsyslog\nss -tlnp | grep rsyslogd", [
    /^rsyslogd: End of config validation run\. Bye\.$/m,
    listening('LISTEN', '25', '0\\.0\\.0\\.0', '0\\.0\\.0\\.0'), listening('LISTEN', '25', '\\[::\\]', '\\[::\\]'),
  ]),
  linux('ch08-tcp', 'PC-ADMIN', 'logger -T -P 514 -n srv-logs "Bonjour par TCP"\necho $?', [/^0$/m], { advanceMs: 1000, forbids: [/logger:/] }),
  linux('ch08-tcp-vu', 'SRV-LOGS', 'tail -n 1 /var/log/syslog', [fromAdmin('root Bonjour par TCP')]),
  linux('ch08-srv-web', 'SRV-WEB', 'logger -n srv-logs -p auth.warning -t enquete "Bonjour depuis SRV-WEB"\necho $?', [/^0$/m], { advanceMs: 1000, forbids: [/logger:/] }),
  linux('ch08-melange', 'SRV-LOGS', "tail -n 1 /var/log/auth.log\ngrep -h 'srv-web\\|pc-admin' /var/log/syslog /var/log/auth.log | awk '{print $4}' | sort | uniq -c", [
    new RegExp(`^${SYSLOG_STAMP} srv-web enquete Bonjour depuis SRV-WEB$`, 'm'), /^ +4 pc-admin$/m, /^ +1 srv-web$/m,
  ]),
  linux('ch08-pare-feu', 'SRV-LOGS', 'ufw status', [/^Status: inactive$/m]),
];
