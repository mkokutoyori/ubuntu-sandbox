import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE, WEBMASTER } from '../plan';
import { administrator, ios, linux, powershell } from './builders';

const { router: r, offices: o, servers: s } = BRULERIE;
const dotted = (address: string): string => address.replace(/\./g, '\\.');
const SYSLOG_STAMP = '\\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d';
const RFC5424_STAMP = '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{6}\\+00:00';
const syslogLine = (rest: string): RegExp => new RegExp(`^${SYSLOG_STAMP} srv-web ${rest}$`, 'm');
const IOS_STAMP = '\\*\\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d\\.\\d{3}';
const iosLine = (rest: string): RegExp => new RegExp(`^${IOS_STAMP}: ${rest.replace(/[.()]/g, '\\$&')}$`, 'm');

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  linux('avant-propos-invite', 'SRV-LOGS', 'hostname', [/^srv-logs$/m]),

  linux('ch01-apercu-journal', 'SRV-WEB', 'tail -n 6 /var/log/syslog', [/^\w{3} [ \d]\d \d\d:\d\d:\d\d srv-web \S+: /m], { forbids: [/ SRV-WEB /, /Stopping|Stopped/] }),

  linux('ch02-pc-admin', 'PC-ADMIN', 'hostname\nip -br address', [/^pc-admin$/m, new RegExp(`^eth0\\s+UP\\s+${dotted(o.admin)}/${o.prefix}`, 'm'), /^lo\s+UNKNOWN\s+127\.0\.0\.1\/8/m]),
  linux('ch02-ping-srv-logs', 'PC-ADMIN', 'ping -c 2 srv-logs', [new RegExp(`^PING srv-logs \\(${dotted(s.logs)}\\)`, 'm'), /ttl=63 /, /2 packets transmitted, 2 received, 0% packet loss/]),
  linux('ch02-ping-pc-compta', 'PC-ADMIN', 'ping -c 2 pc-compta', [new RegExp(`^PING pc-compta \\(${dotted(o.compta)}\\)`, 'm'), /ttl=128 /, /2 packets transmitted, 2 received, 0% packet loss/]),
  ios('ch02-routeur', 'R-MIRABELLE', 'enable\nshow ip interface brief', [
    new RegExp(`^GigabitEthernet0/0\\s+${dotted(r.offices)}\\s+YES manual up\\s+up$`, 'm'),
    new RegExp(`^GigabitEthernet0/1\\s+${dotted(r.servers)}\\s+YES manual up\\s+up$`, 'm'),
    /^GigabitEthernet0\/2\s+unassigned\s+YES unset\s+administratively down down$/m,
  ]),
  powershell('ch02-windows', 'PC-COMPTA', 'hostname\nipconfig', [/^PC-COMPTA$/m, new RegExp(`IPv4 Address[ .]*: ${dotted(o.compta)}$`, 'm'), new RegExp(`Default Gateway[ .]*: ${dotted(r.offices)}$`, 'm')]),
  powershell('ch02-windows-ping', 'PC-COMPTA', 'Test-Connection srv-logs -Count 2', [new RegExp(`^\\s+2 PC-COMPTA\\s+${dotted(s.logs)}\\s+\\d+\\s+32 Success$`, 'm')]),
  linux('ch02-boutique', 'PC-ADMIN', 'curl -s http://srv-web', [/<h1>Brulerie Mirabelle - la boutique en ligne<\/h1>/]),

  linux('ch03-var-log', 'SRV-WEB', 'ls /var/log', [/\bauth\.log\b/, /\bkern\.log\b/, /\bsyslog\b/, /journal/, /nginx/]),
  linux('ch03-anatomie', 'SRV-WEB', 'tail -n 3 /var/log/syslog', [syslogLine('systemd\\[1\\]: Reached target Multi-User System\\.')], {
    capture: { BOOTSTAMP: new RegExp(`^(${SYSLOG_STAMP}) srv-web systemd\\[1\\]: Reached target Multi-User System\\.$`, 'm') },
  }),
  linux('ch03-logger', 'SRV-WEB', 'logger "Livraison de cafe vert prevue jeudi"\ntail -n 1 /var/log/syslog', [syslogLine('root: Livraison de cafe vert prevue jeudi')]),
  linux('ch03-logger-tag', 'SRV-WEB', 'logger -t brulerie "Torrefaction du lot 42 terminee"\ntail -n 1 /var/log/syslog', [syslogLine('brulerie: Torrefaction du lot 42 terminee')]),
  linux('ch03-rsyslog', 'SRV-WEB', 'systemctl status rsyslog', [/Active: \S*active \(running\)/, /\/usr\/sbin\/rsyslogd -n -iNONE/, /imuxsock: Acquired UNIX socket/]),
  linux('ch03-droits', 'SRV-WEB', 'ls -l /var/log/syslog /var/log/auth.log /var/log/kern.log', [
    /^-rw-r----- 1 syslog adm +\d+ .+ \/var\/log\/auth\.log$/m, /^-rw-r----- 1 syslog adm +\d+ .+ \/var\/log\/syslog$/m,
  ]),
  linux('ch03-regles', 'SRV-WEB', "grep -v '^#' /etc/rsyslog.d/50-default.conf | grep -v '^$'", [/^auth,authpriv\.\*\s+\/var\/log\/auth\.log$/m, /^\*\.\*;auth,authpriv\.none\s+-\/var\/log\/syslog$/m]),
  linux('ch03-auth-warning', 'SRV-WEB', 'logger -t brulerie -p auth.warning "Badge refuse a la porte de l\'atelier"\ntail -n 1 /var/log/auth.log\ngrep -c atelier /var/log/syslog', [
    syslogLine("brulerie: Badge refuse a la porte de l'atelier"), /^0$/m,
  ]),
  linux('ch03-intrus', 'PC-ADMIN', `sshpass -p admin ssh -o StrictHostKeyChecking=no admin@srv-web hostname\necho $?\nsshpass -p margot2024 ssh ${WEBMASTER.login}@srv-web hostname\necho $?`, [
    /Permission denied, please try again\.\n5\n(?:.*\n)*Permission denied, please try again\.\n5$/m,
  ], { forbids: [/^srv-web$/m] }),
  linux('ch03-auth-log', 'SRV-WEB', 'grep sshd /var/log/auth.log', [
    syslogLine(`sshd\\[\\d+\\]: Invalid user admin from ${dotted(o.admin)} port \\d+`),
    syslogLine(`sshd\\[\\d+\\]: Failed password for invalid user admin from ${dotted(o.admin)} port \\d+ ssh2`),
    syslogLine(`sshd\\[\\d+\\]: Failed password for ${WEBMASTER.login} from ${dotted(o.admin)} port \\d+ ssh2`),
  ]),
  linux('ch03-compter', 'SRV-WEB', 'grep -c "Failed password" /var/log/auth.log', [/^2$/m]),
  linux('ch03-journalctl-n', 'SRV-WEB', 'journalctl -n 5', [syslogLine(`sshd\\[\\d+\\]: Connection closed by authenticating user ${WEBMASTER.login} ${dotted(o.admin)} port \\d+ \\[preauth\\]`)]),
  linux('ch03-journalctl-t', 'SRV-WEB', 'journalctl -t brulerie', [syslogLine('brulerie\\[\\d+\\]: Torrefaction du lot 42 terminee')]),
  linux('ch03-journalctl-u', 'SRV-WEB', 'journalctl -u ssh', [syslogLine('systemd\\[1\\]: Started OpenBSD Secure Shell server\\.'), syslogLine(`sshd\\[\\d+\\]: Failed password for ${WEBMASTER.login} .+`)]),
  linux('ch03-journalctl-p', 'SRV-WEB', 'logger -t brulerie -p local0.err "Four numero 2 en surchauffe"\njournalctl -p warning -b', [
    syslogLine("brulerie\\[\\d+\\]: Badge refuse a la porte de l'atelier"), syslogLine('brulerie\\[\\d+\\]: Four numero 2 en surchauffe'),
  ]),
  linux('ch03-disk-usage', 'SRV-WEB', 'journalctl --disk-usage', [/^Archived and active journals take up [\d.]+[BKMG] in the file system\.$/m]),
  linux('ch03-nginx', 'SRV-WEB', 'cat /var/log/nginx/access.log', [new RegExp(`^${dotted(o.admin)} - - \\[[^\\]]+\\] "GET / HTTP/1\\.1" 200 \\d+ "-" "curl/[\\d.]+"$`, 'm')]),

  ios('ch04-show-logging', 'R-MIRABELLE', 'enable\nshow logging', [
    /^Syslog logging: enabled /m, /^ {4}Console logging: level debugging, \d+ messages logged/m, /^ {4}Buffer logging: {2}level debugging, \d+ messages logged/m,
    /^ {4}Trap logging: level informational, \d+ message lines logged$/m, /^Log Buffer \(4096 bytes\):$/m,
    new RegExp(`^${IOS_STAMP}: %SYS-5-RESTART: System restarted --\\nCisco IOS Software, C2900 Software \\(C2900-UNIVERSALK9-M\\), Version 15\\.7\\(3\\)M5, RELEASE SOFTWARE \\(fc1\\)$`, 'm'),
    new RegExp(`^${IOS_STAMP}: %LINEPROTO-5-UPDOWN: Line protocol on Interface GigabitEthernet0/1, changed state to up$`, 'm'),
    /^Copyright \(c\) 1986-2025 by Cisco Systems, Inc\.$/m,
  ], { advanceMs: 60_000, keepBanner: true }),
  ios('ch04-coupure', 'SW-SERVEURS', 'enable\nconfigure terminal\ninterface FastEthernet0/4\nshutdown\nno shutdown\nend', [
    iosLine('%LINK-5-CHANGED: Interface FastEthernet0/4, changed state to administratively down'),
    iosLine('%LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/4, changed state to down'),
    iosLine('%LINK-3-UPDOWN: Interface FastEthernet0/4, changed state to up'),
    iosLine('%SYS-5-CONFIG_I: Configured from console by console'),
  ], { advanceMs: 60_000, capture: { CHANGEDAT: /^\*(\w{3} [ \d]\d \d\d:\d\d:\d\d\.\d{3}): %LINK-5-CHANGED/m } }),
  ios('ch04-relire', 'SW-SERVEURS', 'show logging | include FastEthernet0/4', [
    iosLine('%LINK-5-CHANGED: Interface FastEthernet0/4, changed state to administratively down'),
  ], { advanceMs: 20_000 }),
  ios('ch04-niveaux', 'R-MIRABELLE', 'show logging | include level', [
    /^ {4}Console logging: level debugging,/m, /^ {4}Monitor logging: level debugging, 0 messages logged,/m,
    /^ {4}Buffer logging: {2}level debugging,/m, /^ {4}Trap logging: level informational,/m,
  ], { advanceMs: 20_000 }),
  ios('ch04-console-calme', 'R-MIRABELLE', 'configure terminal\nlogging console warnings\ninterface GigabitEthernet0/2\nno shutdown\nshutdown\nend', [
    iosLine('%LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down'),
  ], { advanceMs: 40_000, forbids: [/%LINK-5-CHANGED/, /%SYS-5-CONFIG_I/] }),
  ios('ch04-tampon', 'R-MIRABELLE', 'show logging | include GigabitEthernet0/2|CONFIG_I', [
    iosLine('%LINK-3-UPDOWN: Interface GigabitEthernet0/2, changed state to down'),
    iosLine('%LINK-5-CHANGED: Interface GigabitEthernet0/2, changed state to administratively down'),
    iosLine('%SYS-5-CONFIG_I: Configured from console by console'),
  ], { advanceMs: 15_000 }),
  ios('ch04-tampon-taille', 'R-MIRABELLE', 'configure terminal\nlogging buffered 16384 informational\nend\nshow logging | include Buffer logging|Log Buffer', [
    /^ {4}Buffer logging: {2}level informational, \d+ messages logged/m, /^Log Buffer \(16384 bytes\):$/m,
  ], { advanceMs: 15_000 }),
  ios('ch04-horloge', 'R-MIRABELLE', 'show clock', [/^\*\d\d:\d\d:\d\d\.\d{3} UTC \w{3} \w{3} \d{1,2} \d{4}$/m], { advanceMs: 10_000 }),
  ios('ch04-horodatage', 'R-MIRABELLE', 'configure terminal\nservice timestamps log datetime msec localtime show-timezone year\nservice sequence-numbers\nend\nshow logging | include CONFIG_I', [
    /^000001: \*\w{3} [ \d]\d \d{4} \d\d:\d\d:\d\d\.\d{3} UTC: %SYS-5-CONFIG_I: Configured from console by console$/m,
  ], { advanceMs: 30_000 }),
  ios('ch04-bilan', 'R-MIRABELLE', 'show running-config | include ^logging|^service', [
    /^service timestamps log datetime msec localtime show-timezone year$/m, /^service sequence-numbers$/m,
    /^logging buffered 16384 informational$/m, /^logging console warnings$/m,
  ], { advanceMs: 10_000 }),
  ios('ch04-sauvegarde', 'R-MIRABELLE', 'write memory', [/^\[OK\]$/m]),

  administrator('ch05-listlog', 'SRV-FICHIERS', 'Get-WinEvent -ListLog Application,System,Security', [
    /^Circular +20971520 +\d+ Application *$/m, /^Circular +20971520 +\d+ System *$/m, /^Circular +134217728 +\d+ Security *$/m,
  ]),
  administrator('ch05-demarrage', 'SRV-FICHIERS', 'Get-WinEvent -LogName System -Oldest -MaxEvents 6', [
    /^ +ProviderName: Microsoft-Windows-Kernel-General$/m, / 12 Information +The operating system started at system time /,
    / 20 Information +The last shutdown's success status was true\. The last boot's success status was true\./,
    /6005 Information +The Event log service was started\./, /7036 Information +The DHCP Client service entered the running state\./,
    /7001 Information +User Logon Notification for Customer Experience Improvement Program/,
  ]),
  administrator('ch05-anatomie', 'SRV-FICHIERS', 'Get-WinEvent -LogName System -MaxEvents 1 | Format-List TimeCreated,ProviderName,Id,LevelDisplayName,Message', [
    /^ProviderName +: Microsoft-Windows-Time-Service$/m, /^Id +: 134$/m, /^LevelDisplayName : Warning$/m,
    /^Message +: NtpClient was unable to set a manual peer to use as a time source because of DNS resolution error on 'time\.windows\.com'\. NtpClient will try again in 15 minutes/m,
  ], { capture: { TIMECREATED: /^TimeCreated +: (.+)$/m } }),
  administrator('ch05-service', 'SRV-FICHIERS', 'Stop-Service Spooler\nStart-Service Spooler\nGet-WinEvent -LogName System -MaxEvents 4', [
    /7036 Information +The Print Spooler service entered the running state\./, /7035 Information +The Print Spooler service was successfully sent a start control\./,
    /7036 Information +The Print Spooler service entered the stopped state\./, /7035 Information +The Print Spooler service was successfully sent a stop control\./,
  ], { advanceMs: 30_000 }),
  powershell('ch05-service-refus', 'PC-COMPTA', 'Stop-Service Spooler', [
    /^Stop-Service: Service 'Print Spooler \(Spooler\)' cannot be stopped due to the following error: Cannot open 'Spooler' service on computer '\.'\.$/m,
  ]),
  administrator('ch05-eventcreate', 'SRV-FICHIERS', 'eventcreate /T WARNING /ID 100 /L APPLICATION /SO Brulerie /D "Four numero 2 en surchauffe"\nGet-WinEvent -LogName Application -MaxEvents 1 | Format-List TimeCreated,ProviderName,Id,LevelDisplayName,Message', [
    /^SUCCESS: An event of type 'WARNING' was created in the 'APPLICATION' log with 'Brulerie' as the source\.$/m,
    /^ProviderName +: Brulerie$/m, /^Id +: 100$/m, /^LevelDisplayName : Warning$/m, /^Message +: Four numero 2 en surchauffe$/m,
  ], { advanceMs: 30_000 }),
  administrator('ch05-filtre-source', 'SRV-FICHIERS', "Get-WinEvent -FilterHashtable @{LogName='Application'; ProviderName='Brulerie'}", [
    /^ +ProviderName: Brulerie$/m, / 100 Warning +Four numero 2 en surchauffe/,
  ]),
  administrator('ch05-filtre-niveau', 'SRV-FICHIERS', "Get-WinEvent -FilterHashtable @{LogName='System'; Level=2,3}", [
    /^ +ProviderName: Microsoft-Windows-Time-Service$/m, / 134 Warning +NtpClient was unable/,
  ], { forbids: [/Information/, /Service Control Manager/] }),
  powershell('ch05-securite-refus', 'PC-COMPTA', 'Get-WinEvent -LogName Security -MaxEvents 1', [
    /^Get-WinEvent: Attempted to perform an unauthorized operation\.$/m,
  ]),
  linux('ch05-intrus', 'PC-ADMIN', 'sshpass -p mauvais ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers hostname\necho $?', [
    /^Permission denied, please try again\.$/m, /^5$/m,
  ], { advanceMs: 30_000, forbids: [/^srv-fichiers$/im] }),
  administrator('ch05-4625', 'SRV-FICHIERS', "Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625} -MaxEvents 1 | Format-List TimeCreated,Id,KeywordsDisplayNames,Message", [
    /^Id +: 4625$/m, /^KeywordsDisplayNames : \{Audit Failure\}$/m, /^Logon Type:\t+8$/m, /^\tAccount Name:\t+Administrator$/m,
    /^\tFailure Reason:\t+Unknown user name or bad password\.$/m, /^\tCaller Process ID:\t0x440$/m,
    /^\tCaller Process Name:\tC:\\Windows\\System32\\OpenSSH\\sshd\.exe$/m, /^\tSource Network Address:\t-$/m,
  ]),
  administrator('ch05-sshd', 'SRV-FICHIERS', 'Get-Process sshd', [/ 1088 sshd *$/m]),
  administrator('ch05-openssh', 'SRV-FICHIERS', 'Get-WinEvent -LogName OpenSSH/Operational -MaxEvents 2', [
    new RegExp(`4 Information +sshd: Failed password for Administrator from ${dotted(o.admin)} port \\d+ ssh2`),
    new RegExp(`4 Information +sshd: Connection closed by authenticating user Administrator ${dotted(o.admin)} port \\d+ \\[preauth\\]`),
  ]),
  administrator('ch05-wevtutil', 'SRV-FICHIERS', 'wevtutil qe Application /c:1 /rd:true /f:text', [
    /^Event\[0\]:$/m, /^ {2}Log Name: Application$/m, /^ {2}Source: Brulerie$/m, /^ {2}Event ID: 100$/m, /^ {2}Level: Warning$/m,
    /^ {2}Keyword: Classic$/m, /^Four numero 2 en surchauffe$/m,
  ]),

  linux('ch06-stderr', 'SRV-WEB', 'logger -s -t brulerie "Torrefaction du lot 43 terminee"\ntail -n 1 /var/log/syslog', [
    new RegExp(`^<13>${SYSLOG_STAMP} brulerie: Torrefaction du lot 43 terminee$`, 'm'), syslogLine('brulerie: Torrefaction du lot 43 terminee'),
  ]),
  linux('ch06-pri', 'SRV-WEB', 'logger -s -p local0.warning -t brulerie "Badge refuse a la porte de l\'atelier"', [
    new RegExp(`^<132>${SYSLOG_STAMP} brulerie: Badge refuse a la porte de l'atelier$`, 'm'),
  ]),
  linux('ch06-extremes', 'SRV-WEB', 'logger --no-act -s -p local7.debug -t brulerie "Essai"\nlogger --no-act -s -p kern.emerg -t brulerie "Essai"', [
    new RegExp(`^<191>${SYSLOG_STAMP} brulerie: Essai$`, 'm'), new RegExp(`^<8>${SYSLOG_STAMP} brulerie: Essai$`, 'm'),
  ]),
  linux('ch06-rfc3164', 'SRV-WEB', 'logger --no-act -s --rfc3164 --id=4242 -p local0.err -t brulerie "Four numero 2 en surchauffe"', [
    new RegExp(`^<131>${SYSLOG_STAMP} srv-web brulerie\\[4242\\]: Four numero 2 en surchauffe$`, 'm'),
  ], { capture: { BSDSTAMP: new RegExp(`^<131>(${SYSLOG_STAMP}) srv-web`, 'm') } }),
  linux('ch06-rfc5424', 'SRV-WEB', 'logger --no-act -s --rfc5424 --msgid BADGE -p local0.warning -t brulerie "Badge refuse a la porte de l\'atelier"', [
    new RegExp(`^<132>1 ${RFC5424_STAMP} srv-web brulerie - BADGE \\[timeQuality tzKnown="1" isSynced="0"\\] Badge refuse a la porte de l'atelier$`, 'm'),
  ], { capture: { ISOSTAMP: new RegExp(`^<132>1 (${RFC5424_STAMP}) srv-web`, 'm') } }),
  linux('ch06-sd', 'SRV-WEB', 'logger --no-act -s --rfc5424 --sd-id brulerie@32473 --sd-param \'lot="43"\' --sd-param \'four="2"\' -t brulerie "Lot pret pour l\'emballage"', [
    new RegExp(`^<13>1 ${RFC5424_STAMP} srv-web brulerie - - \\[timeQuality tzKnown="1" isSynced="0"\\]\\[brulerie@32473 lot="43" four="2"\\] Lot pret pour l'emballage$`, 'm'),
  ]),
  linux('ch06-nil', 'SRV-WEB', 'logger --no-act -s --rfc5424=notq -t brulerie "Lot pret pour l\'emballage"', [
    new RegExp(`^<13>1 ${RFC5424_STAMP} srv-web brulerie - - - Lot pret pour l'emballage$`, 'm'),
  ]),

  linux('ch07-scene', 'PC-ADMIN', 'for compte in root test stagiaire; do sshpass -p 123456 ssh -o StrictHostKeyChecking=no $compte@srv-web true; done\nsshpass -p 123456 ssh -o StrictHostKeyChecking=no Administrator@srv-fichiers true\nip link set eth0 down; sleep 8; ip link set eth0 up', [
    /Permission denied, please try again\.(?:[\s\S]*Permission denied, please try again\.){3}/,
  ], { advanceMs: 30_000, forbids: [/Connection closed/, /Connection refused/, /Warning: Permanently added/] }),
  linux('ch07-failed', 'SRV-WEB', 'grep "Failed password" /var/log/auth.log', [
    new RegExp(`invalid user admin [\\s\\S]*for ${WEBMASTER.login} [\\s\\S]*for root [\\s\\S]*invalid user test [\\s\\S]*invalid user stagiaire `),
    syslogLine(`sshd\\[\\d+\\]: Failed password for root from ${dotted(o.admin)} port \\d+ ssh2`),
    syslogLine(`sshd\\[\\d+\\]: Failed password for invalid user test from ${dotted(o.admin)} port \\d+ ssh2`),
    syslogLine(`sshd\\[\\d+\\]: Failed password for invalid user stagiaire from ${dotted(o.admin)} port \\d+ ssh2`),
  ], { capture: { ROOTAT: new RegExp(`^(${SYSLOG_STAMP}) srv-web sshd\\[\\d+\\]: Failed password for root `, 'm') } }),
  linux('ch07-invalid', 'SRV-WEB', 'grep "Invalid user" /var/log/auth.log', [
    new RegExp(`Invalid user admin [\\s\\S]*Invalid user test [\\s\\S]*Invalid user stagiaire `),
    syslogLine(`sshd\\[\\d+\\]: Invalid user stagiaire from ${dotted(o.admin)} port \\d+`),
  ]),
  linux('ch07-getent', 'SRV-WEB', 'getent passwd root test stagiaire\necho $?', [/^root:x:0:0:root:\/root:\/bin\/bash$/m, /^2$/m], {
    forbids: [/^test:/m, /^stagiaire:/m],
  }),
  linux('ch07-permitroot', 'SRV-WEB', "grep '^#PermitRootLogin' /etc/ssh/sshd_config", [/^#PermitRootLogin prohibit-password$/m]),
  linux('ch07-root-pam', 'SRV-WEB', 'grep "user=root" /var/log/auth.log', [
    syslogLine(`sshd\\[\\d+\\]: pam_unix\\(sshd:auth\\): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost=${dotted(o.admin)} {2}user=root`),
  ]),
  administrator('ch07-4625', 'SRV-FICHIERS', "(Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4625}).Count", [/^2$/m]),
  administrator('ch07-openssh', 'SRV-FICHIERS', 'Get-WinEvent -LogName OpenSSH/Operational -MaxEvents 4', [
    new RegExp(`4 Information +sshd: Failed password for Administrator from ${dotted(o.admin)} port \\d+ ssh2[\\s\\S]*4 Information +sshd: Failed password for Administrator from ${dotted(o.admin)} port \\d+ ssh2`),
  ], { capture: { WINAT: /^(\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d\d:\d\d [AP]M) +4 Information +sshd: Failed password for Administrator/m } }),
  ios('ch07-down', 'SW-BUREAU', 'enable\nshow logging | include to down', [
    iosLine('%LINK-3-UPDOWN: Interface FastEthernet0/2, changed state to down'),
    iosLine('%LINEPROTO-5-UPDOWN: Line protocol on Interface FastEthernet0/2, changed state to down'),
  ], { forbids: [/FastEthernet0\/(?!2\b)\d+/, /GigabitEthernet/] }),
  ios('ch07-port', 'SW-BUREAU', 'show logging | include FastEthernet0/2', [
    /changed state to up\n(?:.*\n)*?.*changed state to down\n(?:.*\n)*?.*changed state to up/,
  ], {
    capture: {
      LINKDOWN: /^\*(\w{3} [ \d]\d \d\d:\d\d:\d\d\.\d{3}): %LINK-3-UPDOWN: Interface FastEthernet0\/2, changed state to down$/m,
      LINKUP: /changed state to down\n(?:.*\n)*?\*(\w{3} [ \d]\d \d\d:\d\d:\d\d\.\d{3}): %LINK-3-UPDOWN: Interface FastEthernet0\/2, changed state to up$/m,
    },
  }),
  ios('ch07-mac', 'SW-BUREAU', 'show mac address-table interface FastEthernet0/2', [
    /^ +1 +[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4} +DYNAMIC +Fa0\/2$/m, /^Total Mac Addresses for this criterion: 1$/m,
  ], { capture: { MACCISCO: /^ +1 +([0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}) +DYNAMIC +Fa0\/2$/m } }),
  linux('ch07-mac-pc', 'PC-ADMIN', 'ip -br link show eth0', [/^eth0 +UP +[0-9a-f:]{17} </m], {
    capture: { MACLINUX: /^eth0 +UP +([0-9a-f:]{17}) /m },
  }),
  linux('ch07-pri', 'SRV-WEB', "journalctl -u ssh -g 'Failed password for root' -o verbose --output-fields=SYSLOG_FACILITY,PRIORITY,MESSAGE", [
    /^ {4}PRIORITY=6$/m, /^ {4}SYSLOG_FACILITY=4$/m, new RegExp(`^ {4}MESSAGE=Failed password for root from ${dotted(o.admin)} port \\d+ ssh2$`, 'm'),
  ]),
  linux('ch07-pri-pam', 'SRV-WEB', "journalctl -g 'user=root' -o verbose --output-fields=SYSLOG_FACILITY,PRIORITY,MESSAGE", [
    /^ {4}PRIORITY=5$/m, /^ {4}SYSLOG_FACILITY=10$/m, /^ {4}MESSAGE=pam_unix\(sshd:auth\): authentication failure; /m,
  ]),
  linux('ch07-trace', 'SRV-WEB', 'logger -s -p auth.warning -t enquete "PC-ADMIN a essaye root, test et stagiaire"\ntail -n 1 /var/log/auth.log', [
    new RegExp(`^<36>${SYSLOG_STAMP} enquete: PC-ADMIN a essaye root, test et stagiaire$`, 'm'), syslogLine('enquete: PC-ADMIN a essaye root, test et stagiaire'),
  ]),
];
