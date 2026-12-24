import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE, DOMAIN, POSH_SYSLOG } from '../plan';
import { WEEKEND_VISIT } from './partOne';
import { administrator, dotted, ios, linux, powershell, RFC5424_STAMP, SYSLOG_STAMP } from './builders';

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

const MODULE_FILE = `C:\\Program Files\\PowerShell\\Modules\\${POSH_SYSLOG.name}\\${POSH_SYSLOG.version}\\public\\Send-SyslogMessage.ps1`;
const FROM_FILES = (host: string, app: string, text: string): RegExp => new RegExp(`^${SYSLOG_STAMP} ${host} ${app}\\[\\d+\\] ${text}$`, 'm');
const FILES_FQDN = `SRV-FICHIERS\\.${dotted(DOMAIN)}`;
const FAILURE_TEXT = 'Echec de connexion pour Administrator via sshd\\.exe \\(evenement \\d+\\)';
const FORWARDING_SCRIPT = [
  "Set-Content C:\\Scripts\\Transfert-Echecs.ps1 -Value @'",
  '$depuis = (Get-Date).AddMinutes(-5)',
  "$echecs = Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625; StartTime=$depuis} -ErrorAction SilentlyContinue",
  'foreach ($e in $echecs) {',
  '    $compte = $e.Properties[5].Value',
  '    $processus = Split-Path -Leaf $e.Properties[18].Value',
  '    $texte = "Echec de connexion pour $compte via $processus (evenement $($e.RecordId))"',
  `    Send-SyslogMessage -Server ${s.logs} -Facility authpriv -Severity Warning -Timestamp $e.TimeCreated -MessageID $e.Id -Message $texte`,
  '}',
  "'@",
].join('\n');
const datagramFromFiles = (selector: string): RegExp =>
  new RegExp(`^${TCPDUMP_STAMP} IP ${dotted(s.files)}\\.(?:\\d+ > ${dotted(s.logs)}\\.514: SYSLOG ${selector}, length: \\d+|49152 > ${dotted(s.logs)}\\.514: BCM-LI-SHIM: .*)$`, 'm');
const CAPTURE_FILES = `tcpdump -n -A -c 1 -i eth0 udp port 514 and host ${s.files} > /tmp/windows.txt 2>/dev/null &`;
const INTRUDER = (password: string): string => `sshpass -p ${password} ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers hostname`;
const TASK_INFO = 'Get-ScheduledTask -TaskName Transfert-Echecs | Get-ScheduledTaskInfo';
const TASK_LAUNCH = "Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-TaskScheduler/Operational'; Id=129} -MaxEvents 1 | Format-List TimeCreated,Id,Message";
const TASK_LAUNCHED = /^Message +: Task Scheduler launch task "\\Transfert-Echecs" ; instance "pwsh\.exe" {2}with process ID \d+\.$/m;

