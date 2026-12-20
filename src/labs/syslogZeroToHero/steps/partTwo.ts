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

const fromWeb = (rest: string): RegExp => new RegExp(`^${SYSLOG_STAMP} srv-web ${rest}$`, 'm');
const forwarding = (state: string, receiveQueue: string): RegExp =>
  new RegExp(`^${state} +${receiveQueue} +0 +${dotted(s.web)}:\\d+ +${dotted(s.logs)}:514 +${COLLECTOR_PROCESS.source}`, 'm');
const CONFIG_VALID = /^rsyslogd: End of config validation run\. Bye\.$/m;
const QUEUED_FORWARDING = [
  'cat > /etc/rsyslog.d/90-centralisation.conf <<\'FIN\'',
  '*.* action(type="omfwd" target="srv-logs" port="514" protocol="tcp"',
  '          queue.type="LinkedList" queue.filename="vers-srv-logs"',
  '          queue.saveOnShutdown="on" action.resumeRetryCount="-1")',
  'FIN',
].join('\n');
const OMFWD_INTERNAL = (text: string): RegExp => new RegExp(`^${SYSLOG_STAMP} srv-web rsyslogd: ${text}`, 'm');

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
  linux('ch09-repertoire', 'SRV-WEB', "ls /etc/rsyslog.d\ngrep -n 'IncludeConfig' /etc/rsyslog.conf", [
    /^20-ufw\.conf +50-default\.conf$/m, /^59:\$IncludeConfig \/etc\/rsyslog\.d\/\*\.conf$/m,
  ]),
  linux('ch09-udp', 'SRV-WEB', "echo '*.* @srv-logs' > /etc/rsyslog.d/90-centralisation.conf\nrsyslogd -N1\nsystemctl restart rsyslog", [CONFIG_VALID]),
  linux('ch09-udp-vu', 'SRV-LOGS', 'grep srv-web /var/log/syslog | tail -n 4', [
    fromWeb("rsyslogd: rsyslogd's userid changed to \\d+"),
    fromWeb('rsyslogd: \\[origin software="rsyslogd" swVersion="8\\.\\d+\\.\\d+" x-pid="\\d+" x-info="https://www\\.rsyslog\\.com"\\] start'),
    fromWeb('systemd\\[1\\]: Started System Logging Service\\.'),
  ]),
  linux('ch09-ecoute-relais', 'SRV-LOGS', 'tcpdump -n -A -c 1 -i eth0 udp port 514 > /tmp/relais.txt 2>/dev/null &', [/^\[1\] \d+$/m]),
  linux('ch09-commande', 'SRV-WEB', 'logger -t brulerie "Commande 1187 expediee"\ntail -n 1 /var/log/syslog', [fromWeb('brulerie: Commande 1187 expediee')], { advanceMs: 1000 }),
  linux('ch09-relais-vu', 'SRV-LOGS', 'cat /tmp/relais.txt\ntail -n 1 /var/log/syslog', [
    new RegExp(`^${TCPDUMP_STAMP} IP ${dotted(s.web)}\\.\\d+ > ${dotted(s.logs)}\\.514: SYSLOG user\\.notice, length: \\d+$`, 'm'),
    new RegExp(`<13>${SYSLOG_STAMP} srv-web brulerie: Commande 1187 expediee$`, 'm'),
    /^\[1\]\+ {2}Done {20}tcpdump -n -A -c 1 -i eth0 udp port 514 > \/tmp\/relais\.txt 2>\/dev\/null$/m,
    fromWeb('brulerie: Commande 1187 expediee'),
  ]),
  linux('ch09-tcp', 'SRV-WEB', "echo 'auth,authpriv.* @@srv-logs:514' > /etc/rsyslog.d/90-centralisation.conf\nrsyslogd -N1\nsystemctl restart rsyslog\nss -tnp | grep ':514'", [
    CONFIG_VALID,
  ], { forbids: [/ESTAB/] }),
  linux('ch09-badge', 'SRV-WEB', 'logger -p auth.notice -t badge "Badge 12 accepte a la porte de l\'atelier"\nlogger -t brulerie "Ce message reste ici"\nss -tnp | grep \':514\'', [
    forwarding('ESTAB', '0'),
  ], { advanceMs: 1000 }),
  linux('ch09-badge-vu', 'SRV-LOGS', "tail -n 1 /var/log/auth.log\ngrep -c 'reste ici' /var/log/syslog", [
    fromWeb("badge: Badge 12 accepte a la porte de l'atelier"), /^0$/m,
  ]),
  linux('ch09-action', 'SRV-WEB', 'cat > /etc/rsyslog.d/90-centralisation.conf <<\'FIN\'\n*.* action(type="omfwd" target="srv-logs" port="514" protocol="tcp")\nFIN\nrsyslogd -N1\nsystemctl restart rsyslog\nss -tnp | grep \':514\'', [
    CONFIG_VALID, forwarding('ESTAB', '0'),
  ]),
  linux('ch09-panne', 'SRV-LOGS', 'systemctl stop rsyslog\nsystemctl is-active rsyslog', [/^inactive$/m]),
  linux('ch09-close-wait', 'SRV-WEB', "ss -tnp | grep ':514'", [forwarding('CLOSE-WAIT', '1')]),
  linux('ch09-pannes', 'SRV-WEB', 'logger -t brulerie "Panne 1"\nlogger -t brulerie "Panne 2"\ngrep rsyslogd /var/log/syslog | tail -n 5', [
    OMFWD_INTERNAL('omfwd: \\[wrkr 0/\\d+\\] remote server closed connection\\.  Server is srv-logs:514\\. This can be caused by the remote server or an interim system like a load balancer or firewall\\. Rsyslog will re-open the connection if configured to do so\\.'),
    OMFWD_INTERNAL('omfwd: \\[wrkr 0/\\d+\\] no working target servers in pool available, suspending action \\(state: beginTx\\)'),
    OMFWD_INTERNAL("action 'action-\\d+-builtin:omfwd' suspended \\(module 'builtin:omfwd'\\), retry 0\\."),
    OMFWD_INTERNAL('cannot connect to srv-logs:514 \\(took 0\\.00 seconds\\): Connection refused'),
    OMFWD_INTERNAL("action 'action-\\d+-builtin:omfwd' suspended \\(module 'builtin:omfwd'\\), next retry is \\w{3} \\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d \\d{4}, retry nbr 0\\."),
  ]),
  linux('ch09-retour', 'SRV-LOGS', 'systemctl start rsyslog\nsystemctl is-active rsyslog', [/^active$/m]),
  linux('ch09-retour-1', 'SRV-WEB', 'logger -t brulerie "Retour 1"\necho $?', [/^0$/m], { advanceMs: 30_000 }),
  linux('ch09-retour-vu', 'SRV-LOGS', "grep 'srv-web brulerie' /var/log/syslog", [
    fromWeb('brulerie: Commande 1187 expediee'), fromWeb('brulerie: Retour 1'),
  ], { forbids: [/Panne/] }),
  linux('ch09-file', 'SRV-WEB', `${QUEUED_FORWARDING}\nrsyslogd -N1\nsystemctl restart rsyslog\ngrep -n 'WorkDirectory' /etc/rsyslog.conf`, [
    CONFIG_VALID, /^\d+:\$WorkDirectory \/var\/spool\/rsyslog$/m,
  ]),
  linux('ch09-panne-2', 'SRV-LOGS', 'systemctl stop rsyslog\nsystemctl is-active rsyslog', [/^inactive$/m]),
  linux('ch09-pannes-2', 'SRV-WEB', 'logger -t brulerie "Panne 3"\nlogger -t brulerie "Panne 4"\nls -l /var/spool/rsyslog', [/^total 0$/m]),
  linux('ch09-arret', 'SRV-WEB', 'systemctl stop rsyslog\nls -l /var/spool/rsyslog', [
    /^-rw------- 1 syslog syslog +\d+ .+ vers-srv-logs\.da-engine$/m, /^drwx------ 2 syslog syslog +4096 .+vers-srv-logs\.segq/m,
  ]),
  linux('ch09-segments', 'SRV-WEB', 'ls -l /var/spool/rsyslog/vers-srv-logs.segq', [
    /^-rw------- 1 syslog syslog +\d+ .+ segment-\d+\.seg$/m, /^-rw------- 1 syslog syslog +\d+ .+ state$/m,
  ]),
  linux('ch09-reprise', 'SRV-LOGS', 'systemctl start rsyslog\nsystemctl is-active rsyslog', [/^active$/m]),
  linux('ch09-reprise-web', 'SRV-WEB', 'systemctl start rsyslog\nlogger -t brulerie "Retour 2"\necho $?', [/^0$/m], { advanceMs: 1000 }),
  linux('ch09-reprise-vu', 'SRV-LOGS', "grep 'srv-web brulerie' /var/log/syslog | tail -n 3", [
    new RegExp(`^${SYSLOG_STAMP} srv-web brulerie: Panne 3\\n${SYSLOG_STAMP} srv-web brulerie: Panne 4\\n${SYSLOG_STAMP} srv-web brulerie: Retour 2$`, 'm'),
  ]),
  linux('ch09-pc-admin', 'PC-ADMIN', `${QUEUED_FORWARDING}\nrsyslogd -N1\nsystemctl restart rsyslog`, [CONFIG_VALID]),
  linux('ch09-pc-admin-test', 'PC-ADMIN', 'logger -t brulerie "Inventaire du stock de cafe vert"\necho $?', [/^0$/m], { advanceMs: 1000 }),
  linux('ch09-bilan', 'SRV-LOGS', "tail -n 1 /var/log/syslog\nawk '{print $4}' /var/log/syslog | sort | uniq -c", [
    fromAdmin('brulerie: Inventaire du stock de cafe vert'), /^ +\d+ pc-admin$/m, /^ +\d+ srv-logs$/m, /^ +\d+ srv-web$/m,
  ]),
];
