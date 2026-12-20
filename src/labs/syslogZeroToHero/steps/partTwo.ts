import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE } from '../plan';
import { dotted, ios, linux, RFC5424_STAMP, SYSLOG_STAMP } from './builders';

const { offices: o, router: r, servers: s } = BRULERIE;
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

const CISCO_PORT = '10514';
const CONFIG_I = '%SYS-5-CONFIG_I: Configured from console by console';
const IOS_YEAR_STAMP = '\\*\\w{3} [ \\d]\\d \\d{4} \\d\\d:\\d\\d:\\d\\d\\.\\d{3} UTC';
const fromRouter = (rest: string): RegExp => new RegExp(`^${SYSLOG_STAMP} ${dotted(r.servers)} ${rest}$`, 'm');
const inCiscoLog = (host: string, text: string): RegExp => new RegExp(`^${SYSLOG_STAMP} ${host} ${text}$`, 'm');
const trapLevel = (level: string): RegExp => new RegExp(`^ {4}Trap logging: level ${level}, \\d+ message lines logged$`, 'm');
const sentTo = (port: string): RegExp => new RegExp(`^ {8}Logging to ${dotted(s.logs)} {2}\\(udp port ${port}, audit disabled,$`, 'm');
const CISCO_RULESET = (parsers: string): string => [
  'cat > /etc/rsyslog.d/30-cisco.conf <<\'FIN\'',
  'module(load="pmciscoios")',
  'parser(name="cisco.origine" type="pmciscoios" present.origin="on")',
  `input(type="imudp" port="${CISCO_PORT}" ruleset="cisco")`,
  `ruleset(name="cisco" parser=${parsers}) {`,
  '    action(type="omfile" file="/var/log/cisco.log")',
  '}',
  'FIN',
  'rsyslogd -N1',
  'systemctl restart rsyslog',
].join('\n');
const TO_CISCO_PORT = `configure terminal\nno logging host ${s.logs}\nlogging host ${s.logs} transport udp port ${CISCO_PORT}\nend`;
const UNCABLED_FLAP = 'interface GigabitEthernet0/2\nno shutdown\nshutdown';
const CONFIGURING = /^Enter configuration commands, one per line\.  End with CNTL\/Z\.$/m;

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

  ios('ch10-trap', 'R-MIRABELLE', 'show logging | include Trap', [trapLevel('informational')], { forbids: [/Logging to/] }),
  linux('ch10-ecoute', 'SRV-LOGS', `tcpdump -n -A -c 1 -i eth0 udp port 514 and host ${r.servers} > /tmp/routeur.txt 2>/dev/null &`, [/^\[1\] \d+$/m]),
  ios('ch10-host', 'R-MIRABELLE', `configure terminal\nlogging host ${s.logs}\nend\nshow logging | include Trap|Logging to|lines logged`, [
    trapLevel('informational'), sentTo('514'), /^ {14}1 message lines logged,$/m,
  ], { capture: { TRAPCOUNT: /^ {4}Trap logging: level informational, (\d+) message lines logged$/m } }),
  linux('ch10-host-vu', 'SRV-LOGS', `cat /tmp/routeur.txt\ngrep ${r.servers} /var/log/syslog`, [
    new RegExp(`^${TCPDUMP_STAMP} IP ${dotted(r.servers)}\\.\\d+ > ${dotted(s.logs)}\\.514: SYSLOG local7\\.notice, length: \\d+$`, 'm'),
    new RegExp(`<189>\\d+: \\d{6}: ${IOS_YEAR_STAMP}: ${CONFIG_I}$`, 'm'),
    new RegExp(`^\\[1\\]\\+ {2}Done {20}tcpdump -n -A -c 1 -i eth0 udp port 514 and host ${dotted(r.servers)} > /tmp/routeur\\.txt 2>/dev/null$`, 'm'),
    fromRouter(`\\d+: \\d{6}: ${IOS_YEAR_STAMP}: ${CONFIG_I}`),
  ], { advanceMs: 1000, capture: { WIRECOUNTER: /<189>(\d+): \d{6}: /m, SEQUENCE: /<189>\d+: (\d{6}): /m } }),
  ios('ch10-evenement', 'R-MIRABELLE', `configure terminal\n${UNCABLED_FLAP}\nend`, [
    /: %LINK-3-UPDOWN: Interface GigabitEthernet0\/2, changed state to down$/m,
  ]),
  linux('ch10-evenement-vu', 'SRV-LOGS', `grep ${r.servers} /var/log/syslog | tail -n 3`, [
    fromRouter(`\\d+: \\d{6}: ${IOS_YEAR_STAMP}: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down`),
    fromRouter(`\\d+: \\d{6}: ${IOS_YEAR_STAMP}: %LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down`),
    fromRouter(`\\d+: \\d{6}: ${IOS_YEAR_STAMP}: ${CONFIG_I}`),
  ], { advanceMs: 1000 }),
  ios('ch10-origine', 'R-MIRABELLE', 'configure terminal\nlogging origin-id hostname\nend\nshow running-config | include origin-id', [/^logging origin-id hostname$/m]),
  linux('ch10-origine-vu', 'SRV-LOGS', 'tail -n 1 /var/log/syslog', [
    fromRouter(`\\d+: R-MIRABELLE: \\d{6}: ${IOS_YEAR_STAMP}: ${CONFIG_I}`),
  ], { advanceMs: 1000 }),
  ios('ch10-gravite', 'R-MIRABELLE', `configure terminal\nlogging trap warnings\n${UNCABLED_FLAP}\nend\nshow logging | include Trap`, [
    trapLevel('warnings'),
  ]),
  linux('ch10-gravite-vu', 'SRV-LOGS', 'grep R-MIRABELLE /var/log/syslog | tail -n 2', [
    new RegExp(`^${SYSLOG_STAMP} ${dotted(r.servers)} \\d+: R-MIRABELLE: \\d{6}: ${IOS_YEAR_STAMP}: ${CONFIG_I}\\n${SYSLOG_STAMP} ${dotted(r.servers)} \\d+: R-MIRABELLE: \\d{6}: ${IOS_YEAR_STAMP}: %LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down$`, 'm'),
  ], { advanceMs: 1000 }),
  ios('ch10-gravite-defaut', 'R-MIRABELLE', 'configure terminal\nno logging trap\nend\nshow logging | include Trap', [trapLevel('informational')]),
  ios('ch10-sw-bureau', 'SW-BUREAU', `configure terminal\nlogging host ${s.logs}\nlogging origin-id hostname\nend`, [/: %SYS-5-CONFIG_I: Configured from console by console$/m]),
  ios('ch10-sw-serveurs', 'SW-SERVEURS', `configure terminal\nlogging host ${s.logs}\nlogging origin-id hostname\nend`, [/: %SYS-5-CONFIG_I: Configured from console by console$/m]),
  linux('ch10-commutateurs-vu', 'SRV-LOGS', "grep -E 'SW-(BUREAU|SERVEURS):' /var/log/syslog\nawk '{print $4}' /var/log/syslog | sort | uniq -c", [
    new RegExp(`^${SYSLOG_STAMP} ${dotted(o.switch)} \\d+: SW-BUREAU: \\*\\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d\\.\\d{3}: ${CONFIG_I}$`, 'm'),
    new RegExp(`^${SYSLOG_STAMP} ${dotted(s.switch)} \\d+: SW-SERVEURS: \\*\\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d\\.\\d{3}: ${CONFIG_I}$`, 'm'),
    new RegExp(`^ +1 ${dotted(o.switch)}$`, 'm'), new RegExp(`^ +\\d+ ${dotted(r.servers)}$`, 'm'), new RegExp(`^ +1 ${dotted(s.switch)}$`, 'm'),
  ], { advanceMs: 1000 }),
  linux('ch10-pmciscoios', 'SRV-LOGS', `${CISCO_RULESET('"cisco.origine"')}\nss -ulnp | grep ${CISCO_PORT}`, [
    CONFIG_VALID, new RegExp(`^UNCONN +0 +0 +0\\.0\\.0\\.0:${CISCO_PORT} +0\\.0\\.0\\.0:\\* +${COLLECTOR_PROCESS.source}`, 'm'),
  ]),
  ios('ch10-sw-bureau-port', 'SW-BUREAU', `${TO_CISCO_PORT}\nshow logging | include Logging to`, [sentTo(CISCO_PORT)]),
  ios('ch10-sw-serveurs-port', 'SW-SERVEURS', TO_CISCO_PORT, [/: %SYS-5-CONFIG_I: Configured from console by console$/m]),
  linux('ch10-cisco-log', 'SRV-LOGS', 'cat /var/log/cisco.log', [
    inCiscoLog('SW-BUREAU', CONFIG_I), inCiscoLog('SW-SERVEURS', CONFIG_I),
  ], { advanceMs: 1000 }),
  ios('ch10-routeur-port', 'R-MIRABELLE', `${TO_CISCO_PORT}\nshow logging | include Logging to`, [sentTo(CISCO_PORT)]),
  linux('ch10-disparu', 'SRV-LOGS', "cat /var/log/cisco.log\ngrep 'any parser' /var/log/syslog", [
    new RegExp(`^${SYSLOG_STAMP} srv-logs rsyslogd: Error: one message could not be processed by any parser, message is being discarded \\(start of raw msg: '<189>\\d+: R-MIRABELLE: \\d{6}: \\*\\w{3} [ \\d]\\d \\d{4} \\d\\d:\\d\\d:\\d\\d\\.\\d{3} UTC:'\\) \\[v8\\.2610\\.0 try https://www\\.rsyslog\\.com/e/2160 \\]$`, 'm'),
  ], { advanceMs: 1000, forbids: [/R-MIRABELLE %SYS/] }),
  linux('ch10-filet', 'SRV-LOGS', CISCO_RULESET('["cisco.origine", "rsyslog.rfc3164"]'), [CONFIG_VALID]),
  ios('ch10-filet-routeur', 'R-MIRABELLE', 'configure terminal\nend', [CONFIGURING], { forbids: [/^%/m] }),
  linux('ch10-filet-vu', 'SRV-LOGS', 'tail -n 1 /var/log/cisco.log', [
    new RegExp(`^${SYSLOG_STAMP} ${dotted(r.servers)} \\d+: R-MIRABELLE: \\d{6}: ${IOS_YEAR_STAMP}: ${CONFIG_I}$`, 'm'),
  ], { advanceMs: 1000 }),
  ios('ch10-sans-sequence', 'R-MIRABELLE', 'configure terminal\nno service sequence-numbers\nend\nshow running-config | include ^service', [
    /^service timestamps log datetime msec localtime show-timezone year$/m,
  ], { forbids: [/^service sequence-numbers$/m] }),
  linux('ch10-sans-sequence-vu', 'SRV-LOGS', 'tail -n 1 /var/log/cisco.log', [inCiscoLog('R-MIRABELLE', CONFIG_I)], { advanceMs: 1000 }),
  ios('ch10-sauvegarde-routeur', 'R-MIRABELLE', 'write memory', [/^\[OK\]$/m]),
  ios('ch10-sauvegarde-bureau', 'SW-BUREAU', 'write memory', [/^\[OK\]$/m]),
  ios('ch10-sauvegarde-serveurs', 'SW-SERVEURS', 'write memory', [/^\[OK\]$/m]),
  ios('ch10-bilan-routeur', 'R-MIRABELLE', 'show running-config | include ^logging|^service', [
    /^logging origin-id hostname$/m, new RegExp(`^logging host ${dotted(s.logs)} transport udp port ${CISCO_PORT}$`, 'm'),
  ], { forbids: [/^service sequence-numbers$/m, /^logging trap/m] }),
  ios('ch10-compte-routeur', 'R-MIRABELLE', 'show logging | include Logging to|lines logged', [
    sentTo(CISCO_PORT), /^ {14}3 message lines logged,$/m,
  ]),
  linux('ch10-bilan', 'SRV-LOGS', "grep -c R-MIRABELLE /var/log/cisco.log\nawk '{print $4}' /var/log/cisco.log | sort | uniq -c", [
    /^2$/m, new RegExp(`^ +1 ${dotted(r.servers)}$`, 'm'), /^ +1 R-MIRABELLE$/m, /^ +1 SW-BUREAU$/m, /^ +1 SW-SERVEURS$/m,
  ], { advanceMs: 1000 }),
];