const FAILURE_MEMORY = 'C:\\Scripts\\dernier-echec.txt';
const ALERT_MEMORY = 'C:\\Scripts\\derniere-alerte.txt';
const REMEMBERING_SCRIPT = [
  "Set-Content C:\\Scripts\\Transfert-Echecs.ps1 -Value @'",
  `$memoire = '${FAILURE_MEMORY}'`,
  '$dernier = 0',
  'if (Test-Path $memoire) { $dernier = [int](Get-Content $memoire) }',
  "$echecs = Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -ErrorAction SilentlyContinue |",
  '    Where-Object RecordId -gt $dernier | Sort-Object RecordId',
  'foreach ($e in $echecs) {',
  '    $compte = $e.Properties[5].Value',
  '    $processus = Split-Path -Leaf $e.Properties[18].Value',
  '    $texte = "Echec de connexion pour $compte via $processus (evenement $($e.RecordId))"',
  '    try {',
  `        Send-SyslogMessage -Server ${s.logs} -Transport TCP -Port 514 -Facility authpriv -Severity Warning -Timestamp $e.TimeCreated -MessageID $e.Id -Message $texte`,
  '    } catch {',
  '        break',
  '    }',
  '    Set-Content $memoire -Value $e.RecordId',
  '}',
  "'@",
].join('\n');
const ALERT_SCRIPT = [
  'New-Item -ItemType Directory C:\\Scripts | Out-Null',
  "Set-Content C:\\Scripts\\Transfert-Alertes.ps1 -Value @'",
  `$memoire = '${ALERT_MEMORY}'`,
  "$gravites = @{ 1 = 'Critical'; 2 = 'Error'; 3 = 'Warning' }",
  '$derniere = 0',
  'if (Test-Path $memoire) { $derniere = [int](Get-Content $memoire) }',
  "$alertes = Get-WinEvent -FilterHashtable @{LogName='Application'; Level=1,2,3} -ErrorAction SilentlyContinue |",
  '    Where-Object RecordId -gt $derniere | Sort-Object RecordId',
  'foreach ($e in $alertes) {',
  '    try {',
  `        Send-SyslogMessage -Server ${s.logs} -Transport TCP -Port 514 -Facility local1 -Severity $gravites[[int]$e.Level] -Timestamp $e.TimeCreated -ApplicationName $e.ProviderName -MessageID $e.Id -Message $e.Message`,
  '    } catch {',
  '        break',
  '    }',
  '    Set-Content $memoire -Value $e.RecordId',
  '}',
  "'@",
].join('\n');
const LAST_FAILURE = "(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -MaxEvents 1).RecordId";
const NEXT_ROUND_MS = 310_000;
const COMPTA_FQDN = `PC-COMPTA\\.${dotted(DOMAIN)}`;
const ONE_TIMELINE = `grep -h 'Failed password\\|Transfert-Echecs\\|UPDOWN' /var/log/auth.log /var/log/cisco.log | sort | tail -n 8`;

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
  administrator('ch11-absente', 'SRV-FICHIERS', 'Get-Command Send-SyslogMessage', [
    /^Get-Command: The term 'Send-SyslogMessage' is not recognized as a name of a cmdlet, function, script file, or executable program\.$/m,
  ], { advanceMs: 600_000 }),
  administrator('ch11-paquet', 'SRV-FICHIERS', `Get-ChildItem ${POSH_SYSLOG.package}`, [
    /^d----  +\S+ +\S+ [AP]M +private$/m, /^d----  +\S+ +\S+ [AP]M +public$/m, /^-a---  +\S+ +\S+ [AP]M +3531 Posh-SYSLOG\.psd1$/m,
  ]),
  administrator('ch11-manifeste', 'SRV-FICHIERS', `Select-String -Path ${POSH_SYSLOG.package}\\Posh-SYSLOG.psd1 -Pattern 'ModuleVersion|FunctionsToExport|PowerShellVersion'`, [
    /:15:ModuleVersion = '4\.1\.5'$/m, /:33:PowerShellVersion = '3\.0'$/m, /:69:FunctionsToExport = 'Send-SyslogMessage'$/m,
  ]),
  administrator('ch11-psmodulepath', 'SRV-FICHIERS', "$env:PSModulePath -split ';'", [
    /^C:\\Users\\Administrator\\Documents\\PowerShell\\Modules$/m, /^C:\\Program Files\\PowerShell\\Modules$/m,
  ]),
  administrator('ch11-installation', 'SRV-FICHIERS', `Copy-Item C:\\Logiciels\\${POSH_SYSLOG.name} 'C:\\Program Files\\PowerShell\\Modules' -Recurse\nGet-Command -Module ${POSH_SYSLOG.name}`, [
    /^Function +Send-SyslogMessage +4\.1\.5 +Posh-SYSLOG$/m,
  ]),
  administrator('ch11-exemples', 'SRV-FICHIERS', `Select-String -Path '${MODULE_FILE}' -Pattern '^\\s+Send-SyslogMessage -Server'`, [
    /:67: +Send-SyslogMessage -Server mySyslogserver -Message 'The server is down!' -Severity Emergency -Facility Mail$/m,
    /:71: +Send-SyslogMessage -Server mySyslogserver -Message 'The server is up' -Severity Informational -Facility Mail -Transport TCP$/m,
  ]),
  administrator('ch11-categories', 'SRV-FICHIERS', `Get-Content '${MODULE_FILE}' -TotalCount 28 | Select-Object -Skip 1`, [
    /^public enum Syslog_Facility\n\{\n {4}kern,\n {4}user,$/m, /^ {4}authpriv,$/m, /^ {4}local7,\n\}$/m,
  ]),
  linux('ch11-ecoute', 'SRV-LOGS', CAPTURE_FILES, [/^\[1\] \d+$/m]),
  administrator('ch11-premier', 'SRV-FICHIERS', `Send-SyslogMessage -Server ${s.logs} -Message 'Bonjour SRV-LOGS, ici SRV-FICHIERS' -Severity Informational -Facility user\n$?`, [/^True$/m], {
    forbids: [/Send-SyslogMessage:/],
  }),
  linux('ch11-premier-vu', 'SRV-LOGS', 'cat /tmp/windows.txt\ngrep -i fichiers /var/log/syslog', [
    datagramFromFiles('user\\.info'),
    new RegExp(`<14>1 ${RFC5424_STAMP} ${dotted(s.files)} PowerShell \\d+ - - Bonjour SRV-LOGS, ici SRV-FICHIERS$`, 'm'),
    FROM_FILES(dotted(s.files), 'PowerShell', 'Bonjour SRV-LOGS, ici SRV-FICHIERS'),
  ], { advanceMs: 1000 }),
  administrator('ch11-pid', 'SRV-FICHIERS', '$PID\nGet-Process -Id $PID', [/^\d+$/m, /^ +\d+ +[\d.,]+ +[\d.,]+ +[\d.,]+ +\d+ +1 pwsh$/m]),
  administrator('ch11-gravite-inconnue', 'SRV-FICHIERS', `Send-SyslogMessage -Server ${s.logs} -Message 'essai' -Severity Info -Facility user`, [
    /^Send-SyslogMessage: Cannot process argument transformation on parameter 'Severity'\. Cannot convert value "Info" to type "Syslog_Severity"\./m,
    /^Emergency, Alert, Critical, Error, Warning, Notice, Informational, Debug"$/m,
  ]),
  administrator('ch11-bavard', 'SRV-FICHIERS', `Send-SyslogMessage -Server ${s.logs} -Message 'essai bavard' -Severity Notice -Facility local3 -Verbose`, [
    new RegExp(`^VERBOSE: A statically assigned IP was detected as the source for the route to ${dotted(s.files)}, so the static IP \\(${dotted(s.files)}\\) will be used as the HOSTNAME value\\.$`, 'm'),
    /^VERBOSE: Syslog Facility value is 19, Severity value is 5$/m, /^VERBOSE: Priority \(PRI\) is 157$/m,
    new RegExp(`^VERBOSE: Message attempting to send is: <157>1 \\S+ ${dotted(s.files)} PowerShell \\d+ - - essai bavard$`, 'm'),
  ], { advanceMs: 1000 }),
  administrator('ch11-suffixe', 'SRV-FICHIERS', `Set-DnsClient -InterfaceAlias 'Ethernet 0' -ConnectionSpecificSuffix ${DOMAIN}\nGet-DnsClient -InterfaceAlias 'Ethernet 0' | Format-List InterfaceAlias,ConnectionSpecificSuffix`, [
    new RegExp(`^ConnectionSpecificSuffix : ${dotted(DOMAIN)}$`, 'm'),
  ]),
  administrator('ch11-nom', 'SRV-FICHIERS', `Send-SyslogMessage -Server ${s.logs} -Message 'avec un nom' -Severity Notice -Facility local3 -Verbose`, [
    new RegExp(`^VERBOSE: DNS Suffix is specified on the network adapter used for the connection, using FQDN ${FILES_FQDN}$`, 'm'),
    new RegExp(`^VERBOSE: Message attempting to send is: <157>1 \\S+ ${FILES_FQDN} PowerShell \\d+ - - avec un nom$`, 'm'),
  ], { advanceMs: 1000 }),
  linux('ch11-nom-vu', 'SRV-LOGS', 'tail -n 2 /var/log/syslog', [
    FROM_FILES(dotted(s.files), 'PowerShell', 'essai bavard'), FROM_FILES(FILES_FQDN, 'PowerShell', 'avec un nom'),
  ], { advanceMs: 1000 }),
  linux('ch11-intrus', 'PC-ADMIN', `${INTRUDER('azerty')}\necho $?`, [/^Permission denied, please try again\.$/m, /^5$/m], { advanceMs: 30_000 }),
  administrator('ch11-evenement', 'SRV-FICHIERS', "$e = Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -MaxEvents 1\n$e.Properties.Count\n$e.Properties[5].Value\n$e.Properties[18].Value\n$e.RecordId\n$e.TimeCreated", [
    /^21$/m, /^Administrator$/m, /^C:\\Windows\\System32\\OpenSSH\\sshd\.exe$/m, /^\d+$/m,
  ]),
  administrator('ch11-script', 'SRV-FICHIERS', `New-Item -ItemType Directory C:\\Scripts | Out-Null\n${FORWARDING_SCRIPT}\nTest-Path C:\\Scripts\\Transfert-Echecs.ps1`, [/^True$/m], { forbids: [/New-Item:|Set-Content:/] }),
  administrator('ch11-script-lance', 'SRV-FICHIERS', '& C:\\Scripts\\Transfert-Echecs.ps1\n$?', [/^True$/m], { forbids: [/Send-SyslogMessage:|Get-WinEvent:/] }),
  linux('ch11-script-absent', 'SRV-LOGS', 'grep -c Transfert /var/log/syslog', [/^0$/m], { advanceMs: 1000 }),
  linux('ch11-script-vu', 'SRV-LOGS', 'grep authpriv /etc/rsyslog.d/50-default.conf\ntail -n 1 /var/log/auth.log', [
    /^auth,authpriv\.\*\t+\/var\/log\/auth\.log$/m, FROM_FILES(FILES_FQDN, 'Transfert-Echecs\\.ps1', FAILURE_TEXT),
  ]),
  administrator('ch11-tache', 'SRV-FICHIERS', [
    "$action = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument '-NoProfile -File C:\\Scripts\\Transfert-Echecs.ps1'",
    '$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)',
    "Register-ScheduledTask -TaskName 'Transfert-Echecs' -Action $action -Trigger $trigger -User 'SYSTEM'",
  ].join('\n'), [/^\\ +Transfert-Echecs +Ready$/m]),
  administrator('ch11-tache-attend', 'SRV-FICHIERS', TASK_INFO, [/^LastTaskResult +: 267011$/m, /^NextRunTime +: \S+ \S+ [AP]M$/m]),
  linux('ch11-encore', 'PC-ADMIN', INTRUDER('encore'), [/^Permission denied, please try again\.$/m]),
  linux('ch11-tache-vu', 'SRV-LOGS', 'grep Transfert /var/log/auth.log', [
    /\(evenement (\d+)\)$[\s\S]*\(evenement \1\)$/m, /Transfert-Echecs\.ps1\[(\d+)\][\s\S]*Transfert-Echecs\.ps1\[(?!\1\])\d+\]/,
  ], { advanceMs: 90_000 }),
  administrator('ch11-tache-faite', 'SRV-FICHIERS', TASK_INFO, [/^LastTaskResult +: 0$/m, /^LastRunTime +: \S+ \S+ [AP]M$/m]),
  administrator('ch11-lancement', 'SRV-FICHIERS', TASK_LAUNCH, [TASK_LAUNCHED]),
  administrator('ch11-strategie', 'SRV-FICHIERS', 'Get-ExecutionPolicy\nGet-ExecutionPolicy -List', [/^RemoteSigned$/m, /^ LocalMachine +RemoteSigned$/m]),
  linux('ch11-ecoute-tache', 'SRV-LOGS', CAPTURE_FILES, [/^\[1\] \d+$/m]),
  linux('ch11-toujours', 'PC-ADMIN', INTRUDER('toujours'), [/^Permission denied, please try again\.$/m]),
  administrator('ch11-relance', 'SRV-FICHIERS', TASK_LAUNCH, [TASK_LAUNCHED], { advanceMs: 300_000 }),
  linux('ch11-tache-capture', 'SRV-LOGS', 'cat /tmp/windows.txt', [
    datagramFromFiles('authpriv\\.warning'),
    new RegExp(`<84>1 \\S+ ${FILES_FQDN} Transfert-Echecs\\.ps1 \\d+ 4625 - ${FAILURE_TEXT}$`, 'm'),
  ]),
  administrator('ch12-script', 'SRV-FICHIERS', `${REMEMBERING_SCRIPT}\nTest-Path C:\\Scripts\\Transfert-Echecs.ps1`, [/^True$/m]),
  administrator('ch12-memoire', 'SRV-FICHIERS', `Set-Content ${FAILURE_MEMORY} -Value ${LAST_FAILURE}\nGet-Content ${FAILURE_MEMORY}`, [/^\d+$/m], {
    capture: { DERNIER: /^(\d+)$/m },
  }),
  linux('ch12-panne', 'SRV-LOGS', 'systemctl stop rsyslog\nss -tln', [/^LISTEN .*:22 /m], { forbids: [/:514 /] }),
  linux('ch12-intrus', 'PC-ADMIN', INTRUDER('panne'), [/^Permission denied, please try again\.$/m]),
  administrator('ch12-attente', 'SRV-FICHIERS', `${TASK_INFO}\n${LAST_FAILURE}\nGet-Content ${FAILURE_MEMORY}`, [/^LastTaskResult +: 0$/m, /^(\d+)[\s\S]*^(?!\1$)\d+$/m], {
    advanceMs: NEXT_ROUND_MS, capture: { NOUVEL: /^(\d+)$/m },
  }),
  linux('ch12-retour', 'SRV-LOGS', 'systemctl start rsyslog\nsystemctl is-active rsyslog', [/^active$/m]),
  linux('ch12-recu', 'SRV-LOGS', 'grep Transfert /var/log/auth.log | tail -n 1', [FROM_FILES(FILES_FQDN, 'Transfert-Echecs\\.ps1', FAILURE_TEXT)], { advanceMs: NEXT_ROUND_MS }),
  linux('ch12-une-fois', 'SRV-LOGS', "grep -o 'evenement [0-9]*' /var/log/auth.log | sort | uniq -c", [/^ +1 evenement \d+$/m], { advanceMs: 2 * NEXT_ROUND_MS }),
  administrator('ch12-partage', 'SRV-FICHIERS', 'New-SmbShare -Name Logiciels -Path C:\\Logiciels -ReadAccess Everyone', [/^Logiciels +\* +C:\\Logiciels/m]),
  powershell('ch12-elevation', 'PC-COMPTA', 'Start-Process pwsh -Verb RunAs\n$env:USERNAME', [/^Administrator$/m], { typed: 'Administrator\nadmin' }),
  powershell('ch12-copie', 'PC-COMPTA', [
    'net use Z: \\\\srv-fichiers\\Logiciels /user:Administrator admin',
    "Copy-Item Z:\\Posh-SYSLOG 'C:\\Program Files\\PowerShell\\Modules' -Recurse",
    'net use Z: /delete',
    'Get-Command Send-SyslogMessage',
  ].join('\n'), [/^The command completed successfully\.$/m, /^Z: was deleted successfully\.$/m, /^Function +Send-SyslogMessage/m]),
  powershell('ch12-suffixe', 'PC-COMPTA', `Set-DnsClient -InterfaceAlias 'Ethernet 0' -ConnectionSpecificSuffix ${DOMAIN}\nGet-DnsClient -InterfaceAlias 'Ethernet 0' | Format-List InterfaceAlias,ConnectionSpecificSuffix`, [/^ConnectionSpecificSuffix : mirabelle\.lan$/m]),
  powershell('ch12-compta-script', 'PC-COMPTA', `${ALERT_SCRIPT}\nTest-Path C:\\Scripts\\Transfert-Alertes.ps1`, [/^True$/m]),
  powershell('ch12-compta-tache', 'PC-COMPTA', [
    "$action = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument '-NoProfile -File C:\\Scripts\\Transfert-Alertes.ps1'",
    '$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)',
    "Register-ScheduledTask -TaskName 'Transfert-Alertes' -Action $action -Trigger $trigger -User 'SYSTEM'",
  ].join('\n'), [/^\\ +Transfert-Alertes +Ready$/m]),
  powershell('ch12-compta-erreur', 'PC-COMPTA', [
    'eventcreate /T ERROR /ID 200 /L APPLICATION /SO Compta /D "Export des factures interrompu"',
    'eventcreate /T INFORMATION /ID 201 /L APPLICATION /SO Compta /D "Export des factures repris"',
  ].join('\n'), [/^SUCCESS: An event of type 'ERROR' was created/m]),
  powershell('ch12-compta-sortie', 'PC-COMPTA', 'exit\n$env:USERNAME', [/^User$/m]),
  linux('ch12-compta-vu', 'SRV-LOGS', 'grep PC-COMPTA /var/log/syslog', [FROM_FILES(COMPTA_FQDN, 'Compta', 'Export des factures interrompu')], {
    advanceMs: 90_000, forbids: [/Export des factures repris/],
  }),
  linux('ch12-scene', 'PC-ADMIN', WEEKEND_VISIT, [/^Permission denied, please try again\.$/m]),
  linux('ch12-enquete', 'SRV-LOGS', ONE_TIMELINE, [
    /srv-web sshd\[\d+\]: Failed password for root from/, /srv-web sshd\[\d+\]: Failed password for invalid user stagiaire from/,
    FROM_FILES(FILES_FQDN, 'Transfert-Echecs\\.ps1', FAILURE_TEXT),
    inCiscoLog('SW-BUREAU', '%LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to down'), inCiscoLog('SW-BUREAU', '%LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to up'),
  ], {
    advanceMs: NEXT_ROUND_MS,
    capture: {
      SCENEWEB: /(\d\d:\d\d:\d\d) srv-web .*for root from/, SCENEWIN: /(\d\d:\d\d:\d\d) SRV-FICHIERS/,
      SCENEDOWN: /(\d\d:\d\d:\d\d) SW-BUREAU %LINK-3-UPDOWN: .* to down/, SCENEUP: /(\d\d:\d\d:\d\d) SW-BUREAU %LINK-3-UPDOWN: .* to up/,
    },
  }),
  linux('ch12-machines', 'SRV-LOGS', "cat /var/log/auth.log /var/log/syslog /var/log/cisco.log | awk '{print $4}' | sort | uniq -c | sort -rn", [
    / srv-web$/m, / pc-admin$/m, / srv-logs$/m, / R-MIRABELLE$/m, / SW-BUREAU$/m, / SW-SERVEURS$/m, new RegExp(` ${FILES_FQDN}$`, 'm'), new RegExp(` ${COMPTA_FQDN}$`, 'm'),
  ]),
];
